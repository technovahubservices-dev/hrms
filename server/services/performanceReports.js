import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { ok } from "./people.js";
export function filtered(row, q, staff) {
  const e = staff.find((x) => x.id === row.employeeId);
  const when =
    row.due ||
    (row.period && row.period + "-01") ||
    row.end ||
    row.createdAt ||
    row.created_at;
  const d = when ? new Date(when).toISOString().slice(0, 10) : "";
  return (
    (!q.employeeId || q.employeeId === row.employeeId) &&
    (!q.department || q.department === (row.department || e?.department_id)) &&
    (!q.cycleId || q.cycleId === (row.cycleId || row.id)) &&
    (!q.from || d >= q.from) &&
    (!q.to || d <= q.to) &&
    (!q.manager || q.manager === (row.manager || e?.manager_id)) &&
    (!q.designation || q.designation === (row.designation || e?.title)) &&
    (!q.employeeCategory ||
      q.employeeCategory === (row.employeeCategory || e?.categoryId)) &&
    (!q.type || row.type === q.type) &&
    (!q.status ||
      (q.status === "overdue" ? row.overdue : q.status === row.status))
  );
}
export function tables(data, q) {
  const { employees, departments } = data;
  const select = (r) => filtered(r, q, employees);
  const goals = data.goals.filter(select);
  const who = (r) =>
    r.employee ||
    employees.find((x) => x.id === r.employeeId)?.name ||
    r.employeeId;
  const dept = (r) =>
    departments.find((x) => x.id === r.department)?.name || r.department;
  const detail = (rows) => [
    [
      "Employee",
      "Department",
      "Goal",
      "Type",
      "Cycle",
      "Due",
      "Status",
      "KPI",
      "Unit",
      "Target",
      "Actual",
      "Achievement %",
      "Capped %",
      "Weight %",
      "Weighted score",
    ],
    ...rows.map((g) => [
      who(g),
      dept(g),
      g.name,
      g.type,
      data.cycles.find((x) => x.id === g.cycleId)?.name,
      g.due,
      g.status,
      g.kpiName,
      g.unit,
      g.target,
      g.result.actual,
      g.result.raw ?? "Zero actual",
      g.result.score,
      g.weight,
      g.result.weighted,
    ]),
  ];
  const groups = [...new Set(goals.map(dept))];
  return {
    Employees: detail(goals),
    Departments: [
      ["Department", "Goals", "Completed", "Average capped %"],
      ...groups.map((d) => {
        const rows = goals.filter((g) => dept(g) === d);
        return [
          d,
          rows.length,
          rows.filter((g) => g.status === "completed").length,
          Number(
            (
              rows.reduce((sum, g) => sum + g.result.score, 0) / rows.length
            ).toFixed(2),
          ),
        ];
      }),
    ],
    Company: detail(goals.filter((g) => g.type === "Company")),
    KPIs: detail(goals.filter((g) => g.kpiId)),
    Overdue: detail(goals.filter((g) => g.overdue)),
    Completed: detail(goals.filter((g) => g.status === "completed")),
    Appraisals: [
      ["Employee", "Cycle", "Status", "Score", "Rating", "Feedback"],
      ...data.reviews
        .filter(select)
        .map((r) => [
          who(r),
          r.cycle,
          r.status,
          r.result?.score,
          r.result?.rating || r.rating,
          r.assessment || r.summary,
        ]),
    ],
    Cycles: [
      ["Cycle", "Start", "End", "Status", "Eligible employees"],
      ...data.cycles
        .filter((x) =>
          filtered(
            x,
            { from: q.from, to: q.to, cycleId: q.cycleId },
            employees,
          ),
        )
        .map((x) => [
          x.name,
          x.start,
          x.end,
          x.status,
          x.eligible.filter(
            (id) =>
              (!q.employeeId || q.employeeId === id) &&
              (!q.department ||
                employees.find((e) => e.id === id)?.department_id ===
                  q.department),
          ).length,
        ])
        .filter((x) => x[4]),
    ],
    Development: [
      [
        "Employee",
        "Skill",
        "Objective",
        "Training",
        "Due",
        "Progress",
        "Feedback",
      ],
      ...data.plans
        .filter(select)
        .map((r) => [
          who(r),
          r.skill,
          r.objective,
          r.training,
          r.due,
          r.progress,
          r.feedback,
        ]),
    ],
    Incentives: [
      ["Employee", "Type", "Period", "Amount INR", "Review"],
      ...data.incentives
        .filter((r) => select(r) && r.status === "approved")
        .map((r) => [who(r), r.kind, r.period, r.amount / 100, r.reviewId]),
    ],
  };
}
export async function report(res, data, q, format) {
  const all = tables(data, q);
  ok(
    ["csv", "xlsx"].includes(format) && Object.hasOwn(all, q.report),
    "Select a report.",
  );
  const rows = all[q.report];
  if (format === "csv") {
    const quote = (v) =>
      '"' +
      String(v ?? "")
        .replace(/^\s*[=+@-]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    res
      .attachment("HRNova-" + q.report + ".csv")
      .send(
        "\uFEFF" + rows.map((row) => row.map(quote).join(",")).join("\r\n"),
      );
    return;
  }
  const book = new ExcelJS.Workbook(),
    sheet = book.addWorksheet(q.report, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
  book.creator = "HRNova";
  sheet.addRows(rows);
  sheet.columns.forEach((c) => (c.width = 22));
  sheet.getRow(1).font = { bold: true, color: { argb: "FF6542B8" } };
  res
    .attachment("HRNova-" + q.report + ".xlsx")
    .send(Buffer.from(await book.xlsx.writeBuffer()));
}
export function printReview(res, r) {
  const pdf = new PDFDocument({ margin: 48, size: "A4" });
  res.attachment("HRNova-appraisal.pdf");
  pdf.pipe(res);
  pdf
    .fillColor("#5b42bf")
    .fontSize(23)
    .text("HRNova   /   Performance appraisal")
    .moveDown();
  pdf
    .fillColor("#27213f")
    .fontSize(14)
    .text((r.employee || r.employeeId) + "   /   " + r.cycle);
  pdf
    .moveDown()
    .fontSize(12)
    .text(
      "Rating   " +
        (r.result?.rating || r.rating) +
        "     " +
        (r.result?.score ?? ""),
    );
  const section = (name, body) => {
    if (body !== undefined && body !== null)
      pdf
        .moveDown()
        .font("Helvetica-Bold")
        .text(name)
        .font("Helvetica")
        .text(String(body));
  };
  for (const g of r.goals || [])
    section(
      g.name || g.title,
      g.result
        ? g.result.actual +
            " / " +
            g.target +
            " " +
            g.unit +
            "    |    " +
            g.result.weighted +
            " points"
        : g.progress + "%",
    );
  r.policy?.competencies.forEach((x, i) =>
    section(x.name, r.marks[i] + " / 100"),
  );
  section("Self-assessment", r.self);
  section("Manager assessment", r.assessment || r.summary);
  section("Development", r.development);
  section("HR verification", r.hrNote);
  section("Final feedback", r.finalNote);
  section("Employee acknowledgment", r.acknowledgment);
  return new Promise((resolve, reject) => {
    res.once("finish", resolve);
    pdf.once("error", reject);
    pdf.end();
  });
}
