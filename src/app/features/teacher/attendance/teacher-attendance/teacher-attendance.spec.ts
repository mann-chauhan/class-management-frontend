import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';

import { PermissionService } from '../../../../core/auth/permission.service';
import { ListNavigationContextService } from '../../../../core/services/list-navigation-context.service';
import { TeacherAttendance } from '../services/teacher-attendance';
import { TeacherAttendanceComponent } from './teacher-attendance';

describe('TeacherAttendanceComponent navigation continuity', () => {
  let component: TeacherAttendanceComponent;
  let fixture: ComponentFixture<TeacherAttendanceComponent>;
  let attendanceService: {
    getAttendancePage: ReturnType<typeof vi.fn>;
    getMyTeacherAssignments: ReturnType<typeof vi.fn>;
  };
  let permissionService: {
    hasPermission: ReturnType<typeof vi.fn>;
    loadMyPermissions: ReturnType<typeof vi.fn>;
  };
  let navigationContext: {
    capture: ReturnType<typeof vi.fn>;
    restoreForReturn: ReturnType<typeof vi.fn>;
    restoreScrollAndFocus: ReturnType<typeof vi.fn>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };

  const attendancePage = (page = 0, totalElements = 20, size = 10) => ({
    success: true,
    message: 'ok',
    data: { content: [], page, size, totalElements }
  });

  beforeEach(async () => {
    attendanceService = {
      getAttendancePage: vi.fn((query: { page: number; size: number }) =>
        of(attendancePage(query.page, 20, query.size))),
      getMyTeacherAssignments: vi.fn(() => of({ data: [] }))
    };
    permissionService = {
      hasPermission: vi.fn(() => true),
      loadMyPermissions: vi.fn(() => of({ data: [] }))
    };
    navigationContext = {
      capture: vi.fn(),
      restoreForReturn: vi.fn(() => null),
      restoreScrollAndFocus: vi.fn()
    };
    router = { navigate: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [TeacherAttendanceComponent],
      providers: [
        { provide: TeacherAttendance, useValue: attendanceService },
        { provide: PermissionService, useValue: permissionService },
        { provide: ListNavigationContextService, useValue: navigationContext },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null } } } },
        { provide: Router, useValue: router }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(TeacherAttendanceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('creates and loads the authorized attendance page', () => {
    expect(component).toBeTruthy();
    expect(attendanceService.getAttendancePage).toHaveBeenCalledTimes(1);
  });

  it('restores filters and page before loading fresh attendance rows', () => {
    fixture.destroy();
    navigationContext.restoreForReturn.mockReturnValue({
      state: {
        page: 1,
        pageSize: 10,
        search: 'Asha',
        statusFilter: 'PRESENT',
        dateFilter: '2026-12-15',
        academicYearFilter: 3,
        classFilter: 8,
        sectionFilter: 12,
        sortBy: 'studentName',
        sortDirection: 'asc'
      },
      scrollY: 220,
      focusTargetId: 'teacher-attendance-action-trigger-19'
    });
    attendanceService.getAttendancePage.mockClear();
    fixture = TestBed.createComponent(TeacherAttendanceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(attendanceService.getAttendancePage).toHaveBeenCalledWith(expect.objectContaining({
      page: 1,
      size: 10,
      search: 'Asha',
      status: 'PRESENT',
      dateFrom: '2026-12-15',
      dateTo: '2026-12-15',
      academicYearId: 3,
      classId: 8,
      sectionId: 12,
      sortBy: 'studentName',
      sortDirection: 'asc'
    }));
    expect(navigationContext.restoreScrollAndFocus).toHaveBeenCalledWith(
      expect.objectContaining({ scrollY: 220 }),
      'teacher-attendance-heading'
    );
  });

  it('clamps an invalid page and reloads a valid page', () => {
    attendanceService.getAttendancePage.mockImplementation((query: { page: number; size: number }) =>
      of(attendancePage(Math.min(query.page, 1), 20, query.size)));
    attendanceService.getAttendancePage.mockClear();
    component.pageSize = 10;
    component.page = 5;

    component.loadAttendance();

    expect(attendanceService.getAttendancePage.mock.calls.map(call => call[0].page)).toEqual([5, 1]);
    expect(component.page).toBe(1);
  });

  it('captures the attendance list before opening the edit route', () => {
    component.page = 2;
    component.search = 'Asha';
    component.onActionClick({ action: { type: 'edit' }, row: { id: 19 } });

    expect(navigationContext.capture).toHaveBeenCalledWith(
      'teacher-attendance',
      expect.objectContaining({ page: 2, search: 'Asha' }),
      'teacher-attendance-action-trigger-19',
      'teacher-attendance-scroll'
    );
    expect(router.navigate).toHaveBeenCalledWith(['/teacher/attendance/edit', 19]);
  });
});
