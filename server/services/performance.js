import { ok, text, date } from "./people.js";
import { indiaDate } from "./overtime.js";
export const methods = [
  "higher",
  "lower",
  "improvement",
  "milestone",
  "manual",
];
export const types = [
  "Monthly",
  "Quarterly",
  "Half-yearly",
  "Annual",
  "Probation",
  "Custom",
];
export const states = [
  "draft",
  "assigned",
  "acknowledged",
  "in_progress",
  "submitted",
  "under_review",
  "completed",
  "on_hold",
  "reopened",
  "cancelled",
];
export const settings = {
  version: 0,
  cap: 100,
  goalWeight: 70,
  competencyWeight: 30,
  reminderDays: 3,
  separate: false,
  attendance: false,
  grants: {},
  categories: [
    "Sales",
    "Marketing",
    "Software Development",
    "Customer Support",
    "Human Resources",
    "Finance",
    "Operations",
    "Productivity",
    "Quality",
    "Learning and Development",
    "Project Delivery",
    "Leadership",
  ].map((name, i) => ({ id: "cat-" + i, name, active: true })),
  goalTypes: [
    "Individual",
    "Department",
    "Company",
    "Project",
    "Probation",
    "Training",
    "Development",
  ],
  units: [
    "Number",
    "Percentage",
    "Currency",
    "Hours",
    "Days",
    "Rating",
    "Milestone",
    "Boolean",
  ],
  priorities: ["Low", "Normal", "High", "Critical"],
  frequencies: ["Weekly", "Monthly", "Quarterly", "Custom"],
  ratings: [
    "Needs Improvement",
    "Developing",
    "Meets Expectations",
    "Exceeds Expectations",
    "Outstanding",
  ].map((name, i) => ({ name, min: [0, 40, 60, 80, 90][i], description: "" })),
  competencies: [
    "Work quality",
    "Communication",
    "Teamwork",
    "Technical skills",
    "Problem solving",
    "Professional development",
  ].map((name, i) => ({ name, weight: i < 2 ? 20 : 15 })),
};
export const round = (v) => Math.round(v * 100) / 100;
export function number(v, min = 0, max = 1e10) {
  ok(
    (typeof v === "number" || (typeof v === "string" && v.trim())) &&
      Number.isFinite(+v) &&
      +v >= min &&
      +v <= max,
    "Enter a valid number from " + min + " to " + max + ".",
  );
  return +v;
}
export function list(v, min = 1) {
  ok(
    Array.isArray(v) && v.length >= min && v.length <= 200,
    "Check list entries.",
  );
  const result = v.map((x) => text(x, 120, true));
  ok(
    new Set(result.map((x) => x.toLowerCase())).size === result.length,
    "Remove duplicate entries.",
  );
  return result;
}
export const choice = (v, values) => {
  ok(values.includes(v), "Select a valid option.");
  return v;
};
export function scoring(p) {
  const goalWeight = number(p.goalWeight, 0, 100),
    competencyWeight = number(p.competencyWeight, 0, 100);
  ok(
    goalWeight + competencyWeight === 100,
    "Goal and competency weights must add to 100%.",
  );
  ok(
    Array.isArray(p.ratings) && Array.isArray(p.competencies),
    "Set the rating scale and competencies.",
  );
  list(p.ratings.map((x) => x.name));
  list(p.competencies.map((x) => x.name));
  const ratings = p.ratings.map((x) => ({
    name: text(x.name, 80, true),
    description: text(x.description, 300),
    min: number(x.min, 0, 100),
  }));
  ok(
    ratings[0].min === 0 &&
      ratings.every((x, i) => !i || x.min > ratings[i - 1].min),
    "Rating thresholds must start at 0 and increase without overlap.",
  );
  const competencies = p.competencies.map((x) => ({
    name: text(x.name, 80, true),
    weight: number(x.weight, 0, 100),
  }));
  checkWeights(competencies);
  return {
    cap: number(p.cap, 1, 500),
    goalWeight,
    competencyWeight,
    ratings,
    competencies,
    separate: p.separate === true,
    attendance: p.attendance === true,
  };
}
export function checkWeights(rows) {
  ok(
    rows.length > 0 &&
      rows.every((x) => round(x.weight) === x.weight) &&
      rows.reduce((n, x) => n + Math.round(x.weight * 100), 0) === 10000,
    "Weights must total exactly 100%.",
  );
}
export function policy(b, old) {
  const categories = b.categories;
  ok(
    Array.isArray(categories) &&
      old.categories.every((c) => categories.some((x) => x.id === c.id)),
    "Deactivate existing categories instead of removing them.",
  );
  list(categories.map((x) => x.name));
  list(categories.map((x) => x.id));
  const config = {
    ...scoring(b),
    categories: categories.map((x) => ({
      id: text(x.id, 60, true),
      name: text(x.name, 80, true),
      active: x.active === true,
    })),
    reminderDays: number(b.reminderDays, 1, 90),
    grants: {},
  };
  ok(Number.isInteger(config.reminderDays), "Use whole reminder days.");
  for (const k of ["goalTypes", "units", "priorities", "frequencies"])
    config[k] = list(b[k]);
  for (const [id, grants] of Object.entries(b.grants || {})) {
    ok(
      /^[\w-]+$/.test(id) && !Object.hasOwn(Object.prototype, id),
      "Unknown account.",
    );
    config.grants[id] = list(grants, 0).map((v) =>
      choice(v, ["hr", "finance", "recommend", "department", "templates"]),
    );
  }
  return config;
}
export function metric(b, p) {
  const method = choice(b.method, methods),
    unit = choice(b.unit, p.units),
    direction = choice(b.direction, ["higher", "lower"]);
  const signed =
    method === "improvement" && ["Number", "Currency"].includes(unit);
  const min = signed ? -1e10 : 0,
    max =
      unit === "Boolean"
        ? 1
        : unit === "Percentage" || method === "manual"
          ? 100
          : 1e10;
  const target = number(b.target, min, max),
    baseline = number(b.baseline, min, max);
  if (method === "improvement")
    ok(
      direction === "higher" ? target > baseline : target < baseline,
      "Improvement requires distinct baseline and target in the selected direction.",
    );
  else if (method === "higher" || method === "lower")
    ok(
      target > 0 && direction === method,
      "Use a positive ratio target and matching direction.",
    );
  if (unit === "Boolean")
    ok(
      method === "higher" && target === 1 && [0, 1].includes(baseline),
      "Boolean requires target 1 and higher direction.",
    );
  ok(
    (method === "milestone") === (unit === "Milestone"),
    "Select Milestone as both the method and unit.",
  );
  if (method === "manual")
    ok(
      ["Rating", "Percentage"].includes(unit) && target === 100,
      "Manual assessments use Rating or Percentage with a 100-point target.",
    );
  if (method === "milestone")
    ok(
      Number.isInteger(target) && target >= 1 && baseline === 0,
      "Use the milestone count and baseline zero.",
    );
  return { method, unit, direction, baseline, target };
}
export function achievement(g, value, done = [], cap = 100) {
  let actual = number(
    value,
    g.method === "improvement" && ["Number", "Currency"].includes(g.unit)
      ? -1e10
      : 0,
    g.unit === "Percentage" || g.method === "manual" ? 100 : 1e10,
  );
  if (g.unit === "Boolean")
    ok([0, 1].includes(actual), "Boolean achievements are 0 or 1.");
  let raw;
  if (g.method === "milestone") {
    const completed = list(done, 0);
    ok(
      g.milestones.length === g.target &&
        completed.every((x) => g.milestones.includes(x)),
      "Unknown milestone or incorrect target count.",
    );
    actual = completed.length;
    raw = (100 * actual) / g.target;
  } else if (g.method === "manual") raw = actual;
  else if (g.method === "improvement")
    raw = (100 * (actual - g.baseline)) / (g.target - g.baseline);
  else {
    ok(g.target > 0, "Ratio targets must be positive.");
    raw =
      g.method === "lower"
        ? actual === 0
          ? null
          : (100 * g.target) / actual
        : (100 * actual) / g.target;
  }
  ok(
    raw === null || (Number.isFinite(raw) && Math.abs(raw) < 1e13),
    "Check measurement range.",
  );
  const score = round(Math.min(cap, Math.max(0, raw ?? cap)));
  return {
    actual,
    raw: raw === null ? null : round(raw),
    score,
    weighted: round((score * g.weight) / 100),
  };
}
export function appraisal(goals, marks, p) {
  const included = goals.filter((g) => g.status !== "cancelled");
  if (p.goalWeight) checkWeights(included);
  ok(
    included.every((g) => g.status === "completed"),
    "Complete all included goals first.",
  );
  const goalScore = round(
    included.reduce((n, g) => n + (g.result.score * g.weight) / 100, 0),
  );
  ok(
    Array.isArray(marks) && marks.length === p.competencies.length,
    "Score every competency.",
  );
  const competencyScore = round(
    p.competencies.reduce(
      (n, c, i) => n + (number(marks[i], 0, 100) * c.weight) / 100,
      0,
    ),
  );
  const score = round(
    (goalScore * p.goalWeight + competencyScore * p.competencyWeight) / 100,
  );
  const rating = p.ratings.filter((r) => r.min <= score).at(-1);
  return {
    goalScore,
    competencyScore,
    score,
    rating: rating.name,
    description: rating.description,
  };
}
export function parentCheck(id, parent, rows) {
  const seen = new Set([id]);
  while (parent) {
    ok(!seen.has(parent), "Circular goal relationship.");
    seen.add(parent);
    const row = rows.find((g) => g.id === parent);
    ok(row, "Parent not available.");
    parent = row.parentId;
  }
}
export const overdue = (g, today = indiaDate()) =>
  !["completed", "cancelled"].includes(g.status) && g.due < today;
