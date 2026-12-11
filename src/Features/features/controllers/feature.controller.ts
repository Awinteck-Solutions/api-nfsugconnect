import { Request, Response } from "express";
import FeatureRecord from "../schema/feature-record.schema";
import Interaction from "../schema/interaction.schema";
import User from "../../auth/schema/user.schema";
import { roleLabel } from "../../auth/enums/roles.enum";
import { featureDefinitions } from "../feature.registry";
import { sendMail } from "../../../helpers/emailer";
import {
  broadcastFeatureRecord,
  BroadcastAudience,
  isBroadcastable,
} from "../../../helpers/mail/broadcast.service";
import { overlayMentorFromUser } from "../../../helpers/mentor-public";

function cvSnapshot(user: any) {
  if (!user) return null;
  return {
    firstname: user.firstname || "",
    lastname: user.lastname || "",
    email: user.email || "",
    phoneNumber: user.phoneNumber || "",
    headline: user.headline || "",
    bio: user.bio || "",
    location: user.location || "",
    organisation: user.organisation || "",
    industry: user.industry || "",
    address: user.address || "",
    city: user.city || "",
    country: user.country || "",
    program: user.program || "",
    classYear: user.classYear || null,
    skills: Array.isArray(user.skills) ? user.skills : [],
    education: Array.isArray(user.education) ? user.education : [],
    experience: Array.isArray(user.experience) ? user.experience : [],
    achievements: Array.isArray(user.achievements) ? user.achievements : [],
    certifications: Array.isArray(user.certifications) ? user.certifications : [],
    languages: Array.isArray(user.languages) ? user.languages : [],
    socials: user.socials || {},
    cvTemplate: user.cvTemplate || "classic",
    profileImage: user.profileImage || "",
  };
}

function safeMail(promise: Promise<any>) {
  return promise.catch((err) => {
    console.error("[mail] non-blocking failure", err?.message || err);
  });
}

function notifyAdmin() {
  return process.env.MAIL_NOTIFY_EMAIL || process.env.MAIL_USERNAME || "";
}

function actorName(body: any, user: any) {
  return (
    body?.fullName ||
    body?.name ||
    [user?.firstname, user?.lastname].filter(Boolean).join(" ") ||
    "Member"
  );
}

function actorEmail(body: any, user: any) {
  return body?.email || user?.email || "";
}

function titleOf(record: any) {
  const data = record?.data || {};
  return data.title || data.name || data.headline || record?.slug || "Item";
}

async function enrichLinkedUserProfiles(feature: string, items: any[]) {
  if (feature !== "mentors" && feature !== "alumni-profiles") return items;
  const ids = Array.from(new Set(items.map((item) => item.userId).filter(Boolean).map(String)));
  const emails = Array.from(new Set(items.map((item) => String(item.email || "").toLowerCase()).filter(Boolean)));
  if (!ids.length && !emails.length) return items;

  const users = await User.find({
    $or: [
      ...(ids.length ? [{ _id: { $in: ids } }] : []),
      ...(emails.length ? [{ email: { $in: emails } }] : []),
    ],
  })
    .select("firstname lastname email headline bio location organisation industry program profileImage classYear mentorshipAvailable mentorAvailability mentorSlug skills handle socials education experience achievements certifications languages")
    .lean();

  const byId = new Map(users.map((user: any) => [String(user._id), user]));
  const byEmail = new Map(users.map((user: any) => [String(user.email || "").toLowerCase(), user]));

  return items.map((item) => {
    const user = (item.userId && byId.get(String(item.userId))) || byEmail.get(String(item.email || "").toLowerCase());
    return user ? overlayMentorFromUser(item, user) : item;
  });
}

const MARKETPLACE_GALLERY_MAX = 5;

function cleanStrings(value: any, limit: number) {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const text = String(item ?? "").trim();
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length >= limit) break;
  }
  return out;
}

function normalizeMarketplaceOwner(owner: any) {
  if (!owner || typeof owner !== "object") return null;
  const userId = String(owner.userId || "").trim();
  const name = String(owner.name || "").trim();
  if (!userId && !name) return null;
  return {
    mode: userId ? "member" : "custom",
    userId: userId || "",
    name,
    avatar: String(owner.avatar || "").trim(),
    bio: String(owner.bio || "").trim(),
    ...(userId ? { handle: String(owner.handle || "").trim(), headline: String(owner.headline || "").trim() } : {}),
  };
}

