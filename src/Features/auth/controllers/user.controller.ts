import { Request, Response } from "express";
import { UserResponse } from "../dto/user.dto";
import { Status } from "../enums/status.enum";
import { ACADEMIC_ROLES } from "../enums/roles.enum";
import multer from "multer";
import User from "../schema/user.schema";
import { encrypt } from "../../../helpers/tokenizer";
import { removeMemberPublicRecords } from "../../../helpers/mentor-public";

// Extend Express Request to include Multer's file property
interface MulterRequest extends Request {
  file: multer.File;
}

const SOCIAL_KEYS = ["linkedin", "twitter", "instagram", "facebook", "youtube", "tiktok", "website", "github", "whatsapp"];
const TEXT_LIMITS: Record<string, number> = {
  roleDetail: 80,
  firstname: 80,
  lastname: 80,
  phoneNumber: 40,
  profileImage: 500,
  program: 160,
  yearGroupSlug: 80,
  handle: 80,
  headline: 160,
  bio: 2000,
  location: 120,
  organisation: 160,
  industry: 160,
  address: 200,
  city: 80,
  country: 80,
  interests: 400,
  cvTemplate: 40,
};
const CV_PROFILE_FIELDS = [
  "industry",
  "address",
  "city",
  "country",
  "skills",
  "education",
  "experience",
  "achievements",
  "certifications",
  "languages",
  "cvTemplate",
];

function cleanSocials(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const socials: Record<string, string> = {};
  SOCIAL_KEYS.forEach((key) => {
    if (typeof source[key] === "string") socials[key] = source[key].trim().slice(0, 300);
  });
  return socials;
}

function cleanStringList(value: unknown, limit = 24, itemLimit = 80) {
  const list = Array.isArray(value)
    ? value
    : String(value || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  const seen = new Set<string>();
  const cleaned: string[] = [];
  list.forEach((item) => {
    const text = String(item || "").trim().slice(0, itemLimit);
    const key = text.toLowerCase();
    if (!text || seen.has(key) || cleaned.length >= limit) return;
    seen.add(key);
    cleaned.push(text);
  });
  return cleaned;
}

function cleanEducation(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).map((row: any) => ({
    school: String(row?.school || "").trim().slice(0, 160),
    degree: String(row?.degree || "").trim().slice(0, 160),
    field: String(row?.field || "").trim().slice(0, 160),
    startYear: String(row?.startYear || "").trim().slice(0, 12),
    endYear: String(row?.endYear || "").trim().slice(0, 12),
    description: String(row?.description || "").trim().slice(0, 600),
  })).filter((row) => row.school || row.degree);
}

function cleanExperience(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 16).map((row: any) => ({
    role: String(row?.role || "").trim().slice(0, 160),
    org: String(row?.org || "").trim().slice(0, 160),
    location: String(row?.location || "").trim().slice(0, 120),
    startDate: String(row?.startDate || "").trim().slice(0, 40),
    endDate: String(row?.endDate || "").trim().slice(0, 40),
    current: Boolean(row?.current),
    description: String(row?.description || "").trim().slice(0, 800),
  })).filter((row) => row.role || row.org);
}

function cleanAchievements(value: unknown) {
  if (!Array.isArray(value)) return cleanStringList(value, 16, 200).map((title) => ({ title, year: "", description: "" }));
  return value.slice(0, 16).map((row: any) => {
    if (typeof row === "string") return { title: row.trim().slice(0, 200), year: "", description: "" };
    return {
      title: String(row?.title || "").trim().slice(0, 200),
      year: String(row?.year || "").trim().slice(0, 12),
      description: String(row?.description || "").trim().slice(0, 400),
    };
  }).filter((row) => row.title);
}

function cleanCertifications(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 16).map((row: any) => ({
    name: String(row?.name || "").trim().slice(0, 160),
    issuer: String(row?.issuer || "").trim().slice(0, 160),
    year: String(row?.year || "").trim().slice(0, 12),
  })).filter((row) => row.name);
}

