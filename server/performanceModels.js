import mongoose from "mongoose";
const { Schema } = mongoose;
const str = { type: String, required: true };
const base = {
  id: str,
  version: { type: Number, min: 1, required: true },
  createdAt: { type: Date, required: true },
  createdBy: str,
  audit: { type: [Schema.Types.Mixed], default: [] },
};
const employment = {
  employeeId: str,
  employee: String,
  department: String,
  manager: String,
  designation: String,
  employeeCategory: String,
};
const schema = (extra) =>
  new Schema(
    { ...base, ...extra },
    { versionKey: false, id: false, strict: false, minimize: false },
  );
export const performanceSchemas = {
  goals: schema({
    ...employment,
    cycleId: str,
    name: str,
    key: str,
    status: str,
    weight: { type: Number, min: 0.01, max: 100, required: true },
    target: { type: Number, required: true },
    unit: str,
    method: str,
    due: str,
    result: { type: Schema.Types.Mixed, required: true },
  }),
  performance_cycles: schema({
    name: str,
    start: str,
    end: str,
    eligible: [String],
    status: str,
    policy: Schema.Types.Mixed,
  }),
  performance_library: schema({
    name: str,
    kind: { type: String, enum: ["template", "kpi"], required: true },
    unit: str,
    method: str,
    active: Boolean,
  }),
  performance_incentives: schema({
    employeeId: str,
    reviewId: str,
    period: str,
    status: { type: String, enum: ["pending", "approved", "rejected"] },
    recommended: { type: Number, min: 1 },
  }),
  development_plans: schema({
    ...employment,
    skill: str,
    objective: str,
    progress: { type: Number, min: 0, max: 100 },
  }),
  performance_settings: new Schema(
    { id: str, version: Number, sequence: Number },
    { strict: false, versionKey: false, id: false, minimize: false },
  ),
};
export function performanceIndexes(m) {
  const indexes = Object.keys(performanceSchemas).map((k) =>
    m[k].collection.createIndex({ id: 1 }, { unique: true }),
  );
  return [
    ...indexes,
    m.goals.collection.createIndex(
      { employeeId: 1, cycleId: 1, key: 1 },
      { unique: true },
    ),
    m.goals.collection.createIndex({ status: 1, due: 1 }),
    m.performance_reviews.collection.createIndex(
      { employeeId: 1, cycleId: 1 },
      { unique: true, partialFilterExpression: { cycleId: { $exists: true } } },
    ),
    m.performance_incentives.collection.createIndex(
      { reviewId: 1, kind: 1 },
      { unique: true },
    ),
    m.performance_incentives.collection.createIndex({
      employeeId: 1,
      period: 1,
      status: 1,
    }),
    m.payroll_runs.collection.createIndex(
      { incentiveClaims: 1 },
      { unique: true, sparse: true },
    ),
    m.performance_library.collection.createIndex(
      { kind: 1, name: 1 },
      { unique: true, collation: { locale: "en", strength: 2 } },
    ),
    m.development_plans.collection.createIndex({ employeeId: 1, cycleId: 1 }),
  ];
}
