import {
  HttpContext,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Subject, of } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { AuthStateService } from '../auth/auth-state.service';
import { TokenService } from '../auth/token.service';
import { PermissionService } from '../auth/permission.service';
import { StudentOverviewWizardStateService } from '../services/student-overview-wizard-state.service';
import { authInterceptor, SKIP_AUTH_REFRESH } from './auth.interceptor';
import { environment } from '../../../environments/environment';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpTesting: HttpTestingController;
  let token: string | null;
  let refreshToken: string | null;
  let tokenService: {
    getToken: ReturnType<typeof vi.fn>;
    getRefreshToken: ReturnType<typeof vi.fn>;
    hasToken: ReturnType<typeof vi.fn>;
    setToken: ReturnType<typeof vi.fn>;
    setRefreshToken: ReturnType<typeof vi.fn>;
    removeAllTokens: ReturnType<typeof vi.fn>;
  };
  let authService: { refresh: ReturnType<typeof vi.fn>; logout: ReturnType<typeof vi.fn> };
  let authStateService: AuthStateService;

  const refreshResponse = {
    success: true,
    message: 'Token refreshed successfully',
    data: { accessToken: 'new-access-token', refreshToken: 'new-refresh-token' },
    errors: null
  };
  const apiBaseUrl = environment.apiBaseUrl.replace(/\/+$/, '');

  beforeEach(() => {
    token = 'old-access-token';
    refreshToken = 'refresh-token';
    tokenService = {
      getToken: vi.fn(() => token),
      getRefreshToken: vi.fn(() => refreshToken),
      hasToken: vi.fn(() => !!token),
      setToken: vi.fn((value: string) => { token = value; }),
      setRefreshToken: vi.fn((value: string) => { refreshToken = value; }),
      removeAllTokens: vi.fn(() => { token = null; refreshToken = null; })
    };
    authService = {
      refresh: vi.fn(() => of(refreshResponse)),
      logout: vi.fn(() => of(undefined))
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: TokenService, useValue: tokenService },
        { provide: AuthService, useValue: authService },
        { provide: StudentOverviewWizardStateService, useValue: { clear: vi.fn() } },
        { provide: PermissionService, useValue: { clear: vi.fn() } },
        { provide: Router, useValue: { url: '/admin/dashboard', navigate: vi.fn() } }
      ]
    });

    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
    authStateService = TestBed.inject(AuthStateService);
    vi.spyOn(authStateService, 'terminateSession');
  });

  afterEach(() => httpTesting.verify());

  it('does not attach a stored token to anonymous auth requests', () => {
    const paths = [
      `${apiBaseUrl}/auth/login`,
      `${apiBaseUrl}/auth/refresh`,
      `${apiBaseUrl}/auth/forgot-password`,
      `${apiBaseUrl}/auth/reset-password`,
      `${apiBaseUrl}/auth/student/quick-access`
    ];

    for (const path of paths) {
      http.post(path, {}).subscribe();
      const request = httpTesting.expectOne(path);
      expect(request.request.headers.has('Authorization')).toBe(false);
      request.flush({});
    }
  });

  it('attaches a token only below the configured CMS API path', () => {
    const studentsUrl = `${apiBaseUrl}/students`;
    http.get(studentsUrl).subscribe();
    const cms = httpTesting.expectOne(studentsUrl);
    expect(cms.request.headers.get('Authorization')).toBe('Bearer old-access-token');
    cms.flush({});

    const lookalikeUrl = `${apiBaseUrl}0/students`;
    http.get(lookalikeUrl).subscribe({ error: () => undefined });
    const lookalike = httpTesting.expectOne(lookalikeUrl);
    expect(lookalike.request.headers.has('Authorization')).toBe(false);
    lookalike.flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(authService.refresh).not.toHaveBeenCalled();
    expect(authStateService.terminateSession).not.toHaveBeenCalled();
  });

  it('does not send the CMS token or refresh on an external 401', () => {
    const url = 'https://unrelated.example/api/v1/students';
    http.get(url).subscribe({ error: () => undefined });

    const request = httpTesting.expectOne(url);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(authService.refresh).not.toHaveBeenCalled();
    expect(authStateService.terminateSession).not.toHaveBeenCalled();
  });

  it('does not refresh after invalid login credentials', () => {
    const loginUrl = `${apiBaseUrl}/auth/login`;
    http.post(loginUrl, {}).subscribe({ error: () => undefined });
    httpTesting.expectOne(loginUrl)
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(authService.refresh).not.toHaveBeenCalled();
    expect(authStateService.terminateSession).not.toHaveBeenCalled();
  });

  it('refreshes once and retries with the replacement access token', () => {
    let result: unknown;
    const studentsUrl = `${apiBaseUrl}/students`;
    http.get(studentsUrl).subscribe(value => { result = value; });

    const initial = httpTesting.expectOne(studentsUrl);
    expect(initial.request.headers.get('Authorization')).toBe('Bearer old-access-token');
    initial.flush({}, { status: 401, statusText: 'Unauthorized' });

    const retry = httpTesting.expectOne(studentsUrl);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new-access-token');
    retry.flush({ ok: true });

    expect(result).toEqual({ ok: true });
    expect(authService.refresh).toHaveBeenCalledTimes(1);
    expect(tokenService.setToken).toHaveBeenCalledWith('new-access-token');
    expect(tokenService.setRefreshToken).toHaveBeenCalledWith('new-refresh-token');
    expect(authStateService.terminateSession).not.toHaveBeenCalled();
  });

  it('shares one coordinator refresh across simultaneous 401 responses', () => {
    const pendingRefresh = new Subject<unknown>();
    authService.refresh.mockReturnValue(pendingRefresh.asObservable());
    const results: unknown[] = [];

    const studentsUrl = `${apiBaseUrl}/students`;
    const teachersUrl = `${apiBaseUrl}/teachers`;
    http.get(`${studentsUrl}?page=0`).subscribe({ next: value => results.push(value) });
    http.get(`${teachersUrl}?page=0`).subscribe({ next: value => results.push(value) });
    const requests = httpTesting.match(request =>
      request.url.startsWith(studentsUrl) || request.url.startsWith(teachersUrl)
    );
    expect(requests).toHaveLength(2);
    requests.forEach(request => request.flush({}, { status: 401, statusText: 'Unauthorized' }));
    expect(authService.refresh).toHaveBeenCalledTimes(1);

    pendingRefresh.next(refreshResponse);
    pendingRefresh.complete();
    const retries = httpTesting.match(request =>
      request.url.startsWith(studentsUrl) || request.url.startsWith(teachersUrl)
    );
    expect(retries).toHaveLength(2);
    retries.forEach(request => {
      expect(request.request.headers.get('Authorization')).toBe('Bearer new-access-token');
      request.flush({ ok: true });
    });
    expect(results).toEqual([{ ok: true }, { ok: true }]);
  });

  it('does not retry a single-use proof request after 401', () => {
    let error: unknown;
    http.post(`${apiBaseUrl}/admin/proof-operation`, undefined, {
      context: new HttpContext().set(SKIP_AUTH_REFRESH, true),
      headers: { 'X-Admin-Reauthentication-Proof': 'proof-token' }
    }).subscribe({ error: value => { error = value; } });

    const request = httpTesting.expectOne(`${apiBaseUrl}/admin/proof-operation`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer old-access-token');
    request.flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(authService.refresh).not.toHaveBeenCalled();
  });

  it('does not refresh twice after the retried request returns 401', () => {
    const studentsUrl = `${apiBaseUrl}/students`;
    http.get(studentsUrl).subscribe({ error: () => undefined });
    httpTesting.expectOne(studentsUrl)
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    httpTesting.expectOne(studentsUrl)
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(authService.refresh).toHaveBeenCalledTimes(1);
    expect(authStateService.terminateSession).toHaveBeenCalledTimes(1);
  });
});
