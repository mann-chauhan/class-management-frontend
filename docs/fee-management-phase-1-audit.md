# CMS Fee Management — Phase 1 source audit

**Scope:** Current Angular frontend and Spring Boot backend source, fee migrations through V91, and relevant source tests. **Method:** read-only source inspection. No database query, service call, test execution, or migration was performed. Findings describe behavior supported by code; database-specific outcomes remain unverified until a guarded integration test.

## Executive summary

Fee collection has useful controls: the owning Admin is resolved from the authenticated user, fee creation checks academic and tenant relationships, one fee per student/year is enforced by a database unique constraint, payment creation locks the StudentFee row, amounts use `BigDecimal`, overpayment is rejected, and payment and receipt creation share a transaction. Payment revisions retain an invalidated payment and voided receipt. The student-facing fee, payment, and receipt services verify student ownership.

The module is **not ready for production financial records** in its current form. An inactive student's deletion path deliberately removes payments and receipts. Payment creation has no durable request identity, so a retry can record the same installment twice. Receipt cumulative figures can be wrong for a backdated payment. The list path loads all fees and executes repeated per-fee payment queries. These are source-confirmed findings, not claims that they have occurred in an environment. The current system is a development system; this verdict concerns suitability for durable financial use.

## Architecture and transaction flow

```mermaid
erDiagram
  ADMIN ||--o{ FEE_STRUCTURE : owns
  ACADEMIC_YEAR ||--o{ FEE_STRUCTURE : prices
  CLASS ||--o{ FEE_STRUCTURE : prices
  STUDENT ||--o{ STUDENT_FEE : assigned
  ACADEMIC_YEAR ||--o{ STUDENT_FEE : applies
  FEE_STRUCTURE ||--o{ STUDENT_FEE : source
  STUDENT_FEE ||--o{ FEE_PAYMENT : settled_by
  FEE_PAYMENT ||--o| FEE_RECEIPT : documented_by
  FEE_PAYMENT ||--o{ FEE_PAYMENT : revised_by
```

`FeePaymentController.createPayment` → `FeePaymentServiceImpl.createPayment` → authenticated Admin lookup → tenant-scoped `StudentFeeRepository.findByIdAndAdminForUpdate` (`PESSIMISTIC_WRITE`) → sum verified payments and payment discounts → normalize and validate amount, discount, type and date → save payment → `FeeReceiptServiceImpl.createReceipt` → save receipt → commit. The service's `@Transactional` and receipt service's default `@Transactional` imply one Spring transaction when invoked through their proxies; a real PostgreSQL rollback test is still required. The receipt has a unique payment FK and receipt number. Revisions lock the existing payment, lock the StudentFee, invalidate the old payment/receipt, and insert a replacement and receipt in one transaction. See backend `fee/controller/FeePaymentController.java:23`, `fee/service/impl/FeePaymentServiceImpl.java:41-53,69-89,207-235,238-255,375-421`, `fee/repository/StudentFeeRepository.java:41-50`, `fee/service/impl/FeeReceiptServiceImpl.java:45-72,129-221`.

Student creation persists the Student and enrollment, then assigns a fee within the creation path (`student/service/StudentServiceImpl.java:410-499`). Quick Access creation retries a complete aggregate in a `REQUIRES_NEW` executor (`student/access/service/StudentQuickAccessAggregateCreationExecutor.java:12-53`). Import validates before calling the same within-transaction student creation path and executes the aggregate through that executor (`student/import_data/service/StudentImportServiceImpl.java:934-949,998-1061`). Teacher-created students also call automatic fee assignment (`teacher_student/service/impl/TeacherStudentServiceImpl.java:657-683`). These paths are source-consistent, but end-to-end fee rollback after a provisioning failure was not executed in this audit.

## Confirmed defects and design limitations

Paths below are relative to the sibling backend `class-management-system/` or this frontend repository. Each location identifies the current source line that supports the finding.

### FM-01 — Deletion destroys financial history

