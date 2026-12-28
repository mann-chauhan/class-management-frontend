
import {
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet
} from '@angular/router';

import { finalize, interval, Subscription } from 'rxjs';

import { ProfileComponent } from '../../features/profile/profile/profile';

import { TokenService } from '../../core/auth/token.service';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { PermissionService } from '../../core/auth/permission.service';

import {
  NAVIGATION_CONFIG,
  NavigationSection
} from '../../core/navigation/navigation.config';

import { GlobalSearchComponent } from '../../shared/components/global-search/global-search.component';
import { StudentOverviewWizardComponent } from '../../features/student/overview-wizard/student-overview-wizard.component';
import { StudentOverviewWizardStateService } from '../../core/services/student-overview-wizard-state.service';

import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  NgZone,
  OnDestroy,
  ViewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import {
  AbsentStudentNotification,
  PendingAttendanceNotification,
  PendingLeaveNotification
} from '../../core/models/notification.model';

import {
  NotificationService
} from '../../core/services/notification.service';
import { ProfileService } from '../../core/services/profile.service';
import { InstitutionDataExportApiService } from '../../features/institution-data-export/services/institution-data-export-api.service';
import type { InstitutionDataExportNotification } from '../../features/institution-data-export/models/institution-data-export.model';
import { environment } from '../../../environments/environment';



@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    ProfileComponent,
    GlobalSearchComponent,
    StudentOverviewWizardComponent
  ],
  templateUrl: './app-layout.component.html',
  styleUrl: './app-layout.component.scss'
})
export class AppLayoutComponent implements OnDestroy {

  @ViewChild('sidebar') private sidebarElement?: ElementRef<HTMLElement>;
  @ViewChild('menuButton') private menuButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('notificationButton') private notificationButton?: ElementRef<HTMLButtonElement>;

  sidebarOpen = false;
  isMobileLayout = typeof window !== 'undefined' && window.innerWidth <= 900;
  profileOpen = false;

  userName = 'User';
  userRole = 'User';
  userInitial = 'U';
  private notificationPollingSubscription?: Subscription;
  private permissionStateSubscription?: Subscription;
  private exportSummaryPollingSubscription?: Subscription;
  private exportFeatureAvailable = false;
  adminExportAvailability: 'unknown' | 'available' | 'unavailable' = 'unknown';
  readonly showUnavailableInstitutionDataExport = environment.showUnavailableInstitutionDataExport;
  private pendingExportCount = 0;
  private exportSummaryRefreshInFlight = false;
  private exportUnreadRefreshInFlight = false;
  private sessionClosed = false;
  unreadExportNotificationCount = 0;
  exportNotifications: InstitutionDataExportNotification[] = [];
  exportNotificationLoading = false;
  exportNotificationError = '';
  markingExportNotificationId: number | null = null;
  private exportNotificationsRefreshInFlight = false;

private readonly notificationPollingInterval = 30_000;

  navigationSections: NavigationSection[] = [];
  
    // =====================================================
  // ADMIN NOTIFICATIONS
  // =====================================================

  absentNotifications: AbsentStudentNotification[] = [];
  absentNotificationLoading = false;
  absentNotificationError = '';

  pendingAttendanceNotifications: PendingAttendanceNotification[] = [];
  pendingAttendanceNotificationLoading = false;
  pendingAttendanceNotificationError = '';
  pendingLeaveNotifications: PendingLeaveNotification[] = [];
  pendingLeaveCount = 0;
  leaveNotificationLoading = false;
  leaveNotificationError = '';

  notificationCount = 0;

  notificationLoading = false;

  notificationError = '';

  activeNotificationTab: 'absent' | 'pending' | 'leave' | 'exports' = 'absent';

  notificationOpen = false;
  showStudentOverviewWizard = false;

