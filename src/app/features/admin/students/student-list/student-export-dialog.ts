import { CommonModule } from '@angular/common';
import {
  Component,
  ChangeDetectorRef,
  inject,
  OnDestroy,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SearchableSelectorComponent, SelectorOption, SelectorValue } from '../../../../shared/components/searchable-selector/searchable-selector';
import { Subscription, Subject, timer, switchMap, catchError, of } from 'rxjs';

import {
  StudentService,
  StudentExportCustomFilters,
  StudentExportOptions,
  StudentCredentialExportColumn,
  StudentCredentialExportScope
} from '../services/student.service';

export interface StudentExportColumnOption {
  key: StudentCredentialExportColumn;
  label: string;
  standard: boolean;
}

export interface StudentExportColumnGroup {
  label: string;
  columns: StudentExportColumnOption[];
}

@Component({
  selector: 'app-student-export-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, SearchableSelectorComponent],
  templateUrl: './student-export-dialog.html',
  styleUrl: './student-export-dialog.scss'
})
export class StudentExportDialogComponent implements OnDestroy {
  private readonly studentService = inject(StudentService);
  private readonly cdr = inject(ChangeDetectorRef);
  customFilters: StudentExportCustomFilters = {};
  options: StudentExportOptions | null = null;
  optionsLoading = false;
  customError = '';
  matchingCount: number | null = null;
  countLoading = false;
  private optionsSubscription?: Subscription;
  private readonly countChanges = new Subject<StudentExportCustomFilters | null>();
  private readonly countSubscription = this.countChanges.pipe(
    switchMap(filters => filters === null ? of(null) : timer(300).pipe(
      switchMap(() => this.studentService.countExportStudents(filters)),
      catchError(() => of({ count: -1 }))
    ))
  ).subscribe(result => {
    this.countLoading = false;
    this.matchingCount = result && result.count >= 0 ? result.count : null;
    if (result?.count === -1) this.customError = 'Unable to count matching students. Check filters and try again.';
    this.cdr.markForCheck();
  });
  @Output() readonly customFiltersChange = new EventEmitter<StudentExportCustomFilters>();

  get availableClasses() {
    return (this.options?.classes ?? []).filter(c => !this.customFilters.academicYearId || c.parentId === this.customFilters.academicYearId);
  }
  get availableSections() {
    const classes = this.customFilters.classIds?.length ? this.customFilters.classIds : this.availableClasses.map(c => c.id);
    return (this.options?.sections ?? []).filter(s => s.parentId !== null && classes.includes(s.parentId));
  }
  readonly categoryOptions: Record<string, SelectorOption[]> = {
    activeValues: [{ value: true, label: 'Active' }, { value: false, label: 'Inactive' }],
    genders: ['Male', 'Female'].map(value => ({ value, label: value })),
    loginMethods: [{ value: 'PIN', label: 'PIN' }, { value: 'PASSWORD', label: 'PASSWORD (historical)' }],
    credentialStatuses: ['ACTIVE', 'REVOKED', 'NOT_PROVISIONED', 'LEGACY_REQUIRES_REPROVISIONING', 'INELIGIBLE', 'UNAVAILABLE'].map(value => ({ value, label: value.replaceAll('_', ' ') })),
    feeStatuses: ['PAID', 'PARTIALLY_PAID', 'UNPAID'].map(value => ({ value, label: value.replaceAll('_', ' ') }))
  };
  readonly categories = [
    { key: 'activeValues', label: 'Student status', placeholder: 'All student statuses' },
    { key: 'genders', label: 'Gender', placeholder: 'All genders' },
    { key: 'loginMethods', label: 'Login method', placeholder: 'All login methods' },
    { key: 'credentialStatuses', label: 'Credential status', placeholder: 'All credential statuses' },
    { key: 'feeStatuses', label: 'Fee status', placeholder: 'All fee statuses' }
  ];
  academicOptions(kind: 'academicYears' | 'classes' | 'sections' | 'schools'): SelectorOption[] {
    const rows = kind === 'classes' ? this.availableClasses : kind === 'sections' ? this.availableSections : this.options?.[kind] ?? [];
    return rows.map(row => {
      const parent = kind === 'classes' ? this.options?.academicYears.find(p => p.id === row.parentId)?.name
        : kind === 'sections' ? this.options?.classes.filter(p => p.id === row.parentId).map(p => `${p.name} · ${this.options?.academicYears.find(y => y.id === p.parentId)?.name ?? 'Academic year'}`)[0] : null;
      return { value: row.id, label: parent ? `${row.name} — ${parent}` : row.name };
    });
  }
  valuesFor(key: string): SelectorValue[] { return ((this.customFilters as Record<string, unknown>)[key] ?? []) as SelectorValue[]; }
  updateValues(key: string, values: SelectorValue[]): void {
    this.customFilters = { ...this.customFilters, [key]: values };
    const scalar: Record<string, string> = { activeValues: 'active', genders: 'gender', loginMethods: 'loginMethod', credentialStatuses: 'credentialStatus', feeStatuses: 'feeStatus' };
    if (scalar[key]) delete (this.customFilters as Record<string, unknown>)[scalar[key]];
    this.filtersChanged(key === 'classIds' ? 'class' : undefined);
  }
  updateYear(values: SelectorValue[]): void { this.customFilters = { ...this.customFilters, academicYearId: values.length ? Number(values[0]) : null }; this.filtersChanged('year'); }
  get appliedFilters(): { key: string; label: string }[] {
    const entries = Object.entries(this.customFilters).filter(([, v]) => Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '' && v !== false);
    return entries.map(([key, value]) => ({ key, label: key === 'search' ? 'Search' : key === 'academicYearId' ? 'Academic year' : key === 'missingSchool' ? 'Missing school' : `${this.categories.find(c => c.key === key)?.label ?? ({classIds:'Classes',sectionIds:'Sections',schoolIds:'Schools'} as Record<string,string>)[key] ?? key}: ${Array.isArray(value) ? value.length : 'selected'}` }));
  }
  removeFilter(key: string): void {
    this.customFilters = { ...this.customFilters };
    delete (this.customFilters as Record<string, unknown>)[key];
    this.filtersChanged(key === 'academicYearId' ? 'year' : key === 'classIds' ? 'class' : undefined);
  }
  get filterSummary(): string {
    const f = this.customFilters;
    return [f.academicYearId ? '1 academic year' : '', f.classIds?.length ? `${f.classIds.length} classes` : '',
      f.sectionIds?.length ? `${f.sectionIds.length} sections` : '', f.schoolIds?.length ? `${f.schoolIds.length} schools` : '',
      f.missingSchool ? 'Missing school included' : '', f.active != null ? (f.active ? 'Active' : 'Inactive') : '',
      f.gender, f.loginMethod, f.credentialStatus, f.feeStatus, f.search ? 'Search applied' : ''].filter(Boolean).join(' · ') || 'All students in my institution';
  }
  selectScope(scope: StudentCredentialExportScope): void {
    this.scope = scope;
    this.scopeChange.emit(scope);
    this.errorCleared.emit();
    if (scope === 'CUSTOM') this.loadCustomOptions();
    else this.countChanges.next(null);
  }
  loadCustomOptions(): void {
    this.optionsSubscription?.unsubscribe();
    this.optionsLoading = true;
    this.customError = '';
    this.optionsSubscription = this.studentService.getExportFilterOptions().subscribe({
      next: options => { this.options = options; this.optionsLoading = false; if (this.scope === 'CUSTOM') this.filtersChanged(); this.cdr.markForCheck(); },
      error: () => { this.optionsLoading = false; this.options = null; this.matchingCount = null; this.customError = 'Unable to load export filters.'; this.cdr.markForCheck(); }
    });
  }
  filtersChanged(dependency?: 'year' | 'class'): void {
    if (dependency === 'year') { this.customFilters.classIds = []; this.customFilters.sectionIds = []; }
    if (dependency === 'class') this.customFilters.sectionIds = (this.customFilters.sectionIds ?? []).filter(id => this.availableSections.some(section => section.id === id));
    this.customError = '';
    this.errorCleared.emit();
    this.matchingCount = null;
    this.countLoading = true;
    const filters = structuredClone(this.customFilters);
    this.customFiltersChange.emit(filters);
    this.countChanges.next(filters);
    this.cdr.markForCheck();
  }
  resetFilters(): void { this.customFilters = {}; this.filtersChanged(); }
  ngOnDestroy(): void { this.optionsSubscription?.unsubscribe(); this.countSubscription.unsubscribe(); }

