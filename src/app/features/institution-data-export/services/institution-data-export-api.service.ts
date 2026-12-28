import { Injectable, inject } from '@angular/core';
import { HttpContext, HttpErrorResponse, HttpParams } from '@angular/common/http';
import {
  BehaviorSubject,
  Observable,
  catchError,
  finalize,
  of,
  shareReplay,
  tap,
  throwError
} from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { SKIP_AUTH_REFRESH } from '../../../core/interceptors/auth.interceptor';
import {
  CreateInstitutionDataExportRequest,
  InstitutionDataExportApiResponse,
  InstitutionDataExportAuditEvent,
  InstitutionDataExportCapabilities,
  InstitutionDataExportFormat,
  InstitutionDataExportMediaPolicy,
  InstitutionDataExportNotificationPage,
  InstitutionDataExportPage,
  InstitutionDataExportRequest,
  InstitutionDataExportSummary
} from '../models/institution-data-export.model';

@Injectable({ providedIn: 'root' })
export class InstitutionDataExportApiService {
  private readonly api = inject(ApiService);
  private readonly adminBase = '/institution-data-exports';
  private readonly superAdminBase = '/super-admin/institution-data-exports';
  private readonly unreadExportCountSubject = new BehaviorSubject<number | null>(null);
  private readonly pendingExportCountSubject = new BehaviorSubject<number | null>(null);
  private sessionEpoch = 0;
  private pendingSummaryRequest: Observable<InstitutionDataExportApiResponse<InstitutionDataExportSummary>> | null = null;
  private pendingCapabilitiesRequest: Observable<
    InstitutionDataExportApiResponse<InstitutionDataExportCapabilities>
  > | null = null;
  private cachedCapabilities: InstitutionDataExportApiResponse<InstitutionDataExportCapabilities> | null = null;
  private capabilitiesUnavailable = false;
  readonly unreadExportCount$ = this.unreadExportCountSubject.asObservable();
  readonly pendingExportCount$ = this.pendingExportCountSubject.asObservable();

  resetUnreadExportCount(): void {
    this.sessionEpoch++;
    this.pendingSummaryRequest = null;
    this.pendingCapabilitiesRequest = null;
    this.cachedCapabilities = null;
    this.capabilitiesUnavailable = false;
    this.unreadExportCountSubject.next(0);
    this.pendingExportCountSubject.next(null);
  }

  capabilities(): Observable<InstitutionDataExportApiResponse<InstitutionDataExportCapabilities>> {
    if (this.cachedCapabilities) return of(this.cachedCapabilities);
    if (this.capabilitiesUnavailable) {
      return throwError(() => new HttpErrorResponse({ status: 404, statusText: 'Not Found' }));
    }
    if (this.pendingCapabilitiesRequest) return this.pendingCapabilitiesRequest;

    const epoch = this.sessionEpoch;
    let sharedRequest: Observable<InstitutionDataExportApiResponse<InstitutionDataExportCapabilities>>;
    sharedRequest = this.api.get<InstitutionDataExportApiResponse<InstitutionDataExportCapabilities>>(`${this.adminBase}/capabilities`)
      .pipe(
        tap(response => {
          if (epoch === this.sessionEpoch) this.cachedCapabilities = response;
        }),
        catchError(error => {
          if (epoch === this.sessionEpoch && error?.status === 404) this.capabilitiesUnavailable = true;
          return throwError(() => error);
        }),
        finalize(() => {
          if (this.pendingCapabilitiesRequest === sharedRequest) this.pendingCapabilitiesRequest = null;
        }),
        shareReplay({ bufferSize: 1, refCount: true })
      );
    this.pendingCapabilitiesRequest = sharedRequest;
    return sharedRequest;
  }

  adminRequests(page: number, size: number): Observable<InstitutionDataExportApiResponse<InstitutionDataExportPage<InstitutionDataExportRequest>>> {
    return this.api.get<InstitutionDataExportApiResponse<InstitutionDataExportPage<InstitutionDataExportRequest>>>(
      this.adminBase, new HttpParams().set('page', page).set('size', size));
  }

  create(request: CreateInstitutionDataExportRequest): Observable<InstitutionDataExportApiResponse<InstitutionDataExportRequest>> {
    return this.api.post<InstitutionDataExportApiResponse<InstitutionDataExportRequest>>(this.adminBase, request);
  }

  cancel(id: number): Observable<InstitutionDataExportApiResponse<InstitutionDataExportRequest>> {
    return this.api.post<InstitutionDataExportApiResponse<InstitutionDataExportRequest>>(`${this.adminBase}/${id}/cancel`, {});
  }