- **Severity / classification / priority / confidence:** Critical; confirmed defect; P0; High.
- **Location:** Backend `src/main/java/com/classmanagement/class_management_system/student/service/StudentServiceImpl.java`, `deleteStudent:1373-1436`, `bulkDeleteStudents:1440-1505`; `fee/repository/FeeReceiptRepository.java:16-18` and `fee/repository/FeePaymentRepository.java:43-45`.
- **Evidence and root cause:** After checking only that a tenant-owned student is inactive, single deletion removes receipts, payments and fees before deleting the student. Bulk deletion does the same, with an explicit `deleteLinkedData` confirmation. The bulk path clears revision links; the single path does not. The latter may fail on a revised payment's self-FK, but that does not protect students without revisions.
- **Scenario / impact:** An Admin deactivates and deletes a student with paid fees; receipts and ledger entries are permanently removed. Historical collection, reconciliation and receipt access become incomplete. Teacher deletion does not explicitly remove fee rows, but its FK behavior also needs a PostgreSQL test (`teacher_student/service/impl/TeacherStudentServiceImpl.java:1153-1231`).
- **Smallest correction / DB changes:** Reject deletion of any student with a payment or receipt; retain inactive student and its financial history. Establish a separate retention-approved lifecycle before any true financial deletion. No migration for the first guard; a durable archival strategy may later require one.
- **Regression tests:** Single/bulk Admin deletion and teacher deletion for paid, revised and unpaid students; verify financial rows and receipts remain and that no partial deletion commits.

### FM-02 — Payment retries can create a second legitimate installment

- **Severity / classification / priority / confidence:** High; confirmed design limitation; P0; High.
- **Location:** Backend `fee/dto/CreateFeePaymentRequest.java:10-41`, `fee/service/impl/FeePaymentServiceImpl.java`, `createPayment:41-53,69-95,207-222`; `src/main/resources/db/migration/V30__create_fee_payments_table.sql:1-28`. Frontend `src/app/features/admin/fees/add-payment/add-payment.ts`, `confirmPayment:707-755`.
- **Evidence and root cause:** The request and payment table lack an idempotency key or unique collection reference. The row lock prevents *overpayment* but not two valid installments against a balance. The frontend method does not itself reject a second call when `saving` is true, though the template disables its primary save button while saving.
- **Scenario / impact:** A client times out after a successful ₹100 installment against a ₹1,000 fee and retries; the second ₹100 is accepted. This can overstate cash collected without exceeding the fee balance.
- **Smallest correction / DB changes:** Add a tenant-scoped, server-enforced unique payment request key and return the original result for an identical retry; reject payload mismatch for the same key. Add a synchronous `saving` guard in `confirmPayment`. A nullable backfilled request-key column plus unique index is needed for durable cross-process idempotency.
- **Regression tests:** Repeat identical request, conflicting payload with same key, concurrent retry across two connections, and retry after response loss; assert exactly one verified payment and receipt.

### FM-03 — Backdated payment yields misleading receipt totals

- **Severity / classification / priority / confidence:** High; confirmed defect; P1; High.
- **Location:** Backend `fee/service/impl/FeeReceiptServiceImpl.java`, `createReceipt:68-121`; `fee/repository/FeePaymentRepository.java:54-57`; frontend `src/app/features/admin/fees/receipt-view/receipt-view.html:225-266`.
- **Evidence and root cause:** Receipt generation orders verified payments by `paymentDate, id` and stops at the current payment ID. The create API accepts any past date (`FeePaymentServiceImpl.java:172-180`). `issuedAt` is creation time, while the cumulative amount is calculated by declared payment date.
- **Scenario / impact:** A ₹400 payment is recorded first with a later date; a ₹100 backdated payment is recorded next. Its newly issued receipt can show `previousPaidAmount=0` rather than ₹400 and a remaining balance that disagrees with the account at issuance.
- **Smallest correction / DB changes:** Define whether receipt totals represent issuance-time account position or payment-date history. For issuance-time totals, derive previous totals from all other verified payments at issuance and persist the snapshot. No schema change required.
- **Regression tests:** Backdated insert and revision, comparing each receipt snapshot to verified ledger totals at issuance.

### FM-04 — Full fee lists perform repeated payment queries

