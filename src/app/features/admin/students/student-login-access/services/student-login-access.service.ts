import { HttpContext, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { SKIP_AUTH_REFRESH } from '../../../../../core/interceptors/auth.interceptor';
import { SKIP_GLOBAL_ERROR_REDIRECT } from '../../../../../core/interceptors/error.interceptor';
import { ApiService } from '../../../../../core/services/api.service';
import {
  AdminLoginAccessReauthenticationRequest,
  AdminLoginAccessReauthenticationResponse,
  LoginAccessStatusResponse,
  StudentLoginAccessApiResponse,
  StudentSecretCodeResponse
} from '../models/student-login-access.model';

@Injectable({
  providedIn: 'root'
})
export class StudentLoginAccessService {
  private readonly api = inject(ApiService);

  getStatus(studentId: number): Observable<LoginAccessStatusResponse> {
    return this.api.get<LoginAccessStatusResponse>(
      `/students/${studentId}/login-access`
    );
  }

  reauthenticate(
    studentId: number,
    request: AdminLoginAccessReauthenticationRequest
  ): Observable<StudentLoginAccessApiResponse<AdminLoginAccessReauthenticationResponse>> {
    const context = new HttpContext()
      .set(SKIP_AUTH_REFRESH, true)
      .set(SKIP_GLOBAL_ERROR_REDIRECT, true);

    return this.api.post<
      StudentLoginAccessApiResponse<AdminLoginAccessReauthenticationResponse>
    >(
      `/students/${studentId}/login-access/reauthenticate`,
      request,
      { context }
    );
  }

  revealSecretCode(
    studentId: number
  ): Observable<StudentSecretCodeResponse> {
    return this.executeSessionAuthorizedOperation(studentId, 'secret-code/reveal');
  }

  regenerateSecretCode(
    studentId: number
  ): Observable<StudentSecretCodeResponse> {
    return this.executeSessionAuthorizedOperation(studentId, 'secret-code/regenerate');
  }

  convertToQuickAccess(
    studentId: number,
    proof: string
  ): Observable<LoginAccessStatusResponse> {
    const headers = new HttpHeaders({
      'X-Admin-Reauthentication-Proof': proof
    });
    const context = new HttpContext()
      .set(SKIP_AUTH_REFRESH, true)
      .set(SKIP_GLOBAL_ERROR_REDIRECT, true);

    return this.api.post<LoginAccessStatusResponse>(
      `/students/${studentId}/login-access/convert`,
      undefined,
      { headers, context }
    );
  }

  private executeSessionAuthorizedOperation(
    studentId: number,
    operationPath: string
  ): Observable<StudentSecretCodeResponse> {
    const context = new HttpContext()
      .set(SKIP_AUTH_REFRESH, true)
      .set(SKIP_GLOBAL_ERROR_REDIRECT, true);

    return this.api.post<StudentSecretCodeResponse>(
      `/students/${studentId}/login-access/${operationPath}`,
      undefined,
      { context }
    );
  }
}