export function deadlines(b) {
  const d = {};
  for (const key of [
    "start",
    "end",
    "goalDeadline",
    "selfDeadline",
    "managerDeadline",
    "hrDeadline",
  ])
    d[key] = date(b[key], true);
  ok(
    d.start <= d.end &&
      d.start <= d.goalDeadline &&
      d.goalDeadline <= d.selfDeadline &&
      d.selfDeadline <= d.managerDeadline &&
      d.managerDeadline <= d.hrDeadline,
    "Check cycle dates and deadline order.",
  );
  return d;
}
export function transition(status, action, worker, reviewer) {
  const rules = {
    assign: ["draft", "assigned", reviewer],
    ack: ["assigned", "acknowledged", worker],
    start: ["acknowledged reopened", "in_progress", worker],
    submit: ["in_progress", "submitted", worker],
    review: ["submitted", "under_review", reviewer],
    complete: ["under_review", "completed", reviewer],
    reject: ["submitted under_review", "reopened", reviewer],
    reopen: ["completed on_hold cancelled", "reopened", reviewer],
    hold: ["assigned acknowledged in_progress reopened", "on_hold", reviewer],
    cancel: [
      "draft assigned acknowledged in_progress submitted under_review on_hold reopened",
      "cancelled",
      reviewer,
    ],
  };
  const rule = Object.hasOwn(rules, action) && rules[action];
  ok(rule && rule[2], "Goal action is restricted.", 403);
  ok(rule[0].split(" ").includes(status), "Invalid goal transition.", 409);
  return rule[1];
}
