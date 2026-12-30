import {PerformanceSummary} from "./Performance";
﻿import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Users,
  UserPlus,
  LayoutGrid,
  List,
  Download,
  ArrowLeft,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import {
  Card,
  Avatar,
  Progress,
  PageHeader,
  EmptyState,
} from "../components/ui";
import { req, getToken, apiConfigured, api, payrollDownload } from "../lib/api";
import { useData } from "../lib/store";
import FaceEnrollmentPanel from "../features/attendance/FaceEnrollmentPanel";
import { Salary } from "./Payroll";

const base = `${import.meta.env.VITE_API_URL?.replace(/\/$/, "") || ""}/api/employees`;
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
const hint = "text-sm text-slate-500 dark:text-slate-400",
  grid = "grid gap-4 sm:grid-cols-2 xl:grid-cols-3",
  row = "flex flex-wrap items-center gap-3",
  title = "mb-3 text-base font-bold";
const label = (k) =>
  k === "onboarding"
    ? "Pending onboarding"
    : k
        .replace(/([A-Z])/g, " $1")
        .replaceAll("_", " ")
        .replace(/^./, (c) => c.toUpperCase());
const tabs = [
  "Overview",
  "Personal Information",
  "Employment",
  "Emergency Contacts",
  "Attendance & Shifts",
  "Salary & Payroll",
  "Bank & Statutory Details",
  "Documents",
  "Onboarding",
  "Activity History",
  "Performance",
];
const steps = [
  "Basic details",
  "Employment details",
  "Personal & emergency",
  "Documents",
  "Salary configuration",
  "Attendance configuration",
  "Account & permissions",
  "Final review",
];
const phaseNames = [
  "draft",
  "in_progress",
  "pending_verification",
  "completed",
  "cancelled",
];
const choice = (list: any[]) =>
  list.map((x) => [x.id, x.name, x.active === false]);
const names = (list) => list.map((x) => [x, label(x)]);
const find = (list, id) => list?.find((x) => x.id === id)?.name || "—";
const send = (path, body?, method = body ? "POST" : "GET") =>
  req("/api/employees" + path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
  });