- **Severity / classification / priority / confidence:** Medium; confirmed defect; P1; High.
- **Location:** Backend `fee/service/impl/StudentFeeServiceImpl.java`, `getAllStudentFees:390-417`, `mapToResponse:690-741`, `getPaidAmount:662-673`, `getTotalPaymentDiscount:675-687`; frontend `src/app/features/admin/fees/student-fee-list/student-fee-list.ts:284-379`.
- **Evidence and root cause:** Every fee response calls two separate repository methods that each load all verified payments for that fee. The list loads all tenant fees before mapping, and lazy academic/student access can add more queries.
- **Scenario / impact:** A tenant with 1,000 fees incurs at least 2,001 database queries and large entity allocation for one list load; dashboard or UI responsiveness degrades and pool occupancy rises.
- **Smallest correction / DB changes:** Batch aggregate verified paid and discount totals for the selected fee IDs, then map once; paginate server-side. Review indexes against the actual aggregate query plan before adding any. Pagination requires API changes, not necessarily schema changes.
- **Regression tests:** Query-count assertion for a multi-fee page and SQL-backed parity of totals including invalidated revisions and discounts.

### FM-05 — List responses can display a superseded filter result

- **Severity / classification / priority / confidence:** Medium; confirmed defect; P2; High.
- **Location:** Frontend `src/app/features/admin/fees/student-fee-list/student-fee-list.ts`, `loadStudentFees:284-379`.
- **Evidence and root cause:** Three filter branches each create an independent subscription and update the same `studentFees` and `loading` fields without cancellation or request-version checks.
- **Scenario / impact:** A slow all-years response arrives after the user selects one academic year and overwrites its correct list; displayed financial totals no longer match the selected filter.
- **Smallest correction / DB changes:** Cancel prior request or use `switchMap`/request sequence, and clean up on component destruction. No DB change.
- **Regression tests:** Deferred responses returned in reverse order, rapid filter changes, destroyed component, and loading/error state.

### FM-06 — Monetary input is silently rounded

- **Severity / classification / priority / confidence:** Medium; confirmed design limitation; P2; High.
- **Location:** Backend `fee/dto/CreateFeePaymentRequest.java:15-17,31-36`, `fee/dto/UpdateFeePaymentRequest.java:12-14,29-33`; `fee/service/impl/FeePaymentServiceImpl.java`, `normalizeMoney:877-884`; migration `V30__create_fee_payments_table.sql:6`.
- **Evidence and root cause:** DTO validation has a minimum but no scale constraint. `normalizeMoney` rounds arbitrary input to two decimal places with `HALF_UP` before persistence; the DB stores `NUMERIC(12,2)`.
- **Scenario / impact:** A caller submits ₹100.005; the recorded payment becomes ₹100.01, differing from the submitted cash amount. More than 12 total digits may fail only at persistence.
- **Smallest correction / DB changes:** Require exact supported scale/precision at the API boundary (for example, `@Digits(integer=10, fraction=2)`) and reject excess fractional digits for monetary payment inputs. No migration.
- **Regression tests:** Three-decimal, excessive precision, boundary amount, and discount calculations.

### FM-07 — Receipt settings GET tries to create a row in a read-only transaction

- **Severity / classification / priority / confidence:** Medium; confirmed source defect, runtime outcome unverified; P2; Medium.
- **Location:** Backend `fee/service/impl/FeeReceiptServiceImpl.java`, `getReceiptSettings:505-516`, `createDefaultSettings:720-739`.
- **Evidence and root cause:** The GET method is `@Transactional(readOnly=true)` but `orElseGet` calls a method that saves default settings. Whether this raises a PostgreSQL read-only error or persists depends on transaction manager and connection handling; either outcome conflicts with a read-only GET.
- **Scenario / impact:** First settings view for an Admin without a settings row fails or unexpectedly mutates database state.
- **Smallest correction / DB changes:** Return a nonpersisted default response from GET; create settings only through a write operation or explicit initialization. No migration.
- **Regression tests:** Real PostgreSQL GET with absent/present settings, ensure no INSERT on GET and first write is atomic.

### FM-08 — Financial mutation routes rely on service-level role rejection

- **Severity / classification / priority / confidence:** Medium; confirmed design limitation; P2; High.
- **Location:** Backend `config/SecurityConfig.java:154-170,363-364`, `fee/controller/FeePaymentController.java:16-59`, `fee/service/impl/FeePaymentServiceImpl.java:914-939`.
- **Evidence and root cause:** Student read routes are role-matched, but the Admin fee payment routes fall through to `anyRequest().authenticated()`. The service's `getCurrentAdmin` lookup and tenant-scoped fee lookup prevent a non-Admin account without an Admin entity from completing payment creation. The route policy itself is broader than the intended Admin operation.
- **Scenario / impact:** A future service refactor or unusual account linkage could expose a write path to another authenticated role; today's rejection is less explicit and harder to test.
- **Smallest correction / DB changes:** Explicitly role-match fee mutation routes to Admin in `SecurityConfig`, preserving service tenant checks. No migration.
- **Regression tests:** Teacher, Student, SuperAdmin, cross-tenant Admin and owning Admin for create/revise/read/PDF/media routes. Do not count this as a demonstrated IDOR.

