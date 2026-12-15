import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, DestroyRef, EventEmitter, HostListener, Input, OnChanges, OnInit, Output, SimpleChanges, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';

import { AcademicYear } from '../../academic/academic-years/academic-year.model';
import { AcademicClass } from '../../academic/classes/class.model';
import { SectionService } from '../../academic/classes/section.service';
import { Section } from '../../academic/classes/section.model';
import { AttendanceRegisterCell, AttendanceRegisterQuery, AttendanceRegisterResponse, AttendanceRegisterStudent } from '../models/attendance.model';
import { AttendanceService } from '../services/attendance.service';
import { addCalendarDays, calendarDateInTimeZone, calendarDateIso, formatCalendarDate, parseCalendarDate } from '../../../../shared/utils/calendar-date';
import { environment } from '../../../../../environments/environment';

export interface RegisterSelection {
  academicYearId: number;
  classId: number;
  sectionId: number;
  dateFrom: string;
  dateTo: string;
}

export interface RegisterViewState {
  academicYearId: number | null;
  classId: number | null;
  sectionId: number | null;
  date: string;
  mode: 'day' | 'week' | 'month';
  search: string;
  page: number;
}

@Component({
  selector: 'app-attendance-register',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './attendance-register.html',
  styleUrl: './attendance-register.scss'
})
export class AttendanceRegister implements OnInit, OnChanges {
  @Input() academicYears: AcademicYear[] = [];
  @Input() classes: AcademicClass[] = [];
  @Input() initialSelection: RegisterViewState | null = null;
  @Output() detailedRecords = new EventEmitter<RegisterSelection>();
  @Output() stateChange = new EventEmitter<RegisterViewState>();
  @Output() classSectionsLoaded = new EventEmitter<{ classId: number; sections: Section[] }>();

  private readonly service = inject(AttendanceService);
  private readonly sectionService = inject(SectionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly queries = new Subject<AttendanceRegisterQuery | null>();
  private readonly sectionQueries = new Subject<number | null>();
  private readonly searchChanges = new Subject<string>();
  private lastQuery = '';
  private readonly sectionsByClass = new Map<number, Section[]>();
  private sectionsRequestClassId: number | null = null;

  readonly today = calendarDateInTimeZone(new Date(), environment.attendanceBusinessTimeZone);
  readonly formatDate = formatCalendarDate;
  yearId: number | null = null;
  classId: number | null = null;
  sectionId: number | null = null;
  mode: 'day' | 'week' | 'month' = 'day';
  anchor = this.today;
  search = '';
  page = 0;
  pageSize = 25;
  data: AttendanceRegisterResponse | null = null;
  sectionsLoading = false;
  sectionError = '';
  loading = false;
  error = '';
  selected: { student: AttendanceRegisterStudent; cell: AttendanceRegisterCell } | null = null;
  private detailTrigger: HTMLElement | null = null;
  private initialized = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.initialized) return;

    if (changes['initialSelection'] && this.initialSelection
        && !this.sameState(this.initialSelection, this.currentState())) {
      this.applyState(this.initialSelection);
      this.lastQuery = '';
      this.ensureSelectedClassSections();
    }

