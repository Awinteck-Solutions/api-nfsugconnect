import FeatureRecord from "../Features/features/schema/feature-record.schema";

export function mentorSlugForUser(user: any) {
  const fallback = `mentor-${String(user?._id || "").slice(-8)}`;
  return (
    String(user?.mentorSlug || user?.handle || fallback)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || fallback
  );
}

export function buildMentorPublicPayload(
  user: any,
  extras: {
    availability?: string;
    focusAreas?: string[];
    available?: boolean;
  } = {},
) {
  const name = [user?.firstname, user?.lastname].filter(Boolean).join(" ") || "Alumni mentor";
  const slug = mentorSlugForUser(user);
  const focusAreas = Array.isArray(extras.focusAreas)
    ? extras.focusAreas.map((item) => String(item).trim()).filter(Boolean).slice(0, 12)
    : Array.isArray(user?.skills)
      ? user.skills.map((item: any) => String(item).trim()).filter(Boolean).slice(0, 12)
      : [];
  const available = extras.available ?? Boolean(user?.mentorshipAvailable);
  const availability = String(
    extras.availability || user?.mentorAvailability || "2 slots/month",
  )
    .trim()
    .slice(0, 120);

  const socials = user?.socials && typeof user.socials === "object" ? user.socials : {};

  return {
    title: name,
    name,
    slug,
    email: user?.email || "",
    headline: user?.headline || "",
    bio: user?.bio || "",
    program: user?.program || "",
    classYear: user?.classYear || null,
    company: user?.organisation || "",
    location: user?.location || "",
    avatar: user?.profileImage || "",
    image: user?.profileImage || "",
    skills: focusAreas,
    socials,
    social: socials,
    availability,
    mentorshipAvailable: available,
    focusAreas,
    expertise: focusAreas,
    rating: 5,
    menteeCount: Number(user?.menteeCount || 0),
    sessionsCompleted: Number(user?.sessionsCompleted || 0),
    userId: String(user?._id || ""),
  };
}

export async function syncMentorPublicRecords(
  user: any,
  extras: {
    availability?: string;
    focusAreas?: string[];
    available?: boolean;
  } = {},
) {
  if (!user?._id) return null;
  const payload = buildMentorPublicPayload(user, extras);
  const available = payload.mentorshipAvailable;
  const slug = payload.slug;

  if (available) {
    await FeatureRecord.updateOne(
      { feature: "mentors", kind: "item", slug },
      { $set: { feature: "mentors", kind: "item", slug, data: payload } },
      { upsert: true },
    );

    const profileSlug =
      String(user.handle || slug)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || slug;
    const existingProfile = await FeatureRecord.findOne({
      feature: "alumni-profiles",
      kind: "item",
      slug: profileSlug,
    }).lean();
    await FeatureRecord.updateOne(
      { feature: "alumni-profiles", kind: "item", slug: profileSlug },
      {
        $set: {
          feature: "alumni-profiles",
          kind: "item",
          slug: profileSlug,
          data: {
            ...(existingProfile?.data || {}),
            ...payload,
            mentorshipAvailable: true,
            slug: profileSlug,
          },
        },
      },
      { upsert: true },
    );
  } else if (user.mentorSlug || slug) {
    await FeatureRecord.updateOne(
      { feature: "mentors", kind: "item", slug: user.mentorSlug || slug },
      { $set: { "data.mentorshipAvailable": false, "data.availability": "Unavailable" } },
    );
  }

  return payload;
}

export function overlayMentorFromUser(item: any, user: any) {
  if (!item || !user) return item;
  const focusAreas = Array.isArray(item.focusAreas) && item.focusAreas.length
    ? item.focusAreas
    : Array.isArray(item.expertise) && item.expertise.length
      ? item.expertise
      : Array.isArray(user.skills)
        ? user.skills
        : [];
  const name = [user.firstname, user.lastname].filter(Boolean).join(" ");
  const socials = user.socials && typeof user.socials === "object" ? user.socials : (item.socials || item.social || {});
  return {
    ...item,
    name: name || item.name,
    title: name || item.title,
    email: user.email || item.email,
    headline: user.headline || item.headline || "",
    bio: user.bio || item.bio || "",
    program: user.program || item.program || "",
    classYear: user.classYear ?? item.classYear ?? null,
    company: user.organisation || item.company || "",
    industry: user.industry || item.industry || "",
    location: user.location || item.location || "",
    avatar: user.profileImage || item.avatar || item.image || "",
    image: user.profileImage || item.image || item.avatar || "",
    skills: Array.isArray(user.skills) && user.skills.length ? user.skills : (Array.isArray(item.skills) && item.skills.length ? item.skills : focusAreas),
    expertise: Array.isArray(item.expertise) && item.expertise.length ? item.expertise : focusAreas,
    focusAreas,
    socials,
    social: socials,
    education: Array.isArray(user.education) ? user.education : item.education || [],
    experience: Array.isArray(user.experience) ? user.experience : item.experience || [],
    achievements: Array.isArray(user.achievements) ? user.achievements : item.achievements || [],
    certifications: Array.isArray(user.certifications) ? user.certifications : item.certifications || [],
    languages: Array.isArray(user.languages) ? user.languages : item.languages || [],
    mentorshipAvailable: Boolean(user.mentorshipAvailable ?? item.mentorshipAvailable),
    availability: user.mentorAvailability || item.availability || "2 slots/month",
    userId: String(user._id),
  };
}
