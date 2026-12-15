import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, distinctUntilChanged, map, of, Subject, switchMap, tap } from 'rxjs';

import { CommonModule } from '@angular/common';

import { SearchInputComponent } from '../../../../shared/components/search-input/search-input.component';
import {
  Attendance,
  AttendanceDailyOverview,
  AttendanceDailySectionSummary,
  AttendancePageQuery,
  AttendanceStatus
} from '../models/attendance.model';
import { AttendanceService } from '../services/attendance.service';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { AcademicYearService } from '../../academic/academic-years/services/academic-year.service';
import { AcademicYear } from '../../academic/academic-years/academic-year.model';
import { ClassService } from '../../academic/classes/class.service';
import { AcademicClass } from '../../academic/classes/class.model';
import { environment } from '../../../../../environments/environment';
import { calendarDateInTimeZone } from '../../../../shared/utils/calendar-date';
import { AttendanceRegister, RegisterSelection, RegisterViewState } from '../attendance-register/attendance-register';

@Component({
  selector: 'app-attendance-overview',
  standalone: true,
  imports: [
    CommonModule,
    SearchInputComponent,
    PaginationComponent,
    AttendanceRegister
  ],
  templateUrl: './attendance-overview.html',
  styleUrl: './attendance-overview.scss'
})
export class AttendanceOverview implements OnInit {

  private readonly attendanceService = inject(AttendanceService);
  private readonly academicYearService = inject(AcademicYearService);
  private readonly classService = inject(ClassService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly today = calendarDateInTimeZone(new Date(), environment.attendanceBusinessTimeZone);
  activeTab: 'overview' | 'register' | 'records' = 'overview';
  registerSelection: RegisterViewState | null = null;
  overviewDate = this.today;
  overviewAcademicYearId: number | null = null;
  overview: AttendanceDailyOverview | null = null;
  overviewLoading = false;
  overviewError = '';
  private readonly overviewQueries = new Subject<{ academicYearId: number; date: string } | null>();
  private lastOverviewQuery = '';
  private recordsTabLoaded = false;
  private classesLoaded = false;
  yearSelectionTouched = false;
  selectedRecord: Attendance | null = null;
  private recordDetailTrigger: HTMLElement | null = null;

  attendance: Attendance[] = [];
  page = 0;
  pageSize = 50;
  totalElements = 0;
  loading = false;
  errorMessage = '';
  filterOptionsError = '';
  search = '';
  statusFilter: AttendanceStatus | 'ALL' = 'ALL';
  dateFromFilter = '';
  dateToFilter = '';
  academicYearFilter: number | null = null;
  classFilter: number | null = null;
  sectionFilter: number | null = null;
  sortBy = 'attendanceDate';
  sortDirection: 'asc' | 'desc' = 'desc';
  academicYears: AcademicYear[] = [];
  classes: AcademicClass[] = [];

  private readonly attendanceQueries = new Subject<AttendancePageQuery | null>();
  private readonly searchChanges = new Subject<string>();
  private lastAttendanceQuery = '';

  ngOnInit(): void {
    this.bindAttendanceRequests();
    this.bindOverviewRequests();
    this.loadAcademicYears();
  }

  private bindOverviewRequests(): void {
    this.overviewQueries.pipe(
      tap(query => {
        this.overviewLoading = query !== null;
        if (query) {
          this.overviewError = '';
        }
      }),
      switchMap(query => query
        ? this.attendanceService.getDailyOverview(query.academicYearId, query.date).pipe(
            map(response => ({ kind: 'success' as const, response })),
            catchError(error => of({ kind: 'error' as const, error }))
          )
        : of({ kind: 'cancelled' as const })),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      if (result.kind === 'error') {
        this.lastOverviewQuery = '';
        this.overview = null;
        this.overviewError = 'Daily attendance could not be loaded. Please try again.';
      } else if (result.kind === 'success') {
        this.overview = result.response.data;
      }
      this.overviewLoading = false;
      this.cdr.detectChanges();
    });
  }