function cleanLanguages(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).map((row: any) => ({
    name: String(row?.name || "").trim().slice(0, 80),
    level: String(row?.level || "").trim().slice(0, 80),
  })).filter((row) => row.name);
}
export class UserController {
  // Admin routes

 

  // DELETE ACCOUNT
  static async deleteUser(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const requesterId = String(req["currentUser"]?.id || "");
      if (requesterId !== String(id)) {
        const requester = await User.findById(requesterId).select("role");
        if (requester?.role !== "ADMIN") {
          return res.status(403).json({ status: false, message: "You can only delete your own account" });
        }
      }
      const user = await User.findByIdAndDelete(id);
      if (!user) return res.status(404).json({ status: false, message: "User not found" });
      await removeMemberPublicRecords(user);
      return res.status(200).json({ status: true, message: "User delete success" });
    } catch (error) {
      return res.status(500).json({ status: false, message: "Internal server error" });
    }
  }

  // GET ALL USERS
  static async getAllUsers(req: Request, res: Response) {
    try {
      const response = await User.find().select("-password -otp -__v");
      return res.status(200).json({ status: true, message: "User success", response });
    } catch (error) {
      return res.status(500).json({ status: false, message: "Internal server error" });
    }
  }

  // GET SINGLE USERS
  static async getOneUser(req: Request, res: Response) {
    try {
      const response = await User.findById(req.params.id).select("-password -otp -__v");
      if (!response) return res.status(404).json({ status: false, message: "User not found" });
      return res.status(200).json({ status: true, message: "User success", response });
    } catch (error) {
      return res.status(500).json({ status: false, message: "Internal server error" });
    }
  }

  static async updateUserStatus(req: Request, res: Response) {
    try {
      const status = String(req.body?.status || "");
      if (!["ACTIVE", "DEACTIVE"].includes(status)) {
        return res.status(400).json({ status: false, message: "Status must be ACTIVE or DEACTIVE" });
      }
      const response = await User.findByIdAndUpdate(req.params.id, { $set: { status } }, { new: true }).select("-password -otp -__v");
      if (!response) return res.status(404).json({ status: false, message: "User not found" });
      return res.status(200).json({ status: true, message: "User success", response });
    } catch (error) {
      return res.status(500).json({ status: false, message: "Internal server error" });
    }
  }


  
  // User routes
  // GET PROFILE
  static async profile(req: Request, res: Response) {
    try {
      const { id } = req["currentUser"];
      User.findOne({_id:id}).select("-password -otp -__v")
      .then((response) => {
          return res.status(201).json({
              status:true,
              message: 'User success', 
              response
          });
      }).catch((error) => {
          return res.status(404).json({
              status: false,
              message: 'User failed',
              other: error
          });
      })
    } catch (error) {
      return res
        .status(500)
        .json({
          success: false,
          message: "Internal server error"
        });
    }
  }

  static async updateUser(req: MulterRequest, res: Response) {
    try {
      const id = req.params.id || req["currentUser"].id;
      const existing = await User.findById(id).select("classYear role alsoAlumni yearGroupSlug");
      if (!existing) return res.status(404).json({ status: false, message: "User not found" });
      const yearLocked = Boolean(existing.classYear);
      const allowedFields = ["firstname", "lastname", "phoneNumber", "profileImage", "classYear", "program", "yearGroupSlug", "handle", "alsoAlumni", "hidePersonalDetails", "roleDetail", "headline", "bio", "location", "organisation", "interests", "socials", ...CV_PROFILE_FIELDS];
      if (req.params.id) allowedFields.push("role", "status");
      const updates = { ...req.body };
      if (yearLocked && !req.params.id) {
        delete updates.classYear;
        delete updates.yearGroupSlug;
      }
      const profileImage = req.file ? req.file.filename : null;

      const user:any = {};
      // Only allow updates for specific fields
      Object.keys(updates).forEach((key) => {
        if (!allowedFields.includes(key)) return;
        if (key === "socials") {
          user.socials = cleanSocials(updates.socials);
          return;
        }
        if (key === "skills") {
          user.skills = cleanStringList(updates.skills);
          return;
        }
        if (key === "education") {
          user.education = cleanEducation(updates.education);
          return;
        }
        if (key === "experience") {
          user.experience = cleanExperience(updates.experience);
          return;
        }
        if (key === "achievements") {
          user.achievements = cleanAchievements(updates.achievements);
          return;
        }
        if (key === "certifications") {
          user.certifications = cleanCertifications(updates.certifications);
          return;
        }
        if (key === "languages") {
          user.languages = cleanLanguages(updates.languages);
          return;
        }
        if (typeof updates[key] === "string" && TEXT_LIMITS[key]) {
          user[key] = updates[key].trim().slice(0, TEXT_LIMITS[key]);
          return;
        }
        user[key] = updates[key];
      });

      // Update profile image if provided
      if (profileImage) {
        user.profileImage = profileImage;
      }

      if (typeof user.handle === "string") {
        user.handle = user.handle.trim() || null;
        const bare = String(user.handle || "").replace(/^@+/, "");
        if (bare) {
          const pattern = new RegExp(`^@?${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
          const taken = await User.exists({ _id: { $ne: id }, handle: pattern });
          if (taken) return res.status(409).json({ status: false, message: "That handle is already taken" });
        }
      }

      const classYear = yearLocked ? existing.classYear : (user.classYear ?? existing.classYear);
      const graduated = Number(classYear) > 0 && Number(classYear) <= new Date().getFullYear();
      if (graduated && !req.params.id && ACADEMIC_ROLES.includes(String(existing.role))) {
        user.role = "ALUMNI";
        user.alsoAlumni = true;
      }
      if (!yearLocked && user.classYear) {
        user.yearGroupSlug = `class-of-${user.classYear}`;
      }

      await User.updateOne({ _id: id }, { ...user }, { upsert: false });
      const nextYear = classYear || existing.classYear;
      if (nextYear) {
        const { ensureYearGroupRecords } = await import("../../dashboard/controllers/dashboard.controller");
        await ensureYearGroupRecords(nextYear, user.yearGroupSlug || existing.yearGroupSlug || `class-of-${nextYear}`);
      }
      const refreshed = await User.findById(id).select("-password -otp -__v").lean();
      if (refreshed && (refreshed as any).mentorshipAvailable) {
        const { syncMentorPublicRecords } = await import("../../../helpers/mentor-public");
        await syncMentorPublicRecords(refreshed);
      }
      return res.status(201).json({
        status: true,
        message: "User update success",
        response: {
          ...(refreshed || {}),
          role: (refreshed as any)?.role || user.role || existing.role,
          alsoAlumni: refreshed ? Boolean((refreshed as any).alsoAlumni) : (user.alsoAlumni !== undefined ? Boolean(user.alsoAlumni) : Boolean(existing.alsoAlumni)),
          classYear: (refreshed as any)?.classYear ?? classYear ?? null,
          yearLocked: yearLocked || Boolean(user.classYear || existing.classYear),
          graduated,
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: "Internal server error",
        error: (error as Error)?.message,
      });
    }
  }

  // CHANGE PASSWORD
  static async changePassword(req: Request, res: Response) {
    try {
      const { id } = req["currentUser"];
      const { password, newPassword } = req.body;
      if (!password || !newPassword) {
        return res.status(400).json({ status: false, message: "Current and new password are required" });
      }
      if (String(newPassword).length < 6) {
        return res.status(400).json({ status: false, message: "New password must be at least 6 characters" });
      }
      const existing = await User.findById(id);
      if (!existing || !existing.password || !encrypt.comparepassword(existing.password, password)) {
        return res.status(400).json({ status: false, message: "Current password is incorrect" });
      }

      const encryptPassword = await encrypt.encryptpass(newPassword);
      User.updateOne({ _id: id }, { password: encryptPassword }, { upsert: false })
      .then((result) => {
          return res.status(201).json({
              status:true,
              message: 'User update success', 
          });
      }).catch((error) => {
          return res.status(404).json({
              status: false,
              message: 'User update failed',
              other: error
          });
      })

      
    } catch (error) {
      console.error(error);
      return res
        .status(500)
        .json({ success: false, message: "Internal server error" });
    }
  }
}
