import { catalog } from "./services/people.js";
import express from "express";
import mongoose from "mongoose";
import { randomUUID as uuid } from "node:crypto";
import { auth } from "./auth.js";
import { models as m } from "./db.js";
import { ok, text, date } from "./services/people.js";
import { money, dates } from "./services/payroll.js";
import { indiaDate } from "./services/overtime.js";
import {
  settings,
  policy,
  types,
  metric,
  scoring,
  achievement,
  checkWeights,
  appraisal,
  transition,
  choice,
  number,
  list,
  parentCheck,
  deadlines,
  overdue,
} from "./services/performance.js";
import {
  validateFile,
  storePrivate,
  readPrivate,
} from "./services/privateFiles.js";
import { report, printReview } from "./services/performanceReports.js";
import { message } from "./services/performanceReminders.js";
const router = express.Router();
export default router;
const deny = () => ok(false, "Performance access denied.", 403);
const note = (b) => text(b.note, 2000, true);
const read = (model, q = {}, s = null, projection = {}) =>
  model
    .find(q, { ...projection, _id: 0 })
    .session(s)
    .lean();
const event = (actor, action, fields = {}) => ({
  actor,
  action,
  at: new Date(),
  ...fields,
});
const isFinal = (r) => ["final", "acknowledged"].includes(r.status);
const identity = (e) => ({
  employeeId: e.id,
  employee: e.name,
  department: e.department_id,
  manager: e.manager_id,
  designation: e.title,
  employeeCategory: e.categoryId,
});
const visibleReview = (r, staff) => {
  if (!r.cycleId)
    return { ...r, employeeId: r.employee_id, status: "legacy", legacy: true };
  if (staff || isFinal(r)) return r;
  const {
    id,
    cycleId,
    employeeId,
    status,
    version,
    self,
    employee,
    department,
    manager,
    designation,
    employeeCategory,
  } = r;
  return {
    id,
    cycleId,
    employeeId,
    status,
    version,
    self,
    employee,
    department,
    manager,
    designation,
    employeeCategory,
  };
};
async function context(user, s) {
  const actor = user.id,
    admin = user.role === "admin",
    manager = user.role === "manager";
  const config =
    (await read(m.performance_settings, { id: "policy" }, s))[0] || settings;
  const grants = config.grants[actor] || [],
    hr = admin || grants.includes("hr"),
    finance = admin || grants.includes("finance");
  const all = await read(m.employees, {}, s, {
    id: 1,
    name: 1,
    title: 1,
    manager_id: 1,
    department_id: 1,
    categoryId: 1,
    status: 1,
    role: 1,
  });
  const ids = all
    .filter((e) => hr || e.id === actor || (manager && e.manager_id === actor))
    .map((e) => e.id);
  const team = (id) => id !== actor && ids.includes(id) && (manager || hr);
  const employees = all.filter((e) => ids.includes(e.id));
  const people = all.filter(
    (e) =>
      ["active", "onboarding", "on_leave"].includes(e.status) &&
      ids.includes(e.id),
  );
  const can = {
    admin,
    hr,
    finance,
    manage: hr || manager,
    department: hr || (manager && grants.includes("department")),
    templates: hr || grants.includes("templates"),
    recommend: admin || grants.includes("recommend"),
  };
  const departments = await read(m.departments, {}, s, { name: 1, id: 1 });
  return {
    s,
    user,
    actor,
    all,
    people,
    team,
    ids,
    can,
    employees,
    config,
    departments,
  };
}
async function state(c) {
  const { actor, can, ids, employees, config, team, departments } = c;
  const scope = { employeeId: { $in: ids } };
  const [goals, reviews, cycles, library, plans, incentives] =
    await Promise.all([
      read(m.goals, scope),
      read(m.performance_reviews, {
        $or: [scope, { employee_id: { $in: ids } }],
      }),
      read(m.performance_cycles),
      read(m.performance_library),
      read(m.development_plans, scope),
      read(m.performance_incentives, can.finance ? {} : scope),
    ]);
  const { grants, ...publicConfig } = config;
  return {
    actor,
    can,
    employees,
    departments,
    categoryOptions: catalog(
      await read(m.people_settings, { kind: "categories" }),
      [],
    ).categories,
    config: can.admin ? { ...config, audit: undefined } : publicConfig,
    today: indiaDate(),
    goals: goals
      .filter((g) => can.hr || team(g.employeeId) || g.status !== "draft")
      .map((g) => ({ ...g, overdue: overdue(g) })),
    reviews: reviews.map((r) => visibleReview(r, team(r.employeeId))),
    cycles: cycles
      .filter(
        (x) =>
          can.hr ||
          (x.status !== "draft" && x.eligible.some((id) => ids.includes(id))),
      )
      .map((x) =>
        can.hr
          ? x
          : {
              ...x,
              eligible: x.eligible.filter((id) => ids.includes(id)),
              audit: undefined,
            },
      ),
    library: library.filter(
      (x) =>
        can.manage ||
        can.templates ||
        (x.kind === "kpi" &&
          x.active &&
          goals.some((g) => g.status !== "draft" && g.kpiId === x.id)),
    ),
    plans,
    incentives: incentives
      .filter(
        (x) => can.finance || team(x.employeeId) || x.status === "approved",
      )
      .map((x) =>
        can.finance || team(x.employeeId)
          ? x
          : {
              employeeId: x.employeeId,
              reviewId: x.reviewId,
              cycleId: x.cycleId,
              id: x.id,
              kind: x.kind,
              period: x.period,
              amount: x.amount,
              status: x.status,
            },
      ),
  };
}
router.use(auth(), (_q, r, next) => {
  r.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  next();
});
function route(method, path, handle, upload = false) {
  router[method](
    path,
    ...(upload
      ? [express.raw({ type: () => true, limit: "5mb", inflate: false })]
      : []),
    async (req, res) => {
      try {
        const run = async (s = null) => {
          if (s)
            await m.performance_settings.updateOne(
              { id: "write-lock" },
              { $inc: { sequence: 1 } },
              { session: s, upsert: true },
            );
          const c = await context(req.user, s);
          return handle({
            ...c,
            b: req.body || {},
            req,
            res,
            id: req.params.id,
          });
        };
        const result =
          method === "get"
            ? await run()
            : await mongoose.connection.transaction(run, {
                readConcern: { level: "snapshot" },
                writeConcern: { w: "majority" },
              });
        if (!res.headersSent) res.json(result || { ok: true });
      } catch (e) {
        if (res.headersSent) return res.end();
        if (e.code === 11000)
          return res.status(409).json({
            error: "Duplicate assignment, appraisal, incentive or name.",
          });
        if (!e.status)
          console.error("Performance request failed", e.name, e.code);
        res.status(e.status || 500).json({
          error: e.status ? e.message : "Performance request failed.",
        });
      }
    },
  );
}
async function single(model, id, s) {
  const row = (await read(model, { id }, s))[0];
  ok(row, "Record unavailable.", 404);
  return row;
}
async function insert(model, fields, c, action = "create") {
  const row = {
    ...fields,
    id: uuid(),
    version: 1,
    createdAt: new Date(),
    createdBy: c.actor,
    audit: [event(c.actor, action)],
  };
  await model.create([row], { session: c.s });
  return { id: row.id };
}
async function change(model, row, fields, c, action, extra = {}) {
  ok(
    row.version === c.b.version,
    "This record changed. Refresh it before saving.",
    409,
  );
  const result = await model.updateOne(
    { id: row.id, version: row.version },
    {
      $set: fields,
      $inc: { version: 1 },
      $push: { audit: event(c.actor, action, extra) },
    },
    { session: c.s, runValidators: true },
  );
  ok(result.modifiedCount, "Concurrent change. Refresh and retry.", 409);
}
route("get", "/", state);
route("post", "/settings", async (c) => {
  if (!c.can.admin) deny();
  const fields = policy(c.b, c.config);
  ok(
    Object.keys(fields.grants).every((id) => c.people.some((e) => e.id === id)),
    "Invalid permission recipient.",
  );
  ok(c.b.version === c.config.version, "Refresh policy.", 409);
  const { audit, ...previous } = c.config;
  await m.performance_settings.updateOne(
    { id: "policy" },
    {
      $set: fields,
      $inc: { version: 1 },
      $push: { audit: event(c.actor, "settings", { previous }) },
    },
    { session: c.s, upsert: true },
  );
});
function recipients(c, b, cycle) {
  const ids = list(b.employeeIds || [], 0),
    deps = list(b.departmentIds || [], 0);
  if (deps.length && !c.can.department) deny();
  if (b.company && !c.can.hr) deny();
  const pool = c.people.filter((e) => !cycle || cycle.eligible.includes(e.id));
  const assigned = pool.filter(
    (e) =>
      ids.includes(e.id) ||
      deps.includes(e.department_id) ||
      b.company === true,
  );
  ok(
    ids.every((id) => assigned.some((e) => e.id === id)),
    "Only eligible employees in your scope can be assigned.",
    403,
  );
  ok(
    assigned.length > 0 && assigned.length <= 200,
    "Choose 1 to 200 eligible employees.",
  );
  return assigned;
}
route("post", "/cycles", async (c) => {
  if (!c.can.hr) deny();
  const { b } = c;
  const eligible = recipients(c, b).map((e) => e.id);
  const { grants, audit, ...rules } = c.config;
  return insert(
    m.performance_cycles,
    {
      name: text(b.name, 100, true),
      kind: choice(b.kind, types),
      ...deadlines(b),
      eligible,
      departments: b.departmentIds || [],
      policy: { ...rules, ...scoring(b.scoring || rules) },
      status: "draft",
    },
    c,
  );
});
route("patch", "/cycles/:id", async (c) => {
  if (!c.can.hr) deny();
  const x = await single(m.performance_cycles, c.id, c.s);
  const status = {
    draft: "active",
    active: "under_review",
    under_review: "completed",
    completed: "archived",
  }[x.status];
  ok(status && c.b.status === status, "Invalid cycle transition.");
  if (status === "completed") {
    const reviews = await read(m.performance_reviews, { cycleId: x.id }, c.s);
    ok(
      x.eligible.every((id) =>
        reviews.some((r) => r.employeeId === id && isFinal(r)),
      ),
      "Complete all appraisals first.",
    );
  }
  await change(m.performance_cycles, x, { status }, c, status);
  if (status === "active")
    for (const id of x.eligible)
      await message(c.s, id, x.id, "Upcoming appraisal", x.name);
});
function common(b, p) {
  const category = choice(
    b.category,
    p.categories.filter((x) => x.active).map((x) => x.id),
  );
  return {
    name: text(b.name, 120, true),
    description: text(b.description, 1800),
    category,
    frequency: choice(b.frequency, p.frequencies),
    ...metric(b, p),
  };
}
function spec(b, p) {
  const milestones = list(b.milestones || [], 0);
  const fields = common(b, p);
  if (fields.method === "milestone")
    ok(
      milestones.length === fields.target,
      "Target must equal the milestone count.",
    );
  const weight = number(b.weight, 0.01, 100);
  ok(
    Math.round(weight * 100) / 100 === weight,
    "Provide at most two decimals for weight.",
  );
  return {
    ...fields,
    milestones,
    weight,
    priority: choice(b.priority, p.priorities),
    type: choice(b.type, p.goalTypes),
    instructions: text(b.instructions, 2000),
    kpiId: text(b.kpiId, 80),
  };
}
async function checkKpi(c, fields) {
  if (!fields.kpiId) return;
  const item = await single(m.performance_library, fields.kpiId, c.s);
  ok(
    item.kind === "kpi" &&
      item.active &&
      ["unit", "direction", "method"].every((k) => fields[k] === item[k]),
    "Select an active compatible KPI.",
  );
  fields.kpiName = item.name;
}
route("post", "/library", async (c) => {
  const { b, config, can } = c;
  const kind = choice(b.kind, ["kpi", "template"]);
  if (kind === "kpi" ? !can.hr : !can.templates) deny();
  const data =
    kind === "template"
      ? spec(b, config)
      : {
          ...common(b, config),
          source: text(b.source, 120, true),
          responsible: text(b.responsible, 80),
          department: text(b.department, 80),
        };
  if (data.responsible)
    ok(c.ids.includes(data.responsible), "Unknown employee.");
  if (data.department)
    ok(
      c.departments.some((d) => d.id === data.department),
      "Unknown department.",
    );
  if (kind === "template") await checkKpi(c, data);
  data.active = b.active !== false;
  if (!b.id) return insert(m.performance_library, { kind, ...data }, c);
  const row = await single(m.performance_library, text(b.id), c.s);
  ok(row.kind === kind, "Incompatible record.");
  const { audit, ...previous } = row;
  await change(m.performance_library, row, data, c, "edit", { previous });
});
async function unlocked(c, g) {
  const cycle = await single(m.performance_cycles, g.cycleId, c.s);
  ok(["active", "under_review"].includes(cycle.status), "Cycle is locked.");
  const r = (
    await read(
      m.performance_reviews,
      { employeeId: g.employeeId, cycleId: g.cycleId },
      c.s,
    )
  )[0];
  ok(
    !r || r.status === "reopened",
    "Reopen the appraisal before changing goals.",
    409,
  );
  return cycle;
}
route("post", "/goals", async (c) => {
  if (!c.can.manage) deny();
  const { b, s } = c,
    cycle = await single(m.performance_cycles, text(b.cycleId, 80, true), s);
  ok(cycle.status === "active", "Choose an active cycle.");
  const fields = spec(b, c.config);
  await checkKpi(c, fields);
  if (b.templateId) {
    const template = await single(m.performance_library, text(b.templateId), s);
    ok(template.kind === "template" && template.active, "Inactive template.");
    fields.templateId = template.id;
  }
  const start = date(b.start, true),
    due = date(b.due, true);
  ok(
    start >= cycle.start && start <= due && due <= cycle.end,
    "Use goal dates within the cycle.",
  );
  const owner = text(b.owner || c.actor);
  ok(c.ids.includes(owner), "Choose an authorized owner.");
  const parentId = text(b.parentId);
  if (parentId) {
    const parent = await single(m.goals, parentId, s);
    ok(
      parent.cycleId === cycle.id && c.ids.includes(parent.employeeId),
      "Select a visible parent in the cycle.",
    );
  }
  const batch = uuid(),
    results = [];
  for (const e of recipients(c, b, cycle)) {
    if (!c.team(e.id) && !c.can.hr) deny();
    if (
      (fields.type === "Company" && !c.can.hr) ||
      (fields.type === "Department" && !c.can.department)
    )
      deny();
    ok(
      e.status !== "onboarding" ||
        ["Training", "Probation"].includes(fields.type),
      "Onboarding supports training and probation goals.",
    );
    const g = { ...identity(e), cycleId: cycle.id };
    await unlocked(c, g);
    const result = achievement(fields, b.actual ?? 0, [], cycle.policy.cap);
    const row = {
      ...g,
      ...fields,
      batch,
      owner,
      parentId,
      start,
      due,
      originalTarget: fields.target,
      cap: cycle.policy.cap,
      key: fields.name.toLowerCase().replace(/\s+/g, " "),
      status: "draft",
      result,
      updates: [],
      completed: [],
    };
    results.push((await insert(m.goals, row, c)).id);
  }
  return { ids: results };
});
const notifyGoal = async (c, g, title, to = g.employeeId) =>
  message(c.s, to, g.id + "-" + g.version, title, g.name);
