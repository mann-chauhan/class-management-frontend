import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject, Observable, of, Subject, throwError } from 'rxjs';

import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { PermissionLoadState, PermissionService } from '../../../../core/auth/permission.service';
import { TokenService } from '../../../../core/auth/token.service';
import { TeacherAttendance } from '../services/teacher-attendance';
import { MarkAttendanceComponent, formatAttendanceBusinessDate } from './mark-attendance';

describe('formatAttendanceBusinessDate', () => {
  it('formats a local calendar date as YYYY-MM-DD', () => {
    expect(formatAttendanceBusinessDate(new Date('2026-01-05T00:00:00Z'))).toBe('2026-01-05');
  });

  it('preserves the local calendar day at a year boundary', () => {
    expect(formatAttendanceBusinessDate(new Date('2026-12-31T18:29:59Z')))
      .toBe('2026-12-31');
    expect(formatAttendanceBusinessDate(new Date('2026-12-31T18:30:00Z')))
      .toBe('2027-01-01');
  });
});

describe('MarkAttendanceComponent feedback workflows', () => {
  let component: MarkAttendanceComponent;
  let fixture: ComponentFixture<MarkAttendanceComponent>;
  let attendanceService: {
    getMyTeacherAssignments: ReturnType<typeof vi.fn>;
    getAttendanceStudents: ReturnType<typeof vi.fn>;
    markAttendance: ReturnType<typeof vi.fn>;
  };
  let permissions: {
    hasPermission: ReturnType<typeof vi.fn>;
    loadMyPermissions: ReturnType<typeof vi.fn>;
    readonly loadState: PermissionLoadState;
    state$: BehaviorSubject<PermissionLoadState>;
  };
  let feedbackService: { show: ReturnType<typeof vi.fn> };
  let identitySubject = 'teacher@example.test';

  beforeEach(async () => {
    sessionStorage.clear();
    identitySubject = 'teacher@example.test';
    attendanceService = {
      getMyTeacherAssignments: vi.fn(() => of({ data: [
        { id: 7, className: 'Class 10', sectionName: 'A', subjectName: 'Math' }
      ] })),
      getAttendanceStudents: vi.fn(() => of({ data: [
        { studentId: 11, name: 'Asha Student', rollNumber: 'R-11' }
      ] })),
      markAttendance: vi.fn()
    };
    permissions = {
      hasPermission: vi.fn(() => true),
      loadMyPermissions: vi.fn(() => of({ data: [] })),
      state$: new BehaviorSubject<PermissionLoadState>('loaded'),
      get loadState() {
        return this.state$.value;
      }
    };
    feedbackService = { show: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [MarkAttendanceComponent],
      providers: [
        { provide: TeacherAttendance, useValue: attendanceService },
        { provide: PermissionService, useValue: permissions },
        { provide: TokenService, useValue: {
          getIdentitySubject: () => identitySubject,
          getRole: () => 'TEACHER'
        } },
        { provide: ActionFeedbackService, useValue: feedbackService },
        { provide: ActivatedRoute, useValue: {} }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(MarkAttendanceComponent);
    component = fixture.componentInstance;
    component.selectedAssignmentId = 7;
    component.attendanceDate = '2026-10-26';
    fixture.detectChanges();
    sessionStorage.clear();
  });

  it('renders a striped record row while keeping the existing selected attendance state', () => {
    const row = fixture.nativeElement.querySelector('.student-row.cms-data-row') as HTMLElement;
    expect(row).not.toBeNull();
    const presentButton = row.querySelector('.present-button') as HTMLButtonElement;

    expect(presentButton.getAttribute('aria-pressed')).toBe('true');
    expect(component.studentStatuses[11]).toBe('PRESENT');
  });

  it('marks attendance once while pending and emits one success toast with the API message', () => {
    const marking = new Subject<any>();
    attendanceService.markAttendance.mockReturnValue(marking);

    component.markAttendance();
    component.markAttendance();

    expect(attendanceService.markAttendance).toHaveBeenCalledTimes(1);
    expect(attendanceService.markAttendance).toHaveBeenCalledWith({
      assignmentId: 7,
      attendanceDate: '2026-10-26',
      students: [{ studentId: 11, status: 'PRESENT' }]
    });
    expect(component.markingAttendance).toBe(true);

    marking.next({ message: 'Attendance saved' });
    marking.complete();

    expect(feedbackService.show).toHaveBeenCalledTimes(1);
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success',
      message: 'Attendance saved'
    });
    expect(component.markingAttendance).toBe(false);
  });

  it('shows API failures as inline feedback without logging raw errors', () => {
    attendanceService.markAttendance.mockReturnValue(
      throwError(() => ({ error: { message: 'Attendance failed' } }))
    );

    component.markAttendance();
    fixture.detectChanges();

    expect(component.errorMessage).toBe('Attendance failed');
    expect(component.markingAttendance).toBe(false);
    expect(feedbackService.show).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).not.toBeNull();
  });

  it('keeps validation errors inline and avoids an API request', () => {
    component.selectedAssignmentId = null;

    component.markAttendance();
    fixture.detectChanges();

    expect(component.errorMessage).toBe('Please select an assignment.');
    expect(attendanceService.markAttendance).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).not.toBeNull();
  });

  it('shows a permission error inline and does not submit attendance', () => {
    permissions.hasPermission.mockReturnValue(false);
    permissions.hasPermission.mockClear();

    component.markAttendance();
    fixture.detectChanges();

    expect(permissions.hasPermission).toHaveBeenCalledWith('ATTENDANCE_MARK');
    expect(attendanceService.markAttendance).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).not.toBeNull();
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('filters the loaded roster by supported status and name or roll number without losing draft statuses', () => {
    component.students = [
      { studentId: 11, name: 'Asha Student', rollNumber: 'R-11' },
      { studentId: 12, name: 'Dev Student', rollNumber: 'R-12' },
      { studentId: 13, name: 'Mira Student', rollNumber: 'R-13' }
    ];
    component.studentStatuses = { 11: 'PRESENT', 12: 'ABSENT', 13: 'PRESENT' };

    component.setAttendanceFilter('ABSENT');
    expect(component.visibleStudents.map(student => student.studentId)).toEqual([12]);
    expect(component.getAttendanceFilterCount('PRESENT')).toBe(2);

    component.setAttendanceFilter('ALL');
    component.studentSearch = 'r-13';
    expect(component.visibleStudents.map(student => student.studentId)).toEqual([13]);
    expect(component.studentStatuses).toEqual({ 11: 'PRESENT', 12: 'ABSENT', 13: 'PRESENT' });
    expect(attendanceService.markAttendance).not.toHaveBeenCalled();
  });

  it('restores the same teacher’s last valid assignment and reloads its roster', () => {
    attendanceService.getAttendanceStudents.mockClear();
    const assignment = { id: 7, className: 'Class 10', sectionName: 'A', subjectName: 'Math' } as any;
    attendanceService.getMyTeacherAssignments.mockReturnValue(of({ data: [assignment] }));
    component.assignments = [assignment];
    component.selectedAssignmentId = 7;
    component.onAssignmentChange();

    expect(attendanceService.getAttendanceStudents).toHaveBeenCalledWith(7);
    expect(Object.keys(sessionStorage).some(key => key.includes(identitySubject))).toBe(false);

    component.selectedAssignmentId = null;
    component.assignments = [];
    component.loadAssignments();

    expect(component.selectedAssignmentId).toBe(7);
    expect(attendanceService.getAttendanceStudents).toHaveBeenCalledTimes(2);
    expect(attendanceService.getAttendanceStudents).toHaveBeenLastCalledWith(7);
  });

  it('rejects and clears a remembered assignment that is no longer authorized', () => {
    attendanceService.getAttendanceStudents.mockClear();
    const assignment = { id: 7, className: 'Class 10', sectionName: 'A', subjectName: 'Math' } as any;
    attendanceService.getMyTeacherAssignments.mockReturnValue(of({ data: [assignment] }));
    component.assignments = [assignment];
    component.selectedAssignmentId = 7;
    component.onAssignmentChange();

    component.selectedAssignmentId = null;
    component.assignments = [];
    attendanceService.getMyTeacherAssignments.mockReturnValue(of({ data: [] }));
    component.loadAssignments();

    expect(component.selectedAssignmentId).toBeNull();
    expect(attendanceService.getAttendanceStudents).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length).toBe(0);
  });

  it('isolates remembered assignments by teacher account', () => {
    attendanceService.getAttendanceStudents.mockClear();
    const assignment = { id: 7, className: 'Class 10', sectionName: 'A', subjectName: 'Math' } as any;
    attendanceService.getMyTeacherAssignments.mockReturnValue(of({ data: [assignment] }));
    component.assignments = [assignment];
    component.selectedAssignmentId = 7;
    component.onAssignmentChange();

    identitySubject = 'another-teacher@example.test';
    component.selectedAssignmentId = null;
    component.assignments = [];
    attendanceService.getMyTeacherAssignments.mockReturnValue(of({ data: [assignment] }));
    component.loadAssignments();

    expect(component.selectedAssignmentId).toBeNull();
    expect(attendanceService.getAttendanceStudents).toHaveBeenCalledTimes(1);
  });

  it('does not restore or load a remembered assignment without attendance permission', () => {
    attendanceService.getAttendanceStudents.mockClear();
    permissions.hasPermission.mockReturnValue(false);

    component.selectedAssignmentId = 7;
    component.loadAssignments();
    fixture.detectChanges();

    expect(component.canMarkAttendance()).toBe(false);
    expect(component.selectedAssignmentId).toBeNull();
    expect(attendanceService.getAttendanceStudents).not.toHaveBeenCalled();
  });

  it('ignores an in-flight roster response after attendance permission is lost', () => {
    const pendingRoster = new Subject<any>();
    attendanceService.getAttendanceStudents.mockReturnValue(pendingRoster);

    component.selectedAssignmentId = 7;
    component.onAssignmentChange();
    expect(component.loadingStudents).toBe(true);

    permissions.state$.next('failed');
    pendingRoster.next({ data: [{ studentId: 12, name: 'Late Student', rollNumber: 'R-12' }] });

    expect(component.selectedAssignmentId).toBeNull();
    expect(component.students).toEqual([]);
    expect(component.loadingStudents).toBe(false);
  });

  it('clears stale assignments and ignores an assignment response during a permission refresh', () => {
    const pendingAssignments = new Subject<any>();
    attendanceService.getMyTeacherAssignments.mockReturnValue(pendingAssignments);

    component.loadAssignments();
    expect(component.loadingAssignments).toBe(true);

    permissions.state$.next('loading');
    expect(component.assignments).toEqual([]);
    expect(component.selectedAssignmentId).toBeNull();
    expect(component.students).toEqual([]);

    permissions.hasPermission.mockReturnValue(false);
    permissions.state$.next('loaded');
    pendingAssignments.next({ data: [
      { id: 7, className: 'Old class', sectionName: 'A', subjectName: 'Math' }
    ] });

    expect(component.assignments).toEqual([]);
    expect(component.selectedAssignmentId).toBeNull();
    expect(component.students).toEqual([]);
    expect(component.loadingAssignments).toBe(false);
  });
});
