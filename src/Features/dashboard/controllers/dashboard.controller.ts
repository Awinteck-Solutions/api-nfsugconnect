import { Request, Response } from "express";
import User from "../../auth/schema/user.schema";
import FeatureRecord from "../../features/schema/feature-record.schema";
import Interaction from "../../features/schema/interaction.schema";
import { ACADEMIC_ROLES, MEMBER_ROLES, Roles, roleLabel } from "../../auth/enums/roles.enum";
import { interactionsFor } from "../../access/controllers/admin-data.controller";

const highlightFields = ["date", "time", "location", "campus", "company", "type", "category", "deadline", "amount", "salary", "format", "role", "position", "year", "goal", "raised"];

const highlightsByRole = {
  [Roles.STUDENT]: [
    { feature: "events", label: "Upcoming events" },
    { feature: "scholarships", label: "Scholarships" },
    { feature: "jobs", label: "Jobs & internships" },
    { feature: "resources", label: "Study resources" },
  ],
  [Roles.ALUMNI]: [
    { feature: "events", label: "Upcoming events" },
    { feature: "jobs", label: "Career opportunities" },
    { feature: "support", label: "Giving campaigns" },
  ],
  [Roles.LECTURER]: [
    { feature: "events", label: "Upcoming events" },
    { feature: "resources", label: "Teaching resources" },
    { feature: "scholarships", label: "Scholarships to share" },
    { feature: "news", label: "Department news" },
  ],
  [Roles.PARTNER]: [
    { feature: "events", label: "Upcoming events" },
    { feature: "marketplace", label: "Marketplace" },
    { feature: "jobs", label: "Jobs & internships" },
    { feature: "support", label: "Giving campaigns" },
  ],
  [Roles.OTHER]: [
    { feature: "events", label: "Upcoming events" },
    { feature: "news", label: "Department news" },
    { feature: "marketplace", label: "Marketplace" },
    { feature: "jobs", label: "Opportunities" },
  ],
};

function recordBlob(data: any) {
  try {
    return JSON.stringify(data || {}).toLowerCase();
  } catch {
    return "";
  }
}

function relevanceScore(feature: string, data: any, user: any) {
  const blob = recordBlob(data);
  let score = 1;
  const program = String(user.program || "").trim().toLowerCase();
  if (program.length > 2 && blob.includes(program)) score += 4;
  if (user.classYear && blob.includes(String(user.classYear))) score += 3;

  const studentSignal = /\bstudent\b|undergraduate|\bug\b|intern|part[ -]?time|campus|lab manual|past question|flashcard|walkthrough/.test(blob);
  const alumniSignal = /\balumni\b|reunion|mentorship|\bmentor\b|giving|donation|full[ -]?time|postgraduate|year group|career/.test(blob);
  const studentOnly = user.role === Roles.STUDENT && !user.alsoAlumni;
  const alumniOnly = user.role === Roles.ALUMNI;

  if (studentOnly) {
    if (studentSignal) score += 2;
    if (alumniSignal && !studentSignal) score -= 5;
    if (feature === "scholarships" && /postgraduate|phd/.test(blob) && !/undergraduate/.test(blob)) score -= 5;
  }
  if (alumniOnly) {
    if (alumniSignal) score += 2;
    if (/lab manual|past question|flashcard|walkthrough/.test(blob) && !alumniSignal) score -= 5;
    if (feature === "scholarships" && /^undergraduate$/i.test(String(data.levelOfStudy || "")) && !alumniSignal) score -= 4;
  }
  if (user.role === Roles.STUDENT && user.alsoAlumni && (studentSignal || alumniSignal)) score += 1;
  return score;
}

function plainNotice(value: unknown) {
  return String(value || "")
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr)>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function slimRecord(record: any) {
  const data = record.data || {};
  const text = plainNotice(data.excerpt || data.description || data.summary || data.bio || "");
  const meta: any = {};
  highlightFields.forEach((key) => {
    if (data[key] !== undefined && data[key] !== null && data[key] !== "" && typeof data[key] !== "object") meta[key] = data[key];
  });
  return {
    slug: record.slug,
    title: data.title || data.name || data.label || record.slug,
    image: data.image || data.cover || data.avatar || data.thumbnail || "",
    text: String(text).slice(0, 180),
    meta,
  };
}

function lastMonths(count: number) {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (count - 1 - index), 1);
    return { key: `${date.getFullYear()}-${date.getMonth() + 1}`, label: date.toLocaleString("en", { month: "short" }), start: date };
  });
}


const leaderRole = /admin|moderator|host|lead|\brep\b/i;