    if (changes['classes'] && this.classId !== null) {
      if (!this.classOptions.some(item => item.id === this.classId)) {
        this.classId = null;
        this.sectionId = null;
        this.sectionQueries.next(null);
        this.resetAndLoad();
      } else {
        this.ensureSelectedClassSections();
      }
    }
  }

  private applyState(state: RegisterViewState): void {
    this.yearId = state.academicYearId;
    this.classId = state.classId;
    this.sectionId = state.sectionId;
    this.anchor = state.date;
    this.mode = state.mode;
    this.search = state.search;
    this.page = state.page;
  }

  private currentState(): RegisterViewState {
    return { academicYearId: this.yearId, classId: this.classId,
      sectionId: this.sectionId, date: this.anchor, mode: this.mode,
      search: this.search, page: this.page };
  }

  private sameState(left: RegisterViewState, right: RegisterViewState): boolean {
    return left.academicYearId === right.academicYearId
      && left.classId === right.classId
      && left.sectionId === right.sectionId
      && left.date === right.date
      && left.mode === right.mode
      && left.search === right.search
      && left.page === right.page;
  }

  private emitState(): void {
    this.stateChange.emit({ academicYearId: this.yearId, classId: this.classId,
      sectionId: this.sectionId, date: this.anchor, mode: this.mode,
      search: this.search, page: this.page });
  }

  ngOnInit(): void {
    if (this.initialSelection) this.applyState(this.initialSelection);
    this.initialized = true;

    this.sectionQueries.pipe(
      tap(classId => {
        this.sectionsLoading = classId !== null;
        this.sectionError = '';
        this.sectionsRequestClassId = classId;
      }),
      switchMap(classId => classId === null
        ? of({ kind: 'cancelled' as const })
        : this.sectionService.getSections(classId).pipe(
            map(response => ({ kind: 'success' as const, classId,
              sections: Array.isArray(response.data)
                ? response.data.filter(section => Number(section.classId) === classId)
                : [] })),
            catchError(() => of({ kind: 'error' as const, classId }))
          )),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      this.sectionsLoading = false;
      this.sectionsRequestClassId = null;
      if (result.kind === 'success') {
        this.sectionsByClass.set(result.classId, result.sections);
        this.classSectionsLoaded.emit({ classId: result.classId, sections: result.sections });
        this.validateSelectedSection();
        this.load();
      } else if (result.kind === 'error') {
        this.sectionError = 'Sections could not be loaded for this class.';
        this.data = null;
        this.lastQuery = '';
        this.queries.next(null);
      }
      this.cdr.markForCheck();
    });

    this.queries.pipe(
      tap(query => {
        this.loading = query !== null;
        if (query) this.error = '';
      }),
      switchMap(query => query
        ? this.service.getRegister(query).pipe(
            map(response => ({ kind: 'success' as const, response })),
            catchError(() => of({ kind: 'error' as const }))
          )
        : of({ kind: 'cancel' as const })),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      if (result.kind === 'error') {
        this.lastQuery = '';
        this.data = null;
        this.error = 'Attendance register could not be loaded. Please try again.';
      } else if (result.kind === 'success') {
        this.data = result.response.data;
      }
      this.loading = false;
      this.selected = null;
      this.cdr.markForCheck();
    });
    this.searchChanges.pipe(
      debounceTime(350), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.resetAndLoad());
    this.ensureSelectedClassSections();
    this.load();
  }

  get classOptions(): AcademicClass[] {
    return this.classes.filter(item => item.academicYearId === this.yearId);
  }

  get sectionOptions(): Section[] {
    if (this.classId === null) return [];
    return this.sectionsByClass.get(this.classId)
      ?? this.classOptions.find(item => item.id === this.classId)?.sections
      ?? [];
  }

  private ensureSelectedClassSections(): void {
    if (this.classId === null || this.yearId === null) {
      this.sectionQueries.next(null);
      this.load();
      return;
    }

    const classOption = this.classOptions.find(item => item.id === this.classId);
    // Overview can select a class before the parent finishes loading class metadata.
    if (!classOption) return;

    const embeddedSections = Array.isArray(classOption.sections)
      ? classOption.sections.filter(section => Number(section.classId) === this.classId)
      : undefined;
    const knownSections = this.sectionsByClass.get(this.classId) ?? embeddedSections;
    if (knownSections !== undefined) {
      this.sectionsByClass.set(this.classId, knownSections);
      this.validateSelectedSection();
      this.load();
      return;
    }

    if (this.sectionsRequestClassId !== this.classId) {
      this.sectionQueries.next(this.classId);
    }
  }

  private validateSelectedSection(): void {
    if (this.sectionId !== null && !this.sectionOptions.some(section => section.id === this.sectionId)) {
      this.sectionId = null;
      this.emitState();
    }
  }

  get year(): AcademicYear | undefined {
    return this.academicYears.find(item => item.id === this.yearId);
  }

  get period(): { from: string; to: string } | null {
    const year = this.year;
    const anchor = parseCalendarDate(this.anchor);
    if (!year || !anchor) return null;
    let from = this.anchor;
    let to = this.anchor;
    if (this.mode === 'week') {
      from = addCalendarDays(this.anchor, -((anchor.getUTCDay() + 6) % 7));
      to = addCalendarDays(from, 6);
    } else if (this.mode === 'month') {
      from = calendarDateIso(new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1)));
      to = calendarDateIso(new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0)));
    }
    from = from < year.startDate ? year.startDate : from;
    to = to > year.endDate ? year.endDate : to;
    return from <= to ? { from, to } : null;
  }

  get dates(): string[] {
    const period = this.data;
    if (!period) return [];
    const dates: string[] = [];
    for (let date = period.dateFrom; date <= period.dateTo; date = addCalendarDays(date, 1)) {
      dates.push(date);
    }
    return dates;
  }

  get periodLabel(): string {
    const period = this.period;
    return period ? period.from === period.to
      ? formatCalendarDate(period.from)
      : `${formatCalendarDate(period.from)} – ${formatCalendarDate(period.to)}` : 'Select a valid period';
  }

  onYearChange(value: string): void {
    this.yearId = value ? Number(value) : null;
    this.classId = null;
    this.sectionId = null;
    this.sectionQueries.next(null);
    const year = this.year;
    if (year && (this.anchor < year.startDate || this.anchor > year.endDate)) {
      this.anchor = this.today >= year.startDate && this.today <= year.endDate
        ? this.today : year.startDate;
    }
    this.resetAndLoad();
  }

  onClassChange(value: string): void {
    this.classId = value ? Number(value) : null;
    this.sectionId = null;
    this.data = null;
    this.sectionQueries.next(null);
    this.ensureSelectedClassSections();
    this.resetAndLoad();
  }

  onSectionChange(value: string): void {
    const sectionId = value ? Number(value) : null;
    if (sectionId !== null && !this.sectionOptions.some(section => section.id === sectionId)) return;
    this.sectionId = sectionId;
    this.resetAndLoad();
  }

  retrySections(): void {
    if (this.classId === null || !this.classOptions.some(item => item.id === this.classId)) return;
    this.sectionsRequestClassId = null;
    this.sectionQueries.next(this.classId);
  }

  onModeChange(value: 'day' | 'week' | 'month'): void {
    this.mode = value;
    this.resetAndLoad();
  }

  onAnchorChange(value: string): void {
    if (!parseCalendarDate(value)) return;
    this.anchor = value;
    this.resetAndLoad();
  }

  navigate(direction: -1 | 1): void {
    const date = parseCalendarDate(this.anchor);
    if (!date) return;
    let next: string;
    if (this.mode === 'month') {
      next = calendarDateIso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + direction, 1)));
    } else {
      next = addCalendarDays(this.anchor, direction * (this.mode === 'week' ? 7 : 1));
    }
    const year = this.year;
    if (!year || next < year.startDate || next > year.endDate) return;
    this.anchor = next;
    this.resetAndLoad();
  }

  onSearch(value: string): void {
    this.search = value;
    this.page = 0;
    this.emitState();
    this.searchChanges.next(value.trim());
  }

  onPageChange(direction: -1 | 1): void {
    const next = this.page + direction;
    if (next < 0 || (this.data && next >= this.data.totalPages)) return;
    this.page = next;
    this.emitState();
    this.load();
  }

  load(): void {
    const period = this.period;
    if (!period || !this.yearId || !this.classId || !this.sectionId || this.sectionsLoading
        || !this.sectionOptions.some(section => section.id === this.sectionId)) {
      this.data = null;
      this.lastQuery = '';
      this.queries.next(null);
      return;
    }
    const query: AttendanceRegisterQuery = {
      academicYearId: this.yearId, classId: this.classId, sectionId: this.sectionId,
      dateFrom: period.from, dateTo: period.to, page: this.page, size: this.pageSize,
      search: this.search.trim() || undefined
    };
    const key = JSON.stringify(query);
    if (key === this.lastQuery) return;
    this.lastQuery = key;
    this.queries.next(query);
  }

  private resetAndLoad(): void {
    this.page = 0;
    this.emitState();
    this.load();
  }

  cellFor(student: AttendanceRegisterStudent, date: string): AttendanceRegisterCell | undefined {
    return student.cells.find(cell => cell.date === date);
  }

  statusFor(student: AttendanceRegisterStudent, date: string): 'P' | 'A' | 'U' | '—' {
    const cell = this.cellFor(student, date);
    if (cell?.status === 'PRESENT') return 'P';
    if (cell?.status === 'ABSENT') return 'A';
    return date === this.data?.businessDate && student.currentEligible ? 'U' : '—';
  }

  showDetails(student: AttendanceRegisterStudent, cell: AttendanceRegisterCell, event?: Event): void {
    this.detailTrigger = event?.currentTarget as HTMLElement | null;
    this.selected = { student, cell };
    queueMicrotask(() => document.getElementById('attendance-register-close')?.focus());
  }

  closeDetails(): void {
    this.selected = null;
    const trigger = this.detailTrigger;
    queueMicrotask(() => trigger?.focus());
    this.detailTrigger = null;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.selected) this.closeDetails();
  }

  @HostListener('document:keydown.tab', ['$event'])
  keepDetailDialogFocus(event: Event): void {
    if (!this.selected) return;
    event.preventDefault();
    document.getElementById('attendance-register-close')?.focus();
  }

  openRecords(): void {
    if (!this.yearId || !this.classId || !this.sectionId) return;
    const period = this.period;
    if (!period) return;
    this.detailedRecords.emit({ academicYearId: this.yearId, classId: this.classId,
      sectionId: this.sectionId, dateFrom: period.from, dateTo: period.to });
  }

  percent(value: number | null): string {
    return value === null || !Number.isFinite(value) ? '—' : `${value.toFixed(1)}%`;
  }
}
