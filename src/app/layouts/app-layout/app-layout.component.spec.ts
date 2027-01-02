import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, NEVER, of, Subject, throwError } from 'rxjs';

import { AuthStateService } from '../../core/auth/auth-state.service';
import { PermissionLoadState, PermissionService } from '../../core/auth/permission.service';
import { TokenService } from '../../core/auth/token.service';
import { GlobalSearchService } from '../../core/services/global-search.service';
import { NotificationService } from '../../core/services/notification.service';
import { ProfileService } from '../../core/services/profile.service';
import { StudentOverviewWizardStateService } from '../../core/services/student-overview-wizard-state.service';
import { InstitutionDataExportApiService } from '../../features/institution-data-export/services/institution-data-export-api.service';
import { AppLayoutComponent } from './app-layout.component';
import { environment } from '../../../environments/environment';

describe('AppLayoutComponent teacher navigation', () => {
  let fixture: ComponentFixture<AppLayoutComponent>;
  let permissionService: {
    loadState: PermissionLoadState;
    state$: ReturnType<BehaviorSubject<PermissionLoadState>['asObservable']>;
    loadMyPermissions: ReturnType<typeof vi.fn>;
    hasPermission: ReturnType<typeof vi.fn>;
  };
  let permissionState: BehaviorSubject<PermissionLoadState>;
  let pendingExportCounts: BehaviorSubject<number | null>;
  let grantedPermissions: Set<string>;
  let profileService: { getMyProfile: ReturnType<typeof vi.fn> };

  const labels = (): string[] =>
    Array.from(fixture.nativeElement.querySelectorAll('.nav-label'))
      .map(element => (element as Element).textContent?.trim() ?? '');

  const createLayout = async (
    state: PermissionLoadState,
    permissions: string[],
    request$ = of({ success: true, message: 'ok', data: permissions }),
    role: 'TEACHER' | 'ADMIN' | 'SUPER_ADMIN' = 'TEACHER',
    adminCapabilities$ = of({
      success: true,
      message: 'ok',
      data: { formatSelectionEnabled: false, generationEnabled: false }
    }),
    notificationPanelOpen = false
  ): Promise<void> => {
    permissionState = new BehaviorSubject(state);
    pendingExportCounts = new BehaviorSubject<number | null>(null);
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
        { provide: InstitutionDataExportApiService, useValue: {
          resetUnreadExportCount: vi.fn(),
          capabilities: vi.fn(() => adminCapabilities$),
          superAdminSummary: vi.fn(() => of({ data: { counts: { PENDING: 4 } } })),
          unreadNotificationCount: vi.fn(() => NEVER),
          notifications: vi.fn(() => of({ data: { content: [
            { id: 31, requestId: 7, status: 'READY', message: 'Your export files are ready.', createdAt: '2026-01-02T00:00:00Z', readAt: null }
          ], unreadCount: 1 } })),
          markNotificationRead: vi.fn(() => of({ data: { count: 0 } })),
          unreadExportCount$: NEVER,
          pendingExportCount$: pendingExportCounts.asObservable()
        } },
        { provide: NotificationService, useValue: {
          getTodayAbsentStudents: vi.fn(() => NEVER),
          getPendingAttendance: vi.fn(() => NEVER),
          getPendingLeaveRequests: vi.fn(() => NEVER)
        } },
        { provide: GlobalSearchService, useValue: {} }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(AppLayoutComponent);
    fixture.componentInstance.notificationOpen = notificationPanelOpen;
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

  it('renders semantic sidebar symbols and keeps quick actions outside the scrolling navigation', async () => {
    await createLayout('loaded', [], of({ success: true, message: 'ok', data: [] }), 'ADMIN');

    const navigation = fixture.nativeElement.querySelector('.sidebar-nav') as HTMLElement;
    const dashboardLink = navigation.querySelector('a[href="/admin/dashboard"]') as HTMLAnchorElement;
    const quickActions = fixture.nativeElement.querySelector('.quick-actions') as HTMLElement;
    const definedSymbols = new Set(
      Array.from(fixture.nativeElement.querySelectorAll('symbol[id]'))
        .map(symbol => (symbol as SVGSymbolElement).id)
    );
    const referencedSymbols = Array.from(fixture.nativeElement.querySelectorAll('use[href^="#sidebar-icon-"]'))
      .map(symbol => (symbol as SVGUseElement).getAttribute('href')?.slice(1));

    expect(dashboardLink.querySelector('use')?.getAttribute('href')).toBe('#sidebar-icon-dashboard');
    expect(referencedSymbols.every(symbolId => symbolId && definedSymbols.has(symbolId))).toBe(true);
    expect([
      'school', 'receipt', 'bank', 'credit-card', 'clock', 'check-circle', 'x-circle',
      'user', 'graduation-cap', 'shield-check', 'mail', 'phone', 'phone-call', 'map-pin', 'copy'
    ].every(icon =>
      definedSymbols.has(`sidebar-icon-${icon}`)
    )).toBe(true);
    expect(quickActions).not.toBeNull();
    expect(navigation.contains(quickActions)).toBe(false);
    expect(quickActions.getAttribute('aria-labelledby')).toBe('quick-actions-title');
  });

  it('shows the server-derived pending export count in the Super Admin sidebar', async () => {
    await createLayout('loaded', [], of({ success: true, message: 'ok', data: [] }), 'SUPER_ADMIN');
    const exportLink = fixture.nativeElement.querySelector('a[href="/super-admin/institution-data-exports"]') as HTMLAnchorElement;
    expect(exportLink).not.toBeNull();
    expect(exportLink.querySelector('.nav-badge')?.textContent?.trim()).toBe('4');
    expect(exportLink.getAttribute('aria-label')).toBeNull();
    expect(exportLink.querySelector('.nav-badge')?.getAttribute('aria-label')).toContain('4 pending export requests');
  });

  it('shows the Admin export route when the overall service is available and both subfeatures are disabled', async () => {
    await createLayout('loaded', [], of({ success: true, message: 'ok', data: [] }), 'ADMIN');
    expect(fixture.nativeElement.querySelector('a[href="/admin/institution-data-exports"]')).not.toBeNull();
  });

  it('keeps the Admin export route hidden when capabilities returns 404 and skips export notifications', async () => {
    const previousVisibility = environment.showUnavailableInstitutionDataExport;
    environment.showUnavailableInstitutionDataExport = false;
    try {
      await createLayout(
        'loaded', [], of({ success: true, message: 'ok', data: [] }), 'ADMIN',
        throwError(() => ({ status: 404 }))
      );
    } finally {
      environment.showUnavailableInstitutionDataExport = previousVisibility;
    }
    const exportApi = TestBed.inject(InstitutionDataExportApiService) as unknown as {
      unreadNotificationCount: ReturnType<typeof vi.fn>;
      notifications: ReturnType<typeof vi.fn>;
    };

    expect(fixture.nativeElement.querySelector('a[href="/admin/institution-data-exports"]')).toBeNull();
    expect(exportApi.unreadNotificationCount).not.toHaveBeenCalled();
    expect(exportApi.notifications).not.toHaveBeenCalled();
  });

  it('shows a disabled unavailable export entry only when the explicit local visibility flag is enabled', async () => {
    const previousVisibility = environment.showUnavailableInstitutionDataExport;
    environment.showUnavailableInstitutionDataExport = true;
    try {
      await createLayout(
        'loaded', [], of({ success: true, message: 'ok', data: [] }), 'ADMIN',
        throwError(() => ({ status: 404 })), true
      );
    } finally {
      environment.showUnavailableInstitutionDataExport = previousVisibility;
    }

    const component = fixture.componentInstance;
    const exportApi = TestBed.inject(InstitutionDataExportApiService) as unknown as {
      unreadNotificationCount: ReturnType<typeof vi.fn>;
      notifications: ReturnType<typeof vi.fn>;
    };
    const exportLink = fixture.nativeElement.querySelector('a[href="/admin/institution-data-exports"]') as HTMLAnchorElement;
    const exportTab = fixture.nativeElement.querySelector('.export-tab') as HTMLButtonElement;

    expect(exportLink).not.toBeNull();
    expect(component.adminExportAvailability).toBe('unavailable');
    expect(exportTab).not.toBeNull();
    expect(exportTab.disabled).toBe(true);
    expect(exportTab.textContent).toContain('Unavailable');
    component.setNotificationTab('exports');
    expect(component.activeNotificationTab).toBe('absent');
    expect(exportApi.unreadNotificationCount).not.toHaveBeenCalled();
    expect(exportApi.notifications).not.toHaveBeenCalled();
  });

  it('does not call export notification endpoints before capabilities are confirmed', async () => {
    const capabilities = new Subject<{
      success: boolean;
      message: string;
      data: { formatSelectionEnabled: boolean; generationEnabled: boolean };
    }>();
    await createLayout(
      'loaded', [], of({ success: true, message: 'ok', data: [] }), 'ADMIN', capabilities.asObservable()
    );
    const component = fixture.componentInstance;
    const exportApi = TestBed.inject(InstitutionDataExportApiService) as unknown as {
      unreadNotificationCount: ReturnType<typeof vi.fn>;
      notifications: ReturnType<typeof vi.fn>;
    };

    expect(component.adminExportAvailability).toBe('unknown');
    component.setNotificationTab('exports');
    component.toggleNotifications();
    expect(exportApi.unreadNotificationCount).not.toHaveBeenCalled();
    expect(exportApi.notifications).not.toHaveBeenCalled();

    capabilities.next({
      success: true,
      message: 'ok',
      data: { formatSelectionEnabled: false, generationEnabled: false }
    });
    expect(exportApi.unreadNotificationCount).toHaveBeenCalledOnce();
    expect(exportApi.notifications).not.toHaveBeenCalled();

    component.setNotificationTab('exports');
    expect(exportApi.notifications).toHaveBeenCalledOnce();
    component.setNotificationTab('exports');
    expect(exportApi.notifications).toHaveBeenCalledOnce();
  });

  it('keeps transient capability errors unknown and does not call export notification endpoints', async () => {
    await createLayout(
      'loaded', [], of({ success: true, message: 'ok', data: [] }), 'ADMIN',
      throwError(() => ({ status: 503 }))
    );
    const component = fixture.componentInstance;
    const exportApi = TestBed.inject(InstitutionDataExportApiService) as unknown as {
      unreadNotificationCount: ReturnType<typeof vi.fn>;
      notifications: ReturnType<typeof vi.fn>;
    };

    expect(fixture.nativeElement.querySelector('a[href="/admin/institution-data-exports"]')).not.toBeNull();
    expect(component.adminExportAvailability).toBe('unknown');
    component.toggleNotifications();
    expect(exportApi.unreadNotificationCount).not.toHaveBeenCalled();
    expect(exportApi.notifications).not.toHaveBeenCalled();
  });

  it('refreshes the Super Admin export badge when the window regains focus', async () => {
    await createLayout('loaded', [], of({ success: true, message: 'ok', data: [] }), 'SUPER_ADMIN');
    const exportApi = TestBed.inject(InstitutionDataExportApiService) as unknown as { superAdminSummary: ReturnType<typeof vi.fn> };
    const initialCalls = exportApi.superAdminSummary.mock.calls.length;
    fixture.componentInstance.onWindowFocus();
    expect(exportApi.superAdminSummary).toHaveBeenCalledTimes(initialCalls + 1);
  });

  it('shows Admin export updates in the bell, marks them read and opens the linked request', async () => {
    await createLayout('loaded', [], of({ success: true, message: 'ok', data: [] }), 'ADMIN');
    const component = fixture.componentInstance;
    const exportApi = TestBed.inject(InstitutionDataExportApiService) as unknown as {
      notifications: ReturnType<typeof vi.fn>;
      markNotificationRead: ReturnType<typeof vi.fn>;
    };
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    component.toggleNotifications();
    component.setNotificationTab('exports');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Your export files are ready.');
    expect(component.unreadExportNotificationCount).toBe(1);
    expect(exportApi.notifications).toHaveBeenCalledOnce();
    const notification = component.exportNotifications[0];
    component.openInstitutionExportNotification(notification);
    fixture.detectChanges();

    expect(exportApi.notifications).toHaveBeenCalledWith(0, 10);
    expect(exportApi.markNotificationRead).toHaveBeenCalledWith(31);
    expect(notification.readAt).not.toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/admin/institution-data-exports'], { queryParams: { requestId: 7 } });
  });

  it('shows a sanitized mark-read error and keeps the Admin notification open for retry', async () => {
    await createLayout('loaded', [], of({ success: true, message: 'ok', data: [] }), 'ADMIN');
    const component = fixture.componentInstance;
    const exportApi = TestBed.inject(InstitutionDataExportApiService) as unknown as {
      markNotificationRead: ReturnType<typeof vi.fn>;
    };
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    exportApi.markNotificationRead.mockReturnValue(throwError(() => new Error('private notification detail')));

    component.toggleNotifications();
    component.setNotificationTab('exports');
    component.openInstitutionExportNotification(component.exportNotifications[0]);
    fixture.detectChanges();

    expect(component.notificationOpen).toBe(true);
    expect(component.exportNotificationError).toContain('Unable to update this notification');
    expect(component.exportNotificationError).not.toContain('private notification detail');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('hides a zero-count badge and caps its visible number while preserving the accessible total', async () => {
    await createLayout('loaded', [], of({ success: true, message: 'ok', data: [] }), 'SUPER_ADMIN');
    pendingExportCounts.next(0);
    fixture.detectChanges();
    let badge = fixture.nativeElement.querySelector('.nav-badge') as HTMLElement;
    expect(badge).toBeNull();
    pendingExportCounts.next(101);
    fixture.detectChanges();
    badge = fixture.nativeElement.querySelector('.nav-badge') as HTMLElement;
    expect(badge.textContent.trim()).toBe('99+');
    expect(badge.getAttribute('aria-label')).toBe('101 pending export requests');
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
