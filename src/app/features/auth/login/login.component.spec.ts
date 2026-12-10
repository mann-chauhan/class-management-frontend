import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';

import { AuthService } from '../../../core/auth/auth.service';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { TokenService } from '../../../core/auth/token.service';
import { LoginComponent } from './login.component';

describe('LoginComponent feedback behavior', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let component: LoginComponent;
  let authService: {
    login: ReturnType<typeof vi.fn>;
    studentQuickAccessLogin: ReturnType<typeof vi.fn>;
  };
  let tokenService: {
    setToken: ReturnType<typeof vi.fn>;
    setRefreshToken: ReturnType<typeof vi.fn>;
    getRole: ReturnType<typeof vi.fn>;
    removeAllTokens: ReturnType<typeof vi.fn>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let authStateService: {
    startSession: ReturnType<typeof vi.fn>;
    terminateSession: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    authService = {
      login: vi.fn(),
      studentQuickAccessLogin: vi.fn()
    };
    tokenService = {
      setToken: vi.fn(),
      setRefreshToken: vi.fn(),
      getRole: vi.fn().mockReturnValue('ADMIN'),
      removeAllTokens: vi.fn()
    };
    router = { navigate: vi.fn() };
    authStateService = {
      startSession: vi.fn(),
      terminateSession: vi.fn()
    };

    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: AuthStateService, useValue: authStateService },
        { provide: TokenService, useValue: tokenService },
        { provide: Router, useValue: router }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('keeps invalid credentials as contextual inline feedback', () => {
    component.email = 'admin@example.com';
    component.password = 'wrong-value';
    authService.login.mockReturnValue(throwError(() => ({ status: 401 })));

    component.login();
    fixture.detectChanges();

    expect(component.errorMessage).toContain('Invalid email or password');
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).not.toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('shows the server cooldown after login attempts are throttled', () => {
    component.email = 'admin@example.com';
    component.password = 'wrong-value';
    authService.login.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 429,
      statusText: 'Too Many Requests',
      headers: new HttpHeaders({ 'Retry-After': '20' }),
      error: { message: 'Too many login attempts. Please try again later.' }
    })));

    component.login();

    expect(component.errorMessage).toBe(
      'Too many login attempts. Please try again later. Try again in about 20 seconds.'
    );
    expect(component.isLoading).toBe(false);
  });

  it('shows a clear message when the login limiter is unavailable', () => {
    component.email = 'admin@example.com';
    component.password = 'password-value';
    authService.login.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 503,
      statusText: 'Service Unavailable',
      error: { message: 'Login is temporarily unavailable. Please try again later.' }
    })));

    component.login();

    expect(component.errorMessage).toBe(
      'Login is temporarily unavailable. Please try again later.'
    );
    expect(component.isLoading).toBe(false);
  });

  it('prevents duplicate login requests while loading', () => {
    const pending = new Subject<unknown>();
    authService.login.mockReturnValue(pending.asObservable());
    component.email = 'admin@example.com';
    component.password = 'password-value';

    component.login();
    component.login();

    expect(authService.login).toHaveBeenCalledTimes(1);
    expect(component.isLoading).toBe(true);
    pending.complete();
    expect(component.isLoading).toBe(false);
  });

  it('preserves role-based navigation without generating a success notification', () => {
    authService.login.mockReturnValue(of({
      success: true,
      message: 'Signed in',
      data: { accessToken: 'access-token', refreshToken: 'refresh-token' },
      errors: null
    }));
    component.email = 'admin@example.com';
    component.password = 'password-value';

    component.login();

    expect(tokenService.setToken).toHaveBeenCalledWith('access-token');
    expect(tokenService.setRefreshToken).toHaveBeenCalledWith('refresh-token');
    expect(authStateService.startSession).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/admin/dashboard']);
  });

  it('keeps email and password as the default accessible login mode', () => {
    expect(component.loginMode).toBe('password');
    expect(fixture.nativeElement.querySelector('#email')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#password')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#institution-code')).toBeNull();
    expect(fixture.nativeElement.querySelector('#password-login-tab')
      .getAttribute('aria-selected')).toBe('true');
    expect(fixture.nativeElement.querySelector('#quick-access-login-tab')
      .getAttribute('aria-selected')).toBe('false');
  });

  it('shows only Quick Access fields and keeps the submit action disabled until valid', () => {
    component.selectLoginMode('student-quick-access');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('#email')).toBeNull();
    expect(fixture.nativeElement.querySelector('#password')).toBeNull();
    expect(fixture.nativeElement.querySelector('.forgot-link')).toBeNull();
    expect(fixture.nativeElement.querySelector('#institution-code')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#secret-code')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.login-button').disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('#quick-access-login-tab')
      .getAttribute('aria-selected')).toBe('true');

    component.institutionCode = 'ABCDEFGH';
    component.secretCode = '001234';

    expect(component.isQuickAccessValid()).toBe(true);
  });

  it('clears password credentials when switching away from password mode', () => {
    component.email = 'admin@example.com';
    component.password = 'password-value';
    component.showPassword = true;

    component.selectLoginMode('student-quick-access');

    expect(component.email).toBe('');
    expect(component.password).toBe('');
    expect(component.showPassword).toBe(false);
  });

  it('supports arrow-key and Home/End operation for the login mode tabs', () => {
    const passwordTab = fixture.nativeElement.querySelector('#password-login-tab') as HTMLButtonElement;
    const quickAccessTab = fixture.nativeElement.querySelector('#quick-access-login-tab') as HTMLButtonElement;

    passwordTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(component.loginMode).toBe('student-quick-access');
    expect(quickAccessTab.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(quickAccessTab);

    quickAccessTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges();

    expect(component.loginMode).toBe('password');
    expect(passwordTab.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(passwordTab);
  });

  it('exposes accessible validation and mode-control semantics', () => {
    const tabList = fixture.nativeElement.querySelector('[role="tablist"]');
    const form = fixture.nativeElement.querySelector('#login-form');
    const email = fixture.nativeElement.querySelector('#email') as HTMLInputElement;

    expect(tabList.getAttribute('aria-orientation')).toBe('horizontal');
    expect(form.getAttribute('aria-labelledby')).toBe('password-login-tab');
    expect(email.required).toBe(true);
    expect(email.getAttribute('autocomplete')).toBe('email');

    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCD!';
    component.secretCode = '12A456';
    component.quickAccessSubmitAttempted = true;
    fixture.detectChanges();

    const institutionCode = fixture.nativeElement.querySelector('#institution-code') as HTMLInputElement;
    const secretCode = fixture.nativeElement.querySelector('#secret-code') as HTMLInputElement;

    expect(institutionCode.required).toBe(true);
    expect(institutionCode.getAttribute('aria-invalid')).toBe('true');
    expect(institutionCode.getAttribute('aria-describedby')).toBe('institution-code-error');
    expect(secretCode.getAttribute('aria-invalid')).toBe('true');
    expect(secretCode.getAttribute('aria-describedby')).toBe('secret-code-error');
    expect(form.getAttribute('aria-labelledby')).toBe('quick-access-login-tab');
  });

  it('clears Quick Access values and visibility state when returning to password mode', () => {
    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCDEFGH';
    component.secretCode = '001234';
    component.showSecretCode = true;
    component.quickAccessError = 'temporary message';
    component.quickAccessSubmitAttempted = true;

    component.selectLoginMode('password');

    expect(component.loginMode).toBe('password');
    expect(component.institutionCode).toBe('');
    expect(component.secretCode).toBe('');
    expect(component.showSecretCode).toBe(false);
    expect(component.quickAccessError).toBe('');
    expect(component.quickAccessSubmitAttempted).toBe(false);
  });

  it('normalizes institution code without changing embedded characters', () => {
    component.onInstitutionCodeInput(' abcdefgh ');

    expect(component.institutionCode).toBe('ABCDEFGH');
    expect(component.isQuickAccessValid()).toBe(false);

    component.secretCode = '001234';
    expect(component.isQuickAccessValid()).toBe(true);

    component.onInstitutionCodeInput('ABC DEFGH');
    expect(component.institutionCode).toBe('ABC DEFGH');
    expect(component.isQuickAccessValid()).toBe(false);
  });

  it('enforces the backend institution-code alphabet and exact length', () => {
    component.secretCode = '001234';
    component.quickAccessSubmitAttempted = true;

    component.institutionCode = '';
    expect(component.institutionCodeError).toContain('Enter');

    component.touchInstitutionCode();
    expect(component.institutionCodeError).toContain('Enter');

    component.institutionCode = 'ABC';
    expect(component.institutionCodeError).toContain('4–32');

    component.institutionCode = 'A'.repeat(33);
    expect(component.institutionCodeError).toContain('4–32');

    component.institutionCode = 'ABCD!';
    expect(component.institutionCodeError).toContain('provided by your institution');

    component.institutionCode = 'ABCDEFGH';
    expect(component.institutionCodeError).toBe('');
  });

  it('keeps Security Code as a string and preserves leading zeroes', () => {
    component.institutionCode = 'ABCDEFGH';
    component.quickAccessSubmitAttempted = true;

    component.onSecretCodeInput('001234');

    expect(component.secretCode).toBe('001234');
    expect(typeof component.secretCode).toBe('string');
    expect(component.secretCodeError).toBe('');

    for (const invalidCode of ['', '12345', '1234567', '12A456', '12 456']) {
      component.secretCode = invalidCode;
      expect(component.secretCodeError).not.toBe('');
    }
  });

  it('sends normalized institution code and preserves a leading-zero secret code', () => {
    component.selectLoginMode('student-quick-access');
    component.onInstitutionCodeInput(' abcdefgh ');
    component.onSecretCodeInput('001234');
    authService.studentQuickAccessLogin.mockReturnValue(new Subject<unknown>().asObservable());

    component.login();

    expect(authService.login).not.toHaveBeenCalled();
    expect(authService.studentQuickAccessLogin).toHaveBeenCalledTimes(1);
    expect(authService.studentQuickAccessLogin).toHaveBeenCalledWith({
      institutionCode: 'ABCDEFGH',
      secretCode: '001234'
    });
    expect(component.isLoading).toBe(true);
  });

  it('completes Quick Access through the existing token and role-routing flow', () => {
    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCDEFGH';
    component.secretCode = '001234';
    tokenService.getRole.mockReturnValue('STUDENT');
    authService.studentQuickAccessLogin.mockReturnValue(of({
      success: true,
      message: 'Login successful',
      data: { accessToken: 'student-access-token', refreshToken: 'student-refresh-token' },
      errors: null
    }));

    component.login();

    expect(tokenService.setToken).toHaveBeenCalledWith('student-access-token');
    expect(tokenService.setRefreshToken).toHaveBeenCalledWith('student-refresh-token');
    expect(authStateService.startSession).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/student/dashboard']);
    expect(component.secretCode).toBe('');
    expect(component.showSecretCode).toBe(false);
    expect(component.isLoading).toBe(false);
  });

  it('rejects a Quick Access response whose role is not Student', () => {
    tokenService.getRole.mockReturnValue('ADMIN');
    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCDEFGH';
    component.secretCode = '001234';
    authService.studentQuickAccessLogin.mockReturnValue(of({
      success: true,
      message: 'Login successful',
      data: { accessToken: 'access-token' },
      errors: null
    }));

    component.login();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalledWith(['/student/dashboard']);
    expect(tokenService.removeAllTokens).toHaveBeenCalledTimes(1);
    expect(authStateService.terminateSession).toHaveBeenCalledTimes(1);
    expect(component.quickAccessError).toContain('Unable to start your Student session');
  });

  it('rejects a Quick Access response without a replacement refresh token', () => {
    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCDEFGH';
    component.secretCode = '001234';
    authService.studentQuickAccessLogin.mockReturnValue(of({
      success: true,
      message: 'Login successful',
      data: { accessToken: 'access-token' },
      errors: null
    }));

    component.login();

    expect(tokenService.removeAllTokens).toHaveBeenCalledTimes(1);
    expect(authStateService.terminateSession).toHaveBeenCalledTimes(1);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(component.quickAccessError).toContain('Unable to start your Student session');
  });

  it('prevents duplicate Quick Access requests while the first request is loading', () => {
    const pending = new Subject<unknown>();
    authService.studentQuickAccessLogin.mockReturnValue(pending.asObservable());
    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCDEFGH';
    component.secretCode = '001234';

    component.login();
    component.login();

    expect(authService.studentQuickAccessLogin).toHaveBeenCalledTimes(1);
    expect(component.isLoading).toBe(true);
    pending.complete();
    expect(component.isLoading).toBe(false);
  });

  it.each([
    [401, 'Institution Code or Security Code is incorrect'],
    [400, 'Please check your Institution Code and Security Code'],
    [429, 'Too many attempts'],
    [503, 'Student Quick Access is temporarily unavailable'],
    [0, 'Student Quick Access is temporarily unavailable'],
    [500, 'Student Quick Access is temporarily unavailable']
  ])('maps Quick Access status %s safely and clears the secret', (status, message) => {
    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCDEFGH';
    component.secretCode = '001234';
    component.showSecretCode = true;
    authService.studentQuickAccessLogin.mockReturnValue(
      throwError(() => ({ status, error: { message: 'sensitive backend detail' } }))
    );

    component.login();

    expect(component.quickAccessError).toContain(message);
    expect(component.quickAccessError).not.toContain('sensitive backend detail');
    expect(component.secretCode).toBe('');
    expect(component.showSecretCode).toBe(false);
    expect(component.isLoading).toBe(false);
    expect(tokenService.setToken).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('does not proceed when Quick Access validation fails', () => {
    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCD!';
    component.secretCode = '12A456';

    component.login();

    expect(component.quickAccessError).toBe('');
    expect(component.quickAccessSubmitAttempted).toBe(true);
    expect(component.institutionCodeError).not.toBe('');
    expect(component.secretCodeError).not.toBe('');
    expect(authService.login).not.toHaveBeenCalled();
  });

  it('clears Quick Access secret state when destroyed', () => {
    component.selectLoginMode('student-quick-access');
    component.institutionCode = 'ABCDEFGH';
    component.secretCode = '001234';

    component.ngOnDestroy();

    expect(component.institutionCode).toBe('');
    expect(component.secretCode).toBe('');
    expect(component.showSecretCode).toBe(false);
  });

  it('cancels a pending login when the component is destroyed', () => {
    const pending = new Subject<unknown>();
    authService.login.mockReturnValue(pending.asObservable());
    component.email = 'admin@example.com';
    component.password = 'password-value';

    component.login();
    expect(component.isLoading).toBe(true);

    fixture.destroy();
    pending.next({
      success: true,
      data: { accessToken: 'access-token', refreshToken: 'refresh-token' }
    });

    expect(router.navigate).not.toHaveBeenCalled();
    expect(authStateService.startSession).not.toHaveBeenCalled();
  });
});
