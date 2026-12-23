import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  inject,
  Injector,
  AfterViewInit,
  afterNextRender,
  output,
  ViewChild
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { A11yModule } from '@angular/cdk/a11y';

import { AuthStateService } from '../../../core/auth/auth-state.service';
import { ActionFeedbackService } from '../../../core/services/action-feedback.service';
import { InlineFeedbackComponent } from '../../../shared/components/inline-feedback/inline-feedback.component';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import {
  ProfileService,
  Profile,
  ChangePasswordRequest,
  isValidInstitutionCode,
  normalizeInstitutionCode
} from '../../../core/services/profile.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    A11yModule,
    InlineFeedbackComponent,
    ConfirmationDialogComponent
  ],
  templateUrl: './profile.html',
  styleUrl: './profile.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProfileComponent implements AfterViewInit {

  @ViewChild('profileCloseButton') private profileCloseButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('passwordTrigger') private passwordTrigger?: ElementRef<HTMLButtonElement>;
  @ViewChild('passwordCurrentInput') private passwordCurrentInput?: ElementRef<HTMLInputElement>;

  private readonly profileService = inject(ProfileService);
  private readonly authStateService = inject(AuthStateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly feedbackService = inject(ActionFeedbackService);

  readonly closeProfile = output<void>();

  profile: Profile | null = null;

  loading = true;
  saving = false;

  currentPassword = '';
  newPassword = '';
  confirmPassword = '';
  passwordDialogOpen = false;

  errorMessage = '';

  copyFeedback = '';
  copyError = '';

  institutionCodeDraft = '';
  institutionCodeUpdating = false;
  institutionCodeConfirmVisible = false;
  institutionCodeError = '';

  ngOnInit(): void {
    this.loadProfile();
  }

  ngAfterViewInit(): void {
    queueMicrotask(() => this.profileCloseButton?.nativeElement.focus());
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (this.passwordDialogOpen) {
      if (!this.saving) {
        event.preventDefault();
        event.stopPropagation();
        this.closePasswordDialog();
      }
      return;
    }

    // The nested institution-code confirmation dialog owns Escape while open.
    if (this.institutionCodeConfirmVisible) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.close();
  }

  async copyInstitutionCode(): Promise<void> {
    const institutionCode =
      this.profile?.role === 'ADMIN'
        ? this.profile.institutionCode?.trim()
        : '';

    if (!institutionCode) {
      return;
    }

    this.copyFeedback = '';
    this.copyError = '';

    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      this.copyError =
        'Copy is unavailable in this browser. Select the code manually.';
      this.cdr.markForCheck();
      return;
    }

    try {
      await navigator.clipboard.writeText(institutionCode);
      this.copyFeedback = 'Institution code copied.';
      this.cdr.markForCheck();
    } catch {
      this.copyError =
        'Unable to copy the institution code. Please select it manually.';
      this.cdr.markForCheck();
    }
  }

  // =====================================================
  // LOAD PROFILE
  // =====================================================

  loadProfile(): void {

    this.loading = true;
    this.errorMessage = '';

    this.profileService.getMyProfile().subscribe({

      next: (response) => {

        this.profile = response.data;
        this.institutionCodeDraft = response.data?.institutionCode?.trim() || '';

        this.loading = false;

        this.cdr.markForCheck();
      },

      error: (error) => {

        this.loading = false;

        this.errorMessage =
          error?.error?.message ||
          'Failed to load profile.';

        this.cdr.markForCheck();
      }

    });
  }

  institutionCodeIsValid(): boolean {
    return isValidInstitutionCode(this.institutionCodeDraft);
  }

  prepareInstitutionCodeUpdate(): void {
    if (this.institutionCodeUpdating || this.profile?.role !== 'ADMIN') {
      return;
    }

    this.institutionCodeError = '';
    this.institutionCodeDraft = normalizeInstitutionCode(this.institutionCodeDraft);

    if (!this.institutionCodeIsValid()) {
      this.institutionCodeError =
        'Use 4–32 English letters or digits only.';
      return;
    }

    if (this.institutionCodeDraft === normalizeInstitutionCode(this.profile.institutionCode)) {
      return;
    }

    this.institutionCodeConfirmVisible = true;
  }

  cancelInstitutionCodeUpdate(): void {
    this.institutionCodeConfirmVisible = false;
  }

  confirmInstitutionCodeUpdate(): void {
    if (!this.institutionCodeConfirmVisible || this.institutionCodeUpdating) {
      return;
    }

    this.institutionCodeConfirmVisible = false;
    this.institutionCodeUpdating = true;
    this.institutionCodeError = '';

    this.profileService.updateInstitutionCode({
      institutionCode: this.institutionCodeDraft
    }).subscribe({
      next: response => {
        if (response?.data) {
          this.profile = response.data;
          this.institutionCodeDraft = response.data.institutionCode?.trim() || '';
        }
        this.institutionCodeUpdating = false;
        this.feedbackService.show({
          kind: 'success',
          message: 'Institution code updated. Students must use the new code for future PIN logins.'
        });
        this.cdr.markForCheck();
      },
      error: error => {
        this.institutionCodeUpdating = false;
        this.institutionCodeError = error?.error?.message ||
          'Unable to update the institution code.';
        this.cdr.markForCheck();
      }
    });
  }

  // =====================================================
  // CHANGE PASSWORD
  // =====================================================

  canManagePassword(): boolean {
    return this.profile?.role === 'ADMIN' ||
      this.profile?.role === 'SUPER_ADMIN' ||
      this.profile?.role === 'TEACHER';
  }

  openPasswordDialog(): void {
    if (!this.canManagePassword() || this.saving || this.passwordDialogOpen ||
        this.institutionCodeConfirmVisible) return;
    this.clearPasswordFields();
    this.errorMessage = '';
    this.passwordDialogOpen = true;
    this.cdr.markForCheck();
    afterNextRender(() => this.passwordCurrentInput?.nativeElement.focus(), { injector: this.injector });
  }

  closePasswordDialog(): void {
    if (this.saving || !this.passwordDialogOpen) return;
    this.passwordDialogOpen = false;
    this.clearPasswordFields();
    this.errorMessage = '';
    this.cdr.markForCheck();
    afterNextRender(() => this.passwordTrigger?.nativeElement.focus(), { injector: this.injector });
  }

  private clearPasswordFields(): void {
    this.currentPassword = '';
    this.newPassword = '';
    this.confirmPassword = '';
  }

  changePassword(): void {

    if (this.saving || !this.canManagePassword() || !this.passwordDialogOpen) {
      return;
    }

    this.errorMessage = '';

    if (!this.currentPassword || !this.newPassword) {

      this.errorMessage =
        'Please enter your current and new password.';

      return;
    }

    if (this.newPassword !== this.confirmPassword) {

      this.errorMessage =
        'New password and confirm password do not match.';

      return;
    }

    if (this.newPassword.length < 6) {

      this.errorMessage =
        'New password must be at least 6 characters.';

      return;
    }

    this.saving = true;

    const request: ChangePasswordRequest = {

      currentPassword: this.currentPassword,

      newPassword: this.newPassword

    };

    this.clearPasswordFields();

    this.profileService.changePassword(request).subscribe({

      next: () => {

        this.saving = false;
        this.passwordDialogOpen = false;
        this.errorMessage = '';

        this.feedbackService.show({
          kind: 'success',
          message: 'Password changed successfully.'
        });

        this.cdr.markForCheck();
        afterNextRender(() => this.passwordTrigger?.nativeElement.focus(), { injector: this.injector });
      },

      error: () => {

        this.saving = false;

        this.errorMessage = 'Failed to change password.';

        this.cdr.markForCheck();
      }

    });
  }

  // =====================================================
  // PROFILE HELPERS
  // =====================================================

  getFullName(): string {

    const firstName =
      this.profile?.firstName?.trim() || '';

    const lastName =
      this.profile?.lastName?.trim() || '';

    const fullName =
      `${firstName} ${lastName}`.trim();

    if (fullName) {
      return fullName;
    }

    return 'User';
  }

  getInitials(): string {

    const firstName =
      this.profile?.firstName?.trim() || '';

    const lastName =
      this.profile?.lastName?.trim() || '';

    if (firstName && lastName) {

      return (
        firstName.charAt(0) +
        lastName.charAt(0)
      ).toUpperCase();

    }

    if (firstName) {
      return firstName.charAt(0).toUpperCase();
    }

    if (lastName) {
      return lastName.charAt(0).toUpperCase();
    }

    return 'U';
  }

  formatRole(role: string): string {

    return role
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, char => char.toUpperCase());
  }

  // =====================================================
  // LOGOUT
  // =====================================================

  logout(): void {

    this.authStateService.logout().subscribe({
      next: () => {
        this.router.navigate(['/login']);
      },

      error: error => {
        console.error('Logout failed:', error);

        this.router.navigate(['/login']);
      }
    });
  }

  // =====================================================
  // CLOSE
  // =====================================================

  close(): void {
    if (this.saving) return;
    if (this.passwordDialogOpen) {
      this.closePasswordDialog();
      return;
    }
    this.closeProfile.emit();
  }
}
