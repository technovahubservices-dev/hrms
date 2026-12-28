import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";
import { check, sum } from "./payroll.js";
const amount = (n) => (n / 100).toFixed(2);
const hours = (ms) => (ms / 3600000).toFixed(2);
export function pdf(res, r, policy) {
  const s = r.snapshot,
    p = s.person,
    a = s.attendance,
    c = r.legacy ? policy : s.policy;
  const doc = new PDFDocument({ size: "A4", margin: 40 });
  res.type("application/pdf").attachment("HRNova-" + r.period + ".pdf");
  doc.pipe(res);
  doc
    .rect(0, 0, 600, 105)
    .fill("#5943cf")
    .fillColor("white")
    .font("Helvetica-Bold")
    .fontSize(22)
    .text("HRNova", 40, 28)
    .fontSize(13)
    .text("PAYSLIP     " + r.period, 360, 32, { width: 190, align: "right" });
  doc
    .font("Helvetica")
    .fontSize(10)
    .text(c.company + "   /   " + c.address, 40, 69, {
      width: 510,
      height: 30,
    });
  doc
    .fillColor("#232040")
    .font("Helvetica-Bold")
    .fontSize(15)
    .text(p.name + "  /  " + p.id, 40, 122, { width: 505, height: 36 });
  doc
    .font("Helvetica")
    .fontSize(11)
    .text(
      [p.department, p.title, r.status.toUpperCase()].join("    |    "),
      40,
      162,
      { width: 510, height: 27 },
    );
  doc.text(
    a
      ? "Working days: " +
          a.scheduled +
          "     Payable: " +
          a.payable +
          "     Approved OT: " +
          hours(a.overtimeMs) +
          " h"
      : "Legacy record: attendance breakdown unavailable",
    40,
    194,
  );
  let y = 222;
  const line = (name, value, bold = false) => {
    if (bold) doc.rect(40, y - 4, 515, 19).fill("#efedff");
    doc
      .fillColor(bold ? "#503ab8" : "#292744")
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(10)
      .text(name, 48, y, { width: 330, lineBreak: false })
      .text(value, 380, y, { width: 165, align: "right", lineBreak: false });
    y += 18;
  };
  for (const [title, rows, label, total] of [
    ["Earnings", s.earned, "Gross salary", s.gross],
    ["Deductions", s.deducted, "Total deductions", s.total],
  ]) {
    line(title, "INR", true);
    for (const [key, v] of Object.entries(rows))
      if (v)
        line(
          key === "Other earnings"
            ? s.breakdown?.at(-1)?.structure.other || key
            : key,
          amount(v),
        );
    line(label, amount(total), true);
    y += 8;
  }
  line("Net salary", "INR " + amount(s.net), true);
  doc
    .font("Helvetica")
    .fontSize(9)
    .text(
      "Generated from HRNova payroll records. Payment status reflects manual entries.",
      40,
      y + 14,
    );
  return new Promise((resolve, reject) => {
    res.once("finish", resolve);
    doc.once("error", reject);
    doc.end();
  });
}
export function reports(runs, structures, q) {
  const filtered = runs.filter(
    (r) =>
      (!q.period || r.period === q.period) &&
      (!q.status || q.status === r.status) &&
      (!q.department || r.snapshot.person.departmentId === q.department) &&
      (!q.employee || r.employeeId === q.employee) &&
      (!q.search ||
        r.snapshot.person.name
          .toLowerCase()
          .includes(String(q.search).toLowerCase())),
  );
  const rows = [
    [
      "Period",
      "Department",
      "Employee ID",
      "Name",
      "Status",
      "Gross INR",
      "Overtime hours",
      "OT INR",
      "Deductions INR",
      "Employer INR",
      "Net INR",
      "Expense INR",
      "Recorded payment",
      "Reference",
    ],
  ];
  const groups = new Map();
  for (const r of filtered) {
    const s = r.snapshot,
      p = s.person;
    rows.push([
      r.period,
      p.department,
      p.id,
      p.name,
      r.status,
      amount(s.gross),
      hours(s.attendance?.overtimeMs || 0),
      amount(s.earned.Overtime || 0),
      amount(s.total),
      amount(sum(s.company)),
      amount(s.net),
      amount(s.cost),
      r.payment?.at?.toISOString() || "",
      r.payment?.reference || "",
    ]);
    const k = r.period + "|" + p.department + "|" + r.status;
    const row = groups.get(k) || [
      r.period,
      p.department,
      r.status,
      0,
      0,
      0,
      0,
      0,
    ];
    row[3]++;
    row[4] += s.cost;
    row[5] += s.net;
    row[6] += s.earned.Overtime || 0;
    row[7] += s.total;
    groups.set(k, row);
  }
  const details = (key) =>
    filtered.flatMap((r) =>
      Object.entries(r.snapshot[key])
        .filter(([, n]) => n)
        .map(([k, n]) => [
          r.period,
          r.employeeId,
          r.snapshot.person.name,
          r.status,
          k,
          amount(n),
        ]),
    );
  return {
    Payroll: rows,
    Departments: [
      [
        "Month",
        "Department",
        "Status",
        "Count",
        "Cost",
        "Net",
        "OT",
        "Deductions",
      ],
      ...[...groups.values()].map((r) =>
        r.map((v, i) => (i < 4 ? v : amount(v))),
      ),
    ],
    Deductions: [
      ["Period", "ID", "Name", "Status", "Component", "INR"],
      ...details("deducted"),
      ...details("company"),
    ],
    Overtime: [
      ["Period", "ID", "Status", "Work date", "Hours", "Rate", "Amount"],
      ...filtered.flatMap((r) =>
        (r.snapshot.ot || []).map((o) => [
          r.period,
          r.employeeId,
          r.status,
          o.day,
          hours(o.ms),
          amount(o.rate),
          amount(o.amount),
        ]),
      ),
    ],
    SalaryHistory: [
      ["Employee ID", "Effective", "Basis", "Gross", "Annual CTC", "Revision"],
      ...structures
        .filter((s) => !q.employee || q.employee === s.employeeId)
        .map((s) => [
          s.employeeId,
          s.effective,
          s.mode,
          amount(s.gross),
          amount(s.ctc),
          s.id,
        ]),
    ],
  };
}
export async function exportReport(res, runs, structures, req) {
  const data = reports(runs, structures, req.query);
  if (req.params.format === "csv") {
    const name = req.query.sheet || "Payroll";
    check(Object.hasOwn(data, name), "Select report.");
    const quote = (x) =>
      '"' +
      String(x)
        .replace(/^[\s]*[=+@-]/, " '$&")
        .replaceAll('"', '""') +
      '"';
    res
      .attachment("HRNova-" + name + ".csv")
      .send(
        "\uFEFF" + data[name].map((r) => r.map(quote).join(",")).join("\r\n"),
      );
    return;
  }
  check(req.params.format === "xlsx", "Select CSV or Excel.");
  const book = new ExcelJS.Workbook();
  book.creator = "HRNova";
  for (const [name, rows] of Object.entries(data)) {
    const sheet = book.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    sheet.addRows(
      rows.map((row) =>
        row.map((x) =>
          typeof x === "string" && /^\d+\.\d{2}$/.test(x) ? Number(x) : x,
        ),
      ),
    );
    sheet.columns.forEach((c) => (c.width = 22));
    sheet.getRow(1).font = { bold: true, color: { argb: "FF5842BD" } };
  }
  res
    .attachment("HRNova-payroll.xlsx")
    .send(Buffer.from(await book.xlsx.writeBuffer()));
}