 constructor(
  private readonly tokenService: TokenService,
  private readonly router: Router,
  private readonly authStateService: AuthStateService,
  private readonly permissionService: PermissionService,
  private readonly studentOverviewWizardState: StudentOverviewWizardStateService,
  private readonly notificationService: NotificationService,
  private readonly profileService: ProfileService,
  private readonly institutionDataExportApi: InstitutionDataExportApiService,
  private readonly destroyRef: DestroyRef,
  private readonly ngZone: NgZone,
  private readonly cdr: ChangeDetectorRef
) {
  this.institutionDataExportApi.resetUnreadExportCount();
  this.loadUserInformation();
  this.loadUserProfile();
  this.loadNavigation();
  this.loadAdminNotifications();
  this.institutionDataExportApi.unreadExportCount$
    .pipe(takeUntilDestroyed(this.destroyRef))
    .subscribe(count => {
      if (count == null) return;
      this.unreadExportNotificationCount = count;
      this.cdr.markForCheck();
    });
  this.institutionDataExportApi.pendingExportCount$
    .pipe(takeUntilDestroyed(this.destroyRef))
    .subscribe(count => {
      if (count == null || this.tokenService.getRole() !== 'SUPER_ADMIN') return;
      this.exportFeatureAvailable = true;
      this.pendingExportCount = count;
      this.updateNavigation('SUPER_ADMIN');
      this.cdr.markForCheck();
    });
  this.showStudentOverviewWizard =
    this.studentOverviewWizardState.isRequiredFor(this.tokenService.getRole());

  if (this.userRole === 'Admin') {
    this.notificationPollingSubscription = interval(
      this.notificationPollingInterval
    ).subscribe(() => {
      this.loadAdminNotifications();
      this.loadInstitutionExportUnreadCount();
    });
  }

  if (this.tokenService.getRole() === 'SUPER_ADMIN') {
    this.loadInstitutionExportSummary();
    this.exportSummaryPollingSubscription = interval(this.notificationPollingInterval).subscribe(() => {
      this.loadInstitutionExportSummary();
    });
  }
}

  onStudentOverviewWizardCompleted(): void {
    this.showStudentOverviewWizard = false;
    this.cdr.detectChanges();
  }


  // =====================================================
  // USER INFORMATION
  // =====================================================

  private loadUserInformation(): void {

    const role = this.tokenService.getRole();

    if (!role) {
      return;
    }

    this.userRole = this.formatRole(role);

    this.userName = this.tokenService.getIdentitySubject()?.trim() || 'User';

    this.userInitial = this.userName.charAt(0).toUpperCase();
  }

  private loadUserProfile(): void {
    this.profileService.getMyProfile().subscribe({
      next: response => {
        const profile = response?.data;
        if (!profile) {
          return;
        }

        const fullName = [profile.firstName, profile.lastName]
          .map(name => name?.trim() ?? '')
          .filter(Boolean)
          .join(' ');
        this.userName = fullName || profile.email?.trim() || this.userName;
        this.userInitial = this.userName.trim().charAt(0).toUpperCase() || 'U';
        this.cdr.markForCheck();
      },
      // The JWT subject remains the account-email fallback if the profile API is unavailable.
      error: () => undefined
    });
  }


  // =====================================================
  // ROLE BASED NAVIGATION
  // =====================================================

 private loadNavigation(): void {

  const role = this.tokenService.getRole();

  if (!role) {
    this.permissionStateSubscription?.unsubscribe();
    this.permissionStateSubscription = undefined;
    this.navigationSections = [];
    return;
  }

  if (role !== 'TEACHER') {
    this.permissionStateSubscription?.unsubscribe();
    this.permissionStateSubscription = undefined;
    this.updateNavigation(role);
    if (role === 'ADMIN') {
      this.loadAdminExportCapabilities();
    }
    return;
  }

  this.permissionStateSubscription?.unsubscribe();
  this.permissionStateSubscription = this.permissionService.state$.subscribe(() => {
    this.updateNavigation(role);
    this.cdr.markForCheck();
  });

  this.updateNavigation(role);

  this.permissionService.loadMyPermissions().subscribe({
    error: () => {
      this.updateNavigation(role);
      this.cdr.markForCheck();
    }
  });
}

  private updateNavigation(role: string): void {
    const permissionStateLoaded =
      this.permissionService.loadState === 'loaded';

    this.navigationSections = (NAVIGATION_CONFIG[role] ?? [])
      .map(section => ({
        ...section,
        items: section.items
          .filter(item => {
            const isExportEntry =
              (role === 'SUPER_ADMIN' && item.route === '/super-admin/institution-data-exports') ||
              (role === 'ADMIN' && item.route === '/admin/institution-data-exports');

            const exportUnavailable = role === 'ADMIN'
              ? this.adminExportAvailability === 'unavailable'
              : !this.exportFeatureAvailable;
            if (isExportEntry && exportUnavailable &&
              !(role === 'ADMIN' && this.showUnavailableInstitutionDataExport)) {
              return false;
            }
            return role !== 'TEACHER' || !item.requiredPermission ||
              (permissionStateLoaded && this.permissionService.hasPermission(item.requiredPermission));
          })
          .map(item => item.route === '/super-admin/institution-data-exports'
            ? { ...item, badgeCount: this.pendingExportCount }
            : item)
      }))
      .filter(section => section.items.length > 0);
  }

