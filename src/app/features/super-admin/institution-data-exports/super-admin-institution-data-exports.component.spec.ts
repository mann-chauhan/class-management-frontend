import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';

import { InstitutionDataExportApiService } from '../../institution-data-export/services/institution-data-export-api.service';
import { SuperAdminInstitutionDataExportsComponent } from './super-admin-institution-data-exports.component';

describe('SuperAdminInstitutionDataExportsComponent', () => {
  let fixture: ComponentFixture<SuperAdminInstitutionDataExportsComponent>;
  let component: SuperAdminInstitutionDataExportsComponent;
  let api: {
    superAdminSummary: ReturnType<typeof vi.fn>;
    superAdminRequests: ReturnType<typeof vi.fn>;
    superAdminGet: ReturnType<typeof vi.fn>;
    superAdminHistory: ReturnType<typeof vi.fn>;
    approve: ReturnType<typeof vi.fn>;
    reject: ReturnType<typeof vi.fn>;
  };

  const page = (content: unknown[] = []) => ({ data: {
    content, totalElements: content.length, totalPages: content.length ? 1 : 0, number: 0, size: 20
  } });
  const pending = (overrides: Record<string, unknown> = {}) => ({
    id: 17, institutionId: 5, institutionName: 'North Campus', requestedByEmail: 'owner@example.test',
    reason: 'Records retention', status: 'PENDING', requestedAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z', reviewedByEmail: null, reviewedAt: null, decisionReason: null,
    cancelledByEmail: null, cancelledAt: null, archiveFileName: null, archiveSizeBytes: null, expiresAt: null,
    archiveMode: 'SEPARATE_FORMATS', selectedFormats: ['JSON', 'CSV'], ...overrides
  });

  beforeEach(async () => {
    api = {
      superAdminSummary: vi.fn(() => of({ data: { counts: { PENDING: 2, APPROVED: 1 } } })),
      superAdminRequests: vi.fn(() => of(page([pending()]))),
      superAdminGet: vi.fn((id: number) => of({ data: pending({ id }) })),
      superAdminHistory: vi.fn(() => of(page([{
        id: 9, actorEmail: 'reviewer@example.test', actorRole: 'SUPER_ADMIN', eventType: 'APPROVED',
        fromStatus: 'PENDING', toStatus: 'APPROVED', reason: null, createdAt: '2026-01-02T00:00:00Z'
      }]))),
      approve: vi.fn(() => of({ data: pending({ status: 'APPROVED' }) })),
      reject: vi.fn(() => of({ data: pending({ status: 'REJECTED' }) }))
    };
    await TestBed.configureTestingModule({
      imports: [SuperAdminInstitutionDataExportsComponent],
      providers: [{ provide: InstitutionDataExportApiService, useValue: api }]
    }).compileComponents();
    fixture = TestBed.createComponent(SuperAdminInstitutionDataExportsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('shows the pending summary and review actions without download controls', () => {
    expect(component.statusFilter).toBe('PENDING');
    expect(api.superAdminRequests).toHaveBeenCalledWith('PENDING', '', 0, 20, undefined, undefined);
    expect(component.counts['PENDING']).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('North Campus');
    expect(fixture.nativeElement.textContent).toContain('JSON, CSV');
    expect(fixture.nativeElement.querySelector('.review-actions')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.download-button')).toBeNull();
  });

  it('keeps all historical statuses available through the server-side status filter', () => {
    component.changeStatusFilter('');
    expect(api.superAdminRequests).toHaveBeenLastCalledWith('', '', 0, 20, undefined, undefined);
    expect(fixture.nativeElement.textContent).toContain('All statuses');
  });

  it('loads request details in the dialog without duplicating the queue audit history', () => {
    component.openDetails(pending() as any);
    fixture.detectChanges();
    expect(api.superAdminGet).toHaveBeenCalledWith(17);
    expect(api.superAdminHistory).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Records retention');
    expect(fixture.nativeElement.querySelector('.details-dialog .detail-history')).toBeNull();
  });

  it('shows collapsed history controls for requests in different statuses', () => {
    component.requests = [pending(), pending({ id: 18, status: 'READY' })] as any;
    fixture.detectChanges();

    const controls = fixture.nativeElement.querySelectorAll('.history-toggle');
    expect(controls.length).toBe(2);
    expect(Array.from(controls).map((control: any) => control.getAttribute('aria-expanded'))).toEqual(['false', 'false']);
    expect(controls[0].getAttribute('aria-controls')).not.toBe(controls[1].getAttribute('aria-controls'));
    expect(api.superAdminHistory).not.toHaveBeenCalled();
  });

  it('lazily loads a request history and reuses the cached page after collapse and reopen', () => {
    const control = fixture.nativeElement.querySelector('.history-toggle') as HTMLButtonElement;
    expect(control.getAttribute('aria-expanded')).toBe('false');
    control.click();
    fixture.detectChanges();

    expect(api.superAdminHistory).toHaveBeenCalledTimes(1);
    expect(api.superAdminHistory).toHaveBeenCalledWith(17, 0, 20);
    expect(control.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.nativeElement.querySelector('.request-history-panel').textContent).toContain('Approved');

    control.click();
    fixture.detectChanges();
    expect(control.getAttribute('aria-expanded')).toBe('false');
    control.click();
    fixture.detectChanges();
    expect(api.superAdminHistory).toHaveBeenCalledTimes(1);
  });

  it('renders event label, timestamp, actor, and reason with the existing formatters', () => {
    api.superAdminHistory.mockReturnValue(of(page([{
      id: 31, actorEmail: 'reviewer@example.test', actorRole: 'SUPER_ADMIN', eventType: 'REVIEWED',
      fromStatus: 'PENDING', toStatus: 'APPROVED', reason: 'Verified institution request',
      createdAt: '2026-01-02T00:00:00Z'
    }])));
    component.toggleRequestHistory(17);
    fixture.detectChanges();

    const panel = fixture.nativeElement.querySelector('.request-history-panel');
    expect(panel.textContent).toContain('Approved');
    expect(panel.textContent).toContain(component.formatDate('2026-01-02T00:00:00Z'));
    expect(panel.textContent).toContain('Super Admin');
    expect(panel.textContent).toContain('Verified institution request');
  });

  it('shows a loading state while history is pending', () => {
    const historyResponse = new Subject<any>();
    api.superAdminHistory.mockReturnValue(historyResponse);
    component.toggleRequestHistory(17);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.request-history-panel').textContent).toContain('Loading activity');
    historyResponse.next(page([]));
    fixture.detectChanges();
  });

  it('shows an empty state when a request has no audit events', () => {
    api.superAdminHistory.mockReturnValue(of(page([])));
    component.toggleRequestHistory(17);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.request-history-panel').textContent).toContain('No activity history is available');
  });

  it('shows a safe history error and hides raw server details', () => {
    api.superAdminHistory.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 500, error: { message: 'secret storage path /private/archive/export.zip' }
    })));
    component.toggleRequestHistory(17);
    fixture.detectChanges();

    const panel = fixture.nativeElement.querySelector('.request-history-panel');
    expect(panel.textContent).toContain('Activity history could not be loaded');
    expect(panel.textContent).not.toContain('/private/archive/export.zip');
    expect(panel.querySelector('.history-retry')).not.toBeNull();
  });

  it('uses pagination metadata and caches previously fetched pages', () => {
    api.superAdminHistory.mockImplementation((id: number, requestedPage: number) => of({ data: {
      content: [{
        id: 100 + id + requestedPage, actorEmail: 'reviewer@example.test', actorRole: 'SUPER_ADMIN',
        eventType: 'REVIEWED', fromStatus: null, toStatus: requestedPage ? 'READY' : 'APPROVED',
        reason: `Page ${requestedPage + 1}`, createdAt: '2026-01-02T00:00:00Z'
      }], totalElements: 3, totalPages: 2, number: requestedPage, size: 20
    } }));
    component.toggleRequestHistory(17);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.history-pagination').textContent).toContain('Page 1 of 2 · 3 events');

    (fixture.nativeElement.querySelector('.history-pagination button:last-child') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.superAdminHistory).toHaveBeenLastCalledWith(17, 1, 20);
    expect(fixture.nativeElement.querySelector('.history-events').textContent).toContain('Page 2');

    (fixture.nativeElement.querySelector('.history-pagination button:first-child') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.history-events').textContent).toContain('Page 1');
    expect(api.superAdminHistory).toHaveBeenCalledTimes(2);
  });

  it('keeps history associated with its request when switching the single expanded panel', () => {
    component.requests = [pending(), pending({ id: 18, status: 'READY' })] as any;
    api.superAdminHistory.mockImplementation((id: number) => of(page([{
      id: id * 10, actorEmail: 'reviewer@example.test', actorRole: 'SUPER_ADMIN', eventType: 'REVIEWED',
      fromStatus: null, toStatus: 'APPROVED', reason: `Request ${id} history`, createdAt: '2026-01-02T00:00:00Z'
    }])));
    fixture.detectChanges();

    const controls = fixture.nativeElement.querySelectorAll('.history-toggle');
    controls[0].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.request-history-panel:not([hidden])').length).toBe(1);
    controls[1].click();
    fixture.detectChanges();

    expect(api.superAdminHistory.mock.calls.map((call: unknown[]) => call[0])).toEqual([17, 18]);
    expect(fixture.nativeElement.querySelectorAll('.request-history-panel:not([hidden])').length).toBe(1);
    const visiblePanel = fixture.nativeElement.querySelector('.request-history-panel:not([hidden])');
    expect(visiblePanel.textContent).toContain('Request 18 history');
    expect(visiblePanel.textContent).not.toContain('Request 17 history');
  });

  it('requires a password and a valid mandatory rejection reason', () => {
    component.openReview(pending() as any, 'reject');
    component.currentPassword = 'secret';
    component.rejectionReason = '  ';
    expect(component.canSubmitReview).toBe(false);
    component.rejectionReason = '  Policy limit exceeded  ';
    expect(component.canSubmitReview).toBe(true);
  });

  it('submits a sanitized review payload and clears password after rejection', () => {
    component.openReview(pending() as any, 'reject');
    component.currentPassword = 'private-password';
    component.rejectionReason = '  Policy limit exceeded  ';
    component.submitReview();
    expect(api.reject).toHaveBeenCalledWith(17, 'private-password', 'Policy limit exceeded');
    expect(component.currentPassword).toBe('');
    expect(component.actionSuccess).toContain('was rejected');
  });

  it('requires password reauthentication for approval', () => {
    component.openReview(pending() as any, 'approve');
    expect(component.canSubmitReview).toBe(false);
    component.currentPassword = 'reviewer-password';
    expect(component.canSubmitReview).toBe(false);
    component.policyApprovalAcknowledged = true;
    expect(component.canSubmitReview).toBe(true);
    component.submitReview();
    expect(api.approve).toHaveBeenCalledWith(17, 'reviewer-password', 'STRICT_COMPLETE');
  });

  it('displays and explicitly approves the requested warning policy', () => {
    const request = pending({ requestedMediaPolicy: 'ALLOW_MISSING_HISTORICAL_MEDIA' }) as any;
    component.openReview(request, 'approve');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Allow missing historical media');
    component.currentPassword = 'reviewer-password';
    expect(component.canSubmitReview).toBe(false);
    component.policyApprovalAcknowledged = true;
    component.submitReview();
    expect(api.approve).toHaveBeenCalledWith(17, 'reviewer-password', 'ALLOW_MISSING_HISTORICAL_MEDIA');
  });

  it('labels incomplete ready requests as ready with warnings', () => {
    const request = pending({ status: 'READY', mediaCompletenessStatus: 'INCOMPLETE',
      missingHistoricalMediaCount: 1, requestedMediaPolicy: 'ALLOW_MISSING_HISTORICAL_MEDIA' }) as any;
    component.requests = [request];
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('1 historical media file(s) were genuinely missing');
    api.superAdminGet.mockReturnValue(of({ data: request }));
    component.openDetails(request);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ready with warnings');
    expect(fixture.nativeElement.textContent).toContain('1 historical media file(s) were genuinely missing');
  });

  it('refreshes the queue after a concurrent review conflict and hides raw server data', () => {
    api.reject.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: 'internal database path' })));
    component.openReview(pending() as any, 'reject');
    component.currentPassword = 'password';
    component.rejectionReason = 'Valid reason';
    component.submitReview();
    expect(component.actionError).toContain('Another reviewer changed');
    expect(component.actionError).not.toContain('internal database path');
    expect(api.superAdminRequests).toHaveBeenCalledTimes(2);
    expect(component.currentPassword).toBe('');
  });

  it('explains failed password reauthentication without showing server details', () => {
    api.approve.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 401,
      error: { message: 'Fresh password verification failed at /private/path' }
    })));
    component.openReview(pending() as any, 'approve');
    component.currentPassword = 'incorrect-password';
    component.policyApprovalAcknowledged = true;
    component.submitReview();

    expect(component.actionError).toContain('current password could not be verified');
    expect(component.actionError).not.toContain('/private/path');
    expect(component.currentPassword).toBe('');
  });

  it('distinguishes authorization failures from password failures', () => {
    api.approve.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
    component.openReview(pending() as any, 'approve');
    component.currentPassword = 'reviewer-password';
    component.policyApprovalAcknowledged = true;
    component.submitReview();

    expect(component.actionError).toContain('not authorized to review export requests');
  });

  it('explains password reauthentication rate limiting and hides raw response data', () => {
    api.approve.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 429,
      error: { message: 'rate-limit key /private/redis/key' }
    })));
    component.openReview(pending() as any, 'approve');
    component.currentPassword = 'reviewer-password';
    component.policyApprovalAcknowledged = true;
    component.submitReview();

    expect(component.actionError).toContain('Too many password attempts');
    expect(component.actionError).toContain('Wait before trying again');
    expect(component.actionError).not.toContain('/private/redis/key');
    expect(component.currentPassword).toBe('');
  });

  it('passes the institution filter to the backend and keeps pagination server-side', () => {
    component.institutionIdFilter = '42';
    component.changeInstitutionFilter();
    expect(api.superAdminRequests).toHaveBeenLastCalledWith('PENDING', '', 0, 20, 42, undefined);
  });

  it('filters requests by format through the server-side list contract', () => {
    component.changeFormatFilter('PDF');
    expect(api.superAdminRequests).toHaveBeenLastCalledWith('PENDING', '', 0, 20, undefined, 'PDF');
  });

  it('refreshes the summary and review queue when the tab regains focus', () => {
    const summaryCalls = api.superAdminSummary.mock.calls.length;
    const requestCalls = api.superAdminRequests.mock.calls.length;
    component.onWindowFocus();
    expect(api.superAdminSummary).toHaveBeenCalledTimes(summaryCalls + 1);
    expect(api.superAdminRequests).toHaveBeenCalledTimes(requestCalls + 1);
  });

  it('combines rejected and failed counts for the operational summary', () => {
    component.counts = { REJECTED: 2, FAILED: 3 };
    fixture.detectChanges();
    expect(component.rejectedOrFailedCount).toBe(5);
    expect(fixture.nativeElement.textContent).toContain('Rejected or failed');
  });

  it('does not show review actions for requests no longer pending', () => {
    component.requests = [pending({ status: 'APPROVED' }) as any];
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.review-actions')).toBeNull();
  });

  it('renders a safe unavailable state when the server feature is disabled', async () => {
    api.superAdminSummary.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    api.superAdminRequests.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    component.refresh();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.featureUnavailable).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Export review is unavailable');
    expect(fixture.nativeElement.textContent).not.toContain('database');
  });
});