  private loadAcademicYears(): void {
    this.academicYearService.getAll(0, 100).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: response => {
        this.academicYears = response.data?.content ?? [];
        if (!this.yearSelectionTouched && this.overviewAcademicYearId === null) {
          const currentYear = this.academicYears.find(year => year.isCurrent && year.isActive);
          this.overviewAcademicYearId = currentYear?.id ?? null;
          this.academicYearFilter = this.overviewAcademicYearId;
          if (currentYear) {
            this.overviewDate = this.today < currentYear.startDate ? currentYear.startDate
              : this.today > currentYear.endDate ? currentYear.endDate : this.today;
          }
          this.registerSelection = this.newRegisterState(this.overviewAcademicYearId, this.overviewDate);
        }
        if (this.activeTab === 'overview') this.loadOverview();
        this.cdr.detectChanges();
      },
      error: () => {
        this.filterOptionsError = 'Academic years could not be loaded.';
        this.cdr.detectChanges();
      }
    });
  }

  private loadClasses(): void {
    if (this.classesLoaded) return;
    this.classesLoaded = true;
    this.classService.getClasses().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: response => {
        this.classes = response.data ?? [];
        this.cdr.detectChanges();
      },
      error: () => {
        this.classesLoaded = false;
        this.filterOptionsError = 'Class filter options could not be loaded.';
        this.cdr.detectChanges();
      }
    });
  }

  loadOverview(): void {
    const year = this.academicYears.find(item => item.id === this.overviewAcademicYearId);
    if (!year || !this.overviewDate) {
      this.overview = null;
      this.lastOverviewQuery = '';
      this.overviewError = this.academicYears.length
        ? 'Select an academic year and attendance date.'
        : '';
      this.overviewQueries.next(null);
      return;
    }

    if (this.overviewDate < year.startDate || this.overviewDate > year.endDate) {
      this.overview = null;
      this.lastOverviewQuery = '';
      this.overviewError = 'Choose a date within the selected academic year.';
      this.overviewQueries.next(null);
      return;
    }
    if (this.overviewDate > this.today) {
      this.overview = null;
      this.lastOverviewQuery = '';
      this.overviewError = 'Future attendance is not available.';
      this.overviewQueries.next(null);
      return;
    }

    const query = { academicYearId: year.id, date: this.overviewDate };
    const queryKey = JSON.stringify(query);
    if (queryKey === this.lastOverviewQuery) {
      return;
    }
    this.lastOverviewQuery = queryKey;
    this.overviewQueries.next(query);
  }

  onOverviewDateChange(value: string): void {
    this.overviewDate = value;
    if (this.registerSelection) {
      this.registerSelection = { ...this.registerSelection, date: value, page: 0 };
    }
    this.loadOverview();
  }

  onOverviewAcademicYearChange(value: string): void {
    this.applyAcademicYear(value ? Number(value) : null);
    this.loadOverview();
  }

  private newRegisterState(academicYearId: number | null, date: string): RegisterViewState {
    const year = this.academicYears.find(item => item.id === academicYearId);
    const currentMonthWithinYear = year !== undefined
      && this.today >= year.startDate && this.today <= year.endDate
      && date === this.today;
    return { academicYearId, classId: null, sectionId: null, date,
      mode: currentMonthWithinYear ? 'month' : 'day', search: '', page: 0 };
  }

  private applyAcademicYear(yearId: number | null): void {
    this.yearSelectionTouched = true;
    this.overviewAcademicYearId = yearId;
    this.academicYearFilter = yearId;
    this.classFilter = null;
    this.sectionFilter = null;
    this.dateFromFilter = '';
    this.dateToFilter = '';
    const year = this.academicYears.find(item => item.id === yearId);
    if (year && (this.overviewDate < year.startDate || this.overviewDate > year.endDate)) {
      this.overviewDate = this.today >= year.startDate && this.today <= year.endDate
        ? this.today : year.startDate;
    }
    this.registerSelection = this.newRegisterState(yearId, this.overviewDate);
    this.page = 0;
    this.lastAttendanceQuery = '';
  }

  selectTab(tab: 'overview' | 'register' | 'records'): void {
    if (this.selectedRecord) this.closeRecordDetail();
    if (this.activeTab === 'overview' && tab !== 'overview' && this.overviewLoading) {
      this.lastOverviewQuery = '';
      this.overviewQueries.next(null);
    }
    if (this.activeTab === 'records' && tab !== 'records' && this.loading) {
      this.lastAttendanceQuery = '';
      this.attendanceQueries.next(null);
    }
    this.activeTab = tab;
    if (tab === 'overview') {
      this.loadOverview();
    } else if (tab === 'register') {
      if (!this.classes.length) this.loadClasses();
    } else {
      if (!this.recordsTabLoaded) {
        this.recordsTabLoaded = true;
        this.loadClasses();
      }
      this.loadAttendance();
    }
  }

  onTabKeydown(event: KeyboardEvent): void {
    const tabs: Array<'overview' | 'register' | 'records'> = ['overview', 'register', 'records'];
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      this.selectTab(tabs[(tabs.indexOf(this.activeTab) + delta + tabs.length) % tabs.length]);
      document.getElementById(`attendance-tab-${this.activeTab}`)?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      this.selectTab(event.key === 'Home' ? 'overview' : 'records');
      document.getElementById(`attendance-tab-${this.activeTab}`)?.focus();
    }
  }

  openRegister(row: AttendanceDailySectionSummary): void {
    if (this.overviewAcademicYearId === null) return;
    this.registerSelection = {
      academicYearId: this.overviewAcademicYearId,
      classId: row.classId,
      sectionId: row.sectionId,
      date: this.overviewDate,
      mode: 'day', search: '', page: 0
    };
    this.selectTab('register');
  }

  onRegisterStateChange(state: RegisterViewState): void {
    if (state.academicYearId !== this.overviewAcademicYearId) {
      this.applyAcademicYear(state.academicYearId);
    }
    this.registerSelection = state;
    this.classFilter = state.classId;
    this.sectionFilter = state.sectionId;
  }

  onClassSectionsLoaded(event: { classId: number; sections: NonNullable<AcademicClass['sections']> }): void {
    this.classes = this.classes.map(item => item.id === event.classId
      ? { ...item, sections: event.sections }
      : item);
  }

  openRegisterDetailedRecords(selection: RegisterSelection): void {
    this.academicYearFilter = selection.academicYearId;
    this.classFilter = selection.classId;
    this.sectionFilter = selection.sectionId;
    this.dateFromFilter = selection.dateFrom;
    this.dateToFilter = selection.dateTo;
    this.page = 0;
    this.lastAttendanceQuery = '';
    this.selectTab('records');
    this.loadAttendance();
  }

  openDetailedRecords(row: AttendanceDailySectionSummary): void {
    this.academicYearFilter = this.overviewAcademicYearId;
    this.classFilter = row.classId;
    this.sectionFilter = row.sectionId;
    this.dateFromFilter = this.overviewDate;
    this.dateToFilter = this.overviewDate;
    this.page = 0;
    this.lastAttendanceQuery = '';
    this.selectTab('records');
    this.loadAttendance();
  }

  displayPercent(value: number | null): string {
    return value == null || !Number.isFinite(value) ? '—' : `${value.toFixed(1)}%`;
  }

  formatCalendarDate(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
      return value;
    }
    const [, yearText, monthText, dayText] = match;
    const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText)));
    if (date.getUTCFullYear() !== Number(yearText)
        || date.getUTCMonth() !== Number(monthText) - 1
        || date.getUTCDate() !== Number(dayText)) {
      return value;
    }
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'
    }).format(date);
  }

  statusLabel(status: string): string {
    switch (status) {
      case 'COMPLETED': return 'Completed';
      case 'PARTIALLY_MARKED': return 'Partially marked';
      case 'PENDING': return 'Pending';
      default: return 'Roster unavailable';
    }
  }

  private bindAttendanceRequests(): void {
    this.searchChanges.pipe(
      debounceTime(350),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => {
      this.resetAndLoad();
    });

    this.attendanceQueries.pipe(
      tap(() => {
        this.loading = true;
        this.errorMessage = '';
      }),
      switchMap(query => query
        ? this.attendanceService.getAttendancePage(query).pipe(
            map(response => ({ kind: 'success' as const, response })),
            catchError(error => of({ kind: 'error' as const, error }))
          )
        : of({ kind: 'cancelled' as const })),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      if (result.kind === 'error') {
        this.lastAttendanceQuery = '';
        this.errorMessage = 'Failed to load attendance.';
        this.attendance = [];
        this.totalElements = 0;
      } else if (result.kind === 'success') {
        const pageResponse = result.response.data;
        this.attendance = pageResponse?.content ?? [];
        this.page = pageResponse?.page ?? this.page;
        this.pageSize = pageResponse?.size ?? this.pageSize;
        this.totalElements = pageResponse?.totalElements ?? 0;
      }
      this.loading = false;
      this.cdr.detectChanges();
    });
  }

  loadAttendance(): void {
    if (this.academicYearFilter === null && !this.yearSelectionTouched) {
      this.attendance = [];
      this.totalElements = 0;
      return;
    }
    const query: AttendancePageQuery = {
      page: this.page,
      size: this.pageSize,
      dateFrom: this.dateFromFilter || undefined,
      dateTo: this.dateToFilter || undefined,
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

  onPageChange(pageOneBased: number): void {
    const nextPage = pageOneBased - 1;
    const totalPages = Math.ceil(this.totalElements / this.pageSize);

    if (nextPage < 0 || (totalPages > 0 && nextPage >= totalPages)) {
      return;
    }

    this.page = nextPage;
    this.loadAttendance();
  }

  get classOptions(): AcademicClass[] {
    return this.academicYearFilter === null ? this.classes
      : this.classes.filter(item => item.academicYearId === this.academicYearFilter);
  }

  get sectionOptions() {
    const classes = this.classFilter === null
      ? this.classes
      : this.classes.filter(item => item.id === this.classFilter);
    const sections = classes.flatMap(item => item.sections ?? []);

    return sections.filter((section, index, all) =>
      all.findIndex(item => item.id === section.id) === index
    );
  }

  onSearchChange(value: string): void {
    this.search = value.trim();
    this.searchChanges.next(this.search);
  }

  onStatusChange(value: string): void {
    this.statusFilter = value as AttendanceStatus | 'ALL';
    this.resetAndLoad();
  }

  onDateFromChange(value: string): void {
    this.dateFromFilter = value;
    this.resetAndLoad();
  }

  onDateToChange(value: string): void {
    this.dateToFilter = value;
    this.resetAndLoad();
  }

  onAcademicYearChange(value: string): void {
    this.applyAcademicYear(value === 'ALL' ? null : Number(value));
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

  clearFilters(): void {
    this.search = '';
    this.statusFilter = 'ALL';
    this.dateFromFilter = '';
    this.dateToFilter = '';
    this.academicYearFilter = this.overviewAcademicYearId;
    this.classFilter = null;
    this.sectionFilter = null;
    this.sortBy = 'attendanceDate';
    this.sortDirection = 'desc';
    this.resetAndLoad();
  }

  sortHeader(field: 'studentName' | 'attendanceDate' | 'status'): void {
    const nextDirection = this.sortBy === field && this.sortDirection === 'asc' ? 'desc' : 'asc';
    this.onSortChange({ sortBy: field, sortDirection: nextDirection });
  }

  openRecordDetail(record: Attendance, event: Event): void {
    this.recordDetailTrigger = event.currentTarget as HTMLElement;
    this.selectedRecord = record;
    queueMicrotask(() => document.getElementById('attendance-record-close')?.focus());
  }

  closeRecordDetail(): void {
    this.selectedRecord = null;
    const trigger = this.recordDetailTrigger;
    queueMicrotask(() => trigger?.focus());
    this.recordDetailTrigger = null;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.selectedRecord) this.closeRecordDetail();
  }

  @HostListener('document:keydown.tab', ['$event'])
  keepRecordDialogFocus(event: Event): void {
    if (!this.selectedRecord) return;
    event.preventDefault();
    document.getElementById('attendance-record-close')?.focus();
  }
}
