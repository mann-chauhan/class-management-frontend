import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';

import { AcademicYearService } from '../../academic/academic-years/services/academic-year.service';
import { ClassService } from '../../academic/classes/class.service';
import { ListNavigationContextService } from '../../../../core/services/list-navigation-context.service';
import { StudentFeeService } from '../services/student-fee.service';
import { StudentFeeList } from './student-fee-list';

describe('StudentFeeList navigation continuity', () => {
  let component: StudentFeeList;
  let service: { getAdminPage: ReturnType<typeof vi.fn> };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let navigationContext: {
    capture: ReturnType<typeof vi.fn>;
    restoreForReturn: ReturnType<typeof vi.fn>;
    restoreScrollAndFocus: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
  };
  let restoredState: unknown | null;

  const page = (pageNumber = 0, totalPages = 2) => ({
    success: true,
    message: 'ok',
    data: {
      content: [],
      page: pageNumber,
      size: 25,
      totalElements: 40,
      totalPages,
      totalPayable: 0,
      totalPaid: 0,
      totalRemaining: 0
    }
  });

  beforeEach(() => {
    restoredState = null;
    service = { getAdminPage: vi.fn(() => of(page())) };
    router = { navigate: vi.fn() };
    navigationContext = {
      capture: vi.fn(),
      restoreForReturn: vi.fn(() => restoredState ? {
        state: restoredState,
        scrollY: 410,
        focusTargetId: 'admin-fee-actions-44'
      } : null),
      restoreScrollAndFocus: vi.fn(),
      clear: vi.fn()
    };

    TestBed.configureTestingModule({
      imports: [StudentFeeList],
      providers: [
        { provide: StudentFeeService, useValue: service },
        { provide: Router, useValue: router },
        { provide: ListNavigationContextService, useValue: navigationContext },
        {
          provide: AcademicYearService,
          useValue: {
            getAll: vi.fn(() => of({ data: { content: [
              { id: 1, name: '2026–27', isCurrent: true }
            ] } })),
            findCurrentYear: vi.fn(years => years[0])
          }
        },
        {
          provide: ClassService,
          useValue: {
            getClasses: vi.fn(() => of({ data: [
              { id: 2, name: 'Class 8', academicYearId: 1 }
            ] }))
          }
        }
      ]
    });
    component = TestBed.createComponent(StudentFeeList).componentInstance;
  });

  it('restores valid filters and page before fetching fresh fee rows', () => {
    service.getAdminPage.mockReturnValue(of(page(1, 2)));
    restoredState = {
      page: 1,
      pageSize: 25,
      academicYearFilter: 1,
      classFilter: 2,
      searchTerm: 'Asha',
      statusFilter: 'REMAINING',
      feeRangeFilter: '10000_25000',
      sortField: 'STUDENT_NAME',
      sortDirection: 'DESC'
    };
    component.ngOnInit();

    expect(service.getAdminPage).toHaveBeenCalledWith(expect.objectContaining({
      academicYearId: 1,
      classId: 2,
      search: 'Asha',
      status: 'REMAINING',
      feeRange: '10000_25000',
      sortField: 'STUDENT_NAME',
      sortDirection: 'DESC',
      page: 1,
      size: 25
    }));
    expect(navigationContext.restoreScrollAndFocus).toHaveBeenCalledWith(
      expect.objectContaining({ scrollY: 410, focusTargetId: 'admin-fee-actions-44' }),
      'admin-fees-list'
    );
  });

  it('clamps a page that is no longer available and reloads the final valid page', () => {
    service.getAdminPage.mockImplementation((request: { page: number }) =>
      of(page(Math.min(request.page, 1), 2)));
    component.page = 5;

    component.loadStudentFees();

    expect(service.getAdminPage).toHaveBeenCalledTimes(2);
    expect(service.getAdminPage.mock.calls.map(call => call[0].page)).toEqual([5, 1]);
    expect(component.page).toBe(1);
  });

  it('captures fee-list state before opening a receipt route', () => {
    component.page = 1;
    component.pageSize = 25;
    component.searchTerm = 'Asha';
    const fee = { id: 44, remainingAmount: 30 } as any;

    component.viewReceipts(fee);

    expect(navigationContext.capture).toHaveBeenCalledWith(
      'admin-fees',
      expect.objectContaining({ page: 1, pageSize: 25, searchTerm: 'Asha' }),
      'admin-fee-actions-44'
    );
    expect(router.navigate).toHaveBeenCalledWith([
      '/admin/fees/student-fees', 44, 'receipts'
    ]);
  });
});
