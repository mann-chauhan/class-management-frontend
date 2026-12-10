import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import { LoginRequest } from '../../features/auth/models/login-request.model';
import {
  LoginResponse,
  RefreshResponse
} from '../../features/auth/models/login-response.model';
import { StudentQuickAccessLoginRequest } from '../../features/auth/models/student-quick-access-login-request.model';

@Injectable({
  providedIn: 'root',
})
export class AuthService {

  private readonly authUrl =
    `${environment.apiBaseUrl}/auth`;

  constructor(
    private readonly http: HttpClient
  ) {}

login(request: LoginRequest): Observable<LoginResponse> {
  return this.http.post<LoginResponse>(
    `${this.authUrl}/login`,
    request
  );
}

studentQuickAccessLogin(
  request: StudentQuickAccessLoginRequest
): Observable<LoginResponse> {
  return this.http.post<LoginResponse>(
    `${this.authUrl}/student/quick-access`,
    request
  );
}

refresh(refreshToken: string): Observable<RefreshResponse> {
  return this.http.post<RefreshResponse>(
    `${this.authUrl}/refresh`,
    { refreshToken }
  );
}

logout(): Observable<void> {
  return this.http.post<void>(
    `${this.authUrl}/logout`,
    {}
  );
}

forgotPassword(email: string): Observable<void> {
  return this.http.post<void>(
    `${this.authUrl}/forgot-password`,
    { email }
  );
}

resetPassword(
  token: string,
  newPassword: string
): Observable<void> {
  return this.http.post<void>(
    `${this.authUrl}/reset-password`,
    {
      token,
      newPassword,
    }
  );
}
}
