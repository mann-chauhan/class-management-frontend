import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { ActionFeedbackService } from '../../../core/services/action-feedback.service';
import { ProfileService } from '../../../core/services/profile.service';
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

  beforeEach(async () => {
    profileService = {
      getMyProfile: vi.fn().mockReturnValue(of({ data: {
        firstName: 'Test',
        lastName: 'User',
        email: 'test@example.com',
        role: 'ADMIN',
        isActive: true,
        institutionCode: 'ABCDEFGH'
      }})),
      changePassword: vi.fn()
      ,updateInstitutionCode: vi.fn()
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

    fixture = TestBed.createComponent(ProfileComponent);
    component = fixture.componentInstance;
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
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
    fixture.destroy();
    const opener = document.createElement('button');
    opener.textContent = 'Open profile';
    document.body.appendChild(opener);
    opener.focus();

    fixture = TestBed.createComponent(ProfileComponent);
    component = fixture.componentInstance;
    component.closeProfile.subscribe(() => fixture.destroy());
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise<void>(resolve => queueMicrotask(resolve));

    const closeButton = fixture.nativeElement.querySelector('.close-button') as HTMLButtonElement;
    const dialog = fixture.nativeElement.querySelector('.profile-modal') as HTMLElement;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.hasAttribute('cdkTrapFocus')).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(closeButton);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();

    expect(document.activeElement).toBe(opener);
    opener.remove();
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

  it('hides password management for students while retaining it for staff', () => {
    expect(fixture.nativeElement.querySelector('.security-card')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#currentPassword')).not.toBeNull();

    component.profile = {
      ...component.profile!,
      role: 'STUDENT',
      institutionCode: null
    };
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.security-card')).toBeNull();
    expect(fixture.nativeElement.querySelector('#currentPassword')).toBeNull();
    expect(fixture.nativeElement.querySelector('#newPassword')).toBeNull();
    expect(fixture.nativeElement.querySelector('#confirmPassword')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Update your account password');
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

  it('shows one global success toast and clears all password fields', () => {
    profileService.changePassword.mockReturnValue(of({ message: 'ignored' }));
    component.currentPassword = 'current-value';
    component.newPassword = 'new-value';
    component.confirmPassword = 'new-value';

    component.changePassword();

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
    expect(fixture.nativeElement.querySelector('.success-message')).toBeNull();
    expect(JSON.stringify(feedbackService.show.mock.calls)).not.toContain('current-value');
    expect(JSON.stringify(feedbackService.show.mock.calls)).not.toContain('new-value');
  });

  it('keeps password API failures inline without showing a toast', () => {
    profileService.changePassword.mockReturnValue(throwError(() => ({
      status: 400,
      error: { message: 'sensitive server detail' }
    })));
    component.currentPassword = 'current-value';
    component.newPassword = 'new-value';
    component.confirmPassword = 'new-value';

    component.changePassword();
    fixture.detectChanges();

    expect(component.errorMessage).toBe('Failed to change password.');
    expect(feedbackService.show).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).not.toBeNull();
    expect(component.errorMessage).not.toContain('sensitive server detail');
  });

  it('rejects validation failures without calling the API', () => {
    component.currentPassword = 'current-value';
    component.newPassword = 'short';
    component.confirmPassword = 'different';

    component.changePassword();

    expect(profileService.changePassword).not.toHaveBeenCalled();
    expect(feedbackService.show).not.toHaveBeenCalled();
    expect(component.errorMessage).toBe('New password and confirm password do not match.');
  });

  it('prevents duplicate password submissions while saving', () => {
    const pending = new Subject<void>();
    profileService.changePassword.mockReturnValue(pending.asObservable());
    component.currentPassword = 'current-value';
    component.newPassword = 'new-value';
    component.confirmPassword = 'new-value';

    component.changePassword();
    component.changePassword();

    expect(profileService.changePassword).toHaveBeenCalledTimes(1);
    expect(component.saving).toBe(true);
    pending.complete();
  });
});
