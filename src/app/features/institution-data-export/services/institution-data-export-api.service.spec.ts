import { TestBed } from '@angular/core/testing';
import { HttpContext } from '@angular/common/http';
import { Subject } from 'rxjs';

import { SKIP_AUTH_REFRESH } from '../../../core/interceptors/auth.interceptor';
import { ApiService } from '../../../core/services/api.service';
import { InstitutionDataExportApiService } from './institution-data-export-api.service';

describe('InstitutionDataExportApiService', () => {
  it('ignores a pending-count response from the previous session after reset', () => {
    const response = new Subject<any>();
    const api = { get: vi.fn(() => response.asObservable()) };
    TestBed.configureTestingModule({
      providers: [
        InstitutionDataExportApiService,
        { provide: ApiService, useValue: api }
      ]
    });

    const service = TestBed.inject(InstitutionDataExportApiService);
    const observed: Array<number | null> = [];
    service.pendingExportCount$.subscribe(value => observed.push(value));
    service.superAdminSummary().subscribe();
    service.resetUnreadExportCount();
    response.next({ data: { counts: { PENDING: 8 } } });

    expect(observed).toEqual([null, null]);
  });

  it('shares an in-flight Super Admin summary request between the layout and review page', () => {
    const response = new Subject<any>();
    const api = { get: vi.fn(() => response.asObservable()) };
    TestBed.configureTestingModule({
      providers: [
        InstitutionDataExportApiService,
        { provide: ApiService, useValue: api }
      ]
    });

    const service = TestBed.inject(InstitutionDataExportApiService);
    const first: any[] = [];
    const second: any[] = [];
    service.superAdminSummary().subscribe(value => first.push(value));
    service.superAdminSummary().subscribe(value => second.push(value));
    response.next({ data: { counts: { PENDING: 3 } } });

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
  });

  it('clears unread update count when the authenticated session ends', () => {
    const api = { get: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        InstitutionDataExportApiService,
        { provide: ApiService, useValue: api }
      ]
    });

    const service = TestBed.inject(InstitutionDataExportApiService);
    const observed: Array<number | null> = [];
    service.unreadExportCount$.subscribe(value => observed.push(value));
    service.resetUnreadExportCount();

    expect(observed).toEqual([null, 0]);
  });

  it('does not refresh the authenticated session after an export password verification failure', () => {
    const api = { postBlob: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        InstitutionDataExportApiService,
        { provide: ApiService, useValue: api }
      ]
    });

    TestBed.inject(InstitutionDataExportApiService).download(9801001, 'synthetic-password', 'JSON');

    const [path, body, headers, context] = api.postBlob.mock.calls[0] as [string, unknown, unknown, HttpContext];
    expect(path).toBe('/institution-data-exports/9801001/download');
    expect(body).toEqual({ password: 'synthetic-password', format: 'JSON' });
    expect(headers).toBeUndefined();
    expect(context.get(SKIP_AUTH_REFRESH)).toBe(true);
  });

  it('sends the requested media policy with Super Admin approval', () => {
    const api = { post: vi.fn(() => new Subject<any>().asObservable()) };
    TestBed.configureTestingModule({
      providers: [
        InstitutionDataExportApiService,
        { provide: ApiService, useValue: api }
      ]
    });

    TestBed.inject(InstitutionDataExportApiService)
      .approve(7, 'fresh-password', 'ALLOW_MISSING_HISTORICAL_MEDIA');

    expect(api.post).toHaveBeenCalledWith(
      '/super-admin/institution-data-exports/7/approve',
      { password: 'fresh-password', approvedMediaPolicy: 'ALLOW_MISSING_HISTORICAL_MEDIA' }
    );
  });
});