### FM-09 — Frontend payment date uses UTC rather than local calendar date

- **Severity / classification / priority / confidence:** Low; confirmed defect; P3; High.
- **Location:** Frontend `src/app/features/admin/fees/add-payment/add-payment.ts:64,605-610`; backend `fee/service/impl/FeePaymentServiceImpl.java:172-180`.
- **Evidence and root cause:** `new Date().toISOString().split('T')[0]` uses UTC. The backend checks `LocalDate.now()` in its configured timezone.
- **Scenario / impact:** Around midnight in India, the form can default to yesterday while the backend considers today valid. Different server/browser timezones can also disagree on the future-date check.
- **Smallest correction / DB changes:** Build the browser's calendar date from local date parts and establish the authoritative server timezone for validation. No migration.
- **Regression tests:** IST midnight boundary and a server/browser timezone mismatch.

### FM-10 — Database financial constraints are thinner than service validation

- **Severity / classification / priority / confidence:** Medium; confirmed design limitation; P2; High.
- **Location:** Backend migrations `V28__create_fee_structures_table.sql:5-35`, `V29__create_student_fees_table.sql:10-41`, `V30__create_fee_payments_table.sql:1-22`, `V35__add_payment_revision_support.sql:1-15`; services `FeePaymentServiceImpl.java:103-149,686-707` and `StudentFeeServiceImpl.java:539-558`.
- **Evidence and root cause:** Money uses `NUMERIC(12,2)` and FKs/unique keys exist, but these migrations do not enforce positive payment amounts, nonnegative fees/discounts, or allowed payment/status values with DB CHECKs. The Java services validate normal API requests.
- **Scenario / impact:** A maintenance import or future alternate write path bypassing the service could create negative/invalid ledger values; current API guards are not evidence of such a write today.
- **Smallest correction / DB changes:** After auditing existing rows, add narrowly scoped CHECK constraints for immutable ledger invariants; do not alter historical migrations. New migration needed if adopted.
- **Regression tests:** Rolled-back PostgreSQL inserts for valid/invalid values and migration validation against existing data.

### FM-11 — Financial regression evidence is narrow

- **Severity / classification / priority / confidence:** Medium; missing test coverage; P1; High.
- **Location:** Backend `src/test/java/com/classmanagement/class_management_system/fee/service/FeePaymentConcurrencyIntegrationTest.java:32,150-211`; frontend `src/app/features/admin/fees/add-payment/add-payment.spec.ts:8-14`, `student-fee-view/student-fee-view.spec.ts:7-12`.
- **Evidence and root cause:** The backend test class has two PostgreSQL integration scenarios: concurrent revisions and concurrent payment versus fee reduction. Frontend tests mock services/API. No inspected fee test proves duplicate create idempotency, deletion retention, backdated receipt totals, payment/receipt rollback, import fee rollback, tenant/role denial, or report reconciliation. This is a coverage finding, not proof that every untested path fails.
- **Scenario / impact:** A future change may break the ledger or ownership checks without a failing test.
- **Smallest correction / DB changes:** Add focused guarded PostgreSQL fee scenarios and service-level tests after fixes, reusing the existing test architecture. No migration solely for tests. The existing `@SpringBootTest` writes to its configured datasource and must never be run against an unrestricted database.
- **Regression tests:** The scenario list above, with separate tenant fixtures and rollback assertions.

## Financial consistency and integration assessment

