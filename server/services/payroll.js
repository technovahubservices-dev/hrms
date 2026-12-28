import { summarizeDay, validDate } from "./overtime.js";
export function check(ok, message, status = 422) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
export function money(value = "0") {
  check(
    typeof value === "number" || typeof value === "string",
    "Invalid amount.",
  );
  const s = String(value === "" ? "0" : value);
  check(
    /^\d{1,9}(\.\d{1,2})?$/.test(s),
    "Use non-negative amounts with up to two decimals.",
  );
  const [whole, fraction = ""] = s.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function round(n, d) {
  check(d > 0, "Missing pay divisor.");
  const result = Number((BigInt(n) * 2n + BigInt(d)) / (2n * BigInt(d)));
  check(Number.isSafeInteger(result), "Amount exceeds safe limits.");
  return result;
}
export const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
export const defaults = {
  company: "Novora",
  address: "Local synthetic payroll • India",
  basis: "working",
  rule: "fixed",
  rate: "0",
  multiplier: "1",
  hours: "8",
  shiftRates: {},
  separate: false,
  grants: {},
  version: 0,
};
export const earnings = [
  "Basic",
  "HRA",
  "Dearness allowance",
  "Travel allowance",
  "Medical allowance",
  "Special allowance",
  "Other earnings",
  "Bonus",
  "Incentives",
];
export const deductions = [
  "PF",
  "ESI",
  "Professional tax",
  "TDS",
  "Advance recovery",
  "Loan recovery",
  "Other deduction",
];
export const employer = ["Employer PF", "Employer ESI", "Other contribution"];
export const rights = [
  "structure",
  "generate",
  "review",
  "approve",
  "pay",
  "slips",
  "reports",
];
export function validatePolicy(p) {
  check(
    typeof p.company === "string" &&
      p.company.trim() &&
      p.company.length <= 65 &&
      typeof p.address === "string" &&
      p.address.length <= 110,
    "Enter company details.",
  );
  check(
    ["working", "calendar"].includes(p.basis) &&
      ["fixed", "multiplier"].includes(p.rule) &&
      typeof p.separate === "boolean",
    "Invalid payroll policy.",
  );
  check(
    money(p.hours) > 0 && money(p.hours) <= 2400 && money(p.multiplier) <= 1000,
    "Check hours and multiplier.",
  );
  money(p.rate);
  check(
    [p.grants, p.shiftRates].every(
      (x) => x && typeof x === "object" && !Array.isArray(x),
    ),
    "Invalid settings.",
  );
  for (const [key, v] of Object.entries(p.shiftRates)) {
    check(/^[\w-]+$/.test(key), "Invalid shift");
    money(v);
  }
  for (const [id, list] of Object.entries(p.grants))
    check(
      /^[\w-]+$/.test(id) &&
        Array.isArray(list) &&
        list.every((x) => rights.includes(x)),
      "Invalid payroll grant.",
    );
}
export function structure(b) {
  check(
    validDate(b.effective) && ["daily", "monthly"].includes(b.mode),
    "Choose an effective date and wage type.",
  );
  const read = (keys) =>
    Object.fromEntries(keys.map((k) => [k, money(b.values?.[k])]));
  const wages = read(earnings),
    withheld = read(deductions),
    contributions = read(employer);
  check(sum(wages) > 0, "Enter positive earnings.");
  check(
    ![...deductions.slice(0, 4), ...employer.slice(0, 2)].some((k) =>
      money(b.values?.[k]),
    ) || b.confirmed === true,
    "Confirm HR/finance authorization for statutory amounts.",
  );
  return {
    effective: b.effective,
    mode: b.mode,
    wages,
    withheld,
    contributions,
    confirmed: b.confirmed === true,
    eligible: b.eligible === true,
    rate: b.rate === "" || b.rate == null ? null : money(b.rate),
    ctc: money(b.ctc),
    other: String(b.other || "Other earnings").slice(0, 60),
    gross: sum(wages),
  };
}
export function dates(period) {
  check(
    typeof period === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(period),
    "Choose a payroll month.",
  );
  const count = new Date(
    Date.UTC(+period.slice(0, 4), +period.slice(-2), 0),
  ).getUTCDate();
  return Array.from(
    { length: count },
    (_, i) => period + "-" + String(i + 1).padStart(2, "0"),
  );
}
export function calculate({
  period,
  person,
  structures,
  policy,
  calendar,
  sessions,
  corrections = [],
  leaves,
  overtime,
  incentives=[],
  assignment,
  absences = [],
  adjustment = null,
}) {
  const days = dates(period),
    work = (d) =>
      !calendar.holidays.includes(d) &&
      !calendar.weekly_off_days.includes(new Date(d).getUTCDay());
  const scheduled = days.filter(work).length;
  check(
    scheduled > 0 || policy.basis === "calendar",
    "No scheduled working days. Review the calendar.",
  );
  const a = {
    calendar: days.length,
    scheduled,
    present: 0,
    absent: 0,
    paidLeave: 0,
    unpaidLeave: 0,
    holidays: 0,
    weeklyOff: 0,
    payable: 0,
    regularMs: 0,
    overtimeMs: 0,
    missing: [],
    issues: corrections.length ? ["Pending attendance correction"] : [],
    assignment,
  };
  const segments = new Map(),
    ot = [],
    earned = {},
    deducted = {},
    company = {};
  const add = (obj, key, n) => {
    obj[key] = (obj[key] || 0) + n;
    check(Number.isSafeInteger(obj[key]), "Invalid total.");
  };
  const used = new Set();
  for (const day of days) {
    if (calendar.holidays.includes(day)) a.holidays++;
    else if (!work(day)) a.weeklyOff++;
    if (day < person.joinDate) continue;
    const s = structures.find((x) => x.effective <= day);
    check(s, person.name + " needs a salary structure effective by " + day);
    const divisor =
      s.mode === "daily"
        ? 1
        : policy.basis === "working"
          ? scheduled
          : days.length;
    const count =
      work(day) || (s.mode === "monthly" && policy.basis === "calendar");
    if (!segments.has(s.id))
      segments.set(s.id, {
        structure: s,
        days: 0,
        unpaid: 0,
        absent: 0,
        divisor,
      });
    const seg = segments.get(s.id);
    if (count) {
      seg.days++;
      a.payable++;
    }
    const rows = sessions.filter((x) => x.work_date === day);
    const leave = leaves.filter(
      (l) => l.status === "approved" && l.from_date <= day && l.to_date >= day,
    );
    if (leave.length > 1 || (leave.length && rows.length))
      a.issues.push(day + " conflicting leave");
    if (rows.length) {
      const summary = summarizeDay(rows);
      if (!["calculated", "not_required"].includes(summary.status))
        a.issues.push(day + " " + summary.status);
      else {
        a.present++;
        a.regularMs += summary.regularMs;
      }
      const entry = overtime.find(
        (o) => o.work_date === day && o.approval_status === "approved",
      );
      if (entry && s.eligible) {
        check(
          entry.overtime_ms === summary.overtimeMs && entry.overtime_ms > 0,
          "Resolve stale overtime for " + day,
        );
        const shiftId = summary.shift.id;
        const rate =
          s.rate ??
          (policy.shiftRates[shiftId] !== undefined &&
          policy.shiftRates[shiftId] !== ""
            ? money(policy.shiftRates[shiftId])
            : policy.rule === "fixed"
              ? money(policy.rate)
              : round(
                  BigInt(s.gross) * BigInt(money(policy.multiplier)),
                  divisor * money(policy.hours),
                ));
        check(rate > 0, "Set a positive overtime rate for " + person.name);
        check(entry.id && !used.has(entry.id), "Duplicate overtime record.");
        used.add(entry.id);
        const amount = round(BigInt(rate) * BigInt(entry.overtime_ms), 3600000);
        ot.push({
          id: entry.id,
          day,
          shiftId,
          rate,
          ms: entry.overtime_ms,
          amount,
          approvedBy: entry.approved_by,
          approvedAt: entry.approved_at,
        });
        a.overtimeMs += entry.overtime_ms;
        add(earned, "Overtime", amount);
      }
    } else if (work(day)) {
      if (leave.length) {
        if (leave[0].type === "unpaid") {
          a.unpaidLeave++;
          seg.unpaid++;
          a.payable--;
        } else a.paidLeave++;
      } else if (absences.includes(day)) {
        a.absent++;
        seg.absent++;
        a.payable--;
      } else a.missing.push(day);
    }
  }
  check(segments.size, "Employee joined after this month.");
  check(
    a.absent === absences.length,
    "Only missing scheduled dates may be confirmed absent.",
  );
  for (const entry of overtime)
    if (
      entry.approval_status === "approved" &&
      !sessions.some((x) => x.work_date === entry.work_date)
    )
      a.issues.push(entry.work_date + " unmatched overtime");
  const breakdown = [...segments.values()];
  for (const { structure: s, days: n, unpaid, absent, divisor } of breakdown) {
    if (!n) continue;
    for (const [key, value] of Object.entries(s.wages))
      add(earned, key, round(value * n, divisor));
    add(deducted, "Unpaid leave", round(s.gross * unpaid, divisor));
    add(deducted, "Confirmed absence", round(s.gross * absent, divisor));
  }
  const last = breakdown.at(-1).structure;
  Object.assign(deducted, last.withheld);
  Object.assign(company, last.contributions);
  if (adjustment)
    add(
      adjustment.credit ? earned : deducted,
      "Prior period adjustment",
      adjustment.amount,
    );
  const claims=new Set()
  for(const item of incentives){
   check(item.id&&!claims.has(item.id)&&['Performance bonus','KPI incentive'].includes(item.kind)&&Number.isSafeInteger(item.amount)&&item.amount>0,'Invalid or duplicate approved incentive.')
   claims.add(item.id);add(earned,item.kind,item.amount)
  }
  const gross = sum(earned),
    total = sum(deducted),
    net = gross - total;
  check(
    net >= 0 && Number.isSafeInteger(gross) && Number.isSafeInteger(total),
    "Check deductions or amount limits for " + person.name,
  );
  return {
    person,
    period,
    attendance: a,
    breakdown,
    ot,
    earned,
    deducted,
    company,
    gross,
    total,
    net,
    cost:
      gross +
      sum(company) -
      (deducted["Unpaid leave"] || 0) -
      (deducted["Confirmed absence"] || 0) -
      (deducted["Prior period adjustment"] || 0),
    ...(incentives.length?{incentives}:{}),
    adjustment,
    absences,
    policy,
    calendar,
  };
}
