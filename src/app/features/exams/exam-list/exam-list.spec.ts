
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';

import { ExamListComponent } from './exam-list';
import { ExamService } from '../services/exam.service';
import { AdminExamFilters, Exam, ExamListFilters } from '../models/exam.model';
import { PermissionService } from '../../../core/auth/permission.service';
import { ActionFeedbackService } from '../../../core/services/action-feedback.service';
import { AcademicYearService } from '../../admin/academic/academic-years/services/academic-year.service';
import { ClassService } from '../../admin/academic/classes/class.service';
import { SectionService } from '../../admin/academic/classes/section.service';
import { SubjectService } from '../../admin/academic/subjects/subject.service';
import { ListNavigationContextService } from '../../../core/services/list-navigation-context.service';

const draftExam: Exam = {
  id: 7,
  academicYearId: 1,
  academicYearName: '2026-27',
  classId: 1,
  className: 'Class 8',
  sectionId: 1,
  sectionName: 'A',
  subjectId: 1,
  subjectName: 'Mathematics',
  subjectCode: 'MATH',
  createdByUserId: 1,
  creatorType: 'ADMIN',
  teacherAssignmentId: null,
  title: 'Chapter 2',
  description: null,
  examDate: '2026-11-10',
  maximumMarks: 100,
  status: 'DRAFT',
  createdAt: '2026-11-01T10:00:00',
  updatedAt: '2026-11-01T10:00:00',
  publishedAt: null,
  publishedByUserId: null,
  version: 0
};

const emptyPage = {
  content: [] as Exam[],
  totalElements: 0,
  totalPages: 1,
  number: 0,
  size: 20,
  numberOfElements: 0,
  first: true,
  last: true,
  empty: true
};

const createExamServiceMock = () => ({
  getAdminExams: vi.fn((_filters?: AdminExamFilters) => of({
    success: true,
    message: 'Loaded',
    data: emptyPage
  })),

  getTeacherExams: vi.fn((_filters?: ExamListFilters) => of({
    success: true,
    message: 'Loaded',
    data: emptyPage
  })),

  publishAdminExam: vi.fn(() => of({
    success: true,
    message: 'Published',
    data: { ...draftExam, status: 'PUBLISHED' as const }
  })),

  publishTeacherExam: vi.fn(() => of({
    success: true,
    message: 'Published',
    data: { ...draftExam, status: 'PUBLISHED' as const }
  })),

  deleteAdminExam: vi.fn(() => of({
    success: true,
    message: 'Deleted',
    data: undefined
  })),

  deleteTeacherExam: vi.fn(() => of({
    success: true,
    message: 'Deleted',
    data: undefined
  }))
});

const makeExamPage = (
  content: Exam[],
  totalElements = content.length,
  totalPages = Math.ceil(totalElements / 10),
  number = 0,
  size = 10
) => ({
  ...emptyPage,
  content,
  totalElements,
  totalPages,
  number,
  size,
  numberOfElements: content.length,
  empty: content.length === 0,
  first: number === 0,
  last: number >= totalPages - 1
});

