import { useState, useEffect } from "react";
import { Wallet, Download, RefreshCw } from "lucide-react";
import { Card, PageHeader } from "../components/ui";
import { req, apiConfigured, payrollDownload } from "../lib/api";
import { useData } from "../lib/store";
const rupees = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    (v || 0) / 100,
  );
const hours = (n) => ((n || 0) / 3600000).toFixed(2) + " h";
const date = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
}).format(new Date());
const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";
const muted = "text-sm text-slate-500 dark:text-slate-400";
const tabs = [
  "Overview",
  "Salary Structures",
  "Payroll Runs",
  "Payslips",
  "Payroll Settings",
];
const statusName = (s) =>
  s === "review" ? "Under Review" : s[0].toUpperCase() + s.slice(1);
const fields = {
  "Earnings per wage period": [
    "Basic",
    "HRA",
    "Dearness allowance",
    "Travel allowance",
    "Medical allowance",
    "Special allowance",
    "Other earnings",
    "Bonus",
    "Incentives",
  ],
  "Monthly employee deductions": [
    "PF",
    "ESI",
    "Professional tax",
    "TDS",
    "Advance recovery",
    "Loan recovery",
    "Other deduction",
  ],
  "Monthly employer contributions": [
    "Employer PF",
    "Employer ESI",
    "Other contribution",
  ],
};
function Field({ label, children }) {
  return (
    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
      {label}
      <div className="mt-1">{children}</div>
    </label>
  );
}
function Input({ label, value, onChange, type = "text", placeholder = "" }) {
  return (
    <Field label={label}>
      <input
        className="input"
        placeholder={placeholder}
        type={type}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}
function Select({ label, value, onChange, options }) {
  return (
    <Field label={label}>
      <select
        className="input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </Field>
  );
}
function Check({ label, checked, onChange }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={!!checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
function Breakdown({ values }) {
  return (
    <div className="space-y-1 text-sm">
      {Object.entries(values || {})
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div className="flex justify-between gap-3" key={k}>
            <span>{k}</span>
            <strong>{rupees(Number(v))}</strong>
          </div>
        ))}
    </div>
  );
}
export function Salary({ employeeId, structures, post, canEdit }) {
  const list = structures.filter((x) => x.employeeId === employeeId);
  const [form, set] = useState<any>({
    mode: "monthly",
    effective: date.slice(0, 7) + "-01",
    values: {},
    eligible: false,
  });
  const prop = (k) => ({
    value: form[k],
    onChange: (v) => set({ ...form, [k]: v }),
  });
  const load = (s) =>
    set({
      ...s,
      values: Object.fromEntries(
        Object.entries({ ...s.wages, ...s.withheld, ...s.contributions }).map(
          ([k, v]) => [k, (Number(v) / 100).toFixed(2)],
        ),
      ),
      rate: s.rate == null ? "" : s.rate / 100,
      ctc: s.ctc / 100,
      confirmed: false,
    });
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="mb-3 font-bold">Salary revision history</h2>
        {!list.length && (
          <p className={muted}>No saved structures for this employee.</p>
        )}
        {list.map((s) => (
          <details className="border-b py-3 dark:border-slate-700" key={s.id}>
            <summary className="cursor-pointer text-sm">
              {s.effective} · {s.mode} · Gross {rupees(s.gross)} · Annual CTC{" "}
              {rupees(s.ctc)}
            </summary>
            <div className={grid + " my-3"}>
              <Breakdown values={s.wages} />
              <Breakdown values={s.withheld} />
              <Breakdown values={s.contributions} />
            </div>
            {canEdit && (
              <button className="btn-ghost" onClick={() => load(s)}>
                Copy for revision
              </button>
            )}
          </details>
        ))}
      </Card>
      {canEdit && (
        <Card className="space-y-4">
          <h2 className="font-bold">New salary revision</h2>
          <p className={muted}>
            Enter INR. The latest revision effective on each day applies.
            Deductions and contributions use the final revision of the month.
            This leaves the directory salary unchanged.
          </p>
          <div className={grid}>
            <Input label="Effective date" type="date" {...prop("effective")} />
            <Select
              label="Wage basis"
              options={[
                ["monthly", "Monthly"],
                ["daily", "Daily"],
              ]}
              {...prop("mode")}
            />
            <Input label="Annual CTC (optional)" {...prop("ctc")} />
          </div>
          {Object.entries(fields).map(([name, keys]) => (
            <section key={name}>
              <h3 className="my-2 font-semibold">{name}</h3>
              <div className={grid}>
                {keys.map((k) => (
                  <Input
                    key={k}
                    label={k}
                    placeholder="0.00"
                    value={form.values[k]}
                    onChange={(v) =>
                      set({ ...form, values: { ...form.values, [k]: v } })
                    }
                  />
                ))}
              </div>
            </section>
          ))}
          <div className={grid}>
            <Input label="Other earnings label" {...prop("other")} />
            <Check
              label="Eligible for approved overtime"
              checked={form.eligible}
              onChange={prop("eligible").onChange}
            />
            <Input
              label="Employee OT rate per hour"
              placeholder="Use shift or company rate"
              {...prop("rate")}
            />
          </div>
          <Check
            label="HR / finance authorized the statutory amounts and eligibility for this employee"
            checked={form.confirmed}
            onChange={prop("confirmed").onChange}
          />
          <button
            className="btn-primary"
            disabled={!employeeId}
            onClick={() => post("/structures", { ...form, employeeId })}
          >
            Save revision
          </button>
        </Card>
      )}
    </div>
  );
}
function Settings({ data, people, post }) {
  const [p, set] = useState(data.settings);
  const [id, pick] = useState("");
  const prop = (k) => ({ value: p[k], onChange: (v) => set({ ...p, [k]: v }) });
  const grants = p.grants[id] || [];
  return (
    <Card className="space-y-5">
      <h2 className="font-bold">Company and pay policy</h2>
      <p className={muted}>
        Synthetic testing only. No statutory rates are preset. Calendar
        proration includes weekly offs and holidays. Working-day proration
        excludes both. Daily wages use scheduled days.
      </p>
      <div className={grid}>
        <Input label="Company" {...prop("company")} />
        <Input label="Company address" {...prop("address")} />
        <Select
          label="Monthly proration"
          options={[
            ["working", "Scheduled working days"],
            ["calendar", "Calendar days"],
          ]}
          {...prop("basis")}
        />
      </div>
      <h3 className="font-semibold">Approved overtime</h3>
      <p className={muted}>
        Employee rate takes priority over shift rate, then the company rule. The
        multiplier uses gross wage per day divided by hours per day.
      </p>
      <div className={grid}>
        <Select
          label="Company rule"
          options={[
            ["fixed", "Fixed hourly rate"],
            ["multiplier", "Hourly salary multiplier"],
          ]}
          {...prop("rule")}
        />
        {p.rule === "fixed" ? (
          <Input label="Hourly rate (INR)" {...prop("rate")} />
        ) : (
          <>
            <Input label="Multiplier" {...prop("multiplier")} />
            <Input label="Hours per day" {...prop("hours")} />
          </>
        )}
        {data.shifts.map((s) => (
          <Input
            key={s.id}
            label={s.name + " shift rate"}
            placeholder="Company rule"
            value={p.shiftRates[s.id]}
            onChange={(v) =>
              set({ ...p, shiftRates: { ...p.shiftRates, [s.id]: v } })
            }
          />
        ))}
      </div>
      <h3 className="font-semibold">Payroll access</h3>
      <Check
        checked={p.separate}
        label="Require an approver who did not prepare the run"
        onChange={prop("separate").onChange}
      />
      <Select
        label="Grant company-wide access"
        value={id}
        onChange={pick}
        options={[
          ["", "Choose a non-admin account"],
          ...people
            .filter((x) => x.role !== "admin")
            .map((x) => [x.id, x.name]),
        ]}
      />
      {id && (
        <div className={grid}>
          {Object.entries({
            structure: "Manage structures",
            generate: "Prepare payroll",
            review: "Review and reject",
            approve: "Approve payroll",
            pay: "Record payments",
            slips: "All payslips",
            reports: "Reports and exports",
          }).map(([k, label]) => (
            <Check
              key={k}
              label={label}
              checked={grants.includes(k)}
              onChange={(v) =>
                set({
                  ...p,
                  grants: {
                    ...p.grants,
                    [id]: v ? [...grants, k] : grants.filter((x) => x !== k),
                  },
                })
              }
            />
          ))}
        </div>
      )}
      <button className="btn-primary" onClick={() => post("/settings", p)}>
        Save payroll settings
      </button>
    </Card>
  );
}
function Item({ r, data, post, download, preview = false, slip = false }) {
  const s = r.snapshot,
    a = s.attendance,
    p = s.person,
    can = (k) => data.access.includes(k);
  const [note, setNote] = useState(""),
    [ack, setAck] = useState(false),
    [abs, setAbs] = useState((s.absences || []).join(", ")),
    [amount, setAmount] = useState(
      s.adjustment ? s.adjustment.amount / 100 : "",
    ),
    [original, setOriginal] = useState(s.adjustment?.original || ""),
    [kind, setKind] = useState(
      s.adjustment?.credit === false ? "debit" : "credit",
    );
  const action = (action) =>
    post("/runs/" + r.id, {
      action,
      note,
      ack,
      version: r.version,
      absences: abs.split(/[,\s]+/).filter(Boolean),
      amount,
      original,
      credit: kind === "credit",
    });
  const draft = r.status === "draft",
    review = r.status === "review";
  return (
    <Card>
      <details open={preview}>
        <summary className="cursor-pointer">
          <span className="font-bold">{p.name}</span>{" "}
          <span className={muted}>
            {p.department} · {r.period}
          </span>{" "}
          <span className="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">
            {preview ? "Preview" : statusName(r.status)}
          </span>{" "}
          <strong className="float-right">{rupees(s.net)}</strong>
        </summary>
        <div className="mt-5 space-y-4 clear-both">
          {a ? (
            <>
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-4 dark:bg-white/5">
                {Object.entries({
                  "Calendar days": a.calendar,
                  Scheduled: a.scheduled,
                  Present: a.present,
                  Absent: a.absent,
                  "Paid leave": a.paidLeave,
                  "Unpaid leave": a.unpaidLeave,
                  Holidays: a.holidays,
                  "Weekly offs": a.weeklyOff,
                  Payable: a.payable,
                  "Regular hours": hours(a.regularMs),
                  "Approved eligible OT": hours(a.overtimeMs),
                  "Missing records": a.missing.length,
                }).map(([k, v]) => (
                  <div key={k}>
                    <div className={muted}>{k}</div>
                    <strong>{String(v)}</strong>
                  </div>
                ))}
              </div>
              {!!a.issues.length && (
                <p className="text-rose-500">{a.issues.join(" · ")}</p>
              )}
              {!!a.missing.length && (
                <p className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
                  Review required. Missing scheduled days remain payable.{" "}
                  {a.missing.join(", ")}
                </p>
              )}
            </>
          ) : (
            <p className={muted}>Historical run · No attendance snapshot</p>
          )}
          <div className={grid}>
            <div>
              <h4 className="mb-2 font-bold">Earnings</h4>
              <Breakdown values={s.earned} />
            </div>
            <div>
              <h4 className="mb-2 font-bold">Deductions</h4>
              <Breakdown values={s.deducted} />
            </div>
            <div>
              <h4 className="mb-2 font-bold">Totals</h4>
              <Breakdown
                values={{
                  Gross: s.gross,
                  Deductions: s.total,
                  "Net payable": s.net,
                }}
              />
              <div className={muted}>Employer contributions</div>
              <Breakdown values={s.company} />
            </div>
          </div>
          {s.breakdown?.map((x) => (
            <p className={muted} key={x.structure.id}>
              {x.structure.effective} · {x.structure.mode} gross{" "}
              {rupees(x.structure.gross)} × {x.days} / {x.divisor} · {x.unpaid}{" "}
              unpaid · {x.absent} absent
            </p>
          ))}
          {s.ot?.map((x) => (
            <p key={x.id} className={muted}>
              {x.day} · {hours(x.ms)} at {rupees(x.rate)} / h ·{" "}
              {rupees(x.amount)}
            </p>
          ))}
          {s.adjustment && (
            <p className={muted}>
              Adjustment against {s.adjustment.original} · {s.adjustment.reason}
            </p>
          )}
          {!preview && !slip && !r.legacy && (
            <>
              {r.audit?.map((x, i) => (
                <p key={i} className={muted}>
                  {new Date(x.at).toLocaleString()} · {x.actor} · {x.action}{" "}
                  {x.note}
                </p>
              ))}
              {draft && can("generate") && (
                <details>
                  <summary className="cursor-pointer text-sm font-semibold">
                    Correct draft or adjust an earlier run
                  </summary>
                  <div className={grid + " my-3"}>
                    <Input
                      label="Confirmed absences (YYYY-MM-DD, comma separated)"
                      value={abs}
                      onChange={setAbs}
                    />
                    <Select
                      label="Prior approved payroll"
                      value={original}
                      onChange={setOriginal}
                      options={[
                        ["", "No adjustment"],
                        ...data.runs
                          .filter(
                            (x) =>
                              x.employeeId === r.employeeId &&
                              x.period < r.period &&
                              ["approved", "paid"].includes(x.status),
                          )
                          .map((x) => [x.id, x.period]),
                      ]}
                    />
                    <Select
                      label="Adjustment"
                      options={[
                        ["credit", "Credit"],
                        ["debit", "Recovery"],
                      ]}
                      value={kind}
                      onChange={setKind}
                    />
                    <Input
                      label="Adjustment amount (INR)"
                      value={amount}
                      onChange={setAmount}
                    />
                  </div>
                </details>
              )}
              {r.status !== "paid" && (
                <Input
                  label={
                    r.status === "approved"
                      ? "Synthetic payment reference"
                      : "Review note or correction reason"
                  }
                  value={note}
                  onChange={setNote}
                />
              )}
              {draft && a.missing.length > 0 && can("review") && (
                <Check
                  label="I reviewed the missing dates and authorize keeping them payable"
                  checked={ack}
                  onChange={setAck}
                />
              )}
              <div className="flex flex-wrap gap-2">
                {draft && can("generate") && (
                  <button
                    className="btn-ghost"
                    onClick={() => action("revise")}
                  >
                    Recalculate draft
                  </button>
                )}
                {draft && can("review") && (
                  <button
                    className="btn-primary"
                    onClick={() => action("submit")}
                  >
                    Submit for review
                  </button>
                )}
                {review && can("review") && (
                  <button
                    className="btn-ghost"
                    onClick={() => action("reject")}
                  >
                    Reject to draft
                  </button>
                )}
                {review && can("approve") && (
                  <button
                    className="btn-primary"
                    onClick={() => action("approve")}
                  >
                    Approve
                  </button>
                )}
                {r.status === "approved" && can("pay") && (
                  <button className="btn-primary" onClick={() => action("pay")}>
                    Record payment only
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </details>
      {!preview &&
        ["approved", "paid"].includes(r.status) &&
        (can("slips") || r.employeeId === data.actor) && (
          <button
            className="btn-ghost mt-3"
            onClick={() =>
              download(
                "pdf/" + encodeURIComponent(r.id),
                "HRNova-" + r.period + "-" + p.id + ".pdf",
              )
            }
          >
            <Download size={16} />
            Download PDF
          </button>
        )}
    </Card>
  );
}
export default function Payroll() {
  const { db, reloadFromApi } = useData();
  const [data, set] = useState<any>(),
    [tab, change] = useState(0),
    [period, month] = useState(date.slice(0, 7)),
    [employee, select] = useState(""),
    [department, dept] = useState(""),
    [search, query] = useState(""),
    [status, filter] = useState(""),
    [error, warn] = useState(""),
    [message, notice] = useState(""),
    [busy, wait] = useState(false),
    [preview, show] = useState([]),
    [sheet, report] = useState("Payroll");
  const load = async () => {
    if (!apiConfigured)
      throw Error("Connect to the HRNova API to use Payroll.");
    set(await req("/api/payroll"));
  };
  async function task(fn) {
    wait(true);
    warn("");
    notice("");
    try {
      await fn();
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    task(load);
  }, []);
  useEffect(() => {
    show([]);
  }, [period, employee, department, search, tab, status]);
  const post = (path, b) =>
    task(async () => {
      const response = await req("/api/payroll" + path, {
        method: "POST",
        body: JSON.stringify(b),
      });
      if (b.preview) {
        show(response.preview);
        return;
      }
      show([]);
      await load();
      await reloadFromApi();
      notice("Saved successfully.");
    });
  const download = (path, name) => task(() => payrollDownload(path, name));
  if (!data)
    return (
      <Card>
        {error || "Loading payroll…"}{" "}
        <button
          className="btn-ghost"
          onClick={() => {
            show([]);
            task(load);
          }}
        >
          Retry
        </button>
      </Card>
    );
  const can = (k) => data.access.includes(k);
  const full = ["generate", "review", "approve", "reports", "pay"].some(can);
  const people = db.employees.filter((e) => ["active","on_leave"].includes(e.status)||tab===1&&e.status==="onboarding");
  const matches = (p) =>
    (!department || p.departmentId === department) &&
    p.name.toLowerCase().includes(search.toLowerCase());
  const filtered = people.filter(matches);
  const ids = filtered
    .filter((e) => !employee || employee === e.id)
    .map((e) => e.id);
  const runs = data.runs.filter(
    (r) =>
      (!period || r.period === period) &&
      matches(r.snapshot.person) &&
      (!employee || employee === r.employeeId) &&
      (!status || r.status === status) &&
      (tab !== 3 ||
        (["approved", "paid"].includes(r.status) &&
          (can("slips") || r.employeeId === data.actor))),
  );
  const total = (f, rows = runs) => rows.reduce((v, r) => v + f(r.snapshot), 0);
  const metrics = {
    "Monthly payroll cost": rupees(total((s) => s.cost ?? s.gross)),
    "Employees included": new Set(runs.map((r) => r.employeeId)).size,
    "Gross salary": rupees(total((s) => s.gross)),
    "Approved OT earnings": rupees(total((s) => s.earned.Overtime || 0)),
    "Total deductions": rupees(total((s) => s.total)),
    "Net payable": rupees(total((s) => s.net)),
    "Pending approvals": runs.filter((r) => r.status === "review").length,
    "Paid payroll": rupees(
      total(
        (s) => s.net,
        runs.filter((r) => r.status === "paid"),
      ),
    ),
  };
  const params = new URLSearchParams({
    period,
    employee,
    department,
    search,
    status,
    sheet,
  });
  const chosen = can("structure") || can("reports") ? employee : data.actor;
  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Payroll"
        subtitle="Salary, attendance and monthly settlement in INR"
        action={
          <button className="btn-ghost" onClick={() => task(load)}>
            <RefreshCw size={16} />
            Refresh
          </button>
        }
      />
      <div className="flex flex-wrap gap-2">
        {tabs.map(
          (t, i) =>
            (i !== 4 || data.settings) &&
            (i !== 2 || full) && (
              <button
                key={t}
                className={tab === i ? "btn-primary" : "btn-ghost"}
                onClick={() => {
                  change(i);
                  warn("");
                  notice("");
                }}
              >
                {t}
              </button>
            ),
        )}
      </div>
      {error && (
        <div
          role="alert"
          className="sticky top-16 z-20 rounded-xl bg-rose-100 p-3 text-rose-800"
        >
          {error}
        </div>
      )}
      {message && (
        <div
          role="status"
          className="rounded-xl bg-emerald-500/10 p-3 text-emerald-600"
        >
          {message}
        </div>
      )}
      <fieldset
        disabled={busy}
        className="min-w-0 space-y-4 disabled:opacity-60"
      >
        {tab !== 4 && (
          <Card>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {tab !== 1 && (
                <Input
                  label="Month · clear for history"
                  type="month"
                  value={period}
                  onChange={month}
                />
              )}
              {(full || can("slips") || (tab === 1 && can("structure"))) && (
                <>
                  <Input
                    label="Search employees"
                    value={search}
                    onChange={(v) => {
                      query(v);
                      select("");
                    }}
                  />
                  <Select
                    label="Department"
                    value={department}
                    onChange={(v) => {
                      dept(v);
                      select("");
                    }}
                    options={[
                      ["", "All departments"],
                      ...db.departments.map((d) => [d.id, d.name]),
                    ]}
                  />
                  <Select
                    label="Employee"
                    value={employee}
                    onChange={select}
                    options={[
                      [
                        "",
                        tab === 1
                          ? "Choose employee"
                          : "All matching employees",
                      ],
                      ...filtered.map((e) => [e.id, e.name]),
                    ]}
                  />
                </>
              )}
              {tab !== 1 && (
                <Select
                  label="Status"
                  value={status}
                  onChange={filter}
                  options={[
                    ["", "All statuses"],
                    ...["draft", "review", "approved", "paid"].map((s) => [
                      s,
                      statusName(s),
                    ]),
                  ]}
                />
              )}
            </div>
          </Card>
        )}
        {tab === 0 && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Object.entries(metrics).map(([k, v], i) => (
                <Card
                  key={k}
                  className={
                    i === 0
                      ? "bg-gradient-to-br from-violet-600 to-indigo-600 text-white"
                      : ""
                  }
                >
                  <div className="flex items-center gap-2 text-sm opacity-80">
                    <Wallet size={15} />
                    {k}
                  </div>
                  <div className="mt-2 break-words text-xl font-bold">{v}</div>
                </Card>
              ))}
            </div>
            <Card>
              <h2 className="mb-3 font-bold">Department expenses</h2>
              <p className={muted}>
                Totals include all filtered runs. Finance recognizes approved
                and paid expenses only.
              </p>
              {Array.from(
                new Set<string>(runs.map((r) => r.snapshot.person.department)),
              ).map((d) => (
                <div
                  className="flex justify-between border-b py-3 text-sm dark:border-slate-700"
                  key={d}
                >
                  <span>{d}</span>
                  <strong>
                    {rupees(
                      total(
                        (s) => s.cost ?? s.gross,
                        runs.filter((r) => r.snapshot.person.department === d),
                      ),
                    )}
                  </strong>
                </div>
              ))}
            </Card>
            {can("reports") && (
              <Card className="flex flex-wrap items-end gap-3">
                <Select
                  label="CSV report"
                  value={sheet}
                  onChange={report}
                  options={[
                    "Payroll",
                    "Departments",
                    "Deductions",
                    "Overtime",
                    "SalaryHistory",
                  ].map((x) => [x, x])}
                />
                <button
                  className="btn-ghost"
                  onClick={() =>
                    download("export/csv?" + params, "HRNova-" + sheet + ".csv")
                  }
                >
                  Export CSV
                </button>
                <button
                  className="btn-primary"
                  onClick={() =>
                    download("export/xlsx?" + params, "HRNova-payroll.xlsx")
                  }
                >
                  Excel workbook
                </button>
                <p className={muted}>
                  Salary history covers all revisions for the selected employee
                  or all employees.
                </p>
              </Card>
            )}
          </>
        )}
        {tab === 1 &&
          (chosen ? (
            <Salary
              key={chosen}
              employeeId={chosen}
              structures={data.structures}
              canEdit={can("structure")}
              post={post}
            />
          ) : (
            <Card>Select an employee to manage revisions.</Card>
          ))}
        {tab === 4 && (
          <Settings
            key={data.settings.version}
            data={data}
            people={people}
            post={post}
          />
        )}
        {tab === 2 && can("generate") && (
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold">
                  Prepare payroll · {ids.length} employees
                </h2>
                <p className={muted}>
                  Uses the active employees matching the search and department.
                  Each needs a salary revision.
                </p>
              </div>
              <button
                disabled={!period || !ids.length}
                className="btn-ghost"
                onClick={() => post("/runs", { ids, period, preview: true })}
              >
                Preview payroll
              </button>
              {!!preview.length && (
                <button
                  className="btn-primary"
                  onClick={() => post("/runs", { ids, period })}
                >
                  Generate drafts
                </button>
              )}
            </div>
          </Card>
        )}
        {tab === 2 &&
          preview.map((r) => (
            <Item
              key={r.id}
              r={r}
              data={data}
              post={post}
              download={download}
              preview
            />
          ))}
        {(tab === 2 || tab === 3) &&
          (!runs.length ? (
            <Card>
              No matching {tab === 3 ? "payslips" : "runs"}. Clear the month to
              view history.
            </Card>
          ) : (
            runs.map((r) => (
              <Item
                key={r.id + "-" + r.version}
                r={r}
                data={data}
                post={post}
                download={download}
                slip={tab === 3}
              />
            ))
          ))}
      </fieldset>
    </div>
  );
}
