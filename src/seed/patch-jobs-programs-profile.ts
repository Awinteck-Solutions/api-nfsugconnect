/**
 * Patch jobs + programme admissions extras (does not wipe the DB).
 * Run: npx ts-node src/seed/patch-jobs-programs-profile.ts
 */
import connectToDatabase from "../database/data-source";
import FeatureRecord from "../Features/features/schema/feature-record.schema";

const jobs = [
  {
    slug: "food-scientist-kumasi-production",
    title: "Food Scientist",
    company: "Afribooster / Jobberman Ghana posting",
    category: "Food Science & Product Development",
    location: "Kumasi, Ghana",
    type: "Full-time",
    salary: "Attractive",
    experienceLevel: "Entry Level",
    logo: "https://logo.clearbit.com/jobberman.com.gh",
    summary:
      "Supervise production quality, refine recipes for nutrition and shelf life, and support new product development in a food manufacturing environment.",
    description: `<p>Industry posting aligned with a Food Scientist vacancy listed for Ghana (Jobberman / Afribooster). Ideal for Nutrition, Dietetics, Food Science, or Food Technology graduates.</p>
<ul>
<li>Supervise day-to-day production activities and hygiene standards.</li>
<li>Develop and refine recipes for nutritional quality and consistency.</li>
<li>Support long-shelf-life product trials and nutritional assessments.</li>
<li>Ensure compliance with food safety and regulatory requirements.</li>
</ul>
<p><strong>Requirements:</strong> Bachelor’s in Nutrition, Dietetics, Food Science, or Food Technology with 1–2 years’ relevant experience preferred.</p>`,
  },
  {
    slug: "quality-assurance-officer-happy-program-accra",
    title: "Quality Assurance Officer",
    company: "HAPPY Program",
    category: "Food Safety & Quality Assurance",
    location: "Accra, Ghana",
    type: "Full-time",
    salary: "GHS 2,000 – 2,410 / month",
    experienceLevel: "Entry Level",
    logo: "https://logo.clearbit.com/fao.org",
    summary:
      "Maintain HACCP and FSSC 22000 systems across incoming materials, production, packaging, and finished goods in a food manufacturing programme.",
    description: `<p>Quality Assurance Officer role focused on food safety compliance in Accra manufacturing operations.</p>
<ul>
<li>Maintain and improve HACCP / FSSC 22000 systems; monitor GMP and GHP.</li>
<li>Inspect materials, process controls, labelling, allergens, and traceability.</li>
<li>Support CAPA, internal audits, mock recalls, and supplier evaluation.</li>
</ul>
<p><strong>Requirements:</strong> Degree/diploma in Food Science, Food Technology, Microbiology, or Quality Management; working knowledge of HACCP, ISO 22000, and FSSC 22000.</p>`,
  },
  {
    slug: "quality-assurance-officer-la-belle-farms",
    title: "Quality Assurance Officer",
    company: "La Belle Farms",
    category: "Food Safety & Quality Assurance",
    location: "Accra, Ghana",
    type: "Full-time",
    salary: "Competitive",
    experienceLevel: "Mid Level",
    logo: "https://logo.clearbit.com/agriculture.gov.gh",
    summary:
      "Uphold product quality and food safety across production, storage, and finished goods for an agribusiness / food processing operation.",
    description: `<p>La Belle Farms seeks a QA professional to monitor product quality and enforce food safety standards.</p>
<ul>
<li>Develop and monitor QA procedures for raw materials through finished products.</li>
<li>Conduct inspections of production, storage, and operational processes.</li>
<li>Apply HACCP, ISO 22000, and GMP knowledge in an FMCG / agribusiness setting.</li>
</ul>
<p><strong>Requirements:</strong> HND or Bachelor’s in Food Science, Food Technology, QA, Agriculture, Biological Sciences, or Chemistry; 2–3 years’ relevant experience.</p>`,
  },
  {
    slug: "quality-assurance-specialist-nestle-ghana-bawku",
    title: "Quality Assurance Specialist",
    company: "Nestlé Ghana",
    category: "Food & Beverage Quality",
    location: "Bawku, Ghana",
    type: "Full-time",
    salary: "Competitive",
    experienceLevel: "Mid Level",
    logo: "https://logo.clearbit.com/nestle.com",
    summary:
      "Lead line audits, HACCP/ISO adherence, and chemical & microbiological testing in Nestlé Ghana food & beverage operations.",
    description: `<p>Nestlé Ghana Quality Assurance Specialist vacancy in Bawku for food & beverage manufacturing.</p>
<ul>
<li>Audit production lines against HACCP and ISO standards.</li>
<li>Perform chemical and microbiological testing on materials and finished products.</li>
<li>Drive compliance and continuous improvement in QA/QC.</li>
</ul>
<p><strong>Requirements:</strong> Bachelor’s in Food Science, Chemistry, or related field; 3–5 years’ food-manufacturing QA experience.</p>`,
  },
  {
    slug: "programme-associate-food-technologist-wfp-ghana",
    title: "Programme Associate (Food Technologist)",
    company: "World Food Programme (WFP)",
    category: "Food Technology & Humanitarian",
    location: "Accra, Ghana",
    type: "Contract",
    salary: "UN SC6 scale",
    experienceLevel: "Mid Level",
    logo: "https://logo.clearbit.com/wfp.org",
    summary:
      "Support food quality and safety analysis for WFP Ghana operations — risk assessment, loss reduction, and technical programme reporting.",
    description: `<p>WFP Ghana Programme Associate (Food Technologist) — SC6, Accra (renewable 12-month contract).</p>
<ul>
<li>Analyse and report on food quality and safety to inform risk management.</li>
<li>Recommend controls to reduce commodity losses and quality incidents.</li>
<li>Support investigations after food safety incidents and maintain technical records.</li>
</ul>
<p><strong>Requirements:</strong> Post-secondary qualification in Food Technology, Health Sciences, Food Control, Nutrition, or related field.</p>`,
  },
  {
    slug: "clinical-dietitian-korle-bu-accra",
    title: "Clinical Dietitian",
    company: "Korle Bu Teaching Hospital (demo listing)",
    category: "Clinical Nutrition & Dietetics",
    location: "Accra, Ghana",
    type: "Full-time",
    salary: "GHS competitive",
    experienceLevel: "Entry Level",
    logo: "https://logo.clearbit.com/kbth.gov.gh",
    summary:
      "Provide medical nutrition therapy, ward rounds support, and patient counselling in a tertiary hospital dietetics unit.",
    description: `<p>Clinical dietetics role for NFS / Dietetics graduates entering hospital practice in Accra.</p>
<ul>
<li>Assess patients and implement medical nutrition therapy plans.</li>
<li>Collaborate with medical teams on therapeutic diets and discharge education.</li>
<li>Maintain clinical documentation and contribute to department QI.</li>
</ul>`,
  },
  {
    slug: "community-nutrition-officer-ghs-ashanti",
    title: "Community Nutrition Officer",
    company: "Ghana Health Service (district posting demo)",
    category: "Public Health Nutrition",
    location: "Ashanti Region, Ghana",
    type: "Full-time",
    salary: "GHS government scale",
    experienceLevel: "Entry Level",
    logo: "https://logo.clearbit.com/moh.gov.gh",
    summary:
      "Deliver community nutrition programmes, growth monitoring support, and nutrition education across district health facilities.",
    description: `<p>Community / public health nutrition posting modelled on Ghana Health Service district roles.</p>
<ul>
<li>Support CMAM, IYCF counselling, and facility-based nutrition education.</li>
<li>Collect and report nutrition indicators for the district health information system.</li>
<li>Coordinate outreach with CHOs and partner NGOs.</li>
</ul>`,
  },
  {
    slug: "food-safety-compliance-intern-fan-milk",
    title: "Food Safety & Compliance Intern",
    company: "Fan Milk PLC",
    category: "Food Safety & Quality Assurance",
    location: "Tema, Ghana",
    type: "Internship",
    salary: "Internship stipend",
    experienceLevel: "Entry Level",
    logo: "https://logo.clearbit.com/fanmilk.com",
    summary:
      "Support GMP audits, hygiene checklists, and lab sampling routines in a dairy / frozen desserts manufacturing plant.",
    description: `<p>Internship for Food Science students interested in industrial food safety.</p>
<ul>
<li>Assist QA officers with line hygiene and documentation checks.</li>
<li>Support sample collection and basic laboratory logging.</li>
<li>Learn FSSC / HACCP documentation in a working plant.</li>
</ul>`,
  },
];

