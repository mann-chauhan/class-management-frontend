import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, map, of, Subscription, switchMap } from 'rxjs';

import { PermissionService } from '../../../core/auth/permission.service';
import { ExamService } from '../services/exam.service';
import { AdminExamFilters, Exam, ExamListFilters, ExamStatus } from '../models/exam.model';
import { ExamHeroComponent } from '../shared/exam-hero/exam-hero';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { ActionFeedbackService } from '../../../core/services/action-feedback.service';
import { InlineFeedbackComponent } from '../../../shared/components/inline-feedback/inline-feedback.component';
import { PaginationComponent } from '../../../shared/components/pagination/pagination.component';
import { AcademicYearService } from '../../admin/academic/academic-years/services/academic-year.service';
import { AcademicYear } from '../../admin/academic/academic-years/academic-year.model';
import { ClassService } from '../../admin/academic/classes/class.service';
import { AcademicClass } from '../../admin/academic/classes/class.model';
import { SectionService } from '../../admin/academic/classes/section.service';
import { Section } from '../../admin/academic/classes/section.model';
import { SubjectService } from '../../admin/academic/subjects/subject.service';
import { Subject } from '../../admin/academic/subjects/subject.model';
import {
  ListNavigationContextService,
  ListNavigationRestore
} from '../../../core/services/list-navigation-context.service';

type PendingExamAction =
  | { type: 'publish'; exam: Exam }
  | { type: 'delete'; exam: Exam };

interface ExamListNavigationState {
  searchTerm: string;
  selectedStatus: ExamStatus | '';
  selectedAcademicYearId: number | null;
  selectedClassId: number | null;
  selectedSectionId: number | null;
  selectedSubjectId: number | null;
  showAdvancedFilters: boolean;
  page: number;
  pageSize: number;
}

function isExamListNavigationState(value: unknown): value is ExamListNavigationState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<ExamListNavigationState>;
  const validId = (id: unknown): boolean => id === null ||
    (typeof id === 'number' && Number.isSafeInteger(id) && id > 0);
  return typeof state.searchTerm === 'string' &&
    (state.selectedStatus === '' || state.selectedStatus === 'DRAFT' ||
      state.selectedStatus === 'PUBLISHED' || state.selectedStatus === 'CANCELLED') &&
    validId(state.selectedAcademicYearId) && validId(state.selectedClassId) &&
    validId(state.selectedSectionId) && validId(state.selectedSubjectId) &&
    typeof state.showAdvancedFilters === 'boolean' &&
    Number.isSafeInteger(state.page) && (state.page ?? -1) >= 0 &&
    Number.isSafeInteger(state.pageSize) && [10, 25, 50].includes(state.pageSize ?? 0);
}