/** Returns an error message when the listing can't be saved, otherwise normalizes the body in place. */
function prepareMarketplaceBody(body: any, existing: any = {}) {
  const merged = { ...(existing || {}), ...(body || {}) };
  const products = cleanStrings(merged.products, 40);
  if (!products.length) return "Add at least one product or service.";
  const gallery = cleanStrings(merged.gallery, 50);
  if (gallery.length > MARKETPLACE_GALLERY_MAX) return `The gallery can have at most ${MARKETPLACE_GALLERY_MAX} images.`;
  body.products = products;
  body.gallery = gallery;
  if ("tags" in merged) body.tags = cleanStrings(merged.tags, 12);
  if ("owner" in (body || {})) body.owner = normalizeMarketplaceOwner(body.owner);
  return null;
}

async function enrichMarketplaceOwners(items: any[]) {
  const ids = Array.from(new Set(items.map((item) => item?.owner?.userId).filter(Boolean).map(String)))
    .filter((id) => /^[a-f0-9]{24}$/i.test(id));
  if (!ids.length) return items;
  const users = await User.find({ _id: { $in: ids } })
    .select("firstname lastname handle headline bio profileImage role roleDetail classYear status")
    .lean();
  const byId = new Map(users.map((user: any) => [String(user._id), user]));
  return items.map((item) => {
    const user: any = item?.owner?.userId && byId.get(String(item.owner.userId));
    if (!user || user.status === "DEACTIVE") return item;
    return {
      ...item,
      owner: {
        ...item.owner,
        mode: "member",
        name: [user.firstname, user.lastname].filter(Boolean).join(" ") || item.owner.name,
        avatar: user.profileImage || item.owner.avatar || "",
        bio: user.bio || item.owner.bio || "",
        headline: user.headline || "",
        handle: user.handle || "",
        role: roleLabel(user.role, user.roleDetail),
        classYear: user.classYear || null,
      },
    };
  });
}

