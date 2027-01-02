import { Injectable, Injector } from '@angular/core';
import {
  Observable,
  catchError,
  defer,
  finalize,
  map,
  of,
  shareReplay,
  tap,
  throwError
} from 'rxjs';

import { TokenService } from './token.service';
import { AuthService } from './auth.service';
import { PermissionService } from './permission.service';
import { UserRole } from '../models/user-role.model';
import { StudentOverviewWizardStateService } from '../services/student-overview-wizard-state.service';
import { Router } from '@angular/router';
import { RefreshResponse } from '../../features/auth/models/login-response.model';
import { ListNavigationContextService } from '../services/list-navigation-context.service';

@Injectable({
  providedIn: 'root',
})
export class AuthStateService {

  constructor(
    private readonly tokenService: TokenService,
    private readonly studentOverviewWizardState: StudentOverviewWizardStateService,
    private readonly listNavigationContext: ListNavigationContextService,
    private readonly injector: Injector,
    private readonly router: Router
  ) { }

  private sessionTerminated = false;
  private localSessionCleared = false;
  private sessionGeneration = 0;
  private sessionRestoration$: Observable<boolean> | null = null;
  private refreshOperation: {
    accessToken: string | null;
    refreshToken: string;
    generation: number;
    response$: Observable<RefreshResponse>;
  } | null = null;

  isAuthenticated(): boolean {
    return this.tokenService.hasToken();
  }

  getRole(): UserRole | null {
    return this.tokenService.getRole() as UserRole | null;
  }

  getIdentitySubject(): string | null {
    return this.tokenService.getIdentitySubject();
  }

  startSession(): void {
    this.listNavigationContext.clear();
    this.sessionGeneration++;
    this.sessionTerminated = false;
    this.localSessionCleared = false;
  }

  restoreSession(): Observable<boolean> {
    if (this.hasRestorableSession()) {
      return of(true);
    }

    if (this.sessionTerminated) {
      return of(false);
    }

    const refreshToken = this.tokenService.getRefreshToken();
    const accessTokenAtStart = this.tokenService.getToken();

    if (!refreshToken) {
      this.terminateSession(accessTokenAtStart);
      return of(false);
    }

    if (this.sessionRestoration$) {
      return this.sessionRestoration$;
    }

    const restoration$ = this.refreshSession(accessTokenAtStart, refreshToken).pipe(
      map(() => true),
      catchError(() => of(false)),
      finalize(() => {
        this.sessionRestoration$ = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false })
    );

    this.sessionRestoration$ = restoration$;
    return restoration$;
  }

  hasRestorableSession(): boolean {
    const hasAccessToken = this.tokenService.hasToken();
    const hasRefreshToken = !!this.tokenService.getRefreshToken();

    return hasAccessToken && hasRefreshToken && !this.sessionTerminated;
  }

  /** Shared refresh operation for guards and authenticated API requests. */
  refreshSession(
    accessTokenAtStart: string | null = this.tokenService.getToken(),
    refreshTokenAtStart: string | null = this.tokenService.getRefreshToken()
  ): Observable<RefreshResponse> {
    if (!refreshTokenAtStart || this.sessionTerminated) {
      return throwError(() => new Error('No refreshable authentication session.'));
    }

    const generationAtStart = this.sessionGeneration;
    const existing = this.refreshOperation;
    if (existing && existing.accessToken === accessTokenAtStart &&
        existing.refreshToken === refreshTokenAtStart &&
        existing.generation === generationAtStart) {
      return existing.response$;
    }

    if (this.tokenService.getToken() !== accessTokenAtStart ||
        this.tokenService.getRefreshToken() !== refreshTokenAtStart) {
      return throwError(() => new Error('Authentication session changed before refresh.'));
    }

    const refresh$ = defer(() =>
      this.injector.get(AuthService).refresh(refreshTokenAtStart)
    ).pipe(
      map(response => {
        if (!this.hasCompleteRefreshResponse(response)) {
          throw new Error('Refresh response did not contain a complete token pair.');
        }
        return response;
      }),
      tap(response => {
        if (this.sessionTerminated ||
            this.sessionGeneration !== generationAtStart ||
            this.tokenService.getToken() !== accessTokenAtStart ||
            this.tokenService.getRefreshToken() !== refreshTokenAtStart) {
          throw new Error('Refresh response belongs to a previous session.');
        }

        this.tokenService.setToken(response.data.accessToken);
        this.tokenService.setRefreshToken(response.data.refreshToken);
        if (!this.tokenService.hasToken()) {
          this.terminateSession(response.data.accessToken);
          throw new Error('Refreshed access token is invalid.');
        }
      }),
      catchError(error => {
        if (!this.sessionTerminated &&
            this.sessionGeneration === generationAtStart &&
            this.tokenService.getToken() === accessTokenAtStart &&
            this.tokenService.getRefreshToken() === refreshTokenAtStart) {
          this.terminateSession(accessTokenAtStart);
        }
        return throwError(() => error);
      }),
      finalize(() => {
        if (this.refreshOperation?.response$ === refresh$) {
          this.refreshOperation = null;
        }
      }),
      shareReplay({ bufferSize: 1, refCount: false })
    );

    this.refreshOperation = {
      accessToken: accessTokenAtStart,
      refreshToken: refreshTokenAtStart,
      generation: generationAtStart,
      response$: refresh$
    };

    return refresh$;
  }

  terminateSession(expectedAccessToken?: string | null): void {
    if (expectedAccessToken !== undefined &&
        this.tokenService.getToken() !== expectedAccessToken) {
      return;
    }

    if (this.sessionTerminated && this.localSessionCleared) {
      return;
    }

    this.sessionGeneration++;
    this.sessionTerminated = true;
    this.localSessionCleared = true;
    this.clearLocalSession();

    const currentPath = this.router.url.split('?')[0];

    if (currentPath !== '/login') {
      void this.router.navigate(['/login']);
    }
  }

  logout(): Observable<void> {
    const logoutGeneration = ++this.sessionGeneration;
    this.sessionTerminated = true;
    this.localSessionCleared = false;
    return this.injector.get(AuthService).logout().pipe(
      finalize(() => {
        if (this.sessionGeneration === logoutGeneration && this.sessionTerminated) {
          this.terminateSession();
        }
      })
    );
  }

  private clearLocalSession(): void {
    this.listNavigationContext.clear();
    this.studentOverviewWizardState.clear();
    this.tokenService.removeAllTokens();
    this.injector.get(PermissionService).clear();
  }

  private hasCompleteRefreshResponse(
    response: RefreshResponse
  ): response is RefreshResponse {
    return response?.success === true &&
      typeof response.data?.accessToken === 'string' &&
      response.data.accessToken.length > 0 &&
      typeof response.data?.refreshToken === 'string' &&
      response.data.refreshToken.length > 0;
  }
}