async function binary(path, options: any = {}, filename = "") {
  const r = await fetch(base + path, {
    ...options,
    headers: { ...options.headers, Authorization: "Bearer " + getToken() },
  });
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).error || "File unavailable.",
    );
  if (options.method && !filename) return r.json();
  const url = URL.createObjectURL(await r.blob());
  if (!filename) return url;
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function Field({
  name,
  value,
  set,
  options = null,
  type = "text",
  placeholder = "",
  disabled = false,
}) {
  return (
    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
      {name}
      {options ? (
        <select
          className="input mt-1"
          disabled={disabled}
          value={value ?? ""}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">{placeholder || "Select"}</option>
          {options.map(([id, n, off]) => (
            <option key={id} disabled={off} value={id}>
              {n}
              {off ? " (inactive)" : ""}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="input mt-1"
          type={type}
          disabled={disabled}
          placeholder={placeholder}
          value={value ?? ""}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </label>
  );
}
function Fields({ form, set, spec, disabled = false }) {
  return (
    <div className={grid}>
      {spec.map((item) => {
        const [k, name, t] = typeof item === "string" ? [item] : item;
        return (
          <Field
            key={k}
            disabled={disabled}
            name={name || label(k)}
            value={form[k]}
            set={(v) => set({ ...form, [k]: v })}
            type={typeof t === "string" ? t : "text"}
            options={Array.isArray(t) ? t : null}
          />
        );
      })}
    </div>
  );
}
function Stats({ items }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
      {Object.entries(items).map(([k, v], i) => (
        <Card
          key={k}
          className={
            i === 0
              ? "bg-gradient-to-br from-violet-600 to-indigo-600 text-white"
              : ""
          }
        >
          <div className="text-xs opacity-80">{k}</div>
          <div className="mt-2 text-2xl font-bold">{Number(v)}</div>
        </Card>
      ))}
    </div>
  );
}
function Pill({ s }) {
  return (
    <span
      className={
        "chip " +
        (["active", "verified", "completed"].includes(s)
          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          : "bg-brand-500/10 text-brand-600 dark:text-brand-300")
      }
    >
      {label(s || "Not started")}
    </span>
  );
}
function Photo({ e }) {
  const [src, set] = useState("");
  useEffect(() => {
    if (!e.photoId) return;
    let revoked = false,
      url;
    binary("/" + e.id + "/files/" + e.photoId)
      .then((x) => {
        url = x;
        if (revoked) URL.revokeObjectURL(x);
        else set(x);
      })
      .catch(() => {});
    return () => {
      revoked = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [e.photoId]);
  return src ? (
    <img
      src={src}
      className="h-16 w-16 rounded-full object-cover"
      alt="Employee"
    />
  ) : (
    <Avatar name={e.name} size={60} color="#705bee" />
  );
}
function usePeople() {
  const [data, set] = useState<any>(),
    [err, error] = useState(""),
    [busy, wait] = useState(false),
    [notice, notify] = useState(""),
    [e, detail] = useState<any>();
  const { reloadFromApi } = useData();
  async function run(fn, message = "") {
    wait(true);
    error("");
    notify("");
    try {
      await fn();
      notify(message);
    } catch (x) {
      error(x.message || "Try again.");
    } finally {
      wait(false);
    }
  }
  const latestLoad = React.useRef(0);
  const load = async (id = "") => {
    const request = ++latestLoad.current;
    if (!apiConfigured)
      throw Error("Connect the HRNova API to manage employees.");
    const [d, p] = await Promise.all([send(""), id ? send("/" + id) : null]);
    if (request !== latestLoad.current) return;
    set(d);
    detail(p);
  };
  const alerts = (
    <>
      {err && (
        <div
          role="alert"
          className="sticky top-16 z-20 rounded-xl bg-rose-100 p-3 text-sm text-rose-800"
        >
          {err}
        </div>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-600"
        >
          {notice}
        </p>
      )}
    </>
  );
  return { data, e, run, load, busy, alerts, reloadFromApi };
}
export default function Employees({ wizard = false }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const id = params.get("id") || "",
    tab = Number(params.get("tab") || 0),
    adding = params.has("new");
  const [filters, filter] = useState<any>({}),
    [cards, view] = useState(false),
    [page, paginate] = useState(0);
  const { data, e, run, load, busy, alerts, reloadFromApi } = usePeople();
  useEffect(() => {
    run(() => load(id));
  }, [id, wizard, adding]);
  if (!data || (id && e?.id !== id))
    return (
      <Card>
        {alerts}
        {busy ? (
          "Loading employee records…"
        ) : (
          <Link to="/employees">Return to directory</Link>
        )}
      </Card>
    );
  const can = (k) => data.access.includes(k),
    all = data.employees,
    c = data.config,
    now = today();
  const count = (fn) => all.filter(fn).length;
  const onboarding = all.filter((x) => x.phase);
  const records = (wizard ? onboarding : all).filter((x) =>
    Object.entries(filters).every(
      ([k, v]) =>
        !v ||
        (k === "search"
          ? [x.name, x.email, x.title, x.id]
              .join(" ")
              .toLowerCase()
              .includes(String(v).toLowerCase())
          : String(x[k]) === v),
    ),
  );
  const visible = records.slice(page * 9, page * 9 + 9);
  const go = (id, tab = 0) => setParams({ id, tab: String(tab) });
  const specs: any[] = [
    ["search", "Search", "text"],
    ["departmentId", "Department", choice(c.departments)],
    [
      "title",
      "Designation",
      names([...new Set(all.map((x) => x.title).filter(Boolean))]),
    ],
    ["typeId", "Employment type", choice(c.types)],
    ["categoryId", "Category", choice(c.categories)],
    [
      "status",
      "Status",
      names([
        "onboarding",
        "active",
        "on_leave",
        "inactive",
        "suspended",
        "resigned",
        "terminated",
      ]),
    ],
    ["shiftId", "Shift", choice(data.shifts)],
    [
      "enrolled",
      "Face status",
      [
        ["true", "Registered"],
        ["false", "Unregistered"],
      ],
    ],
    ["joinDate", "Joining date", "date"],
  ];
  if (wizard) specs.push(["phase", "Onboarding", names(phaseNames)]);
  const exportFile = (f) =>
    run(() =>
      binary(
        "/export/" + f,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: records.map((x) => x.id) }),
        },
        "HRNova-employees." + f,
      ),
    );
  const actions = (x) => (
    <div className={row}>
      <button className="btn-ghost" onClick={() => go(x.id)}>
        {wizard ? "Resume" : "View profile"}
        <ChevronRight size={15} />
      </button>
      {!wizard && (
        <select
          aria-label={"Actions for " + x.name}
          className="input !w-32"
          value=""
          onChange={(ev) => {
            const v = ev.target.value;
            if (v === "wizard")
              navigate("/onboarding?id=" + encodeURIComponent(x.id));
            else go(x.id, Number(v));
          }}
        >
          <option value="">Actions</option>
          {can("edit") && <option value="2">Edit employee</option>}
          {can("onboard") && (
            <option value="wizard">
              {x.phase ? "Onboarding" : "Start onboarding"}
            </option>
          )}
          <option value="4">Attendance & shifts</option>
          {data.admin && (
            <>
              <option value="4">Assign shift</option>
              <option value="4">Register face</option>
            </>
          )}
          {can("lifecycle") && <option value="0">Deactivate employee</option>}
        </select>
      )}
    </div>
  );
  return (
    <div className="min-w-0 space-y-5">
      {busy && (
        <p className={hint} role="status">
          Updating employee records...
        </p>
      )}
      {alerts}
      <fieldset
        disabled={busy}
        className="min-w-0 space-y-5 disabled:opacity-60"
      >
        {adding ? (
          <Basic
            key="create"
            e={null}
            data={data}
            submit={(b) =>
              run(async () => {
                const r = await send("", b);
                await reloadFromApi();
                go(r.id);
              }, "Draft saved.")
            }
            cancel={() => setParams({})}
          />
        ) : id ? (
          <Profile
            key={id}
            {...{ e, data, can, run, load, reloadFromApi, tab, wizard }}
            back={() => setParams({})}
            change={(n) => go(id, n)}
          />
        ) : (
          <>
            <PageHeader
              title={wizard ? "Onboarding" : "Employees"}
              subtitle={
                wizard
                  ? "Track owners, deadlines and required tasks."
                  : "Manage your team and employment records."
              }
              action={
                can("create") && (
                  <button
                    className="btn-primary"
                    onClick={() => setParams({ new: "1" })}
                  >
                    <UserPlus size={16} />
                    {wizard ? "New onboarding" : "Add employee"}
                  </button>
                )
              }
            />
            <Stats
              items={
                wizard
                  ? {
                      "Total onboarding": onboarding.length,
                      ...Object.fromEntries(
                        phaseNames.map((s) => [
                          label(s),
                          count((x) => x.phase === s),
                        ]),
                      ),
                      "Overdue tasks": onboarding.reduce(
                        (a, x) => a + x.overdue,
                        0,
                      ),
                    }
                  : {
                      "Total employees": all.length,
                      Active: count((x) => x.status === "active"),
                      "New joiners": count(
                        (x) =>
                          x.joinDate <= now &&
                          Date.parse(now) - Date.parse(x.joinDate) <
                            30 * 86400000,
                      ),
                      Probation: count(
                        (x) =>
                          !x.confirmationDate &&
                          x.probationEnd >= now &&
                          x.status === "active",
                      ),
                      "On leave": count((x) => x.onLeave),
                      "Pending onboarding": count((x) =>
                        [
                          "draft",
                          "in_progress",
                          "pending_verification",
                        ].includes(x.phase),
                      ),
                      Inactive: count((x) =>
                        [
                          "inactive",
                          "resigned",
                          "terminated",
                          "suspended",
                        ].includes(x.status),
                      ),
                    }
              }
            />
            <Card>
              <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {specs.map(([k, name, t]) => (
                  <Field
                    key={k}
                    name={name}
                    value={filters[k]}
                    type={Array.isArray(t) ? "text" : t}
                    options={Array.isArray(t) ? t : null}
                    placeholder={k === "search" ? "Name, ID, email…" : "All"}
                    set={(v) => {
                      filter({ ...filters, [k]: v });
                      paginate(0);
                    }}
                  />
                ))}
              </div>
              <div className={row + " mt-4"}>
                <button
                  className="btn-ghost"
                  onClick={() => {
                    filter({});
                    paginate(0);
                  }}
                >
                  Clear filters
                </button>
                <span className={hint + " mr-auto"}>
                  {records.length} results
                </span>
                {can("export") &&
                  ["csv", "xlsx"].map((f) => (
                    <button
                      key={f}
                      disabled={!records.length}
                      className="btn-ghost"
                      onClick={() => exportFile(f)}
                    >
                      <Download size={15} />
                      {f === "csv" ? "CSV" : "Excel"}
                    </button>
                  ))}
                <button className="btn-ghost" onClick={() => view(!cards)}>
                  {cards ? (
                    <>
                      <List size={16} />
                      Table
                    </>
                  ) : (
                    <>
                      <LayoutGrid size={16} />
                      Grid
                    </>
                  )}
                </button>
              </div>
            </Card>
            {!visible.length ? (
              <EmptyState
                title="No matching employees"
                hint="Change filters or start an employee draft."
              />
            ) : (
              <div
                className={
                  cards
                    ? grid
                    : "card overflow-hidden divide-y dark:divide-slate-800"
                }
              >
                {visible.map((x) => (
                  <div
                    key={x.id}
                    className={
                      cards
                        ? "card space-y-4 p-5"
                        : "grid items-center gap-4 p-4 text-sm lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto]"
                    }
                  >
                    <button
                      className="flex items-center gap-3 text-left"
                      onClick={() => go(x.id)}
                    >
                      <Avatar name={x.name} size={39} color="#705bee" />
                      <div>
                        <strong className="break-words">{x.name}</strong>
                        <div className={hint}>
                          {x.id} · {x.title}
                        </div>
                      </div>
                    </button>
                    <div>
                      <div>{find(c.departments, x.departmentId)}</div>
                      <div className={hint}>
                        {wizard
                          ? "Owner " + find(all, x.owner)
                          : find(c.categories, x.categoryId)}
                      </div>
                    </div>
                    <div>
                      <Pill s={wizard ? x.phase : x.status} />
                      <div className={hint + " mt-1"}>
                        {wizard ? x.joinDate : find(data.shifts, x.shiftId)}
                      </div>
                    </div>
                    <div>
                      <div className={hint + " mb-1"}>
                        {wizard
                          ? x.pending + " tasks pending · " + x.progress + "% of required tasks"
                          : x.enrolled
                            ? "Face registered"
                            : "No face registration"}
                      </div>
                      {wizard && <Progress value={x.progress} />}
                    </div>
                    {actions(x)}
                  </div>
                ))}
              </div>
            )}
            <div className={row + " justify-end"}>
              <button
                className="btn-ghost"
                disabled={!page}
                onClick={() => paginate(page - 1)}
              >
                Previous
              </button>
              <span className={hint}>
                Page {page + 1} of {Math.ceil(records.length / 9) || 1}
              </span>
              <button
                className="btn-ghost"
                disabled={page * 9 + 9 >= records.length}
                onClick={() => paginate(page + 1)}
              >
                Next
              </button>
            </div>
          </>
        )}
      </fieldset>
    </div>
  );
}
function Basic({ e, data, submit, cancel = null }) {
  const [f, set] = useState(
    e || {
      id: data.prefix + "-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
      joinDate: today(),
    },
  );
  return (
    <Card className="space-y-4">
      <h2 className={title}>{e ? "Basic details" : "New employee draft"}</h2>
      {!e && (
        <Field
          name="Employee ID"
          value={f.id}
          set={(id) => set({ ...f, id })}
        />
      )}
      <Fields
        form={f}
        set={set}
        spec={[
          ["first", "First name"],
          ["middle", "Middle name"],
          ["last", "Last name"],
          ["email", "Official email", "email"],
          ["phone", "Primary phone", "tel"],
          ["joinDate", "Joining date", "date"],
        ]}
      />
      <div className={row}>
        <button
          className="btn-primary"
          onClick={() =>
            submit({
              id: f.id,
              first: f.first,
              middle: f.middle,
              last: f.last,
              email: f.email,
              phone: f.phone,
              joinDate: f.joinDate,
            })
          }
        >
          {e ? "Save basic details" : "Save draft"}
        </button>
        {cancel && (
          <button className="btn-ghost" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
    </Card>
  );
}
function Profile({
  e,
  data,
  can,
  run,
  load,
  reloadFromApi,
  tab,
  wizard,
  back,
  change,
}) {
  const c = data.config,
    all = data.employees,
    w = e.workflow;
  const [step, setStep] = useState(w?.step || 1),
    [tasksDirty, setTasksDirty] = useState(false),
    [invite, setInvite] = useState(""),
    [version, bump] = useState(0);
  const path = "/" + e.id;
  const update = (fn, message = "Saved successfully.") =>
    run(async () => {
      await fn();
      await Promise.all([
        load(e.id).then(() => {
          bump((n) => n + 1);
          setTasksDirty(false);
        }),
        reloadFromApi(),
      ]);
    }, message);
  const action = (section, fields) =>
    update(() => send(path, { ...fields, section }, "PATCH"));
  const workflow = (action, extra = {}) =>
    update(() => send(path + "/workflow", { action, ...extra }));
  const link = () =>
    run(async () => {
      const x = await send(path + "/invite", {});
      setInvite(location.origin + "/activate#" + x.token);
    });
  const canEdit = can("edit");
  const props = {
    e,
    data,
    c,
    all,
    can,
    action,
    update,
    path,
    workflow,
    step,
    setStep,
    run,
  };
  const account = <Account {...props} />;
  const history = (
    <div className="space-y-3">
      {!e.history.length && <p className={hint}>No accessible activity yet.</p>}
      {e.history.map((x) => (
        <Card key={x.id}>
          <strong>{x.action}</strong>
          <p className={hint}>
            {new Date(x.at).toLocaleString()} · {find(all, x.actor)}{" "}
            {x.effective && " · Effective " + x.effective}
          </p>
          <p>{x.reason}</p>
          {x.after && (
            <p className="break-words text-xs">
              {JSON.stringify(x.before)} → {JSON.stringify(x.after)}
            </p>
          )}
        </Card>
      ))}
    </div>
  );
  const overview = (
    <>
      <Card>
        <div className={grid}>
          {[
            ["Official email", e.email],
            ["Joining date", e.joinDate],
            ["Employment type", find(c.types, e.typeId)],
            ["Employee category", find(c.categories, e.categoryId)],
            ["Location", find(c.locations, e.locationId)],
            ["Shift", find(data.shifts, e.shift)],
          ].map(([k, v]) => (
            <div key={k} className="break-words">
              <div className={hint}>{k}</div>
              {v}
            </div>
          ))}
        </div>
      </Card>
      {can("onboard") && (
        <Link className="btn-primary" to={"/onboarding?id=" + e.id}>
          {w ? "Resume onboarding" : "Start onboarding"}
        </Link>
      )}
      {can("personal") && <Upload {...props} photo />}
      {can("lifecycle") && !e.self && <Lifecycle {...props} />}
      <Card>
        <h3 className={title}>Leave history</h3>
        {!e.leave.length && <p className={hint}>No requests.</p>}
        {e.leave.map((l, i) => (
          <div className="py-1 text-sm" key={i}>
            {l.from_date} – {l.to_date} · {l.type} · {l.status}
          </div>
        ))}
      </Card>
    </>
  );
  const basic = canEdit ? (
    <Basic e={e} data={data} submit={(b) => action("basic", b)} />
  ) : null;
  const employment = <Employment {...props} />;
  const personal = e.personal ? <Personal {...props} /> : null;
  const contacts = e.contacts ? <Contacts {...props} /> : null;
  const documents = <Documents {...props} />;
  const salary = <SalaryInfo {...props} />;
  const attendance = <Attendance {...props} />;
  const tasks = <Tasks {...props} />;
  const panel = [
    overview,
    personal,
    <>
      {basic}
      {employment}
    </>,
    contacts,
    attendance,
    salary,
    can("bank") ? <Bank {...props} /> : null,
    documents,
    can("onboard") ? (
      <>
        {tasks}
        <Link className="btn-primary" to={"/onboarding?id=" + e.id}>
          Open wizard
        </Link>
      </>
    ) : null,
    can("onboard") ? history : null,
    <PerformanceSummary employeeId={e.id}/>,
  ];
  const reviewing = w?.status === "pending_verification";
  const blockers = [
    ...e.pending,
    ...(tasksDirty ? ["Save task changes before submitting"] : []),
    ...(reviewing && !can("lifecycle") ? ["Lifecycle permission is required to complete onboarding"] : []),
  ];
  const wizardPanels = [
    basic,
    <>{employment}<PerformanceSummary employeeId={e.id} onboarding/></>,
    <>
      {personal}
      {contacts}
    </>,
    documents,
    salary,
    attendance,
    account,
    <>
      <Card>
        <h2 className={title}>Final review</h2>
        <p>
          {e.name} · {e.email} · {e.joinDate}
        </p>
        <div className={hint} aria-live="polite">
          {blockers.length ? (
            <>
              Outstanding requirements
              <ul className="list-disc pl-5">
                {blockers.map((message, i) => <li key={i}>{message}</li>)}
              </ul>
            </>
          ) : "All required checks complete."}
        </div>
      </Card>
      <fieldset disabled={reviewing && !e.pending.length} onChangeCapture={() => setTasksDirty(true)}>
        {tasks}
      </fieldset>
    </>,
  ];
  return (
    <div className="space-y-4">
      <button className="btn-ghost" onClick={back}>
        <ArrowLeft size={16} />
        {wizard ? "Onboarding" : "All employees"}
      </button>
      <Card className="flex flex-wrap items-center gap-5">
        <Photo e={e} />
        <div className="mr-auto">
          <h2 className="text-xl font-bold">{e.name}</h2>
          <p>
            {e.id} · {e.title} · {find(c.departments, e.departmentId)}
          </p>
          <p className={hint}>
            Reports to {e.managerName || find(all, e.managerId)}
          </p>
        </div>
        <div className="min-w-44 space-y-2">
          <Pill s={e.status} />
          <div className={hint}>
            {e.phase ? label(e.phase) : "Checklist"} · {e.completion ?? e.progress}%
          </div>
          <Progress value={e.completion ?? e.progress} />
        </div>
      </Card>
      {data.admin && e.accountLocked && e.status === "active" && (
        <Card className="space-y-2">
          <button className="btn-primary" onClick={link}>
            Issue one-time activation link
          </button>
          <p className={hint}>
            Expires in one hour. A new link invalidates the previous one. Open
            privately in a signed-out window.
          </p>
          {invite && (
            <input
              className="input"
              readOnly
              value={invite}
              onClick={(ev) => ev.currentTarget.select()}
            />
          )}
        </Card>
      )}
      {wizard ? (
        !can("onboard") ? (
          <Card>Onboarding management permission required.</Card>
        ) : !w || w.status === "cancelled" ? (
          <Card>
            <button className="btn-primary" onClick={() => workflow("start")}>
              Start onboarding
            </button>
          </Card>
        ) : w.status === "completed" ? (
          <Card>
            <Pill s="completed" />{" "}
            <Link className="btn-ghost" to={"/employees?id=" + e.id}>
              View profile
            </Link>
          </Card>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {steps.map((name, i) => (
                <button
                  key={name}
                  className={step === i + 1 ? "btn-primary" : "btn-ghost"}
                  onClick={() => {
                    if (step !== i + 1) setTasksDirty(false);
                    setStep(i + 1);
                  }}
                >
                  {i + 1}. {name}
                </button>
              ))}
            </div>
            <div key={step + "-" + version} className="space-y-4">
              {wizardPanels[step - 1] || (
                <Card>Ask an authorized HR user to complete this step.</Card>
              )}
            </div>
            <Card className="space-y-3">
              <p className={hint}>
                Save each section before moving on. Continue saves your place in
                the wizard.
              </p>
              <div className={row}>
                <button
                  className="btn-ghost"
                  disabled={step === 1}
                  onClick={() => {
                    setTasksDirty(false);
                    setStep(step - 1);
                  }}
                >
                  Back
                </button>
                {step < 8 ? (
                  <button
                    className="btn-primary"
                    onClick={() => {
                      if (reviewing) return setStep(step + 1);
                      return update(async () => {
                        await send(path + "/workflow", {
                          action: "save",
                          step: step + 1,
                        });
                        setStep(step + 1);
                      });
                    }}
                  >
                    Continue
                  </button>
                ) : w.status === "pending_verification" ? (
                  can("lifecycle") && (
                    <button
                      className="btn-primary"
                      disabled={!!blockers.length}
                      onClick={() =>
                        confirm(
                          "Complete onboarding and mark this employee active?",
                        ) && workflow("complete")
                      }
                    >
                      Complete onboarding
                    </button>
                  )
                ) : (
                  <button
                    className="btn-primary"
                    disabled={!!blockers.length}
                    onClick={() => workflow("submit")}
                  >
                    Submit for verification
                  </button>
                )}
                <button
                  className="btn-ghost text-rose-500"
                  onClick={() => {
                    const reason = prompt("Reason for cancelling onboarding");
                    if (reason) workflow("cancel", { reason });
                  }}
                >
                  Cancel onboarding
                </button>
              </div>
            </Card>
          </>
        )
      ) : (
        <>
          <div className={row}>
            {tabs.map(
              (name, i) =>
                panel[i] && (
                  <button
                    key={name}
                    className={tab === i ? "btn-primary" : "btn-ghost"}
                    onClick={() => change(i)}
                  >
                    {name}
                  </button>
                ),
            )}
          </div>
          <div key={tab + "-" + version} className="space-y-4">
            {panel[tab] || <Card>Restricted section.</Card>}
          </div>
        </>
      )}
    </div>
  );
}
function Employment({ e, c, all, can, action }) {
  const [f, set] = useState({
    ...e,
    department_id: e.departmentId,
    effective: today(),
  });
  const spec = [
    ["department_id", "Department", choice(c.departments)],
    ["designationId", "Designation", choice(c.designations)],
    ["typeId", "Employment type", choice(c.types)],
    ["categoryId", "Employee category", choice(c.categories)],
    [
      "managerId",
      "Reporting manager",
      choice(
        all.filter(
          (x) => x.id !== e.id && ["admin", "manager"].includes(x.role),
        ),
      ),
    ],
    ["locationId", "Work location", choice(c.locations)],
    ["workMode", "Work mode", names(["Office", "Remote", "Hybrid"])],
    ["probationDays", "Probation (days)", "number"],
    ["probationEnd", "Probation completion", "date"],
    ["confirmationDate", "Confirmation date", "date"],
    ["contractStart", "Contract start", "date"],
    ["contractEnd", "Contract end", "date"],
    ["notice", "Notice (days)", "number"],
    ["effective", "Effective date", "date"],
  ];
  return (
    <Card className="space-y-4">
      <h3 className={title}>Employment</h3>
      <Fields form={f} set={set} spec={spec} disabled={!can("edit")} />
      {can("edit") && (
        <button
          className="btn-primary"
          onClick={() =>
            action(
              "employment",
              Object.fromEntries(spec.map(([k]) => [k, f[String(k)]])),
            )
          }
        >
          Save employment
        </button>
      )}
    </Card>
  );
}
function Personal({ e, action, can }) {
  const [f, set] = useState(e.personal);
  return (
    <Card className="space-y-4">
      <h3 className={title}>Personal information</h3>
      <p className={hint}>
        Optional. Record only information required for an authorized business
        purpose. Saving an empty form completes the review.
      </p>
      <Fields
        form={f}
        set={set}
        disabled={!can("personal")}
        spec={[
          ["dob", "Date of birth", "date"],
          "gender",
          "bloodGroup",
          "maritalStatus",
          ["personalEmail", "Personal email", "email"],
          ["alternate", "Alternate phone"],
          "currentAddress",
          "permanentAddress",
          "city",
          "state",
          "postalCode",
          "country",
        ]}
      />
      {can("personal") && (
        <button className="btn-primary" onClick={() => action("personal", f)}>
          Save personal review
        </button>
      )}
    </Card>
  );
}
function Contacts({ e, can, action }) {
  const [list, set] = useState(e.contacts);
  return (
    <Card className="space-y-4">
      <h3 className={title}>Emergency contacts</h3>
      {!list.length && <p className={hint}>No contacts saved.</p>}
      {list.map((x, i) => (
        <div
          key={i}
          className="space-y-3 rounded-xl border p-4 dark:border-slate-700"
        >
          <Fields
            form={x}
            disabled={!can("contacts")}
            set={(v) => set(list.map((y, j) => (j === i ? v : y)))}
            spec={["name", "relationship", "phone", "alternate", "address"]}
          />
          <label>
            <input
              type="radio"
              disabled={!can("contacts")}
              checked={x.primary}
              onChange={() =>
                set(list.map((y, j) => ({ ...y, primary: j === i })))
              }
            />{" "}
            Primary contact
          </label>
          {can("contacts") && (
            <button
              className="btn-ghost text-rose-500"
              onClick={() =>
                confirm("Remove this emergency contact?") &&
                set(list.filter((y, j) => i !== j))
              }
            >
              Remove
            </button>
          )}
        </div>
      ))}
      {can("contacts") && (
        <div className={row}>
          <button
            className="btn-ghost"
            onClick={() => set([...list, { primary: !list.length }])}
          >
            Add contact
          </button>
          <button
            className="btn-primary"
            onClick={() => action("contacts", { contacts: list })}
          >
            Save contacts
          </button>
        </div>
      )}
    </Card>
  );
}
function Bank({ e, action, path, run }) {
  const [f, set] = useState<any>(e.bank ? null : {});
  return (
    <Card className="space-y-4">
      <h3 className={title}>Restricted payroll details</h3>
      <p className={hint}>
        Use synthetic data only. Access and changes are audited. Leave
        unnecessary identifiers blank.
      </p>
      {f ? (
        <>
          <Fields
            form={f}
            set={set}
            spec={[
              ["holder", "Account holder"],
              ["bank", "Bank name"],
              ["account", "Account number"],
              ["ifsc", "IFSC"],
              "branch",
              ["method", "Payment method"],
              ["pan", "PAN"],
              ["uan", "UAN"],
              ["esi", "ESI number"],
              ["other", "Other statutory ID"],
            ]}
          />
          <button
            className="btn-primary"
            onClick={() =>
              confirm("Save restricted information?") && action("bank", f)
            }
          >
            Save encrypted details
          </button>
          {e.bank && (
            <button className="btn-ghost" onClick={() => set(null)}>
              Hide
            </button>
          )}
        </>
      ) : (
        <>
          <div className={grid}>
            {Object.entries(e.bank).map(([k, v]) =>
              v ? (
                <p key={k}>
                  {label(k)} · {String(v)}
                </p>
              ) : null,
            )}
          </div>
          <button
            className="btn-ghost"
            onClick={() =>
              run(async () => set(await send(path + "/reveal", {})))
            }
          >
            Reveal for editing
          </button>
        </>
      )}
    </Card>
  );
}
function Lifecycle({ e, action }) {
  const [f, set] = useState<any>({ effective: today() });
  if (!e.transitions.length) return null;
  return (
    <Card className="space-y-4">
      <h3 className={title}>Employment status</h3>
      <Fields
        form={f}
        set={set}
        spec={[
          ["status", "New status", names(e.transitions)],
          ["effective", "Effective date", "date"],
          "reason",
        ]}
      />
      <button
        className="btn-ghost"
        disabled={!f.status || !f.reason}
        onClick={() =>
          confirm("Change employment status for " + e.name + "?") &&
          action("status", f)
        }
      >
        Confirm status change
      </button>
    </Card>
  );
}
function Account({ e, data, action, all }) {
  const [role, set] = useState(e.role);
  return (
    <Card className="space-y-4">
      <h3 className={title}>Account permissions</h3>
      <p className={hint}>
        Department · {find(data.config.departments, e.departmentId)}. Reporting
        manager · {find(all, e.managerId)}. Employees see their own profile.
        Managers may view direct reports. Additional access is granted
        separately in Settings.
      </p>
      <Field
        name="Role"
        value={role}
        options={names(["employee", "manager"])}
        set={set}
        disabled={!data.admin}
      />
      {data.admin && (
        <button
          className="btn-primary"
          onClick={() => action("account", { role })}
        >
          Confirm account role
        </button>
      )}
      <p className={hint}>
        New accounts remain locked until a one-time activation link is redeemed.
      </p>
    </Card>
  );
}
function Tasks({ e, all, can, workflow, step }) {
  const [f, set] = useState<any>({ owner: e.owner, tasks: e.tasks, add: "" });
  const choices = choice(all.filter((x) => x.status === "active"));
  if (!e.workflow) return null;
  return (
    <Card className="space-y-4">
      <h3 className={title}>Required tasks · {e.progress}%</h3>
      <Progress value={e.progress} />
      <Field
        name="HR owner"
        value={f.owner}
        set={(v) => set({ ...f, owner: v })}
        options={choices}
      />
      {f.tasks.map((t, i) => {
        const patch = (changes) =>
          set({
            ...f,
            tasks: f.tasks.map((x, j) => (i === j ? { ...x, ...changes } : x)),
          });
        return (
          <div key={t.id} className={grid}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={!!t.done}
                onChange={(ev) => patch({ done: ev.target.checked })}
              />
              {t.label} {t.required !== false ? "*" : ""}
            </label>
            <Field
              name="Responsible user"
              value={t.assignee}
              set={(v) => patch({ assignee: v })}
              options={choices}
            />
            <Field
              name="Deadline"
              type="date"
              value={t.due}
              set={(v) => patch({ due: v })}
            />
          </div>
        );
      })}
      {can("onboard") && (["draft", "in_progress"].includes(e.phase) ||
        (e.phase === "pending_verification" && e.pending.length > 0)) && (
        <>
          <Field
            name="Add required task"
            value={f.add}
            set={(add) => set({ ...f, add })}
          />
          <button
            className="btn-primary"
            onClick={() => workflow("save", { ...f, step })}
          >
            {e.phase === "pending_verification" ? "Save tasks and return to In Progress" : "Save tasks"}
          </button>
        </>
      )}
    </Card>
  );
}
function SalaryInfo({ e, run, update }) {
  const [d, set] = useState<any>(),
    [err, warn] = useState("");
  const load = () =>
    req("/api/payroll")
      .then(set)
      .catch((x) => warn(x.message));
  useEffect(() => {
    void load();
  }, []);
  if (!d) return <Card>{err || "Loading payroll…"}</Card>;
  const own = d.actor === e.id,
    can = e.salaryAccess || own || d.access.includes("reports");
  return (
    <>
      <Card>
        <h3 className={title}>Salary and payslips</h3>
        <p className={hint}>
          {e.salary === undefined
            ? "Salary configuration restricted."
            : e.salary
              ? "A salary revision covers the joining date."
              : "A salary revision is needed for the joining date."}
        </p>
        {d.runs
          .filter((x) => x.employeeId === e.id)
          .map((x) => (
            <div className={row + " py-2"} key={x.id}>
              {x.period} <Pill s={x.status} />
              {(own || d.access.includes("slips")) &&
                ["approved", "paid"].includes(x.status) && (
                  <button
                    className="btn-ghost"
                    onClick={() =>
                      run(() =>
                        payrollDownload(
                          "pdf/" + encodeURIComponent(x.id),
                          "HRNova-" + x.period + ".pdf",
                        ),
                      )
                    }
                  >
                    Download payslip
                  </button>
                )}
            </div>
          ))}
        <Link to="/payroll" className="btn-ghost">
          Open Payroll
        </Link>
      </Card>
      {can && (
        <Salary
          employeeId={e.id}
          structures={d.structures}
          canEdit={e.salaryAccess}
          post={(path, b) =>
            update(async () => {
              await req("/api/payroll" + path, {
                method: "POST",
                body: JSON.stringify(b),
              });
            }, "Salary revision saved.")
          }
        />
      )}
    </>
  );
}
function Attendance({ e, data, update }) {
  const [shift, set] = useState(e.shift || ""),
    [history, show] = useState([]),
    [policy, policySet] = useState<any>();
  useEffect(() => {
    api
      .attendanceGet<any>("/employees/" + e.id + "/history")
      .then((x) => show(x.days))
      .catch(() => {});
    if (e.canShift || data.admin)
      api
        .attendanceGet<any>("/settings")
        .then((x) => policySet(x.settings))
        .catch(() => {});
  }, []);
  return (
    <>
      <Card className="space-y-3">
        <h3 className={title}>Attendance & shifts</h3>
        <p className={hint}>
          {e.enrolled ? "Face registered" : "No face registered"} · Authorized
          manual check-in and check-out are available without enrollment. Face
          liveness is unverified.
        </p>
        <p className={hint}>
          Payroll overtime eligibility and rates are configured in Salary
          Structures. {policy?.timezone || "Asia/Kolkata"} ·{" "}
          <Link className="text-brand-500" to="/settings">
            Attendance policy
          </Link>
        </p>
        <Field
          name="Assigned shift"
          value={shift}
          options={choice(data.shifts)}
          set={set}
          disabled={!e.canShift}
        />
        {e.canShift && (
          <button
            className="btn-primary"
            onClick={() =>
              update(() =>
                api.attendancePut("/employees/" + e.id + "/shift", {
                  shiftId: shift,
                }),
              )
            }
          >
            Assign shift
          </button>
        )}
        {e.shiftHistory.map((x) => (
          <p key={x.at} className={hint}>
            {new Date(x.at).toLocaleString()} · {find(data.shifts, x.shiftId)}
          </p>
        ))}
        <h4 className="font-semibold">Work history</h4>
        {history.map((x) => (
          <p className={hint} key={x.workDate}>
            {x.workDate} · {((x.summary.regularMs || 0) / 3600000).toFixed(2)} h
            regular ·{" "}
            {(
              (e.ot.find((o) => o.work_date === x.workDate)?.overtime_ms || 0) /
              3600000
            ).toFixed(2)}{" "}
            h approved overtime
          </p>
        ))}
      </Card>
      {e.status === "active" && e.canEnroll && (
        <Card>
          <FaceEnrollmentPanel
            employeeId={e.id}
            employeeName={e.name}
            canManage
          />
        </Card>
      )}
    </>
  );
}
function Upload({ path, update, c, e, photo = false }) {
  const [file, setFile] = useState<File>(),
    [f, set] = useState<any>({});
  return (
    <Card className="space-y-3">
      <h3 className={title}>
        {photo ? "Profile photo" : "Upload private document"}
      </h3>
      {!photo && (
        <Fields
          form={f}
          set={set}
          spec={[
            "name",
            ["category", "Document category", choice(c.documents)],
            ["expiry", "Expiry date", "date"],
            [
              "replaces",
              "Replace current version",
              choice(
                e.documents.filter(
                  (x) => !x.replacedBy && x.category === f.category,
                ),
              ),
            ],
          ]}
        />
      )}
      <p className={hint}>
        {photo
          ? "JPEG or PNG up to 1 MB"
          : "Simple PDF, JPEG or PNG up to 5 MB"}
      </p>
      <input
        className="input"
        type="file"
        accept={
          photo
            ? "image/jpeg,image/png"
            : "image/jpeg,image/png,application/pdf"
        }
        onChange={(ev) => setFile(ev.target.files[0])}
      />
      <button
        disabled={!file}
        className="btn-primary"
        onClick={() =>
          update(() =>
            binary(
              path +
                "/files?" +
                new URLSearchParams(photo ? { photo: "1" } : f),
              {
                method: "POST",
                headers: { "Content-Type": file.type },
                body: file,
              },
            ),
          )
        }
      >
        Upload {photo ? "photo" : "document"}
      </button>
    </Card>
  );
}
function Documents(props) {
  const { e, c, all, path, can, update, run } = props;
  return (
    <>
      {can("upload") && <Upload {...props} />}
      <Card className="space-y-4">
        <h3 className={title}>Document checklist</h3>
        {e.workflow?.requiredDocuments.map((k) => (
          <div key={k} className={row}>
            {find(c.documents, k)}{" "}
            <Pill
              s={
                e.documents.find((x) => x.category === k && !x.replacedBy)
                  ?.status || "pending"
              }
            />
          </div>
        ))}
        {!e.documents.length && <p className={hint}>No documents uploaded.</p>}
        {e.documents.map((x) => (
          <div
            className="space-y-2 border-t pt-3 dark:border-slate-700"
            key={x.id}
          >
            <strong>
              {x.name} · {find(c.documents, x.category)}
            </strong>{" "}
            <Pill s={x.status} />
            <p className={hint}>
              Uploaded {new Date(x.uploadedAt).toLocaleString()} by{" "}
              {find(all, x.uploadedBy)}{" "}
              {x.verifiedBy && " · Verified by " + find(all, x.verifiedBy)}{" "}
              {x.expiry && " · Expires " + x.expiry}{" "}
              {x.replacedBy && " · Previous version"}
            </p>
            <div className={row}>
              <button
                className="btn-ghost"
                onClick={() =>
                  run(() =>
                    binary(
                      path + "/files/" + x.id,
                      {},
                      x.name + "." + x.type.split("/")[1],
                    ),
                  )
                }
              >
                Download
              </button>
              {can("verify") &&
                !x.replacedBy &&
                ["under_review", "verified", "rejected"].map((status) => (
                  <button
                    className="btn-ghost"
                    key={status}
                    onClick={() =>
                      update(() =>
                        send(path + "/files/" + x.id, { status }, "PATCH"),
                      )
                    }
                  >
                    {label(status)}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </Card>
    </>
  );
}
export function PeopleSettings() {
  const { data, run, load, busy, alerts, reloadFromApi } = usePeople();
  const [kind, choose] = useState("categories"),
    [f, set] = useState<any>({});
  useEffect(() => {
    run(() => load());
  }, []);
  if (!data) return <Card>{alerts}Loading employee settings…</Card>;
  const groups = {
    departments: "Departments",
    designations: "Designations",
    categories: "Employee categories",
    types: "Employment types",
    locations: "Work locations",
    documents: "Document categories",
    templates: "Onboarding checklist",
    prefix: "Employee ID prefix",
    access: "Employee permissions",
  };
  const save = () =>
    run(async () => {
      await send("/settings", { ...f, kind });
      await load();
      await reloadFromApi();
      set({});
    }, "Employee settings saved.");
  return (
    <Card className="mt-6 space-y-4">
      <h2 className={title}>Employee management</h2>
      {alerts}
      <fieldset disabled={busy} className="space-y-4">
        <Field
          name="Configuration"
          options={Object.entries(groups)}
          value={kind}
          set={(k) => {
            choose(k);
            set({});
          }}
        />
        {kind === "access" ? (
          <>
            <Field
              name="Account"
              value={f.employeeId}
              options={choice(data.employees.filter((x) => x.role !== "admin"))}
              set={(id) =>
                set({
                  employeeId: id,
                  rights:
                    data.grants.find((x) => x.employeeId === id)?.rights || [],
                })
              }
            />
            <p className={hint}>
              Directory grants company-wide profile visibility. Personal,
              emergency, financial and document permissions are separate. Grant
              only the required combination. Payroll and attendance permissions
              are configured separately.
            </p>
            {f.employeeId && (
              <div className={grid}>
                {data.accessKeys.map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={f.rights.includes(k)}
                      onChange={(ev) =>
                        set({
                          ...f,
                          rights: ev.target.checked
                            ? [...f.rights, k]
                            : f.rights.filter((x) => x !== k),
                        })
                      }
                    />{" "}
                    {label(k)}
                  </label>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {kind !== "prefix" && (
              <Field
                name="Edit existing or add new"
                placeholder="Add new"
                options={data.config[kind].map((x) => [
                  x.id,
                  x.name + (x.active === false ? " (inactive)" : ""),
                ])}
                value={f.id}
                set={(id) =>
                  set(data.config[kind].find((x) => x.id === id) || {})
                }
              />
            )}
            <Field
              name={
                kind === "prefix"
                  ? "ID prefix (currently " + data.prefix + ")"
                  : "Name"
              }
              value={f.name}
              set={(name) => set({ ...f, name })}
            />
            {kind !== "prefix" && (
              <label>
                <input
                  type="checkbox"
                  checked={f.active !== false}
                  onChange={(ev) => set({ ...f, active: ev.target.checked })}
                />{" "}
                Active{" "}
              </label>
            )}
            {["templates", "documents"].includes(kind) && (
              <label>
                <input
                  type="checkbox"
                  checked={!!f.required}
                  onChange={(ev) => set({ ...f, required: ev.target.checked })}
                />{" "}
                Required for new drafts
              </label>
            )}
          </>
        )}
        <div>
          <button className="btn-primary" onClick={save}>
            Save configuration
          </button>
        </div>
      </fieldset>
    </Card>
  );
}
export function Activation() {
  const [password, set] = useState(""),
    [error, warn] = useState(""),
    [done, finish] = useState(false);
  return (
    <main className="mx-auto max-w-md p-6 pt-24">
      <Card className="space-y-4">
        <h1 className="text-xl font-bold text-brand-600">
          HRNova · Activate account
        </h1>
        {done ? (
          <Link to="/login">Account activated. Sign in</Link>
        ) : (
          <>
            <Field
              name="New password (12 or more characters)"
              type="password"
              value={password}
              set={set}
            />
            <p role="alert">{error}</p>
            <button
              className="btn-primary"
              onClick={async () => {
                try {
                  await req("/api/auth/activate", {
                    method: "POST",
                    body: JSON.stringify({
                      password,
                      token: location.hash.slice(1),
                    }),
                  });
                  history.replaceState(null, "", "/activate");
                  finish(true);
                } catch (x) {
                  warn(x.message);
                }
              }}
            >
              Activate account
            </button>
          </>
        )}
      </Card>
    </main>
  );
}
