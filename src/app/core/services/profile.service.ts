import { Injectable, inject } from '@angular/core';
import { Observable, shareReplay, tap } from 'rxjs';

import { ApiService } from './api.service';
import { API_ENDPOINTS } from '../constants/api-endpoints';
import { TokenService } from '../auth/token.service';
import { ListNavigationContextService } from './list-navigation-context.service';

export const INSTITUTION_CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const INSTITUTION_CODE_PATTERN =
  /^[A-Z0-9]{4,32}$/;

export function normalizeInstitutionCode(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

export function isValidInstitutionCode(value: string | null | undefined): boolean {
  return INSTITUTION_CODE_PATTERN.test(normalizeInstitutionCode(value));
}

export interface Profile {
  id: number;

  firstName: string | null;
  lastName: string | null;

  email: string;
  institutionCode: string | null;
  role: string;

  isActive: boolean;

  phone: string | null;

  rollNumber: string | null;
  teacherNumber: string | null;

  enrollmentNumber: string | null;

  academicYear: string | null;
  className: string | null;
  section: string | null;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface UpdateInstitutionCodeRequest {
  institutionCode: string;
}

export interface ProfileResponse {
  success: boolean;
  message: string;
  data: Profile;
  errors: unknown;
}

@Injectable({
  providedIn: 'root'
})
export class ProfileService {

  private readonly api = inject(ApiService);
  private readonly tokenService = inject(TokenService);
  private readonly listNavigationContext = inject(ListNavigationContextService);
  private cachedProfileKey: string | null = null;
  private cachedProfileRequest: Observable<ProfileResponse> | null = null;

  getMyProfile(): Observable<ProfileResponse> {
    const profileKey = this.currentProfileKey();
    if (!this.cachedProfileRequest || this.cachedProfileKey !== profileKey) {
      this.cachedProfileKey = profileKey;
      this.cachedProfileRequest = this.api.get<ProfileResponse>(
        API_ENDPOINTS.PROFILE.BASE
      ).pipe(shareReplay({ bufferSize: 1, refCount: false }));
    }

    return this.cachedProfileRequest;
  }

  changePassword(
    request: ChangePasswordRequest
  ): Observable<any> {
    return this.api.put(
      API_ENDPOINTS.PROFILE.CHANGE_PASSWORD,
      request
    );
  }

  updateInstitutionCode(
    request: UpdateInstitutionCodeRequest
  ): Observable<ProfileResponse> {
    const profileKey = this.currentProfileKey();
    return this.api.put<ProfileResponse>(
      API_ENDPOINTS.PROFILE.UPDATE_INSTITUTION_CODE,
      request
    ).pipe(tap(response => {
      if (response?.success !== true) return;
      this.listNavigationContext.clear();
      if (this.cachedProfileKey === profileKey) {
        this.cachedProfileRequest = null;
        this.cachedProfileKey = null;
      }
    }));
  }

  private currentProfileKey(): string | null {
    const payload = this.tokenService.getPayload();
    return payload ? `${payload.sub}:${payload.iat}:${payload.role}` : null;
  }
}
