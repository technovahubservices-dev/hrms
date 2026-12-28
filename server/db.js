import {performanceSchemas,performanceIndexes} from './performanceModels.js';
import mongoose from "mongoose";
import dotenv from "dotenv";
dotenv.config();

export const COLLECTION_NAMES = [
  ...Object.keys(performanceSchemas),
  "people_settings",
  "employee_history",
  "employee_documents",
  "salary_structures",
  "payroll_settings",
  "departments",
  "employees",
  "leave_requests",
  "attendance",
  "payroll_runs",
  "performance_reviews",
  "clients",
  "invoices",
  "expenses",
  "activity_log",
  "notifications",
  "attendance_permissions",
  "attendance_shifts",
  "employee_shift_assignments",
  "face_templates",
  "face_verification_sessions",
  "attendance_sessions",
  "overtime_workdays",
  "attendance_corrections",
  "attendance_audit_logs",
  "attendance_policies",
];

const schema = new mongoose.Schema(
  {},
  { strict: false, versionKey: false, minimize: false, id: false },
);
// New records use explicit schemas. Existing business records retain their flexible shape.
const requiredString = { type: String, required: true };
const options = {
  versionKey: false,
  id: false,
  strict: "throw",
  strictQuery: false,
};
const peopleSchemas = {
  employee_documents: new mongoose.Schema(
    {
      id: requiredString,
      employeeId: requiredString,
      category: requiredString,
      name: { ...requiredString, maxlength: 100 },
      type: {
        ...requiredString,
        enum: ["application/pdf", "image/jpeg", "image/png"],
      },
      status: {
        ...requiredString,
        enum: ["uploaded", "under_review", "verified", "rejected"],
      },
      uploadedBy: requiredString,
      uploadedAt: { type: Date, required: true },
      expiry: String,
      verifiedBy: String,
      reviewedAt: Date,
      replaces: String,
      replacedBy: String,
    },
    options,
  ),
  employee_history: new mongoose.Schema(
    {
      id: requiredString,
      employeeId: String,
      actor: requiredString,
      action: requiredString,
      at: { type: Date, required: true },
      effective: String,
      reason: String,
      before: mongoose.Schema.Types.Mixed,
      after: mongoose.Schema.Types.Mixed,
      step: Number,
      completed: { type: [String], default: undefined },
      rights: { type: [String], default: undefined },
      kind: String,
      option: String,
      previous: String,
      active: Boolean,
      name: String,
      file: String,
    },
    options,
  ),
  people_settings: new mongoose.Schema(
    {
      id: requiredString,
      employeeId: String,
      key: String,
      revision: Number,
      rights: { type: [String], default: undefined },
      kind: {
        type: String,
        enum: [
          "designations",
          "locations",
          "categories",
          "types",
          "documents",
          "templates",
        ],
      },
      active: Boolean,
      required: Boolean,
      name: { type: String, maxlength: 80 },
    },
    options,
  ),
};
export const models = Object.fromEntries(
  COLLECTION_NAMES.map((name) => [
    name,
    mongoose.models[`Novora_${name}`] ||
      mongoose.model(`Novora_${name}`, performanceSchemas[name] || peopleSchemas[name] || schema, name),
  ]),
);

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured in server/.env");
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("MONGODB_URI is invalid.");
  }
  const database = decodeURIComponent(
    parsed.pathname.replace(/^\//, "").split("/")[0] || "",
  );
  if (database !== "hrms")
    throw new Error(
      "Refusing database operation: MONGODB_URI must select the hrms database.",
    );
  // These flexible schemas have no declared paths. Stripping unknown keys would erase all query filters.
  mongoose.set("strictQuery", false);
  await mongoose.connect(uri, {
    dbName: "hrms",
    serverSelectionTimeoutMS: 12000,
    autoIndex: false,
  });
  if (mongoose.connection.name !== "hrms") {
    await mongoose.disconnect();
    throw new Error("Connected database identity did not match hrms.");
  }
  return mongoose.connection;
}