function cleanAttachment(value: any) {
  if (!value || typeof value !== "object") return null;
  const type = value.type === "image" || value.type === "file" ? value.type : "";
  const url = String(value.url || "").trim().slice(0, 500);
  if (!type || !/^https?:\/\//i.test(url)) return null;
  return {
    type,
    url,
    name: String(value.name || "").trim().slice(0, 180),
    size: Number(value.size) || 0,
  };
}

function presentRecord(record: any) {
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

function personKey(value: string) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function publicProfile(user: any) {
  const name = [user.firstname, user.lastname].filter(Boolean).join(" ");
  if (user.hidePersonalDetails) {
    return {
      name,
      profileImage: user.profileImage || "",
      avatar: user.profileImage || "",
      hidePersonalDetails: true,
      classYear: user.classYear || null,
      headline: "",
      bio: "",
      about: "",
      location: "",
      organisation: "",
      interests: "",
      program: "",
      socials: {},
    };
  }
  const socials = user?.socials && typeof user.socials === "object" ? user.socials : {};
  return {
    name,
    headline: user.headline || "",
    bio: user.bio || "",
    about: user.bio || "",
    location: user.location || "",
    organisation: user.organisation || "",
    interests: Array.isArray(user.interests) ? user.interests.join(", ") : (user.interests || ""),
    program: user.program || "",
    profileImage: user.profileImage || "",
    classYear: user.classYear || null,
    hidePersonalDetails: false,
    socials,
  };
}

async function enrichMembers(members: any[]) {
  const list = Array.isArray(members) ? members : [];
  if (!list.length) return list;
  const handles = Array.from(new Set(list.map((member) => String(member.handle || "").replace(/^@/, "").trim()).filter(Boolean)));
  const emails = Array.from(new Set(list.map((member) => String(member.email || "").trim().toLowerCase()).filter(Boolean)));
  const nameQueries = list.map((member) => {
    const parts = String(member.name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return null;
    return { firstname: new RegExp(`^${parts[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), lastname: new RegExp(`^${parts.slice(1).join(" ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") };
  }).filter(Boolean);
  const or = [
    ...(handles.length ? [{ handle: { $in: handles } }] : []),
    ...(emails.length ? [{ email: { $in: emails } }] : []),
    ...nameQueries,
  ];
  if (!or.length) return list;
  const users: any[] = await User.find({ $or: or })
    .select("firstname lastname email handle headline bio location organisation interests socials program profileImage classYear hidePersonalDetails")
    .limit(list.length + 4)
    .lean();
  const byHandle = new Map(users.map((user) => [personKey(user.handle), user]));
  const byEmail = new Map(users.map((user) => [personKey(user.email), user]));
  const byName = new Map(users.map((user) => [personKey([user.firstname, user.lastname].filter(Boolean).join(" ")), user]));
  return list.map((member) => {
    const handle = personKey(String(member.handle || "").replace(/^@/, ""));
    const match = byHandle.get(handle) || byEmail.get(personKey(member.email)) || byName.get(personKey(member.name));
    if (!match) return member;
    const profile = publicProfile(match);
    return {
      ...member,
      ...profile,
      name: profile.name || member.name || [match.firstname, match.lastname].filter(Boolean).join(" "),
      avatar: profile.profileImage || member.avatar || "",
      image: profile.profileImage || member.image || "",
      slug: member.slug || match.handle || undefined,
      email: match.email,
    };
  });
}

async function membersForYearGroup(yearGroup: any, community: any) {
  const seeded = Array.isArray(community?.members) ? community.members : [];
  const year = Number(yearGroup?.year);
  const slug = String(yearGroup?.slug || community?.slug || "");
  const query: any = { status: { $ne: "DEACTIVE" } };
  if (slug && year) {
    query.$or = [{ yearGroupSlug: slug }, { classYear: year }];
  } else if (slug) {
    query.yearGroupSlug = slug;
  } else if (year) {
    query.classYear = year;
  } else {
    return enrichMembers(seeded);
  }
  const registered: any[] = await User.find(query)
    .select("firstname lastname email handle headline bio location organisation interests socials program profileImage classYear hidePersonalDetails role roleDetail")
    .limit(5000)
    .lean();
  const fromUsers = registered.map((user) => {
    const profile = publicProfile(user);
    return {
      id: String(user._id),
      name: profile.name || "Member",
      handle: user.handle || "",
      slug: user.handle || String(user._id),
      email: user.email,
      role: roleLabel(user.role, user.roleDetail),
      headline: profile.headline,
      program: profile.program,
      classYear: profile.classYear,
      avatar: profile.profileImage,
      image: profile.profileImage,
      hidePersonalDetails: Boolean(user.hidePersonalDetails),
      ...profile,
    };
  });
  const seen = new Set<string>();
  const merged: any[] = [];
  for (const member of [...fromUsers, ...seeded]) {
    const key = personKey(member.email) || personKey(member.handle) || personKey(member.name) || member.id;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(member);
  }
  return enrichMembers(merged);
}

function resolveMembership(user: any, community: any, yearGroup: any) {
  const fullName = personKey([user.firstname, user.lastname].filter(Boolean).join(" "));
  const members = Array.isArray(community?.members) ? community.members : [];
  const member = members.find((item: any) => {
    if (user.email && item.email && personKey(item.email) === personKey(user.email)) return true;
    if (user.handle && item.handle && personKey(item.handle) === personKey(user.handle)) return true;
    if (fullName && item.name && personKey(item.name) === fullName) return true;
    return false;
  }) || null;
  const adminNames = Array.isArray(yearGroup?.admins) ? yearGroup.admins.map(personKey) : [];
  const managed = new Set((Array.isArray(user.managedCommunitySlugs) ? user.managedCommunitySlugs : []).map((slug: string) => String(slug)));
  const communitySlug = String(community?.slug || yearGroup?.communitySlug || yearGroup?.slug || "");
  const isLeader = Boolean(
    (member?.role && leaderRole.test(String(member.role)))
    || (fullName && adminNames.includes(fullName))
    || (communitySlug && managed.has(communitySlug))
  );
  return {
    member,
    isLeader,
    role: member?.role || (isLeader ? "Admin" : "Member"),
  };
}

function yearGroupSeedData(year: number) {
  const slug = `class-of-${year}`;
  return {
    yearGroup: {
      id: `yg-${year}`,
      slug,
      year,
      program: "Nutrition & Food Science",
      cover: "",
      coverMode: "gradient",
      members: 0,
      memberCount: 0,
      admins: [],
      activity: "",
      description: `Official year group for the Class of ${year} — alumni of the Department of Nutrition and Food Science, University of Ghana.`,
      communitySlug: slug,
      joined: false,
      isYearGroup: true,
    },
    community: {
      id: `yg-${year}`,
      slug,
      title: `Class of ${year}`,
      description: `Official year group for the Class of ${year} — alumni of the Department of Nutrition and Food Science, University of Ghana.`,
      tags: ["Alumni", `Class of ${year}`, "Year Group"],
      category: "year-groups",
      image: "",
      coverMode: "gradient",
      year,
      hostName: "Year group",
      hostDisplayName: "Year group",
      hostAvatar: "",
      location: "University of Ghana, Legon · NFS Alumni",
      joinStatus: "Open To Join",
      longDescription: `Official year group for the Class of ${year} — alumni of the Department of Nutrition and Food Science, University of Ghana.`,
      memberCount: 0,
      isJoined: false,
      isLive: false,
      liveLabel: null,
      eventSlugs: [],
      members: [],
      isYearGroup: true,
      settings: {
        fullName: `Class of ${year}`,
        handle: `@class-of-${year}`,
        about: `Official year group for the Class of ${year}.`,
        location: "University of Ghana, Legon",
      },
    },
  };
}

/** Create year-group + community FeatureRecords when a member has a class year with no matching records. */
export async function ensureYearGroupRecords(classYear: unknown, yearGroupSlug?: unknown) {
  const year = Number(classYear) || Number(String(yearGroupSlug || "").match(/^class-of-(\d{4})$/i)?.[1] || 0);
  if (!Number.isFinite(year) || year < 1960 || year > new Date().getFullYear() + 6) return null;
  const slug = String(yearGroupSlug || `class-of-${year}`).toLowerCase();
  const seed = yearGroupSeedData(year);
  const [yearRecord, communityRecord] = await Promise.all([
    FeatureRecord.findOneAndUpdate(
      { feature: "year-groups", kind: "item", slug },
      { $setOnInsert: { feature: "year-groups", kind: "item", slug, data: { ...seed.yearGroup, slug, year, communitySlug: slug } } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ),
    FeatureRecord.findOneAndUpdate(
      { feature: "community", kind: "item", slug },
      { $setOnInsert: { feature: "community", kind: "item", slug, data: { ...seed.community, slug, year } } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ),
  ]);
  return { yearRecord, communityRecord, year, slug };
}

async function loadYearGroupBundle(user: any, options: { create?: boolean } = {}) {
  const yearGroups = await FeatureRecord.find({ feature: "year-groups", kind: "item" });
  let yearRecord = null as any;
  if (user.yearGroupSlug) {
    yearRecord = yearGroups.find((item) => item.slug === user.yearGroupSlug) || null;
  }
  if (!yearRecord && user.classYear) {
    yearRecord = yearGroups.find((item) => Number(item.data?.year) === Number(user.classYear)) || null;
  }
  if (!yearRecord && options.create !== false && (user.classYear || user.yearGroupSlug)) {
    const created = await ensureYearGroupRecords(user.classYear, user.yearGroupSlug);
    yearRecord = created?.yearRecord || null;
    if (yearRecord && !user.yearGroupSlug) {
      await User.updateOne({ _id: user._id }, { $set: { yearGroupSlug: created.slug } });
      user.yearGroupSlug = created.slug;
    }
  }
  if (!yearRecord) return null;

  const yearGroup = presentRecord(yearRecord);
  const communitySlug = yearGroup.communitySlug || yearGroup.slug;
  let communityRecord = await FeatureRecord.findOne({ feature: "community", kind: "item", slug: communitySlug });
  if (!communityRecord) {
    const created = await ensureYearGroupRecords(yearGroup.year || user.classYear, communitySlug);
    communityRecord = created?.communityRecord || null;
  }
  if (!communityRecord) {
    return { yearGroup, community: null, membership: { member: null, isLeader: false, role: "Member" }, upcomingEvents: [] };
  }
  const community = presentRecord(communityRecord);
  const eventSlugs = Array.isArray(community.eventSlugs) ? community.eventSlugs : [];
  const eventRecords = eventSlugs.length
    ? await FeatureRecord.find({ feature: "events", kind: "item", slug: { $in: eventSlugs } })
    : [];
  const bySlug = new Map(eventRecords.map((item) => [item.slug, presentRecord(item)]));
  const upcomingEvents = eventSlugs.map((slug: string) => bySlug.get(slug)).filter(Boolean);
  const members = await membersForYearGroup(yearGroup, community);
  community.members = members;
  community.memberCount = members.length;
  if (Number(communityRecord.data?.memberCount || 0) !== members.length) {
    await FeatureRecord.updateOne(
      { _id: communityRecord._id },
      { $set: { "data.memberCount": members.length, "data.members": [] } },
    );
    await FeatureRecord.updateOne(
      { _id: yearRecord._id },
      { $set: { "data.memberCount": members.length, "data.members": members.length } },
    );
  }
  const membership = resolveMembership(user, community, yearGroup);
  const yearText = String(yearGroup.year || "");
  const supportRecords = await FeatureRecord.find({
    feature: "support",
    kind: "item",
    $or: [{ "data.visibility": { $exists: false } }, { "data.visibility": { $ne: "draft" } }],
  }).sort({ updatedAt: -1 }).limit(24);
  const campaigns = supportRecords
    .map((record) => presentRecord(record))
    .filter((item) => {
      const blob = recordBlob(item);
      return (yearText && blob.includes(yearText)) || (communitySlug && blob.includes(String(communitySlug).toLowerCase()));
    })
    .slice(0, 4);
  const interactions = eventSlugs.length
    ? await Interaction.find({ targetSlug: { $in: eventSlugs }, action: { $in: ["rsvp", "donations", "join"] } }).sort({ createdAt: -1 }).limit(8).lean()
    : [];
  const activity = [
    ...upcomingEvents.slice(0, 4).map((event: any) => ({
      kind: /meetup|reunion|social|mixer/i.test(`${event.title} ${event.format} ${event.category}`) ? "meetup" : "event",
      title: event.title,
      slug: event.slug,
      date: event.date || "",
      image: event.image || event.cover || "",
      text: event.location || event.format || "",
    })),
    ...campaigns.map((campaign: any) => ({
      kind: "giving",
      title: campaign.title,
      slug: campaign.slug,
      text: [campaign.raised, campaign.goal].filter(Boolean).length ? `${campaign.raised || "0"} raised · ${campaign.goal || "goal open"}` : "Giving campaign",
    })),
    ...interactions.map((item: any) => ({
      kind: item.action,
      title: item.payload?.title || item.targetSlug,
      text: item.action === "donations" ? "A classmate supported a class campaign" : item.action === "rsvp" ? "A classmate is going" : "A classmate joined",
      createdAt: item.createdAt,
    })),
  ];
  return { yearGroup, community: { ...community, upcomingEvents, campaigns, activity }, membership, upcomingEvents };
}

function isYearGroupCommunity(record: any) {
  return Boolean(record?.data?.isYearGroup) || /^class-of-\d+$/.test(String(record?.slug || ""));
}

function communityCard(record: any) {
  const item = presentRecord(record);
  const members = Array.isArray(item.members) ? item.members : [];
  return {
    slug: item.slug,
    title: item.title || item.slug,
    image: item.image || "",
    description: item.description || "",
    category: item.category || "",
    memberCount: Number(item.memberCount || members.length || 0),
    isYearGroup: isYearGroupCommunity(record),
  };
}

function memberMatchesUser(user: any, member: any) {
  if (member?.id && String(member.id) === String(user._id)) return true;
  if (user.email && member?.email && personKey(member.email) === personKey(user.email)) return true;
  if (user.handle && member?.handle && personKey(member.handle) === personKey(user.handle)) return true;
  const fullName = personKey([user.firstname, user.lastname].filter(Boolean).join(" "));
  return Boolean(fullName && member?.name && personKey(member.name) === fullName);
}

async function loadCommunityCircles(user: any, yearGroupBundle: any) {
  const records = await FeatureRecord.find({ feature: "community", kind: "item" });
  const yearSlug = yearGroupBundle?.community?.slug || "";
  const joined = new Set((Array.isArray(user.communitySlugs) ? user.communitySlugs : []).map((slug: string) => String(slug)));
  const circles: any[] = [];
  const directory: any[] = [];
  for (const record of records) {
    const card = communityCard(record);
    if (card.slug === yearSlug) {
      const liveMembers = yearGroupBundle?.community?.members || [];
      circles.push({
        ...card,
        members: liveMembers,
        memberCount: Number(yearGroupBundle?.community?.memberCount || liveMembers.length || card.memberCount || 0),
        automatic: true,
        isYearGroup: true,
      });
      continue;
    }
    if (card.isYearGroup) continue;
    if (joined.has(card.slug)) {
      const members = await enrichMembers(Array.isArray(record.data?.members) ? record.data.members : []);
      circles.push({ ...card, members, automatic: false, isYearGroup: false });
    } else {
      directory.push(card);
    }
  }
  circles.sort((a, b) => Number(b.automatic) - Number(a.automatic) || String(a.title).localeCompare(String(b.title)));
  directory.sort((a, b) => String(a.title).localeCompare(String(b.title)));
  return { circles, directory, groupSlugs: circles.map((circle) => circle.slug) };
}

const defaultNotificationPrefs = {
  email: true,
  newsletter: true,
  chat: true,
  events: true,
  scholarships: true,
  resources: true,
  jobs: true,
  giving: true,
};

function notificationPrefs(user: any) {
  return { ...defaultNotificationPrefs, ...(user?.notificationPrefs || {}) };
}

function graduatedYear(classYear: unknown) {
  const year = Number(classYear);
  return Number.isFinite(year) && year > 0 && year <= new Date().getFullYear();
}

/** Lets an admin load the member dashboard as another member type. Changes stay in memory and are never saved. */
function applyAdminPreview(user: any, query: any) {
  if (user.role !== Roles.ADMIN) return null;
  const role = String(query?.viewAs || "").toUpperCase() as Roles;
  if (!MEMBER_ROLES.includes(role)) return null;
  const year = Number(query?.viewAsYear);
  const academic = ACADEMIC_ROLES.includes(role);
  const classYear = academic && Number.isInteger(year) && year >= 1950 && year <= new Date().getFullYear() + 10 ? year : null;
  user.role = role;
  user.classYear = classYear;
  user.yearGroupSlug = classYear ? `class-of-${classYear}` : null;
  user.alsoAlumni = role === Roles.ALUMNI;
  if (role === Roles.OTHER && !user.roleDetail) user.roleDetail = "Guest";
  return { role, classYear };
}

async function applyGraduation(user: any) {
  if (user.role === Roles.STUDENT && graduatedYear(user.classYear)) {
    user.role = Roles.ALUMNI;
    user.alsoAlumni = true;
    await user.save();
  }
}

function buildNotices({ user, prefs, highlights, messages, yearGroupBundle, seenAt }: any) {
  const notices: any[] = [];
  const allow = (feature: string) => {
    if (feature === "events") return prefs.events !== false;
    if (feature === "scholarships") return prefs.scholarships !== false;
    if (feature === "resources") return prefs.resources !== false;
    if (feature === "jobs") return prefs.jobs !== false;
    if (feature === "support") return prefs.giving !== false;
    return true;
  };
  if (prefs.chat !== false) {
    messages
      .filter((item: any) => String(item.actorId || "") !== String(user._id))
      .slice(-6)
      .forEach((item: any) => {
        const created = new Date(item.createdAt).getTime();
        notices.push({
          id: `chat:${item._id}`,
          type: "chat",
          title: item.payload?.authorName ? `${item.payload.authorName} sent a message` : "New message",
          body: plainNotice(item.payload?.text) || "Open messaging to read it.",
          createdAt: item.createdAt,
          threadId: item.targetSlug || "",
          unread: created > seenAt,
        });
      });
  }
  (highlights || []).forEach((section: any) => {
    if (!allow(section.feature)) return;
    (section.items || []).slice(0, 2).forEach((item: any) => {
      notices.push({
        id: `${section.feature}:${item.slug}`,
        type: section.feature,
        title: plainNotice(item.title),
        body: plainNotice(item.text) || section.label,
        path: noticePath(section.feature, item.slug),
        unread: !seenAt,
      });
    });
  });
  if (prefs.events !== false) {
    (yearGroupBundle?.upcomingEvents || []).slice(0, 2).forEach((event: any) => {
      if (notices.some((item) => item.id === `events:${event.slug}`)) return;
      notices.push({
        id: `events:${event.slug}`,
        type: "events",
        title: plainNotice(event.title),
        body: [event.date, plainNotice(event.location)].filter(Boolean).join(" · ") || "Coming up in your year group",
        path: noticePath("events", event.slug),
        unread: !seenAt,
      });
    });
  }
  return notices.slice(0, 16);
}

function noticePath(feature: string, slug: string) {
  const roots: Record<string, string> = {
    events: "/events",
    scholarships: "/scholarships",
    resources: "/resources",
    jobs: "/jobs",
    support: "/support",
    news: "/news",
  };
  return roots[feature] ? `${roots[feature]}/${slug}` : "";
}

export class DashboardController {
  static async currentUserDashboard(req: Request, res: Response) {
    try {
      const currentUser = req["currentUser"];
      const user = await User.findById(currentUser.id).select("-password -otp -__v");
      if (!user) {
        return res.status(404).json({ status: false, message: "User not found" });
      }
      const preview = applyAdminPreview(user, req.query);
      if (!preview) await applyGraduation(user);
      const prefs = notificationPrefs(user);

      const activity = await interactionsFor({ $or: [{ actorId: user._id }, { "payload.email": user.email }] }, 50);
      const byAction = activity.reduce((totals, item) => {
        totals[item.action] = (totals[item.action] || 0) + 1;
        return totals;
      }, {});
      const donated = activity
        .filter((item) => item.action === "donations")
        .reduce((total, item) => total + (Number(item.payload?.amount) || 0), 0);

      const sections = highlightsByRole[user.role] || highlightsByRole[Roles.STUDENT];
      const alsoAlumni = user.role === Roles.ALUMNI || Boolean((user as any).alsoAlumni);
      let highlightSections = sections;
      if (user.role === Roles.STUDENT && alsoAlumni) {
        const alumniSections = highlightsByRole[Roles.ALUMNI] || [];
        const seen = new Set(sections.map((section) => section.feature));
        highlightSections = [...sections, ...alumniSections.filter((section) => !seen.has(section.feature))];
      }
      const highlights = await Promise.all(highlightSections.map(async (section) => {
        const records = await FeatureRecord.find({
          feature: section.feature,
          kind: "item",
          $or: [{ "data.visibility": { $exists: false } }, { "data.visibility": { $ne: "draft" } }],
        }).sort({ updatedAt: -1 }).limit(40);
        const items = records
          .map((record) => ({ record, score: relevanceScore(section.feature, record.data || {}, user) }))
          .filter((item) => item.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 4)
          .map((item) => slimRecord(item.record));
        return { ...section, items };
      }));

      const cards = [
        { key: "applications", label: "Applications", value: byAction.applications || 0 },
        { key: "rsvp", label: "Event RSVPs", value: byAction.rsvp || 0 },
        { key: "connections", label: "Connections & requests", value: (byAction.connect || 0) + (byAction.requests || 0) + (byAction.join || 0) },
        { key: "donations", label: "Donated", value: donated, currency: true },
      ];

      const yearGroupBundle = await loadYearGroupBundle(user, { create: !preview });
      const { circles, directory, groupSlugs } = await loadCommunityCircles(user, yearGroupBundle);
      const managedSlugs = (Array.isArray(user.managedCommunitySlugs) ? user.managedCommunitySlugs : []).map((slug: string) => String(slug)).filter(Boolean);
      const managedRecords = managedSlugs.length
        ? await FeatureRecord.find({ feature: "community", kind: "item", slug: { $in: managedSlugs } })
        : [];
      const managedCommunities = managedRecords.map((record) => {
        const card = communityCard(record);
        return { ...card, isAdmin: true, members: Array.isArray(record.data?.members) ? record.data.members : [] };
      });
      const [savedInteractions, threadMessages] = await Promise.all([
        Interaction.find({ actorId: user._id, action: "bookmark" }).sort({ createdAt: -1 }).limit(40).lean(),
        Interaction.find({
          action: "messages",
          $or: [
            { actorId: user._id },
            ...(user.handle ? [{ "payload.recipientHandle": user.handle }] : []),
            ...(groupSlugs.length ? [{ "payload.groupSlug": { $in: groupSlugs } }] : []),
          ],
        }).sort({ createdAt: 1 }).limit(400).lean(),
      ]);
      const savedPairs = savedInteractions.filter((item) => item.feature && item.targetSlug);
      const savedRecords = savedPairs.length
        ? await FeatureRecord.find({ kind: "item", $or: savedPairs.map((item) => ({ feature: item.feature, slug: item.targetSlug })) })
        : [];
      const savedByKey = new Map(savedRecords.map((record) => [`${record.feature}:${record.slug}`, record]));
      const bookmarks = savedPairs.map((item) => {
        const record = savedByKey.get(`${item.feature}:${item.targetSlug}`);
        if (!record) return null;
        return { ...slimRecord(record), feature: item.feature, savedAt: item.createdAt };
      }).filter(Boolean);

      const seenAtNow = new Date();
      await User.updateOne({ _id: user._id }, { $set: { lastSeenAt: seenAtNow } });
      const onlineSince = new Date(seenAtNow.getTime() - 90 * 1000);
      const yearFilter = user.yearGroupSlug
        ? { yearGroupSlug: user.yearGroupSlug }
        : (user.classYear ? { classYear: user.classYear } : null);
      const sharedSlugs = circles.filter((circle) => !circle.isYearGroup).map((circle) => circle.slug);
      const onlineMatch = [
        ...(yearFilter ? [yearFilter] : []),
        ...(sharedSlugs.length ? [{ communitySlugs: { $in: sharedSlugs } }] : []),
      ];
      const onlineUsers = onlineMatch.length
        ? await User.find({
          _id: { $ne: user._id },
          lastSeenAt: { $gte: onlineSince },
          status: "ACTIVE",
          $or: onlineMatch,
        }).select("handle firstname lastname").lean()
        : [];

      return res.status(200).json({
        status: true,
        message: "Dashboard loaded",
        response: {
          user,
          role: user.role,
          alsoAlumni,
          preview,
          cards,
          activity,
          highlights,
          bookmarks,
          messages: threadMessages.map((item: any) => ({
            id: item._id,
            threadId: item.targetSlug,
            text: item.payload?.text || "",
            attachment: item.payload?.attachment || null,
            authorId: String(item.actorId || ""),
            authorName: item.payload?.authorName || "",
            authorHandle: item.payload?.authorHandle || "",
            recipientHandle: item.payload?.recipientHandle || "",
            recipientName: item.payload?.recipientName || "",
            groupSlug: item.payload?.groupSlug || "",
            createdAt: item.createdAt,
          })),
          yearGroup: yearGroupBundle?.yearGroup || null,
          community: yearGroupBundle?.community || null,
          membership: yearGroupBundle?.membership || null,
          circles,
          directory,
          managedCommunities,
          managedCommunitySlugs: managedSlugs,
          notificationPrefs: prefs,
          online: onlineUsers.map((person: any) => ({
            handle: person.handle || "",
            name: [person.firstname, person.lastname].filter(Boolean).join(" "),
          })),
          mentor: await loadMentorCard(user),
          mentorshipRequests: user.mentorSlug
            ? (await Interaction.find({ feature: "mentors", action: "requests", targetSlug: user.mentorSlug }).sort({ createdAt: -1 }).limit(40).lean()).map((item: any) => ({
              id: String(item._id),
              createdAt: item.createdAt,
              status: item.status || "NEW",
              ...(item.payload || {}),
            }))
            : [],
          notifications: buildNotices({
            user,
            prefs,
            highlights,
            messages: threadMessages,
            yearGroupBundle,
            seenAt: user.notificationSeenAt ? new Date(user.notificationSeenAt).getTime() : 0,
          }),
        },
      });
    } catch (error) {
      const err = error as { name?: string; message?: string; stack?: string };
      console.error("[dashboard/me]", err?.name || "Error", err?.message || error);
      if (err?.stack) console.error(err.stack);
      return res.status(500).json({ status: false, message: "System error" });
    }
  }


  static async toggleBookmark(req: Request, res: Response) {
    try {
      const userId = req["currentUser"]?.id;
      const feature = String(req.body?.feature || "").trim();
      const slug = String(req.body?.slug || "").trim();
      if (!feature || !slug) return res.status(400).json({ status: false, message: "Choose an item to save" });
      const existing = await Interaction.findOne({ actorId: userId, action: "bookmark", feature, targetSlug: slug });
      if (existing) {
        await existing.deleteOne();
        return res.json({ status: true, message: "Removed from saved", response: { saved: false, feature, slug } });
      }
      const record = await FeatureRecord.findOne({ feature, kind: "item", slug });
      if (!record) return res.status(404).json({ status: false, message: "Item not found" });
      await Interaction.create({
        feature,
        action: "bookmark",
        targetSlug: slug,
        actorId: userId,
        payload: { title: record.data?.title || record.data?.name || slug },
      });
      return res.json({ status: true, message: "Saved", response: { saved: true, feature, slug, item: { ...slimRecord(record), feature } } });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async sendMessage(req: Request, res: Response) {
    try {
      const currentUser = req["currentUser"];
      const user = await User.findById(currentUser.id).select("firstname lastname handle email");
      if (!user) return res.status(404).json({ status: false, message: "User not found" });
      const text = String(req.body?.text || "").trim().slice(0, 2000);
      const threadId = String(req.body?.threadId || "").trim().slice(0, 180);
      const attachment = cleanAttachment(req.body?.attachment);
      if ((!text && !attachment) || !threadId) return res.status(400).json({ status: false, message: "Write a message first" });
      const created = await Interaction.create({
        feature: "messages",
        action: "messages",
        targetSlug: threadId,
        actorId: user._id,
        payload: {
          text,
          attachment,
          authorName: [user.firstname, user.lastname].filter(Boolean).join(" "),
          authorHandle: user.handle || "",
          recipientHandle: String(req.body?.recipientHandle || "").trim(),
          recipientName: String(req.body?.recipientName || "").trim(),
          groupSlug: String(req.body?.groupSlug || "").trim(),
        },
      });
      return res.json({
        status: true,
        message: "Message sent",
        response: {
          id: created._id,
          threadId,
          text: created.payload?.text,
          attachment: created.payload?.attachment || null,
          authorId: String(user._id),
          authorName: created.payload?.authorName,
          authorHandle: created.payload?.authorHandle || "",
          recipientHandle: created.payload?.recipientHandle,
          recipientName: created.payload?.recipientName,
          groupSlug: created.payload?.groupSlug,
          createdAt: created.createdAt,
        },
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async updateNotificationPrefs(req: Request, res: Response) {
    try {
      const user = await User.findById(req["currentUser"]?.id);
      if (!user) return res.status(404).json({ status: false, message: "User not found" });
      const current = notificationPrefs(user);
      const incoming = req.body?.notificationPrefs || req.body || {};
      Object.keys(defaultNotificationPrefs).forEach((key) => {
        if (typeof incoming[key] === "boolean") current[key] = incoming[key];
      });
      user.notificationPrefs = current;
      user.markModified("notificationPrefs");
      await user.save();
      if (current.newsletter === false && user.email) {
        await Interaction.deleteMany({ feature: "newsletter", action: "subscribe", "payload.email": String(user.email).toLowerCase() });
      }
      if (current.newsletter && user.email) {
        const email = String(user.email).toLowerCase();
        const existing = await Interaction.findOne({ feature: "newsletter", action: "subscribe", "payload.email": email });
        if (!existing) {
          await Interaction.create({ feature: "newsletter", action: "subscribe", actorId: user._id, payload: { email } });
        }
      }
      return res.json({ status: true, message: "Notification settings saved", response: current });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async markNotificationsRead(req: Request, res: Response) {
    try {
      await User.updateOne({ _id: req["currentUser"]?.id }, { notificationSeenAt: new Date() });
      return res.json({ status: true, message: "Notifications marked read" });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async updateYearGroupCommunity(req: Request, res: Response) {
    try {
      const currentUser = req["currentUser"];
      const user = await User.findById(currentUser.id).select("-password -otp -__v");
      if (!user) return res.status(404).json({ status: false, message: "User not found" });
      const managed = new Set((Array.isArray(user.managedCommunitySlugs) ? user.managedCommunitySlugs : []).map((slug: string) => String(slug)));
      const requestedSlug = String(req.body?.slug || "").trim();
      const bundle = await loadYearGroupBundle(user);
      const yearSlug = String(bundle?.community?.slug || "");
      const slug = requestedSlug || yearSlug;
      if (!slug) return res.status(404).json({ status: false, message: "No community found" });

      const isYearLeader = Boolean(bundle?.membership?.isLeader && slug === yearSlug);
      const isManagedAdmin = managed.has(slug);
      if (!isYearLeader && !isManagedAdmin) {
        return res.status(403).json({ status: false, message: "Only community admins can update settings" });
      }

      const record = await FeatureRecord.findOne({ feature: "community", kind: "item", slug });
      if (!record) return res.status(404).json({ status: false, message: "Community not found" });

      const allowed = ["settings", "hostName", "hostDisplayName", "hostAvatar", "location", "longDescription", "description", "image", "joinStatus", "coverMode", "eventSlugs"];
      const next = { ...(record.data || {}) };
      allowed.forEach((key) => {
        if (req.body[key] !== undefined) next[key] = req.body[key];
      });
      if (req.body.settings && typeof req.body.settings === "object") {
        next.settings = { ...(record.data?.settings || {}), ...req.body.settings };
      }
      if (req.body.image !== undefined) {
        const image = String(req.body.image || "").trim();
        next.image = image;
        next.coverMode = image ? "image" : "gradient";
      }
      record.data = next;
      record.markModified("data");
      await record.save();
      const community = presentRecord(record);
      if (slug === yearSlug) {
        return res.json({
          status: true,
          message: "Community settings updated",
          response: {
            community: { ...community, upcomingEvents: bundle?.upcomingEvents || [] },
            membership: bundle?.membership,
            yearGroup: bundle?.yearGroup,
          },
        });
      }
      return res.json({
        status: true,
        message: "Community settings updated",
        response: { community, membership: { isLeader: true, role: "Admin" } },
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async adminDashboard(req: Request, res: Response) {
    try {
      const months = lastMonths(6);
      const now = Date.now();
      const day = 24 * 60 * 60 * 1000;
      const since30 = new Date(now - 30 * day);
      const since60 = new Date(now - 60 * day);
      const members = { role: { $in: MEMBER_ROLES } };

      const [
        totalUsers, students, alumni, admins, otherMembers, activeMembers,
        records, recordsUpdated30, totalSubmissions, newSubmissions,
        recentUsers, recentSubmissions,
        signupRows, submissionRows, actionRows, statusRows,
        dailySubmissions, dailySignups,
        members30, membersPrev, submissions30, submissionsPrev,
        donationRows, topRows, newsletter, campaigns, recordRows, recentlyUpdated,
      ] = await Promise.all([
        User.countDocuments(),
        User.countDocuments({ role: Roles.STUDENT }),
        User.countDocuments({ role: Roles.ALUMNI }),
        User.countDocuments({ role: Roles.ADMIN }),
        User.countDocuments({ role: { $in: [Roles.LECTURER, Roles.PARTNER, Roles.OTHER] } }),
        Interaction.distinct("actorId", { createdAt: { $gte: since30 }, actorId: { $ne: null } }),
        FeatureRecord.countDocuments({ kind: "item" }),
        FeatureRecord.countDocuments({ kind: "item", updatedAt: { $gte: since30 } }),
        Interaction.countDocuments(),
        Interaction.countDocuments({ $or: [{ status: "NEW" }, { status: { $exists: false } }] }),
        User.find().sort({ createdAt: -1 }).limit(6).select("-password -otp -__v"),
        interactionsFor({}, 6),
        User.aggregate([
          { $match: { ...members, createdAt: { $gte: months[0].start } } },
          { $group: { _id: { y: { $year: "$createdAt" }, m: { $month: "$createdAt" }, role: "$role" }, count: { $sum: 1 } } },
        ]),
        Interaction.aggregate([{ $group: { _id: "$feature", count: { $sum: 1 } } }]),
        Interaction.aggregate([{ $group: { _id: "$action", count: { $sum: 1 } } }]),
        Interaction.aggregate([{ $group: { _id: { $ifNull: ["$status", "NEW"] }, count: { $sum: 1 } } }]),
        Interaction.aggregate([
          { $match: { createdAt: { $gte: since30 } } },
          { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
        ]),
        User.aggregate([
          { $match: { ...members, createdAt: { $gte: since30 } } },
          { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
        ]),
        User.countDocuments({ ...members, createdAt: { $gte: since30 } }),
        User.countDocuments({ ...members, createdAt: { $gte: since60, $lt: since30 } }),
        Interaction.countDocuments({ createdAt: { $gte: since30 } }),
        Interaction.countDocuments({ createdAt: { $gte: since60, $lt: since30 } }),
        Interaction.find({ action: "donations" }).select("payload.amount createdAt").lean(),
        Interaction.aggregate([
          { $match: { targetSlug: { $ne: "" } } },
          { $group: { _id: { feature: "$feature", slug: "$targetSlug" }, count: { $sum: 1 }, last: { $max: "$createdAt" } } },
          { $sort: { count: -1, last: -1 } },
          { $limit: 6 },
        ]),
        Interaction.countDocuments({ action: "subscribe" }),
        FeatureRecord.find({ feature: "support", kind: "item" }).select("slug data.title data.raised data.goal data.donorCount data.daysLeft data.statusLabel").lean(),
        FeatureRecord.aggregate([
          { $match: { kind: "item" } },
          { $group: { _id: "$feature", count: { $sum: 1 }, updated30: { $sum: { $cond: [{ $gte: ["$updatedAt", since30] }, 1, 0] } }, lastUpdated: { $max: "$updatedAt" } } },
        ]),
        FeatureRecord.find({ kind: "item" }).sort({ updatedAt: -1 }).limit(6).select("feature slug data.title data.name updatedAt createdAt").lean(),
      ]);

      const signupMap = new Map<string, number>();
      signupRows.forEach((row) => signupMap.set(`${row._id.y}-${row._id.m}-${row._id.role}`, row.count));

      const dailyMap = new Map(dailySubmissions.map((row) => [row._id, row.count]));
      const dailySignupMap = new Map(dailySignups.map((row) => [row._id, row.count]));
      const daily = Array.from({ length: 30 }, (_, index) => {
        const date = new Date(now - (29 - index) * day);
        const key = date.toISOString().slice(0, 10);
        return {
          date: date.toLocaleString("en-GB", { day: "numeric", month: "short" }),
          submissions: dailyMap.get(key) || 0,
          signups: dailySignupMap.get(key) || 0,
        };
      });

      const amounts = donationRows.map((row) => ({ amount: Number(row.payload?.amount) || 0, at: new Date(row.createdAt).getTime() }));
      const donated = (from: number, to = Infinity) => amounts.filter((row) => row.at >= from && row.at < to).reduce((total, row) => total + row.amount, 0);
      const donationTotal = amounts.reduce((total, row) => total + row.amount, 0);

      const topKeys = topRows.map((row) => ({ feature: row._id.feature, slug: row._id.slug }));
      const topRecords = topKeys.length ? await FeatureRecord.find({ kind: "item", $or: topKeys }).select("feature slug data.title data.name").lean() : [];
      const topTitles = new Map(topRecords.map((record: any) => [`${record.feature}:${record.slug}`, record.data?.title || record.data?.name || record.slug]));

      const campaignRows = campaigns.map((record: any) => {
        const raised = Number(record.data?.raised) || 0;
        const goal = Number(record.data?.goal) || 0;
        return {
          slug: record.slug,
          title: record.data?.title || record.slug,
          raised,
          goal,
          percent: goal ? Math.min(100, Math.round((raised / goal) * 1000) / 10) : 0,
          donors: Number(record.data?.donorCount) || 0,
          daysLeft: record.data?.daysLeft ?? null,
          status: record.data?.statusLabel || "",
        };
      }).sort((a, b) => b.raised - a.raised);

      return res.status(200).json({
        status: true,
        message: "Admin dashboard loaded",
        response: {
          metrics: {
            totalUsers, students, alumni, admins, otherMembers, records, recordsUpdated30, totalSubmissions, newSubmissions,
            activeMembers: activeMembers.length, newsletter,
          },
          trends: {
            members: { current: members30, previous: membersPrev },
            submissions: { current: submissions30, previous: submissionsPrev },
            donations: { current: donated(since30.getTime()), previous: donated(since60.getTime(), since30.getTime()) },
          },
          daily,
          signups: months.map((month) => ({
            label: month.label,
            students: signupMap.get(`${month.key}-${Roles.STUDENT}`) || 0,
            alumni: signupMap.get(`${month.key}-${Roles.ALUMNI}`) || 0,
            others: [Roles.LECTURER, Roles.PARTNER, Roles.OTHER].reduce((total, role) => total + (signupMap.get(`${month.key}-${role}`) || 0), 0),
          })),
          submissionsByFeature: submissionRows.map((row) => ({ feature: row._id, count: row.count })).sort((a, b) => b.count - a.count),
          submissionsByAction: actionRows.map((row) => ({ action: row._id, count: row.count })).sort((a, b) => b.count - a.count),
          submissionsByStatus: statusRows.map((row) => ({ status: row._id, count: row.count })),
          topItems: topRows.map((row) => ({
            feature: row._id.feature,
            slug: row._id.slug,
            title: topTitles.get(`${row._id.feature}:${row._id.slug}`) || row._id.slug,
            count: row.count,
            last: row.last,
          })),
          fundraising: {
            totalRaised: campaignRows.reduce((total, row) => total + row.raised, 0),
            totalGoal: campaignRows.reduce((total, row) => total + row.goal, 0),
            donors: campaignRows.reduce((total, row) => total + row.donors, 0),
            onlineDonations: { count: amounts.length, total: donationTotal, average: amounts.length ? Math.round(donationTotal / amounts.length) : 0 },
            campaigns: campaignRows.slice(0, 5),
          },
          content: recordRows.map((row) => ({ feature: row._id, count: row.count, updated30: row.updated30, lastUpdated: row.lastUpdated })),
          recentlyUpdated: recentlyUpdated.map((record: any) => ({
            feature: record.feature,
            slug: record.slug,
            title: record.data?.title || record.data?.name || record.slug,
            updatedAt: record.updatedAt,
            created: Math.abs(new Date(record.updatedAt).getTime() - new Date(record.createdAt).getTime()) < 2000,
          })),
          recentUsers,
          recentSubmissions,
        },
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async joinCommunity(req: Request, res: Response) {
    try {
      const user = await User.findById(req["currentUser"]?.id).select("-password -otp -__v");
      if (!user) return res.status(404).json({ status: false, message: "User not found" });
      const slug = String(req.body?.slug || "").trim();
      const record = await FeatureRecord.findOne({ feature: "community", kind: "item", slug });
      if (!record) return res.status(404).json({ status: false, message: "Community not found" });
      if (isYearGroupCommunity(record)) {
        return res.status(400).json({ status: false, message: "Year groups are added from your class year" });
      }
      await User.updateOne({ _id: user._id }, { $addToSet: { communitySlugs: slug } });
      user.communitySlugs = Array.from(new Set([...(user.communitySlugs || []), slug]));
      const members = Array.isArray(record.data?.members) ? record.data.members : [];
      if (!members.some((member: any) => memberMatchesUser(user, member))) {
        members.push({
          id: String(user._id),
          name: [user.firstname, user.lastname].filter(Boolean).join(" "),
          handle: user.handle || "",
          email: user.email || "",
          role: "Member",
          avatar: user.profileImage || "",
        });
        record.data.members = members;
        record.data.memberCount = Number(record.data.memberCount || members.length - 1) + 1;
        record.markModified("data");
        await record.save();
      }
      await Interaction.create({
        feature: "community",
        action: "join",
        targetSlug: slug,
        actorId: user._id,
        payload: { title: record.data?.title || slug },
      });
      const bundle = await loadYearGroupBundle(user);
      const circles = await loadCommunityCircles(user, bundle);
      return res.json({ status: true, message: "Joined community", response: circles });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async leaveCommunity(req: Request, res: Response) {
    try {
      const user = await User.findById(req["currentUser"]?.id).select("-password -otp -__v");
      if (!user) return res.status(404).json({ status: false, message: "User not found" });
      const slug = String(req.body?.slug || req.params?.slug || "").trim();
      const record = await FeatureRecord.findOne({ feature: "community", kind: "item", slug });
      if (!record) return res.status(404).json({ status: false, message: "Community not found" });
      if (isYearGroupCommunity(record)) {
        return res.status(400).json({ status: false, message: "Your year group stays with your class year" });
      }
      await User.updateOne({ _id: user._id }, { $pull: { communitySlugs: slug } });
      user.communitySlugs = (user.communitySlugs || []).filter((item: string) => item !== slug);
      const members = Array.isArray(record.data?.members) ? record.data.members : [];
      const nextMembers = members.filter((member: any) => !memberMatchesUser(user, member));
      if (nextMembers.length !== members.length) {
        record.data.members = nextMembers;
        record.data.memberCount = Math.max(nextMembers.length, Number(record.data.memberCount || members.length) - 1);
        record.markModified("data");
        await record.save();
      }
      const bundle = await loadYearGroupBundle(user);
      const circles = await loadCommunityCircles(user, bundle);
      return res.json({ status: true, message: "Left community", response: circles });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async updateMentorProfile(req: Request, res: Response) {
    try {
      const userId = req["currentUser"]?.id;
      const user = await User.findById(userId).select("-password -otp -__v");
      if (!user) return res.status(404).json({ status: false, message: "User not found" });
      const graduated = graduatedYear(user.classYear);
      const academic = ACADEMIC_ROLES.includes(user.role);
      const isAlumni = user.role === Roles.ALUMNI || user.role === Roles.LECTURER || Boolean(user.alsoAlumni) || (academic && graduated);
      if (!isAlumni) {
        return res.status(400).json({
          status: false,
          message: "Mentorship listing is for alumni and lecturers. Set your class year or alumni status under Account first.",
        });
      }

      const available = Boolean(req.body?.mentorshipAvailable);
      const availability = String(req.body?.mentorAvailability || user.mentorAvailability || "2 slots/month").trim().slice(0, 120);
      const focusAreas = Array.isArray(req.body?.focusAreas)
        ? req.body.focusAreas.map((item: any) => String(item).trim()).filter(Boolean).slice(0, 12)
        : [];
      const { mentorSlugForUser, syncMentorPublicRecords } = await import("../../../helpers/mentor-public");
      const synced = await syncMentorPublicRecords(user, {
        available,
        availability,
        focusAreas,
      });
      const slug = synced?.slug || mentorSlugForUser(user);

      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            mentorshipAvailable: available,
            mentorSlug: available ? slug : (user.mentorSlug || slug),
            mentorAvailability: availability,
            ...(academic ? { alsoAlumni: true } : {}),
            ...(graduated && user.role === Roles.STUDENT ? { role: Roles.ALUMNI } : {}),
          },
        },
      );

      const refreshed = await User.findById(user._id).select("-password -otp -__v").lean();
      const requests = await Interaction.find({
        feature: "mentors",
        action: "requests",
        targetSlug: refreshed?.mentorSlug || slug,
      }).sort({ createdAt: -1 }).limit(40).lean();

      return res.json({
        status: true,
        message: available ? "You are listed as a mentor" : "Mentorship listing paused",
        response: {
          user: refreshed,
          mentor: await loadMentorCard(refreshed),
          mentorshipRequests: requests.map((item: any) => ({
            id: String(item._id),
            createdAt: item.createdAt,
            status: item.status || "NEW",
            ...(item.payload || {}),
          })),
        },
      });
    } catch (error) {
      console.error("[dashboard/me/mentor]", error);
      return res.status(500).json({
        status: false,
        message: error instanceof Error ? error.message : "Unable to update mentorship settings",
      });
    }
  }

  static async listMyPosts(req: Request, res: Response) {
    try {
      const userId = req["currentUser"]?.id;
      const posts = await Interaction.find({
        actorId: userId,
        action: { $in: ["submissions", "tips", "posts"] },
      }).sort({ createdAt: -1 }).limit(100).lean();
      const publishedSlugs = posts
        .map((item: any) => item.payload?.publishedSlug || (item.status === "PUBLISHED" ? item.targetSlug : ""))
        .filter(Boolean);
      const analyticsRows = publishedSlugs.length
        ? await Interaction.aggregate([
          { $match: { targetSlug: { $in: publishedSlugs }, action: { $in: ["view", "like", "comments", "rsvp", "applications"] } } },
          { $group: { _id: { slug: "$targetSlug", action: "$action" }, count: { $sum: 1 } } },
        ])
        : [];
      const analytics = new Map<string, any>();
      analyticsRows.forEach((row: any) => {
        const key = String(row._id.slug);
        const current = analytics.get(key) || { views: 0, likes: 0, comments: 0, applications: 0, rsvp: 0 };
        if (row._id.action === "view") current.views = row.count;
        if (row._id.action === "like") current.likes = row.count;
        if (row._id.action === "comments") current.comments = row.count;
        if (row._id.action === "applications") current.applications = row.count;
        if (row._id.action === "rsvp") current.rsvp = row.count;
        analytics.set(key, current);
      });
      return res.json({
        status: true,
        response: posts.map((item: any) => {
          const publishedSlug = item.payload?.publishedSlug || (item.status === "PUBLISHED" ? item.targetSlug : "");
          return {
            id: String(item._id),
            feature: item.feature,
            action: item.action,
            status: item.status || "NEW",
            targetSlug: item.targetSlug,
            payload: item.payload || {},
            note: item.note || "",
            createdAt: item.createdAt,
            updatedAt: item.updatedAt,
            publishedSlug,
            analytics: publishedSlug ? (analytics.get(publishedSlug) || { views: 0, likes: 0, comments: 0, applications: 0, rsvp: 0 }) : null,
          };
        }),
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "Unable to load your posts" });
    }
  }

  static async saveMyPost(req: Request, res: Response) {
    try {
      const userId = req["currentUser"]?.id;
      const user = await User.findById(userId).select("firstname lastname email");
      if (!user) return res.status(404).json({ status: false, message: "User not found" });
      const feature = String(req.body?.feature || "").trim();
      const action = String(req.body?.action || "submissions").trim();
      if (!feature) return res.status(400).json({ status: false, message: "Choose a section for this post" });
      const title = String(req.body?.title || "").trim();
      if (!title) return res.status(400).json({ status: false, message: "Add a title" });
      const payload = {
        fullName: [user.firstname, user.lastname].filter(Boolean).join(" "),
        email: user.email,
        title,
        details: String(req.body?.details || req.body?.description || "").trim(),
        description: String(req.body?.details || req.body?.description || "").trim(),
        category: String(req.body?.category || "").trim(),
        company: String(req.body?.company || "").trim(),
        location: String(req.body?.location || "").trim(),
        date: String(req.body?.date || "").trim(),
        deadline: String(req.body?.deadline || "").trim(),
        image: String(req.body?.image || "").trim(),
        cover: String(req.body?.cover || req.body?.image || "").trim(),
        fileUrl: String(req.body?.fileUrl || "").trim(),
        fileName: String(req.body?.fileName || "").trim(),
      };
      const targetSlug = String(req.body?.slug || title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80) || `post-${Date.now().toString(36)}`;

      const existingId = String(req.body?.id || "").trim();
      let interaction: any = null;
      if (existingId) {
        interaction = await Interaction.findOne({ _id: existingId, actorId: userId });
        if (!interaction) return res.status(404).json({ status: false, message: "Post not found" });
        if (["PUBLISHED", "APPROVED"].includes(String(interaction.status || ""))) {
          return res.status(400).json({ status: false, message: "Published posts can only be changed by an admin" });
        }
        interaction.feature = feature;
        interaction.action = action;
        interaction.targetSlug = targetSlug;
        interaction.payload = { ...(interaction.payload || {}), ...payload };
        interaction.status = "NEW";
        interaction.note = "";
        await interaction.save();
      } else {
        interaction = await Interaction.create({
          feature,
          action,
          targetSlug,
          actorId: userId,
          payload,
          status: "NEW",
        });
      }
      return res.json({
        status: true,
        message: existingId ? "Post updated and sent for review" : "Post submitted for review",
        response: {
          id: String(interaction._id),
          feature: interaction.feature,
          action: interaction.action,
          status: interaction.status,
          targetSlug: interaction.targetSlug,
          payload: interaction.payload,
          createdAt: interaction.createdAt,
          updatedAt: interaction.updatedAt,
        },
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "Unable to save that post" });
    }
  }

  static async deleteMyPost(req: Request, res: Response) {
    try {
      const userId = req["currentUser"]?.id;
      const interaction = await Interaction.findOne({ _id: req.params.id, actorId: userId });
      if (!interaction) return res.status(404).json({ status: false, message: "Post not found" });
      if (String(interaction.status) === "PUBLISHED") {
        return res.status(400).json({ status: false, message: "Published posts must be archived by an admin" });
      }
      await Interaction.deleteOne({ _id: interaction._id });
      return res.json({ status: true, message: "Post deleted" });
    } catch (error) {
      return res.status(500).json({ status: false, message: "Unable to delete that post" });
    }
  }
}

async function loadMentorCard(user: any) {
  if (!user) return null;
  const slug = user.mentorSlug || "";
  const record = slug
    ? await FeatureRecord.findOne({ feature: "mentors", kind: "item", slug })
    : await FeatureRecord.findOne({ feature: "mentors", kind: "item", "data.email": user.email });
  if (!record && !user.mentorshipAvailable) {
    return {
      mentorshipAvailable: false,
      availability: user.mentorAvailability || "2 slots/month",
      slug: "",
    };
  }
  const data = record?.data || {};
  return {
    mentorshipAvailable: Boolean(user.mentorshipAvailable ?? data.mentorshipAvailable),
    availability: user.mentorAvailability || data.availability || "2 slots/month",
    slug: record?.slug || slug || "",
    name: data.name || [user.firstname, user.lastname].filter(Boolean).join(" "),
    headline: data.headline || user.headline || "",
    focusAreas: Array.isArray(data.focusAreas) ? data.focusAreas : (Array.isArray(data.expertise) ? data.expertise : []),
    menteeCount: Number(data.menteeCount || 0),
    rating: Number(data.rating || 0),
  };
}