async function notifyActionMails(
  feature: string,
  action: string,
  record: any,
  body: any,
  user: any
) {
  const firstname = (actorName(body, user) || "").split(" ")[0];
  const email = actorEmail(body, user);
  const title = titleOf(record);
  const admin = notifyAdmin();

  if (action === "applications" && feature === "jobs" && email) {
    safeMail(
      sendMail(email, "job-application-received", {
        firstname,
        jobTitle: title,
        company: record?.data?.company || record?.data?.employer || "",
      })
    );
    if (admin) {
      safeMail(
        sendMail(admin, "job-application-admin", {
          jobTitle: title,
          applicantName: actorName(body, user),
          applicantEmail: email,
          phone: body?.phone || "",
          notes: body?.coverLetter || body?.message || body?.notes || body?.note || "",
        })
      );
    }
  }

  if (action === "applications" && feature === "scholarships" && email) {
    safeMail(
      sendMail(email, "scholarship-application-received", {
        firstname,
        scholarshipTitle: title,
      })
    );
    if (admin) {
      safeMail(
        sendMail(admin, "scholarship-application-admin", {
          scholarshipTitle: title,
          applicantName: actorName(body, user),
          applicantEmail: email,
          program: body?.program || user?.program || "",
          notes: body?.message || body?.notes || "",
        })
      );
    }
  }

  if (action === "rsvp" && email) {
    safeMail(
      sendMail(email, "event-rsvp-confirmation", {
        firstname,
        eventTitle: title,
        when: record?.data?.date || record?.data?.when || record?.data?.startsAt || "",
        where: record?.data?.location || record?.data?.venue || record?.data?.where || "",
        guests: body?.guests || body?.partySize || "",
        eventUrl: `${process.env.WEB_URL || "https://nfsugnetwork.com"}/events/${record?.slug || ""}`,
      })
    );
  }

  if (action === "donations" && email) {
    safeMail(
      sendMail(email, "donation-thank-you", {
        firstname: body?.anonymous ? "" : firstname,
        campaignTitle: title,
        amount: body?.amount,
        reference: body?.reference || "",
      })
    );
  }

  if (action === "enquiries" && feature === "marketplace") {
    if (email) {
      safeMail(
        sendMail(email, "marketplace-enquiry-received", {
          firstname,
          listingTitle: title,
          message: body?.message || "",
        })
      );
    }
    const sellerEmail = record?.data?.contactEmail || record?.data?.sellerEmail || admin;
    if (sellerEmail) {
      safeMail(
        sendMail(sellerEmail, "marketplace-enquiry-seller", {
          sellerName: record?.data?.sellerName || record?.data?.ownerName || "",
          listingTitle: title,
          buyerName: actorName(body, user),
          buyerEmail: email,
          buyerPhone: body?.phone || "",
          message: body?.message || "",
          listingUrl: `${process.env.WEB_URL || "https://nfsugnetwork.com"}/marketplace/${record?.slug || ""}`,
        })
      );
    }
  }

  if (action === "join" && email) {
    safeMail(
      sendMail(email, "community-join-confirmation", {
        firstname,
        groupName: title,
        groupUrl: `${process.env.WEB_URL || "https://nfsugnetwork.com"}/${
          feature === "year-groups" ? "alumni/year-groups" : "community"
        }/${record?.slug || ""}`,
      })
    );
  }

  if (action === "requests" && feature === "mentors") {
    if (email) {
      safeMail(
        sendMail(email, "mentorship-request-received", {
          firstname,
          mentorName: title,
          message: body?.message || "",
        })
      );
    }
    const mentorEmail = record?.data?.email || record?.data?.contactEmail || admin;
    if (mentorEmail) {
      safeMail(
        sendMail(mentorEmail, "mentorship-request-mentor", {
          mentorName: title,
          menteeName: actorName(body, user),
          menteeEmail: email,
          focus: body?.focus || body?.topic || "",
          message: body?.message || "",
        })
      );
    }
  }

  if (action === "connect" && feature === "alumni-profiles") {
    const profileEmail = record?.data?.email || record?.data?.contactEmail;
    if (profileEmail) {
      safeMail(
        sendMail(profileEmail, "alumni-connect-request", {
          firstname: (record?.data?.name || title || "").split(" ")[0],
          requesterName: actorName(body, user),
          requesterEmail: email,
          message: body?.message || "",
          profileUrl: `${process.env.WEB_URL || "https://nfsugnetwork.com"}/alumni/${record?.slug || ""}`,
        })
      );
    }
  }
}


