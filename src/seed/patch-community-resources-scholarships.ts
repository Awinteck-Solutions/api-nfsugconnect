/**
 * One-off content patch (does not wipe the DB).
 * Run: npx ts-node src/seed/patch-community-resources-scholarships.ts
 */
import connectToDatabase from "../database/data-source";
import FeatureRecord from "../Features/features/schema/feature-record.schema";

const SAMPLE_PDF = "https://mozilla.github.io/pdf.js/web/compressed.tracemonkey-pldi-09.pdf";
const SAMPLE_SLIDES = "https://www.w3.org/WAI/WCAG21/Techniques/pdf/img/table-word.pdf";

const programmeCommunities = [
  {
    slug: "nutrition-group",
    title: "Nutrition Group",
    description: "Students and alumni focused on human nutrition, public health nutrition, and community practice.",
    tags: ["Nutrition", "Public Health", "Students"],
    category: "education",
    longDescription:
      "A home for nutrition majors and enthusiasts — share readings, placement tips, outreach plans, and research opportunities across Ghana and beyond.",
    eventSlugs: ["launch-for-the-65th-anniversary-ceremony"],
    hostDisplayName: "Nutrition Society",
    location: "NFS Seminar Room, UG Legon",
  },
  {
    slug: "food-science-group",
    title: "Food Science Group",
    description: "Food chemistry, processing, product development, and lab collaboration for food science students.",
    tags: ["Food Science", "Research", "Lab"],
    category: "education",
    longDescription:
      "Collaborate on product development, sensory analysis, and food safety research. Lab schedules, journal clubs, and industry visits live here.",
    eventSlugs: ["food-fraud-and-traceability-site-visit"],
    hostDisplayName: "Food Science Hub",
    location: "Food Science Block, UG Legon",
  },
  {
    slug: "dietetics-group",
    title: "Dietetics Group",
    description: "Clinical dietetics, MNT case discussions, and placement support for aspiring dietitians.",
    tags: ["Dietetics", "Clinical", "Training"],
    category: "education",
    longDescription:
      "Weekly case discussions for clinical placements, licensure prep, and peer support for dietetics students and alumni in practice.",
    eventSlugs: ["dietitian-licensure-and-internship-panel"],
    hostDisplayName: "Dietetics Circle",
    location: "Clinical Skills Lab, UG Legon",
  },
];

