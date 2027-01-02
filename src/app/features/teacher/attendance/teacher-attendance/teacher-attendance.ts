import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  OnInit,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, distinctUntilChanged, map, of, Subject, switchMap, tap } from 'rxjs';

import { CommonModule } from '@angular/common';

import {
  DataTableComponent,
  TableColumn,
  TableAction
} from '../../../../shared/components/data-table/data-table.component';

import { SearchInputComponent } from '../../../../shared/components/search-input/search-input.component';
import { PermissionService } from '../../../../core/auth/permission.service';

import {
  Attendance,
  AttendancePageQuery,
  AttendanceStatus
} from '../../../admin/attendance/models/attendance.model';
import { TeacherAttendance } from '../services/teacher-attendance';
import { TeacherAttendanceAssignment } from '../models/teacher-attendance-assignment.model';

import {
  Router,
  RouterLink
} from '@angular/router';

import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import {
  ListNavigationContextService,
  ListNavigationRestore
} from '../../../../core/services/list-navigation-context.service';

interface TeacherAttendanceNavigationState {
  page: number;
  pageSize: number;
  search: string;
  statusFilter: AttendanceStatus | 'ALL';
  dateFilter: string;
  academicYearFilter: number | null;
  classFilter: number | null;
  sectionFilter: number | null;
  sortBy: string;
  sortDirection: 'asc' | 'desc';
}

function isTeacherAttendanceNavigationState(value: unknown): value is TeacherAttendanceNavigationState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<TeacherAttendanceNavigationState>;
  const validId = (id: unknown): boolean => id === null ||
    (typeof id === 'number' && Number.isSafeInteger(id) && id > 0);
  return Number.isSafeInteger(state.page) && (state.page ?? -1) >= 0 &&
    Number.isSafeInteger(state.pageSize) && [10, 25, 50].includes(state.pageSize ?? 0) &&
    typeof state.search === 'string' &&
    (state.statusFilter === 'ALL' || state.statusFilter === 'PRESENT' || state.statusFilter === 'ABSENT') &&
    typeof state.dateFilter === 'string' && validId(state.academicYearFilter) &&
    validId(state.classFilter) && validId(state.sectionFilter) &&
    typeof state.sortBy === 'string' &&
    (state.sortDirection === 'asc' || state.sortDirection === 'desc');
}

@Component({
  selector: 'app-teacher-attendance',
  standalone: true,

  imports: [
    CommonModule,
    DataTableComponent,
    SearchInputComponent,
    RouterLink,
    PaginationComponent
  ],

  templateUrl: './teacher-attendance.html',
  styleUrl: './teacher-attendance.scss'
})
export class TeacherAttendanceComponent implements OnInit {

  private readonly attendanceService =
    inject(TeacherAttendance);

  private readonly router =
    inject(Router);

  private readonly cdr =
    inject(ChangeDetectorRef);

  private readonly permissionService =
    inject(PermissionService);

  private readonly listNavigationContext = inject(ListNavigationContextService);

  private readonly destroyRef = inject(DestroyRef);

  attendance: Attendance[] = [];

  page = 0;

  pageSize = 50;

  totalElements = 0;

  loading = false;

  errorMessage = '';

  search = '';

  statusFilter: AttendanceStatus | 'ALL' = 'ALL';

  dateFilter = '';

  academicYearFilter: number | null = null;

  classFilter: number | null = null;

  sectionFilter: number | null = null;

  assignments: TeacherAttendanceAssignment[] = [];

  filterOptionsError = '';

  sortBy = 'attendanceDate';

  sortDirection: 'asc' | 'desc' = 'desc';

  private readonly attendanceQueries = new Subject<AttendancePageQuery>();
  private readonly searchChanges = new Subject<string>();
  private lastAttendanceQuery = '';
  private pendingNavigationRestore: ListNavigationRestore<TeacherAttendanceNavigationState> | null = null;

columns: TableColumn[] = [
  {
    key: 'studentName',
    label: 'Student',
    width: '320px',
    type: 'attendance-student',
    attendanceInitialsAvatar: true,
    sortable: true
  },
  {
    key: 'attendanceDate',
    label: 'Date',
    type: 'date-only',
    sortable: true
  },
  {
    key: 'status',
    label: 'Status',
    align: 'center',
    type: 'status',
    sortable: true
  },
  {
    key: 'markedByTeacherName',
    label: 'Marked By',
    type: 'attendance-teacher',
    sortable: false
  },
  {
    key: 'lastUpdatedByTeacherName',
    label: 'Last Updated By',
    type: 'attendance-last-updated',
    sortable: false
  }
];