function present(record: any) {
  const data = record.data && typeof record.data === "object" && !Array.isArray(record.data) ? record.data : { value: record.data };
  return {
    ...data,
    id: record._id,
    feature: record.feature,
    slug: record.slug,
    postedAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function isYearGroupItem(item: any) {
  return Boolean(item?.isYearGroup) || item?.category === "year-groups" || /^class-of-\d{4}$/i.test(String(item?.slug || ""));
}

async function attachLiveMemberCounts(items: any[]) {
  if (!items.length) return items;
  const yearSlugs = new Set<string>();
  const years = new Set<number>();
  const openSlugs: string[] = [];
  items.forEach((item) => {
    if (isYearGroupItem(item)) {
      const year = Number(item.year) || Number(String(item.slug || "").match(/^class-of-(\d{4})$/i)?.[1] || 0);
      const slug = String(item.slug || (year ? `class-of-${year}` : ""));
      if (slug) yearSlugs.add(slug);
      if (year) years.add(year);
    } else if (item.slug) {
      openSlugs.push(String(item.slug));
    }
  });

  const yearCount = new Map<string, number>();
  if (yearSlugs.size || years.size) {
    const users = await User.find({
      status: { $ne: "DEACTIVE" },
      $or: [
        ...(years.size ? [{ classYear: { $in: Array.from(years) } }] : []),
        ...(yearSlugs.size ? [{ yearGroupSlug: { $in: Array.from(yearSlugs) } }] : []),
      ],
    }).select("classYear yearGroupSlug").lean();
    users.forEach((user: any) => {
      const keys = new Set<string>();
      if (user.classYear) keys.add(`class-of-${user.classYear}`);
      if (user.yearGroupSlug) keys.add(String(user.yearGroupSlug));
      keys.forEach((key) => yearCount.set(key, (yearCount.get(key) || 0) + 1));
    });
  }

  const openCount = new Map<string, number>();
  if (openSlugs.length) {
    const joined = await User.aggregate([
      { $match: { status: { $ne: "DEACTIVE" }, communitySlugs: { $in: openSlugs } } },
      { $unwind: "$communitySlugs" },
      { $match: { communitySlugs: { $in: openSlugs } } },
      { $group: { _id: "$communitySlugs", count: { $sum: 1 } } },
    ]);
    joined.forEach((row: any) => openCount.set(String(row._id), Number(row.count || 0)));
  }

  const next = items.map((item) => {
    if (isYearGroupItem(item)) {
      const year = Number(item.year) || Number(String(item.slug || "").match(/^class-of-(\d{4})$/i)?.[1] || 0);
      const slug = String(item.slug || (year ? `class-of-${year}` : ""));
      const count = yearCount.get(slug) || (year ? yearCount.get(`class-of-${year}`) : 0) || 0;
      return { ...item, memberCount: count, members: count };
    }
    const joined = openCount.get(String(item.slug || "")) || 0;
    const seeded = Array.isArray(item.members) ? item.members.length : 0;
    return { ...item, memberCount: Math.max(Number(item.memberCount || 0), joined, seeded) };
  });

  // Persist live counts so catalog/detail caches and public surfaces stay in sync
  await Promise.all(
    next.map(async (item) => {
      const slug = String(item.slug || "");
      if (!slug) return;
      const count = Number(item.memberCount || 0);
      const yearGroup = isYearGroupItem(item);
      try {
        await FeatureRecord.updateOne(
          { feature: "community", kind: "item", slug },
          { $set: yearGroup
            ? { "data.memberCount": count, "data.members": count }
            : { "data.memberCount": count } },
        );
        if (yearGroup) {
          await FeatureRecord.updateOne(
            { feature: "year-groups", kind: "item", slug },
            { $set: { "data.memberCount": count, "data.members": count } },
          );
        }
      } catch {
        /* non-blocking */
      }
    }),
  );

  return next;
}

const computedKeys = [
  "id",
  "_id",
  "feature",
  "postedAt",
  "updatedAt",
  "notifySubscribers",
  "broadcastAudience",
  "forceBroadcast",
];

function recordData(body: any) {
  const data = { ...(body || {}) };
  computedKeys.forEach((key) => delete data[key]);
  return data;
}

function wantsBroadcast(body: any) {
  const value = body?.notifySubscribers;
  return value === true || value === "true" || value === 1 || value === "1";
}

function broadcastAudience(body: any): BroadcastAudience {
  const value = String(body?.broadcastAudience || "all").toLowerCase();
  if (value === "subscribers" || value === "members") return value;
  return "all";
}

async function maybeBroadcast(feature: string, record: any, body: any, options: { force?: boolean } = {}) {
  if (!isBroadcastable(feature) || !record) return null;
  if (record?.data?.visibility === "draft") return null;
  if (!wantsBroadcast(body) && !options.force) return null;
  return broadcastFeatureRecord({
    feature,
    record,
    audience: broadcastAudience(body),
    force: Boolean(options.force || body?.forceBroadcast),
  });
}

function isDraft(record: any) {
  return record?.data?.visibility === "draft";
}

// Drafts are only returned to admins who explicitly ask for them, so the public site never shows them
function wantsDrafts(req: Request) {
  return Boolean(req.query.drafts) && req["currentUser"]?.role === "ADMIN";
}

function slugify(value: string) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || `item-${Date.now()}`;
}

/** Next free slug for the feature (base, base-2, base-3, ...) so creating never replaces an existing record. */
export async function uniqueSlug(feature: string, base: string) {
  const taken = new Set(
    (await FeatureRecord.find({ feature, kind: "item", slug: new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(-\\d+)?$`) }).select("slug").lean())
      .map((item: any) => item.slug),
  );
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export class FeatureController {
  static manifest(req: Request, res: Response) {
    return res.json({
      status: true,
      message: "Feature APIs",
      response: featureDefinitions,
    });
  }

  static async list(feature: string, req: Request, res: Response) {
    try {
      const [items, config] = await Promise.all([
        FeatureRecord.find({ feature, kind: "item" }).sort({ createdAt: 1 }),
        FeatureRecord.findOne({ feature, kind: "config", slug: "main" }),
      ]);
      const query = String(req.query.q || "").toLowerCase();
      const filters = { ...req.query };
      delete filters.q;
      delete filters.drafts;
      const includeDrafts = wantsDrafts(req);
      let response = items.filter((item) => includeDrafts || !isDraft(item)).map(present);
      if (query) {
        response = response.filter((item) => JSON.stringify(item).toLowerCase().includes(query));
      }
      Object.entries(filters).forEach(([key, value]) => {
        if (!value) return;
        response = response.filter((item) => String(item[key] || "").toLowerCase() === String(value).toLowerCase());
      });
      if (feature === "community" || feature === "year-groups") {
        response = await attachLiveMemberCounts(response);
      }
      response = await enrichLinkedUserProfiles(feature, response);
      if (feature === "marketplace") response = await enrichMarketplaceOwners(response);
      if (feature === "mentors") {
        response = response.filter((item) => item.mentorshipAvailable !== false);
      }
      return res.json({
        status: true,
        message: `${feature} loaded`,
        response,
        settings: config?.data || {},
        total: response.length,
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async detail(feature: string, req: Request, res: Response) {
    try {
      const record = await FeatureRecord.findOne({ feature, kind: "item", slug: req.params.slug });
      if (!record || (isDraft(record) && !wantsDrafts(req))) return res.status(404).json({ status: false, message: "Not found" });
      const response: any = present(record);
      if (feature === "community" || feature === "year-groups") {
        const year = Number(response.year) || Number(String(response.slug || "").match(/^class-of-(\d{4})$/i)?.[1]) || null;
        const slug = String(response.slug || "");
        if (response.isYearGroup || year || /^class-of-\d{4}$/i.test(slug)) {
          const query: any = { status: { $ne: "DEACTIVE" } };
          if (slug && year) query.$or = [{ yearGroupSlug: slug }, { classYear: year }];
          else if (slug) query.yearGroupSlug = slug;
          else if (year) query.classYear = year;
          const users = await User.find(query)
            .select("firstname lastname email handle headline bio location organisation program profileImage classYear hidePersonalDetails role roleDetail")
            .limit(5000)
            .lean();
          const fromUsers = users.map((user: any) => {
            const name = [user.firstname, user.lastname].filter(Boolean).join(" ");
            if (user.hidePersonalDetails) {
              return {
                id: String(user._id),
                name,
                slug: user.handle || String(user._id),
                handle: user.handle || "",
                avatar: user.profileImage || "",
                image: user.profileImage || "",
                profileImage: user.profileImage || "",
                classYear: user.classYear || year,
                hidePersonalDetails: true,
                role: "Member",
              };
            }
            return {
              id: String(user._id),
              name,
              slug: user.handle || String(user._id),
              handle: user.handle || "",
              email: user.email,
              headline: user.headline || "",
              bio: user.bio || "",
              location: user.location || "",
              organisation: user.organisation || "",
              program: user.program || "",
              avatar: user.profileImage || "",
              image: user.profileImage || "",
              profileImage: user.profileImage || "",
              classYear: user.classYear || year,
              role: roleLabel(user.role, user.roleDetail),
              hidePersonalDetails: false,
            };
          });
          const seeded = Array.isArray(response.members) ? response.members : [];
          const seen = new Set<string>();
          const members: any[] = [];
          for (const member of [...fromUsers, ...seeded]) {
            const key = String(member.email || member.handle || member.name || member.id || "").trim().toLowerCase();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            members.push(member);
          }
          response.members = members;
          response.memberCount = members.length;
          if (!Array.isArray(response.messages)) response.messages = [];
          const count = members.length;
          await FeatureRecord.updateOne(
            { _id: record._id },
            { $set: {
              "data.memberCount": count,
              ...(feature === "year-groups" ? { "data.members": count } : {}),
            } },
          );
          if (feature === "community") {
            await FeatureRecord.updateOne(
              { feature: "year-groups", kind: "item", slug },
              { $set: { "data.memberCount": count, "data.members": count } },
            );
          } else if (feature === "year-groups") {
            await FeatureRecord.updateOne(
              { feature: "community", kind: "item", slug },
              { $set: { "data.memberCount": count, "data.members": count } },
            );
          }
        }
      }
      let [enriched] = await enrichLinkedUserProfiles(feature, [response]);
      if (feature === "marketplace") [enriched] = await enrichMarketplaceOwners([enriched || response]);
      return res.json({ status: true, message: `${feature} loaded`, response: enriched || response });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async settings(feature: string, req: Request, res: Response) {
    try {
      const record = await FeatureRecord.findOne({ feature, kind: "config", slug: "main" });
      return res.json({ status: true, message: `${feature} settings loaded`, response: record?.data || {} });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async updateSettings(feature: string, req: Request, res: Response) {
    try {
      if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        return res.status(400).json({ status: false, message: "Settings must be an object" });
      }
      const record = await FeatureRecord.findOneAndUpdate(
        { feature, kind: "config", slug: "main" },
        { data: req.body },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      return res.json({ status: true, message: `${feature} settings saved`, response: record.data || {} });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async create(feature: string, req: Request, res: Response) {
    try {
      if (feature === "marketplace") {
        const invalid = prepareMarketplaceBody(req.body);
        if (invalid) return res.status(400).json({ status: false, message: invalid });
      }
      const base = slugify(req.body.slug || req.body.title || req.body.name || (req.body.year ? `class-of-${req.body.year}` : "") || req.body.id);
      if (feature === "year-groups" && await FeatureRecord.exists({ feature, kind: "item", slug: base })) {
        return res.status(409).json({ status: false, message: "That year group already exists. Edit it instead." });
      }
      const slug = await uniqueSlug(feature, base);
      const record = await FeatureRecord.create({ feature, kind: "item", slug, data: { ...recordData(req.body), slug } });
      const broadcast = await maybeBroadcast(feature, record, req.body);
      return res.status(201).json({
        status: true,
        message: `${feature} saved`,
        response: present(record),
        broadcast: broadcast || undefined,
      });
    } catch (error) {
      if (error && error.code === 11000) return res.status(409).json({ status: false, message: "Slug already exists" });
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async update(feature: string, req: Request, res: Response) {
    try {
      const record = await FeatureRecord.findOne({ feature, kind: "item", slug: req.params.slug });
      if (!record) return res.status(404).json({ status: false, message: "Not found" });
      if (feature === "marketplace") {
        const invalid = prepareMarketplaceBody(req.body, record.data);
        if (invalid) return res.status(400).json({ status: false, message: invalid });
      }
      if (req.body.slug) record.slug = slugify(req.body.slug);
      record.data = { ...(record.data || {}), ...recordData(req.body), slug: record.slug };
      record.markModified("data");
      await record.save();
      const broadcast = await maybeBroadcast(feature, record, req.body);
      return res.json({
        status: true,
        message: `${feature} updated`,
        response: present(record),
        broadcast: broadcast || undefined,
      });
    } catch (error) {
      if (error && error.code === 11000) return res.status(409).json({ status: false, message: "Slug already exists" });
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async broadcast(feature: string, req: Request, res: Response) {
    try {
      if (!isBroadcastable(feature)) {
        return res.status(400).json({ status: false, message: "This feature does not support email broadcasts" });
      }
      const record = await FeatureRecord.findOne({ feature, kind: "item", slug: req.params.slug });
      if (!record) return res.status(404).json({ status: false, message: "Not found" });
      if (record.data?.visibility === "draft") {
        return res.status(400).json({ status: false, message: "Publish the record before broadcasting" });
      }
      const result = await broadcastFeatureRecord({
        feature,
        record,
        audience: broadcastAudience(req.body || {}),
        force: true,
      });
      return res.json({
        status: true,
        message: result.skipped
          ? `Broadcast skipped (${result.reason})`
          : `Broadcast sent to ${result.sent} recipient${result.sent === 1 ? "" : "s"}`,
        response: present(record),
        broadcast: result,
      });
    } catch (error) {
      console.error("[broadcast]", error);
      return res.status(500).json({ status: false, message: "Unable to send broadcast" });
    }
  }

  static async remove(feature: string, req: Request, res: Response) {
    try {
      const record = await FeatureRecord.findOneAndDelete({ feature, kind: "item", slug: req.params.slug });
      if (!record) return res.status(404).json({ status: false, message: "Not found" });
      return res.json({ status: true, message: `${feature} deleted` });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async action(feature: string, action: string, req: Request, res: Response) {
    try {
      const allowed = featureDefinitions.find((item) => item.feature === feature)?.actions || [];
      if (!allowed.includes(action)) return res.status(404).json({ status: false, message: "Unknown action" });

      const record = await FeatureRecord.findOne({ feature, kind: "item", slug: req.params.slug });
      if (!record && (action === "donations" || action === "join")) {
        return res.status(404).json({ status: false, message: "Not found" });
      }

      if (record && action === "donations") {
        const amount = Number(req.body.amount);
        if (!amount || amount < 1) return res.status(400).json({ status: false, message: "A valid donation amount is required" });
        if (!req.body.email) return res.status(400).json({ status: false, message: "Email is required" });
        record.data.raised = Number(record.data.raised || 0) + amount;
        record.data.donorCount = Number(record.data.donorCount || 0) + 1;
        const anonymous = Boolean(req.body.anonymous);
        const supporters = Array.isArray(record.data.recentSupporters) ? record.data.recentSupporters : [];
        record.data.recentSupporters = [
          {
            id: `donation-${Date.now().toString(36)}`,
            name: anonymous ? "Anonymous Supporter" : String(req.body.fullName || "Supporter").trim(),
            amount,
            anonymous,
            date: new Date().toISOString(),
          },
          ...supporters,
        ];
        if (record.data.goal) {
          record.data.percent = Math.min(100, Math.round((record.data.raised / record.data.goal) * 1000) / 10);
        }
        record.markModified("data");
        await record.save();
      }

      if (record && action === "join") {
        const yearGroup = feature === "year-groups"
          || Boolean(record.data?.isYearGroup)
          || record.data?.category === "year-groups"
          || /^class-of-\d{4}$/i.test(String(record.slug || ""));
        if (yearGroup) {
          return res.status(400).json({
            status: false,
            message: "Year groups are assigned automatically from your class year",
          });
        }
        record.data.joined = true;
        record.data.isJoined = true;
        record.data.joinStatus = "Joined";
        record.data.members = Number(record.data.members || record.data.memberCount || 0) + 1;
        record.data.memberCount = record.data.members;
        record.markModified("data");
        await record.save();
      }

      const targetSlug = req.params.slug === "new" || req.params.slug === "_"
        ? String(req.body?.slug || req.body?.title || action || "submission")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 80) || action
        : req.params.slug;

      const payload: any = { ...(req.body || {}) };
      if (feature === "jobs" && action === "applications" && payload.includeCv !== false && req["currentUser"]?.id) {
        const applicant = await User.findById(req["currentUser"].id).select(
          "firstname lastname email phoneNumber headline bio location organisation industry address city country program classYear skills education experience achievements certifications languages socials cvTemplate profileImage"
        ).lean();
        payload.cv = payload.cv || cvSnapshot(applicant);
        payload.cvAttached = Boolean(payload.cv);
        if (!payload.coverLetter && payload.note) payload.coverLetter = payload.note;
      }

      const interaction = await Interaction.create({
        feature,
        action,
        targetSlug,
        actorId: req["currentUser"]?.id || null,
        payload,
        status: ["submissions", "tips", "applications", "enquiries", "requests"].includes(action) ? "NEW" : undefined,
      });

      await notifyActionMails(feature, action, record, payload, req["currentUser"]);

      return res.status(201).json({
        status: true,
        message: `${action} saved`,
        response: { id: interaction._id, item: record ? present(record) : null },
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async newsletter(req: Request, res: Response) {
    try {
      if (!req.body.email) return res.status(400).json({ status: false, message: "Email is required" });
      const email = String(req.body.email).trim().toLowerCase();
      const interaction = await Interaction.create({
        feature: "newsletter",
        action: "subscribe",
        payload: { email },
        actorId: req["currentUser"]?.id || null,
      });
      safeMail(sendMail(email, "newsletter-welcome", { email, firstname: req.body.name || "" }));
      return res.status(201).json({ status: true, message: "Subscribed", response: { id: interaction._id } });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }
}
