import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { ActionFeedbackService } from '../../../core/services/action-feedback.service';
import { Profile, ProfileService } from '../../../core/services/profile.service';
import { of, Subject, throwError } from 'rxjs';

import { ProfileComponent } from './profile';

describe('ProfileComponent', () => {
  let component: ProfileComponent;
  let fixture: ComponentFixture<ProfileComponent>;
  let profileService: {
    getMyProfile: ReturnType<typeof vi.fn>;
    changePassword: ReturnType<typeof vi.fn>;
    updateInstitutionCode: ReturnType<typeof vi.fn>;
  };
  let feedbackService: { show: ReturnType<typeof vi.fn> };
  let originalClipboard: PropertyDescriptor | undefined;
  let fixtureDestroyed = false;
  let profileOpener: HTMLButtonElement | undefined;

  const profileForRole = (role: Profile['role']): Profile => ({
    id: 1,
    firstName: 'Test',
    lastName: 'User',
    email: 'test@example.com',
    institutionCode: role === 'ADMIN' ? 'ABCDEFGH' : null,
    role,
    isActive: true,
    phone: null,
    rollNumber: null,
    teacherNumber: null,
    enrollmentNumber: null,
    academicYear: null,
    className: null,
    section: null
  });

  const destroyFixture = (): void => {
    if (!fixtureDestroyed) {
      const element = fixture.nativeElement as HTMLElement;
      fixture.destroy();
      element.remove();
      fixtureDestroyed = true;
    }
  };

  const mountFixture = async (): Promise<void> => {
    fixture = TestBed.createComponent(ProfileComponent);
    component = fixture.componentInstance;
    fixtureDestroyed = false;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
  };

  const mountProfileAsRole = async (role: Profile['role']): Promise<void> => {
    destroyFixture();
    profileService.getMyProfile.mockReturnValue(of({ data: profileForRole(role) }));
    await mountFixture();
  };

  const openPasswordDialog = async (): Promise<HTMLButtonElement> => {
    const trigger = fixture.nativeElement.querySelector('.password-dialog-trigger') as HTMLButtonElement;
    trigger.focus();
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return trigger;
  };

  const fillPasswordForm = (currentPassword: string, newPassword: string,
                            confirmPassword: string): void => {
    const values = [
      ['#currentPassword', currentPassword],
      ['#newPassword', newPassword],
      ['#confirmPassword', confirmPassword]
    ] as const;
    for (const [selector, value] of values) {
      const input = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    fixture.detectChanges();
  };

  const submitPasswordForm = async (): Promise<void> => {
    const submit = fixture.nativeElement.querySelector(
      '.password-dialog button[type="submit"]'
    ) as HTMLButtonElement;
    submit.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    profileService = {
      getMyProfile: vi.fn().mockReturnValue(of({ data: profileForRole('ADMIN') })),
      changePassword: vi.fn(),
      updateInstitutionCode: vi.fn()
    };
    feedbackService = { show: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [
        { provide: ProfileService, useValue: profileService },
        { provide: AuthStateService, useValue: { logout: vi.fn() } },
        { provide: ActionFeedbackService, useValue: feedbackService },
        { provide: Router, useValue: { navigate: vi.fn() } }
      ]
    }).compileComponents();

    originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    await mountFixture();
  });

  afterEach(() => {
    destroyFixture();
    profileOpener?.remove();
    profileOpener = undefined;
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('traps focus, closes on Escape, and restores focus to the opener', async () => {
    destroyFixture();
    profileOpener = document.createElement('button');
    profileOpener.textContent = 'Open profile';
    document.body.appendChild(profileOpener);
    profileOpener.focus();

    await mountFixture();
    component.closeProfile.subscribe(() => destroyFixture());

    const closeButton = fixture.nativeElement.querySelector('.close-button') as HTMLButtonElement;
    const dialog = fixture.nativeElement.querySelector('.profile-modal') as HTMLElement;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const profileTrap = fixture.debugElement.query(By.css('.profile-modal')).injector.get(CdkTrapFocus);
    expect(profileTrap.enabled).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(closeButton);

    const passwordTrigger = fixture.nativeElement.querySelector('.password-dialog-trigger') as HTMLButtonElement;
    passwordTrigger.focus();
    passwordTrigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    component.openPasswordDialog();
    fixture.detectChanges();

    expect(profileTrap.enabled).toBe(false);
    expect(dialog.getAttribute('aria-hidden')).toBe('true');
    expect(dialog.hasAttribute('inert')).toBe(true);
    const passwordDialog = fixture.nativeElement.querySelector('.password-dialog') as HTMLElement;
    expect(fixture.nativeElement.querySelectorAll('.password-dialog')).toHaveLength(1);
    const passwordTrap = fixture.debugElement.query(By.css('.password-dialog')).injector.get(CdkTrapFocus);
    expect(passwordTrap.enabled).toBe(true);
    expect(passwordDialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#currentPassword'));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.password-dialog')).toBeNull();
    expect(profileTrap.enabled).toBe(true);
    expect(dialog.hasAttribute('aria-hidden')).toBe(false);
    expect(dialog.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(passwordTrigger);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();

    expect(document.activeElement).toBe(profileOpener);
  });

  it('renders the authenticated admin institution code from the profile response', () => {
    expect(fixture.nativeElement.textContent).toContain('Institution Access');
    expect(fixture.nativeElement.querySelector('.institution-code-value')?.textContent)
      .toContain('ABCDEFGH');
    expect(fixture.nativeElement.querySelector('[aria-label="Copy institution code"]'))
      .not.toBeNull();
  });

  it('copies the authenticated admin institution code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    await component.copyInstitutionCode();

    expect(writeText).toHaveBeenCalledWith('ABCDEFGH');
    expect(component.copyFeedback).toBe('Institution code copied.');
    expect(component.copyError).toBe('');
  });

  it('handles a missing institution code without rendering a copy action', () => {
    component.profile = {
      ...component.profile!,
      institutionCode: null
    };
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Not available');
    expect(fixture.nativeElement.querySelector('[aria-label="Copy institution code"]'))
      .toBeNull();
  });

  it('does not expose an institution code for unrelated roles', () => {
    component.profile = {
      ...component.profile!,
      role: 'TEACHER',
      institutionCode: 'OTHERORG'
    };
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Institution Access');
    expect(fixture.nativeElement.textContent).not.toContain('OTHERORG');
    expect(fixture.nativeElement.querySelector('[aria-label="Copy institution code"]'))
      .toBeNull();
  });

  it('keeps password management available for Admin profiles', async () => {
    expect(fixture.nativeElement.querySelector('.security-card')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#currentPassword')).toBeNull();
    const trigger = fixture.nativeElement.querySelector('.password-dialog-trigger') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="dialog"][aria-labelledby="password-dialog-title"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#currentPassword')).not.toBeNull();
    component.closePasswordDialog();
    fixture.detectChanges();
  });

  it('keeps password management available for Super Admin profiles', async () => {
    await mountProfileAsRole('SUPER_ADMIN');

    const trigger = fixture.nativeElement.querySelector('.password-dialog-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.password-dialog')).not.toBeNull();
  });

  it('preserves password management for Teacher profiles', async () => {
    await mountProfileAsRole('TEACHER');

    const trigger = fixture.nativeElement.querySelector('.password-dialog-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.password-dialog')).not.toBeNull();
  });

  it('hides and blocks password management for authenticated Student profiles', async () => {
    await mountProfileAsRole('STUDENT');

    expect(fixture.nativeElement.querySelector('.security-card')).toBeNull();
    expect(fixture.nativeElement.querySelector('.password-dialog-trigger')).toBeNull();
    expect(fixture.nativeElement.querySelector('#currentPassword')).toBeNull();
    expect(fixture.nativeElement.querySelector('#newPassword')).toBeNull();
    expect(fixture.nativeElement.querySelector('#confirmPassword')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Update your account password');

    component.openPasswordDialog();
    component.changePassword();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.password-dialog')).toBeNull();
    expect(profileService.changePassword).not.toHaveBeenCalled();
  });

  it('closes the password dialog on Escape, clears fields and restores focus to its trigger', async () => {
    component.currentPassword = 'previous';
    component.newPassword = 'another';
    component.confirmPassword = 'another';
    component.errorMessage = 'Previous error';
    const trigger = await openPasswordDialog();
    expect(component.currentPassword).toBe('');
    expect(component.newPassword).toBe('');
    expect(component.confirmPassword).toBe('');
    expect(component.errorMessage).toBe('');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.passwordDialogOpen).toBe(false);
    expect(component.currentPassword).toBe('');
    expect(component.newPassword).toBe('');
    expect(component.confirmPassword).toBe('');
    expect(document.activeElement).toBe(trigger);
  });

  it('clears password fields and stale errors when Cancel closes the dialog', async () => {
    const trigger = await openPasswordDialog();
    fillPasswordForm('dummy-current-password', 'dummy-new-password', 'dummy-new-password');
    component.errorMessage = 'A previous safe error.';
    fixture.detectChanges();

    const cancel = fixture.nativeElement.querySelector('.password-dialog button[type="button"]') as HTMLButtonElement;
    cancel.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.passwordDialogOpen).toBe(false);
    expect(component.errorMessage).toBe('');
    expect(component.currentPassword).toBe('');
    expect(component.newPassword).toBe('');
    expect(component.confirmPassword).toBe('');
    expect(document.activeElement).toBe(trigger);
  });

  it('lets the institution-code confirmation handle Escape without closing Profile', async () => {
    const profileDialog = fixture.nativeElement.querySelector('.profile-modal') as HTMLElement;
    const profileTrap = fixture.debugElement.query(By.css('.profile-modal')).injector.get(CdkTrapFocus);
    component.institutionCodeDraft = 'JKLMNPQR';
    component.prepareInstitutionCodeUpdate();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(profileTrap.enabled).toBe(false);
    expect(fixture.nativeElement.querySelector('.confirmation-dialog')).not.toBeNull();
    expect(component.institutionCodeConfirmVisible).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.confirmation-dialog')).toBeNull();
    expect(component.institutionCodeConfirmVisible).toBe(false);
    expect(profileDialog.isConnected).toBe(true);
    expect(profileTrap.enabled).toBe(true);
  });

  it('normalizes a valid replacement and requires confirmation before saving', () => {
    profileService.updateInstitutionCode.mockReturnValue(of({
      data: { ...component.profile!, institutionCode: 'JKLMNPQR' }
    }));

    component.institutionCodeDraft = ' jklmnpqr ';
    component.prepareInstitutionCodeUpdate();

    expect(component.institutionCodeDraft).toBe('JKLMNPQR');
    expect(component.institutionCodeConfirmVisible).toBe(true);
    expect(profileService.updateInstitutionCode).not.toHaveBeenCalled();

    component.confirmInstitutionCodeUpdate();

    expect(profileService.updateInstitutionCode).toHaveBeenCalledWith({
      institutionCode: 'JKLMNPQR'
    });
    expect(component.profile?.institutionCode).toBe('JKLMNPQR');
    expect(feedbackService.show).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'success'
    }));
  });

  it('accepts variable-length alphanumeric Institution Codes', () => {
    component.institutionCodeDraft = ' ab12cd34 ';

    component.prepareInstitutionCodeUpdate();

    expect(component.institutionCodeDraft).toBe('AB12CD34');
    expect(component.institutionCodeConfirmVisible).toBe(true);
  });

  it('rejects an institution code outside the generator alphabet', () => {
    component.institutionCodeDraft = 'ABC!';

    component.prepareInstitutionCodeUpdate();

    expect(component.institutionCodeConfirmVisible).toBe(false);
    expect(component.institutionCodeError).toContain('4–32');
    expect(profileService.updateInstitutionCode).not.toHaveBeenCalled();
  });

  it('shows one global success toast and clears all password fields', async () => {
    profileService.changePassword.mockReturnValue(of({ message: 'ignored' }));
    const trigger = await openPasswordDialog();
    fillPasswordForm('current-value', 'new-value', 'new-value');
    await submitPasswordForm();

    expect(profileService.changePassword).toHaveBeenCalledWith({
      currentPassword: 'current-value',
      newPassword: 'new-value'
    });
    expect(feedbackService.show).toHaveBeenCalledTimes(1);
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success',
      message: 'Password changed successfully.'
    });
    expect(component.currentPassword).toBe('');
    expect(component.newPassword).toBe('');
    expect(component.confirmPassword).toBe('');
    expect(component.passwordDialogOpen).toBe(false);
    expect(fixture.nativeElement.querySelector('.password-dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(fixture.nativeElement.querySelector('.success-message')).toBeNull();
    expect(JSON.stringify(feedbackService.show.mock.calls)).not.toContain('current-value');
    expect(JSON.stringify(feedbackService.show.mock.calls)).not.toContain('new-value');
  });

  it('keeps password API failures inline, safe and retryable without a failure toast', async () => {
    profileService.changePassword
      .mockReturnValueOnce(throwError(() => ({
      status: 400,
      error: { message: 'sensitive server detail' }
      })))
      .mockReturnValueOnce(of({ message: 'ignored' }));
    await openPasswordDialog();
    fillPasswordForm('dummy-current-password', 'dummy-new-password', 'dummy-new-password');
    await submitPasswordForm();

    expect(component.errorMessage).toBe('Failed to change password.');
    expect(component.currentPassword).toBe('');
    expect(component.newPassword).toBe('');
    expect(component.confirmPassword).toBe('');
    expect(component.saving).toBe(false);
    expect(component.passwordDialogOpen).toBe(true);
    expect(feedbackService.show).not.toHaveBeenCalled();
    const passwordDialog = fixture.nativeElement.querySelector('.password-dialog') as HTMLElement;
    expect(passwordDialog.querySelector('app-inline-feedback')).not.toBeNull();
    expect(passwordDialog.textContent).not.toContain('sensitive server detail');
    expect(passwordDialog.textContent).not.toContain('dummy-current-password');
    expect(passwordDialog.textContent).not.toContain('dummy-new-password');
    expect(component.errorMessage).not.toContain('sensitive server detail');
    expect((passwordDialog.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(false);

    fillPasswordForm('retry-current-password', 'retry-new-password', 'retry-new-password');
    await submitPasswordForm();
    expect(profileService.changePassword).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('.password-dialog')).toBeNull();
    expect(feedbackService.show).toHaveBeenCalledTimes(1);
  });

  it('preserves required current password, matching confirmation and minimum length validation', async () => {
    await openPasswordDialog();

    component.currentPassword = '';
    component.newPassword = 'new-value';
    component.confirmPassword = 'new-value';
    component.changePassword();
    expect(component.errorMessage).toBe('Please enter your current and new password.');

    component.currentPassword = 'current-value';
    component.confirmPassword = 'different';
    component.changePassword();
    expect(component.errorMessage).toBe('New password and confirm password do not match.');

    component.newPassword = 'short';
    component.confirmPassword = 'short';
    component.changePassword();

    expect(component.errorMessage).toBe('New password must be at least 6 characters.');

    expect(profileService.changePassword).not.toHaveBeenCalled();
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('prevents duplicate password submissions while saving', async () => {
    const pending = new Subject<void>();
    profileService.changePassword.mockReturnValue(pending.asObservable());
    await openPasswordDialog();
    fillPasswordForm('current-value', 'new-value', 'new-value');
    component.changePassword();
    component.changePassword();

    expect(profileService.changePassword).toHaveBeenCalledTimes(1);
    expect(component.saving).toBe(true);
    pending.complete();
  });
});
