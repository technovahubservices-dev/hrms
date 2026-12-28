import express from "express";
import mongoose from "mongoose";
import { randomUUID as uuid, randomBytes, createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { models as m } from "./db.js";
import { auth, hash } from "./auth.js";
import { indiaDate } from "./services/overtime.js";
import {
  ok,
  text,
  date,
  basic,
  contacts,
  personal,
  assertManager,
  catalog,
  progress,
  onboardingReview,
  allowed,
  lifecycle,
  scope,
  accessKeys,
} from "./services/people.js";
import {
  seal,
  open,
  finance,
  mask,
  storePrivate,
  readPrivate,
  validateFile,
} from "./services/privateFiles.js";
const router = express.Router();
export default router;
const digest = (v) => createHash("sha256").update(v).digest("hex");
const one = (model, filter, s = null) =>
  model.findOne(filter, { _id: 0 }).session(s).lean();
const many = (model, filter = {}, s = null, projection = {}) =>
  model
    .find(filter, { ...projection, _id: 0 })
    .session(s)
    .lean();
const deny = () => ok(false, "Employee access denied.", 403);
const opts = async (s) =>
  catalog(
    await many(m.people_settings, { kind: { $exists: true } }, s),
    await many(m.departments, {}, s),
  );
const audit = (s, actor, employeeId, action, details = {}) =>
  m.employee_history.create(
    [{ id: uuid(), employeeId, actor, action, at: new Date(), ...details }],
    { session: s },
  );
const policy = async (actor) =>
  await one(m.people_settings, { id: "access-" + actor });
export async function rights(user) {
  return user.role === "admin"
    ? accessKeys
    : (await policy(user.id))?.rights || [];
}
export const activeAccount = (u) =>
  ["active", "on_leave", "onboarding"].includes(u.status) && !u.accountLocked;
export async function activate(req, res) {
  try {
    const { token, password } = req.body || {};
    ok(
      typeof token === "string" &&
        token.length === 43 &&
        typeof password === "string" &&
        password.length >= 12 &&
        Buffer.byteLength(password) <= 72,
      "Use a valid link and password of 12 to 72 bytes.",
    );
    await mongoose.connection.transaction(async (s) => {
      const user = await m.employees
        .findOneAndUpdate(
          {
            activationHash: digest(token),
            activationExpires: { $gt: new Date() },
            status: "active",
            accountLocked: true,
          },
          {
            $set: { accountLocked: false, password_hash: hash(password) },
            $unset: { activationHash: 1, activationExpires: 1 },
            $inc: { sessionVersion: 1 },
          },
          { session: s },
        )
        .lean();
      ok(user, "Activation link invalid, expired or already used.", 403);
      await audit(s, user.id, user.id, "Account activated");
    });
    res.json({ ok: true });
  } catch (e) {
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Could not activate account." });
  }
}
router.use(auth(), (req, res, next) => {
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  next();
});
function route(method, path, handler, raw = false) {
  router[method](
    path,
    ...(raw
      ? [express.raw({ type: () => true, limit: "5mb", inflate: false })]
      : []),
    async (req, res) => {
      try {
        const user = req.user,
          actor = user.id,
          admin = user.role === "admin",
          access = await rights(user),
          can = (k) => access.includes(k),
          need = (k) => can(k) || deny();
        const id = req.params.id;
        const run = async (s = null) => {
          const e = id ? await one(m.employees, { id }, s) : null;
          if (id && (!e || !scope(user, access, e))) deny();
          const self = actor === id;
          const save = async (fields, action, details = {}, inc = {}) => {
            await m.employees.updateOne(
              { id },
              { $set: fields, $inc: { peopleVersion: 1, ...inc } },
              { session: s },
            );
            await audit(s, actor, id, action, details);
          };
          return handler({
            user,
            actor,
            admin,
            access,
            can,
            need,
            id,
            e,
            s,
            self,
            b: req.body || {},
            req,
            res,
            save,
          });
        };
        const result =
          method === "get" || raw || path === "/export/:format"
            ? await run()
            : await mongoose.connection.transaction(run);
        if (!res.headersSent) res.json(result || { ok: true });
      } catch (e) {
        if (e.code === 11000)
          return res.status(409).json({
            error:
              "Employee ID, official email or configuration already exists.",
          });
        if (!e.status)
          console.error("Employee operation failed", e.name, e.code);
        res.status(e.status || 500).json({
          error: e.status
            ? e.message
            : "Employee operation failed. Check configuration and retry.",
        });
      }
    },
  );
}
function publicRow(e) {
  const {
    id,
    name,
    email,
    title,
    role,
    status,
    department_id,
    manager_id,
    join_date,
    categoryId,
    typeId,
    designationId,
    locationId,
    probationEnd,
    confirmationDate,
    workflow,
    onboarding = [],
  } = e;
  return {
    id,
    name,
    email,
    title,
    role,
    status,
    departmentId: department_id,
    managerId: manager_id,
    joinDate: join_date,
    categoryId,
    typeId,
    designationId,
    locationId,
    probationEnd,
    confirmationDate,
    progress: progress(onboarding),
    phase: workflow?.status || (status === "onboarding" ? "draft" : ""),
    owner: workflow?.owner,
    pending: onboarding.filter((t) => t.done !== true && t.required !== false)
      .length,
    overdue: ["cancelled", "completed"].includes(workflow?.status)
      ? 0
      : onboarding.filter((t) => !t.done && t.due && t.due < indiaDate())
          .length,
  };
}
route("get", "/", async ({ user, access, admin }) => {
  const config = await opts(),
    today = indiaDate();
  const employees = (
    await many(m.employees, {}, null, {
      id: 1,
      name: 1,
      email: 1,
      title: 1,
      role: 1,
      status: 1,
      department_id: 1,
      manager_id: 1,
      join_date: 1,
      categoryId: 1,
      typeId: 1,
      designationId: 1,
      locationId: 1,
      probationEnd: 1,
      confirmationDate: 1,
      workflow: 1,
      onboarding: 1,
    })
  ).filter((e) => scope(user, access, e));
  const ids = { $in: employees.map((e) => e.id) };
  const [shifts, assignments, faces, leave, prefix] = await Promise.all([
    many(m.attendance_shifts),
    many(m.employee_shift_assignments, { employee_id: ids }),
    many(m.face_templates, { employee_id: ids }, null, { employee_id: 1 }),
    many(
      m.leave_requests,
      {
        employee_id: ids,
        status: "approved",
        from_date: { $lte: today },
        to_date: { $gte: today },
      },
      null,
      { employee_id: 1 },
    ),
    one(m.people_settings, { id: "prefix" }),
  ]);
  return {
    config,
    access,
    admin,
    actor: user.id,
    shifts: shifts.map(({ id, name, active }) => ({ id, name, active })),
    prefix: prefix?.name || "NOV",
    accessKeys,
    grants: admin
      ? await many(m.people_settings, { rights: { $exists: true } })
      : [],
    employees: employees.map((e) => ({
      ...publicRow(e),
      shiftId: assignments.find((x) => x.employee_id === e.id)?.shift_id || "",
      enrolled: faces.some((x) => x.employee_id === e.id),
      onLeave:
        e.status === "on_leave" || leave.some((x) => x.employee_id === e.id),
    })),
  };
});
route("post", "/settings", async ({ admin, b, s, actor }) => {
  if (!admin) deny();
  const { kind } = b;
  if (kind === "access") {
    const who = text(b.employeeId, 80, true);
    ok(
      Array.isArray(b.rights) &&
        b.rights.every((k) => accessKeys.includes(k)) &&
        (await one(m.employees, { id: who }, s)),
      "Invalid employee permissions.",
    );
    await m.people_settings.updateOne(
      { id: "access-" + who },
      { $set: { employeeId: who, rights: b.rights } },
      { session: s, upsert: true },
    );
    await audit(s, actor, who, "Employee permissions updated", {
      rights: b.rights,
    });
    return;
  }
  const name = text(b.name, 80, true);
  const config = await opts(s);
  if (kind === "prefix") {
    ok(
      /^[A-Z][A-Z0-9-]{1,11}$/.test(name),
      "Use 2-12 uppercase letters, digits or hyphens.",
    );
    await m.people_settings.updateOne(
      { id: "prefix" },
      { $set: { name } },
      { session: s, upsert: true },
    );
  } else {
    ok(Object.hasOwn(config, kind), "Unknown group.");
    const id = b.id ? text(b.id, 80, true) : uuid();
    const old = config[kind].find((x) => x.id === id);
    ok(!b.id || old, "Unknown option.");
    ok(
      !config[kind].some(
        (x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase(),
      ),
      "That name already exists.",
      409,
    );
    const active = b.active !== false;
    const model = kind === "departments" ? m.departments : m.people_settings;
    await model.updateOne(
      { id },
      {
        $set: {
          name,
          active,
          ...(kind === "departments"
            ? {}
            : {
                kind,
                required: b.required === true,
                key: kind + ":" + name.toLowerCase(),
              }),
        },
      },
      { session: s, upsert: true },
    );
    if (kind === "designations")
      await m.employees.updateMany(
        { designationId: id },
        { $set: { title: name } },
        { session: s },
      );
    await audit(s, actor, null, "Configuration updated", {
      kind,
      option: id,
      previous: old?.name,
      name,
      active,
    });
  }
});
route(
  "post",
  "/export/:format",
  async ({ need, user, access, b, req, res }) => {
    need("export");
    ok(
      Array.isArray(b.ids) &&
        b.ids.length &&
        b.ids.every((x) => typeof x === "string"),
      "Select employees.",
    );
    const rows = (await many(m.employees, { id: { $in: b.ids } })).filter((x) =>
      scope(user, access, x),
    );
    const c = await opts();
    const data = [
      [
        "Employee ID",
        "Name",
        "Official email",
        "Department",
        "Designation",
        "Category",
        "Type",
        "Joined",
        "Status",
      ],
      ...rows.map((e) => [
        e.id,
        e.name,
        e.email,
        c.departments.find((x) => x.id === e.department_id)?.name,
        e.title,
        c.categories.find((x) => x.id === e.categoryId)?.name,
        c.types.find((x) => x.id === e.typeId)?.name,
        e.join_date,
        e.status,
      ]),
    ];
    if (req.params.format === "xlsx") {
      const book = new ExcelJS.Workbook(),
        sheet = book.addWorksheet("Employees");
      book.creator = "HRNova";
      sheet.addRows(data);
      sheet.columns.forEach((x) => (x.width = 24));
      sheet.getRow(1).font = { bold: true };
      res
        .attachment("HRNova-employees.xlsx")
        .send(Buffer.from(await book.xlsx.writeBuffer()));
    } else
      res.attachment("HRNova-employees.csv").send(
        "\uFEFF" +
          data
            .map((r) =>
              r
                .map(
                  (v) =>
                    '"' +
                    String(v || "")
                      .replace(/^\s*[=+@-]/, "'$&")
                      .replaceAll('"', '""') +
                    '"',
                )
                .join(","),
            )
            .join("\r\n"),
      );
  },
);
function workflow(config, owner, previous) {
  const tasks = previous?.length
    ? previous.map((t) => ({
        ...t,
        id: t.id || uuid(),
        required: t.required !== false,
        assignee: owner,
      }))
    : config.templates
        .filter((t) => t.active)
        .map((t) => ({
          label: t.name,
          required: t.required,
          id: t.id,
          done: false,
          assignee: owner,
        }));
  return {
    onboarding: tasks,
    workflow: {
      owner,
      status: "draft",
      step: 1,
      requiredDocuments: config.documents
        .filter((x) => x.active && x.required)
        .map((x) => x.id),
    },
  };
}
route("post", "/", async ({ actor, b, s, need }) => {
  need("create");
  const id = text(b.id, 48, true);
  ok(
    /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,47}$/.test(id) &&
      !Object.hasOwn(Object.prototype, id),
    "Use 2-48 letters, digits, hyphens or underscores.",
  );
  const row = {
    id,
    ...basic(b),
    ...workflow(await opts(s), actor),
    role: "employee",
    status: "onboarding",
    salary: 0,
    leave_balance: 0,
    title: "New joiner",
    accountLocked: true,
    avatar_color: "#6d5ef6",
    created_at: new Date(),
  };
  ok(
    !(await m.employees
      .exists({ $or: [{ id }, { email: row.email }] })
      .collation({ locale: "en", strength: 2 })
      .session(s)),
    "Employee ID or email already exists.",
    409,
  );
  await m.employees.create([row], { session: s });
  await audit(s, actor, id, "Employee draft created");
  return { id };
});
const files = async (id, s = null) =>
  (await many(m.employee_documents, { employeeId: id }, s)).sort(
    (a, b) => b.uploadedAt - a.uploadedAt,
  );
const fileStatus = (d) =>
  d.expiry && d.expiry < indiaDate() ? "expired" : d.status;
async function readiness(e, s) {
  const docs = await files(e.id, s);
  const assigned = await one(
    m.employee_shift_assignments,
    { employee_id: e.id },
    s,
  );
  const shift =
    assigned &&
    (await one(
      m.attendance_shifts,
      { id: assigned.shift_id, active: true },
      s,
    ));
  const salary = await m.salary_structures
    .exists({ employeeId: e.id, effective: { $lte: e.join_date } })
    .session(s);
  const result = { docs, shift: shift?.id, salary: !!salary };
  if (!e.workflow) return { ...result, pending: [] };
  const owner =
    e.workflow.owner &&
    (await m.employees
      .exists({ id: e.workflow.owner, status: "active" })
      .session(s));
  const categories = catalog(
    await many(m.people_settings, { kind: "documents" }, s),
    [],
  ).documents;
  const documents = e.workflow.requiredDocuments.map((id) => {
    const statuses = docs
      .filter((d) => d.category === id && !d.replacedBy)
      .map(fileStatus);
    return {
      name: categories.find((c) => c.id === id)?.name || id,
      status: statuses.includes("verified")
        ? "verified"
        : statuses[0] || "missing",
    };
  });
  return { ...result, ...onboardingReview(e, documents, shift, salary, owner) };
}
route("get", "/:id", async ({ actor, can, user, id, e, self, admin }) => {
  const hr = can("onboard"),
    privateAccess = can("personal") || self;
  const { docs, shift, salary, pending, completion } = await readiness(e, null);
  const grants = await many(m.attendance_permissions, { employee_id: actor });
  const has = (k) => admin || grants.some((x) => x.permission === k);
  const payroll = await m.payroll_settings
    .findOne()
    .sort({ version: -1 })
    .lean();
  const salaryAccess = admin || payroll?.grants?.[actor]?.includes("structure");
  const [history, leave, ot] = await Promise.all([
    hr || admin ? many(m.employee_history, { employeeId: id }) : [],
    many(m.leave_requests, { employee_id: id }, null, {
      type: 1,
      status: 1,
      from_date: 1,
      to_date: 1,
    }),
    many(
      m.overtime_workdays,
      { employee_id: id, approval_status: "approved" },
      null,
      { work_date: 1, overtime_ms: 1 },
    ),
  ]);
  return {
    ...publicRow(e),
    managerName: e.manager_id
      ? (await m.employees.findOne({ id: e.manager_id }, { name: 1 }).lean())
          ?.name
      : null,
    first: e.first || e.name,
    middle: e.middle,
    last: e.last,
    workMode: e.workMode,
    probationDays: e.probationDays,
    contractStart: e.contractStart,
    contractEnd: e.contractEnd,
    notice: e.notice,
    ...(privateAccess || can("edit") ? { phone: e.phone } : {}),
    ...(privateAccess ? { personal: e.personal || {} } : {}),
    ...(self || can("contacts") ? { contacts: e.contacts || [] } : {}),
    documents:
      self || can("upload") || can("verify") || hr
        ? docs.map((d) => ({ ...d, status: fileStatus(d) }))
        : [],
    shiftHistory:
      (await one(m.employee_shift_assignments, { employee_id: id }))?.history ||
      [],
    history: history.sort((a, b) => b.at - a.at),
    leave,
    ot,
    shift,
    salary: hr || salaryAccess || self ? salary : undefined,
    photoId: e.photoId,
    workflow: hr || self ? e.workflow : undefined,
    tasks: hr || self ? e.onboarding : [],
    pending: hr ? pending : [],
    completion: hr ? completion : undefined,
    bank:
      can("bank") && e.bankCipher
        ? mask(
            JSON.parse(
              open(
                Buffer.from(e.bankCipher, "base64"),
                "bank:" + id,
              ).toString(),
            ),
          )
        : null,
    accountLocked: !!e.accountLocked,
    self,
    salaryAccess,
    canEnroll: has("face_enroll"),
    canShift: has("shift_manage"),
    transitions: allowed[e.status] || [],
    enrolled: !!(await m.face_templates.exists({ employee_id: id })),
  };
});

route(
  "patch",
  "/:id",
  async ({ s, id, e, b, need, save, actor, admin, self }) => {
    const effective = date(b.effective) || indiaDate();
    ok(
      effective <= indiaDate(),
      "Future changes cannot be scheduled. Choose today or a historical effective date.",
    );
    switch (b.section) {
      case "basic": {
        need("edit");
        const fields = basic(b);
        if (e.email !== fields.email && !admin) deny();
        return save(fields, "Basic details changed", { effective });
      }
      case "employment": {
        need("edit");
        // Serialize graph edits across concurrent manager changes.
        await m.people_settings.updateOne(
          { id: "graph" },
          { $inc: { revision: 1 } },
          { session: s, upsert: true },
        );
        const config = await opts(s);
        const before = {},
          after = {},
          fields = {};
        for (const [key, kind] of Object.entries({
          department_id: "departments",
          categoryId: "categories",
          designationId: "designations",
          locationId: "locations",
          typeId: "types",
        })) {
          const value = text(b[key], 90, true);
          const option = config[kind].find((x) => x.id === value);
          ok(
            option && (option.active !== false || value === e[key]),
            "Select active " + kind + ".",
          );
          fields[key] = value;
          if (key === "designationId") fields.title = option.name;
          before[key] =
            config[kind].find((x) => x.id === e[key])?.name || e[key] || "";
          after[key] = option.name;
        }
        const manager = text(b.managerId, 80) || null;
        assertManager(
          id,
          manager,
          await many(m.employees, {}, s, {
            id: 1,
            status: 1,
            manager_id: 1,
            role: 1,
          }),
        );
        before.manager = e.manager_id;
        after.manager = manager;
        fields.manager_id = manager;
        fields.workMode = text(b.workMode, 40);
        for (const k of ["probationDays", "notice"]) {
          const n = Number(b[k] || 0);
          ok(Number.isInteger(n) && n >= 0 && n <= 3650, "Invalid day count.");
          fields[k] = n;
        }
        for (const k of [
          "probationEnd",
          "confirmationDate",
          "contractStart",
          "contractEnd",
        ])
          fields[k] = date(b[k]);
        ok(
          !fields.contractEnd ||
            (fields.contractStart &&
              fields.contractStart <= fields.contractEnd),
          "Check contract dates.",
        );
        ok(
          !fields.confirmationDate ||
            (fields.confirmationDate >= e.join_date &&
              fields.confirmationDate <= indiaDate()),
          "Invalid confirmation date.",
        );
        ok(
          !fields.probationEnd || fields.probationEnd >= e.join_date,
          "Check probation end.",
        );
        return save(fields, "Employment updated", {
          before: { ...before, confirmation: e.confirmationDate },
          after: { ...after, confirmation: fields.confirmationDate },
          effective,
        });
      }
      case "personal":
        need("personal");
        return save(
          { personal: personal(b), personalReviewed: true },
          "Personal information reviewed",
        );
      case "contacts":
        need("contacts");
        return save(
          { contacts: contacts(b.contacts) },
          "Emergency contacts updated",
        );
      case "bank": {
        need("bank");
        const encrypted = seal(
          JSON.stringify(finance(b)),
          "bank:" + id,
        ).toString("base64");
        return save(
          { bankCipher: encrypted },
          "Financial and statutory information updated",
        );
      }
      case "status": {
        need("lifecycle");
        if (self || (e.role === "admin" && !admin)) deny();
        const status = lifecycle(e, text(b.status));
        const reason = text(b.reason, 250, true);
        ok(
          effective >= e.join_date || status === "inactive",
          "Check effective date.",
        );
        ok(
          status !== "active" || e.workflow?.status !== "cancelled",
          "Restart onboarding first.",
        );
        if (status !== "active")
          ok(
            !(await m.attendance_sessions
              .exists({ employee_id: id, check_out: null })
              .session(s)),
            "Close the open attendance session first.",
          );
        return save(
          { status, activationHash: null },
          "Employment status changed",
          { before: e.status, after: status, effective, reason },
          { sessionVersion: 1 },
        );
      }
      case "account": {
        if (
          !admin ||
          self ||
          !e.workflow ||
          !["draft", "in_progress"].includes(e.workflow.status)
        )
          deny();
        ok(
          ["manager", "employee"].includes(b.role) && e.role !== "admin",
          "Choose an employee or manager role.",
        );
        return save(
          { role: b.role, "workflow.accountReviewed": true },
          "Account permissions reviewed",
          { before: e.role, after: b.role },
          { sessionVersion: 1 },
        );
      }
      default:
        ok(false, "Unsupported profile section.");
    }
  },
);
route("post", "/:id/reveal", async ({ need, e, id, s, actor }) => {
  need("bank");
  ok(e.bankCipher, "No saved details.");
  await audit(s, actor, id, "Financial details accessed");
  return JSON.parse(
    open(Buffer.from(e.bankCipher, "base64"), "bank:" + id).toString(),
  );
});
route("post", "/:id/invite", async ({ need, e, id, s, actor, save, admin }) => {
  if (!admin) deny();
  ok(
    e.status === "active" && e.accountLocked,
    "Only unactivated active employees can be invited.",
  );
  const token = randomBytes(32).toString("base64url");
  await save(
    {
      activationHash: digest(token),
      activationExpires: new Date(Date.now() + 3600000),
    },
    "One-time activation issued",
  );
  return { token };
});
route(
  "post",
  "/:id/workflow",
  async ({ need, e, id, b, s, actor, save, admin }) => {
    need("onboard");
    const w = e.workflow;
    if (b.action === "start") {
      ok(!w || w.status === "cancelled", "Resume the existing draft.", 409);
      ok(
        ["active", "onboarding"].includes(e.status) && e.role !== "admin",
        "Choose an active or pending employee.",
      );
      return save(
        workflow(await opts(s), actor, e.onboarding),
        "Onboarding started",
      );
    }
    ok(
      w && !["cancelled", "completed"].includes(w.status),
      "No editable onboarding.",
      409,
    );
    if (b.action === "cancel")
      return save({ "workflow.status": "cancelled" }, "Onboarding cancelled", {
        reason: text(b.reason, 250, true),
      });
    if (b.action === "complete") {
      need("lifecycle");
      ok(w.status === "pending_verification", "Submit for verification first.");
      const { pending } = await readiness(e, s);
      ok(!pending.length, "Resolve " + pending.join(", "));
      ok(
        ["active", "onboarding"].includes(e.status),
        "Check employment status.",
      );
      return save(
        {
          "workflow.status": "completed",
          "workflow.step": 8,
          status: "active",
        },
        "Onboarding completed",
        { effective: indiaDate() },
      );
    }
    if (b.action === "submit") {
      ok(w.status === "in_progress", "Start onboarding first.");
      const { pending } = await readiness(e, s);
      ok(!pending.length, "Resolve " + pending.join(", "));
      return save(
        { "workflow.status": "pending_verification", "workflow.step": 8 },
        "Submitted for verification",
      );
    }
    ok(
      b.action === "save" &&
        Number.isInteger(b.step) &&
        b.step >= 1 &&
        b.step <= 8,
      "Select a wizard step.",
    );
    const staff = await many(m.employees, { status: "active" }, s, { id: 1 });
    const responsible = (v, label) => {
      ok(
        staff.some((x) => x.id === v),
        "Choose an active " + label + ".",
      );
      return v;
    };
    const owner = responsible(b.owner ?? w.owner, "HR owner");
    const tasks = e.onboarding.map((t) => {
      const item = b.tasks?.find((x) => x.id === t.id);
      if (!item) return t;
      let due;
      try {
        due = date(item.due);
      } catch (error) {
        if (error.status !== 422) throw error;
        ok(false, "Invalid deadline for " + t.label + ".");
      }
      return {
        ...t,
        due,
        assignee: responsible(
          item.assignee || owner,
          "assignee for " + t.label,
        ),
        done: item.done === true,
      };
    });
    if (b.add)
      tasks.push({
        id: uuid(),
        label: text(b.add, 100, true),
        required: true,
        assignee: owner,
        done: false,
      });
    return save(
      {
        workflow: { ...w, step: b.step, owner, status: "in_progress" },
        onboarding: tasks,
      },
      "Onboarding progress saved",
      { step: b.step, completed: tasks.filter((t) => t.done).map((t) => t.id) },
    );
  },
);
route(
  "post",
  "/:id/files",
  async ({ req, id, need, b, actor, e }) => {
    const photo = req.query.photo === "1";
    need(photo ? "personal" : "upload");
    const type = req.get("Content-Type");
    const bytes = await validateFile(b, type, photo);
    const file = uuid(),
      category = photo ? "photo" : text(req.query.category, 80, true);
    const name = photo ? "Profile photo" : text(req.query.name, 100, true);
    ok(!/[\\/:*?"<>|]/.test(name), "Invalid document name.");
    const expiry = date(req.query.expiry);
    const replaces = text(req.query.replaces, 60) || null;
    if (!photo)
      ok(
        (await opts()).documents.some((x) => x.id === category && x.active),
        "Select an active category.",
      );
    await storePrivate(file, id, bytes);
    await mongoose.connection.transaction(async (s) => {
      if (replaces && !photo) {
        const r = await m.employee_documents.updateOne(
          { employeeId: id, id: replaces, category, replacedBy: null },
          { $set: { replacedBy: file } },
          { session: s },
        );
        ok(r.modifiedCount, "Invalid replacement.", 409);
      }
      if (photo)
        await m.employees.updateOne(
          { id },
          { $set: { photoId: file, photoType: type } },
          { session: s },
        );
      else
        await m.employee_documents.create(
          [
            {
              id: file,
              employeeId: id,
              category,
              name,
              type,
              expiry,
              replaces,
              status: "uploaded",
              uploadedAt: new Date(),
              uploadedBy: actor,
            },
          ],
          { session: s },
        );
      await audit(
        s,
        actor,
        id,
        photo ? "Profile photo updated" : "Document uploaded",
        { file },
      );
    });
    return { id: file };
  },
  true,
);
route("patch", "/:id/files/:file", async ({ id, actor, req, b, s, need }) => {
  need("verify");
  ok(
    ["under_review", "verified", "rejected"].includes(b.status),
    "Choose a review status.",
  );
  const file = req.params.file;
  const result = await m.employee_documents.updateOne(
    { employeeId: id, id: file, replacedBy: null },
    {
      $set: {
        status: b.status,
        verifiedBy: b.status === "verified" ? actor : null,
        reviewedAt: new Date(),
      },
    },
    { session: s },
  );
  ok(result.matchedCount, "Document unavailable.", 404);
  await audit(s, actor, id, "Document " + b.status, { file });
});
route(
  "get",
  "/:id/files/:file",
  async ({ self, id, e, req, res, can, actor }) => {
    const file = req.params.file,
      photo = file === e.photoId;
    if (!photo && !self && !can("upload") && !can("verify") && !can("onboard"))
      deny();
    const d = photo
      ? { type: e.photoType }
      : await one(m.employee_documents, { employeeId: id, id: file });
    ok(d, "Document unavailable.", 404);
    const bytes = await readPrivate(file, id);
    if (!photo) await audit(null, actor, id, "Document downloaded", { file });
    res.set("Content-Security-Policy", "default-src 'none'; sandbox");
    if (!photo) res.attachment("HRNova-" + file + "." + d.type.split("/")[1]);
    res.type(d.type).send(bytes);
  },
);
router.use((err, req, res, next) =>
  res
    .status(err.status === 413 ? 413 : 400)
    .json({ error: "Request too large or malformed." }),
);
