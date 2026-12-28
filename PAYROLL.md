# Novora payroll acceptance guide

Open [Novora](http://localhost:5173/login) and sign in with the local synthetic Admin account. The frontend uses [the local API](http://localhost:4000/api/health). Payroll writes persist in Atlas `hrms`. Use synthetic identities and amounts only. Recording a payment stores a reference and time. No funds move.

## Existing examples

Select Payroll > Payroll Runs, clear the month and inspect the historical June and July 2026 runs. Legacy records retain their recorded amounts. Their payslips use directory identity details because the legacy format has no identity or attendance snapshot.

The October 2026 Sara Khan example contains two salary revisions and a completed synthetic payment. Open the run to inspect the audit trail. Sign in as `sara@novora.app` with `employee123` to check the employee view. Only her own finalized payslips and salary revisions should appear.

## Prepare a fresh run

1. In Payroll Settings, use the synthetic company details, working-day proration and a fixed hourly rate of 120 INR. Leave separation off for a single-admin walkthrough. Save settings before generating drafts.
2. In Salary Structures choose Rohan Das. Set the effective date to the first day of an unused test month, on or after his joining date. Enter a monthly Basic of 22000 and HRA of 3000. Enable overtime. Leave the employee rate blank to inherit the shift or company rule. Leave all statutory entries at zero. Save revision.
3. Expand the history and use Copy for revision to change the effective date and wage if needed. The newest revision effective on each date wins. Directory salary stays unchanged. Monthly employee deductions and employer contributions use the last applicable revision. Bonuses, incentives and recoveries recur until revised. Use another revision next month to end them.
4. For a daily wage test, choose Daily and enter per-day components. Daily wages use scheduled days. Working-day monthly proration uses scheduled days as its divisor. Calendar monthly proration includes holidays and weekly offs. An unpaid leave day reduces pay once on a scheduled day. Missing records remain payable unless explicitly marked absent.
5. For an optional live attendance test use the current month. Under Settings > Shift Management add an active shift with one standard minute, zero break, After standard duration and Approval required. Assign it in Employees before check-in. Use a synthetic employee with no previous session that day. Use the authorized manual fallback with a reason for each action to avoid biometric data. Check in, wait about three minutes, then check out. In Reports > Attendance & Overtime, apply today's date and employee. Pending and rejected overtime pay zero. Approve the qualifying row. At INR 120/hour two minutes earn INR 4. Actual duration varies. Employee overrides take priority over shift rates and the company rule.
6. For leave, submit a request from the employee account and approve it from a manager or admin account. Choose a scheduled weekday with no attendance. Annual, sick and casual leave count as paid. Test unpaid leave on a separate weekday.
7. In Payroll Runs choose the month and employee. Use Preview payroll. For bulk generation clear the employee and choose a department or all matching employees. Every selected active employee needs a covering salary revision. Existing employee-period records block the whole batch. Preview is read-only. Generate drafts recalculates from current records and creates an individual item per employee in one transaction.
8. Expand a draft. Check hours, missing dates, paid and unpaid leave, rates, gross, deductions, employer contributions and net. Use Correct draft to confirm actual absences by date. Add a reason and choose Recalculate draft. Resolve open sessions, conflicting leave and pending attendance corrections in the attendance module before review. If any source changes, recalculate again.
9. Review all missing dates. Only for this synthetic test, acknowledge payable gaps with an explanation. Choose Submit for review. Add a rejection reason and use Reject to draft to test correction. Recalculate and resubmit. Approve. Approved amounts are locked.
10. In Reports check the outstanding net liability and payroll expense. Enter a synthetic reference such as QA-NOV-01 on the approved Payroll Runs item and choose Record payment only. The liability should fall, recorded payments should rise and the expense should stay unchanged. The cash flow chart groups net payments by recording month.
11. Download the PDF from Payslips. Use Overview to download CSV reports and the Excel workbook. Payroll includes payment status and reference. Salary history includes all revisions for the selected employee or everyone when no employee is selected.
12. To correct an approved or paid amount, generate a later draft for the same employee. Under Correct draft select the prior payroll, credit or recovery, and the amount. Enter the reason and recalculate. Review and approve the new draft. The earlier record remains unchanged.

## Access and limitations

Grant only required company-wide capabilities in Payroll Settings. For two-person testing give a second synthetic account Approve payroll, enable separate approval, then generate a fresh draft. Confirm the preparer cannot approve and the second account can. Revoke test grants afterwards. Preparation, review, approval, recording and reporting rights expose payroll breakdowns. PDF access for other employees requires the separate payslip permission. A manager title alone grants no cross-employee salary access.

These are synthetic policies. Validate statutory amounts, eligibility, deductions, exceptions and retention with HR and finance before any real use. No statutory engine or payment gateway is configured. The app retains demo logins. Liveness is unverified. Keep testing local.

## Storage and validation

Salary components and revisions live in `salary_structures`. The versioned `payroll_settings` documents contain company policy and grants. New `payroll_runs` documents contain the employee item, calculation snapshot, approval history, overtime claims and payment record. PDFs are generated from finalized records on demand. The existing attendance collections supply workdays, shift snapshots and overtime approvals. No separate payslip or expense copy is written.

Run `npm run build`, `npm test`, `npm --prefix server test` and `git diff --check` from the repository root. Do not reseed an existing database to test payroll.
