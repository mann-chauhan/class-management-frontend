import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';

import { ConfirmationDialogComponent } from '../../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { InlineFeedbackComponent } from '../../../../shared/components/inline-feedback/inline-feedback.component';
import { LoginAccessStatusResponse } from './models/student-login-access.model';
import { StudentLoginAccessService } from './services/student-login-access.service';

@Component({
  selector: 'app-student-login-access-panel',
  standalone: true,
  imports: [
    ConfirmationDialogComponent,
    InlineFeedbackComponent
  ],
  templateUrl: './student-login-access-panel.html',
  styleUrl: './student-login-access-panel.scss'
})
export class StudentLoginAccessPanelComponent
  implements OnChanges, OnDestroy {

  private readonly loginAccessService = inject(StudentLoginAccessService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private destroyed = false;
  private contextGeneration = 0;
  private secretCodeAutoHideTimer: ReturnType<typeof setTimeout> | undefined;

  @Input({ required: true }) studentId!: number;
  @Input() studentName = 'this student';

  status: LoginAccessStatusResponse | null = null;
  statusLoading = false;
  statusLoaded = false;
  statusError = '';

  secretCode: string | null = null;
  secretCodeCopyFeedback = '';
  secretCodeCopyError = '';
  protectedOperationLoading = false;
  actionError = '';

  regenerationConfirmationVisible = false;

  constructor() {
    this.destroyRef.onDestroy(() => this.handleDestroy());
  }

  ngOnChanges(changes: SimpleChanges): void {
    const studentChange = changes['studentId'];
    if (
      this.destroyed ||
      !studentChange ||
      studentChange.currentValue === undefined
    ) {
      return;
    }

    if (
      studentChange.firstChange ||
      studentChange.currentValue !== studentChange.previousValue
    ) {
      this.contextGeneration += 1;
      this.resetForStudent();
      this.loadStatus(this.contextGeneration);
    }
  }

  ngOnDestroy(): void {
    this.handleDestroy();
  }

  get canReveal(): boolean {
    return this.canOperate && this.status?.credentialStatus === 'ACTIVE';
  }

  get canRegenerate(): boolean {
    return this.canOperate && (
      this.status?.credentialStatus === 'ACTIVE' ||
      this.status?.credentialStatus === 'REVOKED'
    );
  }

  get statusCredentialLabel(): string {
    switch (this.status?.credentialStatus) {
      case 'ACTIVE':
        return 'Active';
      case 'REVOKED':
        return 'Revoked';
      case 'NOT_PROVISIONED':
        return 'Not provisioned';
      case 'LEGACY_REQUIRES_REPROVISIONING':
        return 'Requires controlled reprovisioning';
      case 'INELIGIBLE':
        return 'Not eligible';
      default:
        return 'Not available';
    }
  }

  get loginMethodLabel(): string {
    return this.status?.loginMethod === 'PIN'
      ? 'Quick Access PIN'
      : 'Password';
  }

  get lastUpdatedLabel(): string {
    return this.formatDate(this.status?.updatedAt);
  }

  retryStatus(): void {
    if (this.destroyed || this.statusLoading || this.protectedOperationLoading) {
      return;
    }

    this.clearSensitiveDisplay();
    this.loadStatus(this.contextGeneration);
  }

  beginReveal(): void {
    if (
      !this.canReveal ||
      this.statusLoading ||
      this.protectedOperationLoading
    ) {
      return;
    }

    this.clearSensitiveDisplay();
    this.executeProtectedOperation(
      this.studentId,
      'SECRET_CODE_REVEAL',
      this.contextGeneration
    );
  }

  beginRegeneration(): void {
    if (
      !this.canRegenerate ||
      this.statusLoading ||
      this.protectedOperationLoading
    ) {
      return;
    }

    this.clearSensitiveDisplay();
    this.actionError = '';
    this.regenerationConfirmationVisible = true;
  }

  confirmRegeneration(): void {
    if (!this.regenerationConfirmationVisible) {
      return;
    }

    this.regenerationConfirmationVisible = false;
    this.executeProtectedOperation(
      this.studentId,
      'SECRET_CODE_REGENERATE',
      this.contextGeneration
    );
  }

  cancelRegeneration(): void {
    this.regenerationConfirmationVisible = false;
  }

  closeSecretCode(): void {
    this.clearSensitiveDisplay();
  }

  async copySecretCode(): Promise<void> {
    if (!this.secretCode) {
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      this.secretCodeCopyError = 'Copy is unavailable in this browser. Select the code manually.';
      this.cdr.detectChanges();
      return;
    }

    this.secretCodeCopyFeedback = '';
    this.secretCodeCopyError = '';
    try {
      await navigator.clipboard.writeText(this.secretCode);
      this.secretCodeCopyFeedback = 'Secret Code copied.';
    } catch {
      this.secretCodeCopyError = 'Unable to copy the Secret Code. Please select it manually.';
    }
    this.cdr.detectChanges();
  }

  private get canOperate(): boolean {
    return Boolean(
      this.status?.quickAccessFeatureEnabled &&
      this.status.eligible &&
      this.status.loginMethod === 'PIN'
    );
  }

  private executeProtectedOperation(
    studentId: number,
    operation: 'SECRET_CODE_REVEAL' | 'SECRET_CODE_REGENERATE',
    generation: number
  ): void {
    if (!this.isCurrentContext(studentId, generation)) {
      return;
    }

    this.protectedOperationLoading = true;
    this.actionError = '';
    this.secretCodeCopyFeedback = '';
    this.secretCodeCopyError = '';

    const request$ = operation === 'SECRET_CODE_REVEAL'
      ? this.loginAccessService.revealSecretCode(studentId)
      : this.loginAccessService.regenerateSecretCode(studentId);

    let waitingForStatusRefresh = false;

    request$
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (
            !this.isCurrentContext(studentId, generation) ||
            waitingForStatusRefresh
          ) {
            return;
          }

          this.protectedOperationLoading = false;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
      next: response => {
        if (!this.isCurrentContext(studentId, generation)) {
          return;
        }

        if (!response || typeof response.secretCode !== 'string') {
          this.protectedOperationLoading = false;
          this.actionError = 'The Secret Code could not be confirmed.';
          this.cdr.detectChanges();
          return;
        }

        this.secretCode = response.secretCode;
        this.scheduleSecretCodeAutoHide();
        if (operation === 'SECRET_CODE_REGENERATE') {
          waitingForStatusRefresh = true;
          this.loadStatus(generation, () => {
            this.protectedOperationLoading = false;
            this.cdr.detectChanges();
          });
          return;
        }

        this.protectedOperationLoading = false;
        this.cdr.detectChanges();
      },
      error: error => {
        if (!this.isCurrentContext(studentId, generation)) {
          return;
        }

        this.protectedOperationLoading = false;
        this.actionError = this.errorMessage(error, 'protected-operation');
        this.cdr.detectChanges();
      }
      });
  }

  private loadStatus(
    generation = this.contextGeneration,
    afterSettled?: () => void
  ): void {
    const studentId = this.studentId;
    if (this.destroyed) {
      return;
    }

    if (
      !this.hasValidStudentId(studentId) ||
      !this.isCurrentContext(studentId, generation)
    ) {
      this.statusError = 'Student could not be identified.';
      this.statusLoading = false;
      return;
    }

    this.status = null;
    this.statusLoading = true;
    this.statusLoaded = false;
    this.statusError = '';
    let settled = false;
    const settle = (): void => {
      if (settled) {
        return;
      }

      settled = true;
      afterSettled?.();
    };

    this.loginAccessService
      .getStatus(studentId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (!this.isCurrentContext(studentId, generation) || settled) {
            return;
          }

          this.statusLoading = false;
          this.statusLoaded = false;
          this.statusError = 'Login Access status is unavailable. Please try again.';
          settle();
          this.cdr.detectChanges();
        })
      )
      .subscribe({
      next: response => {
        if (!this.isCurrentContext(studentId, generation)) {
          return;
        }

        this.status = response;
        this.statusLoading = false;
        this.statusLoaded = true;
        settle();
        this.cdr.detectChanges();
      },
      error: error => {
        if (!this.isCurrentContext(studentId, generation)) {
          return;
        }

        this.status = null;
        this.statusLoading = false;
        this.statusLoaded = false;
        this.statusError = this.errorMessage(error, 'status');
        settle();
        this.cdr.detectChanges();
      }
      });
  }

  private resetForStudent(): void {
    this.clearSensitiveDisplay();
    this.status = null;
    this.statusLoading = false;
    this.statusLoaded = false;
    this.statusError = '';
    this.actionError = '';
    this.protectedOperationLoading = false;
    this.regenerationConfirmationVisible = false;
  }

  private clearSensitiveDisplay(): void {
    if (this.secretCodeAutoHideTimer !== undefined) {
      clearTimeout(this.secretCodeAutoHideTimer);
      this.secretCodeAutoHideTimer = undefined;
    }
    this.secretCode = null;
    this.secretCodeCopyFeedback = '';
    this.secretCodeCopyError = '';
  }

  private scheduleSecretCodeAutoHide(): void {
    if (this.secretCodeAutoHideTimer !== undefined) {
      clearTimeout(this.secretCodeAutoHideTimer);
    }

    this.secretCodeAutoHideTimer = setTimeout(() => {
      this.secretCodeAutoHideTimer = undefined;
      if (!this.destroyed) {
        this.clearSensitiveDisplay();
        this.cdr.detectChanges();
      }
    }, 30_000);
  }

  private handleDestroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.contextGeneration += 1;
    this.clearSensitiveDisplay();
    this.regenerationConfirmationVisible = false;
  }

  private isCurrentContext(
    studentId: number,
    generation: number
  ): boolean {
    return !this.destroyed &&
      this.studentId === studentId &&
      this.contextGeneration === generation;
  }

  private hasValidStudentId(studentId: number | null | undefined): studentId is number {
    return Number.isFinite(studentId) && Number(studentId) > 0;
  }

  private formatDate(value: string | null | undefined): string {
    if (!value) {
      return '—';
    }

    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? '—'
      : date.toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short'
      });
  }

  private errorMessage(
    error: unknown,
    context: 'status' | 'protected-operation'
  ): string {
    const status = this.errorStatus(error);

    switch (status) {
      case 400:
        return 'This Login Access request was invalid.';
      case 401:
        return 'Your session has expired. Please log in again.';
      case 403:
        return 'You do not have permission to perform this action.';
      case 404:
        return 'Login Access is unavailable for this student.';
      case 409:
        return 'Login Access changed. Refresh the status before trying again.';
      case 429:
        return 'Too many requests. Please try again later.';
      case 503:
        return 'Security services are temporarily unavailable. Please try again later.';
      case 0:
        return 'The security service could not be reached. Please try again.';
      default:
        return context === 'status'
          ? 'Login Access status is unavailable. Please try again.'
          : 'The Login Access operation could not be completed. Please try again.';
    }
  }

  private errorStatus(error: unknown): number {
    if (!error || typeof error !== 'object') {
      return -1;
    }

    const status = (error as { status?: unknown }).status;
    return typeof status === 'number' ? status : -1;
  }
}
