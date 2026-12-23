import { A11yModule } from '@angular/cdk/a11y';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription, finalize, interval } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { InstitutionDataExportApiService } from '../../institution-data-export/services/institution-data-export-api.service';
import {
  InstitutionDataExportAuditEvent,
  InstitutionDataExportFormat,
  InstitutionDataExportMediaPolicy,
  InstitutionDataExportRequest,
  InstitutionDataExportStatus,
  INSTITUTION_DATA_EXPORT_POLLING_INTERVAL_MS
} from '../../institution-data-export/models/institution-data-export.model';

type ReviewAction = 'approve' | 'reject';

interface RequestHistoryState {
  pages: Map<number, InstitutionDataExportAuditEvent[]>;
  page: number;
  totalPages: number;
  totalElements: number;
  loadingPage: number | null;
  error: string;
}

@Component({
  selector: 'app-super-admin-institution-data-exports',
  standalone: true,
  imports: [CommonModule, FormsModule, A11yModule],
  templateUrl: './super-admin-institution-data-exports.component.html',
  styleUrl: './super-admin-institution-data-exports.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SuperAdminInstitutionDataExportsComponent implements OnInit, OnDestroy {
  private readonly exports = inject(InstitutionDataExportApiService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private polling?: Subscription;
  private requestQuery?: Subscription;
  private detailRequestSubscription?: Subscription;
  private querySequence = 0;
  private summaryRefreshInFlight = false;
  private detailSequence = 0;
  private readonly pageSize = 20;
  private readonly historyPageSize = 20;

  requests: InstitutionDataExportRequest[] = [];
  counts: Partial<Record<string, number>> = {};
  page = 0;
  totalPages = 0;
  totalElements = 0;
  statusFilter = 'PENDING';
  formatFilter: InstitutionDataExportFormat | '' = '';
  institutionIdFilter = '';
  searchDraft = '';
  appliedSearch = '';
  loading = true;
  featureUnavailable = false;
  pageError = '';
  actionError = '';
  actionSuccess = '';
  reviewRequest: InstitutionDataExportRequest | null = null;
  detailRequest: InstitutionDataExportRequest | null = null;
  expandedHistoryRequestId: number | null = null;
  private readonly requestHistory = new Map<number, RequestHistoryState>();
  detailLoading = false;
  detailError = '';
  reviewAction: ReviewAction | null = null;
  currentPassword = '';
  rejectionReason = '';
  passwordVisible = false;
  submitting = false;
  policyApprovalAcknowledged = false;

  constructor() {}

  ngOnInit(): void {
    this.refresh();
    this.polling = interval(INSTITUTION_DATA_EXPORT_POLLING_INTERVAL_MS).subscribe(() => this.refresh(false));
  }

  ngOnDestroy(): void {
    this.polling?.unsubscribe();
    this.requestQuery?.unsubscribe();
    this.detailRequestSubscription?.unsubscribe();
    this.clearPassword();
  }

  @HostListener('window:focus')
  onWindowFocus(): void {
    this.refresh(false);
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (this.detailRequest) {
      event.preventDefault();
      event.stopPropagation();
      this.closeDetails();
    } else if (this.reviewRequest && !this.submitting) {
      event.preventDefault();
      event.stopPropagation();
      this.closeReview();
    }
  }

  refresh(showLoading = true): void {
    this.loadSummary();
    this.loadRequests(showLoading);
  }

  applyFilters(): void {
    this.appliedSearch = this.searchDraft.trim();
    this.page = 0;
    this.loadRequests();
  }

  changeStatusFilter(value: string): void {
    this.statusFilter = value;
    this.page = 0;
    this.loadRequests();
  }

  changeFormatFilter(value: InstitutionDataExportFormat | ''): void {
    this.formatFilter = value;
    this.page = 0;
    this.loadRequests();
  }

  changeInstitutionFilter(): void {
    if (this.institutionIdFilter && (!/^\d+$/.test(this.institutionIdFilter) || Number(this.institutionIdFilter) <= 0)) {
      this.actionError = 'Enter a valid institution identifier.';
      return;
    }
    this.actionError = '';
    this.page = 0;
    this.loadRequests();
  }

  openReview(request: InstitutionDataExportRequest, action: ReviewAction): void {
    if (request.status !== 'PENDING' || this.submitting) return;
    this.reviewRequest = request;
    this.reviewAction = action;
    this.currentPassword = '';
    this.rejectionReason = '';
    this.passwordVisible = false;
    this.policyApprovalAcknowledged = false;
    this.actionError = '';
  }

  openDetails(request: InstitutionDataExportRequest): void {
    const sequence = ++this.detailSequence;
    this.detailRequestSubscription?.unsubscribe();
    this.detailRequest = request;
    this.detailError = '';
    this.detailLoading = true;
    this.detailRequestSubscription = this.exports.superAdminGet(request.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        if (sequence !== this.detailSequence) return;
        this.detailRequest = response.data;
        this.detailLoading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        if (sequence !== this.detailSequence) return;
        this.detailLoading = false;
        this.detailError = this.safeError(error);
        this.cdr.markForCheck();
      }
    });
  }

  toggleRequestHistory(requestId: number): void {
    if (this.expandedHistoryRequestId === requestId) {
      this.expandedHistoryRequestId = null;
      return;
    }
    this.expandedHistoryRequestId = requestId;
    const state = this.historyState(requestId);
    if (!state.pages.has(state.page) && state.loadingPage !== state.page) {
      this.loadRequestHistoryPage(requestId, state.page, state);
    }
  }

  requestHistoryState(requestId: number): RequestHistoryState | null {
    return this.requestHistory.get(requestId) ?? null;
  }

  requestHistoryEvents(state: RequestHistoryState): InstitutionDataExportAuditEvent[] {
    return state.pages.get(state.page) ?? [];
  }

  retryRequestHistory(requestId: number): void {
    const state = this.historyState(requestId);
    if (state.loadingPage !== null) return;
    this.loadRequestHistoryPage(requestId, state.page, state);
  }

  previousRequestHistoryPage(requestId: number): void {
    const state = this.historyState(requestId);
    if (state.page <= 0 || state.loadingPage !== null) return;
    state.page--;
    if (!state.pages.has(state.page)) this.loadRequestHistoryPage(requestId, state.page, state);
  }

  nextRequestHistoryPage(requestId: number): void {
    const state = this.historyState(requestId);
    if (state.page + 1 >= state.totalPages || state.loadingPage !== null) return;
    state.page++;
    if (!state.pages.has(state.page)) this.loadRequestHistoryPage(requestId, state.page, state);
  }

  private historyState(requestId: number): RequestHistoryState {
    let state = this.requestHistory.get(requestId);
    if (!state) {
      state = { pages: new Map(), page: 0, totalPages: 0, totalElements: 0, loadingPage: null, error: '' };
      this.requestHistory.set(requestId, state);
    }
    return state;
  }

  private loadRequestHistoryPage(requestId: number, page: number, state: RequestHistoryState): void {
    if (state.loadingPage !== null) return;
    state.loadingPage = page;
    state.error = '';
    this.cdr.markForCheck();
    this.exports.superAdminHistory(requestId, page, this.historyPageSize).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        const responsePage = response.data?.number ?? page;
        const events = response.data?.content ?? [];
        state.pages.set(responsePage, events);
        state.page = responsePage;
        state.totalPages = response.data?.totalPages ?? (events.length ? 1 : 0);
        state.totalElements = response.data?.totalElements ?? events.length;
        state.loadingPage = null;
        state.error = '';
        this.cdr.markForCheck();
      },
      error: error => {
        state.loadingPage = null;
        state.error = this.safeHistoryError(error);
        this.cdr.markForCheck();
      }
    });
  }

  private safeHistoryError(error: HttpErrorResponse): string {
    if (error?.status === 403) return 'You are not authorized to view this request history.';
    if (error?.status === 404) return 'Activity history is unavailable for this request.';
    return 'Activity history could not be loaded. Please try again.';
  }

  closeDetails(): void {
    this.detailSequence++;
    this.detailRequestSubscription?.unsubscribe();
    this.detailRequest = null;
    this.detailError = '';
  }

  reviewFromDetails(action: ReviewAction): void {
    const request = this.detailRequest;
    if (!request) return;
    this.closeDetails();
    this.openReview(request, action);
  }

  get rejectedOrFailedCount(): number {
    return Number(this.counts['REJECTED'] ?? 0) + Number(this.counts['FAILED'] ?? 0);
  }

  closeReview(): void {
    if (this.submitting) return;
    this.reviewRequest = null;
    this.reviewAction = null;
    this.policyApprovalAcknowledged = false;
    this.rejectionReason = '';
    this.clearPassword();
  }

  get canSubmitReview(): boolean {
    return !this.submitting && !!this.reviewRequest && !!this.currentPassword.trim() &&
      (this.reviewAction !== 'approve' || this.policyApprovalAcknowledged) &&
      (this.reviewAction !== 'reject' || (this.rejectionReason.trim().length >= 3 && this.rejectionReason.trim().length <= 1000));
  }

  submitReview(): void {
    const request = this.reviewRequest;
    const action = this.reviewAction;
    if (!request || !action || !this.canSubmitReview) return;
    this.submitting = true;
    this.actionError = '';
    const password = this.currentPassword;
    const operation = action === 'approve'
      ? this.exports.approve(request.id, password, request.requestedMediaPolicy ?? 'STRICT_COMPLETE')
      : this.exports.reject(request.id, password, this.rejectionReason.trim());
    operation.subscribe({
      next: () => {
        this.submitting = false;
        this.reviewRequest = null;
        this.reviewAction = null;
        this.rejectionReason = '';
        this.clearPassword();
        this.actionSuccess = action === 'approve'
          ? `Request #${request.id} was approved. File generation will run asynchronously.`
          : `Request #${request.id} was rejected.`;
        this.refresh();
        this.cdr.markForCheck();
      },
      error: error => {
        this.submitting = false;
        this.clearPassword();
        this.actionError = this.safeError(error);
        this.refresh(false);
        this.cdr.markForCheck();
      }
    });
  }

  statusLabel(status: InstitutionDataExportStatus): string {
    const labels: Record<string, string> = {
      PENDING: 'Pending review', APPROVED: 'Approved', PROCESSING: 'Processing', READY: 'Ready',
      REJECTED: 'Rejected', CANCELLED: 'Cancelled', FAILED: 'Failed', EXPIRED: 'Expired'
    };
    return labels[status] ?? 'Status update';
  }

  requestStatusLabel(request: InstitutionDataExportRequest): string {
    return request.status === 'READY' && request.mediaCompletenessStatus === 'INCOMPLETE'
      ? 'Ready with warnings' : this.statusLabel(request.status);
  }

  mediaPolicyLabel(policy: InstitutionDataExportMediaPolicy | null | undefined): string {
    return policy === 'ALLOW_MISSING_HISTORICAL_MEDIA'
      ? 'Allow missing historical media' : 'Strict complete export';
  }

  statusClass(status: string): string {
    return ['PENDING', 'APPROVED', 'PROCESSING', 'READY', 'REJECTED', 'CANCELLED', 'FAILED', 'EXPIRED']
      .includes(status) ? status.toLowerCase() : 'unknown';
  }

  formats(request: InstitutionDataExportRequest): string {
    if (request.archiveMode !== 'SEPARATE_FORMATS' || !request.selectedFormats?.length) return 'Legacy combined ZIP';
    return request.selectedFormats.map(format => this.formatLabel(format)).join(', ');
  }

  formatLabel(format: InstitutionDataExportFormat): string {
    return format === 'EXCEL' ? 'Excel' : format;
  }

  actorLabel(role: string): string {
    const labels: Record<string, string> = {
      SUPER_ADMIN: 'Super Admin', ADMIN: 'Admin', SYSTEM: 'System'
    };
    return labels[role] ?? 'Authorized user';
  }

  formatDate(value: string | null): string {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
  }

  previousPage(): void {
    if (this.page <= 0 || this.loading) return;
    this.page--;
    this.loadRequests();
  }

  nextPage(): void {
    if (this.page + 1 >= this.totalPages || this.loading) return;
    this.page++;
    this.loadRequests();
  }

  private loadSummary(): void {
    if (this.summaryRefreshInFlight) return;
    this.summaryRefreshInFlight = true;
    this.exports.superAdminSummary().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { this.summaryRefreshInFlight = false; })
    ).subscribe({
      next: response => {
        this.counts = response.data?.counts ?? {};
        this.featureUnavailable = false;
        this.cdr.markForCheck();
      },
      error: error => {
        if (error?.status === 404) this.featureUnavailable = true;
        this.cdr.markForCheck();
      }
    });
  }

  private loadRequests(showLoading = true): void {
    const sequence = ++this.querySequence;
    this.requestQuery?.unsubscribe();
    if (showLoading) this.loading = true;
    this.pageError = '';
    const institutionId = this.institutionIdFilter.trim();
    this.requestQuery = this.exports.superAdminRequests(
      this.statusFilter,
      this.appliedSearch,
      this.page,
      this.pageSize,
      institutionId ? Number(institutionId) : undefined,
      this.formatFilter || undefined
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        if (sequence !== this.querySequence) return;
        this.requests = response.data?.content ?? [];
        this.totalPages = response.data?.totalPages ?? 0;
        this.totalElements = response.data?.totalElements ?? 0;
        this.loading = false;
        this.featureUnavailable = false;
        this.cdr.markForCheck();
      },
      error: error => {
        if (sequence !== this.querySequence) return;
        this.loading = false;
        if (error?.status === 404) this.featureUnavailable = true;
        this.pageError = this.safeError(error);
        this.cdr.markForCheck();
      }
    });
  }

  private clearPassword(): void {
    this.currentPassword = '';
    this.passwordVisible = false;
  }

  private safeError(error: HttpErrorResponse): string {
    if (error?.status === 0 || error?.status >= 500) return 'The service is temporarily unavailable. Please try again.';
    if (error?.status === 401) return 'Your session or current password could not be verified. Sign in again and check the Super Admin password.';
    if (error?.status === 403) return 'This account is not authorized to review export requests.';
    if (error?.status === 429) return 'Too many password attempts. Wait before trying again.';
    if (error?.status === 404) return 'Institution data export requests are currently unavailable.';
    if (error?.status === 409) return 'Another reviewer changed this request. The latest queue state has been loaded.';
    if (error?.status === 400) return 'Check the password and rejection reason, then try again.';
    return 'Unable to complete this review action.';
  }
}