const resourcePatches = [
  {
    slug: "food-safety-quality-assurance-lecture-notes",
    title: "HACCP Planning Workbook",
    resourceType: "Lab Manuals",
    category: "food-safety-quality-assurance",
    description: "Step-by-step HACCP plan templates and hazard analysis worksheets for food safety courses.",
    files: [
      { name: "HACCP Planning Workbook.pdf", type: "pdf", url: SAMPLE_PDF },
      { name: "Critical Control Points slides.pdf", type: "slide", url: SAMPLE_SLIDES },
    ],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-2",
    title: "Food Microbiology Lab Manual",
    resourceType: "Lab Manuals",
    category: "food-safety-quality-assurance",
    description: "Practical protocols for plating, enumeration, and hygiene monitoring.",
    files: [{ name: "Microbiology Lab Manual.pdf", type: "pdf", url: SAMPLE_PDF }],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-3",
    title: "Quality Assurance Past Questions",
    resourceType: "Past Questions",
    category: "food-safety-quality-assurance",
    description: "Compiled past questions for food safety and quality assurance papers.",
    files: [{ name: "QA Past Questions 2019-2024.pdf", type: "pdf", url: SAMPLE_PDF }],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-4",
    title: "Sensory Evaluation Flashcards",
    resourceType: "Visual Aids & Flashcards",
    category: "clinical-nutrition",
    description: "Quick-reference cards for sensory attributes and scoring scales.",
    files: [{ name: "Sensory Flashcards.pdf", type: "pdf", url: SAMPLE_PDF }],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-5",
    title: "Medical Nutrition Therapy Protocols",
    resourceType: "Lab Manuals",
    category: "clinical-nutrition",
    description: "Evidence-based MNT protocols for common clinical conditions.",
    files: [
      { name: "MNT Protocols.pdf", type: "pdf", url: SAMPLE_PDF },
      { name: "Case Study Slides.pdf", type: "slide", url: SAMPLE_SLIDES },
    ],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-6",
    title: "Food Chemistry Project Reports",
    resourceType: "Project Works",
    category: "food-science-technology",
    description: "Selected undergraduate project summaries in food composition and processing.",
    files: [{ name: "Food Chemistry Projects.pdf", type: "pdf", url: SAMPLE_PDF }],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-7",
    title: "Product Development Walkthrough",
    resourceType: "Lab Procedure Walkthroughs",
    category: "food-science-technology",
    description: "Guided walkthrough for bench-scale product formulation trials.",
    files: [{ name: "Product Dev Walkthrough.pdf", type: "pdf", url: SAMPLE_PDF }],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-8",
    title: "Internship Application Pack",
    resourceType: "Prep & Career",
    category: "prep-professional-development",
    description: "CV templates, cover letter samples, and interview prompts for NFS placements.",
    files: [
      { name: "Internship Pack.pdf", type: "pdf", url: SAMPLE_PDF },
      { name: "Interview Deck.pdf", type: "slide", url: SAMPLE_SLIDES },
    ],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-9",
    title: "Society Meeting Minutes Archive",
    resourceType: "Archives",
    category: "society-archives-history",
    description: "Selected NFS society minutes and executive reports.",
    files: [{ name: "Society Minutes Sample.pdf", type: "pdf", url: SAMPLE_PDF }],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-10",
    title: "HACCP Walkthrough Video Notes",
    resourceType: "Lab Walkthrough",
    category: "food-safety-quality-assurance",
    description: "Companion notes for the food safety walkthrough series (video + PDF).",
    files: [
      { name: "Walkthrough Notes.pdf", type: "pdf", url: SAMPLE_PDF },
      { name: "Plant hygiene overview", type: "video", url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ", image: "" },
    ],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-11",
    title: "Clinical Assessment Tools Pack",
    resourceType: "Visual Aids & Flashcards",
    category: "clinical-nutrition",
    description: "Assessment forms and anthropometry quick guides for clinical rotations.",
    files: [{ name: "Assessment Tools.pdf", type: "pdf", url: SAMPLE_PDF }],
  },
  {
    slug: "food-safety-quality-assurance-lecture-notes-12",
    title: "Food Policy Reading Pack",
    resourceType: "Project Works",
    category: "food-science-technology",
    description: "Curated readings on food policy, labelling, and regulatory frameworks.",
    files: [{ name: "Food Policy Readings.pdf", type: "pdf", url: SAMPLE_PDF }],
  },
];

const scholarships = [
  {
    slug: "nkabom-ug-phd-food-systems-nutrition",
    title: "Nkabom Collaborative PhD Funding — Food Systems & Nutrition (UG)",
    amount: "Tuition + monthly bursary + research support",
    deadline: "Deadline: 31st January, 2026",
    description:
      "University of Ghana Nkabom Collaborative funding for third-year PhD students researching agriculture, food systems, nutrition, and related fields. Priority for youth, women, refugees/IDPs, and persons with disabilities. Source: nkabom.ug.edu.gh.",
    scholarshipType: "Need-based",
    levelOfStudy: "Research",
    financialNeed: "Partial",
    sponsor: "Nkabom Collaborative · University of Ghana",
    funding: "Tuition, bursary, fieldwork & lab support",
    postedAt: "2025-12-23",
  },
  {
    slug: "nkabom-knust-phd-scholarship-2026",
    title: "Nkabom Collaborative PhD Scholarship — KNUST (Food Systems & Nutrition)",
    amount: "Full-time 3-year PhD research scholarship",
    deadline: "Deadline: 31st March, 2026",
    description:
      "Three-year PhD research scholarship at KNUST for Sustainable Food Systems, Nutrition-Sensitive Agriculture, Nutrition and Nutrigenomics, Entrepreneurship, and Packaging Science. Start: 2026/2027 academic year. Source: knust.edu.gh announcements.",
    scholarshipType: "Merit",
    levelOfStudy: "Research",
    financialNeed: "Not required",
    sponsor: "Nkabom Collaborative · KNUST",
    funding: "Full-time doctoral research support",
    postedAt: "2026-03-03",
  },
  {
    slug: "ug-graduate-research-fund-2026",
    title: "University of Ghana Graduate Research Fund (UGGRF) 2026",
    amount: "Up to GHS 15,000 (PhD) / GHS 7,000 (MPhil)",
    deadline: "Deadline: 20th August, 2026",
    description:
      "Partial support for MPhil and PhD thesis fieldwork and data collection at UG. Priority themes include food production and processing. Source: rid.ug.edu.gh/funding/uggrf.",
    scholarshipType: "Partial",
    levelOfStudy: "Postgraduate",
    financialNeed: "Partial",
    sponsor: "UG Research and Innovation Directorate",
    funding: "Fieldwork & data collection grant",
    postedAt: "2026-01-15",
  },
  {
    slug: "apni-plant-nutrition-scholar-award-2026",
    title: "APNI Plant Nutrition Scholar Award 2026",
    amount: "USD 2,000",
    deadline: "Deadline: 30th April, 2026",
    description:
      "African Plant Nutrition Institute award for MSc/MPhil/PhD students in soil science, agronomy, or horticultural/tree crop science with a plant nutrition focus at African institutions. Source: apni.net.",
    scholarshipType: "Merit",
    levelOfStudy: "International",
    financialNeed: "Not required",
    sponsor: "African Plant Nutrition Institute (APNI)",
    funding: "USD 2,000 scholar award",
    postedAt: "2026-02-27",
  },
];

async function patch() {
  await connectToDatabase();

  const communities = await FeatureRecord.find({ feature: "community", kind: "item" });
  console.log(`Communities: ${communities.length}`);

  for (const record of communities) {
    const data = { ...(record.data || {}) };
    const slug = record.slug;
    if (/^class-of-\d+$/.test(slug) || data.isYearGroup) {
      data.category = "year-groups";
      data.isYearGroup = true;
      data.tags = Array.from(new Set([...(data.tags || []), "Year Group", "Alumni"]));
      const year = Number(String(slug).replace("class-of-", "")) || data.year;
      // Spread year-group events: earlier classes get reunion-style, later get mixer
      if (year && year <= 2021) data.eventSlugs = ["launch-for-the-65th-anniversary-ceremony"];
      else if (year === 2022) data.eventSlugs = ["dietitian-licensure-and-internship-panel", "launch-for-the-65th-anniversary-ceremony"];
      else if (year === 2023) data.eventSlugs = ["food-fraud-and-traceability-site-visit"];
      else data.eventSlugs = [];
      data.location = data.location?.replace(/KNUST/g, "UG Legon") || "University of Ghana, Legon";
    } else if (slug === "community-1") {
      data.eventSlugs = ["food-fraud-and-traceability-site-visit"];
    } else if (slug === "community-2") {
      data.eventSlugs = ["dietitian-licensure-and-internship-panel", "nfs-society-de-stress-and-net-social-mixer"].filter(Boolean);
      // event slug may not exist — keep only what we have
      data.eventSlugs = ["dietitian-licensure-and-internship-panel"];
    } else if (slug === "community-3") {
      data.eventSlugs = ["launch-for-the-65th-anniversary-ceremony"];
    } else {
      data.eventSlugs = [];
    }
    delete data.upcomingEvents;
    record.data = data;
    record.markModified("data");
    await record.save();
    console.log(`patched community ${slug} →`, data.eventSlugs);
  }

  for (const item of programmeCommunities) {
    await FeatureRecord.findOneAndUpdate(
      { feature: "community", kind: "item", slug: item.slug },
      {
        data: {
          ...item,
          id: item.slug,
          image: "../assets/figma/resources/clinical-nutrition.jpg",
          hostName: item.hostDisplayName,
          hostAvatar: "../assets/figma/success-stories/story-1.jpg",
          joinStatus: "Open To Join",
          memberCount: 86,
          isJoined: false,
          isLive: false,
          liveLabel: null,
          isYearGroup: false,
          members: [],
          settings: {
            fullName: item.hostDisplayName,
            handle: `@${item.slug}`,
            avatar: "../assets/figma/success-stories/story-1.jpg",
            roles: ["Community Host"],
            location: item.location,
            joinedDate: "Active community",
            stats: { created: 4, joined: 86, attended: 12 },
            about: item.longDescription,
          },
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    console.log(`upserted community ${item.slug}`);
  }

  for (const item of resourcePatches) {
    const record = await FeatureRecord.findOne({ feature: "resources", kind: "item", slug: item.slug });
    if (!record) {
      console.log(`skip missing resource ${item.slug}`);
      continue;
    }
    record.data = {
      ...(record.data || {}),
      title: item.title,
      resourceType: item.resourceType,
      category: item.category,
      description: item.description,
      postedBy: record.data?.postedBy || record.data?.lecturer || "Department",
      postedByRole: record.data?.postedByRole || "Lecturer",
      files: item.files,
    };
    record.markModified("data");
    await record.save();
    console.log(`patched resource ${item.slug}`);
  }

  // Soft-archive duplicate placeholder scholarships: keep first 4 slots replaced with real ones
  const existing = await FeatureRecord.find({ feature: "scholarships", kind: "item" }).sort({ createdAt: 1 });
  for (let i = 0; i < scholarships.length; i += 1) {
    const item = scholarships[i];
    const target = existing[i];
    if (target) {
      target.slug = item.slug;
      target.data = { ...item, id: item.slug, image: target.data?.image || "" };
      target.markModified("data");
      await target.save();
      console.log(`updated scholarship slot ${i + 1} → ${item.slug}`);
    } else {
      await FeatureRecord.create({ feature: "scholarships", kind: "item", slug: item.slug, data: { ...item, id: item.slug } });
      console.log(`created scholarship ${item.slug}`);
    }
  }

  // Retitle remaining generic scholarships so they don't drown the real ones
  for (let i = scholarships.length; i < existing.length; i += 1) {
    const record = existing[i];
    if (String(record.data?.title || "").includes("Sustainability Leaders")) {
      record.data = {
        ...record.data,
        title: `${record.data.title} (archived demo)`,
        deadline: "Deadline: 1st January, 2024",
      };
      record.markModified("data");
      await record.save();
    }
  }

  console.log("Patch complete");
  process.exit(0);
}

patch().catch((error) => {
  console.error(error);
  process.exit(1);
});