  canMarkAttendance(): boolean {
    return this.permissionService.hasPermission(
      'ATTENDANCE_MARK'
    );
  }

  canEditAttendance(): boolean {
    return this.permissionService.hasPermission(
      'ATTENDANCE_EDIT'
    );
  }

  get actions(): TableAction[] {
    return this.canEditAttendance()
      ? [
          {
            label: 'Edit',
            type: 'edit'
          }
        ]
      : [];
  }

  onActionClick(event: any): void {

    if (
      event.action.type === 'edit' &&
      this.canEditAttendance()
    ) {

      const attendanceId =
        event.row.id;

      if (Number.isSafeInteger(attendanceId) && attendanceId > 0) {
        this.listNavigationContext.capture('teacher-attendance', {
          page: this.page,
          pageSize: this.pageSize,
          search: this.search,
          statusFilter: this.statusFilter,
          dateFilter: this.dateFilter,
          academicYearFilter: this.academicYearFilter,
          classFilter: this.classFilter,
          sectionFilter: this.sectionFilter,
          sortBy: this.sortBy,
          sortDirection: this.sortDirection
        }, `teacher-attendance-action-trigger-${attendanceId}`, 'teacher-attendance-scroll');
      }

      this.router.navigate([
        '/teacher/attendance/edit',
        attendanceId
      ]);
    }
  }

  ngOnInit(): void {
    this.pendingNavigationRestore = this.listNavigationContext.restoreForReturn(
      'teacher-attendance',
      isTeacherAttendanceNavigationState
    );
    if (this.pendingNavigationRestore) {
      Object.assign(this, this.pendingNavigationRestore.state);
    }

    this.bindAttendanceRequests();
    this.bindSearchChanges();

    this.permissionService
      .loadMyPermissions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.loadAttendance();
          this.loadFilterOptions();
        },

