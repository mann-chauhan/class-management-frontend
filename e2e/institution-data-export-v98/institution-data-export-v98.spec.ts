import { expect, test, type Page, type BrowserContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';

type ExportStatus = 'PENDING' | 'APPROVED' | 'READY' | 'REJECTED' | 'CANCELLED';
type Format = 'JSON' | 'EXCEL' | 'CSV' | 'PDF';

interface SyntheticRequest {
  id: number;
  institutionId: number;
  institutionName: string;
  requestedByEmail: string;
  reason: string;
  status: ExportStatus;
  requestedAt: string;
  updatedAt: string;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  decisionReason: string | null;
  cancelledByEmail: string | null;
  cancelledAt: string | null;
  archiveFileName: string | null;
  archiveSizeBytes: number | null;
  expiresAt: string | null;
  archiveMode: 'SEPARATE_FORMATS';
  selectedFormats: Format[];
  artifacts: { format: Format; sizeBytes: number; expiresAt: string }[];
}

interface SyntheticWorkflow {
  request: SyntheticRequest | null;
  nextId: number;
  accountPassword: string;
  superAdminPassword: string;
  notifications: { id: number; requestId: number; status: ExportStatus; message: string; createdAt: string; readAt: string | null }[];
  downloads: Format[];
}

const formats: Format[] = ['JSON', 'EXCEL', 'CSV', 'PDF'];
const adminEmail = 'export-acceptance-admin-m@example.test';
const superAdminEmail = 'export-acceptance-super-admin@example.test';

function response(data: unknown, status = 200, headers?: Record<string, string>) {
  return { status, contentType: 'application/json', headers, body: JSON.stringify({ success: status < 400, message: 'Synthetic isolated acceptance response', data }) };
}

function pageData(content: unknown[]) {
  return { content, totalElements: content.length, totalPages: content.length ? 1 : 0, number: 0, size: 20 };
}

function counts(workflow: SyntheticWorkflow) {
  const status = workflow.request?.status;
  return {
    PENDING: status === 'PENDING' ? 1 : 0,
    APPROVED: status === 'APPROVED' ? 1 : 0,
    PROCESSING: 0,
    READY: status === 'READY' ? 1 : 0,
    REJECTED: status === 'REJECTED' ? 1 : 0,
    CANCELLED: status === 'CANCELLED' ? 1 : 0,
    FAILED: 0,
    EXPIRED: 0,
  };
}

function addStatusNotification(workflow: SyntheticWorkflow, status: ExportStatus, message: string) {
  if (!workflow.request) return;
  workflow.notifications.unshift({
    id: workflow.notifications.length + 1,
    requestId: workflow.request.id,
    status,
    message,
    createdAt: new Date().toISOString(),
    readAt: null,
  });
}

function markReady(workflow: SyntheticWorkflow) {
  if (!workflow.request) throw new Error('SYNTHETIC_REQUEST_MISSING');
  workflow.request.status = 'READY';
  workflow.request.artifacts = formats.map(format => ({
    format,
    sizeBytes: 4096,
    expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
  }));
  addStatusNotification(workflow, 'READY', 'Your export files are ready to download.');
}

async function installSyntheticApi(page: Page, role: 'ADMIN' | 'SUPER_ADMIN', workflow: SyntheticWorkflow) {
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');

    if (method === 'GET' && path === '/profile') {
      return route.fulfill(response({
        id: role === 'ADMIN' ? 7701 : 7702,
        firstName: role === 'ADMIN' ? 'Synthetic Admin' : 'Synthetic Super Admin',
        lastName: 'Acceptance',
        email: role === 'ADMIN' ? adminEmail : superAdminEmail,
        role,
        institutionCode: role === 'ADMIN' ? 'EXPTENANTM' : null,
        isActive: true,
        phone: null,
        rollNumber: null,
        teacherNumber: null,
        enrollmentNumber: null,
        academicYear: null,
        className: null,
        section: null,
      }));
    }
    if (method === 'GET' && path === '/dashboard/students') {
      return route.fulfill(response({ totalStudents: 0, activeStudents: 0, inactiveStudents: 0 }));
    }
    if (method === 'GET' && path === '/dashboard/teachers') {
      return route.fulfill(response({ totalTeachers: 0, activeTeachers: 0, inactiveTeachers: 0 }));
    }
    if (method === 'GET' && path === '/dashboard/academic-structure') {
      return route.fulfill(response({ totalAcademicYears: 0, totalClasses: 0, totalSections: 0,
        totalSubjects: 0, currentAcademicYear: null, classes: [] }));
    }
    if (method === 'GET' && path === '/dashboard/assignments') {
      return route.fulfill(response({ totalAssignments: 0, assignedTeachers: 0, coveredClasses: 0,
        coveredSubjects: 0, currentAcademicYear: null, assignmentsByTeacher: [] }));
    }
    if (method === 'GET' && path === '/dashboard/attendance') {
      return route.fulfill(response({ totalMarked: 0, present: 0, absent: 0, attendanceRate: 0,
        monthlyTrend: [], classSummaries: [], selectedClassMonthlySummary: null, recentRecords: [] }));
    }
    if (method === 'GET' && path === '/dashboard/finance') {
      return route.fulfill(response({ totalExpected: 0, totalCollected: 0, totalPending: 0,
        collectionPercentage: 0, totalDiscount: 0, totalStudents: 0, fullyPaidStudents: 0,
        pendingStudents: 0, classWiseSummary: [], monthlySummary: [] }));
    }

    if (method === 'GET' && path === '/institution-data-exports/capabilities') {
      return route.fulfill(response({ formatSelectionEnabled: true, generationEnabled: true, retentionSeconds: 172800 }));
    }
    if (method === 'GET' && path === '/institution-data-exports/notifications/unread-count') {
      return route.fulfill(response({ count: workflow.notifications.length }));
    }
    if (method === 'GET' && path === '/institution-data-exports/notifications') {
      return route.fulfill(response({ ...pageData(workflow.notifications), unreadCount: workflow.notifications.length }));
    }
    if (method === 'POST' && path === '/institution-data-exports') {
      const body = request.postDataJSON() as { reason: string; formats: Format[] };
      expect(body.formats).toEqual(formats);
      workflow.request = {
        id: workflow.nextId++,
        institutionId: 7701,
        institutionName: 'Synthetic Shared Institution M',
        requestedByEmail: adminEmail,
        reason: body.reason,
        status: 'PENDING',
        requestedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        reviewedByEmail: null,
        reviewedAt: null,
        decisionReason: null,
        cancelledByEmail: null,
        cancelledAt: null,
        archiveFileName: null,
        archiveSizeBytes: null,
        expiresAt: null,
        archiveMode: 'SEPARATE_FORMATS',
        selectedFormats: body.formats,
        artifacts: [],
      };
      return route.fulfill(response(workflow.request, 201));
    }
    if (method === 'GET' && path === '/institution-data-exports') {
      return route.fulfill(response(pageData(workflow.request ? [workflow.request] : [])));
    }
    if (method === 'POST' && /^\/institution-data-exports\/\d+\/cancel$/.test(path)) {
      if (workflow.request) {
        workflow.request.status = 'CANCELLED';
        workflow.request.cancelledByEmail = adminEmail;
        workflow.request.cancelledAt = new Date().toISOString();
      }
      return route.fulfill(response(workflow.request));
    }
    if (method === 'POST' && /^\/institution-data-exports\/\d+\/download$/.test(path)) {
      const body = request.postDataJSON() as { password: string; format: Format | null };
      if (body.password !== workflow.accountPassword || workflow.request?.status !== 'READY') {
        return route.fulfill(response({ message: 'Download rejected' }, 401));
      }
      if (!formats.includes(body.format as Format)) return route.fulfill(response({}, 404));
      workflow.downloads.push(body.format as Format);
      return route.fulfill({ status: 200, contentType: 'application/zip', body: Buffer.from('PK\u0003\u0004synthetic-encrypted-download') });
    }
    if (method === 'GET' && path === '/super-admin/institution-data-exports/summary') {
      return route.fulfill(response({ counts: counts(workflow) }));
    }
    if (method === 'GET' && path === '/super-admin/institution-data-exports') {
      const pending = workflow.request?.status === 'PENDING' ? [workflow.request] : [];
      return route.fulfill(response(pageData(pending)));
    }
    if (method === 'POST' && /^\/super-admin\/institution-data-exports\/\d+\/approve$/.test(path)) {
      const body = request.postDataJSON() as { password: string };
      if (body.password !== workflow.superAdminPassword) {
        return route.fulfill(response({ message: 'Review password rejected' }, 401));
      }
      if (workflow.request) {
        workflow.request.status = 'APPROVED';
        workflow.request.reviewedByEmail = superAdminEmail;
        workflow.request.reviewedAt = new Date().toISOString();
        addStatusNotification(workflow, 'APPROVED', 'Your export request was approved.');
      }
      return route.fulfill(response(workflow.request));
    }
    if (method === 'POST' && /^\/super-admin\/institution-data-exports\/\d+\/reject$/.test(path)) {
      const body = request.postDataJSON() as { password: string; reason: string };
      if (body.password !== workflow.superAdminPassword) {
        return route.fulfill(response({ message: 'Review password rejected' }, 401));
      }
      if (workflow.request) {
        workflow.request.status = 'REJECTED';
        workflow.request.reviewedByEmail = superAdminEmail;
        workflow.request.reviewedAt = new Date().toISOString();
        workflow.request.decisionReason = body.reason;
        addStatusNotification(workflow, 'REJECTED', 'Your export request was declined.');
      }
      return route.fulfill(response(workflow.request));
    }
    if (method === 'GET' && /^\/super-admin\/institution-data-exports\/\d+$/.test(path)) {
      return route.fulfill(workflow.request ? response(workflow.request) : response({}, 404));
    }
    if (method === 'GET' && /^\/super-admin\/institution-data-exports\/\d+\/history$/.test(path)) {
      return route.fulfill(response(pageData([])));
    }
    if (method === 'GET' && /^\/institution-data-exports\/\d+$/.test(path)) {
      return route.fulfill(response({}, 404));
    }
    if (method === 'GET' && /^\/institution-data-exports\/\d+\/history$/.test(path)) {
      return route.fulfill(response(pageData([])));
    }
    return route.fulfill(response(pageData([])));
  });
}

