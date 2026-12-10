import { A11yModule } from '@angular/cdk/a11y';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  Renderer2,
  ViewChild,
  inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, finalize, forkJoin, Observable, of } from 'rxjs';

import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { SearchInputComponent } from '../../../../shared/components/search-input/search-input.component';
import { InlineFeedbackComponent } from '../../../../shared/components/inline-feedback/inline-feedback.component';
import { ConfirmationDialogComponent } from '../../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import {
  StatusBadgeComponent,
  StatusBadgeVariant
} from '../../../../shared/components/status-badge/status-badge.component';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { Profile, ProfileService, isValidInstitutionCode, normalizeInstitutionCode } from '../../../../core/services/profile.service';
import { TokenService } from '../../../../core/auth/token.service';
import { AdminReauthenticationDialogComponent } from '../student-login-access/components/admin-reauthentication-dialog/admin-reauthentication-dialog';
import {
  AdminLoginAccessOperation,
  LoginAccessStatusResponse,
  StudentLoginAccessApiResponse,
  AdminLoginAccessReauthenticationResponse,
  StudentSecretCodeResponse
} from '../student-login-access/models/student-login-access.model';
import { StudentLoginAccessService } from '../student-login-access/services/student-login-access.service';
import { StudentService } from '../services/student.service';
import { Student } from '../models/student.model';

interface LoginAccessRow {
  student: Student;
  status: LoginAccessStatusResponse | null;
  statusLoading: boolean;
  statusError: boolean;
  secretCode: string | null;
  operationBusy: boolean;
}

