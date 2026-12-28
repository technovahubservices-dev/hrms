import test from "node:test";
import assert from "node:assert/strict";
import {
  calculate,
  structure,
  defaults,
  money,
  round,
  validatePolicy,
} from "../services/payroll.js";
import { permittedRuns, permissions, transition } from "../payroll.js";
import { shiftSnapshot } from "../services/overtime.js";
import { reports } from "../services/payrollFiles.js";
const wage = (values = { Basic: "22000" }, opts = {}) => ({
  id: "s",
  ...structure({
    effective: "2026-10-01",
    mode: "monthly",
    values,
    eligible: true,
    ...opts,
  }),
});
const base = {
  person: { id: "qa", name: "Synthetic QA", joinDate: "2020-01-01" },
  period: "2026-10",
  calendar: { weekly_off_days: [0, 6], holidays: [] },
  structures: [wage()],
  policy: { ...defaults, rate: "120" },
  sessions: [],
  overtime: [],
  leaves: [],
};
const calc = (params = {}) => calculate({ ...base, ...params });
const leave = (type, date) => ({
  type,
  status: "approved",
  from_date: date,
  to_date: date,
});
const day = "2026-10-01";
const shift = shiftSnapshot(
  {
    id: "day",
    name: "General",
    startTime: "09:00",
    endTime: "18:00",
    standardMinutes: 480,
    breakMinutes: 30,
    overtimeAfter: "standard",
  },
  day,
);
const session = {
  work_date: day,
  check_in: day + "T09:00:00+05:30",
  check_out: day + "T19:00:00+05:30",
  shift_snapshot: shift,
};
const ot = {
  id: "ot-1",
  work_date: day,
  approval_status: "approved",
  overtime_ms: 5400000,
};
const working = { sessions: [session], overtime: [ot] };
test("exact paise and half-up rounding", () => {
  assert.equal(money("100.05"), 10005);
  assert.equal(round(5, 2), 3);
  assert.throws(() => money("3.456"));
  assert.throws(() => money("-1"));
});
test("structure requires explicit statutory authorization and separates employer cost", () => {
  assert.throws(() => wage({ Basic: "100", PF: "1" }));
  const p = calc({
    structures: [
      wage(
        { Basic: "100", PF: "1", "Employer PF": "2", Bonus: "5" },
        { confirmed: true },
      ),
    ],
  });
  assert.deepEqual([p.gross, p.net, p.cost], [10500, 10400, 10700]);
});
test("effective revisions split by working days, preserve prior snapshot", () => {
  const original = calc(),
    newer = wage({ Basic: "44000" }, { effective: "2026-10-16" });
  const revised = calc({ structures: [{ ...newer, id: "s2" }, wage()] });
  assert.equal(revised.gross, 3300000);
  assert.equal(original.gross, 2200000);
});
test("missing dates remain payable and only explicitly confirmed absence affects pay", () => {
  assert.equal(calc().attendance.missing.length, 22);
  assert.equal(calc().net, 2200000);
  assert.equal(calc({ absences: [day] }).net, 2100000);
  assert.throws(() => calc({ absences: ["2026-10-03"] }));
});
test("paid and unpaid leave, holidays, daily wages", () => {
  const s = calc({
    leaves: [leave("annual", day), leave("unpaid", "2026-10-02")],
    structures: [wage({ Basic: 100 }, { mode: "daily" })],
    calendar: { weekly_off_days: [0, 6], holidays: ["2026-10-05"] },
  });
  assert.deepEqual(
    [
      s.attendance.paidLeave,
      s.attendance.unpaidLeave,
      s.attendance.holidays,
      s.attendance.weeklyOff,
      s.net,
    ],
    [1, 1, 1, 9, 200000],
  );
});
test("calendar divisor prorates approved unpaid leave", () =>
  assert.equal(
    calc({
      policy: { ...defaults, basis: "calendar" },
      leaves: [leave("unpaid", day)],
    }).total,
    70968,
  ));
test("approved overtime reuses attendance duration and applies correct rate priority", () => {
  assert.equal(calc(working).earned.Overtime, 18000);
  const policy = { ...defaults, rule: "multiplier", multiplier: "2" };
  assert.equal(calc({ ...working, policy }).earned.Overtime, 37500);
  policy.shiftRates = { day: "150" };
  assert.equal(calc({ ...working, policy }).earned.Overtime, 22500);
  assert.equal(
    calc({ ...working, policy, structures: [wage(undefined, { rate: "200" })] })
      .earned.Overtime,
    30000,
  );
});
test("non-approved or ineligible overtime excluded and stale approvals blocked", () => {
  for (const approval_status of ["pending", "rejected"])
    assert.equal(
      calc({ ...working, overtime: [{ ...ot, approval_status }] }).ot.length,
      0,
    );
  assert.equal(
    calc({ ...working, structures: [wage(undefined, { eligible: false })] }).ot
      .length,
    0,
  );
  assert.throws(() =>
    calc({ ...working, overtime: [{ ...ot, overtime_ms: 500 }] }),
  );
});
test("incomplete attendance requires resolution", () =>
  assert.ok(
    calc({ sessions: [{ ...session, check_out: null }] }).attendance.issues
      .length,
  ));
test("approval separation, rejection, payment and final locks", () => {
  const r = { status: "review", preparers: ["qa"] };
  assert.throws(() => transition(r, "approve", "qa", true));
  assert.equal(transition(r, "approve", "other", true)[0], "approved");
  assert.equal(transition(r, "reject", "qa", true)[0], "draft");
  for (const status of ["approved", "paid"])
    assert.throws(() => transition({ status }, "revise", "qa", false));
  assert.throws(() => transition({ status: "paid" }, "pay", "qa", false));
});
test("approved salary correction is carried to a separate period without rewriting original", () => {
  const before = calc();
  for (const credit of [true, false])
    assert.equal(
      calc({ adjustment: { original: "previous", amount: 101, credit } }).net,
      before.net + (credit ? 101 : -101),
    );
  assert.equal(before.net, 2200000);
});
test("managers and employees only receive finalized own payslips", () => {
  for (const role of ["employee", "manager"]) {
    const user = { id: "qa", role },
      access = permissions(user, defaults);
    const rows = ["draft", "review", "approved", "paid"].map((status) => ({
      status,
      snapshot: calc(),
      employeeId: "qa",
    }));
    const result = permittedRuns(
      [...rows, { ...rows[2], employeeId: "other" }],
      user,
      access,
    );
    assert.equal(result.length, 2);
    assert.equal(result[0].snapshot.policy, undefined);
  }
});
test("reports include gross, deductions, overtime and department totals", () => {
  const s = calc(working),
    r = reports(
      [{ snapshot: s, employeeId: "qa", status: "paid", period: base.period }],
      [],
      {},
    );
  assert.equal(r.Overtime[1].at(-1), "180.00");
  assert.equal(r.Departments[1][3], 1);
});
test("settings reject invalid hours and unsupported permissions", () => {
  validatePolicy(defaults);
  assert.throws(() => validatePolicy({ ...defaults, hours: "0" }));
  assert.throws(() =>
    validatePolicy({ ...defaults, grants: { qa: ["admin"] } }),
  );
});
