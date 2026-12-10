import { Injectable } from '@angular/core';

import { JwtPayload } from '../../features/auth/models/jwt-payload.model';

@Injectable({
  providedIn: 'root',
})
export class TokenService {

  private readonly TOKEN_KEY = 'access_token';
  private readonly REFRESH_TOKEN_KEY = 'refresh_token';

  setToken(token: string): void {
    sessionStorage.setItem(this.TOKEN_KEY, token);
  }

  getToken(): string | null {
    return sessionStorage.getItem(this.TOKEN_KEY);
  }

  removeToken(): void {
    sessionStorage.removeItem(this.TOKEN_KEY);
  }

  setRefreshToken(token: string): void {
  sessionStorage.setItem(this.REFRESH_TOKEN_KEY, token);
}

getRefreshToken(): string | null {
  return sessionStorage.getItem(this.REFRESH_TOKEN_KEY);
}

removeRefreshToken(): void {
  sessionStorage.removeItem(this.REFRESH_TOKEN_KEY);
}

removeAllTokens(): void {
  this.removeToken();
  this.removeRefreshToken();
}

  hasToken(): boolean {
    const payload = this.getPayload();

    return !!payload &&
      this.hasRequiredClaims(payload) &&
      !this.isTokenExpired();
  }

  getPayload(): JwtPayload | null {

    const token = this.getToken();

    if (!token) {
      return null;
    }

    try {

      const segments = token.split('.');

      if (segments.length !== 3 || !segments[1]) {
        return null;
      }

      const payload = segments[1]
        .replace(/-/g, '+')
        .replace(/_/g, '/');

      const paddedPayload = payload.padEnd(
        payload.length + ((4 - payload.length % 4) % 4),
        '='
      );

      return JSON.parse(atob(paddedPayload));

    } catch {

      return null;
    }
  }

  getRole(): string | null {
    return this.getPayload()?.role ?? null;
  }

  getIdentitySubject(): string | null {
    return this.getPayload()?.sub ?? null;
  }

  isTokenExpired(): boolean {

    const payload = this.getPayload();

    if (!payload || typeof payload.exp !== 'number') {
      return true;
    }

    return Date.now() >= payload.exp * 1000;
  }

  private hasRequiredClaims(payload: JwtPayload): boolean {
    return typeof payload.sub === 'string' &&
      payload.sub.trim().length > 0 &&
      typeof payload.role === 'string' &&
      payload.role.trim().length > 0 &&
      typeof payload.iat === 'number' &&
      Number.isFinite(payload.iat) &&
      typeof payload.exp === 'number' &&
      Number.isFinite(payload.exp);
  }
}
