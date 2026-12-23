import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test, type Browser, type BrowserContext, type Page, type APIRequestContext } from '@playwright/test';

type Format = 'JSON' | 'EXCEL' | 'CSV' | 'PDF';
const formats: Format[] = ['JSON', 'EXCEL', 'CSV', 'PDF'];
const apiBase = 'http://127.0.0.1:18080/api/v1';
const scenario = process.env.E2E_SCENARIO ?? '';

function value(name: string): string {
  const found = process.env[name];
  if (!found) throw new Error(`Missing synthetic acceptance input: ${name}`);
  return found;
}

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 30_000 });
}

async function openProfile(page: Page): Promise<void> {
  const menuButton = page.getByRole('button', { name: 'Open navigation' });
  if (await menuButton.isVisible().catch(() => false)) await menuButton.click();
  await page.getByRole('button', { name: /Open profile and institution export updates/ }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'My Profile' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Institution Data Export' })).toBeVisible();
}

async function submitRequest(page: Page, reason: string, selected: Format[]): Promise<number> {
  const inputs = page.locator('.format-grid input[type="checkbox"]');
  await expect(inputs).toHaveCount(4);
  for (let index = 0; index < formats.length; index++) {
    const input = inputs.nth(index);
    if (selected.includes(formats[index])) await input.check();
    else await input.uncheck();
  }
  await page.getByLabel('Reason for this request').fill(reason);
  const created = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/api/v1/institution-data-exports');
  await page.getByRole('button', { name: 'Request data export' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Submit request' }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const payload = await response.json();
  return Number(payload.data.id);
}

async function loginApi(client: APIRequestContext, email: string, password: string): Promise<string> {
  const response = await client.post(`${apiBase}/auth/login`, { data: { email, password } });
  expect(response.status()).toBe(200);
  const payload = await response.json();
  expect(payload.data.accessToken).toBeTruthy();
  return payload.data.accessToken as string;
}

async function requestStatus(page: Page, id: number): Promise<string> {
  return page.evaluate(async ({ base, requestId }) => {
    const token = sessionStorage.getItem('access_token');
    const response = await fetch(`${base}/institution-data-exports/${requestId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return `HTTP_${response.status}`;
    const payload = await response.json();
    return payload.data.status as string;
  }, { base: apiBase, requestId: id });
}

async function pendingBadgeCount(page: Page): Promise<number> {
  const badge = page.locator('a.nav-item[href="/super-admin/institution-data-exports"] .nav-badge');
  return await badge.isVisible().catch(() => false) ? Number((await badge.innerText()).trim()) : 0;
}

async function currentViewport(browser: Browser, page: Page, projectName: string): Promise<BrowserContext> {
  const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
  return browser.newContext({ viewport, deviceScaleFactor: projectName === 'mobile-chromium' ? 2 : 1 });
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport);
}

test('live Admin and Super Admin request, approve, notify, generate and download all formats', async ({ browser, page }, testInfo) => {
  test.skip(scenario !== 'workflow' || testInfo.project.name !== 'desktop-chromium', 'Mutating live workflow runs once on desktop.');
  test.setTimeout(8 * 60_000);
  const outputDirectory = value('E2E_SCREENSHOT_DIRECTORY');
  await mkdir(outputDirectory, { recursive: true });
  const superContext = await currentViewport(browser, page, testInfo.project.name);
  const superPage = await superContext.newPage();
  try {
    await login(superPage, value('E2E_SUPER_ADMIN_EMAIL'), value('E2E_SUPER_ADMIN_PASSWORD'));
    const initialPending = await pendingBadgeCount(superPage);
    await login(page, value('E2E_ADMIN_EMAIL'), value('E2E_ADMIN_PASSWORD'));
    await openProfile(page);
    const requestId = await submitRequest(page, value('E2E_REASON'), formats);

    await expect.poll(() => pendingBadgeCount(superPage), { timeout: 45_000, intervals: [500, 1500, 3000] })
      .toBe(initialPending + 1);
    await superPage.goto('/super-admin/institution-data-exports');
    await superPage.getByRole('button', { name: 'Refresh queue' }).click();
    const queueItem = superPage.locator('.queue-item').filter({ hasText: value('E2E_REASON') });
    await expect(queueItem).toBeVisible();
    await queueItem.getByRole('button', { name: 'Approve' }).click();
    const approvalDialog = superPage.getByRole('dialog', { name: 'Approve export request?' });
    await approvalDialog.locator('#review-password').fill('incorrect-acceptance-password');
    await approvalDialog.getByRole('button', { name: 'Verify and approve' }).click();
    await expect(approvalDialog.getByRole('alert')).toBeVisible();
    await approvalDialog.locator('#review-password').fill(value('E2E_SUPER_ADMIN_PASSWORD'));
    await approvalDialog.getByRole('button', { name: 'Verify and approve' }).click();
    await expect(approvalDialog).toBeHidden();
    await expect.poll(() => pendingBadgeCount(superPage), { timeout: 45_000, intervals: [500, 1500, 3000] })
      .toBe(initialPending);

    await expect.poll(() => requestStatus(page, requestId), { timeout: 180_000, intervals: [1000, 3000, 5000] })
      .toBe('READY');
    await page.screenshot({ path: `${outputDirectory}/admin-ready-desktop.png`, fullPage: true });

    const closeProfile = page.getByRole('button', { name: 'Close profile' });
    if (await closeProfile.isVisible()) await closeProfile.click();
    await openProfile(page);
    const requestItem = page.locator('.request-item').filter({ hasText: `Request #${requestId}` });
    await expect(requestItem).toContainText('Ready');
    const updates = page.locator('.export-updates');
    await expect(updates).toContainText('Approved');
    await expect(updates).toContainText('Ready');

    const downloads: { format: Format; fileName: string }[] = [];
    for (const format of formats) {
      const formatCard = requestItem.locator('.format-download').filter({ hasText: format === 'EXCEL' ? 'Excel' : format });
      await formatCard.getByRole('button', { name: 'Download ZIP' }).click();
      const dialog = page.getByRole('dialog', { name: 'Verify your password' });
      const password = dialog.locator('#export-download-password');
      if (format === 'JSON') {
        await password.fill('incorrect-acceptance-password');
        await dialog.getByRole('button', { name: 'Verify and download' }).click();
        await expect(dialog.getByRole('alert')).toBeVisible();
      }
      await password.fill(value('E2E_ADMIN_PASSWORD'));
      const downloadPromise = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Verify and download' }).click();
      const download = await downloadPromise;
      const archivePath = await download.path();
      expect(archivePath).toBeTruthy();
      const entries = execFileSync('unzip', ['-Z1', archivePath!], { encoding: 'utf8' }).split(/\r?\n/);
      expect(entries).toContain('manifest.json');
      const manifest = JSON.parse(execFileSync('unzip', ['-p', archivePath!, 'manifest.json'], { encoding: 'utf8' }));
      expect(manifest.selectedFormat).toBe(format);
      expect(manifest.institutionId).toBe(Number(value('E2E_EXPECTED_INSTITUTION_ID')));
      if (format === 'JSON') {
        const jsonl = entries.filter(entry => entry.startsWith('data/jsonl/') && entry.endsWith('.jsonl'));
        expect(jsonl).toHaveLength(36);
        const studentLines = execFileSync('unzip', ['-p', archivePath!, 'data/jsonl/students.jsonl'], { encoding: 'utf8' })
          .trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
        const studentIds = studentLines.map((row: { id: number | string }) => String(row.id));
        expect(studentIds).toContain(value('E2E_EXPECTED_STUDENT_ID'));
        expect(studentIds).not.toContain(value('E2E_OTHER_STUDENT_IDS').split(',')[0]);
        expect(studentIds).not.toContain(value('E2E_OTHER_STUDENT_IDS').split(',')[1]);
        for (const entry of jsonl) {
          const text = execFileSync('unzip', ['-p', archivePath!, entry], { encoding: 'utf8' });
          for (const line of text.split(/\r?\n/).filter(Boolean)) {
            const row = JSON.parse(line) as { admin_id?: number | string };
            if (row.admin_id !== undefined) expect(String(row.admin_id)).toBe(value('E2E_EXPECTED_INSTITUTION_ID'));
          }
        }
      } else if (format === 'EXCEL') {
        expect(entries.filter(entry => entry.startsWith('data/excel/') && entry.endsWith('.xlsx'))).toHaveLength(36);
      } else if (format === 'CSV') {
        expect(entries.filter(entry => entry.startsWith('data/csv/') && entry.endsWith('.csv'))).toHaveLength(36);
      } else {
        expect(entries).toContain('report/institution-summary.pdf');
      }
      downloads.push({ format, fileName: download.suggestedFilename() });
      await download.delete();
    }

    const api = await request.newContext();
    try {
      const unauthenticated = await api.post(`${apiBase}/institution-data-exports/${requestId}/download`, {
        data: { format: 'JSON', password: value('E2E_ADMIN_PASSWORD') },
      });
      expect(unauthenticated.status()).toBe(401);

      const teacherToken = await loginApi(api, value('E2E_TEACHER_EMAIL'), value('E2E_TEACHER_PASSWORD'));
      const sameTenantNonAdmin = await api.post(`${apiBase}/institution-data-exports/${requestId}/download`, {
        headers: { Authorization: `Bearer ${teacherToken}` },
        data: { format: 'JSON', password: value('E2E_ADMIN_PASSWORD') },
      });
      expect(sameTenantNonAdmin.status()).toBe(403);

      const otherAdminToken = await loginApi(api, value('E2E_OTHER_ADMIN_EMAIL'), value('E2E_OTHER_ADMIN_PASSWORD'));
      const crossTenantRead = await api.get(`${apiBase}/institution-data-exports/${requestId}`, {
        headers: { Authorization: `Bearer ${otherAdminToken}` },
      });
      expect(crossTenantRead.status()).toBe(404);
      const crossTenantDownload = await api.post(`${apiBase}/institution-data-exports/${requestId}/download`, {
        headers: { Authorization: `Bearer ${otherAdminToken}` },
        data: { format: 'JSON', password: value('E2E_OTHER_ADMIN_PASSWORD') },
      });
      expect(crossTenantDownload.status()).toBe(404);

      const superToken = await loginApi(api, value('E2E_SUPER_ADMIN_EMAIL'), value('E2E_SUPER_ADMIN_PASSWORD'));
      const superDownload = await api.post(`${apiBase}/institution-data-exports/${requestId}/download`, {
        headers: { Authorization: `Bearer ${superToken}` },
        data: { format: 'JSON', password: value('E2E_SUPER_ADMIN_PASSWORD') },
      });
      expect(superDownload.status()).toBe(403);
    } finally {
      await api.dispose();
    }

    const rejectionReason = `${value('E2E_RUN_ID')} synthetic rejection path`;
    const rejectionId = await submitRequest(page, rejectionReason, ['JSON']);
    await superPage.goto('/super-admin/institution-data-exports');
    await superPage.getByRole('button', { name: 'Refresh queue' }).click();
    const rejectionItem = superPage.locator('.queue-item').filter({ hasText: rejectionReason });
    await expect(rejectionItem).toBeVisible();
    await rejectionItem.getByRole('button', { name: 'Reject' }).click();
    const rejectDialog = superPage.getByRole('dialog', { name: 'Reject export request?' });
    await rejectDialog.locator('#export-rejection-reason').fill('Synthetic browser acceptance rejection');
    await rejectDialog.locator('#review-password').fill(value('E2E_SUPER_ADMIN_PASSWORD'));
    await rejectDialog.getByRole('button', { name: 'Verify and reject' }).click();
    await expect.poll(() => requestStatus(page, rejectionId), { timeout: 15_000 }).toBe('REJECTED');

    const cancelReason = `${value('E2E_RUN_ID')} synthetic cancellation path`;
    const cancelId = await submitRequest(page, cancelReason, ['CSV']);
    const activeCancel = page.locator('.active-request').getByRole('button', { name: 'Cancel request' });
    await activeCancel.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel request' }).click();
    await expect.poll(() => requestStatus(page, cancelId), { timeout: 15_000 }).toBe('CANCELLED');

    await writeFile(value('E2E_RESULT_FILE'), JSON.stringify({ requestId, downloads }, null, 2), { mode: 0o600 });
  } finally {
    await superContext.close();
  }
});

test('live Admin profile and Super Admin sidebar remain usable at this viewport', async ({ browser, page }, testInfo) => {
  test.skip(scenario !== 'workflow', 'Visual screenshots are captured during the workflow run.');
  test.setTimeout(120_000);
  const outputDirectory = value('E2E_SCREENSHOT_DIRECTORY');
  await mkdir(outputDirectory, { recursive: true });
  await login(page, value('E2E_ADMIN_EMAIL'), value('E2E_ADMIN_PASSWORD'));
  await page.goto('/admin/dashboard');
    await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: `${outputDirectory}/admin-dashboard-${testInfo.project.name}.png`, fullPage: true });
  await openProfile(page);
    await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: `${outputDirectory}/admin-profile-${testInfo.project.name}.png`, fullPage: true });
  const adminDialog = page.getByRole('dialog', { name: 'My Profile' });
  await expect(adminDialog.getByRole('heading', { name: 'Institution Data Export' })).toBeVisible();
  const superContext = await currentViewport(browser, page, testInfo.project.name);
  try {
    const superPage = await superContext.newPage();
    await login(superPage, value('E2E_SUPER_ADMIN_EMAIL'), value('E2E_SUPER_ADMIN_PASSWORD'));
    await superPage.goto('/super-admin/institution-data-exports');
    const menuButton = superPage.getByRole('button', { name: 'Open navigation' });
    if (await menuButton.isVisible().catch(() => false)) await menuButton.click();
    await expect(superPage.getByRole('heading', { name: 'Data Export Requests' })).toBeVisible();
    await expectNoHorizontalOverflow(superPage);
    await expect(superPage.getByRole('link', { name: /Data Export Requests/ })).toBeVisible();
    await superPage.screenshot({ path: `${outputDirectory}/super-admin-sidebar-${testInfo.project.name}.png`, fullPage: true });
  } finally {
    await superContext.close();
  }
});

test('live expired artifact is not downloadable', async ({ page, request }, testInfo) => {
  test.skip(scenario !== 'expiry' || testInfo.project.name !== 'desktop-chromium', 'Expiry scenario runs once on desktop.');
  const requestId = Number(value('E2E_EXPIRED_REQUEST_ID'));
  await login(page, value('E2E_ADMIN_EMAIL'), value('E2E_ADMIN_PASSWORD'));
  await openProfile(page);
  const row = page.locator('.request-item').filter({ hasText: `Request #${requestId}` });
  await expect(row).toContainText('Expired');
  await expect(row.getByRole('button', { name: 'Download ZIP' })).toHaveCount(0);
  const status = await requestStatus(page, requestId);
  expect(status).toBe('EXPIRED');
  const token = await page.evaluate(() => sessionStorage.getItem('access_token'));
  const response = await request.post(`${apiBase}/institution-data-exports/${requestId}/download`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { format: 'JSON', password: value('E2E_ADMIN_PASSWORD') },
  });
  expect(response.status()).toBe(404);
});