async function startSyntheticSession(context: BrowserContext, role: 'ADMIN' | 'SUPER_ADMIN', email: string) {
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ sub: email, role, iat: now, exp: now + 3600 })).toString('base64url');
  const token = `synthetic.${payload}.acceptance`;
  await context.addInitScript(value => {
    sessionStorage.setItem('access_token', value);
    sessionStorage.setItem('refresh_token', 'synthetic-acceptance-refresh');
  }, token);
}

async function requestAllFormats(page: Page) {
  await page.goto('/admin/dashboard');
  await expectNoHorizontalOverflow(page);
  const mobileNavigation = page.getByRole('button', { name: 'Open navigation' });
  if (await mobileNavigation.isVisible()) await mobileNavigation.click();
  await page.getByRole('button', { name: /Open profile and institution export updates/ }).click();
  const exportHeading = page.getByRole('heading', { name: 'Institution Data Export' });
  await expect(exportHeading).toBeVisible();
  await exportHeading.scrollIntoViewIfNeeded();
  const formatInputs = page.locator('.format-grid input[type="checkbox"]');
  await expect(formatInputs).toHaveCount(4);
  for (let index = 1; index < 4; index++) await formatInputs.nth(index).check();
  await page.getByLabel('Reason for this request').fill('V98 browser full workflow synthetic request');
  await page.getByRole('button', { name: 'Request data export' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Submit request' }).click();
  await expect(page.getByText('Your export request was submitted for review.')).toBeVisible();
}

async function expectNoHorizontalOverflow(page: Page) {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport);
}

function newWorkflow(): SyntheticWorkflow {
  return { request: null, nextId: 9801001, accountPassword: randomUUID(),
    superAdminPassword: randomUUID(), notifications: [], downloads: [] };
}

test('synthetic Admin and Super Admin complete a four-format request, review, notification and download flow', async ({ browser }, testInfo) => {
  const workflow = newWorkflow();
  const adminContext = await browser.newContext();
  const superAdminContext = await browser.newContext();
  try {
    const superAdminPage = await superAdminContext.newPage();
    await startSyntheticSession(superAdminContext, 'SUPER_ADMIN', superAdminEmail);
    await installSyntheticApi(superAdminPage, 'SUPER_ADMIN', workflow);
    await superAdminPage.goto('/super-admin/institution-data-exports');
    await expectNoHorizontalOverflow(superAdminPage);
    await expect(superAdminPage.locator('.pending-count strong')).toHaveText('0');
    await expect(superAdminPage.locator('.nav-badge')).toHaveCount(0);

    const adminPage = await adminContext.newPage();
    await startSyntheticSession(adminContext, 'ADMIN', adminEmail);
    await installSyntheticApi(adminPage, 'ADMIN', workflow);
    await requestAllFormats(adminPage);
    expect(workflow.request?.selectedFormats).toEqual(formats);

    await superAdminPage.getByRole('button', { name: 'Refresh queue' }).click();
    await expect(superAdminPage.locator('.pending-count strong')).toHaveText('1');
    await expect(superAdminPage.locator('.nav-badge')).toHaveText('1');
    await superAdminPage.getByRole('button', { name: 'Approve', exact: true }).click();
    await superAdminPage.getByLabel('Your account password').fill(workflow.superAdminPassword);
    await superAdminPage.getByRole('button', { name: 'Verify and approve' }).click();
    await expect(superAdminPage.locator('.pending-count strong')).toHaveText('0');
    await expect(superAdminPage.locator('.nav-badge')).toHaveCount(0);
    expect(workflow.request?.status).toBe('APPROVED');
    await superAdminPage.screenshot({
      path: testInfo.outputPath(`super-admin-approved-${testInfo.project.name}.png`),
      fullPage: true,
    });

    markReady(workflow);
    await adminPage.getByRole('button', { name: 'Refresh', exact: true }).click();
    await adminPage.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(adminPage.locator('.request-item .status-badge')).toHaveText('Ready');
    await expect(adminPage.getByText('Your export request was approved.')).toBeVisible();
    await expect(adminPage.getByText('Your export files are ready to download.')).toBeVisible();
    await adminPage.screenshot({
      path: testInfo.outputPath(`admin-ready-${testInfo.project.name}.png`),
      fullPage: true,
    });
    for (const format of formats) {
      const formatDownload = adminPage.locator('.format-download').filter({ hasText: format === 'EXCEL' ? 'Excel' : format });
      await formatDownload.getByRole('button', { name: 'Download ZIP' }).click();
      if (format === 'JSON') {
        await adminPage.getByLabel('Account password').fill(randomUUID());
        await adminPage.getByRole('button', { name: 'Verify and download' }).click();
        await expect(adminPage.getByRole('alert')).toContainText('Password verification failed');
      }
      await adminPage.getByLabel('Account password').fill(workflow.accountPassword);
      const downloadWait = adminPage.waitForEvent('download');
      await adminPage.getByRole('button', { name: 'Verify and download' }).click();
      const download = await downloadWait;
      expect(download.suggestedFilename()).toContain(format.toLowerCase());
    }
    expect(workflow.downloads).toEqual(formats);
  } finally {
    await Promise.all([adminContext.close(), superAdminContext.close()]);
  }
});

test('Admin cancellation, Super Admin rejection and isolated non-owner lookup stay separate', async ({ browser }) => {
  const workflow = newWorkflow();
  const adminContext = await browser.newContext();
  const superAdminContext = await browser.newContext();
  try {
    const adminPage = await adminContext.newPage();
    await startSyntheticSession(adminContext, 'ADMIN', adminEmail);
    await installSyntheticApi(adminPage, 'ADMIN', workflow);
    await requestAllFormats(adminPage);
    await adminPage.locator('.active-request').getByRole('button', { name: 'Cancel request' }).click();
    await adminPage.locator('app-confirmation-dialog .confirmation-dialog')
      .getByRole('button', { name: 'Cancel request' }).click();
    await expect(adminPage.getByText('The pending export request was cancelled.')).toBeVisible();
    expect(workflow.request?.status).toBe('CANCELLED');

    workflow.request = null;
    await requestAllFormats(adminPage);
    const superAdminPage = await superAdminContext.newPage();
    await startSyntheticSession(superAdminContext, 'SUPER_ADMIN', superAdminEmail);
    await installSyntheticApi(superAdminPage, 'SUPER_ADMIN', workflow);
    await superAdminPage.goto('/super-admin/institution-data-exports');
    await expectNoHorizontalOverflow(superAdminPage);
    await superAdminPage.getByRole('button', { name: 'Reject', exact: true }).click();
    await superAdminPage.getByLabel('Rejection reason').fill('Synthetic rejection reason');
    await superAdminPage.getByLabel('Your account password').fill(workflow.superAdminPassword);
    await superAdminPage.getByRole('button', { name: 'Verify and reject' }).click();
    await expect(superAdminPage.getByText(/was rejected/)).toBeVisible();
    expect(workflow.request?.status).toBe('REJECTED');

    const ownerLookup = await superAdminPage.evaluate(async id => {
      const result = await fetch(`/api/v1/institution-data-exports/${id}`);
      return result.status;
    }, workflow.request!.id);
    expect(ownerLookup).toBe(404);
  } finally {
    await Promise.all([adminContext.close(), superAdminContext.close()]);
  }
});
