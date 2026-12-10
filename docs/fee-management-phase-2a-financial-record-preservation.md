# CMS Fee Management — Phase 2A financial record preservation

## Verdict

**Phase 2A acceptance is complete.** The operator reports that all nine isolated V92 PostgreSQL scenarios passed. The 12 essential authenticated application scenarios passed on `cms_qa_restore_app_phase2a02`: eight in the existing Playwright suite and four by direct browser/API verification. Student deletion now rejects financial history, and V92 restricts deletion of the eight financial parent relationships. The original CMS database remains untouched; each existing environment still requires its own reviewed backup, migration plan and explicit approval.

## Confirmed root cause and deletion inventory

- Admin single deletion previously removed receipts, payments and fee assignments before deleting an inactive student: backend `student/service/StudentServiceImpl.java:1373-1436` (pre-change lines 1410-1412). Admin bulk deletion additionally cleared payment revision links before removing those rows: same file, `bulkDeleteStudents` (pre-change lines 1490-1495). The controller exposes `DELETE /api/v1/students/{id}` and `POST /api/v1/students/bulk-delete` (`student/controller/StudentController.java:63-75,420-437`). The old repository methods were explicit financial deletion entry points.
- Teacher deletion is a separate authorized service path: `teacher_student/service/impl/TeacherStudentServiceImpl.java:1153-1232`, exposed by `TeacherStudentController.java:172-177`. It did not explicitly delete financial records, but relied on existing FK behavior and had no clear financial-history error.
- Academic year, class and section services can delete their parents: `academic/academic_year/service/impl/AcademicYearServiceImpl.java:178-206`, `academic/class_room/service/impl/ClassRoomServiceImpl.java:193-211`, `academic/section/service/impl/SectionServiceImpl.java:217-239`. A class also has `CascadeType.ALL` and `orphanRemoval=true` on sections (`academic/class_room/entity/ClassRoom.java:53-58`). No ordinary Admin deletion endpoint was found in `AdminServiceImpl`/Admin controller, but the fee schema had parent cascades from Admin, academic year and class.
- `V28__create_fee_structures_table.sql` defined three parent `ON DELETE CASCADE` foreign keys. `V29__create_student_fees_table.sql` defined five parent cascades. `V30__create_fee_payments_table.sql` already restricted payment → StudentFee deletion, and `V32__create_fee_receipts.sql` has receipt → payment FK. Explicit child deletion in the Admin path circumvented those FK protections.
- Existing `Student.isActive` and linked `User.isActive` are the archive/inactive state. `StudentServiceImpl.updateStudentStatus` updates both in one transaction (`:1318-1364`); the Quick Access credential eligibility check rejects inactive Student/User (`student/access/service/StudentQuickAccessAuthenticationService.java:300-320`); the JWT filter rejects inactive User (`auth/filter/JwtAuthenticationFilter.java:180-194`). There is no need for a duplicate archive column. Authorized Admin fee/receipt services resolve tenant ownership and can access history for an inactive student; the inactive student cannot log in to view it.

## Corrected behavior

| Operation | Previous | Corrected source behavior |
|---|---|---|
| Admin single delete | Deleted fee receipts, payments, fee assignment, enrollment, student and User | Locks the tenant-owned Student; rejects any existing StudentFee with `STUDENT_FINANCIAL_HISTORY`; only an inactive student with no fee assignment can continue through the prior nonfinancial deletion workflow. |
| Admin bulk delete | Deleted financial rows for every selected inactive student | Locks the tenant-owned selected Students in ID order; one financial assignment rejects the **entire** request before any deletion; eligible inactive selections retain the existing all-or-nothing service transaction. |
| Teacher delete | Deleted enrollment and student, with no explicit financial check | Preserves teacher permission/scope/tenant checks, then locks the same Student row used by fee assignment; rejects financial history before deleting enrollment or identity. |
| Fee assignment | Did not reject inactive student; automatic paths returned existing fee before later validation | Manual and new automatic assignment take a tenant-scoped Student row lock and reject an inactive Student. Returning an already existing assignment is still idempotent and does not create another fee. |
| Indirect parent delete | Financial parent FKs cascaded | Proposed V92 replaces the eight known cascades with restrictive FKs, so parent deletion cannot silently remove fee structures or assignments. |

Every StudentFee is treated as financial history, even if no payment exists: it records an historical assessed amount and academic placement. A paid student necessarily has a StudentFee, so a single existence check protects the whole receipt/payment chain. This is intentionally stricter than only protecting payments and leaves permanent deletion for genuinely fee-free, inactive students. Student management may still display inactive students for authorized review and reactivation; active-only selection and new-fee assignment must not present them as active. Reactivation continues through the existing status endpoint and tenant rules. No existing student state was changed.

## Transaction, locking and database strategy

Admin single/bulk deletion and fee assignment use the same `PESSIMISTIC_WRITE` Student row lock (`StudentRepository.findByIdAndAdminForUpdate`, `findAllByAdminAndIdInForUpdate`). Teacher deletion now also locks the Student after teacher scope and tenant authorization. After acquiring the lock, fee creation queries the current database-backed active state rather than trusting a previously managed Student object's Boolean. This serializes an application-created fee assignment against deletion and status changes. Payment recording locks StudentFee, validates outstanding balance and saves payment plus receipt within the transaction; a fee assignment cannot be created without the Student row lock through these services. V92's restrictive StudentFee parent FK supplies the independent database backstop if another writer bypasses the service check or a concurrent insert races with parent deletion. The existing payment → StudentFee and receipt → payment FKs continue to protect the child chain.

