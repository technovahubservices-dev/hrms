// Opt-in local acceptance. Creates and retains one inactive synthetic employee and test history.
if (!process.argv.includes("--synthetic"))
  throw Error("Use --synthetic on the local Novora fixture only.");
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
const api = "http://localhost:4000/api/";
const target = await (await fetch(api + "health")).json();
assert.equal(target.database, "hrms");
const login = async (email, password, expected = 200) => {
  const r = await fetch(api + "auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, expected);
  return (await r.json()).token;
};
const admin = await login("admin@novora.app", "admin123"),
  employee = await login("rohan@novora.app", "employee123"),
  manager = await login("aarav@novora.app", "manager123");
async function call(
  path,
  body,
  method = body ? "POST" : "GET",
  token = admin,
  expected = 200,
  type = "application/json",
) {
  const r = await fetch(api + path, {
    method,
    headers: { authorization: "Bearer " + token, "content-type": type },
    body:
      method === "GET"
        ? undefined
        : type === "application/json"
          ? JSON.stringify(body)
          : body,
  });
  const value = r.headers.get("content-type")?.includes("json")
    ? await r.json()
    : Buffer.from(await r.arrayBuffer());
  if (r.status !== expected)
    throw Error(
      path.split("?")[0] +
        " " +
        method +
        " " +
        r.status +
        " expected " +
        expected +
        " " +
        (value.error || ""),
    );
  return value;
}
const data = await call("employees");
console.log(
  "Directory",
  data.employees.length,
  "options",
  Object.keys(data.config),
  "active shifts",
  data.shifts.filter((x) => x.active).length,
);
for (const t of [employee, manager]) {
  let x = await call("employees", null, "GET", t),
    y = await call("state", null, "GET", t);
  console.log(
    "scoped",
    x.employees.length,
    y.employees.length,
    Object.hasOwn(y.employees[0], "salary"),
  );
}
const id = "QA-" + randomUUID().slice(0, 8),
  path = "employees/" + id,
  email = id.toLowerCase() + "@example.invalid",
  joinDate = "2026-12-01";
const draft = {
  id,
  first: "Synthetic",
  last: "Onboarding",
  email,
  joinDate,
  phone: "+1 202 555 0100",
};
console.log("Synthetic ID", id);
const profile = () => call(path);
const patch = (section, values, expected = 200) =>
  call(path, { section, ...values }, "PATCH", admin, expected);
const step = (action, more = {}, expected = 200) =>
  call(path + "/workflow", { action, ...more }, "POST", admin, expected);
assert.ok(!data.employees.some((x) => x.id === id));
await call("employees", draft);
await call(
  "employees",
  { ...draft, email: "dup-" + email },
  "POST",
  admin,
  409,
);
await call("employees", { ...draft, id: id + "-2" }, "POST", admin, 409);
await call("employees", draft, "POST", employee, 403);
await call(path, null, "GET", employee, 403);
await call(path, null, "GET", manager, 403);
assert.equal((await profile()).phase, "draft");
console.log("draft, duplicate and profile restrictions passed");
await patch("basic", { ...draft, middle: "QA" });
const employment = {
  department_id: "d1",
  designationId: "designations-0",
  categoryId: "categories-2",
  typeId: "types-0",
  locationId: "locations-0",
  managerId: "e2",
  workMode: "Hybrid",
  probationDays: 30,
  probationEnd: "2026-12-31",
};
await patch("employment", { ...employment, managerId: id }, 422);
await patch("employment", employment);
await patch("contacts", {
  contacts: [
    {
      name: "Test Kin",
      relationship: "Sibling",
      phone: "2025550123",
      primary: true,
    },
  ],
});
await patch("personal", { city: "Test City" });
const p = await profile();
assert.equal(p.contacts.length, 1);
assert.equal(p.categoryId, employment.categoryId);
const team = await call(path, null, "GET", manager);
assert.equal(team.contacts, undefined);
assert.equal(team.personal, undefined);
const fake = "00000000000000";
await patch("bank", {
  account: fake,
  holder: "SYNTHETIC ONLY",
  ifsc: "TEST0000000",
  pan: "AAAAA0000A",
});
assert.equal((await profile()).bank.account.endsWith("0000"), true);
assert.ok(!JSON.stringify(await profile()).includes(fake));
assert.equal((await call(path + "/reveal", {})).account, fake);
await call(path + "/reveal", {}, "POST", manager, 403);
console.log(
  "employment, manager cycle, contacts, bank masking and permissions passed",
);
const url = path + "/files?category=documents-1&name=Test";
await call(url, Buffer.from("bad"), "POST", admin, 422, "application/pdf");
const pdf = await PDFDocument.create();
pdf.addPage();
const binary = Buffer.from(await pdf.save());
const file = await call(url, binary, "POST", admin, 200, "application/pdf");
const filePath = path + "/files/" + file.id;
await call(filePath, null, "GET", manager, 403);
assert.equal((await call(filePath)).subarray(0, 4).toString(), "%PDF");
const next = await call(
  url + "&replaces=" + file.id,
  binary,
  "POST",
  admin,
  200,
  "application/pdf",
);
await call(path + "/files/" + next.id, { status: "verified" }, "PATCH");
console.log(
  "document validation, authorization, replacement, verification passed",
);
await call("payroll/structures", {
  employeeId: id,
  mode: "monthly",
  effective: joinDate,
  values: { Basic: "1000" },
});
await call(
  "attendance/employees/" + id + "/shift",
  { shiftId: data.shifts.find((x) => x.active).id },
  "PUT",
);
await patch("account", { role: "employee" });
await step("save", { step: 8 });
await step("submit", {}, 422);
const ready = await profile();
assert.equal(ready.workflow.step, 8);
await step("save", {
  step: 8,
  tasks: ready.tasks.map((x) => ({ ...x, done: true, due: "2026-12-31" })),
});
assert.equal((await profile()).progress, 100);
await step("submit");
await step("complete");
const { token } = await call(path + "/invite", {});
const password = randomUUID();
await call("auth/activate", { token, password });
await call("auth/activate", { token, password }, "POST", admin, 403);
const own = await login(email, password);
assert.equal((await call(path, null, "GET", own)).contacts.length, 1);
await call(path + "/reveal", {}, "POST", own, 403);
assert.equal(
  (await call("attendance/employees/" + id + "/face-enrollment")).enrolled,
  false,
);
console.log(
  "salary, shift, tasks, session, activation and no auto-enrollment passed",
);
const csv = await call("employees/export/csv", { ids: [id] });
assert.ok(!String(csv).includes(fake) && !String(csv).includes("salary"));
const book = await call("employees/export/xlsx", { ids: [id] });
assert.equal(book.subarray(0, 2).toString(), "PK");
await call("employees/export/csv", { ids: [id] }, "POST", employee, 403);
const descriptor = Array.from({ length: 128 }, (_, i) => Math.sin(i) * 0.1);
const verification = (purpose, action) =>
  call(
    "attendance/verification-sessions",
    { employeeId: id, purpose, action },
    "POST",
    admin,
    201,
  );
const enrollment = await verification("enroll");
await call("attendance/employees/" + id + "/face-enrollment", {
  sessionId: enrollment.sessionId,
  descriptor,
});
assert.equal(
  (await call("attendance/employees/" + id + "/face-enrollment")).enrolled,
  true,
);
const session = await verification("attendance", "CHECK_IN");
await call(
  "attendance/verification-sessions/" + session.sessionId + "/verify",
  { descriptor },
);
await call(
  "attendance/manual",
  { employeeId: id, action: "CHECK_OUT", reason: "Synthetic attendance test" },
  "POST",
  admin,
  201,
);
assert.ok((await call("attendance/employees/" + id + "/history")).days.length);
console.log(
  "exports, synthetic descriptor enrollment, verification, attendance, manual checkout passed",
);
await patch("status", {
  status: "inactive",
  reason: "Synthetic lifecycle check",
});
await login(email, password, 401);
await call("state", null, "GET", own, 403);
assert.equal((await profile()).status, "inactive");
await call(
  "attendance/manual",
  { employeeId: id, action: "CHECK_IN", reason: "Synthetic inactive test" },
  "POST",
  admin,
  404,
);
console.log("deactivation and JWT revocation passed");
