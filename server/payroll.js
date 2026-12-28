import express from "express";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { models as m } from "./db.js";
import { auth } from "./auth.js";
import {
  calculate,
  check,
  structure,
  defaults,
  dates,
  rights,
  validatePolicy,
  money,
} from "./services/payroll.js";
import { pdf, exportReport } from "./services/payrollFiles.js";
const router = express.Router();
export default router;
router.use(auth(), (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
const final = (r) => ["approved", "paid"].includes(r.status);
const find = (model, filter, session) =>
  model.find(filter, { _id: 0 }).session(session).lean();
const getPolicy = async (session) =>
  (await m.payroll_settings
    .findOne({}, { _id: 0 })
    .sort({ version: -1 })
    .session(session)
    .lean()) || defaults;
export function permissions(user, policy) {
  return user.role === "admin" ? rights : policy.grants[user.id] || [];
}
export function permittedRuns(runs, user, access) {
  const full = access.some((x) =>
    ["generate", "review", "approve", "pay", "reports"].includes(x),
  );
  return runs
    .filter(
      (r) =>
        full ||
        (final(r) && (access.includes("slips") || r.employeeId === user.id)),
    )
    .map((r) => {
      if (full) return r;
      const { id, status, snapshot, employeeId, period, legacy } = r;
      const { person, attendance, earned, deducted, total, net, gross } =
        snapshot;
      return {
        id,
        status,
        employeeId,
        period,
        legacy,
        snapshot: { person, attendance, earned, deducted, total, net, gross },
      };
    });
}
function endpoint(method, path, handler) {
  router[method](path, async (req, res) => {
    try {
      const run = async (session = null) => {
        const policy = await getPolicy(session);
        const user = await m.employees
          .findOne({ id: req.user.id }, { id: 1, role: 1, status: 1 })
          .session(session)
          .lean();
        check(
          user && ["active", "onboarding","on_leave"].includes(user.status),
          "Inactive account.",
          403,
        );
        const access = permissions(user, policy);
        const allow = (key) =>
          check(access.includes(key), "Payroll permission required.", 403);
        return handler({
          session,
          user,
          policy,
          access,
          allow,
          req,
          res,
          b: req.body || {},
          actor: user.id,
        });
      };
      const data =
        method === "get"
          ? await run()
          : await mongoose.connection.transaction(run, {
              readConcern: { level: "snapshot" },
              writeConcern: { w: "majority" },
            });
      if (!res.headersSent) res.json(data || { ok: true });
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e.code === 11000)
        return res.status(409).json({
          error:
            "Duplicate payroll period, overtime or revision. Refresh and retry.",
        });
      if (!e.status) console.error("Payroll operation failed", e.name, e.code);
      res
        .status(e.status || 500)
        .json({ error: e.status ? e.message : "Payroll operation failed." });
    }
  });
}
const person = (e, depts) => ({
  id: e.id,
  name: e.name,
  title: e.title,
  categoryId: e.categoryId || null,
  departmentId: e.department_id,
  department: depts.find((d) => d.id === e.department_id)?.name || "Unassigned",
  joinDate: e.join_date || "1900-01-01",
});
async function history() {
  const rows = await find(m.payroll_runs, {}, null).sort({
    period: -1,
    created_at: -1,
  });
  const people = await m.employees
      .find({}, { id: 1, name: 1, title: 1, department_id: 1 })
      .lean(),
    depts = await m.departments.find().lean();
  return rows.flatMap((r) =>
    r.snapshot
      ? [r]
      : (r.lines || []).map((l) => {
          const employeeId = l.employeeId,
            gross = money(l.gross),
            net = money(l.net);
          return {
            legacy: true,
            id: r.id + "_" + employeeId,
            employeeId,
            period: r.period,
            status: r.status,
            snapshot: {
              person: person(
                people.find((e) => e.id === employeeId) || {
                  id: employeeId,
                  name: employeeId,
                },
                depts,
              ),
              period: r.period,
              gross,
              net,
              total: gross - net,
              cost: gross,
              earned: { Salary: gross },
              deducted: { Tax: money(l.tax), PF: money(l.pf) },
              company: {},
              policy: defaults,
            },
          };
        }),
  );
}
endpoint("get", "/", async ({ user, access, policy }) => {
  const structures = await find(
    m.salary_structures,
    access.includes("structure") || access.includes("reports")
      ? {}
      : { employeeId: user.id },
    null,
  ).sort({ effective: -1, createdAt: -1 });
  const shifts =
    user.role === "admin"
      ? await m.attendance_shifts
          .find({ active: true }, { id: 1, name: 1 })
          .lean()
      : [];
  return {
    actor: user.id,
    access,
    structures,
    shifts,
    settings: user.role === "admin" ? policy : undefined,
    runs: permittedRuns(await history(), user, access),
  };
});
endpoint("get", "/pdf/:id", async ({ access, user, req, res, policy }) => {
  const run = (await history()).find((r) => r.id === req.params.id);
  check(
    run &&
      final(run) &&
      (access.includes("slips") || run.employeeId === user.id),
    "Payslip unavailable.",
    403,
  );
  return pdf(res, run, policy);
});
endpoint("get", "/export/:format", async ({ allow, res, req }) => {
  allow("reports");
  return exportReport(
    res,
    await history(),
    await find(m.salary_structures, {}, null).sort({ effective: -1 }),
    req,
  );
});
endpoint("post", "/settings", async ({ user, policy, b, session, actor }) => {
  check(user.role === "admin", "Administrator required.", 403);
  check(b.version === policy.version, "Settings changed. Refresh first.", 409);
  const p = Object.fromEntries(Object.keys(defaults).map((k) => [k, b[k]]));
  validatePolicy(p);
  check(
    (await m.employees
      .countDocuments({ id: { $in: Object.keys(p.grants) } })
      .session(session)) === Object.keys(p.grants).length,
    "Unknown payroll user.",
  );
  await m.payroll_settings.create(
    [{ ...p, version: policy.version + 1, actor, createdAt: new Date() }],
    { session },
  );
});
endpoint("post", "/structures", async ({ allow, b, session, actor }) => {
  allow("structure");
  check(
    typeof b.employeeId === "string" &&
      (await m.employees.exists({ id: b.employeeId }).session(session)),
    "Select an employee.",
  );
  const s = structure(b);
  await m.salary_structures.create(
    [
      {
        ...s,
        employeeId: b.employeeId,
        id: randomUUID(),
        actor,
        createdAt: new Date(),
      },
    ],
    { session },
  );
});
async function sources(ids, period, session) {
  const days = dates(period),
    from = days[0],
    to = days.at(-1),
    inList = { $in: ids },
    range = { employee_id: inList, work_date: { $gte: from, $lte: to } };
  const employees = await find(
    m.employees,
    { id: inList, status: {$in:["active","on_leave"]} },
    session,
  );
  check(
    ids.length === employees.length && ids.length,
    "Choose active employees.",
  );
  const depts = await find(m.departments, {}, session);
  const calendar = await m.attendance_policies
    .findOne({ id: 1 }, { _id: 0, holidays: 1, weekly_off_days: 1 })
    .session(session)
    .lean();
  check(
    calendar?.weekly_off_days && calendar.holidays,
    "Configure attendance policy first.",
  );
  const structures = await find(
    m.salary_structures,
    { employeeId: inList, effective: { $lte: to } },
    session,
  ).sort({ effective: -1, createdAt: -1 });
  const sessions = await find(m.attendance_sessions, range, session).sort({
    check_in: 1,
  });
  const corrections = await find(
    m.attendance_corrections,
    {
      status: "pending",
      attendance_session_id: { $in: sessions.map((x) => x.id) },
    },
    session,
  );
  const overtime = await find(m.overtime_workdays, range, session).sort({
    work_date: 1,
  });
  const leaves = await find(
    m.leave_requests,
    { employee_id: inList, from_date: { $lte: to }, to_date: { $gte: from } },
    session,
  );
  const incentives=await find(m.performance_incentives,{employeeId:inList,period,status:'approved'},session).sort({id:1})
  const assignments = await find(
    m.employee_shift_assignments,
    { employee_id: inList },
    session,
  );
  return ids.map((id) => {
    const match = (x) => x.employee_id === id;
    return {
      person: person(
        employees.find((x) => x.id === id),
        depts,
      ),
      period,
      calendar,
      structures: structures.filter((x) => x.employeeId === id),
      sessions: sessions.filter(match),
      corrections: corrections.filter(match),
      overtime: overtime.filter(match),
      incentives:incentives.filter(x=>x.employeeId===id).map(({id,amount,kind,reviewId})=>({id,amount,kind,reviewId})),
      leaves: leaves.filter(match),
      assignment: assignments.find(match)?.shift_id || null,
    };
  });
}
const cleanPolicy = ({ grants, actor, createdAt, ...rest }) => rest;
const event = (actor, action, note = "") => ({
  actor,
  action,
  note,
  at: new Date(),
});
endpoint("post", "/runs", async ({ allow, b, actor, session, policy }) => {
  allow("generate");
  const { ids, period } = b;
  check(
    Array.isArray(ids) &&
      ids.length <= 200 &&
      ids.every((x) => typeof x === "string"),
    "Select up to 200 employees.",
  );
  dates(period);
  check(
    !(await m.payroll_runs
      .exists({
        period,
        $or: [
          { employeeId: { $in: ids } },
          { "lines.employeeId": { $in: ids } },
        ],
      })
      .session(session)),
    "Employee already included in this period.",
    409,
  );
  const inputs = await sources(ids, period, session);
  const batch = randomUUID();
  const rows = inputs.map((input) => ({
    id: randomUUID(),
    batch,
    employeeId: input.person.id,
    period,
    status: "draft",
    version: 1,
    created_at: new Date(),
    preparers: [actor],
    audit: [event(actor, "generate")],
    snapshot: calculate({ ...input, policy: cleanPolicy(policy) }),
  }));
  if (b.preview === true) return { preview: rows };
  await m.payroll_runs.insertMany(rows, { session });
});
export function transition(run, action, actor, separate) {
  const transitions = {
    submit: ["draft", "review", "review"],
    reject: ["review", "draft", "review"],
    approve: ["review", "approved", "approve"],
    pay: ["approved", "paid", "pay"],
    revise: ["draft", "draft", "generate"],
  };
  const rule = Object.hasOwn(transitions, action) && transitions[action];
  check(rule && run.status === rule[0], "Invalid payroll transition.", 409);
  check(
    action !== "approve" || !separate || !run.preparers.includes(actor),
    "Approval requires another user.",
    403,
  );
  return rule.slice(1);
}
endpoint(
  "post",
  "/runs/:id",
  async ({ allow, b, actor, session, policy, req }) => {
    if(b.action==='approve')await m.performance_settings.updateOne({id:'write-lock'},{$inc:{sequence:1}},{session,upsert:true})
    const { action } = b,
      note = String(b.note || "")
        .trim()
        .slice(0, 300);
    const r = await m.payroll_runs
      .findOne({ id: req.params.id, snapshot: { $exists: true } })
      .session(session)
      .lean();
    check(r && r.version === b.version, "Refresh this payroll item.", 409);
    check(typeof action === "string", "Invalid payroll action.");
    const [status, right] = transition(r, action, actor, policy.separate);
    allow(right);
    const { employeeId, period, snapshot } = r;
    const update = { status };
    if (["reject", "pay", "revise"].includes(action))
      check(note.length >= 3, "Enter a reason or synthetic payment reference.");
    if (action === "revise" || action === "approve" || action === "submit") {
      const [input] = await sources([employeeId], period, session);
      let { adjustment, absences } = snapshot;
      if (action === "revise") {
        absences = b.absences || [];
        check(
          Array.isArray(absences) &&
            absences.every((x) => typeof x === "string"),
          "Invalid absence dates.",
        );
        adjustment = null;
        if (money(b.amount)) {
          check(
            typeof b.original === "string" &&
              (await m.payroll_runs
                .exists({
                  $or: [
                    { id: b.original, employeeId },
                    {
                      id: b.original.slice(0, -employeeId.length - 1),
                      "lines.employeeId": employeeId,
                      $expr: {
                        $eq: [
                          { $concat: ["$id", "_", employeeId] },
                          b.original,
                        ],
                      },
                    },
                  ],
                  period: { $lt: period },
                  status: { $in: ["approved", "paid"] },
                })
                .session(session)),
            "Select an earlier approved or paid run.",
          );
          adjustment = {
            original: b.original,
            amount: money(b.amount),
            credit: b.credit === true,
            reason: note,
          };
        }
        update.preparers = [...new Set([...r.preparers, actor])];
      }
      const fresh = calculate({
        ...input,
        policy: cleanPolicy(policy),
        absences,
        adjustment,
      });
      if (action === "revise") update.snapshot = fresh;
      else {
        check(
          JSON.stringify(fresh) === JSON.stringify(snapshot),
          "Inputs changed. Return to draft and recalculate.",
          409,
        );
        check(
          !fresh.attendance.issues.length,
          "Resolve attendance conflicts before review.",
        );
        if (action === "submit" && fresh.attendance.missing.length)
          check(
            b.ack === true && note.length >= 3,
            "Review missing days and explain why they remain payable.",
          );
        if(action==='approve'&&fresh.incentives?.length)update.incentiveClaims=fresh.incentives.map(x=>x.id)
        if (action === "approve" && fresh.ot.length)
          update.claims = fresh.ot.map((x) => x.id);
      }
    }
    if (action === "pay")
      update.payment = { reference: note, at: new Date(), actor };
    const audit = event(actor, action, note);
    if (action === "submit") audit.missingAcknowledged = b.ack === true;
    if (action === "revise")
      audit.previous = {
        net: snapshot.net,
        adjustment: snapshot.adjustment,
        absences: snapshot.absences,
      };
    await m.payroll_runs.updateOne(
      { id: r.id, version: r.version },
      { $set: update, $push: { audit }, $inc: { version: 1 } },
      { session },
    );
  },
);
