import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import {
  assertManager,
  basic,
  catalog,
  contacts,
  lifecycle,
  personal,
  phone,
  progress,
  onboardingReview,
  scope,
} from "../services/people.js";
import {
  finance,
  mask,
  seal,
  open,
  validateFile,
} from "../services/privateFiles.js";
test("official email normalized, invalid dates and missing phones rejected", () => {
  const p = {
    first: "QA",
    email: "QA@EXAMPLE.invalid",
    phone: "+1 (202) 555-0101",
    joinDate: "2026-01-01",
  };
  assert.equal(basic(p).email, "qa@example.invalid");
  assert.throws(() => basic({ ...p, joinDate: "2026-02-29" }));
  assert.throws(() => basic({ ...p, phone: "" }));
  assert.throws(() => personal({ dob: "2200-01-01" }));
});
test("emergency phone normalization and single primary enforced", () => {
  assert.equal(phone("+1 (202) 555-0101"), "+12025550101");
  assert.throws(() => phone("bad"));
  const p = {
    name: "Test",
    relationship: "Family",
    primary: true,
    phone: "2025550101",
  };
  assert.throws(() => contacts([p, p]));
  assert.equal(contacts([p, { ...p, primary: false }]).length, 2);
  assert.deepEqual(contacts([]), []);
});
test("category overrides preserve stable IDs and disabled choices", () => {
  const original = catalog([], []).categories[0];
  const all = catalog(
    [{ ...original, kind: "categories", active: false, name: "Changed" }],
    [],
  ).categories;
  assert.equal(all.filter((x) => x.id === original.id).length, 1);
  assert.equal(all.find((x) => x.id === original.id).active, false);
});
test("rejects direct and indirect reporting cycles", () => {
  const list = [
    { id: "a", manager_id: "b", role: "manager", status: "active" },
    { id: "b", role: "manager", status: "active" },
  ];
  assert.throws(() => assertManager("b", "a", list));
  assert.throws(() => assertManager("b", "b", list));
  assertManager("a", "b", list);
});
test("only required checklist items contribute to progress", () => {
  assert.equal(
    progress([
      { done: true },
      { done: false },
      { required: false, done: true },
    ]),
    50,
  );
  assert.equal(progress([]), 0);
});
test("100% required tasks only means ready when all saved checks pass", () => {
  const e = {
    phone: "2025550101",
    email: "qa@example.invalid",
    name: "QA",
    join_date: "2026-01-01",
    department_id: "QA",
    typeId: "type",
    categoryId: "cat",
    designationId: "role",
    locationId: "site",
    personalReviewed: true,
    workflow: { status: "in_progress", accountReviewed: true },
    onboarding: [
      { label: "Orientation", done: true },
      { required: false, done: false },
    ],
  };
  const review = (
    status = "verified",
    shift = true,
    salary = true,
    owner = true,
  ) =>
    onboardingReview(
      e,
      [{ name: "Offer letter", status }],
      shift,
      salary,
      owner,
    );
  assert.equal(progress(e.onboarding), 100);
  for (const status of ["missing", "expired", "rejected", "under_review"]) {
    assert.ok(review(status).completion < 100);
    assert.deepEqual(review(status).pending, [
      "Verify Offer letter (" + status.replaceAll("_", " ") + ")",
    ]);
  }
  assert.equal(review("verified", false, false, false).pending.length, 3);
  assert.deepEqual(review(), { completion: 100, pending: [] });
  e.onboarding[0].done = false;
  assert.deepEqual(review().pending, ["Complete task – Orientation"]);
  assert.ok(review().completion < 100);
});
test("status transitions enforce completion and terminal states", () => {
  assert.throws(() =>
    lifecycle(
      { status: "onboarding", workflow: { status: "draft" } },
      "active",
    ),
  );
  assert.equal(lifecycle({ status: "active" }, "inactive"), "inactive");
  assert.throws(() => lifecycle({ status: "terminated" }, "active"));
});
test("profile scope limits direct reports and unrelated peers", () => {
  const e = { id: "e", manager_id: "m" };
  assert.equal(scope({ id: "m", role: "manager" }, [], e), true);
  assert.equal(scope({ id: "e", role: "employee" }, [], e), true);
  assert.equal(scope({ id: "other", role: "manager" }, [], e), false);
  assert.equal(scope({ id: "other", role: "employee" }, ["bank"], e), false);
});
test("synthetic financial information is masked, authenticated and bound to its owner", () => {
  process.env.EMPLOYEE_PRIVATE_KEY = randomBytes(32).toString("base64");
  const values = finance({ account: "00000000000000", pan: "AAAAA0000A" });
  assert.throws(() => finance({ account: "invalid" }));
  assert.ok(!mask(values).account.includes(values.account));
  const b = seal(JSON.stringify(values), "bank:qa");
  assert.ok(!b.includes(values.account));
  assert.deepEqual(JSON.parse(open(b, "bank:qa")), values);
  assert.throws(() => open(b, "bank:other"));
  b[b.length - 1] ^= 1;
  assert.throws(() => open(b, "bank:qa"));
});
test("file limits, MIME signatures, image decoding and PDF validation", async () => {
  await assert.rejects(validateFile(Buffer.from("invalid"), "image/png"));
  await assert.rejects(validateFile(Buffer.alloc(5242881), "application/pdf"));
  const png = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  await assert.rejects(validateFile(png, "image/jpeg"));
  assert.ok((await validateFile(png, "image/png", true)).length);
  const pdf = await PDFDocument.create();
  pdf.addPage();
  assert.ok(
    (await validateFile(Buffer.from(await pdf.save()), "application/pdf"))
      .length,
  );
  pdf.addJavaScript("sample", "void 0");
  await assert.rejects(
    validateFile(Buffer.from(await pdf.save()), "application/pdf"),
  );
});

test("category state changes can be written to the strict audit schema", async () => {
  const { models } = await import("../db.js");
  const event = new models.employee_history({
    id: "qa",
    actor: "test",
    employeeId: null,
    at: new Date(),
    action: "Configuration updated",
    option: "test",
    kind: "categories",
    previous: "old",
    name: "new",
    active: false,
  });
  await event.validate();
  assert.equal(event.active, false);
});