@Component({
  selector: 'app-exam-list',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ExamHeroComponent,
    ConfirmationDialogComponent,
    InlineFeedbackComponent,
    PaginationComponent
  ],
  templateUrl: './exam-list.html',
  styleUrl: './exam-list.scss'
})
export class ExamListComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly examService = inject(ExamService);
  private readonly permissions = inject(PermissionService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly feedbackService = inject(ActionFeedbackService);
  private readonly academicYearService = inject(AcademicYearService);
  private readonly classService = inject(ClassService);
  private readonly sectionService = inject(SectionService);
  private readonly subjectService = inject(SubjectService);
  private readonly listNavigationContext = inject(ListNavigationContextService);

  readonly role = this.route.snapshot.data['examRole'] as 'ADMIN' | 'TEACHER';
  readonly baseRoute = this.role === 'ADMIN' ? '/admin/exams' : '/teacher/exams';

  exams: Exam[] = [];
  searchTerm = '';
  selectedStatus: ExamStatus | '' = '';
  selectedAcademicYearId: number | null = null;
  selectedClassId: number | null = null;
  selectedSectionId: number | null = null;
  selectedSubjectId: number | null = null;
  academicYears: AcademicYear[] = [];
  allClasses: AcademicClass[] = [];
  sections: Section[] = [];
  allSubjects: Subject[] = [];
  showAdvancedFilters = false;
  filterOptionsLoading = false;
  filterOptionsError = '';
  sectionsLoading = false;
  sectionsError = '';
  loading = false;
  busyExamId: number | null = null;
  errorMessage = '';
  mutationError = '';

  pendingAction: PendingExamAction | null = null;

get confirmationTitle(): string {
  return this.pendingAction?.type === 'publish'
    ? 'Publish exam?'
    : 'Delete draft exam?';
}

get confirmationMessage(): string {
  const action = this.pendingAction;

  if (!action) {
    return '';
  }

  return action.type === 'publish'
    ? `Publish "${action.exam.title}"? This freezes the candidate roster for this exam.`
    : `Delete draft exam "${action.exam.title}"?`;
}

get confirmationConfirmLabel(): string {
  return this.pendingAction?.type === 'publish'
    ? 'Publish'
    : 'Delete';
}

get confirmationDanger(): boolean {
  return this.pendingAction?.type === 'delete';
}

  page = 0;
  pageSize = 10;
  readonly pageSizeOptions = [10, 25, 50] as const;
  totalPages = 0;
  totalElements = 0;

  private examsSubscription?: Subscription;
  private filterOptionsSubscription?: Subscription;
  private sectionsSubscription?: Subscription;
  private pendingNavigationRestore: ListNavigationRestore<ExamListNavigationState> | null = null;
  private readonly examDateFormatter = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  ngOnInit(): void {
    const flow = this.role === 'ADMIN' ? 'admin-exams' : 'teacher-exams';
    const navigationRestore = this.listNavigationContext.restoreForReturn(
      flow,
      isExamListNavigationState
    );
    if (navigationRestore) {
      Object.assign(this, navigationRestore.state);
      this.pendingNavigationRestore = navigationRestore;
    }

    if (this.isAdmin) {
      this.loadAdminFilterOptions();
    }
    this.loadExams();
  }

  ngOnDestroy(): void {
    this.examsSubscription?.unsubscribe();
    this.filterOptionsSubscription?.unsubscribe();
    this.sectionsSubscription?.unsubscribe();
  }

  get isAdmin(): boolean {
    return this.role === 'ADMIN';
  }

  get canCreate(): boolean {
    return this.isAdmin || this.permissions.hasPermission('EXAM_CREATE');
  }

  get canEdit(): boolean {
    return this.isAdmin || this.permissions.hasPermission('EXAM_EDIT');
  }

  get canPublish(): boolean {
    return this.isAdmin || this.permissions.hasPermission('EXAM_PUBLISH');
  }

  get availableClasses(): AcademicClass[] {
    if (this.selectedAcademicYearId === null) {
      return this.allClasses;
    }

    return this.allClasses.filter(item => item.academicYearId === this.selectedAcademicYearId);
  }

  get availableSubjects(): Subject[] {
    if (this.selectedClassId === null) {
      return this.allSubjects;
    }

    return this.allSubjects.filter(item => item.classId === this.selectedClassId);
  }

  get hasActiveFilters(): boolean {
    return Boolean(
      this.searchTerm.trim() ||
      this.selectedStatus ||
      this.selectedAcademicYearId !== null ||
      this.selectedClassId !== null ||
      this.selectedSectionId !== null ||
      this.selectedSubjectId !== null
    );
  }

  get showingFrom(): number {
    return this.totalElements === 0 ? 0 : (this.page * this.pageSize) + 1;
  }

  get showingTo(): number {
    return this.totalElements === 0
      ? 0
      : Math.min((this.page * this.pageSize) + this.exams.length, this.totalElements);
  }

  formatExamDate(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
      return value;
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day, 12);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return value;
    }

    return this.examDateFormatter.format(date);
  }

  private loadAdminFilterOptions(): void {
    this.filterOptionsLoading = true;
    this.filterOptionsError = '';
    this.filterOptionsSubscription?.unsubscribe();
    this.filterOptionsSubscription = forkJoin({
      years: this.loadAllAcademicYearOptions(),
      classes: this.classService.getClasses(),
      subjects: this.subjectService.getSubjects()
    }).subscribe({
      next: result => {
        this.academicYears = result.years;
        this.allClasses = result.classes.data ?? [];
        this.allSubjects = result.subjects.data ?? [];
        this.filterOptionsLoading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.filterOptionsError = 'Filter options could not be loaded.';
        this.filterOptionsLoading = false;
        this.cdr.markForCheck();
      }
    });
  }

  private loadAllAcademicYearOptions() {
    const pageSize = 100;
    return this.academicYearService.getAll(0, pageSize).pipe(
      switchMap(firstPage => {
        const firstPageYears = firstPage.data?.content ?? [];
        const totalPages = firstPage.data?.totalPages ?? 1;
        if (totalPages <= 1) {
          return of(firstPageYears);
        }

        const remainingPages = Array.from(
          { length: totalPages - 1 },
          (_, index) => this.academicYearService.getAll(index + 1, pageSize)
        );

        return forkJoin(remainingPages).pipe(
          map(pages => [
            ...firstPageYears,
            ...pages.flatMap(page => page.data?.content ?? [])
          ])
        );
      })
    );
  }

  loadExams(): void {
    this.loading = true;
    this.errorMessage = '';

    const filters: ExamListFilters = {
      search: this.searchTerm.trim() || undefined,
      status: this.selectedStatus || undefined,
      page: this.page,
      size: this.pageSize,
      sortBy: 'examDate',
      sortDirection: 'desc' as const
    };

    const adminFilters: AdminExamFilters = {
      ...filters,
      academicYearId: this.selectedAcademicYearId ?? undefined,
      classId: this.selectedClassId ?? undefined,
      sectionId: this.selectedSectionId ?? undefined,
      subjectId: this.selectedSubjectId ?? undefined
    };

    const request$ = this.isAdmin
      ? this.examService.getAdminExams(adminFilters)
      : this.examService.getTeacherExams(filters);

    this.examsSubscription?.unsubscribe();
    this.examsSubscription = request$.subscribe({
      next: response => {
        const result = response.data;

        const lastAvailablePage = Math.max((result?.totalPages ?? 0) - 1, 0);
        if (this.page > lastAvailablePage) {
          this.page = lastAvailablePage;
          this.loadExams();
          return;
        }

        this.exams = result?.content ?? [];
        this.totalPages = result?.totalPages ?? 0;
        this.totalElements = result?.totalElements ?? 0;
        this.page = result?.number ?? this.page;
        this.loading = false;
        this.cdr.markForCheck();
        this.restoreListNavigationPresentation();
      },
      error: error => {
        this.exams = [];
        this.totalPages = 0;
        this.totalElements = 0;
        this.errorMessage =
          error?.error?.message || 'Could not load exams. Please try again.';
        this.loading = false;
        this.cdr.markForCheck();
        this.restoreListNavigationPresentation();
      }
    });
  }

  search(): void {
    this.page = 0;
    this.loadExams();
  }

  changeStatus(status: ExamStatus | ''): void {
    this.selectedStatus = status;
    this.page = 0;
    this.loadExams();
  }

  changeAcademicYear(academicYearId: number | null): void {
    this.selectedAcademicYearId = academicYearId;

    const selectedClass = this.allClasses.find(item => item.id === this.selectedClassId);
    if (
      selectedClass &&
      academicYearId !== null &&
      selectedClass.academicYearId !== academicYearId
    ) {
      this.selectedClassId = null;
      this.selectedSectionId = null;
      this.selectedSubjectId = null;
      this.clearSectionOptions();
    }

    this.page = 0;
    this.loadExams();
  }

  changeClass(classId: number | null): void {
    this.selectedClassId = classId;
    this.selectedSectionId = null;
    this.selectedSubjectId = null;
    this.loadSectionsForSelectedClass();
    this.page = 0;
    this.loadExams();
  }

  changeSection(sectionId: number | null): void {
    if (
      sectionId !== null &&
      (this.selectedClassId === null || !this.sections.some(section => section.id === sectionId))
    ) {
      return;
    }

    this.selectedSectionId = sectionId;
    this.page = 0;
    this.loadExams();
  }

  changeSubject(subjectId: number | null): void {
    this.selectedSubjectId = subjectId;
    this.page = 0;
    this.loadExams();
  }

  changePageSize(sizeValue: number | string): void {
    const size = Number(sizeValue);
    if (!this.pageSizeOptions.includes(size as (typeof this.pageSizeOptions)[number])) {
      return;
    }

    this.pageSize = size;
    this.page = 0;
    this.loadExams();
  }

  clearFilters(): void {
    this.searchTerm = '';
    this.selectedStatus = '';
    this.selectedAcademicYearId = null;
    this.selectedClassId = null;
    this.selectedSectionId = null;
    this.selectedSubjectId = null;
    this.showAdvancedFilters = false;
    this.clearSectionOptions();
    this.page = 0;
    this.loadExams();
  }

  retryFilterOptions(): void {
    if (this.isAdmin) {
      this.loadAdminFilterOptions();
    }
  }

  retrySections(): void {
    if (this.selectedClassId !== null) {
      this.loadSectionsForSelectedClass();
    }
  }

  private loadSectionsForSelectedClass(): void {
    this.clearSectionOptions();
    const classId = this.selectedClassId;
    if (classId === null) {
      return;
    }

    this.sectionsLoading = true;
    this.sectionsSubscription = this.sectionService.getSections(classId).subscribe({
      next: response => {
        this.sections = response.data ?? [];
        this.sectionsLoading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.sectionsError = 'Sections could not be loaded for this class.';
        this.sectionsLoading = false;
        this.cdr.markForCheck();
      }
    });
  }

  private clearSectionOptions(): void {
    this.sectionsSubscription?.unsubscribe();
    this.sections = [];
    this.sectionsLoading = false;
    this.sectionsError = '';
  }

  statusLabel(status: string): string {
    const labels: Record<ExamStatus, string> = {
      DRAFT: 'Draft',
      PUBLISHED: 'Published',
      CANCELLED: 'Cancelled'
    };

    if (Object.hasOwn(labels, status)) {
      return labels[status as ExamStatus];
    }

    const readable = status
      .split('_')
      .filter(Boolean)
      .map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ');
    return readable || 'Unknown status';
  }

  statusBadgeClass(status: string): string {
    return ['DRAFT', 'PUBLISHED', 'CANCELLED'].includes(status)
      ? `status-${status.toLowerCase()}`
      : 'status-unknown';
  }

  goToPage(nextPage: number): void {
    if (nextPage < 0 || nextPage >= this.totalPages) {
      return;
    }
    this.page = nextPage;
    this.loadExams();
  }

  createExam(): void {
    this.router.navigate([this.baseRoute, 'create']);
  }

  get canManageMarks(): boolean {
    return this.isAdmin || this.permissions.hasPermission('EXAM_MARKS_MANAGE');
  }

  manageMarks(exam: Exam): void {
    if (exam.status !== 'PUBLISHED' || !this.canManageMarks) {
      return;
    }
    this.listNavigationContext.capture(
      this.role === 'ADMIN' ? 'admin-exams' : 'teacher-exams',
      {
        searchTerm: this.searchTerm,
        selectedStatus: this.selectedStatus,
        selectedAcademicYearId: this.selectedAcademicYearId,
        selectedClassId: this.selectedClassId,
        selectedSectionId: this.selectedSectionId,
        selectedSubjectId: this.selectedSubjectId,
        showAdvancedFilters: this.showAdvancedFilters,
        page: this.page,
        pageSize: this.pageSize
      },
      `exam-marks-trigger-${exam.id}`
    );
    this.router.navigate([this.baseRoute, exam.id, 'marks']);
  }

  private restoreListNavigationPresentation(): void {
    const context = this.pendingNavigationRestore;
    if (!context) return;
    this.pendingNavigationRestore = null;
    this.listNavigationContext.restoreScrollAndFocus(context, 'exam-schedule-title');
  }

  editExam(exam: Exam): void {
    if (exam.status !== 'DRAFT' || !this.canEdit) {
      return;
    }
    this.router.navigate([this.baseRoute, exam.id, 'edit']);
  }

