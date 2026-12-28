import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { InstitutionDataExportApiService } from '../../institution-data-export/services/institution-data-export-api.service';
import { AdminInstitutionDataExportComponent } from './admin-institution-data-export.component';

describe('AdminInstitutionDataExportComponent', () => {
  let fixture: ComponentFixture<AdminInstitutionDataExportComponent>;
  let component: AdminInstitutionDataExportComponent;
  let requestQueryId: string | null;
  let router: { navigate: ReturnType<typeof vi.fn> };
  let api: {
    capabilities: ReturnType<typeof vi.fn>;
    adminRequests: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
    history: ReturnType<typeof vi.fn>;
    download: ReturnType<typeof vi.fn>;
  };

  const page = (content: unknown[] = []) => ({ data: {
    content, totalElements: content.length, totalPages: content.length ? 1 : 0, number: 0, size: 10
  } });

  const request = (overrides: Record<string, unknown> = {}) => ({
    id: 7,
    institutionId: 3,
    institutionName: 'Example Institution',
    requestedByEmail: 'admin@example.test',
    reason: 'Annual records copy',
    status: 'PENDING',
    requestedAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    reviewedByEmail: null,
    reviewedAt: null,
    decisionReason: null,
    cancelledByEmail: null,
    cancelledAt: null,
    archiveFileName: null,
    archiveSizeBytes: null,
    expiresAt: null,
    archiveMode: 'SEPARATE_FORMATS',
    selectedFormats: ['JSON'],
    ...overrides
  });

  beforeEach(async () => {
    requestQueryId = null;
    router = { navigate: vi.fn() };
    api = {
      capabilities: vi.fn(() => of({ data: { formatSelectionEnabled: true, generationEnabled: true, retentionSeconds: 172800 } })),
      adminRequests: vi.fn(() => of(page())),
      create: vi.fn(() => of({ data: request({ status: 'PENDING' }) })),
      cancel: vi.fn(() => of({ data: request({ status: 'CANCELLED' }) })),
      history: vi.fn(() => of(page([]))),
      download: vi.fn(() => of(new Blob(['zip'])))
    };
    await TestBed.configureTestingModule({
      imports: [AdminInstitutionDataExportComponent],
      providers: [
        { provide: InstitutionDataExportApiService, useValue: api },
        { provide: ActivatedRoute, useValue: { queryParamMap: of({ get: () => requestQueryId }) } },
        { provide: Router, useValue: router }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(AdminInstitutionDataExportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('selects JSON by default and presents all four formats when the server enables selection', () => {
    expect(component.selectedFormats).toEqual(['JSON']);
    expect(api.capabilities).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.querySelectorAll('.format-option')).toHaveLength(4);
    expect((fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(true);
    expect(component.retentionDescription()).toContain('2 days');
  });

  it('shows the existing unavailable state when overall capabilities returns 404', async () => {
    fixture.destroy();
    api.adminRequests.mockClear();
    api.capabilities.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    fixture = TestBed.createComponent(AdminInstitutionDataExportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.featureAvailable).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Export requests are currently unavailable.');
    expect(api.adminRequests).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it('requires a non-empty reason and at least one selected format', () => {
    component.reason = '   ';
    expect(component.requestCanSubmit).toBe(false);
    component.reason = 'Valid reason';
    component.selectedFormats = [];
    expect(component.requestCanSubmit).toBe(false);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('confirms and submits multiple selected formats with a trimmed reason', () => {
    component.selectedFormats = ['JSON', 'CSV', 'PDF'];
    component.reason = '  Annual records copy  ';
    component.prepareRequest();
    expect(component.pendingConfirmation).toBe('request');
    component.confirmRequest();
    expect(api.create).toHaveBeenCalledWith({
      reason: 'Annual records copy', formats: ['JSON', 'CSV', 'PDF'],
      mediaPolicy: 'STRICT_COMPLETE', acknowledgeMissingHistoricalMedia: false
    });
    expect(component.reason).toBe('');
    expect(component.selectedFormats).toEqual(['JSON']);
  });

  it('requires explicit acknowledgement before requesting missing historical media tolerance', () => {
    component.reason = 'Historical export';
    component.mediaPolicy = 'ALLOW_MISSING_HISTORICAL_MEDIA';
    expect(component.requestCanSubmit).toBe(false);
    component.acknowledgeMissingHistoricalMedia = true;
    expect(component.requestCanSubmit).toBe(true);
    component.prepareRequest();
    component.confirmRequest();
    expect(api.create).toHaveBeenCalledWith({
      reason: 'Historical export', formats: ['JSON'],
      mediaPolicy: 'ALLOW_MISSING_HISTORICAL_MEDIA', acknowledgeMissingHistoricalMedia: true
    });
  });

  it('keeps legacy requests format-free when the server disables format selection', async () => {
    fixture.destroy();
    api.capabilities.mockReturnValue(of({ data: { formatSelectionEnabled: false, generationEnabled: true } }));
    fixture = TestBed.createComponent(AdminInstitutionDataExportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    component.reason = 'Legacy archive request';
    component.prepareRequest();
    component.confirmRequest();
    expect(api.create).toHaveBeenCalledWith({ reason: 'Legacy archive request' });
  });

  it('prevents another request while a pending request exists', () => {
    api.adminRequests.mockReturnValue(of(page([request()])));
    component.loadRequests();
    expect(component.activeRequest?.id).toBe(7);
    expect(component.requestCanSubmit).toBe(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('An export request is already active');
  });

  it('does not offer a download after the READY artifact expiry', () => {
    const expired = request({ status: 'READY', archiveMode: 'LEGACY_COMBINED', archiveSizeBytes: 500,
      expiresAt: '2000-01-01T00:00:00Z' }) as any;
    expect(component.canDownload(expired)).toBe(false);
    const missingExpiry = request({ status: 'READY', archiveMode: 'LEGACY_COMBINED', archiveSizeBytes: 500,
      expiresAt: null }) as any;
    expect(component.canDownload(missingExpiry)).toBe(false);
    const active = request({ status: 'READY', archiveMode: 'LEGACY_COMBINED', archiveSizeBytes: 500,
      expiresAt: '2099-01-01T00:00:00Z' }) as any;
    expect(component.canDownload(active)).toBe(true);
  });

  it('enables only selected separate-format artifacts with complete unexpired metadata', () => {
    const ready = request({ status: 'READY', selectedFormats: ['JSON', 'CSV'], artifacts: [
      { format: 'JSON', sizeBytes: 2400, expiresAt: '2099-01-01T00:00:00Z' },
      { format: 'CSV', sizeBytes: 1800, expiresAt: '2000-01-01T00:00:00Z' }
    ] }) as any;
    expect(component.canDownloadFormat(ready, 'JSON')).toBe(true);
    expect(component.canDownloadFormat(ready, 'CSV')).toBe(false);
    expect(component.canDownloadFormat(ready, 'PDF')).toBe(false);
    expect(component.canDownload(ready)).toBe(false);
    component.openDownload(ready, 'CSV');
    expect(component.downloadRequest).toBeNull();
    component.openDownload(ready, 'JSON');
    expect(component.downloadRequest?.id).toBe(7);
  });

  it('shows request history, reason and audit events in the details drawer', () => {
    const selected = request({ status: 'REJECTED', decisionReason: 'Retention limit reached' }) as any;
    api.history.mockReturnValue(of(page([{
      id: 10, actorEmail: 'reviewer@example.test', actorRole: 'SUPER_ADMIN', eventType: 'REJECTED',
      fromStatus: 'PENDING', toStatus: 'REJECTED', reason: 'Retention limit reached', createdAt: '2026-01-02T00:00:00Z'
    }])));
    component.openDetails(selected);
    fixture.detectChanges();
    expect(api.history).toHaveBeenCalledWith(7, 0, 20);
    expect(fixture.nativeElement.textContent).toContain('Annual records copy');
    expect(fixture.nativeElement.textContent).toContain('Retention limit reached');
    expect(fixture.nativeElement.textContent).toContain('Activity and audit history');
    expect(fixture.nativeElement.textContent).toContain('reviewer@example.test');
  });

  it('searches later request pages for an Admin notification deep link and opens its details', async () => {
    fixture.destroy();
    requestQueryId = '7';
    api.adminRequests.mockClear();
    const pageWith = (content: unknown[], number: number) => ({ data: {
      content, totalElements: 21, totalPages: 3, number, size: 10
    } });
    api.adminRequests.mockImplementation((requestedPage: number) => of(
      requestedPage === 0 ? pageWith([request({ id: 22 })], 0)
        : requestedPage === 1 ? pageWith([request({ id: 12 })], 1)
          : pageWith([request({ id: 7 })], 2)
    ));
    fixture = TestBed.createComponent(AdminInstitutionDataExportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();

    expect(api.adminRequests.mock.calls.map(call => call[0])).toEqual([0, 1, 2]);
    expect(component.page).toBe(2);
    expect(component.detailRequest?.id).toBe(7);
    expect(router.navigate).toHaveBeenCalledWith([], expect.objectContaining({
      queryParams: { requestId: null }, queryParamsHandling: 'merge', replaceUrl: true
    }));
  });

  it('refreshes request state when the tab regains focus', () => {
    const requestCalls = api.adminRequests.mock.calls.length;
    component.onWindowFocus();
    expect(api.adminRequests).toHaveBeenCalledTimes(requestCalls + 1);
  });

  it('clears reauthentication input after a rejected download without exposing response details', () => {
    api.download.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401, error: 'private diagnostic' })));
    const ready = request({ status: 'READY', archiveMode: 'LEGACY_COMBINED', archiveSizeBytes: 100,
      expiresAt: '2099-01-01T00:00:00Z' }) as any;
    component.openDownload(ready, null);
    component.downloadPassword = 'not-persisted';
    component.submitDownload();
    expect(component.downloadPassword).toBe('');
    expect(component.downloadError).not.toContain('private diagnostic');
    expect(component.downloadError).toContain('Password verification failed');
  });

  it('explains rate limiting without exposing the raw response', () => {
    api.download.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 429, error: 'private limit state' })));
    const ready = request({ status: 'READY', archiveMode: 'LEGACY_COMBINED', archiveSizeBytes: 100,
      expiresAt: '2099-01-01T00:00:00Z' }) as any;
    component.openDownload(ready, null);
    component.downloadPassword = 'password';
    component.submitDownload();
    expect(component.downloadError).toContain('Too many password attempts');
    expect(component.downloadError).not.toContain('private limit state');
  });

  it('handles the active-request conflict and refreshes server state', () => {
    api.create.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    component.reason = 'Request for records';
    component.prepareRequest();
    component.confirmRequest();
    expect(component.actionError).toContain('already active');
    expect(api.adminRequests).toHaveBeenCalled();
  });
});
