import { Request, Response } from "express";
import User from "../../auth/schema/user.schema";
import Interaction from "../../features/schema/interaction.schema";
import FeatureRecord from "../../features/schema/feature-record.schema";
import { MEMBER_ROLES, roleLabel } from "../../auth/enums/roles.enum";
import { uniqueSlug } from "../../features/controllers/feature.controller";
import { removeMemberPublicRecords } from "../../../helpers/mentor-public";

const interactionStatuses = ["NEW", "PENDING", "APPROVED", "REJECTED", "PUBLISHED", "REVIEWED", "ARCHIVED"];
const memberRoles = MEMBER_ROLES;
const actorFields = "firstname lastname email role profileImage";

function slugify(value: string) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

async function publishSubmission(interaction: any) {
  const feature = String(interaction.feature || "");
  const payload = interaction.payload || {};
  const title = String(payload.title || payload.name || interaction.targetSlug || "Untitled").trim();
  const wanted = slugify(payload.publishedSlug || payload.slug || interaction.targetSlug || title) || `item-${Date.now().toString(36)}`;
  const current = await FeatureRecord.findOne({ feature, kind: "item", slug: wanted }).select("data.sourceSubmissionId").lean();
  const ownsSlug = current && String((current as any).data?.sourceSubmissionId || "") === String(interaction._id);
  const slug = !current || ownsSlug ? wanted : await uniqueSlug(feature, wanted);
  const base: any = {
    title,
    name: title,
    slug,
    description: payload.details || payload.description || "",
    longDescription: payload.details || payload.description || "",
    image: payload.image || payload.cover || "",
    cover: payload.cover || payload.image || "",
    location: payload.location || "",
    date: payload.date || "",
    deadline: payload.deadline || "",
    company: payload.company || "",
    category: payload.category || "",
    visibility: "published",
    submittedBy: interaction.actorId ? String(interaction.actorId) : null,
    sourceSubmissionId: String(interaction._id),
  };

  if (feature === "community") {
    base.hostDisplayName = payload.fullName || "Community host";
    base.hostName = payload.fullName || "Community host";
    base.memberCount = 0;
    base.members = [];
    base.tags = [payload.category || "Community"].filter(Boolean);
    base.isYearGroup = false;
  }
  if (feature === "events") {
    base.format = payload.format || "In person";
    base.campus = payload.campus || payload.location || "";
  }
  if (feature === "jobs") {
    base.salary = payload.salary || "";
    base.type = payload.type || "Full-time";
  }
  if (feature === "news") {
    base.excerpt = String(payload.details || "").slice(0, 180);
  }

  await FeatureRecord.findOneAndUpdate(
    { feature, kind: "item", slug },
    { $set: { feature, kind: "item", slug, data: base } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  interaction.status = "PUBLISHED";
  interaction.payload = { ...payload, publishedSlug: slug, slug, title };
  interaction.targetSlug = slug;
  await interaction.save();
  return slug;
}

function recordTitle(data: any, slug: string) {
  return data?.title || data?.name || data?.label || slug;
}

async function attachTargets(interactions: any[]) {
  const keys = interactions
    .filter((item) => item.targetSlug)
    .map((item) => ({ feature: item.feature, slug: item.targetSlug }));
  const records = keys.length
    ? await FeatureRecord.find({ kind: "item", $or: keys }).select("feature slug data.title data.name data.label")
    : [];
  const titles = new Map(records.map((record) => [`${record.feature}:${record.slug}`, recordTitle(record.data, record.slug)]));
  return interactions.map((item) => {
    const plain = item.toObject ? item.toObject() : item;
    return {
      ...plain,
      id: plain._id,
      targetTitle: plain.targetSlug ? titles.get(`${plain.feature}:${plain.targetSlug}`) || plain.targetSlug : "",
    };
  });
}

export async function interactionsFor(filter: any, limit = 300) {
  const interactions = await Interaction.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate("actorId", actorFields);
  return attachTargets(interactions);
}

export class AdminDataController {
  static async listSubmissions(req: Request, res: Response) {
    try {
      const filter: any = {};
      if (req.query.feature) filter.feature = String(req.query.feature);
      if (req.query.action) filter.action = String(req.query.action);
      if (req.query.status && interactionStatuses.includes(String(req.query.status))) filter.status = String(req.query.status);
      const [items, summary] = await Promise.all([
        interactionsFor(filter, Number(req.query.limit) || 300),
        Interaction.aggregate([
          { $group: { _id: { feature: "$feature", action: "$action", status: { $ifNull: ["$status", "NEW"] } }, count: { $sum: 1 } } },
        ]),
      ]);
      return res.json({
        status: true,
        response: items,
        summary: summary.map((row) => ({ ...row._id, count: row.count })),
        total: items.length,
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async updateSubmission(req: Request, res: Response) {
    try {
      const interaction = await Interaction.findById(req.params.id);
      if (!interaction) return res.status(404).json({ status: false, message: "Submission not found" });
      if (typeof req.body.note === "string") interaction.note = req.body.note;
      const nextStatus = req.body.status ? String(req.body.status) : "";
      if (nextStatus) {
        if (!interactionStatuses.includes(nextStatus)) return res.status(400).json({ status: false, message: "Unknown status" });
        if (nextStatus === "PUBLISHED" || (nextStatus === "APPROVED" && req.body.publish)) {
          await publishSubmission(interaction);
        } else {
          interaction.status = nextStatus;
          await interaction.save();
        }
      } else {
        await interaction.save();
      }
      const populated = await Interaction.findById(interaction._id).populate("actorId", actorFields);
      const [item] = await attachTargets([populated]);
      return res.json({
        status: true,
        message: interaction.status === "PUBLISHED" ? "Submission published to the site" : "Submission updated",
        response: item,
      });
    } catch (error) {
      console.error("[admin/submissions]", error);
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async removeSubmission(req: Request, res: Response) {
    try {
      const interaction = await Interaction.findByIdAndDelete(req.params.id);
      if (!interaction) return res.status(404).json({ status: false, message: "Submission not found" });
      return res.json({ status: true, message: "Submission deleted" });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async lookupMembers(req: Request, res: Response) {
    try {
      const q = String(req.query.q || "").trim().slice(0, 80);
      const filter: any = { role: { $in: memberRoles }, status: { $ne: "DEACTIVE" } };
      if (q) {
        const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        filter.$or = [{ firstname: pattern }, { lastname: pattern }, { email: pattern }, { handle: pattern }];
      }
      const users = await User.find(filter)
        .sort({ firstname: 1 })
        .limit(20)
        .select("firstname lastname email handle headline bio profileImage role roleDetail classYear")
        .lean();
      return res.json({
        status: true,
        response: users.map((user: any) => ({
          id: String(user._id),
          name: [user.firstname, user.lastname].filter(Boolean).join(" ") || user.email,
          email: user.email || "",
          handle: user.handle || "",
          headline: user.headline || "",
          bio: user.bio || "",
          avatar: user.profileImage || "",
          role: roleLabel(user.role, user.roleDetail),
          classYear: user.classYear || null,
        })),
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async listMembers(req: Request, res: Response) {
    try {
      const filter: any = { role: { $in: memberRoles } };
      if (memberRoles.includes(String(req.query.role))) filter.role = String(req.query.role);
      const members = await User.find(filter).sort({ createdAt: -1 }).select("-password -otp -__v").lean();
      const counts = await Interaction.aggregate([
        { $match: { actorId: { $in: members.map((member) => member._id) } } },
        { $group: { _id: "$actorId", count: { $sum: 1 } } },
      ]);
      const activity = new Map(counts.map((row) => [String(row._id), row.count]));
      return res.json({
        status: true,
        response: members.map((member) => ({ ...member, id: member._id, activityCount: activity.get(String(member._id)) || 0 })),
        total: members.length,
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async memberDetail(req: Request, res: Response) {
    try {
      const member = await User.findOne({ _id: req.params.id, role: { $in: memberRoles } }).select("-password -otp -__v");
      if (!member) return res.status(404).json({ status: false, message: "Member not found" });
      const activity = await interactionsFor({ $or: [{ actorId: member._id }, { "payload.email": member.email }] }, 100);
      return res.json({ status: true, response: { member, activity } });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async updateMember(req: Request, res: Response) {
    try {
      const updates: any = {};
      ["firstname", "lastname", "phoneNumber", "roleDetail"].forEach((key) => {
        if (typeof req.body[key] === "string") updates[key] = req.body[key].trim().slice(0, key === "roleDetail" ? 80 : 120);
      });
      if (req.body.role) {
        if (!memberRoles.includes(req.body.role)) return res.status(400).json({ status: false, message: "Unknown member type" });
        updates.role = req.body.role;
        if (req.body.role === "ALUMNI") updates.alsoAlumni = true;
      }
      if (req.body.status) {
        if (!["ACTIVE", "DEACTIVE"].includes(req.body.status)) return res.status(400).json({ status: false, message: "Unknown status" });
        updates.status = req.body.status;
      }
      if (Array.isArray(req.body.managedCommunitySlugs)) {
        updates.managedCommunitySlugs = req.body.managedCommunitySlugs
          .map((slug: any) => String(slug || "").trim())
          .filter(Boolean)
          .slice(0, 40);
      }
      if (typeof req.body.communityAdminSlug === "string") {
        const slug = req.body.communityAdminSlug.trim();
        const member = await User.findOne({ _id: req.params.id, role: { $in: memberRoles } });
        if (!member) return res.status(404).json({ status: false, message: "Member not found" });
        const current = new Set((member.managedCommunitySlugs || []).map((item: string) => String(item)));
        if (req.body.communityAdmin === false) current.delete(slug);
        else if (slug) current.add(slug);
        updates.managedCommunitySlugs = Array.from(current);
        if (slug) {
          const community = await FeatureRecord.findOne({ feature: "community", kind: "item", slug });
          if (community) {
            const members = Array.isArray(community.data?.members) ? [...community.data.members] : [];
            const fullName = [member.firstname, member.lastname].filter(Boolean).join(" ");
            const idx = members.findIndex((item: any) =>
              (member.email && item.email && String(item.email).toLowerCase() === String(member.email).toLowerCase())
              || (item.name && fullName && String(item.name).toLowerCase() === fullName.toLowerCase())
            );
            const entry = {
              id: String(member._id),
              name: fullName || member.email,
              email: member.email,
              handle: member.handle || "",
              role: req.body.communityAdmin === false ? "Member" : "Admin",
              avatar: member.profileImage || "",
              image: member.profileImage || "",
            };
            if (idx >= 0) members[idx] = { ...members[idx], ...entry };
            else members.push(entry);
            community.data.members = members;
            community.data.memberCount = Math.max(Number(community.data.memberCount || 0), members.length);
            community.markModified("data");
            await community.save();
          }
        }
      }
      const member = await User.findOneAndUpdate({ _id: req.params.id, role: { $in: memberRoles } }, updates, { new: true }).select("-password -otp -__v");
      if (!member) return res.status(404).json({ status: false, message: "Member not found" });
      return res.json({ status: true, message: "Member updated", response: member });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }

  static async removeMember(req: Request, res: Response) {
    try {
      const member = await User.findOneAndDelete({ _id: req.params.id, role: { $in: memberRoles } });
      if (!member) return res.status(404).json({ status: false, message: "Member not found" });
      await removeMemberPublicRecords(member);
      return res.json({ status: true, message: "Member deleted" });
    } catch (error) {
      return res.status(500).json({ status: false, message: "System error" });
    }
  }
}