publishExam(exam: Exam): void {
  if (
    exam.status !== 'DRAFT' ||
    !this.canPublish ||
    this.busyExamId !== null ||
    this.pendingAction !== null
  ) {
    return;
  }

  this.pendingAction = {
    type: 'publish',
    exam
  };
}

deleteExam(exam: Exam): void {
  if (
    exam.status !== 'DRAFT' ||
    !this.canEdit ||
    this.busyExamId !== null ||
    this.pendingAction !== null
  ) {
    return;
  }

  this.pendingAction = {
    type: 'delete',
    exam
  };
}

  cancelPendingAction(): void {
  if (this.busyExamId !== null) {
    return;
  }

    this.pendingAction = null;
    this.mutationError = '';
}

  confirmPendingAction(): void {
  const action = this.pendingAction;

  if (!action || this.busyExamId !== null) {
    return;
  }

  const exam = action.exam;

  this.busyExamId = exam.id;
  this.mutationError = '';

  const handleSuccess = (response: { message?: string }): void => {
    this.busyExamId = null;
    this.pendingAction = null;
    this.feedbackService.show({
      kind: 'success',
      message: response.message || (action.type === 'publish' ? 'Exam published successfully.' : 'Exam deleted successfully.')
    });

    if (
      action.type === 'delete' &&
      this.exams.length === 1 &&
      this.page > 0
    ) {
      this.page--;
    }

    this.loadExams();
  };

  const handleError = (error: unknown): void => {
    const apiError = error as {
      error?: {
        message?: string;
      };
    };

    this.mutationError =
      apiError?.error?.message ||
      (action.type === 'publish'
        ? 'Could not publish the exam.'
        : 'Could not delete the exam.');

    this.busyExamId = null;
    this.cdr.markForCheck();
  };

  if (action.type === 'publish') {
    if (this.isAdmin) {
      this.examService.publishAdminExam(exam.id).subscribe({
        next: handleSuccess,
        error: handleError
      });
    } else {
      this.examService.publishTeacherExam(exam.id).subscribe({
        next: handleSuccess,
        error: handleError
      });
    }

    return;
  }

  if (this.isAdmin) {
    this.examService.deleteAdminExam(exam.id).subscribe({
      next: handleSuccess,
      error: handleError
    });
  } else {
    this.examService.deleteTeacherExam(exam.id).subscribe({
      next: handleSuccess,
      error: handleError
    });
  }
}

  trackExam(_: number, exam: Exam): number {
    return exam.id;
  }
}
