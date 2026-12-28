import { validDate, indiaDate } from "./overtime.js";
export function ok(test, message, status = 422) {
  if (!test) throw Object.assign(new Error(message), { status });
}
export function text(value = "", limit = 120, required = false) {
  ok(
    typeof value === "string" &&
      value.length <= limit &&
      !/[\x00-\x08\x0b-\x1f]/.test(value) &&
      (!required || value.trim()),
    "Missing or invalid text field.",
  );
  return value.trim();
}
export function phone(value, required = false) {
  const input = text(value, 40, required);
  if (!input) return "";
  const result = input.replace(/[() -]/g, "");
  ok(
    /^\+?[0-9() -]+$/.test(input) && /^\+?\d{7,15}$/.test(result),
    "Use 7 to 15 phone digits with optional country code.",
  );
  return result;
}
export function email(value) {
  const s = text(value, 200, true).toLowerCase();
  ok(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), "Check email address.");
  return s;
}
export function date(v, required = false) {
  const d = text(v, 10, required);
  ok(!d || validDate(d), "Invalid calendar date.");
  return d;
}
export function contacts(list) {
  ok(
    Array.isArray(list) &&
      list.length <= 10 &&
      (!list.length || list.filter((c) => c.primary === true).length === 1),
    "Choose exactly one primary contact.",
  );
  return list.map((c) => ({
    name: text(c.name, 100, true),
    relationship: text(c.relationship, 60, true),
    phone: phone(c.phone, true),
    alternate: phone(c.alternate),
    address: text(c.address, 400),
    primary: c.primary === true,
  }));
}
export function personal(b) {
  const d = Object.fromEntries(
    [
      "gender",
      "bloodGroup",
      "maritalStatus",
      "currentAddress",
      "permanentAddress",
      "city",
      "state",
      "postalCode",
      "country",
    ].map((k) => [k, text(b[k], k.includes("Address") ? 400 : 80)]),
  );
  const dob = date(b.dob);
  ok(!dob || dob < indiaDate(), "Birth date must be in the past.");
  ok(
    !d.postalCode || /^[\w -]{3,12}$/.test(d.postalCode),
    "Invalid postal code.",
  );
  return {
    ...d,
    dob,
    alternate: phone(b.alternate),
    personalEmail: b.personalEmail ? email(b.personalEmail) : "",
  };
}
export function basic(b) {
  const first = text(b.first, 60, true),
    middle = text(b.middle, 60),
    last = text(b.last, 60);
  return {
    first,
    middle,
    last,
    name: [first, middle, last].filter(Boolean).join(" "),
    email: email(b.email),
    phone: phone(b.phone, true),
    join_date: date(b.joinDate, true),
  };
}
export const defaults = {
  categories: [
    "Management",
    "Administration",
    "Engineering",
    "Operations",
    "Labour",
    "Finance",
    "Sales",
    "Human Resources",
  ],
  types: ["Permanent", "Contract", "Intern", "Temporary", "Part-time"],
  locations: ["Main office", "Remote"],
  designations: ["Associate", "Team Lead", "Manager", "Engineer"],
  documents: [
    "Resume",
    "Offer letter",
    "Appointment letter",
    "Employment agreement",
    "Educational certificates",
    "Experience certificates",
    "Required identity documents",
    "Training certificates",
    "Other authorized documents",
  ],
  templates: [
    "Review employment details",
    "Prepare workspace",
    "Schedule orientation",
  ],
};
export function catalog(rows, depts) {
  const result = {
    departments: depts.map((x) => ({
      id: x.id,
      name: x.name,
      active: x.active !== false,
    })),
  };
  for (const [kind, names] of Object.entries(defaults)) {
    const items = rows.filter((x) => x.kind === kind);
    result[kind] = [
      ...names
        .map((name, i) => ({
          name,
          id: kind + "-" + i,
          active: true,
          required: kind === "templates" || (kind === "documents" && i === 1),
        }))
        .filter((x) => !items.some((y) => x.id === y.id)),
      ...items,
    ];
  }
  return result;
}
export function assertManager(id, next, employees) {
  const seen = new Set([id]);
  while (next) {
    ok(!seen.has(next), "Reporting relationships cannot contain a cycle.");
    seen.add(next);
    const e = employees.find((x) => x.id === next);
    ok(e, "Unknown manager.");
    if (seen.size === 2)
      ok(
        ["active", "on_leave"].includes(e.status) &&
          ["admin", "manager"].includes(e.role),
        "Select an active manager.",
      );
    next = e.manager_id;
  }
}
export function onboardingReview(e, documents, shift, salary, activeOwner) {
  const checks = [];
  const check = (done, message) => checks.push({ done: !!done, message });
  for (const [key, label] of Object.entries({
    phone: "phone",
    email: "official email",
    name: "name",
    join_date: "joining date",
  }))
    check(e[key], "Basic details – " + label);
  for (const [key, label] of Object.entries({
    department_id: "department",
    typeId: "employment type",
    categoryId: "category",
    designationId: "designation",
    locationId: "location",
  }))
    check(e[key], "Employment – " + label);
  check(e.personalReviewed, "Save the personal and emergency details review");
  for (const doc of documents)
    check(
      doc.status === "verified",
      "Verify " + doc.name + " (" + doc.status.replaceAll("_", " ") + ")",
    );
  check(
    salary,
    "Save a salary revision effective on or before the joining date",
  );
  check(shift, "Assign an active shift");
  check(
    e.workflow.accountReviewed,
    "An administrator must confirm the account role",
  );
  check(activeOwner, "Select an active HR owner and save tasks");
  check(
    e.workflow.status !== "draft",
    "Save tasks to move the draft to In Progress",
  );
  for (const task of e.onboarding)
    if (task.required !== false)
      check(task.done === true, "Complete task – " + task.label);
  return {
    completion: progress(checks),
    pending: checks.filter((x) => !x.done).map((x) => x.message),
  };
}
export function progress(tasks = []) {
  const required = tasks.filter((x) => x.required !== false);
  return required.length
    ? Math.floor(
        (100 * required.filter((x) => x.done === true).length) /
          required.length,
      )
    : 0;
}
export const allowed = {
  onboarding: ["active", "inactive"],
  active: ["on_leave", "suspended", "inactive", "resigned", "terminated"],
  on_leave: ["active", "suspended", "inactive", "resigned", "terminated"],
  suspended: ["active", "inactive", "resigned", "terminated"],
  inactive: ["active", "resigned", "terminated"],
  resigned: [],
  terminated: [],
};
export function lifecycle(e, status) {
  ok(allowed[e.status]?.includes(status), "Invalid status transition.", 409);
  if (status === "active")
    ok(
      !e.workflow || e.workflow.status === "completed",
      "Complete onboarding first.",
    );
  return status;
}
export const accessKeys = [
  "directory",
  "create",
  "edit",
  "personal",
  "contacts",
  "bank",
  "upload",
  "verify",
  "onboard",
  "lifecycle",
  "export",
];
export function scope(user, access, e) {
  return (
    user.role === "admin" ||
    user.id === e.id ||
    (user.role === "manager" && e.manager_id === user.id) ||
    access.includes("directory") ||
    (access.includes("onboard") && e.workflow?.owner === user.id)
  );
}