const programExtras = {
  undergraduate: {
    sourceUrl: "https://www.ug.edu.gh/nutrition/academics/undergraduate-admission",
    admissionsNote:
      "Applicants should consult UG’s undergraduate admissions portal for current requirements, subject combinations, procedures, and deadlines. Contact: pad@ug.edu.gh · P. O. Box LG 25, Legon-Accra.",
    highlightAdds: [
      "BSc. Nutrition",
      "BSc. Food Science",
      "BSc. Nutrition and Food Science",
      "BSc. Nutrition and Biochemistry",
      "BSc. Food Science and Biochemistry",
      "Level 100 Biological Sciences foundation, then specialisation from Level 200",
    ],
  },
  graduate: {
    sourceUrl: "https://www.ug.edu.gh/nutrition/academics/graduate-admission",
    admissionsNote:
      "Graduate applications go through the University of Ghana School of Graduate Studies. For departmental enquiries: pad@ug.edu.gh.",
    highlightAdds: ["MPhil Food Science", "MPhil Nutrition", "Apply via UG School of Graduate Studies"],
  },
  phd: {
    sourceUrl: "https://www.ug.edu.gh/nutrition/academics/graduate-admission",
    admissionsNote:
      "PhD applications follow UG School of Graduate Studies procedures. Fee-paying doctoral programmes; check the current SGS admissions circular for deadlines.",
    highlightAdds: ["PhD Nutritional Science", "PhD Food Science"],
  },
};

