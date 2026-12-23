import { CommonModule } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { ActivatedRoute, Router } from '@angular/router';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Subscription, finalize, interval } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { InstitutionDataExportApiService } from '../../institution-data-export/services/institution-data-export-api.service';
import {
  CreateInstitutionDataExportRequest,
  InstitutionDataExportAuditEvent,
  InstitutionDataExportFormat,
  InstitutionDataExportMediaPolicy,
  InstitutionDataExportRequest,
  INSTITUTION_DATA_EXPORT_FORMATS,
  INSTITUTION_DATA_EXPORT_POLLING_INTERVAL_MS
} from '../../institution-data-export/models/institution-data-export.model';

type PendingConfirmation = 'request' | 'cancel' | null;

@Component({
  selector: 'app-admin-institution-data-export',
  standalone: true,
  imports: [CommonModule, FormsModule, A11yModule, ConfirmationDialogComponent],
  templateUrl: './admin-institution-data-export.component.html',
  styleUrl: './admin-institution-data-export.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminInstitutionDataExportComponent implements OnInit, OnDestroy {
  private readonly exports = inject(InstitutionDataExportApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private polling?: Subscription;
  private requestsRefreshInFlight = false;
  private deepLinkSearchInFlight = false;
  private deepLinkSequence = 0;
  private readonly pageSize = 10;

  readonly formats = INSTITUTION_DATA_EXPORT_FORMATS;
  selectedFormats: InstitutionDataExportFormat[] = ['JSON'];
  mediaPolicy: InstitutionDataExportMediaPolicy = 'STRICT_COMPLETE';
  acknowledgeMissingHistoricalMedia = false;
  reason = '';
  requests: InstitutionDataExportRequest[] = [];
  historyExpanded = false;
  page = 0;
  totalPages = 0;
  totalElements = 0;
  loading = true;
  submitting = false;
  cancelling = false;
  featureAvailable = false;
  formatSelectionEnabled = false;
  generationEnabled = false;
  retentionSeconds: number | null = null;
  pageError = '';
  actionError = '';
  actionSuccess = '';
  private pendingDeepLinkRequestId: number | null = null;
  pendingConfirmation: PendingConfirmation = null;
  requestToCancel: InstitutionDataExportRequest | null = null;
  detailRequest: InstitutionDataExportRequest | null = null;
  history: InstitutionDataExportAuditEvent[] = [];
  historyPage = 0;
  historyTotalPages = 0;
  historyTotalElements = 0;
  historyLoading = false;
  historyError = '';
  downloadRequest: InstitutionDataExportRequest | null = null;
  downloadFormat: InstitutionDataExportFormat | null = null;
  downloadPassword = '';
  passwordVisible = false;
  downloadLoading = false;
  downloadError = '';

  ngOnInit(): void {
    this.route?.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const requestedId = Number(params.get('requestId'));
      this.deepLinkSequence++;
      this.deepLinkSearchInFlight = false;
      this.pendingDeepLinkRequestId = Number.isSafeInteger(requestedId) && requestedId > 0 ? requestedId : null;
      if (this.pendingDeepLinkRequestId != null) this.historyExpanded = true;
      if (this.pendingDeepLinkRequestId != null && !this.loading) this.resolveDeepLinkFromCurrentPage();
    });
    this.loadCapabilities();
  }

  ngOnDestroy(): void {
    this.polling?.unsubscribe();
    this.clearDownloadCredentials();
  }

  get activeRequest(): InstitutionDataExportRequest | null {
    return this.requests.find(request => ['PENDING', 'APPROVED', 'PROCESSING'].includes(request.status)) ?? null;
  }

  retryAvailability(): void {
    this.loadCapabilities();
  }

  get reasonValid(): boolean {
    return this.reason.trim().length > 0 && this.reason.trim().length <= 1000;
  }

  canSelectFormat(format: InstitutionDataExportFormat): boolean {
    return this.formatSelectionEnabled && this.selectedFormats.includes(format);
  }

  toggleFormat(format: InstitutionDataExportFormat, checked: boolean): void {
    if (!this.formatSelectionEnabled) return;
    this.selectedFormats = checked
      ? [...new Set([...this.selectedFormats, format])]
      : this.selectedFormats.filter(selected => selected !== format);
  }

  get requestCanSubmit(): boolean {
    return this.featureAvailable && !this.activeRequest && !this.submitting && this.reasonValid &&
      (!this.formatSelectionEnabled || this.selectedFormats.length > 0) &&
      (this.mediaPolicy !== 'ALLOW_MISSING_HISTORICAL_MEDIA' || this.acknowledgeMissingHistoricalMedia);
  }

  private loadCapabilities(): void {
    this.loading = true;
    this.pageError = '';
    this.exports.capabilities().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        this.featureAvailable = true;
        this.formatSelectionEnabled = response.data?.formatSelectionEnabled === true;
        this.generationEnabled = response.data?.generationEnabled === true;
        const configuredRetention = response.data?.retentionSeconds;
        this.retentionSeconds = Number.isFinite(configuredRetention) && Number(configuredRetention) > 0
          ? Number(configuredRetention) : null;
        if (this.formatSelectionEnabled && this.selectedFormats.length === 0) {
          this.selectedFormats = ['JSON'];
        }
        this.loadRequests();
        this.polling?.unsubscribe();
        this.polling = interval(INSTITUTION_DATA_EXPORT_POLLING_INTERVAL_MS).subscribe(() => {
          this.refreshQuietly();
        });
      },
      error: error => {
        this.loading = false;
        if (error?.status === 404) {
          this.featureAvailable = false;
        } else {
          this.pageError = this.safeError(error, 'Export requests are temporarily unavailable.');
        }
        this.cdr.markForCheck();
      }
    });
  }

  loadRequests(showLoading = true): void {
    if (this.requestsRefreshInFlight) return;
    this.requestsRefreshInFlight = true;
    if (showLoading) this.loading = true;
    this.pageError = '';
    this.exports.adminRequests(this.page, this.pageSize).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { this.requestsRefreshInFlight = false; })
    ).subscribe({
      next: response => {
        this.requests = response.data?.content ?? [];
        const refreshedDetail = this.detailRequest && this.requests.find(request => request.id === this.detailRequest?.id);
        if (refreshedDetail) this.detailRequest = refreshedDetail;
        this.totalPages = response.data?.totalPages ?? 0;
        this.totalElements = response.data?.totalElements ?? 0;
        this.loading = false;
        this.resolveDeepLinkFromCurrentPage();
        this.cdr.markForCheck();
      },
      error: error => {
        this.loading = false;
        if (error?.status === 404) this.featureAvailable = false;
        this.pageError = this.safeError(error, 'Unable to load export request history.');
        this.cdr.markForCheck();
      }
    });
  }

  private resolveDeepLinkFromCurrentPage(): void {
    const targetId = this.pendingDeepLinkRequestId;
    if (targetId == null || this.deepLinkSearchInFlight) return;
    const match = this.requests.find(request => request.id === targetId);
    if (match) {
      this.pendingDeepLinkRequestId = null;
      this.historyExpanded = true;
      this.clearRequestQueryParameter();
      this.openDetails(match);
      return;
    }
    if (this.totalPages > 0) {
      this.deepLinkSearchInFlight = true;
      this.searchRequestPage(targetId, this.page === 0 ? 1 : 0, this.totalPages, this.deepLinkSequence);
      return;
    }
    if (this.totalPages <= 1) this.finishMissingDeepLink();
  }

  private searchRequestPage(targetId: number, page: number, totalPages: number, sequence: number): void {
    if (sequence !== this.deepLinkSequence) return;
    if (page >= totalPages) {
      this.deepLinkSearchInFlight = false;
      this.finishMissingDeepLink();
      return;
    }
    this.exports.adminRequests(page, this.pageSize).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        if (sequence !== this.deepLinkSequence) return;
        const content = response.data?.content ?? [];
        const match = content.find(request => request.id === targetId);
        if (match) {
          this.page = page;
          this.historyExpanded = true;
          this.requests = content;
          this.totalPages = response.data?.totalPages ?? totalPages;
          this.totalElements = response.data?.totalElements ?? this.totalElements;
          this.pendingDeepLinkRequestId = null;
          this.deepLinkSearchInFlight = false;
          this.clearRequestQueryParameter();
          this.openDetails(match);
          this.cdr.markForCheck();
          return;
        }
        this.searchRequestPage(targetId, page + 1, response.data?.totalPages ?? totalPages, sequence);
      },
      error: () => {
        if (sequence !== this.deepLinkSequence) return;
        this.deepLinkSearchInFlight = false;
        this.pendingDeepLinkRequestId = null;
        this.pageError = 'Unable to open that request from your export history.';
        this.clearRequestQueryParameter();
        this.cdr.markForCheck();
      }
    });
  }

  private finishMissingDeepLink(): void {
    this.pendingDeepLinkRequestId = null;
    this.pageError = 'That request was not found in your export history.';
    this.clearRequestQueryParameter();
    this.cdr.markForCheck();
  }

  private clearRequestQueryParameter(): void {
    if (!this.router || !this.route) return;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { requestId: null },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  prepareRequest(): void {
    this.actionError = '';
    this.actionSuccess = '';
    if (!this.requestCanSubmit) return;
    this.pendingConfirmation = 'request';
  }

  confirmRequest(): void {
    if (this.pendingConfirmation !== 'request' || this.submitting || !this.requestCanSubmit) return;
    this.submitting = true;
    this.pendingConfirmation = null;
    this.actionError = '';
    const request: CreateInstitutionDataExportRequest = {
      reason: this.reason.trim(),
      ...(this.formatSelectionEnabled ? {
        formats: [...this.selectedFormats],
        mediaPolicy: this.mediaPolicy,
        acknowledgeMissingHistoricalMedia: this.mediaPolicy === 'ALLOW_MISSING_HISTORICAL_MEDIA' &&
          this.acknowledgeMissingHistoricalMedia
      } : {})
    };
    this.exports.create(request).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.submitting = false;
        this.reason = '';
        this.selectedFormats = ['JSON'];
        this.mediaPolicy = 'STRICT_COMPLETE';
        this.acknowledgeMissingHistoricalMedia = false;
        this.actionSuccess = 'Your export request was submitted for review.';
        this.page = 0;
        this.loadRequests();
        this.cdr.markForCheck();
      },
      error: error => {
        this.submitting = false;
        this.actionError = error?.status === 409
          ? 'An export request is already active. The request list has been refreshed.'
          : this.safeError(error, 'Unable to submit the export request.');
        this.loadRequests(false);
        this.cdr.markForCheck();
      }
    });
  }

  prepareCancel(request: InstitutionDataExportRequest): void {
    if (request.status !== 'PENDING' || this.cancelling) return;
    this.requestToCancel = request;
    this.actionError = '';
    this.pendingConfirmation = 'cancel';
  }

  confirmCancel(): void {
    const request = this.requestToCancel;
    if (this.pendingConfirmation !== 'cancel' || !request || this.cancelling) return;
    this.pendingConfirmation = null;
    this.cancelling = true;
    this.exports.cancel(request.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        this.cancelling = false;
        this.requestToCancel = null;
        if (this.detailRequest?.id === request.id && response.data) this.detailRequest = response.data;
        this.actionSuccess = 'The pending export request was cancelled.';
        this.loadRequests();
      },
      error: error => {
        this.cancelling = false;
        this.requestToCancel = null;
        this.actionError = error?.status === 409
          ? 'The request changed before it could be cancelled. The latest status is shown below.'
          : this.safeError(error, 'Unable to cancel this export request.');
        this.loadRequests(false);
      }
    });
  }

  closeConfirmation(): void {
    if (this.submitting || this.cancelling) return;
    this.pendingConfirmation = null;
    this.requestToCancel = null;
  }

  openDetails(request: InstitutionDataExportRequest): void {
    this.detailRequest = request;
    this.history = [];
    this.historyPage = 0;
    this.historyTotalPages = 0;
    this.historyTotalElements = 0;
    this.historyError = '';
    this.loadHistoryPage(request.id, 0);
  }

  private loadHistoryPage(requestId: number, page: number): void {
    this.historyLoading = true;
    this.historyError = '';
    this.exports.history(requestId, page, 20).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        if (this.detailRequest?.id !== requestId || this.historyPage !== page) return;
        this.history = response.data?.content ?? [];
        this.historyPage = response.data?.number ?? page;
        this.historyTotalPages = response.data?.totalPages ?? 0;
        this.historyTotalElements = response.data?.totalElements ?? this.history.length;
        this.historyLoading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        if (this.detailRequest?.id !== requestId || this.historyPage !== page) return;
        this.historyLoading = false;
        this.historyError = this.safeError(error, 'Request history is temporarily unavailable.');
        this.cdr.markForCheck();
      }
    });
  }

  previousHistoryPage(): void {
    if (!this.detailRequest || this.historyPage <= 0 || this.historyLoading) return;
    this.historyPage--;
    this.loadHistoryPage(this.detailRequest.id, this.historyPage);
  }

  nextHistoryPage(): void {
    if (!this.detailRequest || this.historyPage + 1 >= this.historyTotalPages || this.historyLoading) return;
    this.historyPage++;
    this.loadHistoryPage(this.detailRequest.id, this.historyPage);
  }

  closeDetails(): void {
    this.detailRequest = null;
    this.history = [];
    this.historyPage = 0;
    this.historyTotalPages = 0;
    this.historyTotalElements = 0;
    this.historyError = '';
    this.historyLoading = false;
  }

  openDownload(request: InstitutionDataExportRequest, format: InstitutionDataExportFormat | null): void {
    if (format ? !this.canDownloadFormat(request, format) : !this.canDownload(request)) return;
    this.downloadRequest = request;
    this.downloadFormat = format;
    this.downloadError = '';
    this.downloadPassword = '';
    this.passwordVisible = false;
  }

  closeDownload(): void {
    if (this.downloadLoading) return;
    this.downloadRequest = null;
    this.downloadFormat = null;
    this.downloadError = '';
    this.clearDownloadCredentials();
  }

  submitDownload(): void {
    const request = this.downloadRequest;
    if (!request || !this.downloadPassword.trim() || this.downloadLoading ||
        (this.downloadFormat ? !this.canDownloadFormat(request, this.downloadFormat) : !this.canDownload(request))) return;
    this.downloadLoading = true;
    this.downloadError = '';
    const password = this.downloadPassword;
    this.exports.download(request.id, password, this.downloadFormat).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: blob => {
        this.downloadLoading = false;
        this.clearDownloadCredentials();
        this.downloadRequest = null;
        this.saveBlob(blob, request.id, this.downloadFormat);
        this.downloadFormat = null;
        this.cdr.markForCheck();
      },
      error: error => {
        this.downloadLoading = false;
        this.clearDownloadCredentials();
        this.downloadError = error?.status === 401 || error?.status === 403
          ? 'Password verification failed or the download is not authorized. Try again or refresh the request status.'
          : error?.status === 429
            ? 'Too many password attempts. Wait before trying again.'
          : error?.status === 404 || error?.status === 410
            ? 'This export is no longer available.'
            : 'The secure download could not be verified. No file was saved.';
        this.cdr.markForCheck();
      }
    });
  }

  canDownload(request: InstitutionDataExportRequest): boolean {
    if (request.status !== 'READY' || request.archiveMode !== 'LEGACY_COMBINED') return false;
    return request.archiveSizeBytes != null && request.archiveSizeBytes > 0 &&
      this.isFutureExpiry(request.expiresAt);
  }

  canDownloadFormat(request: InstitutionDataExportRequest, format: InstitutionDataExportFormat): boolean {
    if (request.status !== 'READY' || request.archiveMode !== 'SEPARATE_FORMATS' ||
        !(request.selectedFormats ?? []).includes(format)) return false;
    const artifact = this.artifactForFormat(request, format);
    return !!artifact && artifact.sizeBytes != null && artifact.sizeBytes > 0 &&
      this.isFutureExpiry(artifact.expiresAt);
  }

  artifactForFormat(request: InstitutionDataExportRequest, format: InstitutionDataExportFormat) {
    return request.artifacts?.find(artifact => artifact.format === format) ?? null;
  }

  private isFutureExpiry(value: string | null | undefined): boolean {
    if (!value) return false;
    const expiry = Date.parse(value);
    return Number.isFinite(expiry) && expiry > Date.now();
  }

  downloadFormats(request: InstitutionDataExportRequest): InstitutionDataExportFormat[] {
    return request.archiveMode === 'SEPARATE_FORMATS' ? (request.selectedFormats ?? []) : [];
  }

  displayFormats(request: InstitutionDataExportRequest): string {
    const values = this.downloadFormats(request);
    return values.length ? values.join(', ') : 'Legacy combined ZIP';
  }

  statusLabel(status: string): string {
    const labels: Record<string, string> = {
      PENDING: 'Awaiting review', APPROVED: 'Approved', PROCESSING: 'Preparing files', READY: 'Ready',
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

  formatDate(value: string | null): string {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
  }

  formatBytes(value: number | null): string {
    if (value == null || !Number.isFinite(value) || value < 0) return '—';
    if (value < 1024) return `${value} B`;
    const units = ['KB', 'MB', 'GB'];
    let size = value / 1024;
    let index = 0;
    while (size >= 1024 && index < units.length - 1) { size /= 1024; index++; }
    return `${size.toFixed(1)} ${units[index]}`;
  }

  retentionDescription(): string {
    const seconds = this.retentionSeconds;
    if (seconds == null) {
      return 'Downloads require password confirmation and expire at the date shown for each file.';
    }
    const unit = seconds % 86_400 === 0 ? [seconds / 86_400, 'day'] as const
      : seconds % 3_600 === 0 ? [seconds / 3_600, 'hour'] as const
        : seconds % 60 === 0 ? [seconds / 60, 'minute'] as const : [seconds, 'second'] as const;
    return `Files are retained for ${unit[0]} ${unit[1]}${unit[0] === 1 ? '' : 's'} after preparation; the exact expiry is shown for each file. Downloads require password confirmation.`;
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

  @HostListener('window:focus')
  onWindowFocus(): void {
    this.refreshQuietly();
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (this.downloadRequest) {
      if (!this.downloadLoading) {
        event.preventDefault();
        event.stopPropagation();
        this.closeDownload();
      }
      return;
    }
    if (this.detailRequest) {
      event.preventDefault();
      event.stopPropagation();
      this.closeDetails();
    }
  }

  private refreshQuietly(): void {
    if (!this.featureAvailable) return;
    this.loadRequests(false);
  }

  private saveBlob(blob: Blob, id: number, format: InstitutionDataExportFormat | null): void {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return;
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = `institution-data-export-${id}-${format?.toLowerCase() ?? 'legacy'}.zip`;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }

  private clearDownloadCredentials(): void {
    this.downloadPassword = '';
    this.passwordVisible = false;
  }

  private safeError(error: HttpErrorResponse, fallback: string): string {
    if (error?.status === 0 || error?.status >= 500) return 'The service is temporarily unavailable. Please try again.';
    if (error?.status === 401 || error?.status === 403) return 'You are not authorized to view this export information.';
    if (error?.status === 404) return 'Institution data export is currently unavailable.';
    if (error?.status === 409) return 'The request changed. Refresh the page to see its current status.';
    if (error?.status === 400) return 'Check the request details and try again.';
    return fallback;
  }
}