  private loadAdminExportCapabilities(): void {
    if (this.sessionClosed) return;

    this.institutionDataExportApi.capabilities().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        if (this.sessionClosed) return;
        this.adminExportAvailability = 'available';
        this.exportFeatureAvailable = true;
        this.updateNavigation('ADMIN');
        this.loadInstitutionExportUnreadCount();
        this.cdr.markForCheck();
      },
      error: error => {
        if (this.sessionClosed || error?.status !== 404) return;
        this.adminExportAvailability = 'unavailable';
        this.exportFeatureAvailable = false;
        this.unreadExportNotificationCount = 0;
        this.exportNotifications = [];
        if (this.activeNotificationTab === 'exports') this.activeNotificationTab = 'absent';
        this.updateNavigation('ADMIN');
        this.cdr.markForCheck();
      }
    });
  }

  private loadInstitutionExportSummary(): void {
    if (this.sessionClosed || this.exportSummaryRefreshInFlight) return;
    this.exportSummaryRefreshInFlight = true;
    this.institutionDataExportApi.superAdminSummary().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { this.exportSummaryRefreshInFlight = false; })
    ).subscribe({
      next: response => {
        if (this.sessionClosed) return;
        this.exportFeatureAvailable = true;
        this.pendingExportCount = Number(response.data?.counts?.['PENDING'] ?? 0);
        this.updateNavigation('SUPER_ADMIN');
        this.cdr.markForCheck();
      },
      error: error => {
        if (this.sessionClosed) return;
        if (error?.status === 404) {
          this.exportFeatureAvailable = false;
          this.pendingExportCount = 0;
          this.updateNavigation('SUPER_ADMIN');
          this.cdr.markForCheck();
        }
      }
    });
  }

  private loadInstitutionExportUnreadCount(): void {
    if (this.sessionClosed || this.adminExportAvailability !== 'available' || this.exportUnreadRefreshInFlight) return;
    this.exportUnreadRefreshInFlight = true;
    this.institutionDataExportApi.unreadNotificationCount()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { this.exportUnreadRefreshInFlight = false; })
      )
      .subscribe({ error: () => undefined });
  }


  // =====================================================
  // ROLE FORMATTER
  // =====================================================

  private formatRole(role: string): string {

    return role
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, char => char.toUpperCase());
  }


  // =====================================================
  // SIDEBAR
  // =====================================================

  toggleSidebar(): void {
    if (!this.isMobileLayout) {
      return;
    }

    if (this.sidebarOpen) {
      this.closeSidebar();
      return;
    }

    this.sidebarOpen = true;
    queueMicrotask(() => {
      this.sidebarElement?.nativeElement
        .querySelector<HTMLElement>('.nav-item, .quick-action, .user-card')
        ?.focus();
    });
  }


  closeSidebar(): void {
    const wasOpen = this.sidebarOpen;
    this.sidebarOpen = false;
    if (wasOpen && this.isMobileLayout) {
      queueMicrotask(() => this.menuButton?.nativeElement.focus());
    }
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    const wasMobile = this.isMobileLayout;
    this.isMobileLayout = window.innerWidth <= 900;
    if (wasMobile && !this.isMobileLayout) {
      this.sidebarOpen = false;
    }
  }

  @HostListener('window:focus')
  onWindowFocus(): void {
    if (this.sessionClosed) return;
    if (this.userRole === 'Admin') {
      if (this.adminExportAvailability === 'unknown') this.loadAdminExportCapabilities();
      this.loadInstitutionExportUnreadCount();
      this.loadAdminNotifications();
      if (this.notificationOpen && this.activeNotificationTab === 'exports') this.loadInstitutionExportNotifications();
    } else if (this.tokenService.getRole() === 'SUPER_ADMIN') {
      this.loadInstitutionExportSummary();
    }
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (this.profileOpen) {
      return;
    }

    if (this.notificationOpen) {
      event.preventDefault();
      event.stopPropagation();
      this.closeNotifications();
      queueMicrotask(() => this.notificationButton?.nativeElement.focus());
      return;
    }

    if (this.isMobileLayout && this.sidebarOpen) {
      event.preventDefault();
      event.stopPropagation();
      this.closeSidebar();
    }
  }


  // =====================================================
  // LOGOUT
  // =====================================================

