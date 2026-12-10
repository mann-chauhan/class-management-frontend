import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  NgZone,
  OnDestroy
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AuthService } from '../../../core/auth/auth.service';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { TokenService } from '../../../core/auth/token.service';
import { LoginResponse } from '../models/login-response.model';
import { InlineFeedbackComponent } from '../../../shared/components/inline-feedback/inline-feedback.component';
import { StudentQuickAccessLoginRequest } from '../models/student-quick-access-login-request.model';

type LoginMode = 'password' | 'student-quick-access';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, InlineFeedbackComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent implements OnDestroy {

  private static readonly INSTITUTION_CODE_PATTERN = /^[A-Z0-9]{4,32}$/;
  private static readonly SECRET_CODE_PATTERN = /^[0-9]{6}$/;

  email = '';
  password = '';

  loginMode: LoginMode = 'password';
  institutionCode = '';
  secretCode = '';

  showPassword = false;
  showSecretCode = false;
  rememberMe = false;

  errorMessage = '';
  quickAccessError = '';
  quickAccessSubmitAttempted = false;
  institutionCodeTouched = false;
  secretCodeTouched = false;
  isLoading = false;

  constructor(
    private readonly authService: AuthService,
    private readonly authStateService: AuthStateService,
    private readonly tokenService: TokenService,
    private readonly router: Router,
    private readonly ngZone: NgZone,
    private readonly cdr: ChangeDetectorRef,
    private readonly destroyRef: DestroyRef
  ) { }

  login(): void {

    if (this.isLoading) {
      return;
    }

    this.errorMessage = '';

    if (this.loginMode === 'student-quick-access') {
      this.quickAccessSubmitAttempted = true;

      if (!this.isQuickAccessValid()) {
        this.cdr.detectChanges();
        return;
      }

      this.isLoading = true;

      const request: StudentQuickAccessLoginRequest = {
        institutionCode: this.normalizedInstitutionCode,
        secretCode: this.secretCode
      };

      this.authService.studentQuickAccessLogin(request)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (response: LoginResponse) => {
            this.ngZone.run(() => {
              this.clearQuickAccessSecret();
              this.isLoading = false;
              this.completeAuthentication(response, true);
            });
          },
          error: (error: HttpErrorResponse) => {
            this.ngZone.run(() => {
              this.isLoading = false;
              this.clearQuickAccessSecret();
              this.quickAccessError = this.quickAccessErrorFor(error);
              this.cdr.detectChanges();
            });
          },
          complete: () => {
            this.ngZone.run(() => {
              this.isLoading = false;
              this.clearQuickAccessSecret();
              this.cdr.detectChanges();
            });
          }
        });
      return;
    }

    if (!this.email.trim() || !this.password.trim()) {
      this.errorMessage = 'Please enter your email and password.';
      this.cdr.detectChanges();
      return;
    }

    this.isLoading = true;

    this.authService.login({
      email: this.email.trim(),
      password: this.password
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({

        next: (response: LoginResponse) => {

          this.ngZone.run(() => {

            this.isLoading = false;
            this.completeAuthentication(response);
          });
        },

        error: (error: HttpErrorResponse) => {

          this.ngZone.run(() => {

            // STOP LOADING FIRST
            this.isLoading = false;

            // SET ERROR MESSAGE
            if (error.status === 401) {

              this.errorMessage =
                'Invalid email or password. Please check your credentials and try again.';

            } else if (error.status === 403) {

              this.errorMessage =
                'You do not have permission to access the system.';

            } else if (error.status === 429) {

              const message = error.error?.message
                || 'Too many login attempts. Please try again later.';
              const retryAfter = error.headers.get('Retry-After');
              this.errorMessage = retryAfter
                ? `${message} Try again in about ${retryAfter} seconds.`
                : message;

            } else if (error.status === 503) {

              this.errorMessage = error.error?.message
                || 'Login is temporarily unavailable. Please try again later.';

            } else if (error.status === 0) {

              this.errorMessage =
                'Unable to connect to the server. Please try again later.';

            } else {

              this.errorMessage =
                'Something went wrong. Please try again.';
            }

            // FORCE IMMEDIATE UI UPDATE
            this.cdr.detectChanges();
          });
        },

        complete: () => {
          this.ngZone.run(() => {
            this.isLoading = false;
            this.cdr.detectChanges();
          });
        }
      });
  }

  selectLoginMode(mode: LoginMode): void {
    if (this.isLoading || this.loginMode === mode) {
      return;
    }

    this.loginMode = mode;
    this.clearQuickAccessState();
    this.errorMessage = '';
    this.showPassword = false;

    if (mode === 'student-quick-access') {
      this.email = '';
      this.password = '';
    }
  }

  onLoginModeKeydown(event: KeyboardEvent, mode: LoginMode): void {
    const modes: LoginMode[] = ['password', 'student-quick-access'];
    const currentIndex = modes.indexOf(mode);
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % modes.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + modes.length) % modes.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = modes.length - 1;
    }

    if (nextIndex === null) {
      return;
    }

    event.preventDefault();
    this.selectLoginMode(modes[nextIndex]);

    const tabList = (event.currentTarget as HTMLElement).closest('[role="tablist"]');
    const tabs = tabList
      ? Array.from(tabList.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
      : [];
    tabs[nextIndex]?.focus();
  }

  onInstitutionCodeInput(value: string): void {
    this.institutionCode = value.trim().toUpperCase();
    this.quickAccessError = '';
  }

  touchInstitutionCode(): void {
    this.institutionCodeTouched = true;
  }

  onSecretCodeInput(value: string): void {
    this.secretCode = value;
    this.quickAccessError = '';
  }

  touchSecretCode(): void {
    this.secretCodeTouched = true;
  }

  isQuickAccessValid(): boolean {
    return LoginComponent.INSTITUTION_CODE_PATTERN.test(
      this.institutionCode.trim().toUpperCase()
    ) && LoginComponent.SECRET_CODE_PATTERN.test(this.secretCode);
  }

  get normalizedInstitutionCode(): string {
    return this.institutionCode.trim().toUpperCase();
  }

  get institutionCodeError(): string {
    if (!this.quickAccessSubmitAttempted
      && !this.institutionCodeTouched
      && !this.institutionCode) {
      return '';
    }

    if (!this.normalizedInstitutionCode) {
      return 'Enter your 4–32 character institution code.';
    }

    if (this.normalizedInstitutionCode.length < 4
      || this.normalizedInstitutionCode.length > 32) {
      return 'Institution Code must contain 4–32 letters or digits.';
    }

    if (!LoginComponent.INSTITUTION_CODE_PATTERN.test(this.normalizedInstitutionCode)) {
      return 'Use the 4–32 character institution code provided by your institution.';
    }

    return '';
  }

  get secretCodeError(): string {
    if (!this.quickAccessSubmitAttempted
      && !this.secretCodeTouched
      && !this.secretCode) {
      return '';
    }

    if (!this.secretCode) {
      return 'Enter your 6-digit Security Code.';
    }

    if (!LoginComponent.SECRET_CODE_PATTERN.test(this.secretCode)) {
      return 'Security Code must contain exactly 6 ASCII digits.';
    }

    return '';
  }

  ngOnDestroy(): void {
    this.isLoading = false;
    this.email = '';
    this.password = '';
    this.showPassword = false;
    this.clearQuickAccessState();
  }

  togglePassword(): void {
    this.showPassword = !this.showPassword;
  }

  goToForgotPassword(): void {
    this.router.navigate(['/forgot-password']);
  }

  private clearQuickAccessState(): void {
    this.institutionCode = '';
    this.clearQuickAccessSecret();
    this.quickAccessError = '';
    this.quickAccessSubmitAttempted = false;
    this.institutionCodeTouched = false;
    this.secretCodeTouched = false;
  }

  private clearQuickAccessSecret(): void {
    this.secretCode = '';
    this.showSecretCode = false;
  }

  private quickAccessErrorFor(error: HttpErrorResponse): string {
    switch (error.status) {
      case 400:
        return 'Please check your Institution Code and Security Code.';
      case 401:
        return 'Institution Code or Security Code is incorrect. Please check your details and try again.';
      case 429:
        return 'Too many attempts. Please wait before trying again.';
      case 503:
        return 'Student Quick Access is temporarily unavailable. Please try again later.';
      default:
        return 'Student Quick Access is temporarily unavailable. Please try again later.';
    }
  }

  private completeAuthentication(
    response: LoginResponse,
    requireStudentRole = false
  ): void {
    const token = response?.data?.accessToken;
    const refreshToken = response?.data?.refreshToken;

    if (
      response?.success !== true ||
      !token ||
      !refreshToken
    ) {
      this.tokenService.removeAllTokens();
      this.authStateService.terminateSession();

      if (requireStudentRole) {
        this.quickAccessError =
          'Unable to start your Student session. Please try again later.';
      } else {
        this.errorMessage =
          'Unable to start a secure session. Please try again later.';
      }

      this.cdr.detectChanges();
      return;
    }

    this.tokenService.setToken(token);
    this.tokenService.setRefreshToken(refreshToken);

    const role = this.tokenService.getRole();

    if (requireStudentRole && role !== 'STUDENT') {
      this.tokenService.removeAllTokens();
      this.authStateService.terminateSession();
      this.quickAccessError =
        'Unable to start your Student session. Please try again later.';
      this.cdr.detectChanges();
      return;
    }

    this.authStateService.startSession();

    switch (role) {
      case 'SUPER_ADMIN':
        this.router.navigate(['/super-admin/dashboard']);
        break;
      case 'ADMIN':
        this.router.navigate(['/admin/dashboard']);
        break;
      case 'TEACHER':
        this.router.navigate(['/teacher/dashboard']);
        break;
      case 'STUDENT':
        this.router.navigate(['/student/dashboard']);
        break;
      default:
        this.tokenService.removeAllTokens();
        this.errorMessage = 'Unable to determine your user role.';
    }

    this.cdr.detectChanges();
  }
}
