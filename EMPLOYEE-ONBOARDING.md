# Employee management and onboarding

Open [Novora locally](http://localhost:5173/login). The API at http://localhost:4000 uses MongoDB Atlas database `hrms`. The wired application requires both services. All test changes persist.

## Manual acceptance

1. Sign in with the synthetic Admin account shown on the local sign-in page. Under Settings > Employee management, choose a configuration group. Leave the existing selection blank to add an option or select an existing option to rename or deactivate it. Deactivation keeps the ID and history. Checklist items and required document categories are copied into new drafts. Employee ID configuration changes the prefix for suggested IDs. Additional employee permissions are explicit grants.
2. Open People > Onboarding > New onboarding. Employees > Add employee also creates a draft. Use a fresh ID, a unique email such as test-123@example.invalid, a synthetic phone such as +1 202 555 0101 and the first day of the current month as the joining date. Save draft. Reopen via Onboarding > Resume. Use the section save buttons before Continue. Continue records your place. Navigating directly between steps does not save edited fields.
3. Save the employment section. Choose a department, designation, category, employment type and location. For the manager test choose Aarav Mehta. Set a work mode, applicable dates, probation and notice days. The Org Chart uses the selected manager. Effective dates record changes made now, with no scheduled future transitions.
4. Save the personal review. Optional personal fields can remain empty. For a synthetic emergency contact choose Add contact, supply a fictional name, relationship and phone and set exactly one primary. Save contacts.
5. Documents shows the required checklist. A new installation starts with Offer letter required. Upload a synthetic PDF, PNG or JPEG up to 5 MB, name it and choose the matching category. Choose Under review then Verified. To test replacement, upload another version in the same category and select the previous document. Verify the new version. Expired or superseded versions cannot satisfy the requirement. Use Download to check the authorized response.
6. In Salary configuration use the existing Payroll form. Enter a monthly Basic of INR 1000, effective on or before joining. Leave statutory amounts blank and save the revision. Set overtime eligibility here if needed. The legacy directory salary is unchanged.
7. In Attendance configuration choose an active shift and click Assign shift. Review attendance policy in Settings. Enrollment is separate and optional. After activation, authorized operators can use Face Attendance > Manual attendance fallback with a reason. No camera is needed for this walkthrough.
8. Under Account & permissions, an admin confirms Employee or Manager. Managers see their own profiles and direct reports by default. Department assignment is organizational, and does not automatically grant department-wide access. Grant explicit HR access through Settings and salary access in Payroll Settings.
9. Under Final review choose an active HR owner, responsible users and deadlines. Check completed required tasks and Save tasks. Progress counts required checklist tasks. Salary, documents, shift, role, employment and personal review are independently enforced. Resolve outstanding requirements. Submit for verification, then Complete onboarding. Cancellation asks for a reason and preserves the record.
10. The employee is now active but a new login is still locked. Issue the one-time activation link. Open it in a private signed-out window and set a unique password of at least 12 characters. The link expires after one hour, is single-use and is replaced if another link is issued. No invitation email is sent.
11. In Employees check the table, grid, filters and CSV/Excel exports. Review all profile tabs. A profile photo must be PNG or JPEG up to 1 MB. For bank testing use only invented data. Save a dummy account such as 00000000000000, verify masking, then test Reveal for editing with authorization. Never enter real identity, bank or biometric data.
12. Check employee and manager visibility in separate sessions. Confirm restricted tabs and downloads remain inaccessible. In the admin profile view use Employment to change assignments or record confirmation. Close any open attendance session. Under Overview choose Inactive, enter the effective date and a reason and confirm. Check denial of fresh logins, old JWTs and new attendance. Review retained history.

## Repository and API

The implementation extends Novora's existing employee and department records. Starlit's read-only reference patterns came from EmployeeManagement.jsx, workerController.js, Worker.js and settingsController.js. These informed phone normalization, case-insensitive category names, stable IDs, active-only assignment with existing inactive choices preserved and soft deactivation. Novora does not import Starlit data or connect to its services.

New files include server/people.js, server/services/people.js, server/services/privateFiles.js, server/node-tests/people.test.js, server/employee-acceptance.mjs and this guide.

Modified integration files include server/db.js, server/index.js, server/auth.js, server/attendance.js, server/payroll.js, server/package.json, server/package-lock.json, server/.env.example, .gitignore, vite.config.ts, src/App.tsx, src/components/Layout.tsx, src/lib/types.ts, src/lib/store.tsx and src/pages/{Employees,Settings,OrgChart,Dashboard,Payroll}.tsx. A dedicated key was generated in the ignored local server/.env. Keep it private and backed up separately. Replacing it without re-encryption prevents access to existing protected records.

| Method | Path | Operation |
|---|---|---|
| GET, POST | /api/employees | Scoped directory, create locked draft |
| GET, PATCH | /api/employees/:id | Authorized profile and section updates |
| POST | /api/employees/settings | Configuration, prefix and explicit access |
| POST | /api/employees/export/:format | Whitelisted directory CSV or XLSX |
| POST | /api/employees/:id/workflow | Start, save, submit, complete, cancel |
| POST | /api/employees/:id/invite | Issue or replace an activation token |
| POST | /api/auth/activate | Redeem a valid token and set password |
| POST | /api/employees/:id/reveal | Audited financial detail access |
| POST | /api/employees/:id/files | Private upload or replacement |
| GET, PATCH | /api/employees/:id/files/:file | Authorized download or review |

The old generic employee write and permanent delete routes were retired. Existing payroll, shift, leave and face routes remain in use. The new people_settings collection holds configurable categories, types, locations, designations, document categories, checklist items and access grants. employee_documents holds file metadata and versions. employee_history records changes and sensitive access. employees holds draft state, task snapshots, personal details, contacts, encrypted finance data and account lifecycle. employee_shift_assignments retains assignment history. New attendance and payroll records include category references.

## Security and test limits

New records use application validation, explicit Mongoose schemas for new collections, unique indexes and transactions. File bytes and bank data use authenticated AES-256-GCM encryption with record-specific context. Local file names are generated and Vite denies the private directory. Audit events omit banking values. Personal details and contacts are access-controlled but do not have additional field-level encryption. Local files are not replicated by Atlas. File writes and database commits are separate and a failed transaction can leave an orphaned encrypted file.

For production evaluation, consider private object storage with server authorization, managed keys, malware scanning and quarantine, retention controls, access reviews and tested restore procedures. No storage service was connected. Local PDF and image validation is not malware scanning. Existing demo credentials, local HTTP, browser token storage, manual activation delivery and unverified face liveness remain limitations. Full offboarding and final settlement are deferred.

Run npm run build, npm test, npm --prefix server test and git diff --check. The optional node server/employee-acceptance.mjs --synthetic command is a persistent local test. It uses the original synthetic accounts and default options, creates one synthetic employee, uses a generated numeric descriptor, records test attendance, and leaves the employee inactive with history intact. Do not use this fixture against real records. The old SQL _selftest.mjs targets a removed PostgreSQL schema and is not the MongoDB integration suite.