route("patch", "/goals/:id", async (c) => {
  const { actor, b, s } = c,
    g = await single(m.goals, c.id, s),
    reviewer = c.team(g.employeeId),
    worker = g.employeeId === actor;
  if (!reviewer && !worker) deny();
  await unlocked(c, g);
  const a = text(b.action),
    fields = {},
    extra = {};
  const manager =
    c.all.find((e) => e.id === g.employeeId)?.manager_id || g.createdBy;
  if (a === "assign" && c.can.hr && worker) {
    fields.status = transition(g.status, a, false, true);
    await notifyGoal(c, g, "New goal assignment");
  } else if (a === "revise") {
    if (!reviewer) deny();
    ok(
      !["completed", "cancelled", "submitted", "under_review"].includes(
        g.status,
      ),
      "Reopen or return this goal before revising.",
    );
    const weight = number(b.weight, 0.01, 100),
      parentId = text(b.parentId);
    const rows = await read(m.goals, { cycleId: g.cycleId }, s);
    if (parentId)
      ok(
        rows.some((r) => r.id === parentId && c.ids.includes(r.employeeId)),
        "Parent unavailable.",
      );
    parentCheck(g.id, parentId, rows);
    const target = number(b.target, -1e10);
    metric({ ...g, target }, { units: [g.unit] });
    ok(Math.round(weight * 100) / 100 === weight, "Use at most two decimals.");
    Object.assign(fields, {
      weight,
      parentId,
      target,
      result: achievement(
        { ...g, weight, target },
        g.result.actual,
        g.completed,
        g.cap,
      ),
      status: g.status === "draft" ? "draft" : "assigned",
    });
    Object.assign(extra, {
      reason: note(b),
      before: { target: g.target, weight: g.weight, parentId: g.parentId },
      after: { target, weight, parentId },
    });
    if (g.status !== "draft") await notifyGoal(c, g, "Goal revised");
  } else if (a === "progress") {
    if (!worker) deny();
    ok(g.status === "in_progress", "Start this goal first.");
    const completed = list(b.completed || [], 0);
    ok(
      completed.every((x) => g.milestones.includes(x)),
      "Unknown milestone.",
    );
    const result = achievement(g, b.actual, completed, g.cap);
    const update = {
      result,
      completed,
      summary: note(b),
      blockers: text(b.blockers, 1000),
      next: text(b.next, 1000),
      evidence: text(b.evidence, 1000),
      frequency: choice(b.frequency, ["Weekly", "Monthly", "Custom"]),
      at: new Date(),
    };
    Object.assign(fields, {
      result,
      completed,
      updates: [...g.updates, update],
    });
  } else if (["comment", "clarify", "verify"].includes(a)) {
    if (a !== "comment" && !reviewer) deny();
    ok(
      !["completed", "cancelled", "draft"].includes(g.status),
      "This goal is locked.",
    );
    extra.note = note(b);
    if (a === "verify") extra.result = g.result;
    if (a === "clarify") await notifyGoal(c, g, "Progress update requested");
  } else {
    fields.status = transition(g.status, a, worker, reviewer);
    if (["reopen", "reject", "cancel", "hold"].includes(a))
      extra.reason = note(b);
    if (a === "submit") ok(g.updates.length, "Add a progress update first.");
    if (a === "complete") {
      if (g.method === "manual")
        fields.result = achievement(g, b.actual, [], g.cap);
      fields.completedAt = new Date();
      extra.feedback = note(b);
    }
    const title = {
      assign: "New goal assignment",
      submit: "Goal submitted for review",
      complete: "Goal approved",
      reject: "Goal correction requested",
      reopen: "Goal reopened",
    };
    if (title[a])
      await notifyGoal(c, g, title[a], a === "submit" ? manager : g.employeeId);
  }
  await change(m.goals, g, fields, c, a, extra);
});
route("post", "/reviews", async (c) => {
  const cycle = await single(m.performance_cycles, text(c.b.cycleId), c.s);
  ok(
    ["active", "under_review"].includes(cycle.status) &&
      cycle.eligible.includes(c.actor),
    "You are not eligible for this cycle.",
    403,
  );
  const goals = await read(
    m.goals,
    { employeeId: c.actor, cycleId: cycle.id },
    c.s,
  );
  ok(
    goals
      .filter((g) => g.status !== "cancelled")
      .every((g) => g.status === "completed"),
    "Get all goals approved first.",
  );
  if (cycle.policy.goalWeight)
    checkWeights(goals.filter((g) => g.status !== "cancelled"));
  const e = c.people.find((x) => x.id === c.actor);
  const row = await insert(
    m.performance_reviews,
    {
      ...identity(e),
      cycle: cycle.name,
      cycleId: cycle.id,
      status: "self",
      policy: cycle.policy,
      self: note(c.b),
      goals: goalSnapshot(goals),
    },
    c,
    "self",
  );
  await message(
    c.s,
    e.manager_id || cycle.createdBy,
    row.id,
    "Manager review pending",
    cycle.name,
  );
  return row;
});
function goalSnapshot(goals) {
  return goals
    .filter((g) => g.status !== "cancelled")
    .map(({ id, name, kpiName, target, unit, result, weight, status }) => ({
      id,
      name,
      kpiName,
      target,
      unit,
      result,
      weight,
      status,
    }));
}
route("patch", "/reviews/:id", async (c) => {
  const { actor, b, s } = c,
    r = await single(m.performance_reviews, c.id, s);
  ok(r.cycleId, "Legacy reviews are read-only.");
  const own = r.employeeId === actor,
    hr = c.can.hr && !own,
    team = c.team(r.employeeId);
  if (!own && !team) deny();
  const a = b.action,
    f = {},
    extra = {};
  const cycle = await single(m.performance_cycles, r.cycleId, s);
  if (a === "ack") {
    if (!own || r.status !== "final") deny();
    f.status = "acknowledged";
    f.acknowledgment = note(b);
  } else {
    ok(
      ["active", "under_review"].includes(cycle.status),
      "Completed cycles are locked.",
    );
    if (a === "reopen") {
      if (!hr || r.status === "reopened") deny();
      ok(
        !(await m.performance_incentives
          .exists({ reviewId: r.id, status: { $in: ["pending", "approved"] } })
          .session(s)),
        "Resolve the linked incentive before reopening.",
      );
      const { audit, ...prior } = r;
      extra.previous = prior;
      extra.reason = note(b);
      Object.assign(f, {
        status: "reopened",
        result: null,
        marks: null,
        assessment: null,
        hrNote: null,
        finalNote: null,
        approvedBy: null,
        assessor: null,
        verifiedBy: null,
        acknowledgment: null,
      });
    } else if (a === "self") {
      if (!own || r.status !== "reopened") deny();
      const goals = await read(
        m.goals,
        { cycleId: r.cycleId, employeeId: actor },
        s,
      );
      if (r.policy.goalWeight)
        checkWeights(goals.filter((g) => g.status !== "cancelled"));
      ok(
        goals.every((g) => ["completed", "cancelled"].includes(g.status)),
        "Finish your goals.",
      );
      Object.assign(f, {
        self: note(b),
        goals: goalSnapshot(goals),
        status: "self",
      });
    } else if (a === "assess") {
      if (!team || r.status !== "self") deny();
      const result = appraisal(r.goals, b.marks, r.policy);
      Object.assign(f, {
        result,
        marks: b.marks.map(Number),
        assessment: note(b),
        assessor: actor,
        status: "manager",
        development: text(b.development, 1200),
      });
      if (r.policy.attendance)
        f.attendanceContext = text(b.attendanceContext, 500);
    } else if (a === "verify") {
      if (!hr || r.status !== "manager") deny();
      Object.assign(f, { hrNote: note(b), verifiedBy: actor, status: "hr" });
    } else if (a === "final") {
      if (
        !hr ||
        r.status !== "hr" ||
        (r.policy.separate && [r.assessor, r.verifiedBy].includes(actor))
      )
        deny();
      Object.assign(f, {
        finalNote: note(b),
        approvedBy: actor,
        finalizedAt: new Date(),
        status: "final",
      });
      await message(
        s,
        r.employeeId,
        r.id + "-" + r.version,
        "Final appraisal completed",
        r.cycle,
      );
    } else deny();
  }
  await change(m.performance_reviews, r, f, c, a, extra);
});
route("post", "/plans", async (c) => {
  const { b } = c,
    e = c.people.find((x) => x.id === b.employeeId);
  if (!e) deny();
  if (b.cycleId)
    ok(
      (
        await single(m.performance_cycles, text(b.cycleId), c.s)
      ).eligible.includes(e.id),
      "Choose an eligible cycle.",
    );
  return insert(
    m.development_plans,
    {
      ...identity(e),
      cycleId: text(b.cycleId),
      skill: text(b.skill, 120, true),
      objective: text(b.objective, 1000, true),
      training: text(b.training, 500),
      due: date(b.due, true),
      progress: 0,
      evidence: "",
      feedback: "",
    },
    c,
  );
});
route("patch", "/plans/:id", async (c) => {
  const r = await single(m.development_plans, c.id, c.s);
  if (!c.ids.includes(r.employeeId)) deny();
  const changes =
    c.b.action === "feedback"
      ? { feedback: note(c.b) }
      : { progress: number(c.b.progress, 0, 100), evidence: note(c.b) };
  if (changes.feedback && !c.team(r.employeeId)) deny();
  await change(m.development_plans, r, changes, c, "update", changes);
});
async function checkPeriod(c, id, period) {
  dates(period);
  ok(
    !(await m.payroll_runs
      .exists({
        period,
        status: { $in: ["approved", "paid"] },
        $or: [{ employeeId: id }, { "lines.employeeId": id }],
      })
      .session(c.s)),
    "Choose a payroll period that is still open.",
    409,
  );
}
route("post", "/incentives", async (c) => {
  const { b } = c,
    r = await single(m.performance_reviews, text(b.reviewId), c.s);
  if (!c.can.recommend || !c.team(r.employeeId) || !isFinal(r)) deny();
  const recommended = money(b.amount);
  ok(recommended > 0, "Enter a positive recommendation.");
  await checkPeriod(c, r.employeeId, b.period);
  return insert(
    m.performance_incentives,
    {
      employeeId: r.employeeId,
      employee: r.employee,
      department: r.department,
      reviewId: r.id,
      cycleId: r.cycleId,
      kind: choice(b.kind, ["Performance bonus", "KPI incentive"]),
      period: b.period,
      reason: note(b),
      recommended,
      status: "pending",
    },
    c,
  );
});
route("patch", "/incentives/:id", async (c) => {
  const r = await single(m.performance_incentives, c.id, c.s);
  if (!c.can.finance || [r.employeeId, r.createdBy].includes(c.actor)) deny();
  ok(r.status === "pending", "Decision already recorded.", 409);
  const status = choice(c.b.status, ["approved", "rejected"]);
  const amount = status === "approved" ? money(c.b.amount) : 0;
  if (status === "approved") {
    ok(amount > 0, "Enter a positive amount.");
    await checkPeriod(c, r.employeeId, r.period);
    ok(
      isFinal(await single(m.performance_reviews, r.reviewId, c.s)),
      "Review is not final.",
    );
  }
  await change(
    m.performance_incentives,
    r,
    { status, amount, decidedBy: c.actor, decision: note(c.b) },
    c,
    status,
  );
});
route(
  "post",
  "/goals/:id/files",
  async (c) => {
    const g = await single(m.goals, c.id, c.s);
    if (
      !c.team(g.employeeId) &&
      !(g.employeeId === c.actor && g.status === "in_progress")
    )
      deny();
    await unlocked(c, g);
    ok(!["completed", "cancelled"].includes(g.status), "Locked goal.");
    const type = c.req.get("Content-Type"),
      data = await validateFile(c.b, type),
      id = uuid();
    await storePrivate(id, g.id, data);
    const file = {
      id,
      type,
      name: text(c.req.query.name, 100, true),
      by: c.actor,
      at: new Date(),
      kind: g.employeeId === c.actor ? "Evidence" : "Instructions",
    };
    await change(
      m.goals,
      g,
      { files: [...(g.files || []), file] },
      { ...c, b: { version: Number(c.req.query.version) } },
      "file",
      { file: id },
    );
  },
  true,
);
route("get", "/goals/:id/files/:file", async (c) => {
  const g = await single(m.goals, c.id, null);
  if (!(
    c.team(g.employeeId) ||
    (g.employeeId === c.actor && g.status !== "draft")
  ))
    deny();
  const f = g.files?.find((x) => x.id === c.req.params.file);
  ok(f, "Unknown attachment.", 404);
  const data = await readPrivate(f.id, g.id);
  c.res
    .attachment("HRNova-" + f.id + "." + f.type.split("/")[1])
    .type(f.type)
    .send(data);
});
route("get", "/reports/:format", async (c) =>
  report(c.res, await state(c), c.req.query, c.req.params.format),
);
route("get", "/reviews/:id/pdf", async (c) => {
  const r = (await state(c)).reviews.find((r) => r.id === c.id);
  if (!r || !(isFinal(r) || r.legacy)) deny();
  await printReview(c.res, r);
});
router.use((err, req, res, next) =>
  res
    .status(err.status || 400)
    .json({ error: "Request too large or invalid." }),
);
