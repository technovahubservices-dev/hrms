import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Target,
  Download,
  RefreshCw,
  Plus,
  ChevronRight,
  CheckCircle2,
} from "lucide-react";
import { Card, PageHeader, Progress, EmptyState } from "../components/ui";
import { req, getToken, apiConfigured } from "../lib/api";

const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3",
  row = "flex flex-wrap items-center gap-3",
  muted = "text-sm text-slate-500 dark:text-slate-400",
  heading = "mb-3 text-base font-bold";
const label = (x = "") =>
  String(x)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
const names = (a) => a.map((x) => [x, label(x)]);
const options = (a) => a.map((x) => [x.id, x.name]);
const find = (list, id) => list.find((x) => x.id === id)?.name || "—";
const average = (a, k) =>
  a.length
    ? (a.reduce((n, v) => n + k(v), 0) / a.length).toFixed(1) + "%"
    : "—";
const pretty = (v) => (v == null ? "Zero actual · capped" : v + "%");
const active = (x) => !["draft", "cancelled", "completed"].includes(x.status);
const finished = (r) => ["legacy", "final", "acknowledged"].includes(r.status);
const methods = [
  ["higher", "Higher is better"],
  ["lower", "Lower is better"],
  ["improvement", "Baseline to target"],
  ["milestone", "Milestone completion"],
  ["manual", "Manual assessment"],
];
const statuses = [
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
  "overdue",
];
const reports = [
  "Employees",
  "Departments",
  "Company",
  "KPIs",
  "Overdue",
  "Completed",
  "Appraisals",
  "Cycles",
  "Development",
  "Incentives",
];
const tabs = [
  "Overview",
  "Goal Setting",
  "My Goals",
  "KPI Management",
  "Performance Reviews",
  "Review Cycles",
  "Reports",
  "Performance Settings",
];
const api = "/api/performance";
const base = `${import.meta.env.VITE_API_URL?.replace(/\/$/, "") || ""}${api}`;
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
async function file(path, name, file = null) {
  const r = await fetch(base + path, {
    headers: {
      Authorization: "Bearer " + getToken(),
      ...(file ? { "content-type": file.type } : {}),
    },
    method: file ? "POST" : "GET",
    body: file || undefined,
  });
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).error || "File unavailable.",
    );
  if (file) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await r.blob());
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function Field({
  name,
  value,
  set,
  kind = "text",
  hint = "",
  disabled = false,
}) {
  const props = {
    className: "input mt-1",
    value: value ?? "",
    disabled,
    onChange: (e) => set(e.target.value),
  };
  return (
    <label className="block min-w-0 text-xs font-semibold text-slate-600 dark:text-slate-300">
      {name}
      {Array.isArray(kind) ? (
        <select {...props}>
          <option value="">{hint || "Select"}</option>
          {kind.map(([id, v]) => (
            <option key={id} value={id}>
              {v}
            </option>
          ))}
        </select>
      ) : kind === "area" ? (
        <textarea {...props} rows={3} />
      ) : (
        <input
          type={kind}
          step={kind === "number" ? "any" : undefined}
          placeholder={hint}
          {...props}
        />
      )}
    </label>
  );
}
function Form({ f, set, spec }) {
  return (
    <div className={grid}>
      {spec.map((x) => {
        const [k, n, t] = Array.isArray(x) ? x : [x];
        return (
          <Field
            key={k}
            name={n || label(k)}
            value={f[k]}
            kind={t}
            set={(v) => set({ ...f, [k]: v })}
          />
        );
      })}
    </div>
  );
}
function Check({ v, set, name }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={!!v}
        onChange={(ev) => set(ev.target.checked)}
      />
      {name}
    </label>
  );
}
function Multi({ v = [], set, items }) {
  return (
    <div className="grid max-h-44 gap-2 overflow-y-auto rounded-xl border p-3 sm:grid-cols-2 dark:border-slate-700">
      {items.map(([id, name]) => (
        <Check
          key={id}
          name={name}
          v={v.includes(id)}
          set={(yes) => set(yes ? [...v, id] : v.filter((x) => x !== id))}
        />
      ))}
    </div>
  );
}
function Pill({ value }) {
  return (
    <span
      className={
        "chip " +
        (value === "overdue"
          ? "bg-rose-500/10 text-rose-600"
          : value === "completed" || value === "approved"
            ? "bg-emerald-500/10 text-emerald-600"
            : "bg-brand-500/10 text-brand-600 dark:text-brand-300")
      }
    >
      {label(value)}
    </span>
  );
}
function usePerformance() {
  const [d, set] = useState<any>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [message, info] = useState("");
  const load = async () => {
    if (!apiConfigured) throw Error("Connect HRNova to the local API.");
    set(await req(api));
  };
  async function run(fn, msg = "") {
    wait(true);
    warn("");
    info("");
    try {
      await fn();
      info(msg);
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void run(load);
  }, []);
  const post = (path, b, patch = false, after = null) =>
    run(async () => {
      const out = await req(api + path, {
        method: patch ? "PATCH" : "POST",
        body: JSON.stringify(b),
      });
      await load();
      after?.(out);
    }, "Saved successfully.");
  const alerts = (
    <>
      {error && (
        <div
          role="alert"
          className="sticky top-16 z-20 rounded-xl bg-rose-100 p-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {message && (
        <div
          role="status"
          className="rounded-xl bg-emerald-500/10 p-2 text-sm text-emerald-600"
        >
          {message}
        </div>
      )}
    </>
  );
  return { d, post, load, run, busy, alerts };
}
function match(r, q, d) {
  const e = d.employees.find((x) => x.id === r.employeeId),
    date = String(
      r.due ||
        r.end ||
        (r.period && r.period + "-01") ||
        r.createdAt ||
        r.created_at ||
        "",
    ).slice(0, 10);
  return Object.entries(q).every(
    ([k, v]) =>
      !v ||
      (k === "from"
        ? date >= String(v)
        : k === "to"
          ? date <= String(v)
          : k === "status" && v === "overdue"
            ? r.overdue
            : (r[k] ||
                {
                  manager: e?.manager_id,
                  department: e?.department_id,
                  employeeCategory: e?.categoryId,
                  designation: e?.title,
                }[k]) === v),
  );
}
function Filters({ d, q, set }) {
  const unique = (k) => [
    ...new Set(d.employees.map((x) => x[k]).filter(Boolean)),
  ];
  return (
    <Card>
      <details>
        <summary className="cursor-pointer font-semibold">
          Filters · {Object.values(q).filter(Boolean).length} selected
        </summary>
        <div className="mt-4">
          <Form
            f={q}
            set={set}
            spec={[
              ["employeeId", "Employee", options(d.employees)],
              ["department", "Department", options(d.departments)],
              ["designation", "Designation", names(unique("title"))],
              [
                "employeeCategory",
                "Employee category",
                d.categoryOptions
                  ? options(d.categoryOptions)
                  : names(unique("categoryId")),
              ],
              [
                "manager",
                "Reporting manager",
                options(d.employees.filter((e) => e.role !== "employee")),
              ],
              ["type", "Goal type", names(d.config.goalTypes)],
              ["status", "Goal status", names(statuses)],
              ["cycleId", "Review cycle", options(d.cycles)],
              ["from", "From", "date"],
              ["to", "Through", "date"],
            ]}
          />
          <button className="btn-ghost mt-3" onClick={() => set({})}>
            Clear filters
          </button>
        </div>
      </details>
    </Card>
  );
}
function group(rows, key, value = null) {
  const map = new Map<string, number[]>();
  for (const x of rows) {
    const name = key(x) || "Unassigned";
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(value ? value(x) : 1);
  }
  return Array.from(map)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([n, a]) => [
      n,
      value
        ? Number((a.reduce((s, x) => s + x, 0) / a.length).toFixed(1))
        : a.length,
    ]);
}
function Bars({ name, data, percent = false }) {
  const max = Math.max(percent ? 100 : 1, ...data.map((x) => x[1]));
  return (
    <Card>
      <h3 className={heading}>{name}</h3>
      <div className="max-h-60 space-y-3 overflow-auto">
        {!data.length && <p className={muted}>No matching records.</p>}
        {data.map(([n, v]) => (
          <div key={n}>
            <div className="mb-1 flex justify-between gap-2 text-xs">
              <span>{n}</span>
              <b>
                {v}
                {percent ? "%" : ""}
              </b>
            </div>
            <Progress value={(100 * v) / max} />
          </div>
        ))}
      </div>
    </Card>
  );
}
function Overview({ d, goals: g, reviews: r }) {
  const done = g.filter((x) => x.status === "completed");
  const metrics = {
    "Total goals": g.length,
    "Active goals": g.filter(active).length,
    Completed: done.length,
    Overdue: g.filter((x) => x.overdue).length,
    "Pending approvals": g.filter((x) =>
      ["submitted", "under_review"].includes(x.status),
    ).length,
    "Average achievement": average(
      g.filter((x) => !["draft", "cancelled"].includes(x.status)),
      (x) => x.result.score,
    ),
    "Pending reviews": r.filter((x) => !finished(x)).length,
    "Completed reviews": r.filter(finished).length,
  };
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Object.entries(metrics).map(([k, v], i) => (
          <Card
            key={k}
            className={
              i === 0
                ? "bg-gradient-to-br from-violet-600 to-indigo-600 text-white"
                : ""
            }
          >
            <div className="text-sm opacity-80">{k}</div>
            <div className="mt-2 text-2xl font-bold">{v}</div>
          </Card>
        ))}
      </div>
      <p className={muted}>
        Achievement charts show capped percentages. Dates filter goal deadlines
        and review creation dates.
      </p>
      <div className={grid}>
        <Bars
          name="Completions by month"
          data={group(done, (x) => x.completedAt?.slice(0, 7))}
        />
        <Bars
          name="Department achievement"
          data={group(
            g,
            (x) => find(d.departments, x.department),
            (x) => x.result.score,
          )}
          percent
        />
        <Bars
          name="Monthly achievement by due date"
          data={group(
            g,
            (x) => x.due.slice(0, 7),
            (x) => x.result.score,
          )}
          percent
        />
        <Bars name="Goal status" data={group(g, (x) => label(x.status))} />
        <Bars
          name="KPI achievement"
          data={group(
            g.filter((x) => x.kpiId),
            (x) => x.kpiName,
            (x) => x.result.score,
          )}
          percent
        />
        <Bars
          name="Final ratings"
          data={group(r.filter(finished), (x) =>
            String(x.result?.rating || x.rating),
          )}
        />
      </div>
    </>
  );
}
function Recipients({ f, set, d, cycle = null }) {
  const people = d.employees.filter(
    (x) =>
      ["active", "onboarding", "on_leave"].includes(x.status) &&
      (!cycle || cycle.eligible.includes(x.id)) &&
      (d.can.hr || x.id !== d.actor),
  );
  return (
    <div className="space-y-2">
      <p className={muted}>
        Select employees or departments. Each eligible employee receives one
        assignment.
      </p>
      {d.can.hr && (
        <Check
          name="All eligible employees"
          v={f.company}
          set={(company) => set({ ...f, company })}
        />
      )}
      {!f.company && (
        <>
          <Multi
            items={options(people)}
            v={f.employeeIds}
            set={(employeeIds) => set({ ...f, employeeIds })}
          />
          {d.can.department && (
            <Multi
              items={options(d.departments)}
              v={f.departmentIds}
              set={(departmentIds) => set({ ...f, departmentIds })}
            />
          )}
        </>
      )}
    </div>
  );
}
const examples = [
  "Monthly revenue",
  "Qualified leads",
  "Conversion rate",
  "New customers",
  "Campaign completion",
  "Cost per lead",
  "Return on advertising spend",
  "Project completion",
  "Delivery deadlines",
  "Quality metrics",
  "Resolved issues",
  "Employee onboarding completion",
  "Recruitment turnaround",
  "Training completion",
  "Budget variance",
  "Invoice processing",
  "Collection targets",
];
function Editor({ ctx, kind = "goal", existing = null, close = null }) {
  const { d, post } = ctx,
    p = d.config,
    goal = kind === "goal",
    kpi = kind === "kpi";
  const defaults = {
    category: p.categories.find((x) => x.active)?.id,
    unit: p.units[0],
    method: "higher",
    direction: "higher",
    frequency: p.frequencies[0],
    baseline: 0,
    actual: 0,
    weight: 100,
    type: p.goalTypes[0],
    priority: p.priorities[1] || p.priorities[0],
    owner: d.actor,
    active: true,
    milestones: [],
    source: "Manual",
  };
  const [f, set] = useState<any>(existing || defaults);
  const cycles = d.cycles.filter((x) => x.status === "active"),
    cycle = cycles.find((x) => x.id === f.cycleId);
  const library = (k) => d.library.filter((x) => x.kind === k && x.active);
  const select = (k, id) => {
    const x = d.library.find((x) => x.id === id);
    if (!x) return set({ ...f, [k]: "" });
    const {
      name,
      description,
      method,
      direction,
      category,
      unit,
      baseline,
      target,
      frequency,
      weight,
      type,
      priority,
      kpiId,
      milestones,
      instructions,
    } = x;
    set({
      ...f,
      name,
      description,
      method,
      direction,
      category,
      unit,
      baseline,
      target,
      frequency,
      ...(k === "templateId"
        ? { weight, type, priority, kpiId, milestones, instructions }
        : {}),
      [k]: id,
    });
  };
  return (
    <Card className="space-y-4">
      <h2 className={heading}>
        {goal
          ? "Create goals"
          : (existing?.id ? "Edit " : "New ") + (kpi ? "KPI" : "template")}
      </h2>
      {goal && (
        <div className={grid}>
          <Field
            name="Review cycle"
            value={f.cycleId}
            kind={options(cycles)}
            set={(cycleId) => {
              const x = cycles.find((x) => x.id === cycleId);
              set({
                ...f,
                cycleId,
                start: x?.start,
                due: x?.end,
                parentId: "",
                employeeIds: [],
                departmentIds: [],
              });
            }}
          />
          <Field
            name="Start from template"
            value={f.templateId}
            kind={options(library("template"))}
            set={(v) => select("templateId", v)}
          />
          <Field
            name="Parent goal"
            value={f.parentId}
            kind={options(
              d.goals
                .filter((x) => x.cycleId === f.cycleId)
                .map((x) => ({ ...x, name: x.name + " · " + x.employee })),
            )}
            set={(parentId) => set({ ...f, parentId })}
          />
        </div>
      )}
      {kpi ? (
        <Field
          name="Example name (optional)"
          value={f.name}
          kind={names(examples)}
          set={(name) => set({ ...f, name })}
        />
      ) : (
        <Field
          name="KPI"
          value={f.kpiId}
          kind={options(library("kpi"))}
          set={(v) => select("kpiId", v)}
        />
      )}
      <Form
        f={f}
        set={set}
        spec={[
          ["name", goal ? "Goal title" : "Name"],
          [
            "category",
            "Category",
            options(p.categories.filter((x) => x.active)),
          ],
          ["frequency", "Review frequency", names(p.frequencies)],
          ["unit", "Unit", names(p.units)],
          ["direction", "Direction", names(["higher", "lower"])],
          ["method", "Calculation method", methods],
          ["baseline", "Baseline", "number"],
          ["target", "Target", "number"],
          ["description", "Description", "area"],
          ...(kpi
            ? [
                ["department", "Department", options(d.departments)],
                ["responsible", "Responsible employee", options(d.employees)],
                "source",
              ]
            : [
                ["weight", "Weight (%)", "number"],
                ["priority", "Priority", names(p.priorities)],
                ["type", "Goal type", names(p.goalTypes)],
                ["instructions", "Instructions", "area"],
              ]),
          ...(goal
            ? [
                ["owner", "Goal owner", options(d.employees)],
                ["start", "Start", "date"],
                ["due", "Due", "date"],
                ["actual", "Initial achievement", "number"],
              ]
            : []),
        ]}
      />
      {!kpi && (
        <Field
          name="Milestones · one per line"
          kind="area"
          value={f.milestones?.join("\n")}
          set={(v) => set({ ...f, milestones: v ? v.split("\n") : [] })}
        />
      )}
      {goal ? (
        <>
          <Recipients d={d} f={f} set={set} cycle={cycle} />
          <p className={muted}>
            Reporting managers follow the org chart. Add supporting files to the
            draft before assignment.
          </p>
        </>
      ) : (
        <Check
          name="Active"
          v={f.active}
          set={(active) => set({ ...f, active })}
        />
      )}
      <div className={row}>
        <button
          className="btn-primary"
          onClick={() =>
            post(goal ? "/goals" : "/library", { ...f, kind }, false, () => {
              set(defaults);
              close?.();
            })
          }
        >
          {goal ? "Create drafts" : "Save " + (kpi ? "KPI" : "template")}
        </button>
        {close && (
          <button className="btn-ghost" onClick={close}>
            Cancel
          </button>
        )}
      </div>
    </Card>
  );
}
function Library({ ctx }) {
  const { d } = ctx,
    [edit, set] = useState<any>();
  return (
    <>
      <div className={row}>
        {d.can.hr && (
          <button className="btn-primary" onClick={() => set({ kind: "kpi" })}>
            New KPI
          </button>
        )}
        {d.can.templates && (
          <button
            className="btn-ghost"
            onClick={() => set({ kind: "template" })}
          >
            New template
          </button>
        )}
      </div>
      {edit && (
        <Editor
          key={edit.id || edit.kind}
          ctx={ctx}
          kind={edit.kind}
          existing={edit.name ? edit : null}
          close={() => set(null)}
        />
      )}
      <Card>
        <div className="overflow-auto">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead>
              <tr>
                {[
                  "Library",
                  "Name",
                  "Method",
                  "Target",
                  "Frequency",
                  "Status",
                  "",
                ].map((x) => (
                  <th className="p-3" key={x}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.library.map((x) => (
                <tr key={x.id} className="border-t dark:border-slate-700">
                  <td className="p-3">{label(x.kind)}</td>
                  <td>{x.name}</td>
                  <td>{label(x.method)}</td>
                  <td>
                    {x.target} {x.unit}
                  </td>
                  <td>{x.frequency}</td>
                  <td>{x.active ? "Active" : "Inactive"}</td>
                  <td>
                    {(x.kind === "kpi" ? d.can.hr : d.can.templates) && (
                      <>
                        <button className="btn-ghost" onClick={() => set(x)}>
                          Edit
                        </button>
                        <button
                          className="btn-ghost"
                          onClick={() =>
                            set({ ...x, id: null, name: x.name + " copy" })
                          }
                        >
                          Duplicate
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!d.library.length && <p className={muted}>No library entries yet.</p>}
      </Card>
    </>
  );
}
function Goal({ g, ctx }) {
  const { d, post, run, load } = ctx,
    own = g.employeeId === d.actor,
    s = g.status;
  const [f, set] = useState<any>({
    actual: g.result.actual,
    completed: g.completed,
    frequency: "Weekly",
    target: g.target,
    weight: g.weight,
    parentId: g.parentId,
  });
  const path = "/goals/" + g.id;
  const act = (a) => {
    if (
      ["complete", "cancel", "reopen", "revise"].includes(a) &&
      !confirm("Confirm " + a + " for " + g.name + "?")
    )
      return;
    post(path, { ...f, action: a, version: g.version }, true);
  };
  const actions = own
    ? {
        assigned: ["ack"],
        acknowledged: ["start"],
        reopened: ["start"],
        in_progress: ["progress", "submit"],
        draft: d.can.hr ? ["assign"] : [],
      }[s] || []
    : {
        draft: ["assign"],
        submitted: ["review", "reject"],
        under_review: ["complete", "reject"],
        completed: ["reopen"],
        on_hold: ["reopen"],
        cancelled: ["reopen"],
      }[s] || [];
  const namesMap = {
    ack: "Acknowledge",
    progress: "Save update",
    review: "Begin review",
    submit: "Submit for review",
    complete: "Approve goal",
    reject: "Request correction",
    clarify: "Request clarification",
    verify: "Verify progress",
  };
  const locked = ["completed", "cancelled"].includes(s);
  const button = (a) => (
    <button
      key={a}
      className={actions.includes(a) ? "btn-primary" : "btn-ghost"}
      onClick={() => act(a)}
    >
      {namesMap[a] || label(a)}
    </button>
  );
  return (
    <Card>
      <details>
        <summary className="cursor-pointer">
          <strong>{g.name}</strong> <Pill value={s} />{" "}
          {g.overdue && <Pill value="overdue" />}
          <p className={muted + " mt-2"}>
            {g.employee} · {g.type} · Due {g.due} · {g.result.actual} /{" "}
            {g.target} {g.unit} · {pretty(g.result.raw)} · {g.result.weighted} /{" "}
            {g.weight} points
          </p>
          <div className="mt-2">
            <Progress value={Math.min(100, g.result.score)} />
          </div>
        </summary>
        <div className="mt-5 space-y-4">
          <p>{g.description}</p>
          <p className={muted}>{g.instructions}</p>
          <p className={muted}>
            {g.kpiName || "Direct metric"} · {label(g.method)} · Baseline{" "}
            {g.baseline} · Original target {g.originalTarget} · {g.frequency} ·{" "}
            {g.priority} · {g.start} to {g.due} · Cap {g.cap}%
          </p>
          <p className={muted}>
            Cycle {find(d.cycles, g.cycleId)} · Owner{" "}
            {find(d.employees, g.owner)} · Manager{" "}
            {find(d.employees, g.manager)} · Parent {find(d.goals, g.parentId)}
          </p>
          {g.updates.length > 0 && (
            <>
              <Bars
                name="Progress history"
                data={g.updates.map((u, i) => [
                  String(i + 1) + " · " + u.at.slice(0, 10),
                  u.result.score,
                ])}
                percent
              />
              {g.updates.map((u, i) => (
                <div
                  key={i}
                  className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/5"
                >
                  <b>
                    {u.frequency} · {new Date(u.at).toLocaleString()} ·{" "}
                    {u.result.actual} {g.unit}
                  </b>
                  <p>{u.summary}</p>
                  <p>
                    {u.blockers} {u.evidence} {u.next}
                  </p>
                  <p>{u.completed.join(", ")}</p>
                </div>
              ))}
            </>
          )}
          {g.audit.map((a, i) => (
            <p key={i} className={muted}>
              {new Date(a.at).toLocaleString()} · {find(d.employees, a.actor)} ·{" "}
              {label(a.action)} {a.note || a.feedback || a.reason}{" "}
              {a.before &&
                " · Target " +
                  a.before.target +
                  " → " +
                  a.after.target +
                  " · Weight " +
                  a.before.weight +
                  " → " +
                  a.after.weight}
            </p>
          ))}
          {(g.files || []).map((x) => (
            <button
              className="btn-ghost"
              key={x.id}
              onClick={() => run(() => file(path + "/files/" + x.id, x.name))}
            >
              <Download size={15} />
              {x.kind} · {x.name}
            </button>
          ))}
          {!locked && (!own || s === "in_progress") && (
            <label className="block text-sm">
              Attach {own ? "evidence" : "instructions"} · PDF, PNG or JPEG up
              to 5 MB
              <input
                className="input mt-1"
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                onChange={(ev) => {
                  const x = ev.target.files[0];
                  if (x)
                    run(async () => {
                      await file(
                        path +
                          "/files?version=" +
                          g.version +
                          "&name=" +
                          encodeURIComponent(x.name),
                        "",
                        x,
                      );
                      await load();
                    }, "Attachment saved.");
                }}
              />
            </label>
          )}
          {own && s === "in_progress" && (
            <>
              <Form
                f={f}
                set={set}
                spec={[
                  ...(g.method === "milestone"
                    ? []
                    : [
                        [
                          "actual",
                          g.method === "manual"
                            ? "Proposed assessment (0–100)"
                            : "Current achievement",
                          "number",
                        ],
                      ]),
                  [
                    "frequency",
                    "Update interval",
                    names(["Weekly", "Monthly", "Custom"]),
                  ],
                  ["blockers", "Challenges or blockers", "area"],
                  ["evidence", "Supporting evidence", "area"],
                  ["next", "Next action"],
                ]}
              />
              {g.milestones.length > 0 && (
                <Multi
                  items={names(g.milestones)}
                  v={f.completed}
                  set={(completed) => set({ ...f, completed })}
                />
              )}
            </>
          )}
          {!own && s === "under_review" && g.method === "manual" && (
            <Field
              name="Official assessment / 100"
              kind="number"
              value={f.actual}
              set={(actual) => set({ ...f, actual })}
            />
          )}
          <Field
            name="Work summary, feedback or required reason"
            kind="area"
            value={f.note}
            set={(note) => set({ ...f, note })}
          />
          <div className={row}>
            {actions.map(button)}
            {!locked && s !== "draft" && button("comment")}
            {!locked && !own && (
              <>
                {s !== "draft" && (
                  <>
                    {button("clarify")}
                    {button("verify")}
                  </>
                )}
                {[
                  "assigned",
                  "acknowledged",
                  "in_progress",
                  "reopened",
                ].includes(s) && button("hold")}
                {button("cancel")}
              </>
            )}
          </div>
          {!own && !locked && !["submitted", "under_review"].includes(s) && (
            <details>
              <summary className="cursor-pointer text-sm font-bold">
                Revise target, weight or parent
              </summary>
              <Form
                f={f}
                set={set}
                spec={[
                  ["target", "Target", "number"],
                  ["weight", "Weight", "number"],
                  [
                    "parentId",
                    "Parent goal",
                    options(
                      d.goals.filter(
                        (x) => x.cycleId === g.cycleId && x.id !== g.id,
                      ),
                    ),
                  ],
                ]}
              />
              {button("revise")}
            </details>
          )}
        </div>
      </details>
    </Card>
  );
}
function CycleList({ ctx }) {
  const { d, post } = ctx;
  const [f, set] = useState<any>({ kind: "Monthly" });
  return (
    <>
      {d.can.hr && (
        <Card className="space-y-4">
          <h2 className={heading}>New review cycle</h2>
          <Form
            f={f}
            set={set}
            spec={[
              "name",
              [
                "kind",
                "Cycle type",
                names([
                  "Monthly",
                  "Quarterly",
                  "Half-yearly",
                  "Annual",
                  "Probation",
                  "Custom",
                ]),
              ],
              ...[
                "start",
                "end",
                "goalDeadline",
                "selfDeadline",
                "managerDeadline",
                "hrDeadline",
              ].map((k) => [k, label(k), "date"]),
            ]}
          />
          <Recipients f={f} set={set} d={d} />
          <p className={muted}>
            Snapshots the current rating scale, competencies and scoring policy.
            Deadlines drive reminders.
          </p>
          <button
            className="btn-primary"
            onClick={() =>
              post("/cycles", f, false, () => set({ kind: "Monthly" }))
            }
          >
            Create cycle
          </button>
        </Card>
      )}
      {d.cycles.map((x) => {
        const next = {
          draft: "active",
          active: "under_review",
          under_review: "completed",
          completed: "archived",
        }[x.status];
        return (
          <Card key={x.id} className="space-y-3">
            <div className={row}>
              <strong>{x.name}</strong>
              <Pill value={x.status} />
              {next && d.can.hr && (
                <button
                  className="btn-ghost"
                  onClick={() =>
                    confirm("Move cycle to " + label(next) + "?") &&
                    post(
                      "/cycles/" + x.id,
                      { status: next, version: x.version },
                      true,
                    )
                  }
                >
                  Move to {label(next)}
                </button>
              )}
            </div>
            <p className={muted}>
              {x.kind} · {x.start} – {x.end} · {x.eligible.length} eligible ·
              Goals {x.policy.goalWeight}% · Competencies{" "}
              {x.policy.competencyWeight}%
            </p>
            <p className={muted}>
              Goals {x.goalDeadline} · Self {x.selfDeadline} · Manager{" "}
              {x.managerDeadline} · HR {x.hrDeadline}
            </p>
          </Card>
        );
      })}
    </>
  );
}
function Review({ r, ctx }) {
  const { d, post, run } = ctx,
    own = r.employeeId === d.actor,
    s = r.status;
  const [f, set] = useState<any>({
    marks: r.policy?.competencies.map(() => ""),
    kind: "Performance bonus",
    period: today().slice(0, 7),
  });
  const act = (action, name) => (
    <button
      className="btn-primary"
      onClick={() => {
        if (["final", "reopen"].includes(action) && !confirm(name + "?"))
          return;
        post("/reviews/" + r.id, { ...f, action, version: r.version }, true);
      }}
    >
      {name}
    </button>
  );
  return (
    <Card className="space-y-3">
      <div className={row}>
        <h3 className="font-bold">
          {r.employee || find(d.employees, r.employeeId)} · {r.cycle}
        </h3>
        <Pill value={s} />
        {finished(r) && (
          <button
            className="btn-ghost"
            onClick={() =>
              run(() =>
                file(
                  "/reviews/" + encodeURIComponent(r.id) + "/pdf",
                  "HRNova-appraisal.pdf",
                ),
              )
            }
          >
            Download PDF
          </button>
        )}
      </div>
      {(r.rating || r.result) && (
        <div className="rounded-xl bg-brand-500/10 p-3 font-semibold">
          {r.rating || r.result.rating}{" "}
          {r.result &&
            " · " +
              r.result.score +
              " points · Goals " +
              r.result.goalScore +
              "% · Competencies " +
              r.result.competencyScore +
              "%"}
        </div>
      )}
      {r.goals?.map((g) => (
        <p key={g.id} className={muted}>
          {g.name || g.title} · {g.kpiName}{" "}
          {g.result ? g.result.weighted + " / " + g.weight : g.progress + "%"}
        </p>
      ))}
      {[
        "summary",
        "self",
        "assessment",
        "development",
        "attendanceContext",
        "hrNote",
        "finalNote",
        "acknowledgment",
      ].map(
        (k) =>
          r[k] && (
            <p key={k} className="text-sm">
              <b>{label(k)}</b> {r[k]}
            </p>
          ),
      )}
      {r.audit && (
        <div className={muted}>
          {r.audit.map((x, i) => (
            <span className="mr-3" key={i}>
              {label(x.action)} · {x.at.slice(0, 10)} {x.reason}
            </span>
          ))}
        </div>
      )}
      {!own && s === "self" && (
        <>
          <div className={grid}>
            {r.policy.competencies.map((x, i) => (
              <Field
                key={i}
                name={x.name + " (0–100) · " + x.weight + "%"}
                value={f.marks[i]}
                kind="number"
                set={(v) =>
                  set({ ...f, marks: f.marks.map((n, j) => (i === j ? v : n)) })
                }
              />
            ))}
          </div>
          <Form
            f={f}
            set={set}
            spec={[
              ["development", "Development recommendation", "area"],
              ...(r.policy.attendance
                ? [
                    [
                      "attendanceContext",
                      "Optional attendance context · unscored",
                      "area",
                    ],
                  ]
                : []),
            ]}
          />
        </>
      )}
      {r.status !== "legacy" && (
        <>
          <Field
            name="Comments, assessment or reason"
            value={f.note}
            kind="area"
            set={(note) => set({ ...f, note })}
          />
          <div className={row}>
            {own && s === "reopened" && act("self", "Resubmit assessment")}
            {own && s === "final" && act("ack", "Acknowledge appraisal")}
            {!own && s === "self" && act("assess", "Submit manager assessment")}
            {!own && d.can.hr && (
              <>
                {s === "manager" && act("verify", "Verify as HR")}
                {s === "hr" && act("final", "Finalize appraisal")}
                {s !== "reopened" && act("reopen", "Reopen for correction")}
              </>
            )}
          </div>
          {!own && d.can.recommend && finished(r) && (
            <details>
              <summary className="cursor-pointer">Recommend incentive</summary>
              <Form
                f={f}
                set={set}
                spec={[
                  [
                    "kind",
                    "Type",
                    names(["Performance bonus", "KPI incentive"]),
                  ],
                  ["amount", "INR", "number"],
                  ["period", "Payroll period", "month"],
                ]}
              />
              <button
                className="btn-primary mt-2"
                onClick={() => post("/incentives", { ...f, reviewId: r.id })}
              >
                Recommend using reason above
              </button>
            </details>
          )}
        </>
      )}
    </Card>
  );
}
function Incentive({ r, ctx }) {
  const { d, post } = ctx,
    [f, set] = useState<any>({ amount: r.recommended / 100 });
  return (
    <Card className="space-y-3">
      <div className={row}>
        <b>
          {r.employee || find(d.employees, r.employeeId)} · {r.kind}
        </b>
        <Pill value={r.status} />
        <span>
          {r.period} · INR {((r.amount ?? r.recommended) / 100).toFixed(2)}
        </span>
      </div>
      <p className={muted}>
        {r.reason} {r.decision}
      </p>
      {d.can.finance &&
        r.status === "pending" &&
        ![r.createdBy, r.employeeId].includes(d.actor) && (
          <>
            <Form
              f={f}
              set={set}
              spec={[
                ["amount", "Approved amount (INR)", "number"],
                ["note", "Finance decision reason"],
              ]}
            />
            <div className={row}>
              {["approved", "rejected"].map((status) => (
                <button
                  key={status}
                  className="btn-ghost"
                  onClick={() =>
                    confirm("Mark incentive " + status + "?") &&
                    post(
                      "/incentives/" + r.id,
                      { ...f, status, version: r.version },
                      true,
                    )
                  }
                >
                  {status === "approved" ? "Approve incentive" : "Reject"}
                </button>
              ))}
            </div>
          </>
        )}
    </Card>
  );
}
function Reviews({ ctx, rows, incentives }) {
  const { d, post } = ctx,
    [f, set] = useState<any>({});
  const cycles = d.cycles.filter(
    (x) =>
      ["active", "under_review"].includes(x.status) &&
      x.eligible.includes(d.actor) &&
      !d.reviews.some((r) => r.employeeId === d.actor && r.cycleId === x.id),
  );
  return (
    <>
      {cycles.length > 0 && (
        <Card className="space-y-3">
          <h2 className={heading}>Self-assessment</h2>
          <Form
            f={f}
            set={set}
            spec={[
              ["cycleId", "Cycle", options(cycles)],
              ["note", "Achievement, challenges and development", "area"],
            ]}
          />
          <button
            className="btn-primary"
            onClick={() => post("/reviews", f, false, () => set({}))}
          >
            Submit self-assessment
          </button>
        </Card>
      )}
      {!rows.length && !incentives.length && (
        <p className={muted}>No matching appraisals.</p>
      )}
      {rows.map((r) => (
        <Review key={r.id + r.version} ctx={ctx} r={r} />
      ))}
      {incentives.length > 0 && (
        <h2 className={heading}>Performance incentives</h2>
      )}
      {incentives.map((r) => (
        <Incentive key={r.id + r.version} r={r} ctx={ctx} />
      ))}
    </>
  );
}
function Plans({ ctx, rows }) {
  const { d, post } = ctx,
    [f, set] = useState<any>({ employeeId: d.actor }),
    [edit, setEdit] = useState<any>({});
  return (
    <>
      <Card>
        <details>
          <summary className="cursor-pointer font-bold">
            New development plan
          </summary>
          <Form
            f={f}
            set={set}
            spec={[
              ["employeeId", "Employee", options(d.employees)],
              ["cycleId", "Optional cycle", options(d.cycles)],
              "skill",
              "objective",
              "training",
              ["due", "Target date", "date"],
            ]}
          />
          <button
            className="btn-primary mt-3"
            onClick={() =>
              post("/plans", f, false, () => set({ employeeId: d.actor }))
            }
          >
            Create plan
          </button>
        </details>
      </Card>
      {rows.map((r) => (
        <Card key={r.id} className="space-y-2">
          <b>
            {r.employee} · {r.skill}
          </b>
          <p>
            {r.objective} · {r.training}
          </p>
          <p className={muted}>
            Due {r.due} · {r.progress}% · Manager {find(d.employees, r.manager)}{" "}
            · {r.evidence} {r.feedback}
          </p>
          <Progress value={r.progress} />
          <Form
            f={edit[r.id] || { progress: r.progress }}
            set={(v) => setEdit({ ...edit, [r.id]: v })}
            spec={[
              ["progress", "Progress (%)", "number"],
              ["note", "Evidence or feedback"],
            ]}
          />
          <div className={row}>
            {(d.actor === r.employeeId
              ? ["progress"]
              : ["progress", "feedback"]
            ).map((action) => (
              <button
                key={action}
                className="btn-ghost"
                onClick={() =>
                  post(
                    "/plans/" + r.id,
                    { ...edit[r.id], action, version: r.version },
                    true,
                  )
                }
              >
                Save {action}
              </button>
            ))}
          </div>
        </Card>
      ))}
    </>
  );
}
function Policy({ ctx }) {
  const { d, post } = ctx,
    [f, set] = useState<any>(d.config),
    [id, pick] = useState("");
  const grants = f.grants[id] || [];
  const lines = (key, spec, blank) => (
    <Card className="space-y-3">
      <h3 className={heading}>{label(key)}</h3>
      {f[key].map((x, i) => {
        const change = (v) =>
          set({ ...f, [key]: f[key].map((item, j) => (i === j ? v : item)) });
        return (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <div className="grow">
              <Form f={x} set={change} spec={spec} />
            </div>
            {key === "categories" ? (
              <Check
                v={x.active}
                name="Active"
                set={(active) => change({ ...x, active })}
              />
            ) : (
              <button
                className="btn-ghost"
                onClick={() =>
                  set({ ...f, [key]: f[key].filter((_, j) => j !== i) })
                }
              >
                Remove
              </button>
            )}
          </div>
        );
      })}
      <button
        className="btn-ghost"
        onClick={() =>
          set({
            ...f,
            [key]: [...f[key], { ...blank, id: crypto.randomUUID() }],
          })
        }
      >
        Add row
      </button>
    </Card>
  );
  return (
    <>
      <Card className="space-y-4">
        <h2 className={heading}>Performance policy</h2>
        <p className={muted}>
          Existing cycles retain their scoring settings. Rating bands start at
          the inclusive minimum and end before the next minimum. Competencies
          must total 100%.
        </p>
        <Form
          f={f}
          set={set}
          spec={[
            ["cap", "Achievement cap (%)", "number"],
            ["goalWeight", "Goal weight (%)", "number"],
            ["competencyWeight", "Competency weight (%)", "number"],
            ["reminderDays", "Reminder interval (days)", "number"],
          ]}
        />
        <Check
          v={f.separate}
          set={(separate) => set({ ...f, separate })}
          name="Require a final approver different from both assessor and HR verifier"
        />
        <Check
          v={f.attendance}
          set={(attendance) => set({ ...f, attendance })}
          name="Allow optional attendance context without changing the score"
        />
        <div className={grid}>
          {["goalTypes", "priorities", "frequencies", "units"].map((k) => (
            <Field
              key={k}
              name={label(k) + " · one per line"}
              value={f[k].join("\n")}
              kind="area"
              set={(v) => set({ ...f, [k]: v.split("\n") })}
            />
          ))}
        </div>
      </Card>
      {lines(
        "ratings",
        ["name", ["min", "Minimum score", "number"], "description"],
        { name: "", min: 100 },
      )}
      {lines("competencies", ["name", ["weight", "Weight (%)", "number"]], {
        name: "",
        weight: 0,
      })}
      {lines("categories", ["name"], { name: "", active: true })}
      <Card className="space-y-4">
        <h3 className={heading}>Additional performance access</h3>
        <p className={muted}>
          HR has company-wide performance access. Finance can decide incentives.
          Recommendations and finance decisions require different people.
          Managers remain limited to their direct reports unless granted HR
          access.
        </p>
        <Field
          name="Employee"
          value={id}
          kind={options(
            d.employees.filter(
              (e) => e.role !== "admin" && e.status === "active",
            ),
          )}
          set={pick}
        />
        {id && (
          <div className={grid}>
            {Object.entries({
              hr: "HR review administration",
              finance: "Finance approval",
              recommend: "Recommend incentives",
              department: "Manager department assignment",
              templates: "Manage templates",
            }).map(([k, n]) => (
              <Check
                key={k}
                name={n}
                v={grants.includes(k)}
                set={(v) =>
                  set({
                    ...f,
                    grants: {
                      ...f.grants,
                      [id]: v ? [...grants, k] : grants.filter((x) => x !== k),
                    },
                  })
                }
              />
            ))}
          </div>
        )}
        <button
          className="btn-primary"
          onClick={() =>
            confirm("Save policy and permissions?") && post("/settings", f)
          }
        >
          Save performance policy
        </button>
      </Card>
    </>
  );
}
export function PerformanceSummary({ employeeId = "", onboarding = false }) {
  const [d, set] = useState<any>();
  useEffect(() => {
    if (apiConfigured)
      req(api)
        .then(set)
        .catch(() => {});
  }, []);
  if (!d) return null;
  const mine = (x) => !employeeId || x.employeeId === employeeId;
  const goals = d.goals.filter(
    (x) =>
      mine(x) && (!onboarding || ["Probation", "Training"].includes(x.type)),
  );
  const reviews = d.reviews.filter(mine),
    plans = d.plans.filter(mine);
  return (
    <Card className="mt-5 space-y-3">
      <div className={row}>
        <h3 className="mr-auto font-bold">
          {onboarding ? "Probation and training goals" : "Performance"}
        </h3>
        <Link
          className="btn-ghost"
          to={
            "/performance" +
            (employeeId ? "?employeeId=" + encodeURIComponent(employeeId) : "")
          }
        >
          Open Performance <ChevronRight size={15} />
        </Link>
      </div>
      <div className={row}>
        <span>{goals.filter(active).length} active</span>
        <span>
          {goals.filter((g) => g.status === "completed").length} completed
        </span>
        <span>
          {
            goals.filter(
              (x) =>
                active(x) &&
                x.due >= d.today &&
                Date.parse(x.due) - Date.parse(d.today) <= 604800000,
            ).length
          }{" "}
          due within 7 days
        </span>
        {!onboarding && (
          <>
            <span>
              {reviews.filter((x) => !finished(x)).length} pending reviews
            </span>
            <span>Development {average(plans, (x) => x.progress)}</span>
          </>
        )}
      </div>
      {!employeeId && (
        <div className={row}>
          {group(
            goals,
            (x) => find(d.departments, x.department),
            (x) => x.result.score,
          ).map(([n, v]) => (
            <span
              className="chip bg-brand-500/10 text-brand-600 dark:text-brand-300"
              key={n}
            >
              {n} · {v}%
            </span>
          ))}
        </div>
      )}
      {employeeId &&
        goals.map((x) => (
          <div key={x.id}>
            <p>
              {x.name} · {x.kpiName} · {pretty(x.result.raw)} ·{" "}
              {label(x.status)} · Due {x.due}
            </p>
            <Progress value={Math.min(100, x.result.score)} />
          </div>
        ))}
      {employeeId && !onboarding && (
        <>
          {reviews.filter(finished).map((x) => (
            <p key={x.id}>
              {x.cycle} · {x.result?.rating || x.rating} ·{" "}
              {x.assessment || x.summary}
            </p>
          ))}
          {plans.map((x) => (
            <p key={x.id}>
              {x.skill} · {x.progress}% · {x.feedback}
            </p>
          ))}
          {d.incentives
            .filter((x) => mine(x) && x.status === "approved")
            .map((x) => (
              <p key={x.id}>
                {x.period} · {x.kind} · INR {(x.amount / 100).toFixed(2)}
              </p>
            ))}
        </>
      )}
    </Card>
  );
}
export default function Performance() {
  const ctx = usePerformance(),
    { d, busy, run, load, alerts } = ctx;
  const [params, setParams] = useSearchParams();
  const tab = Number(params.get("tab") || 0);
  const [q, set] = useState<any>({
      employeeId: params.get("employeeId") || "",
    }),
    [report, choose] = useState("Employees"),
    [creating, toggle] = useState(false);
  if (!d)
    return (
      <Card>
        {alerts}
        {busy ? (
          "Loading performance…"
        ) : (
          <button className="btn-ghost" onClick={() => run(load)}>
            Retry
          </button>
        )}
      </Card>
    );
  const allowed = [
    true,
    d.can.manage,
    true,
    d.can.manage || d.can.templates,
    true,
    d.can.hr || d.cycles.length > 0,
    true,
    d.can.admin,
  ];
  const scoped = (x) => match(x, q, d),
    own = (x) => x.employeeId === d.actor;
  const goals = d.goals
    .filter(scoped)
    .filter((x) => tab !== 2 || own(x))
    .sort((a, b) => a.due.localeCompare(b.due));
  const reviews = d.reviews
    .filter((x) => match(x, { ...q, status: "", type: "" }, d))
    .filter((x) => tab !== 2 || own(x));
  const exportData = (ext) =>
    run(() =>
      file(
        "/reports/" + ext + "?" + new URLSearchParams({ ...q, report }),
        "HRNova-" + report + "." + ext,
      ),
    );
  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Performance"
        subtitle="Goals, feedback and development"
        action={
          <button className="btn-ghost" onClick={() => run(load)}>
            <RefreshCw size={15} />
            Refresh
          </button>
        }
      />
      <div className={row}>
        {tabs.map(
          (x, i) =>
            allowed[i] && (
              <button
                key={x}
                className={tab === i ? "btn-primary" : "btn-ghost"}
                onClick={() => setParams({ tab: String(i) })}
              >
                {x}
              </button>
            ),
        )}
      </div>
      {alerts}
      <fieldset
        disabled={busy}
        className="min-w-0 space-y-4 disabled:opacity-60"
      >
        {[0, 1, 2, 4, 6].includes(tab) && <Filters d={d} q={q} set={set} />}
        {!allowed[tab] ? (
          <Card>Performance access restricted.</Card>
        ) : (
          <>
            {tab === 0 && <Overview d={d} goals={goals} reviews={reviews} />}
            {tab === 1 && (
              <>
                <button
                  className="btn-primary"
                  onClick={() => toggle(!creating)}
                >
                  <Plus size={16} />
                  {creating ? "Close editor" : "New goal"}
                </button>
                {creating && <Editor ctx={ctx} close={() => toggle(false)} />}
              </>
            )}
            {[1, 2].includes(tab) && (
              <>
                {goals.length ? (
                  goals.map((g) => (
                    <Goal key={g.id + g.version} ctx={ctx} g={g} />
                  ))
                ) : (
                  <EmptyState
                    title="No matching goals"
                    hint="Choose another filter or review cycle."
                  />
                )}
                <h2 className="text-lg font-bold">Development plans</h2>
                <Plans
                  rows={d.plans.filter(
                    (x) => scoped(x) && (tab !== 2 || own(x)),
                  )}
                  ctx={ctx}
                />
              </>
            )}
            {tab === 3 && <Library ctx={ctx} />}
            {[2, 4].includes(tab) && (
              <>
                <h2 className="text-lg font-bold">Appraisals and feedback</h2>
                <Reviews
                  ctx={ctx}
                  rows={reviews}
                  incentives={d.incentives.filter(
                    (x) =>
                      match(x, { ...q, status: "", type: "" }, d) &&
                      (tab !== 2 || own(x)),
                  )}
                />
              </>
            )}
            {tab === 5 && <CycleList ctx={ctx} />}
            {tab === 6 && (
              <Card className="space-y-4">
                <h2 className={heading}>Performance reports</h2>
                <Field
                  name="Report"
                  value={report}
                  kind={names(reports)}
                  set={choose}
                />
                <p className={muted}>
                  Exports use your authorized scope and filters. Download
                  individual final PDFs from Performance Reviews.
                </p>
                <div className={row}>
                  <button
                    className="btn-ghost"
                    onClick={() => exportData("csv")}
                  >
                    Export CSV
                  </button>
                  <button
                    className="btn-primary"
                    onClick={() => exportData("xlsx")}
                  >
                    Export Excel
                  </button>
                </div>
              </Card>
            )}
            {tab === 7 && <Policy ctx={ctx} key={d.config.version} />}
          </>
        )}
      </fieldset>
    </div>
  );
}
