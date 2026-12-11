import { Request, Response } from "express";
import * as jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { encrypt } from "../../../helpers/tokenizer";
import { ACADEMIC_ROLES, MEMBER_ROLES, Roles } from "../enums/roles.enum";
import { Status } from "../enums/status.enum";
import { sendMail } from "../../../helpers/emailer";
import User from "../schema/user.schema";
import getRandomInt from "../../../helpers/random";
import { AccessService } from "../../access/services/access.service";

const resetSecret = () => process.env.JWT_RESET_PASSWORD || process.env.JWT_SECRET || "";
const googleClientId = () => String(process.env.GOOGLE_CLIENT_ID || "").trim();
const googleClient = new OAuth2Client();

function splitGoogleName(payload: { name?: string; given_name?: string; family_name?: string }) {
  const given = String(payload.given_name || "").trim();
  const family = String(payload.family_name || "").trim();
  if (given || family) return { firstname: given || "Member", lastname: family || "" };
  const parts = String(payload.name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstname: "Member", lastname: "" };
  return { firstname: parts[0], lastname: parts.slice(1).join(" ") };
}

/** Case-insensitive exact match, so accounts saved with mixed-case emails still resolve. */
function emailPattern(email: string) {
  return new RegExp(`^${String(email).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
}

function safeMail(promise: Promise<any>) {
  return promise.catch((err) => {
    console.error("[mail] non-blocking failure", err?.message || err);
  });
}

export class AuthController {
  private static normalizeRole(role: string) {
    const requestedRole = String(role || Roles.STUDENT).toUpperCase();
    return MEMBER_ROLES.includes(requestedRole) ? requestedRole : Roles.STUDENT;
  }

  private static userPayload(user: any) {
    const source = user.toObject ? user.toObject() : user._doc || user;
    const { password, otp, __v, ...safeUser } = source;
    return safeUser;
  }

  static async signup(req: Request, res: Response, asAdmin = false) {
    try {
      const { firstname, lastname, password, role, classYear, program, yearGroupSlug, alsoAlumni, handle, roleDetail, organisation } = req.body;
      const email = String(req.body.email || "").trim().toLowerCase();
      if (!firstname || !lastname || !email || !password) {
        return res.status(400).json({
          status: false,
          message: "firstname, lastname, email and password are required",
        });
      }

      if (await User.exists({ email: emailPattern(email) })) {
        return res.status(409).json({ status: false, message: "Email already registered" });
      }

      const otp = getRandomInt(999, 9999);
      const encryptedPassword = await encrypt.encryptpass(password);
      const normalizedRole = asAdmin ? Roles.ADMIN : AuthController.normalizeRole(role);
      const academic = ACADEMIC_ROLES.includes(normalizedRole);
      const year = academic && classYear ? Number(classYear) : null;
      const graduated = academic && Number.isFinite(year) && year > 0 && year <= new Date().getFullYear();
      if (normalizedRole === Roles.OTHER && !String(roleDetail || "").trim()) {
        return res.status(400).json({ status: false, message: "Please describe your role." });
      }

      const user = await User.create({
        firstname,
        lastname,
        email,
        password: encryptedPassword,
        otp,
        role: graduated ? Roles.ALUMNI : normalizedRole,
        roleDetail: String(roleDetail || "").trim().slice(0, 80),
        organisation: String(organisation || "").trim().slice(0, 120),
        classYear: Number.isFinite(year) ? year : null,
        program: academic ? program || null : null,
        yearGroupSlug: academic ? yearGroupSlug || (year ? `class-of-${year}` : null) : null,
        alsoAlumni: academic && (Boolean(alsoAlumni) || normalizedRole === Roles.ALUMNI || graduated),
        handle: handle || null,
      });

      if (Number.isFinite(year) && year) {
        try {
          const { ensureYearGroupRecords } = await import("../../dashboard/controllers/dashboard.controller");
          await ensureYearGroupRecords(year, user.yearGroupSlug || `class-of-${year}`);
        } catch (error) {
          console.error("[signup] year group ensure failed", (error as Error)?.message || error);
        }
      }

      const token = encrypt.generateToken({
        id: user.id,
        email: user.email,
        firstname: user.firstname,
        lastname: user.lastname,
        role: user.role,
      });

      safeMail(sendMail(user.email, "welcome", { firstname: user.firstname, role: user.role }));
      safeMail(sendMail(user.email, "otp", { firstname: user.firstname, code: String(otp) }));

      return res.status(201).json({
        status: true,
        message: "New User registered",
        response: { ...AuthController.userPayload(user), token },
        user: { ...AuthController.userPayload(user), token },
      });
    } catch (error) {
      console.log("error :>> ", error);
      const duplicateEmail = error && (error as any).code === 11000;
      if (duplicateEmail || (error as any).name === "ValidationError") {
        return res.status(duplicateEmail ? 409 : 400).json({
          status: false,
          message: duplicateEmail ? "Email already registered" : "Unsuccessful registration",
        });
      }
      return res.status(500).json({ message: "Internal server error" });
    }
  }

  static async login(req: Request, res: Response) {
    try {
      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ message: " email and password required" });
      }
      const user = await User.findOne({ email: emailPattern(email) });
      if (!user) {
        return res.status(404).json({ status: false, message: "User not found" });
      }
      if (user.status !== Status.ACTIVE) {
        return res.status(403).json({ status: false, message: "Account not active" });
      }
      if (!user.password) {
        return res.status(400).json({
          status: false,
          message: "This account uses Google sign-in. Continue with Google instead.",
        });
      }

      const passwordMatches = encrypt.comparepassword(user.password, password);
      if (!passwordMatches) {
        return res.status(404).json({ status: false, message: "password incorrect!" });
      }

      const token = encrypt.generateToken({
        id: user._id,
        email: user.email,
        firstname: user.firstname,
        lastname: user.lastname,
        role: user.role,
      });
      const access = await AccessService.forUser(user);
      return res.json({
        status: true,
        message: "Login success",
        response: {
          ...AuthController.userPayload(user),
          token,
          permissions: access.permissions,
          unrestricted: access.unrestricted,
          adminRole: access.role,
        },
      });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Internal server error" });
    }
  }

  static async googleLogin(req: Request, res: Response) {
    try {
      const clientId = googleClientId();
      if (!clientId) {
        return res.status(500).json({ status: false, message: "Google sign-in is not configured" });
      }

      const idToken = String(req.body?.idToken || req.body?.credential || "").trim();
      if (!idToken) {
        return res.status(400).json({ status: false, message: "Google ID token is required" });
      }

      const ticket = await googleClient.verifyIdToken({ idToken, audience: clientId });
      const payload = ticket.getPayload();
      if (!payload?.sub || !payload.email) {
        return res.status(401).json({ status: false, message: "Invalid Google credential" });
      }
      if (payload.email_verified === false) {
        return res.status(401).json({ status: false, message: "Google email is not verified" });
      }

      const email = String(payload.email).trim().toLowerCase();
      const googleId = String(payload.sub);
      const { firstname, lastname } = splitGoogleName(payload);
      const picture = String(payload.picture || "").trim();

      let user = await User.findOne({ $or: [{ googleId }, { email }] });
      let isNew = false;

      if (user) {
        if (user.status !== Status.ACTIVE) {
          return res.status(403).json({ status: false, message: "Account not active" });
        }
        const updates: Record<string, any> = {};
        if (!user.googleId) updates.googleId = googleId;
        if (!user.firstname && firstname) updates.firstname = firstname;
        if (!user.lastname && lastname) updates.lastname = lastname;
        if (!user.profileImage && picture) updates.profileImage = picture;
        if (Object.keys(updates).length) {
          await User.updateOne({ _id: user._id }, { $set: updates });
          user = await User.findById(user._id);
        }
      } else {
        isNew = true;
        user = await User.create({
          email,
          googleId,
          firstname,
          lastname,
          profileImage: picture || null,
          password: undefined,
          role: Roles.STUDENT,
          status: Status.ACTIVE,
        });
        safeMail(sendMail(user.email, "welcome", { firstname: user.firstname, role: user.role }));
      }

      const token = encrypt.generateToken({
        id: user._id,
        email: user.email,
        firstname: user.firstname,
        lastname: user.lastname,
        role: user.role,
      });
      const access = await AccessService.forUser(user);
      return res.status(isNew ? 201 : 200).json({
        status: true,
        message: isNew ? "Google account created" : "Login success",
        response: {
          ...AuthController.userPayload(user),
          token,
          permissions: access.permissions,
          unrestricted: access.unrestricted,
          adminRole: access.role,
        },
      });
    } catch (error) {
      console.error("[auth/google]", error);
      return res.status(401).json({
        status: false,
        message: error instanceof Error ? error.message : "Unable to sign in with Google",
      });
    }
  }

  static async adminLogin(req: Request, res: Response) {
    try {
      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ status: false, message: "email and password required" });
      }

      const user = await User.findOne({ email: emailPattern(email) });
      if (!user || user.role !== Roles.ADMIN) {
        return res.status(403).json({ status: false, message: "Admin access required" });
      }
      if (user.status !== Status.ACTIVE) {
        return res.status(403).json({ status: false, message: "Account not active" });
      }

      const passwordMatches = encrypt.comparepassword(user.password, password);
      if (!passwordMatches) {
        return res.status(404).json({ status: false, message: "password incorrect!" });
      }

      const token = encrypt.generateToken({
        id: user._id,
        email: user.email,
        firstname: user.firstname,
        lastname: user.lastname,
        role: user.role,
      });
      const access = await AccessService.forUser(user);
      return res.json({
        status: true,
        message: "Login success",
        response: {
          ...AuthController.userPayload(user),
          token,
          permissions: access.permissions,
          unrestricted: access.unrestricted,
          adminRole: access.role,
        },
      });
    } catch (error) {
      return res.status(500).json({ status: false, message: "Internal server error" });
    }
  }

  static async forgotPassword(req: Request, res: Response) {
    try {
      const email = String(req.body.email || "").trim().toLowerCase();
      if (!email) {
        return res.status(400).json({ status: false, message: "Email is required" });
      }

      const user = await User.findOne({ email: emailPattern(email) });
      // Always respond the same way to avoid email enumeration
      if (user) {
        const token = jwt.sign({ id: user._id, email: user.email, purpose: "reset" }, resetSecret(), {
          expiresIn: "1h",
        });
        const webUrl = process.env.WEB_URL || "https://nfsugnetwork.com";
        safeMail(
          sendMail(user.email, "password-reset", {
            firstname: user.firstname,
            token,
            resetUrl: `${webUrl}/reset-password?token=${encodeURIComponent(token)}`,
          })
        );
      }

      return res.status(200).json({
        status: true,
        message: "If that email is registered, a reset link has been sent",
      });
    } catch (error) {
      return res.status(500).json({ message: "Internal server error" });
    }
  }

  static async resetPassword(req: Request, res: Response) {
    try {
      const { token, password, newPassword } = req.body;
      const nextPassword = password || newPassword;
      if (!token || !nextPassword) {
        return res.status(400).json({ status: false, message: "token and password are required" });
      }

      let payload: any;
      try {
        payload = jwt.verify(token, resetSecret());
      } catch {
        return res.status(400).json({ status: false, message: "Invalid or expired reset token" });
      }

      if (payload?.purpose && payload.purpose !== "reset") {
        return res.status(400).json({ status: false, message: "Invalid reset token" });
      }

      const user = await User.findById(payload.id);
      if (!user) {
        return res.status(404).json({ status: false, message: "User not found" });
      }

      user.password = await encrypt.encryptpass(nextPassword);
      await user.save();

      safeMail(sendMail(user.email, "password-reset-success", { firstname: user.firstname }));

      return res.status(200).json({
        status: true,
        message: "Your password has been reset successfully",
      });
    } catch (error) {
      return res.status(500).json({ message: "Internal server error" });
    }
  }
}
