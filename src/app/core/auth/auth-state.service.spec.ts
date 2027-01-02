import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';

import { AuthService } from './auth.service';
import { AuthStateService } from './auth-state.service';
import { PermissionService } from './permission.service';
import { TokenService } from './token.service';
import { StudentOverviewWizardStateService } from '../services/student-overview-wizard-state.service';
import { ListNavigationContextService } from '../services/list-navigation-context.service';

describe('AuthStateService', () => {
  let service: AuthStateService;
  let accessToken: string | null;
  let refreshToken: string | null;
  let tokenService: {
    getToken: ReturnType<typeof vi.fn>;
    getRefreshToken: ReturnType<typeof vi.fn>;
    hasToken: ReturnType<typeof vi.fn>;
    setToken: ReturnType<typeof vi.fn>;
    setRefreshToken: ReturnType<typeof vi.fn>;
    removeAllTokens: ReturnType<typeof vi.fn>;
  };
  let wizardState: { clear: ReturnType<typeof vi.fn> };
  let permissionService: { clear: ReturnType<typeof vi.fn> };
  let authService: {
    logout: ReturnType<typeof vi.fn>;
    refresh: ReturnType<typeof vi.fn>;
  };
  let router: { url: string; navigate: ReturnType<typeof vi.fn> };
  let listNavigationContext: { clear: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    accessToken = 'access-token';
    refreshToken = 'refresh-token';
    tokenService = {
      getToken: vi.fn(() => accessToken),
      getRefreshToken: vi.fn(() => refreshToken),
      hasToken: vi.fn(() => true),
      setToken: vi.fn((value: string) => { accessToken = value; }),
      setRefreshToken: vi.fn((value: string) => { refreshToken = value; }),
      removeAllTokens: vi.fn(() => {
        accessToken = null;
        refreshToken = null;
      })
    };
    wizardState = { clear: vi.fn() };
    permissionService = { clear: vi.fn() };
    authService = {
      logout: vi.fn(() => of(undefined)),
      refresh: vi.fn()
    };
    router = { url: '/admin/dashboard', navigate: vi.fn() };
    listNavigationContext = { clear: vi.fn() };

    TestBed.configureTestingModule({
      providers: [
        AuthStateService,
        { provide: TokenService, useValue: tokenService },
        { provide: StudentOverviewWizardStateService, useValue: wizardState },
        { provide: PermissionService, useValue: permissionService },
        { provide: AuthService, useValue: authService },
        { provide: Router, useValue: router },
        { provide: ListNavigationContextService, useValue: listNavigationContext }
      ]
    });

    service = TestBed.inject(AuthStateService);
  });

  it('terminates the session once and redirects to login', () => {
    service.terminateSession();
    service.terminateSession();

    expect(wizardState.clear).toHaveBeenCalledTimes(1);
    expect(tokenService.removeAllTokens).toHaveBeenCalledTimes(1);
    expect(permissionService.clear).toHaveBeenCalledTimes(1);
    expect(listNavigationContext.clear).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('clears session state after explicit logout', () => {
    service.logout().subscribe();

    expect(authService.logout).toHaveBeenCalledTimes(1);
    expect(wizardState.clear).toHaveBeenCalledTimes(1);
    expect(tokenService.removeAllTokens).toHaveBeenCalledTimes(1);
    expect(permissionService.clear).toHaveBeenCalledTimes(1);
  });

  it('does not navigate when termination already occurred on the login route', () => {
    router.url = '/login?returnUrl=%2Fadmin';

    service.terminateSession();

    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('restores a valid Student session without refreshing it', () => {
    const result: boolean[] = [];

    service.restoreSession().subscribe(value => result.push(value));

    expect(result).toEqual([true]);
    expect(authService.refresh).not.toHaveBeenCalled();
  });

  it('refreshes an expired access token once and stores both replacement tokens', () => {
    accessToken = 'expired-access-token';
    tokenService.hasToken
      .mockReturnValueOnce(false)
      .mockReturnValue(true);
    authService.refresh.mockReturnValue(of({
      success: true,
      message: 'Token refreshed successfully',
      data: {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token'
      },
      errors: null
    }));

    const result: boolean[] = [];
    service.restoreSession().subscribe(value => result.push(value));

    expect(result).toEqual([true]);
    expect(authService.refresh).toHaveBeenCalledWith('refresh-token');
    expect(tokenService.setToken).toHaveBeenCalledWith('new-access-token');
    expect(tokenService.setRefreshToken).toHaveBeenCalledWith('new-refresh-token');
  });

  it('clears the local session when refresh omits its replacement token', () => {
    accessToken = 'expired-access-token';
    tokenService.hasToken.mockReturnValue(false);
    authService.refresh.mockReturnValue(of({
      success: true,
      message: 'Token refreshed successfully',
      data: { accessToken: 'new-access-token' },
      errors: null
    }));

    const result: boolean[] = [];
    service.restoreSession().subscribe(value => result.push(value));

    expect(result).toEqual([false]);
    expect(tokenService.removeAllTokens).toHaveBeenCalledTimes(1);
    expect(permissionService.clear).toHaveBeenCalledTimes(1);
  });

  it('shares one restoration refresh across concurrent callers', () => {
    accessToken = 'expired-access-token';
    tokenService.hasToken
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(false)
      .mockReturnValue(true);
    const pending = new Subject<unknown>();
    authService.refresh.mockReturnValue(pending.asObservable());
    const results: boolean[] = [];

    service.restoreSession().subscribe(value => results.push(value));
    service.restoreSession().subscribe(value => results.push(value));

    expect(authService.refresh).toHaveBeenCalledTimes(1);

    pending.next({
      success: true,
      message: 'Token refreshed successfully',
      data: {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token'
      },
      errors: null
    });
    pending.complete();

    expect(results).toEqual([true, true]);
  });

  it('shares one refresh between session restoration and API recovery', () => {
    accessToken = 'expired-access-token';
    tokenService.hasToken
      .mockReturnValueOnce(false)
      .mockReturnValue(true);
    const pending = new Subject<unknown>();
    authService.refresh.mockReturnValue(pending.asObservable());
    const restored: boolean[] = [];
    let apiRefreshError: unknown;

    service.restoreSession().subscribe(value => restored.push(value));
    service.refreshSession('expired-access-token', 'refresh-token')
      .subscribe({ error: error => { apiRefreshError = error; } });

    expect(authService.refresh).toHaveBeenCalledTimes(1);
    pending.next({
      success: true,
      message: 'Token refreshed successfully',
      data: { accessToken: 'new-access-token', refreshToken: 'new-refresh-token' },
      errors: null
    });
    pending.complete();

    expect(restored).toEqual([true]);
    expect(apiRefreshError).toBeUndefined();
    expect(tokenService.setToken).toHaveBeenCalledTimes(1);
    expect(tokenService.setRefreshToken).toHaveBeenCalledTimes(1);
  });

  it('does not restore tokens when logout wins an in-flight refresh', () => {
    accessToken = 'expired-access-token';
    const pendingRefresh = new Subject<unknown>();
    authService.refresh.mockReturnValue(pendingRefresh.asObservable());
    let refreshError: unknown;

    service.refreshSession('expired-access-token', 'refresh-token')
      .subscribe({ error: error => { refreshError = error; } });
    service.logout().subscribe();

    pendingRefresh.next({
      success: true,
      message: 'Token refreshed successfully',
      data: { accessToken: 'late-access-token', refreshToken: 'late-refresh-token' },
      errors: null
    });
    pendingRefresh.complete();

    expect(refreshError).toBeInstanceOf(Error);
    expect(tokenService.setToken).not.toHaveBeenCalled();
    expect(tokenService.setRefreshToken).not.toHaveBeenCalled();
    expect(accessToken).toBeNull();
    expect(refreshToken).toBeNull();
  });

  it('does not let a delayed logout response clear a later login', () => {
    const pendingLogout = new Subject<void>();
    authService.logout.mockReturnValue(pendingLogout.asObservable());

    service.logout().subscribe();
    accessToken = 'new-session-access';
    refreshToken = 'new-session-refresh';
    service.startSession();
    pendingLogout.next();
    pendingLogout.complete();

    expect(accessToken).toBe('new-session-access');
    expect(refreshToken).toBe('new-session-refresh');
    expect(tokenService.removeAllTokens).not.toHaveBeenCalled();
    expect(listNavigationContext.clear).toHaveBeenCalled();
  });

  it('clears local state even when logout fails', () => {
    authService.logout.mockReturnValue(
      throwError(() => new Error('network unavailable'))
    );

    service.logout().subscribe({ error: () => undefined });

    expect(tokenService.removeAllTokens).toHaveBeenCalledTimes(1);
    expect(permissionService.clear).toHaveBeenCalledTimes(1);
    expect(wizardState.clear).toHaveBeenCalledTimes(1);
  });
});
