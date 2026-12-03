/**
 * Upsert year groups + communities for 1990–2026 with animated gradient covers
 * and empty members (no dummy people).
 * Run: npx ts-node src/seed/patch-year-groups-1990-2006.ts
 */
import connectToDatabase from "../database/data-source";
import FeatureRecord from "../Features/features/schema/feature-record.schema";

const START = 1990;
const END = 2026;

function yearGroupData(year: number) {
  return {
    id: `yg-${year}`,
    slug: `class-of-${year}`,
    year,
    program: "Nutrition & Food Science",
    cover: "",
    coverMode: "gradient",
    members: 0,
    memberCount: 0,
    admins: [],
    activity: "",
    description: `Official year group for the Class of ${year} — alumni of the Department of Nutrition and Food Science, University of Ghana.`,
    communitySlug: `class-of-${year}`,
    joined: false,
    isYearGroup: true,
  };
}

function communityData(year: number) {
  return {
    id: `yg-${year}`,
    slug: `class-of-${year}`,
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
  };
}

async function main() {
  await connectToDatabase();

  for (let year = START; year <= END; year += 1) {
    const slug = `class-of-${year}`;
    await FeatureRecord.updateOne(
      { feature: "year-groups", kind: "item", slug },
      { $set: { data: yearGroupData(year) } },
      { upsert: true }
    );
    await FeatureRecord.updateOne(
      { feature: "community", kind: "item", slug },
      { $set: { data: communityData(year) } },
      { upsert: true }
    );
    console.log(`upserted ${slug}`);
  }

  // Clear dummy members / stock covers on any leftover year-group communities.
  const yearCommunities = await FeatureRecord.find({
    feature: "community",
    kind: "item",
    $or: [{ "data.isYearGroup": true }, { "data.category": "year-groups" }, { slug: /^class-of-\d{4}$/ }],
  });

  for (const record of yearCommunities) {
    const data: any = { ...(record.data || {}) };
    const year = Number(data.year || String(record.slug || "").match(/^class-of-(\d{4})$/i)?.[1] || 0);
    data.members = [];
    data.memberCount = 0;
    data.image = data.coverMode === "image" && data.image && !String(data.image).includes("/assets/") ? data.image : "";
    data.coverMode = data.image ? "image" : "gradient";
    data.isYearGroup = true;
    data.category = "year-groups";
    if (year) data.year = year;
    record.data = data;
    record.markModified("data");
    await record.save();
  }
  console.log(`cleaned ${yearCommunities.length} year-group communities`);
  console.log("done");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
