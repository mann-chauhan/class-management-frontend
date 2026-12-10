import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from '@angular/router';

import { authGuard } from './auth.guard';
import { AuthStateService } from '../auth/auth-state.service';
import { Observable, of } from 'rxjs';

describe('authGuard', () => {
  const route = {} as ActivatedRouteSnapshot;
  const state = {} as RouterStateSnapshot;

  it('allows an unexpired token', () => {
    const authStateService = {
      restoreSession: vi.fn(() => of(true))
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthStateService, useValue: authStateService },
        { provide: Router, useValue: { createUrlTree: vi.fn() } }
      ]
    });

    const result = TestBed.runInInjectionContext(() => authGuard(route, state));

    expect(result).toBeDefined();
    expect(authStateService.restoreSession).toHaveBeenCalledTimes(1);
  });

  it('redirects when the token is missing, malformed, or expired', () => {
    const redirect = { path: '/login' };
    const router = { createUrlTree: vi.fn(() => redirect) };
    const authStateService = {
      restoreSession: vi.fn(() => of(false))
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthStateService, useValue: authStateService },
        { provide: Router, useValue: router }
      ]
    });

    const result = TestBed.runInInjectionContext(() => authGuard(route, state));

    expect(result).toBeDefined();

    (result as Observable<unknown>)
      .subscribe(value => expect(value).toBe(redirect));

    expect(router.createUrlTree).toHaveBeenCalledWith(['/login']);
  });
});