describe('ExamListComponent confirmation workflows', () => {
  let fixture: ComponentFixture<ExamListComponent>;
  let component: ExamListComponent;

  let examService: ReturnType<typeof createExamServiceMock>;

  let route: {
    snapshot: {
      data: {
        examRole: 'ADMIN' | 'TEACHER';
      };
    };
  };

  let router: {
    navigate: ReturnType<typeof vi.fn>;
  };
  let permissions: { hasPermission: ReturnType<typeof vi.fn> };
  let academicYearService: { getAll: ReturnType<typeof vi.fn> };
  let classService: { getClasses: ReturnType<typeof vi.fn> };
  let sectionService: { getSections: ReturnType<typeof vi.fn> };
  let subjectService: { getSubjects: ReturnType<typeof vi.fn> };
  let feedbackService: { show: ReturnType<typeof vi.fn> };
  let navigationContext: {
    capture: ReturnType<typeof vi.fn>;
    restoreForReturn: ReturnType<typeof vi.fn>;
    restoreScrollAndFocus: ReturnType<typeof vi.fn>;
  };

  const createComponent = (
    role: 'ADMIN' | 'TEACHER' = 'ADMIN'
  ): void => {
    route.snapshot.data.examRole = role;

    fixture = TestBed.createComponent(ExamListComponent);
    component = fixture.componentInstance;

    fixture.detectChanges(false);
  };

  beforeEach(async () => {
    route = {
      snapshot: {
        data: {
          examRole: 'ADMIN'
        }
      }
    };

    router = {
      navigate: vi.fn()
    };
    navigationContext = {
      capture: vi.fn(),
      restoreForReturn: vi.fn(() => null),
      restoreScrollAndFocus: vi.fn()
    };

    examService = createExamServiceMock();
    feedbackService = { show: vi.fn() };
    permissions = { hasPermission: vi.fn(() => true) };
    academicYearService = {
      getAll: vi.fn((_page = 0, _size = 100) => of({
        data: {
          content: [
            {
              id: 1,
              name: '2026-27',
              startDate: '2026-04-01',
              endDate: '2027-03-31',
              isActive: true,
              isCurrent: true,
              createdAt: '2026-01-01T00:00:00',
              updatedAt: '2026-01-01T00:00:00'
            },
            {
              id: 2,
              name: '2025-26',
              startDate: '2025-04-01',
              endDate: '2026-03-31',
              isActive: false,
              isCurrent: false,
              createdAt: '2025-01-01T00:00:00',
              updatedAt: '2025-01-01T00:00:00'
            }
          ]
        }
      }))
    };
    classService = {
      getClasses: vi.fn(() => of({
        data: [
          { id: 1, name: 'Class 8', academicYearId: 1, sections: [] },
          { id: 2, name: 'Class 9', academicYearId: 2, sections: [] }
        ]
      }))
    };
    sectionService = {
      getSections: vi.fn((classId: number) => of({
        data: classId === 1
          ? [{ id: 11, classId: 1, name: 'A', createdAt: '', updatedAt: '' }]
          : [{ id: 12, classId: 2, name: 'B', createdAt: '', updatedAt: '' }]
      }))
    };
    subjectService = {
      getSubjects: vi.fn(() => of({
        data: [
          { id: 21, name: 'Mathematics', code: 'MATH', classId: 1, className: 'Class 8', academicYear: '2026-27' },
          { id: 22, name: 'Biology', code: 'BIO', classId: 2, className: 'Class 9', academicYear: '2025-26' }
        ]
      }))
    };

    await TestBed.configureTestingModule({
      imports: [ExamListComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: route
        },
        {
          provide: Router,
          useValue: router
        },
        {
          provide: ListNavigationContextService,
          useValue: navigationContext
        },
        {
          provide: ExamService,
          useValue: examService
        },
        {
          provide: PermissionService,
          useValue: permissions
        },
        {
          provide: AcademicYearService,
          useValue: academicYearService
        },
        {
          provide: ClassService,
          useValue: classService
        },
        {
          provide: SectionService,
          useValue: sectionService
        },
        {
          provide: SubjectService,
          useValue: subjectService
        },
        {
          provide: ActionFeedbackService,
          useValue: feedbackService
        }
      ]
    }).compileComponents();
  });

  it('preserves the original illustrated header and uses the CMS primary create action', () => {
    createComponent();
    fixture.detectChanges(false);

    const illustration = fixture.nativeElement.querySelector('.exam-hero-illustration img') as HTMLImageElement;
    const createButton = fixture.nativeElement.querySelector('.exam-hero-actions .primary-btn') as HTMLButtonElement;

    expect(illustration.getAttribute('src')).toBe('/assets/images/Modern%20Exam%20Dashboard%20Illustration.png');
    expect(createButton.textContent).toContain('Create Exam');
    expect(createButton.querySelector('svg path')?.getAttribute('d')).toBe('M12 5v14M5 12h14');
  });

  it('renders exam details, exact decimal marks, a stable date and the permitted Manage Marks action', () => {
    const publishedExam: Exam = {
      ...draftExam,
      title: 'Final assessment',
      description: 'A detailed examination description that remains available in full from the row.',
      examDate: '2026-11-10',
      maximumMarks: 49.81,
      status: 'PUBLISHED'
    };
    examService.getAdminExams.mockReturnValue(of({
      success: true,
      message: 'Loaded',
      data: makeExamPage([publishedExam, draftExam], 2, 1)
    }));

    createComponent();
    fixture.detectChanges(false);

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.exam-title')?.textContent?.trim()).toBe('Final assessment');
    expect(root.querySelector('.exam-description')?.textContent?.trim()).toBe(publishedExam.description);
    expect(root.querySelector('.exam-description')?.getAttribute('title')).toBe(publishedExam.description);
    expect(root.querySelector('.date-cell')?.textContent?.trim()).toBe('10 Nov 2026');
    expect(Array.from(root.querySelectorAll('.maximum-marks')).map(value => value.textContent?.trim()))
      .toEqual(['49.81', '100']);
    expect(root.querySelector('.status-column .status')?.textContent?.trim()).toBe('Published');
    expect(root.querySelector('.marks-btn')?.textContent).toContain('Manage Marks');
    expect(root.querySelector('.marks-btn svg use')?.getAttribute('href')).toBe('#sidebar-icon-clipboard-check');
    expect(root.querySelector('.pagination-info')?.textContent?.replace(/\s+/g, ' ').trim())
      .toContain('Showing 1 – 2 of 2 examinations');
  });

  it('maps supported statuses semantically and keeps an unknown status neutral and readable', () => {
    createComponent();

    expect(component.statusLabel('DRAFT')).toBe('Draft');
    expect(component.statusBadgeClass('DRAFT')).toBe('status-draft');
    expect(component.statusLabel('PUBLISHED')).toBe('Published');
    expect(component.statusBadgeClass('PUBLISHED')).toBe('status-published');
    expect(component.statusLabel('CANCELLED')).toBe('Cancelled');
    expect(component.statusBadgeClass('CANCELLED')).toBe('status-cancelled');
    expect(component.statusLabel('AWAITING_REVIEW')).toBe('Awaiting Review');
    expect(component.statusBadgeClass('AWAITING_REVIEW')).toBe('status-unknown');
  });

  it('sends search, status and supported admin scope filters to the server and resets pagination', () => {
    createComponent();
    component.page = 4;
    component.searchTerm = '  Biology  ';
    component.selectedStatus = 'PUBLISHED';
    component.selectedAcademicYearId = 2;
    component.selectedClassId = 2;
    component.selectedSectionId = 11;
    component.selectedSubjectId = 22;

    component.search();

    expect(component.page).toBe(0);
    expect(examService.getAdminExams).toHaveBeenLastCalledWith(expect.objectContaining({
      search: 'Biology',
      status: 'PUBLISHED',
      academicYearId: 2,
      classId: 2,
      sectionId: 11,
      subjectId: 22,
      page: 0,
      size: 10,
      sortBy: 'examDate',
      sortDirection: 'desc'
    }));
    expect(academicYearService.getAll).toHaveBeenCalledWith(0, 100);
  });

  it('clears dependent section and subject filters when the selected class or year changes', () => {
    createComponent();
    component.selectedClassId = 1;
    component.selectedSectionId = 11;
    component.selectedSubjectId = 21;
    component.page = 3;

    component.changeAcademicYear(2);

    expect(component.page).toBe(0);
    expect(component.selectedClassId).toBeNull();
    expect(component.selectedSectionId).toBeNull();
    expect(component.selectedSubjectId).toBeNull();
    expect(component.sections).toEqual([]);
    expect(examService.getAdminExams).toHaveBeenLastCalledWith(expect.objectContaining({
      academicYearId: 2,
      classId: undefined,
      sectionId: undefined,
      subjectId: undefined
    }));

    component.changeClass(2);
    expect(sectionService.getSections).toHaveBeenCalledWith(2);
    expect(component.selectedSectionId).toBeNull();
    expect(component.selectedSubjectId).toBeNull();
    expect(examService.getAdminExams).toHaveBeenLastCalledWith(expect.objectContaining({ classId: 2 }));
  });

  it('loads every paginated admin academic-year option', () => {
    const year = (id: number) => ({
      id,
      name: `Year ${id}`,
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      isActive: id === 1,
      isCurrent: id === 1,
      createdAt: '2026-01-01T00:00:00',
      updatedAt: '2026-01-01T00:00:00'
    });
    academicYearService.getAll.mockImplementation((page = 0) => of({
      data: {
        content: page === 0 ? [year(1)] : [year(2)],
        totalPages: 2
      }
    }));

    createComponent();

    expect(academicYearService.getAll).toHaveBeenCalledWith(0, 100);
    expect(academicYearService.getAll).toHaveBeenCalledWith(1, 100);
    expect(component.academicYears.map(item => item.id)).toEqual([1, 2]);
  });

  it('keeps section options dependent on the selected class and supports compact advanced filters', () => {
    createComponent();
    fixture.detectChanges(false);

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelectorAll('#exam-class-filter option')).toHaveLength(3);
    expect(root.querySelector('#exam-advanced-filters')).toBeNull();
    expect(root.querySelector('.filter-toggle-btn')?.getAttribute('aria-expanded')).toBe('false');

    (root.querySelector('.filter-toggle-btn') as HTMLButtonElement).click();
    fixture.detectChanges(false);

    expect(root.querySelector('#exam-year-filter')).not.toBeNull();
    expect(root.querySelector('#exam-section-filter')).not.toBeNull();
    expect(root.querySelector('#exam-subject-filter')).not.toBeNull();
    expect(component.selectedClassId).toBeNull();
    expect(root.querySelectorAll('#exam-section-filter option')).toHaveLength(1);
    expect(root.querySelector('.filter-toggle-btn')?.getAttribute('aria-expanded')).toBe('true');

    component.changeClass(2);
    fixture.detectChanges(false);
    expect(sectionService.getSections).toHaveBeenCalledWith(2);
    expect(Array.from(root.querySelectorAll('#exam-section-filter option')).map(option => option.textContent?.trim()))
      .toEqual(['All sections', 'B']);
  });

  it('uses supported page sizes, accurate page ranges and blocks out-of-range navigation', () => {
    createComponent();
    component.page = 2;
    component.pageSize = 10;
    component.totalElements = 27;
    component.totalPages = 3;
    component.exams = Array.from({ length: 7 }, (_, index) => ({ ...draftExam, id: index + 1 }));

    expect(component.showingFrom).toBe(21);
    expect(component.showingTo).toBe(27);
    component.changePageSize(25);
    expect(component.page).toBe(0);
    expect(component.pageSize).toBe(25);
    expect(examService.getAdminExams).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0, size: 25 }));

    const callsBeforeInvalidSize = examService.getAdminExams.mock.calls.length;
    component.changePageSize(20);
    expect(component.pageSize).toBe(25);
    expect(examService.getAdminExams).toHaveBeenCalledTimes(callsBeforeInvalidSize);

    component.totalPages = 2;
    const callsBeforeInvalidPage = examService.getAdminExams.mock.calls.length;
    component.goToPage(2);
    expect(examService.getAdminExams).toHaveBeenCalledTimes(callsBeforeInvalidPage);
  });

  it('recovers to the last available page when the current page becomes invalid', () => {
    createComponent();
    examService.getAdminExams
      .mockReturnValueOnce(of({
        success: true,
        message: 'Loaded',
        data: makeExamPage([], 0, 0, 3)
      }))
      .mockReturnValueOnce(of({
        success: true,
        message: 'Loaded',
        data: makeExamPage([], 0, 0, 0)
      }));
    component.page = 3;
    component.loadExams();

    expect(examService.getAdminExams).toHaveBeenCalledTimes(3);
    expect(examService.getAdminExams.mock.calls[1][0]).toEqual(expect.objectContaining({ page: 3 }));
    expect(examService.getAdminExams.mock.calls[2][0]).toEqual(expect.objectContaining({ page: 0 }));
    expect(component.page).toBe(0);
    expect(component.loading).toBe(false);
  });

  it('uses numbered shared pagination controls with accurate server page ranges', () => {
    const pageRows = Array.from({ length: 10 }, (_, index) => ({ ...draftExam, id: index + 1 }));
    examService.getAdminExams.mockImplementation(filters => of({
      success: true,
      message: 'Loaded',
      data: makeExamPage(pageRows, 26, 3, filters?.page ?? 0, filters?.size ?? 10)
    }));
    createComponent();
    fixture.detectChanges(false);

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.pagination-info')?.textContent?.replace(/\s+/g, ' ').trim())
      .toContain('Showing 1 – 10 of 26 examinations');
    const pageTwoButton = root.querySelector('[aria-label="Go to page 2"]') as HTMLButtonElement;
    expect(pageTwoButton).not.toBeNull();
    pageTwoButton.click();
    fixture.detectChanges(false);

    expect(examService.getAdminExams).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, size: 10 }));
    expect(component.page).toBe(1);
    expect(root.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('2');
  });

  it('restores exam filters and page size, then fetches current exams', () => {
    navigationContext.restoreForReturn.mockReturnValue({
      state: {
        searchTerm: 'term test',
        selectedStatus: 'PUBLISHED',
        selectedAcademicYearId: 2,
        selectedClassId: 2,
        selectedSectionId: 12,
        selectedSubjectId: 22,
        showAdvancedFilters: true,
        page: 1,
        pageSize: 25
      },
      scrollY: 180,
      focusTargetId: 'exam-marks-trigger-7'
    });
    createComponent();

    expect(examService.getAdminExams).toHaveBeenCalledWith(expect.objectContaining({
      search: 'term test',
      status: 'PUBLISHED',
      academicYearId: 2,
      classId: 2,
      sectionId: 12,
      subjectId: 22,
      page: 1,
      size: 25
    }));
    expect(component.showAdvancedFilters).toBe(true);
    expect(navigationContext.restoreScrollAndFocus).toHaveBeenCalledWith(
      expect.objectContaining({ scrollY: 180, focusTargetId: 'exam-marks-trigger-7' }),
      'exam-schedule-title'
    );
  });

  it('captures exam list context before opening marks entry', () => {
    createComponent();
    const publishedExam = { ...draftExam, status: 'PUBLISHED' as const };
    component.searchTerm = 'term test';
    component.page = 2;
    component.pageSize = 25;

    component.manageMarks(publishedExam);

    expect(navigationContext.capture).toHaveBeenCalledWith(
      'admin-exams',
      expect.objectContaining({ searchTerm: 'term test', page: 2, pageSize: 25 }),
      'exam-marks-trigger-7'
    );
    expect(router.navigate).toHaveBeenCalledWith(['/admin/exams', 7, 'marks']);
  });

  it('shows a real loading state and exposes Retry only after a failed list request', () => {
    const pending = new Subject<any>();
    examService.getAdminExams.mockReturnValueOnce(pending);
    createComponent();
    fixture.detectChanges(false);

    expect(fixture.nativeElement.querySelector('.state-message')?.textContent).toContain('Loading examinations');
    expect(fixture.nativeElement.querySelector('[aria-label="Retry loading examinations"]')).toBeNull();

    pending.error({ error: { message: 'The exam service is unavailable.' } });
    fixture.detectChanges(false);

    expect(fixture.nativeElement.querySelector('.load-error-panel')?.textContent).toContain('The exam service is unavailable.');
    expect(fixture.nativeElement.querySelector('[aria-label="Retry loading examinations"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.empty-state')).toBeNull();

    (fixture.nativeElement.querySelector('[aria-label="Retry loading examinations"]') as HTMLButtonElement).click();
    fixture.detectChanges(false);
    expect(component.errorMessage).toBe('');
    expect(fixture.nativeElement.querySelector('[aria-label="Retry loading examinations"]')).toBeNull();
  });

  it('cancels an older list request when a newer search or filter request starts', () => {
    createComponent();
    const firstRequest = new Subject<any>();
    const secondRequest = new Subject<any>();
    examService.getAdminExams
      .mockReturnValueOnce(firstRequest)
      .mockReturnValueOnce(secondRequest);

    component.searchTerm = 'Unit';
    component.search();
    expect(firstRequest.observers).toHaveLength(1);

    component.changeStatus('DRAFT');
    expect(firstRequest.observers).toHaveLength(0);
    expect(secondRequest.observers).toHaveLength(1);
  });

  it('clears a no-results search while preserving server-side filtering', () => {
    createComponent();
    component.searchTerm = 'No matching exam';
    component.search();
    fixture.detectChanges(false);

    expect(fixture.nativeElement.querySelector('.empty-state h3')?.textContent).toContain('No matching examinations');
    expect(examService.getAdminExams).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'No matching exam' }));

    (fixture.nativeElement.querySelector('.empty-state .secondary-btn') as HTMLButtonElement).click();
    fixture.detectChanges(false);

    expect(component.searchTerm).toBe('');
    expect(examService.getAdminExams).toHaveBeenLastCalledWith(expect.objectContaining({ search: undefined }));
  });

  it('does not show admin filters or unauthorized mark actions to a teacher', () => {
    permissions.hasPermission.mockReturnValue(false);
    createComponent('TEACHER');
    component.exams = [{ ...draftExam, status: 'PUBLISHED' }];
    fixture.detectChanges(false);

    expect(academicYearService.getAll).not.toHaveBeenCalled();
    expect(classService.getClasses).not.toHaveBeenCalled();
    expect(subjectService.getSubjects).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('#exam-class-filter')).toBeNull();
    expect(fixture.nativeElement.querySelector('.filter-toggle-btn')).toBeNull();
    expect(fixture.nativeElement.querySelector('.marks-btn')).toBeNull();
    expect(fixture.nativeElement.querySelector('.exam-hero-actions .primary-btn')).toBeNull();
    expect(examService.getTeacherExams).toHaveBeenCalledWith(expect.objectContaining({ size: 10 }));
  });

  it('sets the correct publish confirmation state', () => {
    createComponent();

    component.publishExam(draftExam);

    expect(component.pendingAction).toEqual({
      type: 'publish',
      exam: draftExam
    });

    expect(component.confirmationTitle).toBe('Publish exam?');
    expect(component.confirmationMessage).toContain('Chapter 2');
    expect(component.confirmationMessage).toContain(
      'This freezes the candidate roster for this exam.'
    );
    expect(component.confirmationConfirmLabel).toBe('Publish');
    expect(component.confirmationDanger).toBe(false);

    expect(examService.publishAdminExam).not.toHaveBeenCalled();
  });

  it('sets the correct delete confirmation state', () => {
    createComponent();

    component.deleteExam(draftExam);

    expect(component.pendingAction).toEqual({
      type: 'delete',
      exam: draftExam
    });

    expect(component.confirmationTitle).toBe('Delete draft exam?');
    expect(component.confirmationMessage).toContain('Chapter 2');
    expect(component.confirmationConfirmLabel).toBe('Delete');
    expect(component.confirmationDanger).toBe(true);

    expect(examService.deleteAdminExam).not.toHaveBeenCalled();
  });

  it('cancels publishing without calling the API', () => {
    createComponent();

    component.publishExam(draftExam);
    component.cancelPendingAction();

    expect(component.pendingAction).toBeNull();

    expect(examService.publishAdminExam).not.toHaveBeenCalled();
    expect(examService.publishTeacherExam).not.toHaveBeenCalled();
  });

  it('cancels deletion without calling the API', () => {
    createComponent();

    component.deleteExam(draftExam);
    component.cancelPendingAction();

    expect(component.pendingAction).toBeNull();

    expect(examService.deleteAdminExam).not.toHaveBeenCalled();
    expect(examService.deleteTeacherExam).not.toHaveBeenCalled();
  });

  it('publishes through the ADMIN API after confirmation', () => {
    createComponent('ADMIN');

    component.publishExam(draftExam);
    component.confirmPendingAction();

    expect(examService.publishAdminExam).toHaveBeenCalledWith(
      draftExam.id
    );

    expect(examService.publishAdminExam).toHaveBeenCalledTimes(1);
    expect(examService.publishTeacherExam).not.toHaveBeenCalled();

    expect(component.pendingAction).toBeNull();
    expect(component.busyExamId).toBeNull();
    expect(feedbackService.show).toHaveBeenCalledTimes(1);
    expect(feedbackService.show).toHaveBeenCalledWith({ kind: 'success', message: 'Published' });

    expect(examService.getAdminExams).toHaveBeenCalledTimes(2);
  });

  it('publishes through the TEACHER API after confirmation', () => {
    createComponent('TEACHER');

    component.publishExam(draftExam);
    component.confirmPendingAction();

    expect(examService.publishTeacherExam).toHaveBeenCalledWith(
      draftExam.id
    );

    expect(examService.publishTeacherExam).toHaveBeenCalledTimes(1);
    expect(examService.publishAdminExam).not.toHaveBeenCalled();

    expect(component.pendingAction).toBeNull();
    expect(component.busyExamId).toBeNull();
    expect(feedbackService.show).toHaveBeenCalledTimes(1);

    expect(examService.getTeacherExams).toHaveBeenCalledTimes(2);
  });

  it('deletes through the ADMIN API and adjusts pagination', () => {
    createComponent('ADMIN');

    component.exams = [draftExam];
    component.page = 1;

    component.deleteExam(draftExam);
    component.confirmPendingAction();

    expect(examService.deleteAdminExam).toHaveBeenCalledWith(
      draftExam.id
    );

    expect(examService.deleteAdminExam).toHaveBeenCalledTimes(1);
    expect(examService.deleteTeacherExam).not.toHaveBeenCalled();

    expect(component.pendingAction).toBeNull();
    expect(component.busyExamId).toBeNull();
    expect(feedbackService.show).toHaveBeenCalledTimes(1);
    expect(component.page).toBe(0);

    expect(examService.getAdminExams).toHaveBeenCalledTimes(2);
  });

  it('deletes through the TEACHER API after confirmation', () => {
    createComponent('TEACHER');

    component.deleteExam(draftExam);
    component.confirmPendingAction();

    expect(examService.deleteTeacherExam).toHaveBeenCalledWith(
      draftExam.id
    );

    expect(examService.deleteTeacherExam).toHaveBeenCalledTimes(1);
    expect(examService.deleteAdminExam).not.toHaveBeenCalled();

    expect(component.pendingAction).toBeNull();
    expect(component.busyExamId).toBeNull();
    expect(feedbackService.show).toHaveBeenCalledTimes(1);

    expect(examService.getTeacherExams).toHaveBeenCalledTimes(2);
  });

  it('displays an error and clears busy state when publishing fails', () => {
    createComponent('ADMIN');

    examService.publishAdminExam.mockReturnValue(
      throwError(() => ({
        error: {
          message: 'Publication failed'
        }
      }))
    );

    component.publishExam(draftExam);
    component.confirmPendingAction();

    expect(component.mutationError).toBe('Publication failed');
    expect(component.busyExamId).toBeNull();
    expect(component.pendingAction).toEqual({ type: 'publish', exam: draftExam });
    fixture.detectChanges(false);
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.alert-error')).toBeNull();
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('displays an error and clears busy state when deletion fails', () => {
    createComponent('ADMIN');

    examService.deleteAdminExam.mockReturnValue(
      throwError(() => ({
        error: {
          message: 'Deletion failed'
        }
      }))
    );

    component.deleteExam(draftExam);
    component.confirmPendingAction();

    expect(component.mutationError).toBe('Deletion failed');
    expect(component.busyExamId).toBeNull();
    expect(component.pendingAction).toEqual({ type: 'delete', exam: draftExam });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.alert-error')).toBeNull();
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('prevents opening another confirmation while one is pending', () => {
    createComponent();

    component.publishExam(draftExam);
    component.deleteExam(draftExam);

    expect(component.pendingAction?.type).toBe('publish');

    expect(examService.publishAdminExam).not.toHaveBeenCalled();
    expect(examService.deleteAdminExam).not.toHaveBeenCalled();
  });

  it('disables confirmation controls while a publish request is pending', () => {
    createComponent();
    const publication = new Subject<any>();
    examService.publishAdminExam.mockReturnValue(publication);

    component.publishExam(draftExam);
    component.confirmPendingAction();
    fixture.detectChanges(false);

    expect(component.busyExamId).toBe(draftExam.id);
    expect(component.pendingAction).toEqual({ type: 'publish', exam: draftExam });
    publication.next({ message: 'Published' });
    publication.complete();
  });
});
