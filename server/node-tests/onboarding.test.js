import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import express from "express";
import mongoose from "mongoose";

// Set TEST_MONGOD to a local mongod executable. Never use the application URI.
const binary = process.env.TEST_MONGOD;
test(
  "saved onboarding survives reload through verification and one-time activation",
  {
    skip: !binary && "Set TEST_MONGOD for isolated replica-set integration",
    timeout: 60000,
  },
  async (t) => {
    const host = "127.0.0.1";
    const probe = createServer().listen(0, host);
    await once(probe, "listening");
    const { port } = probe.address();
    await new Promise((resolve) => probe.close(resolve));
    const dir = await mkdtemp(join(tmpdir(), "novora-test-"));
    const mongo = spawn(
      binary,
      [
        "--dbpath",
        dir,
        "--bind_ip",
        host,
        "--port",
        String(port),
        "--replSet",
        "qa",
      ],
      {
        windowsHide: true,
        stdio: "ignore",
      },
    );
    const exited = once(mongo, "exit");
    const url = "mongodb://" + host + ":" + port + "/synthetic";
    const client = new mongoose.mongo.MongoClient(
      url + "?directConnection=true",
      { serverSelectionTimeoutMS: 10000 },
    );
    t.after(async () => {
      await mongoose.disconnect();
      await client.close();
      mongo.kill();
      await exited;
      await rm(dir, { recursive: true, force: true });
    });
    await client.connect();
    assert.equal(mongo.exitCode, null);
    const admin = client.db("admin");
    assert.equal(
      (await admin.command({ getCmdLineOpts: 1 })).parsed.storage.dbPath,
      dir,
    );
    await admin.command({
      replSetInitiate: {
        _id: "qa",
        members: [{ _id: 0, host: host + ":" + port }],
      },
    });
    await mongoose.connect(url + "?replicaSet=qa");
    process.env.JWT_SECRET = "synthetic-test-only";
    const { models: m } = await import("../db.js");
    const { sign } = await import("../auth.js");
    const { default: router, activate } = await import("../people.js");
    const app = express();
    app.use(express.json());
    app.post("/activate", activate);
    app.use(router);
    const server = app.listen(0, host);
    await once(server, "listening");
    t.after(() => server.close());
    const hr = { id: "hr", role: "admin", status: "active" };
    const viewer = { id: "viewer", role: "employee", status: "active" };
    await m.employees.create([hr, viewer]);
    await m.people_settings.create({
      id: "access-viewer",
      rights: ["directory"],
    });
    await m.departments.create({ id: "dept", name: "QA" });
    async function request(
      path,
      body,
      status = 200,
      actor = hr,
      method = body ? "POST" : "GET",
    ) {
      const response = await fetch(
        "http://" + host + ":" + server.address().port + path,
        {
          method,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + sign(actor),
          },
          body: JSON.stringify(body),
        },
      );
      const data = await response.json();
      assert.equal(response.status, status, path + " " + data.error);
      return data;
    }
    const flow = (action, fields = {}, status, actor) =>
      request("/qa/workflow", { action, ...fields }, status, actor);
    const patch = (section, fields = {}) =>
      request("/qa", { section, ...fields }, 200, hr, "PATCH");
    await request("/", {
      id: "qa",
      first: "Synthetic",
      email: "qa@example.invalid",
      phone: "2025550101",
      joinDate: "2026-01-01",
    });
    const draft = await request("/qa");
    assert.equal(draft.phase, "draft");
    await patch("employment", {
      department_id: "dept",
      categoryId: "categories-0",
      typeId: "types-0",
      designationId: "designations-0",
      locationId: "locations-0",
    });
    await patch("personal");
    await patch("account", { role: "employee" });
    const tasks = draft.tasks.map((task) => ({
      ...task,
      done: true,
      due: "2026-01-02",
    }));
    await flow("save", { step: 8, owner: "unknown", tasks }, 422);
    const invalid = await flow(
      "save",
      { step: 8, tasks: [{ ...tasks[0], due: "2026-02-30" }] },
      422,
    );
    assert.equal(invalid.error, "Invalid deadline for " + tasks[0].label + ".");
    await flow("save", { step: 8, tasks });
    const saved = await request("/qa");
    assert.equal(saved.phase, "in_progress");
    assert.deepEqual(saved.tasks, tasks);
    assert.equal(saved.workflow.step, 8);
    assert.equal(saved.progress, 100);
    assert.ok(saved.completion < 100);
    assert.equal(saved.pending.length, 3);
    assert.match((await flow("submit", {}, 422)).error, /Offer letter/);
    await m.salary_structures.create({
      employeeId: "qa",
      effective: "2026-01-01",
    });
    await m.attendance_shifts.create({ id: "shift", active: true });
    await m.employee_shift_assignments.create({
      employee_id: "qa",
      shift_id: "shift",
    });
    await m.employee_documents.create({
      id: "doc",
      employeeId: "qa",
      category: "documents-1",
      name: "synthetic.pdf",
      type: "application/pdf",
      status: "uploaded",
      uploadedBy: "hr",
      uploadedAt: new Date(),
    });
    assert.deepEqual((await request("/qa")).pending, [
      "Verify Offer letter (uploaded)",
    ]);
    await request("/qa/files/doc", { status: "verified" }, 200, hr, "PATCH");
    const ready = await request("/qa");
    assert.equal(ready.completion, 100);
    assert.deepEqual(ready.pending, []);
    await flow("submit", {}, 403, viewer);
    await flow("submit");
    assert.equal((await request("/qa")).phase, "pending_verification");
    await m.people_settings.updateOne(
      { id: "access-viewer" },
      { $push: { rights: "onboard" } },
    );
    await flow("complete", {}, 403, viewer);
    await request("/qa/invite", {}, 422);
    await flow("complete");
    const completed = await request("/qa");
    assert.equal(completed.phase, "completed");
    assert.equal(completed.status, "active");
    assert.equal(completed.accountLocked, true);
    const { token } = await request("/qa/invite", {});
    const activation = { token, password: "Synthetic-only-123" };
    await request("/activate", activation);
    assert.equal((await request("/qa")).accountLocked, false);
    await request("/activate", activation, 403);
  },
);