V92 is additive. The operator reports that it was applied and all nine isolated PostgreSQL acceptance scenarios passed. It creates no table, rewrites no financial row and changes no previously applied migration. Direct privileged DELETE of payment/receipt rows and manually disabled triggers remain outside the normal application safety boundary. The migration does not assert immutability against a DBA superuser.

## Frontend

The Student List bulk dialog now explains that any selected student with fee history blocks the entire permanent-deletion request. The confirmation phrase refers to eligible students, not deletion of all linked financial data. Single deletion confirmation explains the inactive alternative. Both single and bulk error handlers recognize only the backend's allowlisted `STUDENT_FINANCIAL_HISTORY` code, show a safe next step, retain the affected row/selection, and keep the existing duplicate-submit guards. Successful deletion still refreshes the list (bulk) or updates the displayed row/count (single). No fee, receipt or Quick Access UI was changed.

## Files modified in Phase 2A

Backend (`class-management-system`):

- `src/main/java/com/classmanagement/class_management_system/student/service/StudentServiceImpl.java`
- `src/main/java/com/classmanagement/class_management_system/student/repository/StudentRepository.java`
- `src/main/java/com/classmanagement/class_management_system/teacher_student/service/impl/TeacherStudentServiceImpl.java`
- `src/main/java/com/classmanagement/class_management_system/fee/service/impl/StudentFeeServiceImpl.java`
- `src/main/java/com/classmanagement/class_management_system/fee/repository/{StudentFeeRepository,FeePaymentRepository,FeeReceiptRepository}.java`
- `src/main/resources/db/migration/V92__restrict_financial_parent_deletion.sql` (new additive migration; isolated acceptance reported passed)
- `src/test/java/com/classmanagement/class_management_system/student/service/StudentServiceImplTest.java`
- `src/test/java/com/classmanagement/class_management_system/teacher_student/service/{TeacherStudentTenantIsolationTest,TeacherStudentAuthorizationTest,TeacherStudentEnrollmentAuthorizationTest}.java`
- `src/test/java/com/classmanagement/class_management_system/fee/service/{StudentFeeArchivalGuardTest,FinancialParentForeignKeyContractTest}.java` (new)

Frontend (`class-management-frontend`):

- `src/app/features/admin/students/student-list/{student-list.ts,student-list.html,student-list.spec.ts}`
- `docs/fee-management-phase-2a-financial-record-preservation.md` (this report)

These paths identify files touched for this work; both repositories already contained extensive unrelated tracked and untracked changes, which were left intact.

## Current acceptance status

The operator reports that the isolated PostgreSQL V92 financial acceptance passed **9/9 scenarios**. Do not repeat those database validations unless relevant implementation changes.

The existing authenticated suite in `e2e/v92-financial/financial-acceptance.spec.ts` has 12 serial scenarios. Together they cover Admin and Teacher financial-history deletion guards, fee-free deletion, bulk-delete atomicity, historical payment and receipt access, cross-tenant isolation, the Student List error, payment/deletion concurrency, and ordinary fee, payment, receipt, student-creation and import operations. This is the shortest reliable application acceptance path; no new test infrastructure is needed.

## Phase 2A application acceptance record

The approved existing phase2a02 clone was verified on port 8081, then synthetic fixtures were prepared with hierarchy `3:3:2`. Scenarios 1–8 passed in the existing serial Playwright suite. Scenario 9 and scenarios 10–12 passed through direct browser/API verification. No application defect was confirmed.

The remaining suite blockers were test-infrastructure defects: its fixture wrapper rejected valid output because it expected the staging marker first; its guarded runner rejected a stale launcher PID; the scenario 9 locator matched both a wrapper and its input; and a worker could not retrieve a Keychain credential. Manual verification completed the affected acceptance checks. Do not repeat the nine database scenarios or create another test database.

## Minimum V92 rollout procedure for existing CMS environments

The isolated acceptance result does not authorize a production migration. Keep the original database untouched until separate approval explicitly names the target environment.

1. Schedule a maintenance window, stop application writers, verify the exact database identity and current V91 Flyway state, and confirm V92 is pending with no failed migrations.
2. Take a new protected backup for that environment. Verify its checksum, archive readability and financial baseline; rehearse restore only into an already approved isolated recovery target, never over the source. If no such target exists, treat recovery rehearsal as a pre-activation blocker instead of creating another database.
3. Confirm the eight expected parent foreign keys match the V91 schema and baseline data has no unexplained orphan or tenant mismatch. Apply only `V92__restrict_financial_parent_deletion.sql` through that environment's approved Flyway procedure and authorized migration account. Do not use the disposable-clone launcher or an unguarded application startup as a production migration procedure.
4. Verify all eight constraints are validated and use `ON DELETE RESTRICT`; reconcile student, fee-structure, fee-assignment, payment and receipt counts, monetary totals, receipt numbers and parent-child links against the backup baseline. Then start the application and run focused deletion, receipt-access and ordinary fee-operation smoke checks.
5. On any mismatch, stop writers and investigate. Recover only through the rehearsed procedure after review; do not issue ad hoc financial deletes or restore over a live database automatically.

The eight V92 constraints are `fk_fee_structures_admin`, `fk_fee_structures_academic_year`, `fk_fee_structures_class`, `fk_student_fees_admin`, `fk_student_fees_student`, `fk_student_fees_academic_year`, `fk_student_fees_class`, and `fk_student_fees_section`.

## Next development phases

Phase 2B duplicate-payment prevention is implemented in source with required idempotency keys and a new V93 migration. V93 has not been applied to any CMS database. Activate the migration and matching backend/frontend together through the environment's approved release procedure. Then proceed to Phase 2C receipt accuracy and financial calculations.