  @ViewChild('dialog') private dialog?: ElementRef<HTMLDialogElement>;

  @Input() exporting = false;
  @Input() scope: StudentCredentialExportScope = 'FILTERED';
  @Input() statusFilter: 'ALL' | 'ACTIVE' | 'INACTIVE' = 'ALL';
  @Input() selectedStudentCount = 0;
  @Input() selectedColumns: StudentCredentialExportColumn[] = [];
  @Input() columnGroups: StudentExportColumnGroup[] = [];
  @Input() secretCodeConfirmed = false;
  @Input() errorMessage = '';

  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly scopeChange = new EventEmitter<StudentCredentialExportScope>();
  @Output() readonly statusFilterChange = new EventEmitter<'ALL' | 'ACTIVE' | 'INACTIVE'>();
  @Output() readonly columnToggle = new EventEmitter<StudentCredentialExportColumn>();
  @Output() readonly selectAllStandard = new EventEmitter<void>();
  @Output() readonly clearSelection = new EventEmitter<void>();
  @Output() readonly secretCodeConfirmationChange = new EventEmitter<boolean>();
  @Output() readonly errorCleared = new EventEmitter<void>();
  @Output() readonly download = new EventEmitter<void>();

  open(): void {
    const dialog = this.dialog?.nativeElement;
    if (dialog && !dialog.open) dialog.showModal();
    this.loadCustomOptions();
  }

  close(): void {
    const dialog = this.dialog?.nativeElement;
    if (dialog?.open) {
      dialog.close();
    } else {
      this.closed.emit();
    }
  }

  isColumnSelected(key: StudentCredentialExportColumn): boolean {
    return this.selectedColumns.includes(key);
  }

  get secretCodeSelected(): boolean {
    return this.isColumnSelected('SECRET_CODE');
  }

  get downloadDisabled(): boolean {
    return this.exporting || !this.selectedColumns.length ||
      (this.scope === 'CUSTOM' && (this.optionsLoading || !this.options || this.countLoading || this.matchingCount === null || this.matchingCount === 0 || this.matchingCount > 500 || !!this.customError)) ||
      (this.scope === 'SELECTED' && !this.selectedStudentCount) ||
      (this.secretCodeSelected && (!this.secretCodeConfirmed || this.optionsLoading || !this.options || this.options.secretCodeExportAvailable === false));
  }

  onDialogCancel(event: Event): void {
    event.preventDefault();
    this.close();
  }

  onDialogClosed(): void {
    this.countChanges.next(null);
    this.optionsSubscription?.unsubscribe();
    this.closed.emit();
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === this.dialog?.nativeElement) this.close();
  }
}