  history(id: number, page = 0, size = 20): Observable<InstitutionDataExportApiResponse<InstitutionDataExportPage<InstitutionDataExportAuditEvent>>> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.api.get<InstitutionDataExportApiResponse<InstitutionDataExportPage<InstitutionDataExportAuditEvent>>>(
      `${this.adminBase}/${id}/history`, params);
  }

  notifications(page = 0, size = 10): Observable<InstitutionDataExportApiResponse<InstitutionDataExportNotificationPage>> {
    const epoch = this.sessionEpoch;
    const params = new HttpParams().set('page', page).set('size', size);
    return this.api.get<InstitutionDataExportApiResponse<InstitutionDataExportNotificationPage>>(
      `${this.adminBase}/notifications`, params
    ).pipe(tap(response => {
      if (epoch === this.sessionEpoch) this.unreadExportCountSubject.next(response.data?.unreadCount ?? 0);
    }));
  }

  unreadNotificationCount(): Observable<InstitutionDataExportApiResponse<{ count: number }>> {
    const epoch = this.sessionEpoch;
    return this.api.get<InstitutionDataExportApiResponse<{ count: number }>>(
      `${this.adminBase}/notifications/unread-count`
    ).pipe(tap(response => {
      if (epoch === this.sessionEpoch) this.unreadExportCountSubject.next(response.data?.count ?? 0);
    }));
  }

  markNotificationRead(id: number): Observable<InstitutionDataExportApiResponse<{ count: number }>> {
    const epoch = this.sessionEpoch;
    return this.api.post<InstitutionDataExportApiResponse<{ count: number }>>(
      `${this.adminBase}/notifications/${id}/read`, {}
    ).pipe(tap(response => {
      if (epoch === this.sessionEpoch) this.unreadExportCountSubject.next(response.data?.count ?? 0);
    }));
  }

  download(id: number, password: string, format: InstitutionDataExportFormat | null) {
    const context = new HttpContext().set(SKIP_AUTH_REFRESH, true);
    return this.api.postBlob(`${this.adminBase}/${id}/download`, { password, format }, undefined, context);
  }

  superAdminRequests(
    status: string,
    search: string,
    page: number,
    size: number,
    institutionId?: number,
    format?: InstitutionDataExportFormat
  ): Observable<InstitutionDataExportApiResponse<InstitutionDataExportPage<InstitutionDataExportRequest>>> {
    let params = new HttpParams().set('page', page).set('size', size);
    if (status) params = params.set('status', status);
    if (search.trim()) params = params.set('search', search.trim());
    if (institutionId) params = params.set('institutionId', institutionId);
    if (format) params = params.set('format', format);
    return this.api.get<InstitutionDataExportApiResponse<InstitutionDataExportPage<InstitutionDataExportRequest>>>(this.superAdminBase, params);
  }

  superAdminSummary(): Observable<InstitutionDataExportApiResponse<InstitutionDataExportSummary>> {
    if (this.pendingSummaryRequest) return this.pendingSummaryRequest;
    const epoch = this.sessionEpoch;
    let sharedRequest: Observable<InstitutionDataExportApiResponse<InstitutionDataExportSummary>>;
    sharedRequest = this.api.get<InstitutionDataExportApiResponse<InstitutionDataExportSummary>>(`${this.superAdminBase}/summary`)
      .pipe(
        tap(response => {
          if (epoch === this.sessionEpoch) {
            this.pendingExportCountSubject.next(Number(response.data?.counts?.['PENDING'] ?? 0));
          }
        }),
        finalize(() => {
          if (this.pendingSummaryRequest === sharedRequest) this.pendingSummaryRequest = null;
        }),
        shareReplay({ bufferSize: 1, refCount: true })
      );
    this.pendingSummaryRequest = sharedRequest;
    return sharedRequest;
  }

  superAdminGet(id: number): Observable<InstitutionDataExportApiResponse<InstitutionDataExportRequest>> {
    return this.api.get<InstitutionDataExportApiResponse<InstitutionDataExportRequest>>(`${this.superAdminBase}/${id}`);
  }

  superAdminHistory(id: number, page = 0, size = 20): Observable<InstitutionDataExportApiResponse<InstitutionDataExportPage<InstitutionDataExportAuditEvent>>> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.api.get<InstitutionDataExportApiResponse<InstitutionDataExportPage<InstitutionDataExportAuditEvent>>>(
      `${this.superAdminBase}/${id}/history`, params
    );
  }

  approve(id: number, password: string, approvedMediaPolicy: InstitutionDataExportMediaPolicy = 'STRICT_COMPLETE'): Observable<InstitutionDataExportApiResponse<InstitutionDataExportRequest>> {
    return this.api.post<InstitutionDataExportApiResponse<InstitutionDataExportRequest>>(`${this.superAdminBase}/${id}/approve`, { password, approvedMediaPolicy });
  }

  reject(id: number, password: string, reason: string): Observable<InstitutionDataExportApiResponse<InstitutionDataExportRequest>> {
    return this.api.post<InstitutionDataExportApiResponse<InstitutionDataExportRequest>>(`${this.superAdminBase}/${id}/reject`, { password, reason });
  }
}