        error: (error) => {
          console.error(
            'Failed to load teacher permissions:',
            error
          );

          this.errorMessage =
            'Failed to load attendance permissions.';

          this.cdr.detectChanges();
          this.restoreListNavigationPresentation();
        }
      });
  }

  private bindSearchChanges(): void {
    this.searchChanges.pipe(
      debounceTime(350),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.resetAndLoad());
  }

  private bindAttendanceRequests(): void {
    this.attendanceQueries.pipe(
      tap(() => {
        this.loading = true;
        this.errorMessage = '';
      }),
      switchMap(query => this.attendanceService.getAttendancePage(query).pipe(
        map(response => ({ kind: 'success' as const, response })),
        catchError(error => of({ kind: 'error' as const, error }))
      )),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      if (result.kind === 'error') {
        this.lastAttendanceQuery = '';
        this.errorMessage = 'Failed to load attendance.';
        this.attendance = [];
        this.totalElements = 0;
      } else {
        const pageResponse = result.response.data;
        const totalElements = pageResponse?.totalElements ?? 0;
        const lastAvailablePage = Math.max(Math.ceil(totalElements / this.pageSize) - 1, 0);
        if (this.page > lastAvailablePage) {
          this.page = lastAvailablePage;
          this.loadAttendance();
          return;
        }
        this.attendance = pageResponse?.content ?? [];
        this.page = pageResponse?.page ?? this.page;
        this.pageSize = pageResponse?.size ?? this.pageSize;
        this.totalElements = pageResponse?.totalElements ?? 0;
      }
      this.loading = false;
      this.cdr.detectChanges();
      this.restoreListNavigationPresentation();
    });
  }

  loadAttendance(): void {
    const query: AttendancePageQuery = {
      page: this.page,
      size: this.pageSize,
      dateFrom: this.dateFilter || undefined,
      dateTo: this.dateFilter || undefined,
      status: this.statusFilter === 'ALL' ? undefined : this.statusFilter,
      academicYearId: this.academicYearFilter ?? undefined,
      classId: this.classFilter ?? undefined,
      sectionId: this.sectionFilter ?? undefined,
      search: this.search.trim() || undefined,
      sortBy: this.sortBy,
      sortDirection: this.sortDirection
    };

    const queryKey = JSON.stringify(query);
    if (queryKey === this.lastAttendanceQuery) {
      return;
    }
    this.lastAttendanceQuery = queryKey;
    this.attendanceQueries.next(query);
  }

  private loadFilterOptions(): void {
    this.attendanceService.getMyTeacherAssignments().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: (response) => {
        this.assignments = response.data ?? [];
        this.filterOptionsError = '';
        this.cdr.detectChanges();
      },
      error: () => {
        this.filterOptionsError =
          'Some attendance filter options could not be loaded.';
        this.cdr.detectChanges();
      }
    });
  }

  onPageChange(pageOneBased: number): void {
    const nextPage = pageOneBased - 1;
    const totalPages = Math.ceil(this.totalElements / this.pageSize);

    if (nextPage < 0 || (totalPages > 0 && nextPage >= totalPages)) {
      return;
    }

    this.page = nextPage;
    this.loadAttendance();
  }

  get academicYearOptions(): TeacherAttendanceAssignment[] {
    return this.assignments.filter((assignment, index, all) =>
      all.findIndex(item => item.academicYearId === assignment.academicYearId) === index
    );
  }

  get classOptions(): TeacherAttendanceAssignment[] {
    const assignments = this.academicYearFilter === null
      ? this.assignments
      : this.assignments.filter(item => item.academicYearId === this.academicYearFilter);

    return assignments.filter((assignment, index, all) =>
      all.findIndex(item => item.classId === assignment.classId) === index
    );
  }

  get sectionOptions(): TeacherAttendanceAssignment[] {
    const assignments = this.classFilter === null
      ? this.assignments
      : this.assignments.filter(item => item.classId === this.classFilter);

    const yearScopedAssignments = this.academicYearFilter === null
      ? assignments
      : assignments.filter(item => item.academicYearId === this.academicYearFilter);

    return yearScopedAssignments.filter((assignment, index, all) =>
      all.findIndex(item => item.sectionId === assignment.sectionId) === index
    );
  }

  onStatusChange(value: string): void {

    this.statusFilter = value as AttendanceStatus | 'ALL';
    this.resetAndLoad();
  }

  onDateChange(value: string): void {

    this.dateFilter = value;

    this.resetAndLoad();
  }

  onAcademicYearChange(value: string): void {
    this.academicYearFilter = value === 'ALL' ? null : Number(value);
    this.classFilter = null;
    this.sectionFilter = null;
    this.resetAndLoad();
  }

  onClassChange(value: string): void {
    this.classFilter = value === 'ALL' ? null : Number(value);
    this.sectionFilter = null;
    this.resetAndLoad();
  }

  onSectionChange(value: string): void {
    this.sectionFilter = value === 'ALL' ? null : Number(value);
    this.resetAndLoad();
  }

  onSearchChange(value: string): void {
    this.search = value.trim();
    this.searchChanges.next(this.search);
  }

  onSortChange(event: {
    sortBy: string | null;
    sortDirection: 'asc' | 'desc' | null;
  }): void {
    const allowedSortFields = new Set([
      'studentName',
      'attendanceDate',
      'status'
    ]);

    if (event.sortBy && !allowedSortFields.has(event.sortBy)) {
      return;
    }

    this.sortBy = event.sortBy ?? 'attendanceDate';
    this.sortDirection = event.sortDirection ?? 'desc';
    this.resetAndLoad();
  }

  private resetAndLoad(): void {
    this.page = 0;
    this.loadAttendance();
  }

  private restoreListNavigationPresentation(): void {
    const context = this.pendingNavigationRestore;
    if (!context) return;
    this.pendingNavigationRestore = null;
    this.listNavigationContext.restoreScrollAndFocus(context, 'teacher-attendance-heading');
  }

  clearFilters(): void {
    this.search = '';
    this.statusFilter = 'ALL';
    this.dateFilter = '';
    this.academicYearFilter = null;
    this.classFilter = null;
    this.sectionFilter = null;
    this.sortBy = 'attendanceDate';
    this.sortDirection = 'desc';
    this.resetAndLoad();
  }
}