@Component({
  selector: 'app-student-login-access-management',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    A11yModule,
    PaginationComponent,
    SearchInputComponent,
    InlineFeedbackComponent,
    ConfirmationDialogComponent,
    StatusBadgeComponent,
    AdminReauthenticationDialogComponent
  ],
  templateUrl: './student-login-access-management.html',
  styleUrl: './student-login-access-management.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class StudentLoginAccessManagementComponent implements AfterViewInit, OnInit, OnDestroy {
  private readonly studentService = inject(StudentService);
  private readonly loginAccessService = inject(StudentLoginAccessService);
  private readonly profileService = inject(ProfileService);
  private readonly actionFeedbackService = inject(ActionFeedbackService);
  private readonly tokenService = inject(TokenService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly renderer = inject(Renderer2);

  @ViewChild('institutionCodeDialog') private institutionCodeDialog?: ElementRef<HTMLElement>;

  rows: LoginAccessRow[] = [];
  page = 0;
  readonly size = 20;
  totalElements = 0;
  search = '';
  loading = false;
  errorMessage = '';

  reauthenticationDialogVisible = false;
  reauthenticationBusy = false;
  reauthenticationError = '';
  reauthenticationOperation: AdminLoginAccessOperation = 'SECRET_CODE_REVEAL';
  private pendingRow: LoginAccessRow | null = null;
  conversionConfirmVisible = false;
  private conversionPendingRow: LoginAccessRow | null = null;
  regenerationConfirmVisible = false;
  private regenerationPendingRow: LoginAccessRow | null = null;
  private loadGeneration = 0;
  private destroyed = false;

  institutionCodePopupVisible = false;
  institutionCodeLoading = false;
  institutionCodeSaving = false;
  institutionCodeError = '';
  institutionCodeCopyFeedback = '';
  institutionCodeCopyError = '';
  institutionCodeDraft = '';
  institutionCodeConfirmVisible = false;
  institutionCodeDiscardConfirmVisible = false;
  institutionCodeProfile: Profile | null = null;
  private institutionCodeContext = 0;
  private institutionCodePreviouslyFocused: HTMLElement | null = null;
  private removeInstitutionCodeEscapeListener?: () => void;
  private readonly secretCodeAutoHideTimers = new Map<
    LoginAccessRow,
    ReturnType<typeof setTimeout>
  >();

  get isAdmin(): boolean {
    return this.tokenService.getRole() === 'ADMIN';
  }

  get pendingStudentName(): string {
    return this.pendingRow?.student.name || 'this student';
  }

  get institutionCodeDirty(): boolean {
    return this.institutionCodeProfile !== null
      && normalizeInstitutionCode(this.institutionCodeDraft)
        !== normalizeInstitutionCode(this.institutionCodeProfile.institutionCode);
  }

  ngOnInit(): void {
    this.loadPage();
  }

  ngAfterViewInit(): void {
    if (this.institutionCodePopupVisible) {
      this.focusInstitutionCodeDialog();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.clearRevealedCodes();
    this.clearSecretCodeAutoHideTimers();
    this.pendingRow = null;
    this.conversionPendingRow = null;
    this.regenerationPendingRow = null;
    this.institutionCodeContext += 1;
    this.removeInstitutionCodeEscapeListener?.();
    this.removeInstitutionCodeEscapeListener = undefined;
    this.institutionCodePreviouslyFocused = null;
    this.clearInstitutionCodeState();
  }

  openInstitutionCodePopup(): void {
    if (!this.isAdmin || this.institutionCodeLoading || this.institutionCodeSaving) {
      return;
    }

    const context = ++this.institutionCodeContext;
    this.institutionCodePreviouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    this.removeInstitutionCodeEscapeListener?.();
    this.removeInstitutionCodeEscapeListener = this.renderer.listen(
      'document',
      'keydown',
      (event: KeyboardEvent) => {
        if (
          !this.institutionCodePopupVisible
          || this.institutionCodeSaving
          || this.institutionCodeConfirmVisible
          || this.institutionCodeDiscardConfirmVisible
          || event.key !== 'Escape'
        ) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        this.closeInstitutionCodePopup();
      }
    );

    this.clearInstitutionCodeState();
    this.institutionCodePopupVisible = true;
    this.institutionCodeLoading = true;
    this.cdr.markForCheck();
    this.focusInstitutionCodeDialog();

    this.profileService
      .getMyProfile()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (context !== this.institutionCodeContext) {
            return;
          }
          this.institutionCodeLoading = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: response => {
          if (
            this.destroyed ||
            context !== this.institutionCodeContext ||
            !this.institutionCodePopupVisible ||
            response?.data?.role !== 'ADMIN'
          ) {
            if (response?.data?.role !== 'ADMIN') {
              this.institutionCodeError = 'Institution Code is available only to Admins.';
            }
            return;
          }

          this.institutionCodeProfile = response.data;
          this.institutionCodeDraft = normalizeInstitutionCode(response.data.institutionCode);
        },
        error: error => {
          if (context !== this.institutionCodeContext || !this.institutionCodePopupVisible) {
            return;
          }
          this.institutionCodeError = this.formatErrorMessage(
            error,
            'Unable to load the Institution Code.'
          );
        }
      });
  }

  closeInstitutionCodePopup(): void {
    if (this.institutionCodeSaving) {
      return;
    }

    if (this.institutionCodeDirty) {
      this.institutionCodeDiscardConfirmVisible = true;
      this.cdr.markForCheck();
      return;
    }

    this.closeInstitutionCodePopupImmediately();
  }

  confirmDiscardInstitutionCodeChanges(): void {
    if (this.institutionCodeSaving) {
      return;
    }

    this.institutionCodeDiscardConfirmVisible = false;
    this.closeInstitutionCodePopupImmediately();
  }

  cancelDiscardInstitutionCodeChanges(): void {
    this.institutionCodeDiscardConfirmVisible = false;
    this.cdr.markForCheck();
  }

  retryLoad(): void {
    this.loadPage();
  }

  statusBadgeVariant(row: LoginAccessRow): StatusBadgeVariant {
    if (row.statusLoading) {
      return 'info';
    }

    if (row.statusError || !row.status) {
      return 'neutral';
    }

    if (row.status.loginMethod === 'PASSWORD') {
      return row.status.quickAccessFeatureEnabled ? 'warning' : 'neutral';
    }

    switch (row.status.credentialStatus) {
      case 'ACTIVE':
        return 'success';
      case 'REVOKED':
        return 'danger';
      case 'NOT_PROVISIONED':
      case 'LEGACY_REQUIRES_REPROVISIONING':
        return 'warning';
      case 'INELIGIBLE':
        return 'neutral';
      default:
        return 'neutral';
    }
  }

  private closeInstitutionCodePopupImmediately(): void {
    const previouslyFocused = this.institutionCodePreviouslyFocused;

    this.institutionCodeContext += 1;
    this.removeInstitutionCodeEscapeListener?.();
    this.removeInstitutionCodeEscapeListener = undefined;
    this.institutionCodePreviouslyFocused = null;
    this.clearInstitutionCodeState();
    this.cdr.markForCheck();

    if (previouslyFocused && previouslyFocused.isConnected && !previouslyFocused.hasAttribute('disabled')) {
      queueMicrotask(() => previouslyFocused.focus());
    }
  }

  prepareInstitutionCodeUpdate(): void {
    if (
      !this.isAdmin ||
      !this.institutionCodeProfile ||
      this.institutionCodeLoading ||
      this.institutionCodeSaving
    ) {
      return;
    }

    this.institutionCodeError = '';
    this.institutionCodeCopyError = '';
    this.institutionCodeDraft = normalizeInstitutionCode(this.institutionCodeDraft);

    if (!isValidInstitutionCode(this.institutionCodeDraft)) {
      this.institutionCodeError =
        'Use 4–32 letters or digits only.';
      return;
    }

    if (
      this.institutionCodeDraft ===
      normalizeInstitutionCode(this.institutionCodeProfile.institutionCode)
    ) {
      return;
    }

    this.institutionCodeConfirmVisible = true;
    this.cdr.markForCheck();
  }

  cancelInstitutionCodeUpdate(): void {
    if (this.institutionCodeSaving) {
      return;
    }

    this.institutionCodeConfirmVisible = false;
    this.cdr.markForCheck();
  }

  confirmInstitutionCodeUpdate(): void {
    if (
      !this.institutionCodeConfirmVisible ||
      this.institutionCodeSaving ||
      !this.isAdmin
    ) {
      return;
    }

    this.institutionCodeConfirmVisible = false;
    this.institutionCodeSaving = true;
    this.institutionCodeError = '';
    this.institutionCodeCopyError = '';

    this.profileService
      .updateInstitutionCode({ institutionCode: this.institutionCodeDraft })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.institutionCodeSaving = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: response => {
          if (response?.data?.role !== 'ADMIN') {
            this.institutionCodeError = 'Institution Code is available only to Admins.';
            return;
          }

          this.institutionCodeProfile = response.data;
          this.institutionCodeDraft = normalizeInstitutionCode(response.data.institutionCode);
          this.actionFeedbackService.show({
            kind: 'success',
            message: 'Institution code updated. Students must use the new code for future PIN logins.'
          });
        },
        error: error => {
          this.institutionCodeError = this.formatErrorMessage(
            error,
            'Unable to update the Institution Code.'
          );
        }
      });
  }

  async copyInstitutionCode(): Promise<void> {
    const institutionCode =
      this.institutionCodeProfile?.role === 'ADMIN'
        ? normalizeInstitutionCode(this.institutionCodeProfile.institutionCode)
        : '';

    if (!institutionCode) {
      return;
    }

    this.institutionCodeCopyFeedback = '';
    this.institutionCodeCopyError = '';

    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      this.institutionCodeCopyError =
        'Copy is unavailable in this browser. Select the code manually.';
      this.cdr.markForCheck();
      return;
    }

    try {
      await navigator.clipboard.writeText(institutionCode);
      this.institutionCodeCopyFeedback = 'Institution code copied.';
    } catch {
      this.institutionCodeCopyError =
        'Unable to copy the institution code. Please select it manually.';
    }
    this.cdr.markForCheck();
  }

  onSearch(search: string): void {
    this.search = search;
    this.page = 0;
    this.loadPage();
  }

  onPageChange(page: number): void {
    this.page = Math.max(page - 1, 0);
    this.loadPage();
  }

  beginReveal(row: LoginAccessRow): void {
    if (!this.canReveal(row) || this.loading) {
      return;
    }

    this.clearRevealedCodes();
    this.executeSessionOperation(row, 'SECRET_CODE_REVEAL');
  }

  beginRegeneration(row: LoginAccessRow): void {
    if (!this.canRegenerate(row) || this.loading) {
      return;
    }

    this.clearRevealedCodes();
    this.regenerationPendingRow = row;
    this.regenerationConfirmVisible = true;
    this.cdr.markForCheck();
  }

  cancelRegeneration(): void {
    if (this.isAnyOperationBusy()) {
      return;
    }
    this.regenerationConfirmVisible = false;
    this.regenerationPendingRow = null;
    this.cdr.markForCheck();
  }

  confirmRegeneration(): void {
    const row = this.regenerationPendingRow;
    if (!row || this.isAnyOperationBusy() || !this.canRegenerate(row)) {
      return;
    }

    this.regenerationConfirmVisible = false;
    this.regenerationPendingRow = null;
    this.executeSessionOperation(row, 'SECRET_CODE_REGENERATE');
  }

  beginConversion(row: LoginAccessRow): void {
    if (!this.canConvert(row) || this.loading) {
      return;
    }

    this.clearRevealedCodes();
    this.conversionPendingRow = row;
    this.conversionConfirmVisible = true;
    this.cdr.markForCheck();
  }

  cancelConversion(): void {
    if (this.isAnyOperationBusy()) {
      return;
    }
    this.conversionConfirmVisible = false;
    this.conversionPendingRow = null;
    this.cdr.markForCheck();
  }

  confirmConversion(): void {
    const row = this.conversionPendingRow;
    if (!row || this.reauthenticationBusy || !this.canConvert(row)) {
      return;
    }

    this.conversionConfirmVisible = false;
    this.conversionPendingRow = null;
    this.pendingRow = row;
    this.reauthenticationOperation = 'CONVERT_TO_QUICK_ACCESS';
    this.reauthenticationError = '';
    this.reauthenticationDialogVisible = true;
    this.cdr.markForCheck();
  }

  hide(row: LoginAccessRow): void {
    this.clearSecretCodeAutoHideTimer(row);
    row.secretCode = null;
    this.cdr.markForCheck();
  }

  async copySecretCode(row: LoginAccessRow): Promise<void> {
    if (!row.secretCode) {
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      this.actionFeedbackService.show({
        kind: 'error',
        message: 'Copy is unavailable in this browser. Select the code manually.'
      });
      return;
    }

    try {
      await navigator.clipboard.writeText(row.secretCode);
      this.actionFeedbackService.show({
        kind: 'success',
        message: 'Security Code copied.'
      });
    } catch {
      this.actionFeedbackService.show({
        kind: 'error',
        message: 'Unable to copy the Security Code. Please select it manually.'
      });
    }
  }

  cancelReauthentication(): void {
    if (this.reauthenticationBusy) {
      return;
    }
    this.reauthenticationDialogVisible = false;
    this.reauthenticationError = '';
    this.pendingRow = null;
    this.cdr.markForCheck();
  }

  submitReauthentication(password: string): void {
    const row = this.pendingRow;
    if (!row || this.reauthenticationBusy || this.destroyed) {
      return;
    }

    const generation = this.loadGeneration;
    const operation = this.reauthenticationOperation;
    this.reauthenticationBusy = true;
    row.operationBusy = true;
    this.reauthenticationError = '';

    this.loginAccessService
      .reauthenticate(row.student.id, {
        password,
        operation
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response: StudentLoginAccessApiResponse<AdminLoginAccessReauthenticationResponse>) => {
          const proof = response?.data?.proof;
          const expiresAt = response?.data?.expiresAt;
          if (!proof || !expiresAt || Date.parse(expiresAt) <= Date.now()) {
            if (this.isCurrent(row, generation)) {
              this.reauthenticationError = 'The security verification expired. Please try again.';
              this.reauthenticationBusy = false;
              row.operationBusy = false;
              this.cdr.markForCheck();
            }
            return;
          }

          const protectedOperation: Observable<LoginAccessStatusResponse | StudentSecretCodeResponse> =
            this.loginAccessService.convertToQuickAccess(row.student.id, proof);

          protectedOperation
            .pipe(
              takeUntilDestroyed(this.destroyRef),
              finalize(() => {
                if (!this.isCurrent(row, generation)) {
                  return;
                }
                this.reauthenticationBusy = false;
                row.operationBusy = false;
                this.cdr.markForCheck();
              })
            )
            .subscribe({
              next: result => {
                if (!this.isCurrent(row, generation)) {
                  return;
                }
                if (operation === 'CONVERT_TO_QUICK_ACCESS') {
                  row.status = result as LoginAccessStatusResponse;
                  row.secretCode = null;
                  this.actionFeedbackService.show({
                    kind: 'success',
                    message: 'Student converted to Quick Access. Reveal the new Security Code when needed.'
                  });
                }
                this.reauthenticationDialogVisible = false;
                this.pendingRow = null;
                this.cdr.markForCheck();
              },
              error: error => {
                if (!this.isCurrent(row, generation)) {
                  return;
                }
                this.reauthenticationError = this.formatErrorMessage(error);
                this.cdr.markForCheck();
              }
            });
        },
        error: error => {
          if (this.isCurrent(row, generation)) {
            this.reauthenticationBusy = false;
            row.operationBusy = false;
            this.reauthenticationError = this.formatErrorMessage(error);
            this.cdr.markForCheck();
          }
        }
      });
  }

  canReveal(row: LoginAccessRow): boolean {
    return row.status?.quickAccessFeatureEnabled === true
      && row.status.loginMethod === 'PIN'
      && row.status.eligible === true
      && row.status.credentialStatus === 'ACTIVE';
  }

  canRegenerate(row: LoginAccessRow): boolean {
    return row.status?.quickAccessFeatureEnabled === true
      && row.status.loginMethod === 'PIN'
      && row.status.eligible === true
      && (row.status.credentialStatus === 'ACTIVE'
        || row.status.credentialStatus === 'REVOKED');
  }

  canConvert(row: LoginAccessRow): boolean {
    return row.status?.quickAccessFeatureEnabled === true
      && row.status.loginMethod === 'PASSWORD'
      && row.student.isActive
      && !row.statusLoading
      && !row.operationBusy;
  }

  statusLabel(row: LoginAccessRow): string {
    if (row.statusLoading) return 'Checking status…';
    if (row.statusError || !row.status) return 'Unavailable';
    if (!row.status.quickAccessFeatureEnabled) return 'Quick Access disabled';
    if (row.status.loginMethod === 'PASSWORD') return 'Password login — convert';
    switch (row.status.credentialStatus) {
      case 'ACTIVE': return 'Active';
      case 'REVOKED': return 'Revoked';
      case 'NOT_PROVISIONED': return 'Not provisioned';
      case 'LEGACY_REQUIRES_REPROVISIONING': return 'Requires reprovisioning';
      case 'INELIGIBLE': return 'Not eligible';
      default: return 'Unavailable';
    }
  }

  private loadPage(): void {
    const generation = ++this.loadGeneration;
    this.clearRevealedCodes();
    this.loading = true;
    this.errorMessage = '';
    this.reauthenticationDialogVisible = false;
    this.pendingRow = null;
    this.conversionConfirmVisible = false;
    this.conversionPendingRow = null;
    this.regenerationConfirmVisible = false;
    this.regenerationPendingRow = null;

    this.studentService
      .getStudents(this.page, this.size, this.search, undefined, undefined, undefined, 'name', 'asc')
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
        if (generation === this.loadGeneration) {
          this.loading = false;
          this.cdr.markForCheck();
        }
      }))
      .subscribe({
        next: response => {
          if (generation !== this.loadGeneration || this.destroyed) return;
          this.totalElements = response.data.totalElements;
          this.rows = response.data.content.map(student => ({
            student,
            status: null,
            statusLoading: true,
            statusError: false,
            secretCode: null,
            operationBusy: false
          }));

          forkJoin(this.rows.map(row => this.loginAccessService.getStatus(row.student.id).pipe(
            catchError(() => of(null))
          )))
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(statuses => {
              if (generation !== this.loadGeneration || this.destroyed) return;
              statuses.forEach((status, index) => {
                this.rows[index].status = status;
                this.rows[index].statusLoading = false;
                this.rows[index].statusError = status === null;
              });
              this.cdr.markForCheck();
            });
        },
        error: error => {
          if (generation === this.loadGeneration && !this.destroyed) {
            this.errorMessage = this.formatErrorMessage(error, 'Unable to load PIN students.');
            this.rows = [];
          }
        }
      });
  }

  private clearRevealedCodes(): void {
    this.rows.forEach(row => {
      this.clearSecretCodeAutoHideTimer(row);
      row.secretCode = null;
    });
  }

  private scheduleSecretCodeAutoHide(row: LoginAccessRow): void {
    this.clearSecretCodeAutoHideTimer(row);
    this.secretCodeAutoHideTimers.set(row, setTimeout(() => {
      this.secretCodeAutoHideTimers.delete(row);
      if (!this.destroyed && this.rows.includes(row)) {
        row.secretCode = null;
        this.cdr.markForCheck();
      }
    }, 30_000));
  }

  private clearSecretCodeAutoHideTimer(row: LoginAccessRow): void {
    const timer = this.secretCodeAutoHideTimers.get(row);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.secretCodeAutoHideTimers.delete(row);
    }
  }

  private clearSecretCodeAutoHideTimers(): void {
    this.secretCodeAutoHideTimers.forEach(timer => clearTimeout(timer));
    this.secretCodeAutoHideTimers.clear();
  }

  private executeSessionOperation(
    row: LoginAccessRow,
    operation: 'SECRET_CODE_REVEAL' | 'SECRET_CODE_REGENERATE'
  ): void {
    if (this.destroyed || !this.isCurrent(row, this.loadGeneration)
      || this.isAnyOperationBusy()) {
      return;
    }

    const generation = this.loadGeneration;
    row.operationBusy = true;
    this.actionFeedbackService.show({
      kind: 'info',
      message: operation === 'SECRET_CODE_REGENERATE'
        ? 'Generating a new Security Code…'
        : 'Revealing the Security Code…'
    });

    const request$ = operation === 'SECRET_CODE_REVEAL'
      ? this.loginAccessService.revealSecretCode(row.student.id)
      : this.loginAccessService.regenerateSecretCode(row.student.id);
    let waitingForStatusRefresh = false;

    request$
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (!this.isCurrent(row, generation) || waitingForStatusRefresh) {
            return;
          }
          row.operationBusy = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: result => {
          if (!this.isCurrent(row, generation)) {
            return;
          }
          const secretCode = (result as StudentSecretCodeResponse)?.secretCode;
          if (typeof secretCode !== 'string') {
            row.operationBusy = false;
            this.actionFeedbackService.show({
              kind: 'error',
              message: 'The Security Code could not be confirmed.'
            });
            this.cdr.markForCheck();
            return;
          }

          row.secretCode = secretCode;
          this.scheduleSecretCodeAutoHide(row);
          if (operation === 'SECRET_CODE_REGENERATE') {
            waitingForStatusRefresh = true;
            this.loadRowStatus(row, generation, () => {
              row.operationBusy = false;
              this.cdr.markForCheck();
            });
          }
          this.cdr.markForCheck();
        },
        error: error => {
          if (!this.isCurrent(row, generation)) {
            return;
          }
          row.operationBusy = false;
          this.actionFeedbackService.show({
            kind: 'error',
            message: this.formatErrorMessage(error)
          });
          this.cdr.markForCheck();
        }
      });
  }

  private loadRowStatus(
    row: LoginAccessRow,
    generation: number,
    afterSettled: () => void
  ): void {
    this.loginAccessService.getStatus(row.student.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (this.isCurrent(row, generation)) {
            afterSettled();
          }
        })
      )
      .subscribe({
        next: status => {
          if (this.isCurrent(row, generation)) {
            row.status = status;
            row.statusError = false;
            row.statusLoading = false;
          }
        },
        error: error => {
          if (this.isCurrent(row, generation)) {
            row.status = null;
            row.statusError = true;
            row.statusLoading = false;
            this.actionFeedbackService.show({
              kind: 'error',
              message: this.formatErrorMessage(error, 'Login Access status is unavailable.')
            });
          }
        }
      });
  }

  isAnyOperationBusy(): boolean {
    return this.reauthenticationBusy || this.rows.some(row => row.operationBusy);
  }

  private isCurrent(row: LoginAccessRow, generation: number): boolean {
    return !this.destroyed
      && generation === this.loadGeneration
      && this.rows.includes(row);
  }

  private formatErrorMessage(error: unknown, fallback = 'The protected operation could not be completed.'): string {
    const status = (error as { status?: unknown })?.status;
    if (status === 401) {
      return 'Your session has expired. Please log in again.';
    }
    if (status === 403) {
      return 'You do not have permission to perform this action.';
    }
    if (status === 429) {
      return 'Too many requests. Please try again later.';
    }
    if (status === 503) {
      return 'Security services are temporarily unavailable. Please try again later.';
    }
    const message = (error as { error?: { message?: unknown } })?.error?.message;
    return typeof message === 'string' && message.trim() ? message : fallback;
  }

  private clearInstitutionCodeState(): void {
    this.institutionCodePopupVisible = false;
    this.institutionCodeLoading = false;
    this.institutionCodeSaving = false;
    this.institutionCodeError = '';
    this.institutionCodeCopyFeedback = '';
    this.institutionCodeCopyError = '';
    this.institutionCodeDraft = '';
    this.institutionCodeConfirmVisible = false;
    this.institutionCodeDiscardConfirmVisible = false;
    this.institutionCodeProfile = null;
  }

  private focusInstitutionCodeDialog(): void {
    queueMicrotask(() => this.institutionCodeDialog?.nativeElement.focus());
  }
}
