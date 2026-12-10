import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NEVER, Subject, of, throwError } from 'rxjs';

import { StudentLoginAccessManagementComponent } from './student-login-access-management';
import { StudentService } from '../services/student.service';
import { StudentLoginAccessService } from '../student-login-access/services/student-login-access.service';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { Profile, ProfileService } from '../../../../core/services/profile.service';
import { TokenService } from '../../../../core/auth/token.service';

describe('StudentLoginAccessManagementComponent', () => {
  let fixture: ComponentFixture<StudentLoginAccessManagementComponent>;
  let component: StudentLoginAccessManagementComponent;
  let studentService: { getStudents: ReturnType<typeof vi.fn> };
  let loginAccessService: {
    getStatus: ReturnType<typeof vi.fn>;
    reauthenticate: ReturnType<typeof vi.fn>;
    revealSecretCode: ReturnType<typeof vi.fn>;
    regenerateSecretCode: ReturnType<typeof vi.fn>;
    convertToQuickAccess: ReturnType<typeof vi.fn>;
  };
  let profileService: {
    getMyProfile: ReturnType<typeof vi.fn>;
    updateInstitutionCode: ReturnType<typeof vi.fn>;
  };
  let feedbackService: { show: ReturnType<typeof vi.fn> };
  let tokenService: { getRole: ReturnType<typeof vi.fn> };
  let originalClipboard: PropertyDescriptor | undefined;

  const student = {
    id: 7,
    name: 'PIN Student',
    rollNumber: 'R-7',
    email: null,
    phone: null,
    alternatePhone: null,
    address: null,
    isActive: true,
    loginMethod: 'PIN' as const,
    academicYearId: 1,
    academicYearName: '2026',
    classId: 2,
    className: 'A',
    sectionId: 3,
    sectionName: 'Blue',
    schoolId: null,
    schoolName: null,
    gender: null,
    branchId: null,
    branchName: null,
    boardMediumId: null,
    boardMediumName: null
  };

  const activeStatus = {
    studentId: 7,
    loginMethod: 'PIN' as const,
    quickAccessFeatureEnabled: true,
    eligible: true,
    credentialStatus: 'ACTIVE' as const,
    credentialVersion: 1,
    createdAt: null,
    updatedAt: null,
    revokedAt: null
  };

  const adminProfile: Profile = {
    id: 9,
    firstName: 'Admin',
    lastName: 'User',
    email: 'admin@example.com',
    institutionCode: 'ABCDEFGH',
    role: 'ADMIN',
    isActive: true,
    phone: null,
    rollNumber: null,
    teacherNumber: null,
    enrollmentNumber: null,
    academicYear: null,
    className: null,
    section: null
  };

  beforeEach(async () => {
    studentService = {
      getStudents: vi.fn().mockReturnValue(of({
        data: {
          content: [student],
          totalElements: 1,
          totalPages: 1,
          size: 20,
          number: 0
        }
      }))
    };
    loginAccessService = {
      getStatus: vi.fn().mockReturnValue(of(activeStatus)),
      reauthenticate: vi.fn(),
      revealSecretCode: vi.fn(),
      regenerateSecretCode: vi.fn(),
      convertToQuickAccess: vi.fn()
    };
    profileService = {
      getMyProfile: vi.fn().mockReturnValue(of({ data: adminProfile })),
      updateInstitutionCode: vi.fn()
    };
    feedbackService = { show: vi.fn() };
    tokenService = { getRole: vi.fn().mockReturnValue('ADMIN') };

    await TestBed.configureTestingModule({
      imports: [StudentLoginAccessManagementComponent],
      providers: [
        { provide: StudentService, useValue: studentService },
        { provide: StudentLoginAccessService, useValue: loginAccessService },
        { provide: ProfileService, useValue: profileService },
        { provide: ActionFeedbackService, useValue: feedbackService },
        { provide: TokenService, useValue: tokenService }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(StudentLoginAccessManagementComponent);
    component = fixture.componentInstance;
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    fixture.detectChanges();
  });

  afterEach(() => {
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('loads student credentials and masks active codes by default', () => {
    expect(studentService.getStudents).toHaveBeenCalledWith(
      0, 20, '', undefined, undefined, undefined, 'name', 'asc'
    );
    expect(loginAccessService.getStatus).toHaveBeenCalledWith(7);
    expect(fixture.nativeElement.textContent).toContain('••••••');
    expect(fixture.nativeElement.textContent).not.toContain('001284');
  });

  it('renders the Academic breadcrumb, result count, status badge and accessible reveal control', () => {
    expect(fixture.nativeElement.querySelector('.breadcrumb')?.textContent)
      .toContain('Academic Management');
    expect(fixture.nativeElement.querySelector('.table-header')?.textContent)
      .toContain('1 student');
    expect(fixture.nativeElement.querySelector('app-status-badge')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.eye-button')?.getAttribute('aria-label'))
      .toBe('Reveal Security Code for PIN Student');
  });

  it('distinguishes a pending status request from an unavailable status', () => {
    const statusSubject = new Subject<typeof activeStatus>();
    loginAccessService.getStatus.mockReturnValue(statusSubject.asObservable());

    const pendingFixture = TestBed.createComponent(StudentLoginAccessManagementComponent);
    pendingFixture.detectChanges();

    expect(pendingFixture.nativeElement.textContent).toContain('Checking status…');
    expect(pendingFixture.nativeElement.textContent).not.toContain('Unavailable');

    statusSubject.error(new Error('status unavailable'));
    pendingFixture.detectChanges();

    expect(pendingFixture.nativeElement.textContent).toContain('Unavailable');
    pendingFixture.destroy();
  });

  it('shows a retry action when the student list request fails', () => {
    studentService.getStudents.mockReset();
    studentService.getStudents
      .mockReturnValueOnce(throwError(() => new Error('list unavailable')))
      .mockReturnValueOnce(of({
        data: {
          content: [student],
          totalElements: 1,
          totalPages: 1,
          size: 20,
          number: 0
        }
      }));

    const retryFixture = TestBed.createComponent(StudentLoginAccessManagementComponent);
    retryFixture.detectChanges();

    expect(retryFixture.nativeElement.querySelector('.reset-button')?.textContent)
      .toContain('Retry');

    retryFixture.componentInstance.retryLoad();
    retryFixture.detectChanges();

    expect(studentService.getStudents).toHaveBeenCalledTimes(2);
    expect(retryFixture.nativeElement.textContent).toContain('PIN Student');
    retryFixture.destroy();
  });

  it('reveals through the active Admin session and hides the code locally', () => {
    loginAccessService.revealSecretCode.mockReturnValue(of({ secretCode: '001284' }));

    component.beginReveal(component.rows[0]);

    expect(loginAccessService.reauthenticate).not.toHaveBeenCalled();
    expect(loginAccessService.revealSecretCode).toHaveBeenCalledWith(7);
    expect(component.rows[0].secretCode).toBe('001284');

    component.hide(component.rows[0]);
    expect(component.rows[0].secretCode).toBeNull();
  });

  it('copies a displayed Security Code and keeps it only in component state', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });
    loginAccessService.revealSecretCode.mockReturnValue(of({ secretCode: '001284' }));

    component.beginReveal(component.rows[0]);
    await component.copySecretCode(component.rows[0]);

    expect(writeText).toHaveBeenCalledWith('001284');
    expect(component.rows[0].secretCode).toBe('001284');
    expect(feedbackService.show).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'success',
      message: 'Security Code copied.'
    }));
  });

  it('automatically hides a displayed Security Code after thirty seconds', () => {
    vi.useFakeTimers();
    loginAccessService.revealSecretCode.mockReturnValue(of({ secretCode: '001284' }));

    component.beginReveal(component.rows[0]);
    expect(component.rows[0].secretCode).toBe('001284');

    vi.advanceTimersByTime(30_000);

    expect(component.rows[0].secretCode).toBeNull();
  });

  it('regenerates through the active Admin session without opening password reauthentication', () => {
    loginAccessService.regenerateSecretCode.mockReturnValue(of({ secretCode: '001285' }));

    component.beginRegeneration(component.rows[0]);
    expect(component.regenerationConfirmVisible).toBe(true);

    component.confirmRegeneration();

    expect(loginAccessService.reauthenticate).not.toHaveBeenCalled();
    expect(loginAccessService.regenerateSecretCode).toHaveBeenCalledWith(7);
    expect(component.rows[0].secretCode).toBe('001285');
  });

  it('confirms and converts a PASSWORD student through reauthentication', () => {
    const passwordStudent = { ...student, id: 8, name: 'Password Student', loginMethod: 'PASSWORD' as const };
    const passwordStatus = {
      ...activeStatus,
      studentId: 8,
      loginMethod: 'PASSWORD' as const,
      eligible: false,
      credentialStatus: null
    };
    const convertedStatus = {
      ...activeStatus,
      studentId: 8
    };

    fixture.destroy();
    studentService.getStudents.mockReturnValue(of({
      data: {
        content: [passwordStudent],
        totalElements: 1,
        totalPages: 1,
        size: 20,
        number: 0
      }
    }));
    loginAccessService.getStatus.mockReturnValue(of(passwordStatus));
    loginAccessService.reauthenticate.mockReturnValue(of({
      data: {
        proof: 'conversion-proof',
        expiresAt: new Date(Date.now() + 60_000).toISOString()
      }
    }));
    loginAccessService.convertToQuickAccess.mockReturnValue(of(convertedStatus));

    fixture = TestBed.createComponent(StudentLoginAccessManagementComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    component.beginConversion(component.rows[0]);
    expect(component.conversionConfirmVisible).toBe(true);

    component.confirmConversion();
    component.submitReauthentication('admin-password');

    expect(loginAccessService.reauthenticate).toHaveBeenCalledWith(8, {
      password: 'admin-password',
      operation: 'CONVERT_TO_QUICK_ACCESS'
    });
    expect(loginAccessService.convertToQuickAccess)
      .toHaveBeenCalledWith(8, 'conversion-proof');
    expect(component.rows[0].status?.loginMethod).toBe('PIN');
    expect(feedbackService.show).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'success'
    }));
  });

  it('shows unavailable status without enabling reveal', () => {
    loginAccessService.getStatus.mockReturnValue(throwError(() => new Error('status unavailable')));
    fixture = TestBed.createComponent(StudentLoginAccessManagementComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Unavailable');
    expect(component.canReveal(component.rows[0])).toBe(false);
  });

  it('opens and closes the Institution Code popup with the authenticated Admin code', () => {
    component.openInstitutionCodePopup();
    fixture.detectChanges();

    expect(profileService.getMyProfile).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('.institution-code-popup')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.institution-code-value')?.textContent)
      .toContain('ABCDEFGH');
    expect(fixture.nativeElement.textContent).toContain('Institution Code');

    component.closeInstitutionCodePopup();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.institution-code-popup')).toBeNull();
    expect(component.institutionCodeDraft).toBe('');
    expect(component.institutionCodeProfile).toBeNull();
  });

  it('focuses the Institution Code dialog, handles Escape and restores trigger focus', async () => {
    const trigger = fixture.nativeElement.querySelector('.institution-code-button') as HTMLButtonElement;
    trigger.focus();
    trigger.click();
    fixture.detectChanges();
    await Promise.resolve();

    const dialog = fixture.nativeElement.querySelector('.institution-code-popup') as HTMLElement;
    expect(dialog.contains(document.activeElement)).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    await Promise.resolve();

    expect(fixture.nativeElement.querySelector('.institution-code-popup')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('protects an edited Institution Code draft from accidental dismissal', () => {
    component.openInstitutionCodePopup();
    component.institutionCodeDraft = 'JKLMNPQR';

    component.closeInstitutionCodePopup();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.institution-code-popup')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-confirmation-dialog')).not.toBeNull();
    expect(component.institutionCodeDiscardConfirmVisible).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.institution-code-popup')).not.toBeNull();
    expect(component.institutionCodeDiscardConfirmVisible).toBe(false);

    component.closeInstitutionCodePopup();
    fixture.detectChanges();
    expect(component.institutionCodeDiscardConfirmVisible).toBe(true);

    component.confirmDiscardInstitutionCodeChanges();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.institution-code-popup')).toBeNull();
  });

  it('normalizes the preferred code and requires confirmation before replacement', () => {
    component.openInstitutionCodePopup();
    component.institutionCodeDraft = ' jklmnpqr ';

    component.prepareInstitutionCodeUpdate();

    expect(component.institutionCodeDraft).toBe('JKLMNPQR');
    expect(component.institutionCodeConfirmVisible).toBe(true);
    expect(profileService.updateInstitutionCode).not.toHaveBeenCalled();
  });

  it('rejects invalid Institution Code input without calling the API', () => {
    component.openInstitutionCodePopup();
    component.institutionCodeDraft = 'ABC!';

    component.prepareInstitutionCodeUpdate();

    expect(component.institutionCodeConfirmVisible).toBe(false);
    expect(component.institutionCodeError).toContain('4–32');
    expect(profileService.updateInstitutionCode).not.toHaveBeenCalled();
  });

  it('updates and displays the refreshed Institution Code after confirmation', () => {
    component.openInstitutionCodePopup();
    profileService.updateInstitutionCode.mockReturnValue(of({
      data: { ...adminProfile, institutionCode: 'JKLMNPQR' }
    }));
    component.institutionCodeDraft = 'jklmnpqr';
    component.prepareInstitutionCodeUpdate();
    component.confirmInstitutionCodeUpdate();

    expect(profileService.updateInstitutionCode).toHaveBeenCalledWith({
      institutionCode: 'JKLMNPQR'
    });
    expect(component.institutionCodeProfile?.institutionCode).toBe('JKLMNPQR');
    expect(component.institutionCodeDraft).toBe('JKLMNPQR');
    expect(feedbackService.show).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'success'
    }));
  });

  it('reports duplicate-code conflicts without closing the popup', () => {
    component.openInstitutionCodePopup();
    profileService.updateInstitutionCode.mockReturnValue(throwError(() => ({
      status: 409,
      error: { message: 'Institution code is already in use' }
    })));
    component.institutionCodeDraft = 'JKLMNPQR';
    component.prepareInstitutionCodeUpdate();
    component.confirmInstitutionCodeUpdate();

    expect(component.institutionCodeError).toBe('Institution code is already in use');
    expect(component.institutionCodePopupVisible).toBe(true);
    expect(component.institutionCodeSaving).toBe(false);
  });

  it('copies only the saved current Institution Code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });
    component.openInstitutionCodePopup();
    component.institutionCodeDraft = 'JKLMNPQR';

    await component.copyInstitutionCode();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('ABCDEFGH');
    expect(component.institutionCodeCopyFeedback).toBe('Institution code copied.');
    expect(fixture.nativeElement.querySelector('.code-action-row .copy-feedback')?.textContent)
      .toContain('copied');
  });

  it('keeps the Save action busy and disabled while the update is pending', () => {
    profileService.updateInstitutionCode.mockReturnValue(NEVER);
    component.openInstitutionCodePopup();
    component.institutionCodeDraft = 'JKLMNPQR';
    component.prepareInstitutionCodeUpdate();
    component.confirmInstitutionCodeUpdate();
    fixture.detectChanges();

    const saveButton = fixture.nativeElement.querySelector(
      '.institution-code-popup-footer button[type="submit"]'
    ) as HTMLButtonElement;
    expect(component.institutionCodeSaving).toBe(true);
    expect(saveButton.disabled).toBe(true);
    expect(saveButton.getAttribute('aria-busy')).toBe('true');
  });

  it('keeps table content scrollable and modal actions grouped for narrow layouts', () => {
    expect(fixture.nativeElement.querySelector('.table-scroll')).not.toBeNull();

    component.openInstitutionCodePopup();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.institution-code-popup-footer'))
      .not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.institution-code-popup-footer button').length)
      .toBe(2);
  });

  it('does not render the Institution Code control for an unrelated role', () => {
    tokenService.getRole.mockReturnValue('TEACHER');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.institution-code-button')).toBeNull();
    component.openInstitutionCodePopup();
    expect(profileService.getMyProfile).not.toHaveBeenCalled();
  });
});