export async function ensureCollectionsAndIndexes() {
  if (mongoose.connection.name !== "hrms")
    throw new Error("Refusing schema setup outside hrms.");
  const existing = new Set(
    (
      await mongoose.connection.db
        .listCollections({}, { nameOnly: true })
        .toArray()
    ).map((x) => x.name),
  );
  for (const name of COLLECTION_NAMES)
    if (!existing.has(name))
      await mongoose.connection.db.createCollection(name);
  await Promise.all([
    ...performanceIndexes(models),
    ...["employee_documents", "employee_history", "people_settings"].map((k) =>
      models[k].collection.createIndex({ id: 1 }, { unique: true }),
    ),
    models.people_settings.collection.createIndex(
      { key: 1 },
      { unique: true, sparse: true },
    ),
    models.employee_documents.collection.createIndex({
      employeeId: 1,
      uploadedAt: -1,
    }),
    models.employee_history.collection.createIndex({ employeeId: 1, at: -1 }),
    models.employees.collection.createIndex(
      { activationHash: 1 },
      {
        partialFilterExpression: { activationHash: { $type: "string" } },
        unique: true,
      },
    ),
    models.employees.collection.createIndex({ manager_id: 1, status: 1 }),
    models.employees.collection.createIndex(
      { id: 1 },
      {
        name: "employee_id_folded",
        collation: { locale: "en", strength: 2 },
        unique: true,
      },
    ),
    models.employees.collection.createIndex(
      { email: 1 },
      {
        name: "employee_email_folded",
        collation: { locale: "en", strength: 2 },
        unique: true,
      },
    ),
    models.salary_structures.collection.createIndex({
      employeeId: 1,
      effective: -1,
      createdAt: -1,
    }),
    models.salary_structures.collection.createIndex(
      { id: 1 },
      { unique: true },
    ),
    models.payroll_settings.collection.createIndex(
      { version: 1 },
      { unique: true },
    ),
    models.payroll_runs.collection.createIndex(
      { employeeId: 1, period: 1 },
      {
        unique: true,
        partialFilterExpression: { employeeId: { $exists: true } },
      },
    ),
    models.payroll_runs.collection.createIndex(
      { claims: 1 },
      { unique: true, sparse: true },
    ),
    models.employees.collection.createIndex(
      { id: 1 },
      { unique: true, name: "employee_id_unique" },
    ),
    models.employees.collection.createIndex(
      { email: 1 },
      { unique: true, name: "employee_email_unique" },
    ),
    models.departments.collection.createIndex({ id: 1 }, { unique: true }),
    ...[
      "leave_requests",
      "attendance",
      "payroll_runs",
      "performance_reviews",
      "clients",
      "invoices",
      "expenses",
      "activity_log",
      "notifications",
    ].map((n) => models[n].collection.createIndex({ id: 1 }, { unique: true })),
    models.attendance_permissions.collection.createIndex(
      { employee_id: 1, permission: 1 },
      { unique: true },
    ),
    models.attendance_shifts.collection.createIndex(
      { id: 1 },
      { unique: true },
    ),
    models.employee_shift_assignments.collection.createIndex(
      { employee_id: 1 },
      { unique: true },
    ),
    models.face_templates.collection.createIndex(
      { employee_id: 1 },
      { unique: true },
    ),
    models.face_verification_sessions.collection.createIndex(
      { token_hash: 1 },
      { unique: true },
    ),
    models.face_verification_sessions.collection.createIndex(
      { expires_at: 1 },
      { expireAfterSeconds: 86400 },
    ),
    models.attendance_sessions.collection.createIndex(
      { id: 1 },
      { unique: true },
    ),
    models.attendance_sessions.collection.createIndex(
      { employee_id: 1 },
      {
        unique: true,
        partialFilterExpression: { check_out: null },
        name: "one_open_session_per_employee",
      },
    ),
    models.attendance_sessions.collection.createIndex({
      employee_id: 1,
      check_out: 1,
    }),
    models.attendance_sessions.collection.createIndex({
      employee_id: 1,
      work_date: 1,
      check_in: 1,
    }),
    models.overtime_workdays.collection.createIndex(
      { employee_id: 1, work_date: 1 },
      { unique: true },
    ),
    models.attendance_corrections.collection.createIndex(
      { id: 1 },
      { unique: true },
    ),
    models.attendance_audit_logs.collection.createIndex({ created_at: -1 }),
    models.attendance_policies.collection.createIndex(
      { id: 1 },
      { unique: true },
    ),
  ]);
}

export const closeDatabase = () => mongoose.disconnect();
