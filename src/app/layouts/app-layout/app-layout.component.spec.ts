import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, NEVER, of, throwError } from 'rxjs';

import { AuthStateService } from '../../core/auth/auth-state.service';
import { PermissionLoadState, PermissionService } from '../../core/auth/permission.service';
import { TokenService } from '../../core/auth/token.service';
import { GlobalSearchService } from '../../core/services/global-search.service';
import { NotificationService } from '../../core/services/notification.service';
import { ProfileService } from '../../core/services/profile.service';
import { StudentOverviewWizardStateService } from '../../core/services/student-overview-wizard-state.service';
import { AppLayoutComponent } from './app-layout.component';

describe('AppLayoutComponent teacher navigation', () => {
  let fixture: ComponentFixture<AppLayoutComponent>;
  let permissionService: {
    loadState: PermissionLoadState;
    state$: ReturnType<BehaviorSubject<PermissionLoadState>['asObservable']>;
    loadMyPermissions: ReturnType<typeof vi.fn>;
    hasPermission: ReturnType<typeof vi.fn>;
  };
  let permissionState: BehaviorSubject<PermissionLoadState>;
  let grantedPermissions: Set<string>;
  let profileService: { getMyProfile: ReturnType<typeof vi.fn> };

  const labels = (): string[] =>
    Array.from(fixture.nativeElement.querySelectorAll('.nav-label'))
      .map(element => (element as Element).textContent?.trim() ?? '');

  const createLayout = async (
    state: PermissionLoadState,
    permissions: string[],
    request$ = of({ success: true, message: 'ok', data: permissions }),
    role: 'TEACHER' | 'ADMIN' = 'TEACHER'
  ): Promise<void> => {
    permissionState = new BehaviorSubject(state);
    grantedPermissions = new Set(permissions);
    permissionService = {
      loadState: state,
      state$: permissionState.asObservable(),
      loadMyPermissions: vi.fn(() => request$),
      hasPermission: vi.fn((permission: string) => grantedPermissions.has(permission))
    };
    profileService = {
      getMyProfile: vi.fn(() => of({
        success: true,
        message: 'ok',
        errors: null,
        data: {
          id: 11,
          firstName: 'Tara',
          lastName: 'Shah',
          email: 'tara@example.com',
          institutionCode: null,
          role: 'TEACHER',
          isActive: true,
          phone: null,
          rollNumber: null,
          teacherNumber: 'T-11',
          enrollmentNumber: null,
          academicYear: null,
          className: null,
          section: null
        }
      }))
    };

    await TestBed.configureTestingModule({
      imports: [AppLayoutComponent],
      providers: [
        provideRouter([]),
        { provide: TokenService, useValue: {
          getRole: vi.fn(() => role),
          getIdentitySubject: vi.fn(() => 'tara@example.com')
        } },
        { provide: AuthStateService, useValue: { logout: vi.fn(() => of(undefined)) } },
        { provide: PermissionService, useValue: permissionService },
        { provide: StudentOverviewWizardStateService, useValue: { isRequiredFor: vi.fn(() => false) } },
        { provide: ProfileService, useValue: profileService },
        { provide: NotificationService, useValue: {
          getTodayAbsentStudents: vi.fn(() => NEVER),
          getPendingAttendance: vi.fn(() => NEVER),
          getPendingLeaveRequests: vi.fn(() => NEVER)
        } },
        { provide: GlobalSearchService, useValue: {} }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(AppLayoutComponent);
    fixture.detectChanges();
  };

  it('keeps role-level links visible while restricted permissions are loading', async () => {
    await createLayout('loading', [], new BehaviorSubject({
      success: true,
      message: 'pending',
      data: []
    }).asObservable());

    expect(labels()).toEqual([
      'Dashboard',
      'Leave Management'
    ]);
  });

  it('renders only the restricted links granted by the loaded permission set', async () => {
    await createLayout('loaded', ['EXAM_VIEW', 'STUDENT_VIEW_NAME']);

    expect(labels()).toEqual([
      'Dashboard',
      'Exams & Marks',
      'Students',
      'Leave Management'
    ]);
  });

  it('renders all five confirmed restricted links when all permissions are loaded', async () => {
    await createLayout('loaded', [
      'EXAM_VIEW',
      'ASSIGNMENT_VIEW',
      'STUDENT_VIEW_NAME',
      'ATTENDANCE_VIEW',
      'LEAVE_STUDENT_VIEW'
    ]);

    expect(labels()).toEqual([
      'Dashboard',
      'Exams & Marks',
      'My Assignments',
      'Students',
      'Attendance',
      'Leave Management',
      'Student Leave Reviews'
    ]);
  });

  it('hides restricted links after failure and can render them after a verified retry', async () => {
    await createLayout('failed', [
      'EXAM_VIEW',
      'STUDENT_VIEW_NAME',
      'ATTENDANCE_VIEW',
      'LEAVE_STUDENT_VIEW'
    ], throwError(() => new Error('permission request failed')));

    expect(labels()).toEqual([
      'Dashboard',
      'Leave Management'
    ]);

    grantedPermissions = new Set(['ATTENDANCE_VIEW']);
    permissionService.loadState = 'loaded';
    permissionState.next('loaded');
    fixture.detectChanges();

    expect(labels()).toContain('Attendance');
    expect(labels()).not.toContain('Exams & Marks');
  });

  it('shows the authenticated profile name and keeps the role separate', async () => {
    await createLayout('loaded', ['STUDENT_VIEW_NAME']);

    expect(fixture.nativeElement.querySelector('.user-info strong')?.textContent.trim())
      .toBe('Tara Shah');
    expect(fixture.nativeElement.querySelector('.user-info span')?.textContent.trim())
      .toBe('Teacher');
    expect(profileService.getMyProfile).toHaveBeenCalledTimes(1);
  });

  it('hides the closed mobile sidebar from focus and restores focus around the drawer', async () => {
    await createLayout('loaded', ['STUDENT_VIEW_NAME']);
    const originalWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();

    const sidebar = fixture.nativeElement.querySelector('.sidebar') as HTMLElement;
    const menuButton = fixture.nativeElement.querySelector('.menu-button') as HTMLButtonElement;
    expect(sidebar.hasAttribute('inert')).toBe(true);
    expect(sidebar.getAttribute('aria-hidden')).toBe('true');
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');

    menuButton.click();
    fixture.detectChanges();
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(sidebar.hasAttribute('inert')).toBe(false);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(sidebar.querySelector('.nav-item'));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(sidebar.hasAttribute('inert')).toBe(true);
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menuButton);

    if (originalWidth) {
      Object.defineProperty(window, 'innerWidth', originalWidth);
    } else {
      Reflect.deleteProperty(window, 'innerWidth');
    }
    window.dispatchEvent(new Event('resize'));
  });

  it('connects the notification trigger and closes the dropdown on Escape', async () => {
    await createLayout('loaded', [], undefined, 'ADMIN');
    const trigger = fixture.nativeElement.querySelector('#notifications-trigger') as HTMLButtonElement;
    expect(trigger.getAttribute('aria-controls')).toBe('admin-notifications');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.nativeElement.querySelector('#admin-notifications')).not.toBeNull();

    trigger.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    await new Promise<void>(resolve => queueMicrotask(resolve));

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(fixture.nativeElement.querySelector('#admin-notifications')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