logout(): void {

  this.sessionClosed = true;
  this.notificationPollingSubscription?.unsubscribe();
  this.exportSummaryPollingSubscription?.unsubscribe();
  this.institutionDataExportApi.resetUnreadExportCount();
  this.unreadExportNotificationCount = 0;
  this.pendingExportCount = 0;
  this.exportFeatureAvailable = false;
  this.adminExportAvailability = 'unavailable';
  if (this.tokenService.getRole() === 'ADMIN') this.updateNavigation('ADMIN');
  if (this.tokenService.getRole() === 'SUPER_ADMIN') this.updateNavigation('SUPER_ADMIN');

  this.authStateService.logout().subscribe({
    next: () => {
      this.sidebarOpen = false;
      this.router.navigate(['/login']);
    },

    error: error => {
      console.error('Logout failed:', error);

      this.sidebarOpen = false;
      this.router.navigate(['/login']);
    }
  });
}

  goToProfile(): void {
    this.profileOpen = true;
  }

    // =====================================================
  // ADMIN NOTIFICATIONS
  // =====================================================

  private loadAdminNotifications(): void {
    if (this.userRole !== 'Admin') {
      return;
    }

    this.absentNotificationLoading = true;
    this.pendingAttendanceNotificationLoading = true;
    this.leaveNotificationLoading = true;
    this.updateNotificationState();

    this.notificationService.getTodayAbsentStudents().subscribe({
      next: response => {
        this.ngZone.run(() => {
          this.absentNotifications = response.data ?? [];
          this.absentNotificationLoading = false;
          this.absentNotificationError = '';
          this.recalculateNotificationCount();
          this.updateNotificationState();
          this.cdr.detectChanges();
        });
      },
      error: error => {
        console.error('Failed to load absent student notifications:', error);

        this.ngZone.run(() => {
          this.absentNotificationLoading = false;
          this.absentNotificationError =
            error?.error?.message || 'Unable to load absent student notifications.';
          this.updateNotificationState();
          this.cdr.detectChanges();
        });
      }
    });

    this.notificationService.getPendingAttendance().subscribe({
      next: response => {
        this.ngZone.run(() => {
          this.pendingAttendanceNotifications = response.data ?? [];
          this.pendingAttendanceNotificationLoading = false;
          this.pendingAttendanceNotificationError = '';
          this.recalculateNotificationCount();
          this.updateNotificationState();
          this.cdr.detectChanges();
        });
      },
      error: error => {
        console.error('Failed to load pending attendance notifications:', error);

        this.ngZone.run(() => {
          this.pendingAttendanceNotificationLoading = false;
          this.pendingAttendanceNotificationError =
            error?.error?.message || 'Unable to load pending attendance notifications.';
          this.updateNotificationState();
          this.cdr.detectChanges();
        });
      }
    });

    this.notificationService.getPendingLeaveRequests().subscribe({
      next: response => {
        this.ngZone.run(() => {
          this.pendingLeaveNotifications = response.data?.content ?? [];
          this.pendingLeaveCount = response.data?.totalElements ?? 0;
          this.leaveNotificationLoading = false;
          this.leaveNotificationError = '';
          this.recalculateNotificationCount();
          this.updateNotificationState();
          this.cdr.detectChanges();
        });
      },
      error: error => {
        console.error('Failed to load pending leave notifications:', error);

        this.ngZone.run(() => {
          this.leaveNotificationLoading = false;
          this.leaveNotificationError =
            error?.error?.message || 'Unable to load leave notifications.';
          this.updateNotificationState();
          this.cdr.detectChanges();
        });
      }
    });
  }

  private recalculateNotificationCount(): void {
    this.notificationCount =
      this.absentNotifications.length +
      this.pendingAttendanceNotifications.length +
      this.pendingLeaveCount;
  }

  get combinedNotificationCount(): number {
    return this.notificationCount + this.unreadExportNotificationCount;
  }

  private loadInstitutionExportNotifications(): void {
    if (this.sessionClosed || this.adminExportAvailability !== 'available' || this.exportNotificationsRefreshInFlight) return;
    this.exportNotificationsRefreshInFlight = true;
    this.exportNotificationLoading = true;
    this.exportNotificationError = '';
    this.institutionDataExportApi.notifications(0, 10).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { this.exportNotificationsRefreshInFlight = false; })
    ).subscribe({
      next: response => {
        this.exportNotifications = response.data?.content ?? [];
        this.unreadExportNotificationCount = response.data?.unreadCount ?? this.unreadExportNotificationCount;
        this.exportNotificationLoading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.exportNotificationLoading = false;
        this.exportNotificationError = 'Export updates are temporarily unavailable.';
        this.cdr.markForCheck();
      }
    });
  }

  openInstitutionExportNotification(notification: InstitutionDataExportNotification): void {
    if (this.adminExportAvailability !== 'available') return;
    if (notification.readAt) {
      this.goToInstitutionExportRequest(notification.requestId);
      return;
    }
    if (this.markingExportNotificationId != null) return;
    this.markingExportNotificationId = notification.id;
    this.exportNotificationError = '';
    this.institutionDataExportApi.markNotificationRead(notification.id).pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: response => {
          notification.readAt = new Date().toISOString();
          this.unreadExportNotificationCount = response.data?.count ?? Math.max(0, this.unreadExportNotificationCount - 1);
          this.markingExportNotificationId = null;
          this.goToInstitutionExportRequest(notification.requestId);
          this.cdr.markForCheck();
        },
        error: () => {
          this.markingExportNotificationId = null;
          this.exportNotificationError = 'Unable to update this notification. Refresh notifications and try again.';
          this.loadInstitutionExportUnreadCount();
          this.cdr.markForCheck();
        }
      });
  }

  private goToInstitutionExportRequest(requestId: number): void {
    this.notificationOpen = false;
    this.router.navigate(['/admin/institution-data-exports'], { queryParams: { requestId } });
  }

  private updateNotificationState(): void {
    this.notificationLoading =
      this.absentNotificationLoading ||
      this.pendingAttendanceNotificationLoading ||
      this.leaveNotificationLoading;

    const allCategoriesFailed =
      Boolean(this.absentNotificationError) &&
      Boolean(this.pendingAttendanceNotificationError) &&
      Boolean(this.leaveNotificationError);

    this.notificationError = allCategoriesFailed
      ? 'Unable to load notifications.'
      : '';
  }

  ngOnDestroy(): void {
    this.permissionStateSubscription?.unsubscribe();
    this.exportSummaryPollingSubscription?.unsubscribe();

    if (this.notificationPollingSubscription) {
      this.notificationPollingSubscription.unsubscribe();
    }
  }

  toggleNotifications(): void {

    this.notificationOpen =
      !this.notificationOpen;

    if (this.notificationOpen) {
      this.loadAdminNotifications();
      if (this.activeNotificationTab === 'exports') this.loadInstitutionExportNotifications();
    }
  }


  closeNotifications(): void {
    this.notificationOpen = false;
  }


  goToAttendance(): void {

    this.notificationOpen = false;

    this.router.navigate([
      '/admin/attendance'
    ]);
  }

  goToLeave(): void { this.notificationOpen = false; this.router.navigate(['/admin/leave']); }

  goToInstitutionExports(): void {
    this.notificationOpen = false;
    this.router.navigate(['/admin/institution-data-exports']);
  }

  formatNotificationDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
  }

  @HostListener('document:click', ['$event'])
onDocumentClick(event: MouseEvent): void {
  if (!this.notificationOpen) {
    return;
  }

  const target = event.target as HTMLElement | null;

  if (!target) {
    return;
  }

  const clickedInsideNotification =
    target.closest('.header-notification') !== null ||
    target.closest('.notification-dropdown') !== null;

  if (!clickedInsideNotification) {
    this.notificationOpen = false;
  }
}

  setNotificationTab(tab: 'absent' | 'pending' | 'leave' | 'exports'): void {
  if (tab === 'exports' && this.adminExportAvailability !== 'available') return;
  const changed = this.activeNotificationTab !== tab;
  this.activeNotificationTab = tab;
  if (tab === 'exports' && changed) this.loadInstitutionExportNotifications();
}
}
