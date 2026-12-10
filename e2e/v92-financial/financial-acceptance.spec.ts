import { expect, test, type APIRequestContext, type APIResponse, type PlaywrightWorkerArgs } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as XLSX from 'xlsx';

type FinancialStudent = {
  id: number;
  displayName: string;
  studentFeeId?: number;
  receiptId?: number | null;
};
type Fixture = {
  format: string;
  database: string;
  runId: string;
  accounts: {
    adminAEmail: string;
    adminBEmail: string;
    authorizedTeacherEmail: string;
    restrictedTeacherEmail: string;
    credentialAccounts: Record<string, string>;
  };
  tenantA: {
    academic: { yearId: number; yearName: string; classId: number; className: string; sectionId: number; sectionName: string };
    feeStructureId: number;
    feeAmount: number;
  };
  students: Record<string, FinancialStudent>;
};

let fixture: Fixture;
let adminA: APIRequestContext;
let adminB: APIRequestContext;
let authorizedTeacher: APIRequestContext;
let restrictedTeacher: APIRequestContext;
const apiBase = process.env.V92_ACCEPTANCE_API_BASE_URL ?? 'http://127.0.0.1:8081/api/v1';
const keychainService = 'CampusEdgePro.V92AuthenticatedAcceptance';

function safeSecret(account: string): string {
  try {
    return execFileSync('security', [
      'find-generic-password', '-a', account, '-s', keychainService, '-w',
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    throw new Error('SYNTHETIC_CREDENTIAL_UNAVAILABLE');
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`MISSING_ACCEPTANCE_SECRET_${name}`);
  return value;
}

async function login(playwright: PlaywrightWorkerArgs['playwright'], email: string, password: string, role: string) {
  const unauthenticated = await playwright.request.newContext({ baseURL: apiBase });
  const response = await unauthenticated.post(apiBase + '/auth/login', { data: { email, password } });
  if (response.status() !== 200) throw new Error(`AUTHENTICATION_FAILED_${role}_HTTP_${response.status()}`);
  const payload = await response.json();
  const token = payload?.data?.accessToken;
  if (typeof token !== 'string' || token.length < 32) throw new Error(`AUTHENTICATION_TOKEN_MISSING_${role}`);
  let claims: { role?: string };
  try { claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); }
  catch { throw new Error(`AUTHENTICATION_CLAIMS_INVALID_${role}`); }
  if (claims.role !== role) throw new Error(`AUTHENTICATION_ROLE_MISMATCH_${role}`);
  await unauthenticated.dispose();
  return playwright.request.newContext({ baseURL: apiBase, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
}

async function expectBusinessCode(response: APIResponse, status: number, code: string) {
  expect(response.status()).toBe(status);
  const body = await response.json() as { code?: unknown };
  expect(body?.code).toBe(code);
}

async function bodyData(response: APIResponse): Promise<any> {
  const payload = await response.json() as { data?: unknown };
  return payload?.data ?? payload;
}

test.beforeAll(async ({ playwright }) => {
  if (apiBase !== 'http://127.0.0.1:8081/api/v1') throw new Error('V92_API_TARGET_REJECTED');
  const manifestPath = process.env.V92_ACCEPTANCE_FIXTURE_FILE;
  if (!manifestPath) throw new Error('V92_ACCEPTANCE_FIXTURE_FILE_REQUIRED');
  fixture = JSON.parse(readFileSync(manifestPath, 'utf8')) as Fixture;
  if (fixture.format !== 'campusedge-v92-authenticated-acceptance-fixtures-v1'
      || fixture.database !== process.env.V92_ACCEPTANCE_TARGET_DATABASE
      || !/^cms_qa_restore_app_[a-z0-9_]{6,24}$/.test(fixture.database)) {
    throw new Error('V92_FIXTURE_TARGET_REJECTED');
  }
  const adminAPassword = requiredEnv('V92_ADMIN_A_PASSWORD');
  adminA = await login(playwright, fixture.accounts.adminAEmail, adminAPassword, 'ADMIN');
  adminB = await login(playwright, fixture.accounts.adminBEmail,
    safeSecret(fixture.accounts.credentialAccounts.adminB), 'ADMIN');
  authorizedTeacher = await login(playwright, fixture.accounts.authorizedTeacherEmail,
    safeSecret(fixture.accounts.credentialAccounts.authorizedTeacher), 'TEACHER');
  restrictedTeacher = await login(playwright, fixture.accounts.restrictedTeacherEmail,
    safeSecret(fixture.accounts.credentialAccounts.restrictedTeacher), 'TEACHER');
});

test.afterAll(async () => {
  await Promise.all([adminA, adminB, authorizedTeacher, restrictedTeacher]
    .filter(Boolean).map(context => context.dispose()));
});

test('01 Admin deletion is rejected for fully paid, partially paid and unpaid history', async () => {
  for (const kind of ['paid', 'partial', 'unpaid']) {
    const response = await adminA.delete(apiBase + `/students/${fixture.students[kind].id}`);
    await expectBusinessCode(response, 400, 'STUDENT_FINANCIAL_HISTORY');
  }
});

test('02 authorized Teacher cannot bypass financial deletion protection', async () => {
  const response = await authorizedTeacher.delete(apiBase + `/teacher/students/${fixture.students.unpaid.id}`);
  await expectBusinessCode(response, 400, 'STUDENT_FINANCIAL_HISTORY');
});

test('03 restricted and out-of-scope Teachers cannot delete students', async () => {
  const denied = await restrictedTeacher.delete(apiBase + `/teacher/students/${fixture.students.unpaid.id}`);
  expect(denied.status()).toBe(403);
  const crossTenant = await authorizedTeacher.delete(apiBase + `/teacher/students/${fixture.students.crossTenant.id}`);
  expect([403, 404]).toContain(crossTenant.status());
});

test('04 inactive student without financial history can be deleted', async () => {
  const id = fixture.students.deleteNoHistory.id;
  expect((await adminA.delete(apiBase + `/students/${id}`)).status()).toBe(200);
  expect((await adminA.get(apiBase + `/students/${id}`)).status()).toBe(404);
});

test('05 bulk delete is atomic when one selected student has financial history', async () => {
  const eligibleId = fixture.students.bulkNoHistory.id;
  const response = await adminA.post(apiBase + '/students/bulk-delete', {
    data: { studentIds: [eligibleId, fixture.students.paid.id], deleteLinkedData: true },
  });
  await expectBusinessCode(response, 400, 'STUDENT_FINANCIAL_HISTORY');
  expect((await adminA.get(apiBase + `/students/${eligibleId}`)).status()).toBe(200);
});

test('06 inactive student payments and receipts remain accessible to the owning Admin', async () => {
  const student = fixture.students.paid;
  expect((await adminA.get(apiBase + `/student-fees/${student.studentFeeId}`)).status()).toBe(200);
  const payments = await adminA.get(apiBase + `/fee-payments/student-fee/${student.studentFeeId}`);
  expect(payments.status()).toBe(200);
  const receipts = await adminA.get(apiBase + `/student-fees/${student.studentFeeId}/receipts`);
  expect(receipts.status()).toBe(200);
  expect((await adminA.get(apiBase + `/fee-receipts/${student.receiptId}`)).status()).toBe(200);
});

test('07 inactive student cannot receive a new fee assignment', async () => {
  const student = fixture.students.inactiveNoHistory;
  const response = await adminA.post(apiBase + '/student-fees', {
    data: {
      studentId: student.id,
      academicYearId: fixture.tenantA.academic.yearId,
      classId: fixture.tenantA.academic.classId,
      sectionId: fixture.tenantA.academic.sectionId,
      feeStructureId: fixture.tenantA.feeStructureId,
      discountType: 'NONE',
      discountValue: 0,
    },
  });
  expect([400, 409]).toContain(response.status());
  const fees = await adminA.get(apiBase + `/student-fees?academicYearId=${fixture.tenantA.academic.yearId}`);
  expect(fees.status()).toBe(200);
  const rows = await bodyData(fees);
  expect(rows.some((fee: { studentId?: number }) => Number(fee.studentId) === student.id)).toBe(false);
});

test('08 another institution cannot read students, fee assignments, receipts or foreign academic filters', async () => {
  const ownA = fixture.students.paid;
  for (const endpoint of [
    `/students/${ownA.id}`,
    `/student-fees/${ownA.studentFeeId}`,
    `/fee-payments/student-fee/${ownA.studentFeeId}`,
    `/student-fees/${ownA.studentFeeId}/receipts`,
    `/fee-receipts/${ownA.receiptId}`,
  ]) {
    const response = await adminB.get(apiBase + endpoint);
    expect([403, 404]).toContain(response.status());
  }
  const filtered = await adminB.get(apiBase + `/student-fees?academicYearId=${fixture.tenantA.academic.yearId}`);
  if (filtered.status() === 200) {
    const rows = await bodyData(filtered);
    expect(rows.some((fee: { studentId?: number }) => Number(fee.studentId) === ownA.id)).toBe(false);
  } else {
    expect([403, 404]).toContain(filtered.status());
  }
});

test('09 Student List displays the financial-history error and not a success message', async ({ page }) => {
  await page.goto('/login');
  await page.locator('#email').fill(fixture.accounts.adminAEmail);
  await page.locator('#password').fill(requiredEnv('V92_ADMIN_A_PASSWORD'));
  await page.locator('#login-form button[type="submit"]').click();
  await page.waitForURL('**/admin/dashboard', { timeout: 20_000 });
  await page.goto('/admin/students');
  await expect(page.getByRole('heading', { name: 'Students', exact: true })).toBeVisible();
  await page.getByPlaceholder('Search students...').fill(fixture.students.paid.displayName);
  const row = page.locator('app-data-table tr').filter({ hasText: fixture.students.paid.displayName }).first();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Open role actions' }).click();
  await page.locator('.action-menu-item').filter({ hasText: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(/This student has fee history\. Deactivate the student/)).toBeVisible();
  await expect(page.getByText('Student deleted successfully.')).toHaveCount(0);
});

test('10 concurrent payment and deletion return a safe outcome and preserve the fee assignment', async () => {
  const student = fixture.students.race;
  const [deletion, payment] = await Promise.all([
    adminA.delete(apiBase + `/students/${student.id}`),
    adminA.post(apiBase + '/fee-payments', {
      data: {
        studentFeeId: student.studentFeeId,
        amount: 50,
        paymentDate: new Date().toISOString().slice(0, 10),
        paymentMethod: 'CASH',
        paymentType: 'INSTALLMENT',
        discountType: 'NONE',
        discountValue: 0,
        notes: `V92 race ${fixture.runId}`,
      },
      headers: { 'Idempotency-Key': randomUUID() },
    }),
  ]);
  expect([400, 409]).toContain(deletion.status());
  expect([201, 400, 409]).toContain(payment.status());
  expect((await adminA.get(apiBase + `/student-fees/${student.studentFeeId}`)).status()).toBe(200);
});

test('11 ordinary fee assignment, payment and receipt APIs remain functional', async () => {
  const student = fixture.students.activeNoHistory;
  const assignmentResponse = await adminA.post(apiBase + '/student-fees', {
    data: {
      studentId: student.id,
      academicYearId: fixture.tenantA.academic.yearId,
      classId: fixture.tenantA.academic.classId,
      sectionId: fixture.tenantA.academic.sectionId,
      feeStructureId: fixture.tenantA.feeStructureId,
      discountType: 'NONE',
      discountValue: 0,
    },
  });
  expect(assignmentResponse.status()).toBe(201);
  const assignment = (await assignmentResponse.json())?.data;
  expect(Number.isSafeInteger(Number(assignment?.id))).toBe(true);
  const paymentResponse = await adminA.post(apiBase + '/fee-payments', {
    data: {
      studentFeeId: assignment.id,
      amount: fixture.tenantA.feeAmount,
      paymentDate: new Date().toISOString().slice(0, 10),
      paymentMethod: 'CASH',
      paymentType: 'FULL_PAYMENT',
      discountType: 'NONE',
      discountValue: 0,
      notes: `V92 ordinary acceptance ${fixture.runId}`,
    },
    headers: { 'Idempotency-Key': randomUUID() },
  });
  expect(paymentResponse.status()).toBe(201);
  const receiptResponse = await adminA.get(apiBase + `/student-fees/${assignment.id}/receipts`);
  expect(receiptResponse.status()).toBe(200);
  const receiptRows = await bodyData(receiptResponse);
  expect(receiptRows.length).toBe(1);
  expect((await adminA.get(apiBase + `/fee-receipts/${receiptRows[0].id}`)).status()).toBe(200);
});

test('12 student creation and Excel import remain available', async () => {
  const suffix = `${fixture.runId}-${Date.now()}`;
  const created = await adminA.post(apiBase + '/students', {
    data: {
      name: `V92 API create ${suffix}`,
      email: `v92-api-create-${suffix}@example.invalid`,
      academicYearId: fixture.tenantA.academic.yearId,
      classId: fixture.tenantA.academic.classId,
      sectionId: fixture.tenantA.academic.sectionId,
      discountType: 'NONE',
      discountValue: 0,
    },
  });
  expect(created.status()).toBe(201);
  const createdStudent = (await created.json())?.data;
  expect(Number.isSafeInteger(Number(createdStudent?.id))).toBe(true);

  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'Email', 'Phone', 'Alternative Phone', 'Address', 'Academic Year', 'Class', 'Section', 'School', 'Discount Type', 'Discount Value'],
    [`V92 Excel import ${suffix}`, `v92-import-${suffix}@example.invalid`, '', '', '',
      fixture.tenantA.academic.yearName, fixture.tenantA.academic.className,
      fixture.tenantA.academic.sectionName, '', 'NONE', 0],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Students');
  const workbookBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const file = { name: 'v92-acceptance.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: workbookBuffer };
  const validation = await adminA.post(apiBase + '/students/import/validate', { multipart: { file } });
  expect(validation.status()).toBe(200);
  const validationData = (await validation.json())?.data;
  expect(validationData?.validRows).toBe(1);
  expect(validationData?.errorRows).toBe(0);
  const setupRequest = {
    branches: [], boardMedia: [], schools: [], academicYears: [], classes: [], sections: [], feeStructures: [], resolutionDecisions: [],
  };
  const imported = await adminA.post(apiBase + '/students/import', {
    multipart: {
      file,
      setupRequest: {
        name: 'setupRequest.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(setupRequest)),
      },
    },
  });
  expect(imported.status()).toBe(201);
  expect((await imported.json())?.data?.importedStudents).toBe(1);
});