- **Correctly implemented in source:** `BigDecimal` and two-decimal storage; discount types `NONE`, `PERCENTAGE`, `FIXED_AMOUNT`; installment/full-payment balance checks; per-fee lock before payment creation; fee reduction cannot go below already settled amount; historical StudentFee amount is a snapshot and does not automatically follow a FeeStructure edit (`FeeStructureServiceImpl.java:151-171`, `StudentFeeServiceImpl.java:516-569`). The one-fee-per-student/year constraint is `V29:40-41`. Verified-payment filtering excludes invalid revisions from current paid totals (`FeePaymentRepository.java:82-97`).
- **Not represented as modules in inspected fee code:** scholarships, late penalties, advances, refunds and reversal entries. Their absence is a product-scope limitation, not a demonstrated bug. If cash refunds/cancellations are required, define append-only reversal accounting rather than deleting receipts or changing paid amounts silently.
- **Reporting:** Dashboard class-wise and monthly collection use verified payment aggregates (`DashboardServiceImpl.java:598-620,749-766`, `FeePaymentRepository.java:108-157`); the fee summary also aggregates verified discounts (`DashboardServiceImpl.java:795-833`). Query results and reconciliation with historical records were not run. The Angular list totals sum JavaScript `number` values (`student-fee-list.ts:627-663`), appropriate for display only, not authoritative accounting.
- **Student lifecycle:** Creation/import fee assignment is inside aggregate creation paths as above. Automatic fee assignment returns an existing student/year fee before rechecking supplied tenant and academic hierarchy (`StudentFeeServiceImpl.java:172-204,275-310`); current callers largely pass validated references, but transfer/promotion semantics and any reuse of this public service method merit a focused test before changing it. Do not interpret an existing fee as proof that a new placement should overwrite historical charges. Academic/financial exceptions in the original database cannot be assessed without a separately authorized inventory.
- **Credential export:** Student export reads tenant-scoped fee assignments and verified payment totals (`StudentCredentialExportService.java:323-347`, `FeePaymentRepository.java:19-27`). Its optional financial columns depend on the same ledger integrity; V91 changes export reauthentication-proof constraints, not fee tables (`V91__allow_export_reauthentication_proof_consumption.sql:1-35`). This audit did not repeat accepted Quick Access security tests.
- **Deletion/FKs:** `student_fees` parent references use `ON DELETE CASCADE`, but payment → StudentFee uses `ON DELETE RESTRICT` and receipt → payment has a FK (`V29:22-38`, `V30:18-21`, `V32:47-49`). Explicit deletion in FM-01 bypasses the retention benefit of these FKs. Actual cascade outcomes for other entity deletion paths require PostgreSQL verification.

## Security, performance and frontend assessment

Tenant checks are present in Admin fee/receipt services, while Student payment/receipt reads verify student ownership (`FeeReceiptServiceImpl.java:239-305,427-502`; `FeePaymentServiceImpl.java:41-61`). The reviewed code does not establish an active cross-tenant fee data leak. FM-08 concerns policy clarity and defense in depth. No receipt route should be considered safe solely because Angular hides it. Payment revisions preserve previous rows but their invalidation is privileged only through the owning Admin service, so an audit of direct DB writers and retention policy remains necessary.

The list's unpaginated load plus per-fee aggregate queries is the primary scale issue. Receipt history and payment history APIs also return lists without pagination (`FeeReceiptServiceImpl.java:239-305`, `FeePaymentController.java:61-90`). PDF generation takes a stored snapshot and obtains receipt ownership through its service path; PDF throughput and memory under load were not benchmarked. Existing indexes cover common FKs and payment date; a new index recommendation requires actual query plans.

Angular payment and receipt screens have loading/error states, save-button disabling, confirmation and explicit zoneless `ChangeDetectorRef` updates. The payment form itself does not guard duplicate direct confirmations (FM-02). Filter subscriptions can race (FM-05). The fee list's displayed totals are derived from the currently loaded full list, so they can be stale after a mutation or race until refreshed. Mobile layout and keyboard accessibility were not browser-tested in this read-only audit.

## Prioritized implementation roadmap

1. **Before durable financial use:** stop deleting paid students' financial records (FM-01); define payment idempotency and reject duplicate confirmation (FM-02); correct receipt snapshot semantics (FM-03).
2. **Before larger tenant usage:** batch balance aggregation and paginate lists (FM-04); add targeted PostgreSQL financial regression coverage (FM-11).
3. **During hardening:** fix stale frontend responses (FM-05), input scale validation (FM-06), receipt settings GET behavior (FM-07), and explicit route role matching (FM-08). Consider DB CHECKs only after checking existing rows (FM-10).
4. **Usability:** correct local-date default/validation (FM-09); test mobile and keyboard behavior.

No correction was implemented in this phase. Financial correctness and scale require dedicated fee-module acceptance evidence; completed Student Quick Access acceptance is not a substitute. The production-readiness verdict should be reconsidered after the P0/P1 corrections and guarded PostgreSQL regression tests pass.
