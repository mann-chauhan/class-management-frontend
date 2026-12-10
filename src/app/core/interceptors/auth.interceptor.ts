import {
  HttpErrorResponse,
  HttpContextToken,
  HttpInterceptorFn
} from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { TokenService } from '../auth/token.service';
import { AuthStateService } from '../auth/auth-state.service';

const AUTH_RETRY_CONTEXT = new HttpContextToken<boolean>(() => false);

/**
 * Single-use proof requests must not be replayed after a 401 response.
 * The caller still receives the original response and can require fresh
 * re-authentication before making another protected-operation attempt.
 */
export const SKIP_AUTH_REFRESH = new HttpContextToken<boolean>(() => false);

const PUBLIC_AUTH_PATHS = [
  'auth/login',
  'auth/refresh',
  'auth/logout',
  'auth/forgot-password',
  'auth/reset-password',
  'auth/student/quick-access'
] as const;

const ANONYMOUS_AUTH_PATHS = [
  'auth/login',
  'auth/refresh',
  'auth/forgot-password',
  'auth/reset-password',
  'auth/student/quick-access'
] as const;

function currentOrigin(): string {
  return typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
}

function configuredApiBase(): URL {
  return new URL(environment.apiBaseUrl, `${currentOrigin()}/`);
}

function parsedRequestUrl(url: string): URL | null {
  try {
    return new URL(url, `${currentOrigin()}/`);
  } catch {
    return null;
  }
}

function apiRelativePath(url: string): string | null {
  try {
    const apiBase = configuredApiBase();
    const requestUrl = parsedRequestUrl(url);
    if (!requestUrl || requestUrl.origin !== apiBase.origin ||
        requestUrl.username || requestUrl.password) {
      return null;
    }

    const basePath = apiBase.pathname.replace(/\/+$/, '');
    if (!basePath || basePath === '/') {
      return null;
    }
    if (requestUrl.pathname === basePath) {
      return '';
    }
    if (!requestUrl.pathname.startsWith(`${basePath}/`)) {
      return null;
    }
    return requestUrl.pathname.slice(basePath.length + 1);
  } catch {
    return null;
  }
}

function isPostRequestForPath(
  method: string,
  url: string,
  paths: readonly string[]
): boolean {
  const relativePath = apiRelativePath(url);
  return method === 'POST' && relativePath !== null && paths.includes(relativePath);
}

function isPublicAuthRequest(method: string, url: string): boolean {
  return isPostRequestForPath(method, url, PUBLIC_AUTH_PATHS);
}

function isAnonymousAuthRequest(method: string, url: string): boolean {
  return isPostRequestForPath(method, url, ANONYMOUS_AUTH_PATHS);
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const tokenService = inject(TokenService);
  const authStateService = inject(AuthStateService);

  // CMS credentials and refresh behavior are limited to the configured API
  // origin and path. External HTTP 401 responses pass through untouched.
  if (apiRelativePath(req.url) === null) {
    return next(req);
  }

  const isPublicRequest = isPublicAuthRequest(req.method, req.url);
  const isAnonymousRequest = isAnonymousAuthRequest(req.method, req.url);
  const token = tokenService.getToken();

  if (isAnonymousRequest) {
    return next(req.clone({ headers: req.headers.delete('Authorization') }));
  }

  if (!token) {
    return next(req).pipe(
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401 && !isPublicRequest) {
          authStateService.terminateSession(null);
        }
        return throwError(() => error);
      })
    );
  }

  const authReq = req.clone({
    setHeaders: { Authorization: `Bearer ${token}` }
  });

  if (isPublicRequest || req.context.get(SKIP_AUTH_REFRESH)) {
    return next(authReq);
  }

  const retryWithToken = (accessToken: string) => {
    const retryReq = req.clone({
      context: req.context.set(AUTH_RETRY_CONTEXT, true),
      setHeaders: { Authorization: `Bearer ${accessToken}` }
    });
    return next(retryReq).pipe(
      catchError((retryError: HttpErrorResponse) => {
        if (retryError.status === 401) {
          authStateService.terminateSession(accessToken);
        }
        return throwError(() => retryError);
      })
    );
  };

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status !== 401) {
        return throwError(() => error);
      }

      if (req.context.get(AUTH_RETRY_CONTEXT)) {
        authStateService.terminateSession(token);
        return throwError(() => error);
      }

      const currentAccessToken = tokenService.getToken();
      if (currentAccessToken && currentAccessToken !== token) {
        return retryWithToken(currentAccessToken);
      }

      const refreshToken = tokenService.getRefreshToken();
      if (!refreshToken) {
        authStateService.terminateSession(token);
        return throwError(() => error);
      }

      return authStateService.refreshSession(token, refreshToken).pipe(
        switchMap(response => retryWithToken(response.data.accessToken)),
        catchError(() => {
          // A parallel refresh or a new login may have completed after this
          // request received its 401. Retry with that current session once.
          const latestToken = tokenService.getToken();
          if (latestToken && latestToken !== token) {
            return retryWithToken(latestToken);
          }
          return throwError(() => error);
        })
      );
    })
  );
};