async function upsertJob(job: any) {
  await FeatureRecord.updateOne(
    { feature: "jobs", kind: "item", slug: job.slug },
    { $set: { data: job } },
    { upsert: true }
  );
}

async function enrichProgram(slug: string, extras: any) {
  const record = await FeatureRecord.findOne({ feature: "programs", kind: "item", slug });
  if (!record) {
    console.log(`skip program ${slug} (missing)`);
    return;
  }
  const data = { ...(record.data || {}) };
  if (!data.sourceUrl) data.sourceUrl = extras.sourceUrl;
  if (!data.admissionsNote) data.admissionsNote = extras.admissionsNote;
  const highlights = Array.isArray(data.highlights) ? [...data.highlights] : [];
  const norm = (value: string) => String(value || "").toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  const seen = new Set(highlights.map((item: string) => norm(item)));
  (extras.highlightAdds || []).forEach((item: string) => {
    const key = norm(item);
    if (!key || seen.has(key)) return;
    seen.add(key);
    highlights.push(item);
  });
  data.highlights = highlights;
  record.data = data;
  record.markModified("data");
  await record.save();
  console.log(`enriched program ${slug}`);
}

async function main() {
  await connectToDatabase();
  const keep = jobs.map((job) => job.slug);
  const removed = await FeatureRecord.deleteMany({ feature: "jobs", kind: "item", slug: { $nin: keep } });
  console.log(`removed ${removed.deletedCount || 0} legacy jobs`);
  for (const job of jobs) {
    await upsertJob(job);
    console.log(`upserted job ${job.slug}`);
  }
  for (const [slug, extras] of Object.entries(programExtras)) {
    await enrichProgram(slug, extras);
  }
  console.log("done");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
