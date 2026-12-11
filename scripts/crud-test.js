/*
 * End-to-end CRUD test against a running API.
 *
 *   API_URL=http://localhost:8399 node scripts/crud-test.js
 *
 * Every record it creates carries the run tag (zz-crudtest-<id>) and is removed at the end.
 * Existing data is fingerprinted before and after the run; the script fails if anything else changed.
 * Point it at an API started with mail disabled (e.g. MAIL_HOST=127.0.0.1 MAIL_PORT=9) so no real emails go out.
 */
require("dotenv").config();
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const API = process.env.API_URL || "http://localhost:8399";
const RUN = `zz-crudtest-${Date.now().toString(36)}`;
const PASSWORD = "CrudTest#2026";
const EMAIL = (name) => `${RUN}-${name}@example.com`;
const TEST_YEAR_SLUGS = ["class-of-1902", "class-of-2099", "class-of-1903"];
const uploadRoot = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(__dirname, "..", "uploads");

const results = [];
const uploaded = [];
let db;

function check(area, name, ok, detail = "") {
  results.push({ area, name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"}  [${area}] ${name}${!ok && detail ? `  →  ${detail}` : ""}`);
}

async function call(method, url, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${API}${url}`, { method, headers, body: payload });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON */ }
  return { status: res.status, json: json || {} };
}

const describe = (r) => `${r.status} ${r.json?.message || ""}`.trim();

/* ---------- fingerprint of existing (non-test) data ---------- */

const VOLATILE = new Set(["updatedAt", "lastSeenAt", "__v"]);
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object" && !(value instanceof Date) && !(value instanceof mongoose.Types.ObjectId)) {
    return Object.keys(value).sort().filter((key) => !VOLATILE.has(key)).reduce((out, key) => {
      out[key] = stable(value[key]);
      return out;
    }, {});
  }
  return value;
}

function testFilters(testUserIds) {
  const tag = new RegExp(`^${RUN}`);
  return {
    users: { email: { $not: tag } },
    featurerecords: { slug: { $not: tag } },
    interactions: {
      $nor: [
        { targetSlug: tag },
        { actorId: { $in: testUserIds } },
        { "payload.email": tag },
      ],
    },
    roles: { slug: { $not: tag } },
    sitecontents: { title: { $not: tag } },
  };
}

async function fingerprint(testUserIds = []) {
  const filters = testFilters(testUserIds);
  const out = {};
  for (const [name, filter] of Object.entries(filters)) {
    const docs = await db.collection(name).find(filter).sort({ _id: 1 }).toArray();
    out[name] = {
      count: docs.length,
      hash: crypto.createHash("sha256").update(JSON.stringify(docs.map(stable))).digest("hex"),
      docs: new Map(docs.map((doc) => [String(doc._id), JSON.stringify(stable(doc))])),
    };
  }
  return out;
}

/* ---------- sample records per feature ---------- */

const FEATURES = [
  { feature: "jobs", path: "/jobs", sample: { title: "Test Job", company: "Test Co", location: "Accra", type: "Full-time" }, actions: ["applications", "submissions"] },
  { feature: "events", path: "/events", sample: { title: "Test Event", date: "2099-01-01", location: "Legon" }, actions: ["rsvp", "submissions"] },
  { feature: "news", path: "/news", sample: { title: "Test News", excerpt: "Excerpt" }, actions: ["tips"] },
  { feature: "scholarships", path: "/scholarships", sample: { title: "Test Scholarship", deadline: "2099-01-01" }, actions: ["applications", "submissions"] },
  { feature: "resource-categories", path: "/resources/categories", sample: { title: "Test Category" }, actions: [] },
  { feature: "resources", path: "/resources", sample: { title: "Test Resource", category: "test" }, actions: ["submissions"] },
  { feature: "success-stories", path: "/success-stories", sample: { title: "Test Story" }, actions: ["submissions"] },
  { feature: "marketplace", path: "/marketplace", sample: { name: "Test Shop", category: "Food", products: ["Test product"] }, actions: ["enquiries", "submissions"] },
  { feature: "support", path: "/support", sample: { title: "Test Campaign", goal: 1000, raised: 0 }, actions: ["donations", "submissions"] },
  { feature: "community", path: "/community", sample: { title: "Test Community", description: "Test", members: [] }, actions: ["join", "messages", "submissions"] },
  { feature: "alumni-profiles", path: "/alumni/profiles", sample: { name: "Test Alumnus" }, actions: ["connect", "messages"] },
  { feature: "year-groups", path: "/alumni/year-groups", sample: { title: "Test Year Group", year: 1903 }, actions: ["posts", "comments", "rsvp"] },
  { feature: "mentors", path: "/alumni/mentors", sample: { name: "Test Mentor", mentorshipAvailable: true }, actions: ["requests"] },
  { feature: "leadership", path: "/about/leadership", sample: { name: "Test Leader" }, actions: [] },
  { feature: "staff", path: "/about/staff", sample: { name: "Test Staff" }, actions: [] },
  { feature: "programs", path: "/about/programs", sample: { title: "Test Program" }, actions: [] },
];

const titleOf = (data) => data?.title || data?.name;

/* ---------- setup ---------- */

async function createAdmin(name, adminRole) {
  const created = await db.collection("users").insertOne({
    email: EMAIL(name),
    password: bcrypt.hashSync(PASSWORD, 10),
    firstname: "Crud",
    lastname: `Test ${name}`,
    role: "ADMIN",
    adminRole,
    status: "ACTIVE",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return created.insertedId;
}

async function register(name, extra) {
  const r = await call("POST", "/auth/register", {
    body: { firstname: "Crud", lastname: `Test ${name}`, email: EMAIL(name), password: PASSWORD, ...extra },
  });
  return r;
}

/* ---------- test groups ---------- */

async function testAuth(ctx) {
  const A = "Auth";
  const student = await register("student", { role: "student", classYear: 2099, program: "BSc Test" });
  check(A, "register student", student.status === 201 && student.json.response?.token, describe(student));
  ctx.student = { id: student.json.response?._id, token: student.json.response?.token };

  const alumni = await register("alumni", { role: "alumni", classYear: 1902 });
  check(A, "register alumni (past class year)", alumni.status === 201 && alumni.json.response?.role === "ALUMNI", describe(alumni));
  ctx.alumni = { id: alumni.json.response?._id, token: alumni.json.response?.token };
  ctx.userIds.push(ctx.alumni.id);

  const lecturer = await register("lecturer", { role: "lecturer", organisation: "Test Dept" });
  check(A, "register lecturer", lecturer.status === 201 && lecturer.json.response?.role === "LECTURER", describe(lecturer));
  ctx.lecturer = { id: lecturer.json.response?._id, token: lecturer.json.response?.token };

  const other = await register("other-missing", { role: "other" });
  check(A, "register 'other' without a role description is rejected", other.status === 400, describe(other));

  const escalate = await register("escalate", { role: "admin" });
  check(A, "public register cannot create an admin", escalate.status === 201 && escalate.json.response?.role !== "ADMIN", describe(escalate));
  ctx.escalate = { id: escalate.json.response?._id, token: escalate.json.response?.token };

  const dup = await register("student", { role: "student" });
  check(A, "duplicate email is rejected with 409", dup.status === 409, describe(dup));
  check(A, "duplicate email error does not leak database internals", !dup.json.other, JSON.stringify(dup.json.other || {}).slice(0, 80));

  const mixed = await call("POST", "/auth/register", {
    body: { firstname: "Crud", lastname: "Mixed", email: EMAIL("Mixed-Case").replace(RUN, RUN.toUpperCase()), password: PASSWORD, role: "student" },
  });
  check(A, "register with mixed-case email", mixed.status === 201, describe(mixed));
  const mixedLogin = await call("POST", "/auth/login", { body: { email: EMAIL("mixed-case"), password: PASSWORD } });
  check(A, "login works regardless of email case", mixedLogin.status === 200 && mixedLogin.json.response?.token, describe(mixedLogin));
  const mixedDup = await call("POST", "/auth/register", { body: { firstname: "Crud", lastname: "Mixed", email: EMAIL("mixed-case"), password: PASSWORD } });
  check(A, "same email in different case is treated as duplicate", mixedDup.status === 409, describe(mixedDup));

  const login = await call("POST", "/auth/login", { body: { email: EMAIL("student"), password: PASSWORD } });
  check(A, "login with correct password", login.status === 200 && login.json.response?.token, describe(login));
  const bad = await call("POST", "/auth/login", { body: { email: EMAIL("student"), password: "wrong-password" } });
  check(A, "login with wrong password is rejected", bad.status >= 400 && bad.status < 500, describe(bad));

  const adminLogin = await call("POST", "/auth/admin/login", { body: { email: EMAIL("admin"), password: PASSWORD } });
  check(A, "admin login", adminLogin.status === 200 && adminLogin.json.response?.token, describe(adminLogin));
  ctx.admin.token = adminLogin.json.response?.token;
  const memberAsAdmin = await call("POST", "/auth/admin/login", { body: { email: EMAIL("student"), password: PASSWORD } });
  check(A, "member cannot use admin login", memberAsAdmin.status === 403, describe(memberAsAdmin));

  const openAdminRegister = await call("POST", "/auth/admin/register", {
    body: { firstname: "Crud", lastname: "Sneaky", email: EMAIL("sneaky-admin"), password: PASSWORD },
  });
  check(A, "anonymous /auth/admin/register cannot create an admin", openAdminRegister.status === 401 || openAdminRegister.status === 403, describe(openAdminRegister));
}

async function testFeature(ctx, def) {
  const A = `Feature: ${def.feature}`;
  const slug = `${RUN}-${def.feature}`;
  const base = { ...def.sample, slug };
  const label = titleOf(def.sample);
  const nameKey = def.sample.title ? "title" : "name";

  const anon = await call("POST", def.path, { body: base });
  check(A, "create without login is rejected (401)", anon.status === 401, describe(anon));
  const member = await call("POST", def.path, { token: ctx.student.token, body: base });
  check(A, "create as member is rejected (403)", member.status === 403, describe(member));

  const created = await call("POST", def.path, { token: ctx.admin.token, body: base });
  check(A, "create", created.status === 201 && created.json.response?.slug === slug, describe(created));

  const list = await call("GET", def.path);
  check(A, "list includes new record", (list.json.response || []).some((item) => item.slug === slug), describe(list));
  const detail = await call("GET", `${def.path}/${slug}`);
  check(A, "read detail", detail.status === 200 && titleOf(detail.json.response) === label, describe(detail));

  const dup = await call("POST", def.path, { token: ctx.admin.token, body: { ...base, [nameKey]: "Overwritten" } });
  const afterDup = await call("GET", `${def.path}/${slug}`);
  check(
    A,
    "creating with an existing slug does not overwrite the existing record",
    titleOf(afterDup.json.response) === label,
    `create returned ${dup.status}; record title is now "${titleOf(afterDup.json.response)}"`,
  );
  if (dup.json.response?.slug && dup.json.response.slug !== slug) ctx.extraSlugs.push([def.path, dup.json.response.slug]);

  const updated = await call("PATCH", `${def.path}/${slug}`, { token: ctx.admin.token, body: { [nameKey]: `${label} Updated` } });
  check(A, "update", updated.status === 200 && titleOf(updated.json.response) === `${label} Updated`, describe(updated));
  const memberPatch = await call("PATCH", `${def.path}/${slug}`, { token: ctx.student.token, body: { [nameKey]: "Hacked" } });
  check(A, "update as member is rejected (403)", memberPatch.status === 403, describe(memberPatch));

  await call("PATCH", `${def.path}/${slug}`, { token: ctx.admin.token, body: { visibility: "draft" } });
  const draftPublic = await call("GET", `${def.path}/${slug}`);
  const draftList = await call("GET", def.path);
  const draftAdmin = await call("GET", `${def.path}?drafts=1`, { token: ctx.admin.token });
  check(
    A,
    "draft is hidden publicly but visible to admins",
    draftPublic.status === 404
      && !(draftList.json.response || []).some((item) => item.slug === slug)
      && (draftAdmin.json.response || []).some((item) => item.slug === slug),
    `public detail ${draftPublic.status}`,
  );
  await call("PATCH", `${def.path}/${slug}`, { token: ctx.admin.token, body: { visibility: "published" } });

  if (def.feature === "marketplace") {
    const noProducts = await call("POST", def.path, { token: ctx.admin.token, body: { name: "No products", slug: `${slug}-bad`, products: [] } });
    check(A, "listing without products is rejected", noProducts.status === 400, describe(noProducts));
    const tooMany = await call("PATCH", `${def.path}/${slug}`, { token: ctx.admin.token, body: { gallery: ["a", "b", "c", "d", "e", "f"] } });
    check(A, "gallery over five images is rejected", tooMany.status === 400, describe(tooMany));
  }

  for (const action of def.actions) {
    let body = { fullName: "Crud Test", email: EMAIL("actor"), message: "CRUD test", title: `${RUN} ${def.feature} ${action}` };
    if (action === "donations") body = { ...body, amount: 25 };
    const target = action === "submissions" ? "new" : slug;
    const r = await call("POST", `${def.path}/${target}/${action}`, { token: ctx.student.token, body });
    check(A, `action: ${action}`, r.status === 201, describe(r));
  }
  if (def.feature === "support") {
    const after = await call("GET", `${def.path}/${slug}`);
    check(A, "donation updates raised total", Number(after.json.response?.raised) === 25, `raised=${after.json.response?.raised}`);
    const badAmount = await call("POST", `${def.path}/${slug}/donations`, { body: { amount: 0, email: EMAIL("actor") } });
    check(A, "donation with invalid amount is rejected", badAmount.status === 400, describe(badAmount));
  }
  const unknown = await call("POST", `${def.path}/${slug}/not-an-action`, { body: {} });
  check(A, "unknown action is rejected", unknown.status === 404, describe(unknown));

  const renamed = `${slug}-renamed`;
  const rename = await call("PATCH", `${def.path}/${slug}`, { token: ctx.admin.token, body: { slug: renamed } });
  const oldSlug = await call("GET", `${def.path}/${slug}`);
  const newSlug = await call("GET", `${def.path}/${renamed}`);
  check(A, "rename slug", rename.status === 200 && oldSlug.status === 404 && newSlug.status === 200, `${describe(rename)}; old ${oldSlug.status}, new ${newSlug.status}`);

  const missing = await call("PATCH", `${def.path}/${RUN}-does-not-exist`, { token: ctx.admin.token, body: { title: "x" } });
  check(A, "update missing record returns 404", missing.status === 404, describe(missing));

  if (def.feature === "community") return renamed;
  const del = await call("DELETE", `${def.path}/${renamed}`, { token: ctx.admin.token });
  const gone = await call("GET", `${def.path}/${renamed}`);
  const again = await call("DELETE", `${def.path}/${renamed}`, { token: ctx.admin.token });
  check(A, "delete", del.status === 200 && gone.status === 404, describe(del));
  check(A, "delete again returns 404", again.status === 404, describe(again));
  return null;
}

async function testSettings(ctx) {
  const A = "Settings";
  const candidates = ["programs", "staff", "leadership", "resource-categories"];
  for (const feature of candidates) {
    const existing = await db.collection("featurerecords").findOne({ feature, kind: "config", slug: "main" });
    if (existing) continue;
    const def = FEATURES.find((item) => item.feature === feature);
    const put = await call("PUT", `${def.path}/settings`, { token: ctx.admin.token, body: { crudTest: RUN } });
    const get = await call("GET", `${def.path}/settings`);
    check(A, `save + read settings (${feature})`, put.status === 200 && get.json.response?.crudTest === RUN, describe(put));
    const member = await call("PUT", `${def.path}/settings`, { token: ctx.student.token, body: { crudTest: "x" } });
    check(A, "member cannot change settings", member.status === 403, describe(member));
    const invalid = await call("PUT", `${def.path}/settings`, { token: ctx.admin.token, body: [1, 2] });
    check(A, "settings must be an object", invalid.status === 400, describe(invalid));
    ctx.settingsCreated.push(feature);
    return;
  }
  check(A, "settings write test skipped (every candidate feature already has live settings)", true);
}

async function testSubmissions(ctx) {
  const A = "Submissions (admin)";
  const title = `${RUN} Submitted Event`;
  const sub = await call("POST", "/events/new/submissions", { token: ctx.student.token, body: { title, details: "From test", email: EMAIL("student") } });
  check(A, "member submits an event", sub.status === 201, describe(sub));
  const id = sub.json.response?.id;

  const list = await call("GET", "/admin/submissions?feature=events&action=submissions", { token: ctx.admin.token });
  check(A, "admin lists submissions", (list.json.response || []).some((item) => String(item.id) === String(id)), describe(list));
  const member = await call("GET", "/admin/submissions", { token: ctx.student.token });
  check(A, "member cannot list submissions", member.status === 403, describe(member));

  const review = await call("PATCH", `/admin/submissions/${id}`, { token: ctx.admin.token, body: { status: "REVIEWED", note: "ok" } });
  check(A, "update status + note", review.status === 200 && review.json.response?.status === "REVIEWED", describe(review));
  const invalid = await call("PATCH", `/admin/submissions/${id}`, { token: ctx.admin.token, body: { status: "BOGUS" } });
  check(A, "unknown status is rejected", invalid.status === 400, describe(invalid));

  const publish = await call("PATCH", `/admin/submissions/${id}`, { token: ctx.admin.token, body: { status: "PUBLISHED" } });
  const publishedSlug = publish.json.response?.targetSlug;
  const live = publishedSlug ? await call("GET", `/events/${publishedSlug}`) : { status: 0 };
  check(A, "publish creates a live record", publish.status === 200 && live.status === 200, describe(publish));
  if (publishedSlug) ctx.extraSlugs.push(["/events", publishedSlug]);

  const existingSlug = `${RUN}-publish-target`;
  await call("POST", "/events", { token: ctx.admin.token, body: { slug: existingSlug, title: "Original event", location: "Keep me" } });
  const clash = await call("POST", "/events/new/submissions", { token: ctx.student.token, body: { title: existingSlug, details: "Clash", email: EMAIL("student") } });
  const clashPublish = await call("PATCH", `/admin/submissions/${clash.json.response?.id}`, { token: ctx.admin.token, body: { status: "PUBLISHED" } });
  const original = await call("GET", `/events/${existingSlug}`);
  check(
    A,
    "publishing a submission never overwrites an existing record with the same slug",
    original.json.response?.title === "Original event" && original.json.response?.location === "Keep me",
    `publish ${clashPublish.status}; existing record title is now "${original.json.response?.title}"`,
  );
  if (clashPublish.json.response?.targetSlug) ctx.extraSlugs.push(["/events", clashPublish.json.response.targetSlug]);
  ctx.extraSlugs.push(["/events", existingSlug]);

  const del = await call("DELETE", `/admin/submissions/${id}`, { token: ctx.admin.token });
  const again = await call("DELETE", `/admin/submissions/${id}`, { token: ctx.admin.token });
  check(A, "delete submission", del.status === 200 && again.status === 404, describe(del));
  const badId = await call("DELETE", "/admin/submissions/not-an-id", { token: ctx.admin.token });
  check(A, "malformed id returns 4xx, not 500", badId.status >= 400 && badId.status < 500, describe(badId));
}

async function testMembers(ctx) {
  const A = "Members (admin)";
  const list = await call("GET", "/admin/members", { token: ctx.admin.token });
  check(A, "list members", (list.json.response || []).some((m) => String(m.id) === String(ctx.lecturer.id)), describe(list));
  check(A, "member list hides passwords", !(list.json.response || []).some((m) => m.password), "");
  const filtered = await call("GET", "/admin/members?role=LECTURER", { token: ctx.admin.token });
  check(A, "filter by member type", (filtered.json.response || []).every((m) => m.role === "LECTURER") && (filtered.json.response || []).some((m) => String(m.id) === String(ctx.lecturer.id)), describe(filtered));
  const lookup = await call("GET", `/admin/members/lookup?q=${encodeURIComponent(RUN)}`, { token: ctx.admin.token });
  check(A, "lookup by search text", (lookup.json.response || []).length >= 3, `${(lookup.json.response || []).length} matches`);
  const detail = await call("GET", `/admin/members/${ctx.lecturer.id}`, { token: ctx.admin.token });
  check(A, "read member detail", detail.status === 200 && detail.json.response?.member?.email === EMAIL("lecturer"), describe(detail));

  const update = await call("PATCH", `/admin/members/${ctx.lecturer.id}`, { token: ctx.admin.token, body: { role: "OTHER", roleDetail: "Consultant", firstname: "Crudupdated" } });
  check(A, "update member type + name", update.status === 200 && update.json.response?.role === "OTHER" && update.json.response?.firstname === "Crudupdated", describe(update));
  const toAdmin = await call("PATCH", `/admin/members/${ctx.lecturer.id}`, { token: ctx.admin.token, body: { role: "ADMIN" } });
  check(A, "cannot promote a member to admin via members API", toAdmin.status === 400, describe(toAdmin));
  const deactivate = await call("PATCH", `/admin/members/${ctx.lecturer.id}`, { token: ctx.admin.token, body: { status: "DEACTIVE" } });
  const blocked = await call("POST", "/auth/login", { body: { email: EMAIL("lecturer"), password: PASSWORD } });
  check(A, "deactivated member cannot log in", deactivate.status === 200 && blocked.status === 403, describe(blocked));
  await call("PATCH", `/admin/members/${ctx.lecturer.id}`, { token: ctx.admin.token, body: { status: "ACTIVE", role: "LECTURER" } });

  const adminViaMembers = await call("DELETE", `/admin/members/${ctx.admin.id}`, { token: ctx.admin.token });
  check(A, "members API cannot delete an admin", adminViaMembers.status === 404, describe(adminViaMembers));
  const memberCall = await call("GET", "/admin/members", { token: ctx.student.token });
  check(A, "member cannot list members", memberCall.status === 403, describe(memberCall));
  const del = await call("DELETE", `/admin/members/${ctx.escalate.id}`, { token: ctx.admin.token });
  const again = await call("DELETE", `/admin/members/${ctx.escalate.id}`, { token: ctx.admin.token });
  check(A, "delete member", del.status === 200 && again.status === 404, describe(del));
  const badId = await call("GET", "/admin/members/not-an-id", { token: ctx.admin.token });
  check(A, "malformed id returns 4xx, not 500", badId.status >= 400 && badId.status < 500, describe(badId));
}

async function testRolesAndAdmins(ctx) {
  const A = "Roles & admin users";
  const role = await call("POST", "/admin/roles", {
    token: ctx.admin.token,
    body: { name: `${RUN} Jobs reader`, slug: `${RUN}-role`, permissions: [{ feature: "jobs", actions: ["read"] }] },
  });
  check(A, "create role", role.status === 201, describe(role));
  const roleId = role.json.response?.id;
  const dupRole = await call("POST", "/admin/roles", { token: ctx.admin.token, body: { name: `${RUN} Jobs reader`, slug: `${RUN}-role` } });
  check(A, "duplicate role is rejected (409)", dupRole.status === 409, describe(dupRole));
  const updateRole = await call("PATCH", `/admin/roles/${roleId}`, {
    token: ctx.admin.token,
    body: { name: `${RUN} Jobs reader`, slug: `${RUN}-role`, description: "updated", permissions: [{ feature: "jobs", actions: ["read"] }] },
  });
  check(A, "update role", updateRole.status === 200 && updateRole.json.response?.description === "updated", describe(updateRole));
  const roles = await call("GET", "/admin/roles", { token: ctx.admin.token });
  check(A, "list roles", (roles.json.response || []).some((r) => String(r.id) === String(roleId)), describe(roles));

  const limited = await call("POST", "/admin/users", {
    token: ctx.admin.token,
    body: { firstname: "Crud", lastname: "Limited", email: EMAIL("limited-admin"), password: PASSWORD, adminRole: roleId },
  });
  check(A, "create admin user", limited.status === 201, describe(limited));
  const limitedId = limited.json.response?._id;
  const limitedLogin = await call("POST", "/auth/admin/login", { body: { email: EMAIL("limited-admin"), password: PASSWORD } });
  const limitedToken = limitedLogin.json.response?.token;
  const forbidden = await call("POST", "/jobs", { token: limitedToken, body: { title: "nope", slug: `${RUN}-forbidden` } });
  check(A, "role permissions are enforced (read-only role cannot create)", forbidden.status === 403, describe(forbidden));

  const badAdminStatus = await call("PATCH", `/admin/users/${limitedId}`, { token: ctx.admin.token, body: { status: "BANANA" } });
  check(A, "invalid admin status is rejected", badAdminStatus.status === 400, describe(badAdminStatus));
  const updateAdmin = await call("PATCH", `/admin/users/${limitedId}`, { token: ctx.admin.token, body: { firstname: "CrudRenamed" } });
  check(A, "update admin user", updateAdmin.status === 200 && updateAdmin.json.response?.firstname === "CrudRenamed", describe(updateAdmin));
  const admins = await call("GET", "/admin/users", { token: ctx.admin.token });
  check(A, "list admin users hides passwords", (admins.json.response || []).some((u) => String(u._id) === String(limitedId)) && !(admins.json.response || []).some((u) => u.password), describe(admins));
  const roleInUse = await call("DELETE", `/admin/roles/${roleId}`, { token: ctx.admin.token });
  check(A, "role in use cannot be deleted", roleInUse.status === 400, describe(roleInUse));
  const self = await call("DELETE", `/admin/users/${ctx.admin.id}`, { token: ctx.admin.token });
  check(A, "admin cannot delete own account", self.status === 400, describe(self));
  const delAdmin = await call("DELETE", `/admin/users/${limitedId}`, { token: ctx.admin.token });
  check(A, "delete admin user", delAdmin.status === 200, describe(delAdmin));
  const delRole = await call("DELETE", `/admin/roles/${roleId}`, { token: ctx.admin.token });
  check(A, "delete role", delRole.status === 200, describe(delRole));
  const memberAdmins = await call("GET", "/admin/users", { token: ctx.student.token });
  check(A, "member cannot list admin users", memberAdmins.status === 403, describe(memberAdmins));
}

async function testSiteContent(ctx) {
  const A = "Site content";
  const created = await call("POST", "/site/admin/content", { token: ctx.admin.token, body: { section: "crud-test", title: `${RUN} Block`, body: "Hello", status: "DRAFT" } });
  check(A, "create", created.status === 201, describe(created));
  const id = created.json.response?._id;
  const pub = await call("GET", "/site/content?section=crud-test");
  check(A, "draft hidden from public list", !(pub.json.response || []).some((item) => item._id === id), "");
  const update = await call("PATCH", `/site/admin/content/${id}`, { token: ctx.admin.token, body: { status: "PUBLISHED", title: `${RUN} Block 2` } });
  const pub2 = await call("GET", "/site/content?section=crud-test");
  check(A, "update + publish", update.status === 200 && (pub2.json.response || []).some((item) => item._id === id), describe(update));
  const badStatus = await call("POST", "/site/admin/content", { token: ctx.admin.token, body: { section: "crud-test", title: `${RUN} Bad`, status: "LIVE" } });
  check(A, "invalid status is rejected with 400", badStatus.status === 400, describe(badStatus));
  const member = await call("POST", "/site/admin/content", { token: ctx.student.token, body: { section: "crud-test", title: `${RUN} member` } });
  check(A, "member cannot create", member.status === 403, describe(member));
  const del = await call("DELETE", `/site/admin/content/${id}`, { token: ctx.admin.token });
  const again = await call("DELETE", `/site/admin/content/${id}`, { token: ctx.admin.token });
  check(A, "delete", del.status === 200 && again.status === 404, describe(del));
}

async function testUsers(ctx) {
  const A = "Users & profile";
  const profile = await call("GET", "/users/profile", { token: ctx.student.token });
  check(A, "read own profile", profile.status < 300 && profile.json.response?.email === EMAIL("student"), describe(profile));
  check(A, "profile hides password", !profile.json.response?.password, "");

  const update = await call("PATCH", "/users/update-user", { token: ctx.student.token, body: { bio: "Test bio", headline: "Tester", handle: `${RUN}-student`, role: "ADMIN" } });
  check(A, "update own profile", update.status < 300 && update.json.response?.bio === "Test bio", describe(update));
  check(A, "members cannot change their own role", update.json.response?.role === "STUDENT", `role is ${update.json.response?.role}`);

  const takenHandle = await call("PATCH", "/users/update-user", { token: ctx.alumni.token, body: { handle: `${RUN}-student` } });
  check(A, "handle already in use is rejected", takenHandle.status === 409, describe(takenHandle));

  const wrong = await call("PATCH", "/users/change-password", { token: ctx.student.token, body: { password: "nope", newPassword: "NewPass#123" } });
  check(A, "change password with wrong current password is rejected", wrong.status === 400, describe(wrong));
  const change = await call("PATCH", "/users/change-password", { token: ctx.student.token, body: { password: PASSWORD, newPassword: "NewPass#123" } });
  const relog = await call("POST", "/auth/login", { body: { email: EMAIL("student"), password: "NewPass#123" } });
  check(A, "change password", change.status < 300 && relog.status === 200, describe(change));

  const all = await call("GET", "/users", { token: ctx.admin.token });
  check(A, "admin user list", all.status < 300 && Array.isArray(all.json.response), describe(all));
  check(A, "admin user list hides password hashes and OTPs", !(all.json.response || []).some((u) => u.password || u.otp), "password/otp fields present");
  const one = await call("GET", `/users/${ctx.student.id}`, { token: ctx.admin.token });
  check(A, "admin reads one user without password/OTP", one.status < 300 && one.json.response?.email === EMAIL("student") && !one.json.response?.password && !one.json.response?.otp, describe(one));
  const memberList = await call("GET", "/users", { token: ctx.student.token });
  check(A, "member cannot list all users", memberList.status === 403, describe(memberList));

  const status = await call("PATCH", `/users/${ctx.alumni.id}/status`, { token: ctx.admin.token, body: { status: "DEACTIVE" } });
  check(A, "admin changes user status", status.status < 300 && status.json.response?.status === "DEACTIVE", describe(status));
  const badStatus = await call("PATCH", `/users/${ctx.alumni.id}/status`, { token: ctx.admin.token, body: { status: "BANANA" } });
  check(A, "invalid user status is rejected", badStatus.status === 400, describe(badStatus));
  await call("PATCH", `/users/${ctx.alumni.id}/status`, { token: ctx.admin.token, body: { status: "ACTIVE" } });

  const adminEdit = await call("PATCH", `/users/update-user/${ctx.alumni.id}`, { token: ctx.admin.token, body: { firstname: "AdminEdited" } });
  check(A, "admin edits a user", adminEdit.status < 300 && adminEdit.json.response?.firstname === "AdminEdited", describe(adminEdit));

  const victim = await register("victim", { role: "student" });
  const victimId = victim.json.response?._id;
  const attack = await call("DELETE", `/users/delete-user/${victimId}`, { token: ctx.student.token });
  const victimStill = await db.collection("users").findOne({ _id: new mongoose.Types.ObjectId(victimId) });
  check(A, "a member cannot delete another user's account", attack.status === 403 && victimStill, `${describe(attack)}; victim ${victimStill ? "still exists" : "was deleted"}`);
  const selfDelete = await call("DELETE", `/users/delete-user/${victimId}`, { token: victim.json.response?.token });
  const victimGone = await db.collection("users").findOne({ _id: new mongoose.Types.ObjectId(victimId) });
  check(A, "a member can delete their own account", selfDelete.status < 300 && !victimGone, describe(selfDelete));

  const legacy = await call("GET", "/test");
  check(A, "leftover public /test endpoint does not expose data", legacy.status === 404, describe(legacy));
}

async function testDashboard(ctx, communitySlug) {
  const A = "Member dashboard";
  const me = await call("GET", "/dashboard/me", { token: ctx.alumni.token });
  check(A, "load dashboard", me.status === 200 && me.json.response?.role === "ALUMNI", describe(me));

  const bookmarkSlug = `${RUN}-bookmark`;
  await call("POST", "/events", { token: ctx.admin.token, body: { slug: bookmarkSlug, title: "Bookmark me" } });
  ctx.extraSlugs.push(["/events", bookmarkSlug]);
  const save = await call("POST", "/dashboard/me/bookmarks", { token: ctx.alumni.token, body: { feature: "events", slug: bookmarkSlug } });
  const unsave = await call("POST", "/dashboard/me/bookmarks", { token: ctx.alumni.token, body: { feature: "events", slug: bookmarkSlug } });
  check(A, "bookmark + unbookmark", save.json.response?.saved === true && unsave.json.response?.saved === false, `${describe(save)} / ${describe(unsave)}`);
  const missing = await call("POST", "/dashboard/me/bookmarks", { token: ctx.alumni.token, body: { feature: "events", slug: `${RUN}-missing` } });
  check(A, "bookmark missing item returns 404", missing.status === 404, describe(missing));

  const msg = await call("POST", "/dashboard/me/messages", { token: ctx.alumni.token, body: { threadId: `${RUN}-thread`, text: "Hello" } });
  check(A, "send message", msg.status === 200 && msg.json.response?.text === "Hello", describe(msg));
  const empty = await call("POST", "/dashboard/me/messages", { token: ctx.alumni.token, body: { threadId: `${RUN}-thread`, text: "  " } });
  check(A, "empty message is rejected", empty.status === 400, describe(empty));

  const prefs = await call("PATCH", "/dashboard/me/notifications", { token: ctx.alumni.token, body: { events: false, newsletter: false } });
  check(A, "update notification preferences", prefs.status === 200 && prefs.json.response?.events === false, describe(prefs));
  const read = await call("POST", "/dashboard/me/notifications/read", { token: ctx.alumni.token });
  check(A, "mark notifications read", read.status === 200, describe(read));

  const post = await call("POST", "/dashboard/me/posts", { token: ctx.alumni.token, body: { feature: "events", title: `${RUN} My post`, details: "draft" } });
  const postId = post.json.response?.id;
  check(A, "create post", post.status === 200 && postId, describe(post));
  const editPost = await call("POST", "/dashboard/me/posts", { token: ctx.alumni.token, body: { id: postId, feature: "events", title: `${RUN} My post edited` } });
  check(A, "update post", editPost.status === 200 && editPost.json.response?.payload?.title === `${RUN} My post edited`, describe(editPost));
  const posts = await call("GET", "/dashboard/me/posts", { token: ctx.alumni.token });
  check(A, "list own posts", (posts.json.response || []).some((p) => p.id === postId), describe(posts));
  const stealEdit = await call("POST", "/dashboard/me/posts", { token: ctx.student.token, body: { id: postId, feature: "events", title: "stolen" } });
  const stealDelete = await call("DELETE", `/dashboard/me/posts/${postId}`, { token: ctx.student.token });
  check(A, "another member cannot edit or delete the post", stealEdit.status === 404 && stealDelete.status === 404, `${describe(stealEdit)} / ${describe(stealDelete)}`);
  const delPost = await call("DELETE", `/dashboard/me/posts/${postId}`, { token: ctx.alumni.token });
  check(A, "delete own post", delPost.status === 200, describe(delPost));
  const noTitle = await call("POST", "/dashboard/me/posts", { token: ctx.alumni.token, body: { feature: "events" } });
  check(A, "post without title is rejected", noTitle.status === 400, describe(noTitle));

  if (communitySlug) {
    const join = await call("POST", "/dashboard/me/communities", { token: ctx.alumni.token, body: { slug: communitySlug } });
    check(A, "join community", join.status === 200, describe(join));
    const leave = await call("POST", "/dashboard/me/communities/leave", { token: ctx.alumni.token, body: { slug: communitySlug } });
    check(A, "leave community", leave.status === 200, describe(leave));
  }

  const handle = `${RUN}-alumni`;
  await call("PATCH", "/users/update-user", { token: ctx.alumni.token, body: { handle } });
  await call("POST", "/alumni/mentors", { token: ctx.admin.token, body: { slug: handle, name: "Someone Else", email: "someone-else@example.com", mentorshipAvailable: true } });
  await call("POST", "/alumni/profiles", { token: ctx.admin.token, body: { slug: handle, name: "Someone Else", email: "someone-else@example.com" } });
  const mentor = await call("POST", "/dashboard/me/mentor", { token: ctx.alumni.token, body: { mentorshipAvailable: true, availability: "1 slot/month", focusAreas: ["Testing"] } });
  check(A, "alumni turns on mentorship", mentor.status === 200, describe(mentor));
  const otherMentor = await call("GET", `/alumni/mentors/${handle}`);
  const otherProfile = await call("GET", `/alumni/profiles/${handle}`);
  check(
    A,
    "mentor sync never overwrites another person's mentor/profile page with the same handle",
    otherMentor.json.response?.name === "Someone Else" && otherProfile.json.response?.name === "Someone Else",
    `mentor page now "${otherMentor.json.response?.name}", profile page now "${otherProfile.json.response?.name}"`,
  );
  const ownPages = await db.collection("featurerecords").countDocuments({ feature: { $in: ["mentors", "alumni-profiles"] }, "data.userId": String(ctx.alumni.id) });
  check(A, "member gets their own mentor + profile pages", ownPages === 2, `${ownPages} pages`);
  const studentMentor = await call("POST", "/dashboard/me/mentor", { token: ctx.student.token, body: { mentorshipAvailable: true } });
  check(A, "student cannot list as mentor", studentMentor.status >= 400 && studentMentor.status < 500, describe(studentMentor));
  const mentorOff = await call("POST", "/dashboard/me/mentor", { token: ctx.alumni.token, body: { mentorshipAvailable: false } });
  check(A, "alumni turns off mentorship", mentorOff.status === 200, describe(mentorOff));

  const noAuth = await call("GET", "/dashboard/me");
  check(A, "dashboard requires login", noAuth.status === 401, describe(noAuth));

  const selfDelete = await call("DELETE", `/users/delete-user/${ctx.alumni.id}`, { token: ctx.alumni.token });
  const leftovers = await db.collection("featurerecords").countDocuments({ "data.userId": String(ctx.alumni.id) });
  check(A, "deleting an account removes its public mentor/profile pages", selfDelete.status === 200 && leftovers === 0, `${describe(selfDelete)}; ${leftovers} pages left`);
}

async function testUploads(ctx) {
  const A = "Uploads";
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const form = () => {
    const data = new FormData();
    data.append("image", new Blob([png], { type: "image/png" }), `${RUN}.png`);
    return data;
  };
  const admin = await call("POST", "/admin/uploads", { token: ctx.admin.token, form: form() });
  check(A, "admin uploads an image", admin.status === 201 && admin.json.response?.url, describe(admin));
  if (admin.json.response?.filename) uploaded.push(path.join(uploadRoot, "images", admin.json.response.filename));
  const member = await call("POST", "/admin/uploads", { token: ctx.student.token, form: form() });
  check(A, "member cannot use admin uploads", member.status === 403, describe(member));
  const own = await call("POST", "/users/profile-image", { token: ctx.student.token, form: form() });
  check(A, "member uploads a profile image", own.status === 201, describe(own));
  if (own.json.response?.filename) uploaded.push(path.join(uploadRoot, "images", own.json.response.filename));
  const txt = new FormData();
  txt.append("image", new Blob(["hello"], { type: "text/plain" }), `${RUN}.txt`);
  const wrongType = await call("POST", "/admin/uploads", { token: ctx.admin.token, form: txt });
  check(A, "non-image upload is rejected", wrongType.status === 400, describe(wrongType));
}

async function testAdminPreview(ctx) {
  const A = "Admin view-as";
  const asStudent = await call("GET", "/dashboard/me?viewAs=STUDENT&viewAsYear=2030", { token: ctx.admin.token });
  check(A, "admin previews student dashboard", asStudent.json.response?.role === "STUDENT" && asStudent.json.response?.preview?.classYear === 2030, describe(asStudent));
  const memberTry = await call("GET", "/dashboard/me?viewAs=LECTURER", { token: ctx.student.token });
  check(A, "members cannot use view-as", memberTry.json.response?.role === "STUDENT" && !memberTry.json.response?.preview, `role ${memberTry.json.response?.role}`);
  const adminDoc = await db.collection("users").findOne({ _id: ctx.admin.id });
  check(A, "preview does not change the admin record", adminDoc.role === "ADMIN" && !adminDoc.classYear, "");
}

/* ---------- cleanup ---------- */

async function cleanup(ctx) {
  const tag = new RegExp(`^${RUN}`, "i");
  const testUsers = await db.collection("users").find({ email: tag }).project({ _id: 1, handle: 1, mentorSlug: 1 }).toArray();
  const ids = testUsers.map((user) => user._id);
  const idStrings = [...ids.map(String), ...ctx.userIds.map(String)];
  const mentorSlugs = testUsers.map((user) => user.mentorSlug).filter(Boolean);
  const out = {};
  out.interactions = (await db.collection("interactions").deleteMany({
    $or: [{ targetSlug: tag }, { actorId: { $in: ids } }, { "payload.email": tag }, { "payload.title": tag }],
  })).deletedCount;
  out.featurerecords = (await db.collection("featurerecords").deleteMany({
    $or: [
      { slug: tag },
      { "data.email": tag },
      { "data.userId": { $in: idStrings } },
      { "data.sourceSubmissionId": { $exists: true }, "data.title": tag },
      ...(mentorSlugs.length ? [{ feature: "mentors", slug: { $in: mentorSlugs } }] : []),
      { feature: { $in: ["year-groups", "community"] }, slug: { $in: TEST_YEAR_SLUGS } },
    ],
  })).deletedCount;
  if (ctx.settingsCreated.length) {
    out.settings = (await db.collection("featurerecords").deleteMany({ feature: { $in: ctx.settingsCreated }, kind: "config", slug: "main", "data.crudTest": RUN })).deletedCount;
  }
  out.roles = (await db.collection("roles").deleteMany({ slug: tag })).deletedCount;
  out.sitecontents = (await db.collection("sitecontents").deleteMany({ title: tag })).deletedCount;
  out.users = (await db.collection("users").deleteMany({ email: tag })).deletedCount;
  out.files = 0;
  for (const file of uploaded) {
    try { fs.unlinkSync(file); out.files += 1; } catch { /* already gone */ }
  }
  return out;
}

/* ---------- main ---------- */

(async () => {
  await mongoose.connect(process.env.DB_URL);
  db = mongoose.connection.db;
  const ping = await fetch(`${API}/`).catch(() => null);
  if (!ping?.ok) throw new Error(`API not reachable at ${API}`);

  const preexisting = await db.collection("featurerecords").countDocuments({
    feature: { $in: ["year-groups", "community"] },
    slug: { $in: TEST_YEAR_SLUGS },
  });
  if (preexisting) throw new Error("Test class years already exist in the database; pick different years before running.");

  const before = await fingerprint();
  const superAdmin = await db.collection("roles").findOne({ slug: "super-admin" });
  if (!superAdmin) throw new Error("super-admin role not found");
  const ctx = { startedAt: new Date(), admin: {}, extraSlugs: [], settingsCreated: [], userIds: [] };
  ctx.admin.id = await createAdmin("admin", superAdmin._id);
  console.log(`Run tag: ${RUN}\nAPI: ${API}\n`);

  let cleaned;
  try {
    await testAuth(ctx);
    let communitySlug = null;
    for (const def of FEATURES) {
      const kept = await testFeature(ctx, def);
      if (kept) communitySlug = kept;
    }
    await testSettings(ctx);
    await testSubmissions(ctx);
    await testMembers(ctx);
    await testRolesAndAdmins(ctx);
    await testSiteContent(ctx);
    await testUsers(ctx);
    await testDashboard(ctx, communitySlug);
    await testUploads(ctx);
    await testAdminPreview(ctx);
  } catch (error) {
    check("Runner", "unexpected error", false, error.stack || String(error));
  } finally {
    cleaned = await cleanup(ctx);
  }

  const after = await fingerprint();
  for (const name of Object.keys(before)) {
    const changed = [...before[name].docs.keys()].filter((id) => after[name].docs.get(id) !== before[name].docs.get(id));
    const added = [...after[name].docs.keys()].filter((id) => !before[name].docs.has(id));
    check("Existing data", `${name} untouched (${before[name].count} docs)`, !changed.length && !added.length,
      `${changed.length} changed/removed, ${added.length} added${changed.length ? `: ${changed.slice(0, 5).join(", ")}` : ""}`);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nCleanup: ${JSON.stringify(cleaned)}`);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log("\nFailures:");
    failed.forEach((r) => console.log(`  - [${r.area}] ${r.name}${r.detail ? `  →  ${r.detail}` : ""}`));
  }
  await mongoose.disconnect();
  process.exit(failed.length ? 1 : 0);
})().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(2);
});
