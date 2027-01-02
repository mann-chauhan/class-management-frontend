import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';

import { AttendanceService } from '../../attendance/services/attendance.service';
import { Attendance, AttendanceStatus } from '../../attendance/models/attendance.model';
import { SchoolService } from '../../academic/schools/services/school.service';
import { ReceiptSettingsService } from '../../fees/services/receipt-settings.service';
import { ReceiptService } from '../../fees/services/receipt.service';
import { StudentFeeService } from '../../fees/services/student-fee.service';
import { FeePayment } from '../../fees/models/fee-payment.model';
import { StudentService } from '../services/student.service';
import { StudentSchoolPerformanceService } from '../services/student-school-performance.service';
import { StudentDetails } from '../models/student.model';
import { StudentWorkspace } from './student-workspace';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { StudentLoginAccessService } from '../student-login-access/services/student-login-access.service';

describe('StudentWorkspace school performance', () => {
  let fixture: ComponentFixture<StudentWorkspace>;
  let component: StudentWorkspace;
  let performanceService: {
    list: ReturnType<typeof vi.fn>;
    summary: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let attendanceService: { getAttendanceByStudent: ReturnType<typeof vi.fn> };
  let schoolService: { getActiveSchools: ReturnType<typeof vi.fn> };
  let routeParamMap: Subject<ParamMap>;
  let feedbackService: { show: ReturnType<typeof vi.fn> };
  let feeService: { updatePayment: ReturnType<typeof vi.fn>; getPayments: ReturnType<typeof vi.fn> };
  let receiptService: { getByStudentFee: ReturnType<typeof vi.fn>; downloadPdf: ReturnType<typeof vi.fn>; getById: ReturnType<typeof vi.fn> };
  let loginAccessService: {
    getStatus: ReturnType<typeof vi.fn>;
    reauthenticate: ReturnType<typeof vi.fn>;
    revealSecretCode: ReturnType<typeof vi.fn>;
    regenerateSecretCode: ReturnType<typeof vi.fn>;
  };

  const page = (content: unknown[] = [], number = 0, totalPages = 1, totalElements = content.length) => ({
    success: true,
    message: 'ok',
    data: {
      content,
      totalElements,
      totalPages,
      number,
      size: 20
    }
  });

  const summary = (totalExams = 1) => ({
    success: true,
    message: 'ok',
    data: {
      totalExams,
      totalObtainedMarks: 75,
      totalMaximumMarks: 100,
      overallAveragePercentage: 75,
      highestExamPercentage: 75,
      schoolsRepresented: 1,
      latestExamDate: '2026-10-31'
    }
  });

  const record = {
    id: 8,
    studentId: 12,
    schoolId: 4,
    schoolName: 'Central School',
    examName: 'Final Exam',
    examDate: '2026-10-31',
    maximumMarks: 100,
    obtainedMarks: 75,
    percentage: 75,
    createdAt: '2026-10-31T10:00:00',
    updatedAt: '2026-10-31T10:00:00',
    version: 1
  };

  const feePayment = (overrides: Partial<FeePayment> = {}): FeePayment => ({
    id: 22,
    studentFeeId: 44,
    amount: 100,
    discountType: 'NONE',
    discountValue: 0,
    discountAmount: 0,
    paymentDate: '2026-11-15',
    paymentMethod: 'UPI',
    paymentType: 'INSTALLMENT',
    notes: null,
    previousPaidAmount: 0,
    totalPaidAmount: 100,
    remainingAmount: 900,
    status: 'VERIFIED',
    revisedFromPaymentId: null,
    revisionReason: null,
    ...overrides
  });

  const personalStudent = (): StudentDetails => ({
    id: 12,
    name: 'Aarav Kumar Subramanian Iyer',
    rollNumber: '2026-CLASS-10-SECTION-B-STUDENT-0001',
    enrollmentNumber: 'ENR-2026-CLASS-10-SECTION-B-0001',
    email: 'aarav.iyer@example.test',
    phone: '+91 98765 43210',
    alternatePhone: '+44 20 7946 0958',
    address: '42 Sample Road\nApartment 5, Mumbai 400001',
    gender: 'Male',
    isActive: true,
    academicYearId: 2026,
    academicYearName: '2026–27',
    classId: 10,
    className: 'Class 10',
    sectionId: 2,
    sectionName: 'B',
    schoolId: 1,
    schoolName: 'Synthetic Public School',
    branchId: null,
    branchName: null,
    boardMediumId: null,
    boardMediumName: null
  });

  const localDate = (daysFromToday = 0): string => {
    const date = new Date();
    date.setDate(date.getDate() + daysFromToday);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  };

  const attendanceRecord = (
    id: number,
    attendanceDate: string,
    status: AttendanceStatus = 'PRESENT'
  ): Attendance => ({
    id,
    studentId: 12,
    studentName: 'Synthetic Student',
    academicYearId: 2026,
    academicYearName: '2026–27',
    classId: 10,
    className: 'Class 10',
    sectionId: 2,
    sectionName: 'B',
    attendanceDate,
    status,
    markedByTeacherId: 3,
    markedByTeacherName: 'Teacher One',
    lastUpdatedByTeacherId: null,
    lastUpdatedByTeacherName: null
  });

  const dateFromOffset = (offset: number, start = '2025-01-01'): string => {
    const [year, month, day] = start.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day + offset));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
  };

  const loadAttendanceRecords = (records: Attendance[]): void => {
    attendanceService.getAttendanceByStudent.mockReturnValue(of({ data: records }));
    (component as any).loadAttendance(12);
  };

  beforeEach(async () => {
    performanceService = {
      list: vi.fn(() => of(page([record]))),
      summary: vi.fn(() => of(summary())),
      create: vi.fn(() => of({})),
      update: vi.fn(() => of({})),
      delete: vi.fn(() => of({}))
    };
    attendanceService = {
      getAttendanceByStudent: vi.fn(() => of({ data: [] }))
    };
    schoolService = {
      getActiveSchools: vi.fn(() => of({
        data: { content: [{ id: 4, name: 'Central School', code: 'CS' }], totalPages: 1 }
      }))
    };
    routeParamMap = new Subject<ParamMap>();
    feedbackService = { show: vi.fn() };
    feeService = {
      updatePayment: vi.fn(() => of({})),
      getPayments: vi.fn(() => of([]))
    };
    receiptService = { getByStudentFee: vi.fn(), downloadPdf: vi.fn(), getById: vi.fn(() => of({})) };
    loginAccessService = {
      getStatus: vi.fn(() => of({
        studentId: 12,
        loginMethod: 'PASSWORD',
        quickAccessFeatureEnabled: false,
        eligible: false,
        credentialStatus: null,
        credentialVersion: null,
        createdAt: null,
        updatedAt: null,
        revokedAt: null
      })),
      reauthenticate: vi.fn(),
      revealSecretCode: vi.fn(),
      regenerateSecretCode: vi.fn()
    };

    await TestBed.configureTestingModule({
      imports: [StudentWorkspace],
      providers: [
        { provide: StudentService, useValue: { getStudentById: vi.fn(() => of({ data: null })) } },
        { provide: AttendanceService, useValue: attendanceService },
        { provide: StudentFeeService, useValue: feeService },
        { provide: ReceiptService, useValue: receiptService },
        { provide: ReceiptSettingsService, useValue: { getSettings: vi.fn(() => of({ institutionName: '' })) } },
        { provide: StudentSchoolPerformanceService, useValue: performanceService },
        { provide: SchoolService, useValue: schoolService },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: ActivatedRoute, useValue: { paramMap: routeParamMap.asObservable() } }
        ,{ provide: ActionFeedbackService, useValue: feedbackService }
        ,{ provide: StudentLoginAccessService, useValue: loginAccessService }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(StudentWorkspace);
    component = fixture.componentInstance;
    component.studentId = 12;
  });

  it('lazy-loads the table, authoritative summary, and separate chart window once when the tab is opened', () => {
    const records$ = new Subject<ReturnType<typeof page>>();
    const chart$ = new Subject<ReturnType<typeof page>>();
    const summary$ = new Subject<ReturnType<typeof summary>>();
    performanceService.list
      .mockReturnValueOnce(records$)
      .mockReturnValueOnce(chart$);
    performanceService.summary.mockReturnValue(summary$);

    component.setActiveTab('school-performance');
    component.setActiveTab('school-performance');

    expect(performanceService.list).toHaveBeenCalledTimes(2);
    expect(performanceService.list).toHaveBeenNthCalledWith(1, 12, 0, 10);
    expect(performanceService.list).toHaveBeenNthCalledWith(2, 12, 0, 50, {
      sortBy: 'examDate', sortDirection: 'desc'
    });
    expect(performanceService.summary).toHaveBeenCalledTimes(1);

    records$.next(page([record]));
    chart$.next(page([record]));
    summary$.next(summary());
    records$.complete();
    summary$.complete();

    expect(component.schoolPerformanceLoaded).toBe(true);
    expect(component.schoolPerformanceRecords).toEqual([record]);
    expect(component.schoolPerformanceChartLoaded).toBe(true);
    expect(component.schoolPerformanceFeaturedRecord).toEqual(record);
  });

  it('clears the previous student workspace when the route student changes', () => {
    component.ngOnInit();
    routeParamMap.next(convertToParamMap({ id: '12' }));
    component.schoolPerformanceRecords = [record];
    component.schoolPerformanceSummary = summary().data;
    component.schoolPerformanceLoaded = true;
    component.activeTab = 'school-performance';

    routeParamMap.next(convertToParamMap({ id: '34' }));

    expect(component.studentId).toBe(34);
    expect(component.schoolPerformanceRecords).toEqual([]);
    expect(component.schoolPerformanceSummary).toBeNull();
    expect(component.schoolPerformanceChartRecords).toEqual([]);
    expect(component.schoolPerformanceChartLoaded).toBe(false);
    expect(component.schoolPerformanceLoaded).toBe(false);
    expect(component.activeTab).toBe('overview');
  });

  it('retains the backend summary values in four KPI cards without recalculating its weighted average', () => {
    component.student = { id: 12, firstName: 'Test', lastName: 'Student' } as unknown as StudentDetails;
    component.loading = false;
    component.activeTab = 'school-performance';
    component.schoolPerformanceLoaded = true;
    component.schoolPerformanceSummary = {
      totalExams: 2,
      totalObtainedMarks: 155,
      totalMaximumMarks: 200,
      overallAveragePercentage: 77.5,
      highestExamPercentage: 90,
      schoolsRepresented: 2,
      latestExamDate: '2026-10-31'
    };
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelectorAll('.school-performance-stat')).toHaveLength(4);
    const iconContainers = Array.from(root.querySelectorAll('.school-performance-stat-icon'));
    expect(iconContainers).toHaveLength(4);
    expect(iconContainers.map(icon => {
      const svg = icon.querySelector(':scope > svg');
      return [svg?.getAttribute('viewBox'), svg?.querySelector(':scope > use')?.getAttribute('href')];
    })).toEqual([
      ['0 0 24 24', '#sidebar-icon-chart-column'],
      ['0 0 24 24', '#sidebar-icon-chart-pie'],
      ['0 0 24 24', '#sidebar-icon-clipboard-check'],
      ['0 0 24 24', '#sidebar-icon-school']
    ]);
    expect(root.textContent).toContain('Weighted average');
    expect(root.textContent).toContain('77.50%');
    expect(root.textContent).toContain('90.00%');
    expect(root.textContent).toContain('155 / 200');
    expect(root.textContent).toContain('2 schools represented');
    expect(root.textContent).toContain('Summary covers all recorded examinations');

  });

  it('uses singular wording when one school is represented', () => {
    component.student = { id: 12, firstName: 'Test', lastName: 'Student' } as unknown as StudentDetails;
    component.loading = false;
    component.activeTab = 'school-performance';
    component.schoolPerformanceLoaded = true;
    component.schoolPerformanceSummary = {
      ...summary().data!,
      schoolsRepresented: 1
    };
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('1 school represented');
  });

  it('builds a chronological trend without combining same-day exams and keeps valid zero scores', () => {
    const later = { ...record, id: 12, examName: 'Later exam', examDate: '2026-11-02', obtainedMarks: 80, percentage: 80 };
    const sameDayLaterId = { ...record, id: 9, examName: 'Same-day B', obtainedMarks: 0, percentage: 0 };
    const sameDayEarlierId = { ...record, id: 5, examName: 'Same-day A', obtainedMarks: 45, percentage: 45 };
    const invalid = { ...record, id: 14, examName: 'Invalid score', maximumMarks: 0, obtainedMarks: 80, percentage: 0 };

    (component as any).setSchoolPerformanceChartRecords(
      [later, sameDayLaterId, invalid, sameDayEarlierId],
      64
    );
    component.schoolPerformanceChartLoaded = true;

    expect(component.schoolPerformanceTrendRecords.map(item => item.id)).toEqual([5, 9, 12]);
    expect(component.schoolPerformanceChartData.labels).toEqual([
      '31 Oct 2026', '31 Oct 2026', '02 Nov 2026'
    ]);
    expect(component.schoolPerformanceChartData.datasets[0].data).toEqual([45, 0, 80]);
    expect(component.schoolPerformanceFeaturedRecord?.id).toBe(12);
    expect(component.schoolPerformanceVisualizationMode).toBe('trend');
    expect(component.schoolPerformanceChartRangeLabel).toBe('Most recent 50 of 64 examinations');
    expect(component.schoolPerformanceInvalidChartRecordCount).toBe(1);
    expect(component.schoolPerformanceTrendAccessibleText).toContain('Same-day B, Central School');
  });

  it('adapts visualization for zero, one and undated records', () => {
    (component as any).setSchoolPerformanceChartRecords([], 0);
    component.schoolPerformanceChartLoaded = true;
    expect(component.schoolPerformanceVisualizationMode).toBe('empty');

    const undated = { ...record, examDate: null };
    (component as any).setSchoolPerformanceChartRecords([undated], 1);
    expect(component.schoolPerformanceVisualizationMode).toBe('single');
    expect(component.schoolPerformanceFeaturedRecord?.examDate).toBeNull();
    expect(component.schoolPerformanceChartData.datasets[0].data).toEqual([]);

    (component as any).setSchoolPerformanceChartRecords([undated, { ...undated, id: 9 }], 2);
    expect(component.schoolPerformanceVisualizationMode).toBe('undated');
  });

  it('keeps the full aggregate and chart window independent from filtered table requests', () => {
    performanceService.summary.mockReturnValue(of(summary(12)));
    component.setActiveTab('school-performance');
    component.onSchoolPerformanceSchoolChange(4);

    expect(component.schoolPerformanceSummary).toEqual(summary(12).data);
    expect(performanceService.summary).toHaveBeenCalledTimes(1);
    expect(performanceService.list).toHaveBeenNthCalledWith(2, 12, 0, 50, {
      sortBy: 'examDate', sortDirection: 'desc'
    });
    expect(performanceService.list).toHaveBeenLastCalledWith(12, 0, 10, {
      search: '', schoolId: 4, sortBy: 'examDate', sortDirection: 'desc'
    });
  });

  it('resets server pagination when the selected page size changes', () => {
    component.schoolPerformancePage = 3;
    component.schoolPerformanceTotalPages = 5;
    component.schoolPerformancePageSizeChange(25);

    expect(component.schoolPerformancePageSize).toBe(25);
    expect(component.schoolPerformancePage).toBe(0);
    expect(performanceService.list).toHaveBeenNthCalledWith(1, 12, 0, 25);
  });

  it('does not expose performance records when the API denies access', () => {
    const denied = { status: 403, error: { message: 'Access denied.' } };
    performanceService.list.mockReturnValue(throwError(() => denied));
    performanceService.summary.mockReturnValue(throwError(() => denied));

    component.setActiveTab('school-performance');

    expect(component.schoolPerformanceRecords).toEqual([]);
    expect(component.schoolPerformanceSummary).toBeNull();
    expect(component.schoolPerformanceLoaded).toBe(false);
    expect(component.schoolPerformanceError).toBe('Access denied.');
  });

  it('supports successful empty loading and retry after an error', () => {
    performanceService.list
      .mockReturnValueOnce(throwError(() => ({ error: { message: 'Unavailable' } })))
      .mockReturnValueOnce(of(page([])))
      .mockReturnValueOnce(of(page([])));

    component.setActiveTab('school-performance');

    expect(component.schoolPerformanceError).toBe('Unavailable');
    expect(component.schoolPerformanceLoaded).toBe(false);

    component.retrySchoolPerformance();

    expect(component.schoolPerformanceLoaded).toBe(true);
    expect(component.schoolPerformanceRecords).toEqual([]);
  });

  it('keeps chart failures distinct from an empty history and supports a chart retry', () => {
    performanceService.list
      .mockReturnValueOnce(of(page([record])))
      .mockReturnValueOnce(throwError(() => ({ error: { message: 'Chart unavailable' } })))
      .mockReturnValueOnce(of(page([record])));

    component.setActiveTab('school-performance');

    expect(component.schoolPerformanceLoaded).toBe(true);
    expect(component.schoolPerformanceChartError).toBe('Chart unavailable');
    expect(component.schoolPerformanceVisualizationMode).toBe('error');

    component.retrySchoolPerformanceChart();

    expect(component.schoolPerformanceChartLoaded).toBe(true);
    expect(component.schoolPerformanceChartError).toBe('');
    expect(component.schoolPerformanceVisualizationMode).toBe('single');
  });

  it('preselects the student school and preserves a user change after options load', () => {
    const schools$ = new Subject<{
      data: { content: { id: number; name: string; code: string }[]; totalPages: number };
    }>();
    schoolService.getActiveSchools.mockReturnValue(schools$);
    component.student = { schoolId: 4 } as StudentDetails;

    component.openAddSchoolPerformance();

    expect(component.schoolPerformanceForm.schoolId).toBe(4);
    component.schoolPerformanceForm.schoolId = 5;
    schools$.next({
      data: { content: [{ id: 4, name: 'Central School', code: 'CS' }], totalPages: 1 }
    });

    expect(component.schoolPerformanceForm.schoolId).toBe(5);
    expect(component.schoolPerformanceSchools).toEqual([
      { id: 4, name: 'Central School', code: 'CS' }
    ]);
  });

  it('leaves the school unselected when the student has no school and resets on reopen', () => {
    component.student = { schoolId: null } as StudentDetails;
    component.openAddSchoolPerformance();

    expect(component.schoolPerformanceForm.schoolId).toBeNull();
    component.schoolPerformanceForm.schoolId = 5;
    component.closeSchoolPerformanceModal();

    component.student = { schoolId: 4 } as StudentDetails;
    component.openAddSchoolPerformance();

    expect(component.schoolPerformanceForm.schoolId).toBe(4);
  });

  it('paginates records without reloading the summary', () => {
    performanceService.list
      .mockReturnValueOnce(of(page([record], 0, 2, 21)))
      .mockReturnValueOnce(of(page([record], 0, 2, 21)))
      .mockReturnValueOnce(of(page([], 1, 2, 21)));

    component.setActiveTab('school-performance');
    component.schoolPerformancePageChange(1);

    expect(performanceService.list).toHaveBeenNthCalledWith(3, 12, 1, 10);
    expect(performanceService.summary).toHaveBeenCalledTimes(1);
  });

  it('combines debounced search, school filtering, sorting, and direction in the list request', () => {
    vi.useFakeTimers();
    try {
      component.setActiveTab('school-performance');

      component.onSchoolPerformanceSearch('Final Exam');
      vi.advanceTimersByTime(300);
      component.onSchoolPerformanceSchoolChange(4);
      component.onSchoolPerformanceSortOrderChange('schoolName:asc');

      expect(performanceService.list).toHaveBeenLastCalledWith(12, 0, 10, {
        search: 'Final Exam',
        schoolId: 4,
        sortBy: 'schoolName',
        sortDirection: 'asc'
      });
      expect(component.schoolPerformanceSummary).toEqual(summary().data);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets list filters to the backend default ordering', () => {
    component.schoolPerformanceSearch = 'Final Exam';
    component.schoolPerformanceSchoolId = 4;
    component.schoolPerformanceSortBy = 'schoolName';
    component.schoolPerformanceSortDirection = 'asc';
    component.schoolPerformancePage = 2;

    component.clearSchoolPerformanceFilters();

    expect(component.schoolPerformanceSearch).toBe('');
    expect(component.schoolPerformanceSchoolId).toBeNull();
    expect(component.schoolPerformanceSortBy).toBe('examDate');
    expect(component.schoolPerformanceSortDirection).toBe('desc');
    expect(component.schoolPerformancePage).toBe(0);
    expect(performanceService.list).toHaveBeenCalledWith(12, 0, 10);
  });

  it('renders the search, school, sorting, and clear controls for the performance tab', () => {
    component.student = { id: 12, firstName: 'Test', lastName: 'Student' } as unknown as StudentDetails;
    component.loading = false;
    component.setActiveTab('school-performance');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('input[aria-label="Search"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('.school-performance-filters select').length).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('School');
    expect(fixture.nativeElement.textContent).toContain('Sort order');
  });

  it('rejects blank obtained marks without converting them to zero', () => {
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'Final Exam',
      examDate: null,
      maximumMarks: 100,
      obtainedMarks: '' as unknown as number,
      version: null
    };

    component.saveSchoolPerformance();

    expect(component.schoolPerformanceFormError).toBe('Obtained marks are required.');
    expect(performanceService.create).not.toHaveBeenCalled();
  });

  it('accepts zero obtained marks', () => {
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'Final Exam',
      examDate: null,
      maximumMarks: 100,
      obtainedMarks: 0,
      version: null
    };

    component.saveSchoolPerformance();

    expect(performanceService.create).toHaveBeenCalledWith(12, {
      schoolId: 4,
      examName: 'Final Exam',
      examDate: null,
      maximumMarks: 100,
      obtainedMarks: 0
    });
  });

  it('previews percentages with two decimals and rejects invalid maximum marks', () => {
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'Thirds',
      examDate: null,
      maximumMarks: 3,
      obtainedMarks: 1,
      version: null
    };
    expect(component.schoolPerformancePercentagePreview).toBe(33.33);
    expect(component.canSaveSchoolPerformance).toBe(true);

    component.schoolPerformanceForm.maximumMarks = 40;
    component.schoolPerformanceForm.obtainedMarks = 1.07;
    expect(component.schoolPerformancePercentagePreview).toBe(2.68);

    component.schoolPerformanceForm.maximumMarks = 0;
    expect(component.schoolPerformancePercentagePreview).toBeNull();
    expect(component.canSaveSchoolPerformance).toBe(false);
    component.saveSchoolPerformance();
    expect(component.schoolPerformanceFormError).toBe('Maximum marks must be greater than zero.');
    expect(performanceService.create).not.toHaveBeenCalled();
  });

  it('uses text decimal inputs with no native number steppers or wheel mutation', () => {
    component.student = { schoolId: 4 } as StudentDetails;
    component.openAddSchoolPerformance();
    fixture.detectChanges();

    const maximumInput = fixture.nativeElement.querySelector('input[name="maximumMarks"]') as HTMLInputElement;
    const obtainedInput = fixture.nativeElement.querySelector('input[name="obtainedMarks"]') as HTMLInputElement;
    expect(maximumInput.type).toBe('text');
    expect(maximumInput.inputMode).toBe('decimal');
    expect(obtainedInput.type).toBe('text');
    expect(obtainedInput.inputMode).toBe('decimal');
    expect(maximumInput.getAttribute('step')).toBeNull();
    expect(obtainedInput.getAttribute('step')).toBeNull();
    expect((fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('formats date-only examination values without a timezone shift', () => {
    expect(component.formatSchoolPerformanceDate('2026-01-01')).toBe('01 Jan 2026');
  });

  it('accepts past and today exam dates', () => {
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'Past Exam',
      examDate: localDate(-1),
      maximumMarks: 100,
      obtainedMarks: 80,
      version: null
    };
    component.saveSchoolPerformance();

    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'Today Exam',
      examDate: localDate(),
      maximumMarks: 100,
      obtainedMarks: 80,
      version: null
    };
    component.saveSchoolPerformance();

    expect(performanceService.create).toHaveBeenCalledTimes(2);
  });

  it('rejects future exam dates and exposes the local date maximum', () => {
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'Future Exam',
      examDate: localDate(1),
      maximumMarks: 100,
      obtainedMarks: 80,
      version: null
    };

    expect(component.schoolPerformanceMaxExamDate).toBe(localDate());
    expect(component.isSchoolPerformanceDateInvalid()).toBe(true);
    component.saveSchoolPerformance();

    expect(component.schoolPerformanceFormError)
      .toBe('Future exam dates are not allowed. Please select today or an earlier date.');
    expect(performanceService.create).not.toHaveBeenCalled();
  });

  it('binds the local date maximum and disables submit for a future date', () => {
    component.student = { schoolId: 4 } as StudentDetails;
    component.openAddSchoolPerformance();
    component.schoolPerformanceForm.examDate = localDate(1);
    fixture.detectChanges();

    const dateInput = fixture.nativeElement.querySelector('input[name="examDate"]') as HTMLInputElement;
    const submitButton = fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;

    expect(dateInput.max).toBe(localDate());
    expect(submitButton.disabled).toBe(true);
    expect(fixture.nativeElement.textContent)
      .toContain('Future exam dates are not allowed. Please select today or an earlier date.');
  });

  it('rejects a future exam date while editing an existing record', () => {
    component.openEditSchoolPerformance(record);
    component.schoolPerformanceForm.examDate = localDate(1);

    component.saveSchoolPerformance();

    expect(component.schoolPerformanceFormError)
      .toBe('Future exam dates are not allowed. Please select today or an earlier date.');
    expect(performanceService.update).not.toHaveBeenCalled();
  });

  it('rejects obtained marks greater than maximum marks', () => {
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'Final Exam',
      examDate: null,
      maximumMarks: 100,
      obtainedMarks: 100.01,
      version: null
    };

    component.saveSchoolPerformance();

    expect(component.schoolPerformanceFormError).toBe('Obtained marks cannot exceed maximum marks.');
    expect(performanceService.create).not.toHaveBeenCalled();
  });

  it('refreshes records and summary after create and delete', () => {
    component.setActiveTab('school-performance');
    component.openAddSchoolPerformance();
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: '  New Exam ',
      examDate: null,
      maximumMarks: 100,
      obtainedMarks: 80,
      version: null
    };

    component.saveSchoolPerformance();

    expect(performanceService.create).toHaveBeenCalledWith(12, {
      schoolId: 4,
      examName: 'New Exam',
      examDate: null,
      maximumMarks: 100,
      obtainedMarks: 80
    });
    expect(performanceService.list).toHaveBeenCalledTimes(4);
    expect(performanceService.summary).toHaveBeenCalledTimes(2);

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    component.deleteSchoolPerformance(record);
    component.confirmDeleteSchoolPerformance();

    expect(performanceService.delete).toHaveBeenCalledWith(12, 8);
    expect(performanceService.list).toHaveBeenCalledTimes(6);
    vi.restoreAllMocks();
  });

  it('shows a rejected create inline and keeps the form open for retry', () => {
    performanceService.create.mockReturnValue(
      throwError(() => ({ error: { message: 'Create rejected' } }))
    );
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'New Exam',
      examDate: null,
      maximumMarks: 100,
      obtainedMarks: 80,
      version: null
    };
    component.schoolPerformanceModalOpen = true;

    component.saveSchoolPerformance();

    expect(component.schoolPerformanceFormError).toBe('Create rejected');
    expect(component.schoolPerformanceModalOpen).toBe(true);
    expect(feedbackService.show).not.toHaveBeenCalled();
    expect(performanceService.list).not.toHaveBeenCalled();
  });

  it('saves an edit using its version and refreshes the authoritative summary', () => {
    component.openEditSchoolPerformance(record);
    component.schoolPerformanceForm.obtainedMarks = 82;

    component.saveSchoolPerformance();

    expect(performanceService.update).toHaveBeenCalledWith(12, record.id, {
      schoolId: record.schoolId,
      examName: record.examName,
      examDate: record.examDate,
      maximumMarks: record.maximumMarks,
      obtainedMarks: 82,
      version: record.version
    });
    expect(component.schoolPerformanceModalOpen).toBe(false);
    expect(performanceService.summary).toHaveBeenCalledTimes(1);
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success', message: 'School performance saved successfully.'
    });
  });

  it('loads the previous page when deleting the only record on the last page', () => {
    performanceService.list
      .mockReturnValueOnce(of(page([], 1, 1)))
      .mockReturnValueOnce(of(page([record], 0, 1)));
    performanceService.summary.mockReturnValueOnce(of(summary(1)));
    component.schoolPerformancePage = 1;
    component.schoolPerformanceTotalPages = 2;
    component.schoolPerformanceLoaded = true;
    component.schoolPerformanceSummary = summary(2).data;

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    component.deleteSchoolPerformance(record);
    component.confirmDeleteSchoolPerformance();

    expect(performanceService.list).toHaveBeenNthCalledWith(1, 12, 1, 10);
    expect(performanceService.list).toHaveBeenNthCalledWith(2, 12, 0, 50, {
      sortBy: 'examDate', sortDirection: 'desc'
    });
    expect(performanceService.list).toHaveBeenNthCalledWith(3, 12, 0, 10);
    expect(component.schoolPerformancePage).toBe(0);
    expect(component.schoolPerformanceRecords).toEqual([record]);
    vi.restoreAllMocks();
  });

  it('keeps page zero and shows an empty state when deleting the last record overall', () => {
    performanceService.list
      .mockReturnValueOnce(of(page([], 0, 0)))
      .mockReturnValueOnce(of(page([], 0, 0)));
    performanceService.summary.mockReturnValueOnce(of(summary(0)));
    component.schoolPerformancePage = 0;
    component.schoolPerformanceTotalPages = 1;
    component.schoolPerformanceLoaded = true;
    component.schoolPerformanceSummary = summary().data;

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    component.deleteSchoolPerformance(record);
    component.confirmDeleteSchoolPerformance();

    expect(performanceService.list).toHaveBeenCalledTimes(2);
    expect(performanceService.summary).toHaveBeenCalledTimes(1);
    expect(component.schoolPerformancePage).toBe(0);
    expect(component.schoolPerformanceRecords).toEqual([]);
    vi.restoreAllMocks();
  });

  it('clamps to page zero when deletion empties a later page and the full result set', () => {
    performanceService.list
      .mockReturnValueOnce(of(page([], 2, 0, 0)))
      .mockReturnValueOnce(of(page([], 0, 0, 0)))
      .mockReturnValueOnce(of(page([], 0, 0, 0)));
    performanceService.summary.mockReturnValueOnce(of(summary(0)));
    component.schoolPerformancePage = 2;
    component.schoolPerformanceTotalPages = 3;
    component.schoolPerformanceLoaded = true;
    component.schoolPerformanceSummary = summary(3).data;

    component.deleteSchoolPerformance(record);
    component.confirmDeleteSchoolPerformance();

    expect(component.schoolPerformancePage).toBe(0);
    expect(component.schoolPerformanceRecords).toEqual([]);
    expect(performanceService.list).toHaveBeenNthCalledWith(1, 12, 2, 10);
    expect(performanceService.list).toHaveBeenNthCalledWith(2, 12, 0, 50, {
      sortBy: 'examDate', sortDirection: 'desc'
    });
    expect(performanceService.list).toHaveBeenNthCalledWith(3, 12, 0, 10);
  });

  it('refreshes the current page once when it remains valid after deletion', () => {
    performanceService.list.mockReturnValueOnce(of(page([record], 0, 1)));
    performanceService.summary.mockReturnValueOnce(of(summary(1)));
    component.schoolPerformancePage = 0;
    component.schoolPerformanceTotalPages = 1;
    component.schoolPerformanceLoaded = true;
    component.schoolPerformanceSummary = summary(2).data;

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    component.deleteSchoolPerformance(record);
    component.confirmDeleteSchoolPerformance();

    expect(performanceService.list).toHaveBeenCalledWith(12, 0, 50, {
      sortBy: 'examDate', sortDirection: 'desc'
    });
    expect(performanceService.list).toHaveBeenCalledTimes(2);
    expect(performanceService.summary).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it('exposes a reload option for optimistic-lock conflicts', () => {
    performanceService.update.mockReturnValue(throwError(() => ({ status: 409 })));
    component.openEditSchoolPerformance(record);
    component.schoolPerformanceForm = {
      schoolId: 4,
      examName: 'Final Exam',
      examDate: '2026-10-31',
      maximumMarks: 100,
      obtainedMarks: 75,
      version: 1
    };

    component.saveSchoolPerformance();

    expect(component.schoolPerformanceConflict).toBe(true);
    expect(component.schoolPerformanceFormError).toContain('changed by another request');
  });

  it('renders the delete confirmation and does not delete until confirmed', () => {
    component.schoolPerformanceRecords = [record];
    component.deleteSchoolPerformance(record);
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('.confirmation-dialog') as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Final Exam');
    expect(dialog.textContent).toContain('Central School');
    expect(dialog.textContent).toContain('31 Oct 2026');
    expect(performanceService.delete).not.toHaveBeenCalled();

    component.cancelDeleteSchoolPerformance();
    expect(component.schoolPerformanceDeleteDialogOpen).toBe(false);
    expect(performanceService.delete).not.toHaveBeenCalled();
  });

  it('shows busy dialog state and blocks duplicate deletion while pending', () => {
    const pending = new Subject<unknown>();
    performanceService.delete.mockReturnValue(pending.asObservable());
    component.deleteSchoolPerformance(record);
    component.confirmDeleteSchoolPerformance();
    component.confirmDeleteSchoolPerformance();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('.confirmation-dialog') as HTMLElement;
    expect(performanceService.delete).toHaveBeenCalledTimes(1);
    expect(dialog.querySelector('.confirm-button')?.getAttribute('disabled')).not.toBeNull();
    expect(dialog.textContent).toContain('Deleting...');

    pending.error({ error: { message: 'Delete failed' } });
    fixture.detectChanges();
    expect(component.schoolPerformanceDeleteError).toBe('Delete failed');
    expect(component.schoolPerformanceDeletingId).toBeNull();
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('preserves an inactive historical school while editing a record', () => {
    schoolService.getActiveSchools.mockReturnValue(of({
      data: { content: [{ id: 5, name: 'Current School', code: 'CS' }], totalPages: 1 }
    }));

    component.openEditSchoolPerformance(record);

    expect(component.schoolPerformanceForm.schoolId).toBe(record.schoolId);
    expect(component.schoolPerformanceForm.examName).toBe(record.examName);
    expect(component.schoolPerformanceSchools).toContainEqual({
      id: record.schoolId,
      name: `${record.schoolName} (Historical)`,
      code: ''
    });
  });

  it('successfully revises a payment once and renders no stale edit error', () => {
    component.editingPayment = {
      id: 22, status: 'VERIFIED', amount: 100, paymentType: 'INSTALLMENT',
      discountType: 'NONE', discountValue: 0, paymentMethod: 'CASH',
      paymentDate: '2026-10-31', notes: null
    } as any;
    component.openPaymentEdit(component.editingPayment!);
    component.editRevisionReason = 'Correction';
    component.savePaymentEdit();
    fixture.detectChanges();

    expect(feeService.updatePayment).toHaveBeenCalledTimes(1);
    expect(component.paymentSaving).toBe(false);
    expect(component.paymentEditPopupOpen).toBe(false);
    expect(feedbackService.show).toHaveBeenCalledTimes(1);
    expect(feedbackService.show).toHaveBeenCalledWith({ kind: 'success', message: 'Payment updated successfully.' });
  });

  it('parses revised payment decimals safely and sends the exact cent value', () => {
    component.openPaymentEdit({
      id: 22, status: 'VERIFIED', amount: 100, paymentType: 'INSTALLMENT',
      discountType: 'NONE', discountValue: 0, paymentMethod: 'CASH',
      paymentDate: '2026-10-31', notes: null
    } as any);
    component.editPaymentAmountInput = '99.75';
    component.onEditPaymentAmountChange();
    component.editRevisionReason = 'Correction';
    component.savePaymentEdit();

    expect(feeService.updatePayment).toHaveBeenCalledWith(22, expect.objectContaining({
      amount: 99.75,
      discountValue: 0
    }));
  });

  it('rejects invalid edit amount text without sending a payment revision', () => {
    component.openPaymentEdit({
      id: 22, status: 'VERIFIED', amount: 100, paymentType: 'INSTALLMENT',
      discountType: 'NONE', discountValue: 0, paymentMethod: 'CASH',
      paymentDate: '2026-10-31', notes: null
    } as any);
    component.editPaymentAmountInput = '100.001';
    component.onEditPaymentAmountChange();
    component.editRevisionReason = 'Correction';
    component.savePaymentEdit();

    expect(component.editPaymentAmountError).toContain('two decimal places');
    expect(feeService.updatePayment).not.toHaveBeenCalled();
  });

  it('shows every payment in latest-first order with stable ordering for matching dates and paginates the complete result', () => {
    const payments = [
      ...Array.from({ length: 10 }, (_, index) => feePayment({
        id: index + 1,
        paymentDate: `2026-10-${String(index + 1).padStart(2, '0')}`,
        paymentMethod: index % 2 === 0 ? 'CASH' : 'UPI',
        status: index % 2 === 0 ? 'INVALID' : 'VERIFIED'
      })),
      feePayment({ id: 30, paymentDate: '2026-10-10', status: 'INVALID', paymentMethod: 'CASH' }),
      feePayment({ id: 29, paymentDate: '2026-10-10', status: 'VERIFIED', paymentMethod: 'UPI' })
    ];
    feeService.getPayments.mockReturnValueOnce(of(payments));
    (component as any).loadFeePayments(44);

    expect(feeService.getPayments).toHaveBeenCalledWith(44);
    expect(component.feePayments).toHaveLength(12);
    expect(component.feePayments.slice(0, 3).map(payment => payment.id)).toEqual([30, 29, 10]);
    expect(component.feePayments.some(payment => payment.status === 'INVALID')).toBe(true);
    expect(component.feePayments.some(payment => payment.paymentMethod === 'CASH')).toBe(true);
    expect(component.feePaymentPageSize).toBe(10);
    expect(component.pagedFeePayments).toHaveLength(10);
    expect(component.pagedFeePayments.map(payment => payment.id)).toEqual([30, 29, 10, 9, 8, 7, 6, 5, 4, 3]);
    component.feePaymentPage = 2;
    expect(component.pagedFeePayments.map(payment => payment.id)).toEqual([2, 1]);

    component.setFeePaymentPageSize(25);
    expect(component.feePaymentPageSize).toBe(25);
    expect(component.feePaymentPage).toBe(1);
    expect(component.pagedFeePayments).toHaveLength(12);
    component.setFeePaymentPageSize(50);
    expect(component.feePaymentPageSize).toBe(50);
    component.setFeePaymentPageSize(100);
    expect(component.feePaymentPageSize).toBe(50);
  });

  it('renders the primary Add Payment action only for an open fee and polishes payment history semantics', () => {
    component.student = personalStudent();
    component.studentFee = {
      id: 44,
      studentId: 12,
      payableAmount: 1000,
      paidAmount: 100,
      remainingAmount: 900,
      status: 'REMAINING'
    } as any;
    feeService.getPayments.mockReturnValueOnce(of([
      feePayment({ discountAmount: 25, notes: '  ', revisionReason: ' ', revisedFromPaymentId: 0 }),
      feePayment({ id: 23, status: 'INVALID', paymentMethod: 'CASH', revisionReason: 'Corrected receipt', revisedFromPaymentId: 22 })
    ]));
    (component as any).loadFeePayments(44);
    component.activeTab = 'fees';
    component.loading = false;
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    const addPayment = root.querySelector('.fee-add-payment-button') as HTMLButtonElement;
    expect(addPayment).not.toBeNull();
    expect(addPayment.textContent).toContain('Add Payment');
    expect(addPayment.querySelector('.fee-add-payment-plus svg')).not.toBeNull();
    expect(root.querySelector('.fee-payment-history-error')).toBeNull();
    expect(root.querySelector('.payment-history-retry')).toBeNull();

    const verified = root.querySelector('.payment-status--verified') as HTMLElement;
    expect(verified.textContent).toContain('Verified');
    expect(verified.querySelector('svg use')?.getAttribute('href')).toBe('#sidebar-icon-check-circle');
    expect(root.querySelector('.payment-status--invalid')?.textContent).toContain('Invalidated');
    expect(Array.from(root.querySelectorAll('.payment-method-label use'), icon => icon.getAttribute('href')))
      .toEqual(['#sidebar-icon-wallet', '#sidebar-icon-phone']);
    expect(root.querySelectorAll('.payment-row-action--receipt')).toHaveLength(2);
    expect(root.querySelector('.fee-payment-filters')).toBeNull();
    expect(root.querySelector('.fee-payment-ledger-summary')?.textContent).toContain('2 recorded payments');
    expect(root.querySelector('.pagination-info')?.textContent.replace(/\s+/g, ' ')).toContain('Showing 1 – 2 of 2');
    expect(root.querySelectorAll('#feePaymentPageSize option')).toHaveLength(3);
    expect(root.querySelector('.pagination-button[aria-label="Previous page"]')).not.toBeNull();
    expect(root.querySelector('.pagination-button[aria-label="Next page"]')).not.toBeNull();
    expect(root.querySelectorAll('.payment-extra-note')).toHaveLength(2);
    expect(root.textContent).toContain('Revision: Corrected receipt');
    expect(root.textContent).toContain('Revised from payment #22');
    expect(component.paymentRevisionReason(feePayment({ revisionReason: '  ' }))).toBeNull();
    expect(component.isValidPaymentReference(0)).toBe(false);
    expect(component.isValidPaymentReference(22)).toBe(true);

    component.studentFee = { ...component.studentFee, status: 'PAID', remainingAmount: 0 } as any;
    fixture.changeDetectorRef.detectChanges();
    expect(root.querySelector('.fee-add-payment-button')).toBeNull();
  });

  it('shows payment-history retry only for an actual failure and clears it after a successful retry', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    component.student = personalStudent();
    component.studentFee = {
      id: 44,
      studentId: 12,
      payableAmount: 1000,
      paidAmount: 100,
      remainingAmount: 900,
      status: 'REMAINING'
    } as any;
    component.feePayments = [feePayment()];
    component.feePaymentsLoading = false;
    component.feePaymentsError = '';
    component.activeTab = 'fees';
    component.loading = false;
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.fee-payment-history-error')).toBeNull();
    expect(root.querySelector('.fee-payments-table tbody tr')).not.toBeNull();

    feeService.getPayments.mockReturnValueOnce(throwError(() => ({ error: { message: 'Payment history is unavailable.' } })));
    (component as any).loadFeePayments(44);
    feeService.getPayments.mockReturnValueOnce(of([feePayment({ id: 24 })]));
    const retry = root.querySelector('.payment-history-retry') as HTMLButtonElement;
    expect(retry).not.toBeNull();
    expect(root.textContent).toContain('Payment history is unavailable.');

    retry.click();
    expect(feeService.getPayments).toHaveBeenCalledWith(44);
    expect(component.feePaymentsError).toBe('');
    expect(root.querySelector('.fee-payment-history-error')).toBeNull();
    expect(root.querySelector('.fee-payments-table tbody tr')).not.toBeNull();
    consoleError.mockRestore();
  });

  it('uses semantic fee labels, Indian rupee grouping, and only offers payment for an open balance', () => {
    component.studentFee = { id: 7, status: 'REMAINING', remainingAmount: 12500, payableAmount: 15000 } as any;
    expect(component.canAddPayment).toBe(true);
    expect(component.formatFeeStatus('REMAINING')).toBe('Remaining');
    expect(component.formatFeeEnum('NONE')).toBe('No discount');
    expect(component.formatFeeAmount(12500)).toBe('12,500.00');

    component.studentFee = { ...component.studentFee, status: 'PAID', remainingAmount: 0 } as any;
    expect(component.canAddPayment).toBe(false);
  });

  it('renders payment revision failure inline and permits a retry', () => {
    feeService.updatePayment.mockReturnValueOnce(throwError(() => ({ error: { message: 'Revision failed' } })));
    component.editingPayment = { id: 22, status: 'VERIFIED', amount: 100, paymentType: 'INSTALLMENT', discountType: 'NONE', discountValue: 0, paymentMethod: 'CASH', paymentDate: '2026-10-31', notes: null } as any;
    component.openPaymentEdit(component.editingPayment!);
    component.editRevisionReason = 'Correction';
    component.savePaymentEdit();
    fixture.detectChanges();

    expect(component.paymentSaving).toBe(false);
    expect(component.paymentEditPopupOpen).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Revision failed');
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).toBeTruthy();
    expect(feedbackService.show).not.toHaveBeenCalled();

    feeService.updatePayment.mockReturnValueOnce(of({}));
    component.savePaymentEdit();
    expect(feeService.updatePayment).toHaveBeenCalledTimes(2);
  });

  it('blocks duplicate payment revisions while the first request is pending', () => {
    const pending = new Subject<unknown>();
    feeService.updatePayment.mockReturnValue(pending.asObservable());
    component.editingPayment = { id: 22, status: 'VERIFIED', amount: 100, paymentType: 'INSTALLMENT', discountType: 'NONE', discountValue: 0, paymentMethod: 'CASH', paymentDate: '2026-10-31', notes: null } as any;
    component.openPaymentEdit(component.editingPayment!);
    component.editRevisionReason = 'Correction';
    component.savePaymentEdit();
    component.savePaymentEdit();
    fixture.detectChanges();

    expect(feeService.updatePayment).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('Saving...');
    expect((fixture.nativeElement.querySelector('.student-payment-primary-button') as HTMLButtonElement).disabled).toBe(true);
    pending.error({ error: { message: 'Temporary failure' } });
    expect(component.paymentSaving).toBe(false);
  });

  it('loads a receipt without showing mutation success feedback and reports download failures inline', () => {
    component.studentFee = { id: 7 } as any;
    const payment = { id: 22, status: 'VERIFIED' } as any;
    receiptService.getById.mockReturnValue(of(null));
    receiptService.getByStudentFee.mockReturnValueOnce(of([{ id: 8, paymentId: 22, receiptNumber: 'R-8', institutionName: 'CMS' }])).mockReturnValueOnce(throwError(() => ({ error: { message: 'Receipt unavailable' } })));
    component.openPaymentReceipt(payment);
    expect(component.selectedReceipt?.id).toBe(8);
    expect(feedbackService.show).not.toHaveBeenCalled();
    component.openPaymentReceipt(payment);
    fixture.detectChanges();
    expect(component.receiptErrorMessage).toBe('Receipt unavailable');
    expect(fixture.nativeElement.textContent).toContain('Receipt unavailable');
  });

  it('recovers from receipt retrieval failure when the existing receipt action is repeated', () => {
    component.studentFee = { id: 7 } as any;
    const payment = { id: 22, status: 'VERIFIED' } as any;
    receiptService.getByStudentFee
      .mockReturnValueOnce(throwError(() => ({ error: { message: 'Temporary receipt failure' } })))
      .mockReturnValueOnce(of([{ id: 8, paymentId: 22, receiptNumber: 'R-8', institutionName: 'CMS' }]));
    receiptService.getById.mockReturnValue(of(null));

    component.openPaymentReceipt(payment);
    expect(component.receiptErrorMessage).toBe('Temporary receipt failure');
    expect(component.receiptLoading).toBe(false);
    expect(feedbackService.show).not.toHaveBeenCalled();

    component.openPaymentReceipt(payment);
    expect(receiptService.getByStudentFee).toHaveBeenCalledTimes(2);
    expect(component.receiptErrorMessage).toBe('');
    expect(component.selectedReceipt?.id).toBe(8);
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('renders the overview metrics with semantic labels and preserves the existing actions', () => {
    component.student = {
      id: 12,
      name: 'Aarav Kumar Subramanian Iyer',
      rollNumber: '2026-CLASS-10-SECTION-B-STUDENT-0001',
      enrollmentNumber: 'ENR-2026-CLASS-10-SECTION-B-0001',
      email: 'aarav.subramanian.iyer.synthetic@example.test',
      phone: null,
      alternatePhone: null,
      address: null,
      isActive: true,
      academicYearId: 2026,
      academicYearName: '2026–27',
      classId: 10,
      className: 'Class 10',
      sectionId: 2,
      sectionName: 'B',
      schoolId: 1,
      schoolName: 'Synthetic Public School',
      gender: 'Male',
      branchId: null,
      branchName: null,
      boardMediumId: null,
      boardMediumName: null
    } as StudentDetails;
    component.loading = false;
    component.attendance = [
      { status: 'PRESENT', attendanceDate: '2026-12-03' },
      { status: 'PRESENT', attendanceDate: '2026-12-02' },
      { status: 'ABSENT', attendanceDate: '2026-12-01' }
    ] as any;
    component.studentFee = {
      id: 44,
      studentId: 12,
      payableAmount: 1_000_000,
      paidAmount: 125_000,
      remainingAmount: 875_000,
      status: 'REMAINING'
    } as any;
    component.marksLoaded = true;
    component.marksTotalElements = 3;
    component.schoolPerformanceLoaded = true;
    component.schoolPerformanceSummary = summary().data;

    fixture.changeDetectorRef.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    const attendanceMetrics = Array.from(root.querySelectorAll('.attendance-summary-metric')) as HTMLElement[];
    expect(root.querySelector('.status-badge')?.textContent).toContain('Active');
    expect(attendanceMetrics).toHaveLength(3);
    expect(attendanceMetrics[0].querySelector('.attendance-summary-number')?.textContent).toContain('67%');
    expect(attendanceMetrics[1].querySelector('.attendance-summary-number')?.textContent).toContain('2');
    expect(attendanceMetrics[1].querySelector('.attendance-summary-label')?.textContent).toContain('Present');
    expect(attendanceMetrics[2].querySelector('.attendance-summary-number')?.textContent).toContain('1');
    expect(attendanceMetrics[2].querySelector('.attendance-summary-label')?.textContent).toContain('Absent');
    expect(root.querySelector('.attendance-progress')).toBeNull();
    expect(root.querySelector('.attendance-distribution')?.getAttribute('aria-label'))
      .toContain('2 present, 1 absent, 0 other statuses');
    const attendanceDistribution = Array.from(root.querySelectorAll('.attendance-distribution-segment')) as HTMLElement[];
    expect(attendanceDistribution).toHaveLength(2);
    expect(attendanceDistribution[0].style.flexGrow).toBe('2');
    expect(attendanceDistribution[1].style.flexGrow).toBe('1');
    expect(root.querySelector('.fee-primary-metric strong')?.textContent).toContain('1,000,000');
    expect(root.querySelector('.fee-summary-value--paid > strong')?.textContent).toContain('125,000');
    expect(root.querySelector('.fee-summary-value--remaining > strong')?.textContent).toContain('875,000');
    const feeProgressSegments = Array.from(root.querySelectorAll('.fee-payment-progress-segment')) as HTMLElement[];
    expect(feeProgressSegments).toHaveLength(2);
    expect(feeProgressSegments[0].style.width).toBe('12.5%');
    expect(feeProgressSegments[1].style.width).toBe('87.5%');
    expect(root.querySelector('.fee-primary-label .fee-summary-icon use')?.getAttribute('href')).toBe('#sidebar-icon-receipt');
    expect(root.querySelector('.module-summary-card--marks .module-summary-metric-value')?.textContent).toContain('3');
    expect(root.querySelector('.module-summary-card--performance .module-summary-metric-value')?.textContent).toContain('75.00%');
    expect(root.querySelector('.performance-summary-supporting')?.textContent).toContain('1 exam');
    expect(Array.from(root.querySelectorAll('.overview-grid .info-card-icon use'), icon => icon.getAttribute('href')))
      .toEqual(['#sidebar-icon-users', '#sidebar-icon-notebook', '#sidebar-icon-presentation', '#sidebar-icon-calendar-check']);
    expect(Array.from(root.querySelectorAll('.detail-card-icon use'), icon => icon.getAttribute('href')))
      .toEqual(['#sidebar-icon-school', '#sidebar-icon-calendar-check', '#sidebar-icon-presentation', '#sidebar-icon-dashboard', '#sidebar-icon-notebook', '#sidebar-icon-clipboard-check']);
    expect(Array.from(root.querySelectorAll('.module-summary-heading .module-summary-icon use'), icon => icon.getAttribute('href')))
      .toEqual(['#sidebar-icon-calendar-check', '#sidebar-icon-wallet', '#sidebar-icon-chart-column', '#sidebar-icon-chart-pie']);
    expect(attendanceMetrics[1].querySelector('.attendance-count-icon use')?.getAttribute('href')).toBe('#sidebar-icon-check-circle');
    expect(attendanceMetrics[2].querySelector('.attendance-count-icon use')?.getAttribute('href')).toBe('#sidebar-icon-x-circle');
    expect(root.querySelector('.fee-summary-value--paid .fee-summary-icon use')?.getAttribute('href')).toBe('#sidebar-icon-check-circle');
    expect(root.querySelector('.fee-summary-value--remaining .fee-summary-icon use')?.getAttribute('href')).toBe('#sidebar-icon-clock');
    expect(root.querySelector('.fee-summary-value--remaining .fee-summary-icon use')?.getAttribute('href')).toBe('#sidebar-icon-clock');
    expect(Array.from(root.querySelectorAll('.workspace-icon-tile')).every(icon => icon.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(root.textContent).not.toContain('overdue');
    expect(root.querySelector('.download-button')).not.toBeNull();
    expect(root.querySelector('.edit-button')).not.toBeNull();

    const attendanceAction = root.querySelector('.module-summary-card--attendance button') as HTMLButtonElement;
    expect(attendanceAction.getAttribute('aria-label')).toBe('View attendance details');
    expect(attendanceAction.textContent).toContain('View details');
    attendanceAction.click();
    expect(component.activeTab).toBe('attendance');

    const feeAction = root.querySelector('.module-summary-card--fees button') as HTMLButtonElement;
    expect(feeAction.getAttribute('aria-label')).toBe('View fee details');
    feeAction.click();
    expect(component.activeTab).toBe('fees');

    component.activeTab = 'overview';
    component.studentFee = { ...component.studentFee!, remainingAmount: 850_000 } as any;
    fixture.changeDetectorRef.detectChanges();
    const adjustedProgress = Array.from(root.querySelectorAll('.fee-payment-progress-segment')) as HTMLElement[];
    expect(adjustedProgress).toHaveLength(3);
    expect(adjustedProgress.map(segment => segment.style.width)).toEqual(['12.5%', '2.5%', '85%']);
    expect(root.querySelector('.fee-payment-discount-note')?.textContent).toContain('₹25,000');
    expect(root.querySelector('.fee-payment-progress')?.getAttribute('aria-label')).toContain('₹25,000 payment discounts');

    component.student.isActive = false;
    fixture.changeDetectorRef.detectChanges();
    expect(root.querySelector('.status-badge.inactive')?.textContent).toContain('Inactive');

    component.studentFee = { ...component.studentFee, paidAmount: 1_000_000, remainingAmount: 0, status: 'PAID' } as any;
    fixture.changeDetectorRef.detectChanges();
    expect(root.querySelector('.fee-summary-value--settled > strong')?.textContent).toContain('0');
    expect(root.querySelector('.fee-summary-settled')?.textContent).toContain('Fully paid');
  });

  it('renders the existing Personal tab fields in identity, contact, and address sections', () => {
    component.student = personalStudent();
    component.loading = false;
    component.activeTab = 'personal';
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(Array.from(root.querySelectorAll('.personal-card-heading h3'), heading => heading.textContent?.trim()))
      .toEqual(['Identity Information', 'Contact Information', 'Address Information']);
    expect(Array.from(root.querySelectorAll('.personal-field dt'), label => label.textContent?.trim()))
      .toEqual([
        'Full Name', 'Gender', 'Student Status',
        'Email Address', 'Primary Phone', 'Alternative Phone',
        'Residential Address'
      ]);
    expect(root.querySelector('.personal-field-value')?.textContent).toContain('Aarav Kumar Subramanian Iyer');
    expect(root.querySelector('.personal-status-badge--active')?.textContent).toContain('Active');
    expect(root.querySelector('.personal-address-value')?.textContent)
      .toContain('42 Sample Road\nApartment 5, Mumbai 400001');
    expect(Array.from(root.querySelectorAll('.personal-copy-button'), button => button.getAttribute('aria-label')))
      .toEqual(['Copy email address', 'Copy primary phone', 'Copy alternative phone']);
    expect(root.querySelector('.personal-status-badge svg use')?.getAttribute('href'))
      .toBe('#sidebar-icon-check-circle');
    expect(Array.from(root.querySelectorAll('.personal-card-icon use'), icon => icon.getAttribute('href')))
      .toEqual(['#sidebar-icon-user', '#sidebar-icon-phone', '#sidebar-icon-map-pin']);
  });

  it('uses human-readable missing values and hides copy actions for missing or invalid contact data', () => {
    component.student = {
      ...personalStudent(),
      name: '   ',
      email: 'not-an-email',
      phone: '1'.repeat(21),
      alternatePhone: '   ',
      gender: null,
      address: ' \n  ',
      isActive: false
    };
    component.loading = false;
    component.activeTab = 'personal';
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(Array.from(root.querySelectorAll('.personal-field-value'), value => value.textContent?.trim()))
      .toEqual(['Not provided', 'Not provided', 'not-an-email', '1'.repeat(21), 'Not provided', 'Not provided']);
    expect(root.querySelector('.personal-status-badge--inactive')?.textContent).toContain('Inactive');
    expect(root.querySelector('.personal-status-badge svg use')?.getAttribute('href'))
      .toBe('#sidebar-icon-x-circle');
    expect(root.querySelectorAll('.personal-copy-button')).toHaveLength(0);
    expect(root.textContent).not.toContain('—');
    expect(component.displayStudentValue(undefined)).toBe('Not provided');
    expect(component.displayStudentValue(null)).toBe('Not provided');
  });

  it('renders all seven Academic fields in placement, structure, and enrollment sections', () => {
    component.student = {
      ...personalStudent(),
      academicYearName: '2026–27',
      className: 'Class 10',
      sectionName: 'B',
      boardMediumName: 'CBSE / English Medium',
      branchName: 'North Campus',
      rollNumber: 'ROLL-0007-A-01',
      enrollmentNumber: 'ENR-2026-000042'
    };
    component.loading = false;
    component.activeTab = 'academic';
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(Array.from(root.querySelectorAll('.academic-card-heading h3'), heading => heading.textContent?.trim()))
      .toEqual(['Academic Placement', 'Academic Structure', 'Enrollment Details']);
    expect(Array.from(root.querySelectorAll('.academic-placement-field dt'), label => label.textContent?.trim()))
      .toEqual(['Academic Year', 'Class', 'Section']);
    expect(Array.from(root.querySelectorAll('.academic-detail-row dt'), label => label.textContent?.trim()))
      .toEqual(['Board / Medium', 'Branch', 'Roll Number', 'Enrollment Number']);
    expect(Array.from(root.querySelectorAll('.academic-placement-field dd'), value => value.textContent?.trim()))
      .toEqual(['2026–27', 'Class 10', 'B']);
    expect(Array.from(root.querySelectorAll('.academic-detail-row dd'), value => value.textContent?.trim()))
      .toEqual(['CBSE / English Medium', 'North Campus', 'ROLL-0007-A-01', 'ENR-2026-000042']);
    expect(Array.from(root.querySelectorAll('.academic-copy-button'), button => button.getAttribute('aria-label')))
      .toEqual(['Copy roll number', 'Copy enrollment number']);
    expect(Array.from(root.querySelectorAll('.academic-placement-icon use'), icon => icon.getAttribute('href')))
      .toEqual(['#sidebar-icon-calendar-check', '#sidebar-icon-presentation', '#sidebar-icon-users']);
    expect(Array.from(root.querySelectorAll('.academic-card-icon use'), icon => icon.getAttribute('href')))
      .toEqual(['#sidebar-icon-graduation-cap', '#sidebar-icon-book-open', '#sidebar-icon-notebook']);
    expect(root.querySelector('.download-button')).not.toBeNull();
    expect(root.querySelector('.edit-button')).not.toBeNull();
  });

  it('shows Not provided for missing academic fields without copy actions', () => {
    component.student = {
      ...personalStudent(),
      academicYearName: '',
      className: '  ',
      sectionName: 'B',
      boardMediumName: null,
      branchName: undefined as any,
      rollNumber: '   ',
      enrollmentNumber: ''
    };
    component.loading = false;
    component.activeTab = 'academic';
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(Array.from(root.querySelectorAll('.academic-profile-grid dd'), value => value.textContent?.trim()))
      .toEqual(['Not provided', 'Not provided', 'B', 'Not provided', 'Not provided', 'Not provided', 'Not provided']);
    expect(root.querySelectorAll('.academic-copy-button')).toHaveLength(0);
    expect(root.querySelectorAll('.academic-placement-card .academic-placement-field')).toHaveLength(3);
    expect(root.textContent).not.toContain('—');
  });

  it('preserves long academic labels and exact identifier formatting', () => {
    const longAcademicYear = '2026–2027 Academic Session — Senior Secondary';
    const longRollNumber = 'ROLL-CLASS-10-SECTION-B-000000000007';
    const enrollmentNumber = 'ENR-2026-000000000042';
    component.student = {
      ...personalStudent(),
      academicYearName: longAcademicYear,
      className: 'Class 10 Advanced Secondary Program',
      sectionName: 'Section B — Morning Cohort',
      boardMediumName: 'CBSE Senior Secondary / English Medium',
      branchName: 'Central Institution — North Academic Wing',
      rollNumber: longRollNumber,
      enrollmentNumber
    };
    component.loading = false;
    component.activeTab = 'academic';
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    const values = Array.from(root.querySelectorAll('.academic-profile-grid dd'), value => value.textContent?.trim());
    expect(values).toContain(longAcademicYear);
    expect(values).toContain(longRollNumber);
    expect(values).toContain(enrollmentNumber);
    expect(component.isCopyableAcademicIdentifier(longRollNumber)).toBe(true);
    expect(component.isCopyableAcademicIdentifier('  ')).toBe(false);
  });

  it('copies academic identifiers exactly and reports clipboard failures', async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    try {
      await component.copyAcademicIdentifier('Roll number', 'ROLL-0007-A-01');
      expect(writeText).toHaveBeenCalledWith('ROLL-0007-A-01');
      expect(feedbackService.show).toHaveBeenLastCalledWith({
        kind: 'success',
        message: 'Roll number copied to clipboard.'
      });

      writeText.mockRejectedValueOnce(new Error('Clipboard denied'));
      await component.copyAcademicIdentifier('Enrollment number', 'ENR-2026-000042');
      expect(writeText).toHaveBeenCalledWith('ENR-2026-000042');
      expect(feedbackService.show).toHaveBeenLastCalledWith({
        kind: 'error',
        message: 'Unable to copy the enrollment number. Select it manually.'
      });
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      } else {
        Reflect.deleteProperty(navigator, 'clipboard');
      }
    }
  });

  it('keeps long valid contact values copyable without rejecting international phone text', () => {
    const longEmail = `student.${'family'.repeat(8)}@example.test`;
    const internationalPhone = '+44 (0)20 7946 0958';
    component.student = {
      ...personalStudent(),
      email: longEmail,
      phone: internationalPhone
    };
    component.loading = false;
    component.activeTab = 'personal';
    fixture.detectChanges();

    expect(component.isCopyableEmail(longEmail)).toBe(true);
    expect(component.isCopyablePhone(internationalPhone)).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('.personal-copy-button')).toHaveLength(3);
    expect(fixture.nativeElement.querySelector('.personal-address-value')?.textContent)
      .toContain('Apartment 5, Mumbai 400001');
  });

  it('copies valid Personal tab values and announces clipboard success or failure', async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    try {
      await component.copyPersonalField('Email address', 'student@example.test');
      expect(writeText).toHaveBeenCalledWith('student@example.test');
      expect(feedbackService.show).toHaveBeenLastCalledWith({
        kind: 'success',
        message: 'Email address copied to clipboard.'
      });

      writeText.mockRejectedValueOnce(new Error('Clipboard denied'));
      await component.copyPersonalField('Primary phone', '+91 98765 43210');
      expect(feedbackService.show).toHaveBeenLastCalledWith({
        kind: 'error',
        message: 'Unable to copy the primary phone. Select it manually.'
      });
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      } else {
        Reflect.deleteProperty(navigator, 'clipboard');
      }
    }
  });

  it('separates payment discounts from cash-paid progress and hides inconsistent progress', () => {
    component.studentFee = {
      id: 44,
      studentId: 12,
      originalAmount: 1100,
      discountType: 'FIXED',
      discountValue: 100,
      discountAmount: 100,
      payableAmount: 1000,
      paidAmount: 300,
      remainingAmount: 600,
      status: 'REMAINING'
    } as any;

    expect(component.feePaymentProgress).toEqual({
      paidPercent: 30,
      paymentDiscountAmount: 100,
      paymentDiscountPercent: 10,
      remainingPercent: 60
    });

    component.studentFee = { ...component.studentFee, paidAmount: 500, remainingAmount: 600 } as any;
    expect(component.feePaymentProgress).toBeNull();

    component.studentFee = { ...component.studentFee, payableAmount: 0, paidAmount: 0, remainingAmount: 0 } as any;
    expect(component.feePaymentProgress).toBeNull();
  });

  it('keeps overview loading, error, and empty states distinct from zero-value results', () => {
    component.student = {
      id: 12,
      name: 'Synthetic Student',
      rollNumber: 'S-12',
      enrollmentNumber: 'E-12',
      email: null,
      phone: null,
      alternatePhone: null,
      address: null,
      isActive: true,
      academicYearId: 2026,
      academicYearName: '2026–27',
      classId: 10,
      className: 'Class 10',
      sectionId: 2,
      sectionName: 'B',
      schoolId: 1,
      schoolName: 'Synthetic Public School',
      gender: 'Male',
      branchId: null,
      branchName: null,
      boardMediumId: null,
      boardMediumName: null
    } as StudentDetails;
    component.loading = false;
    fixture.changeDetectorRef.detectChanges();

    component.attendanceLoading = true;
    component.feesLoading = true;
    component.marksLoading = true;
    component.schoolPerformanceLoading = true;
    fixture.changeDetectorRef.detectChanges();

    let root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('Loading attendance');
    expect(root.textContent).toContain('Loading fees');
    expect(root.textContent).toContain('Loading exam results');
    expect(root.textContent).toContain('Loading school performance');

    component.attendanceLoading = false;
    component.attendanceError = 'unavailable';
    component.feesLoading = false;
    component.feesError = 'unavailable';
    component.marksLoading = false;
    component.marksError = 'unavailable';
    component.schoolPerformanceLoading = false;
    component.schoolPerformanceError = 'unavailable';
    fixture.changeDetectorRef.detectChanges();

    root = fixture.nativeElement;
    expect(root.textContent).toContain('Attendance information unavailable');
    expect(root.textContent).toContain('Fee information unavailable');
    expect(root.textContent).toContain('Exam results unavailable');
    expect(root.textContent).toContain('School performance unavailable');

    component.attendanceError = '';
    component.attendance = [];
    component.feesError = '';
    component.studentFee = null;
    component.marksError = '';
    component.marksLoaded = true;
    component.marksTotalElements = 0;
    component.schoolPerformanceError = '';
    component.schoolPerformanceLoaded = true;
    component.schoolPerformanceSummary = null;
    fixture.changeDetectorRef.detectChanges();

    root = fixture.nativeElement;
    expect(root.textContent).toContain('No attendance records');
    expect(root.textContent).toContain('No fee record');
    expect(root.textContent).toContain('No marks available');
    expect(root.textContent).toContain('No performance records');
    expect(root.querySelector('.attendance-summary-metrics')).toBeNull();
  });

  it('renders attendance KPIs and the full-history distribution, without a false zero rate', () => {
    component.loading = false;
    component.student = personalStudent();
    component.activeTab = 'attendance';
    loadAttendanceRecords([
      attendanceRecord(1, '2026-10-16', 'PRESENT'),
      attendanceRecord(2, '2026-10-15', 'ABSENT'),
      attendanceRecord(3, '2026-10-14', 'PRESENT')
    ]);
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.attendance-kpi-grid')?.textContent).toContain('67%');
    expect(root.querySelector('.attendance-kpi-grid')?.textContent).toContain('Recorded Days');
    expect(root.querySelector('.attendance-kpi--recorded strong')?.textContent?.trim()).toBe('3');
    expect(root.querySelector('.attendance-kpi--present strong')?.textContent?.trim()).toBe('2');
    expect(root.querySelector('.attendance-kpi--absent strong')?.textContent?.trim()).toBe('1');
    expect(root.querySelectorAll('.attendance-history-segment')).toHaveLength(2);
    expect(root.querySelector('.attendance-history-distribution')?.getAttribute('aria-label'))
      .toContain('2 present and 1 absent out of 3 recorded days');

    loadAttendanceRecords([]);
    fixture.detectChanges();
    expect(root.querySelector('.attendance-kpi--rate strong')?.textContent?.trim()).toBe('—');
    expect(root.querySelector('.attendance-kpi--rate strong')?.textContent).not.toContain('0%');
    expect(root.querySelector('.attendance-history-distribution')).toBeNull();
    expect(root.textContent).toContain('No attendance records');
  });

  it('filters before paging and renders at most the selected page size for 3, 10, 11, 50 and 365 records', () => {
    component.loading = false;
    component.student = personalStudent();
    component.activeTab = 'attendance';

    for (const count of [3, 10, 11, 50, 365]) {
      const records = Array.from({ length: count }, (_, index) =>
        attendanceRecord(index + 1, dateFromOffset(index), index % 2 ? 'ABSENT' : 'PRESENT')
      );
      loadAttendanceRecords(records);
      expect(component.attendanceFilteredRecords).toHaveLength(count);
      expect(component.attendancePageRows).toHaveLength(Math.min(count, 10));
      expect(component.attendancePageRows.length).toBeLessThanOrEqual(component.attendancePageSize);
      expect(component.attendancePageRows[0]?.record.attendanceDate).toBe(dateFromOffset(count - 1));
    }

    expect(attendanceService.getAttendanceByStudent).toHaveBeenCalledTimes(5);
    component.onAttendanceStatusChange('PRESENT');
    expect(component.attendancePage).toBe(0);
    expect(component.attendanceFilteredRecords.every(item => item.status === 'PRESENT')).toBe(true);
    expect(component.attendancePageRows).toHaveLength(10);
    expect(attendanceService.getAttendanceByStudent).toHaveBeenCalledTimes(5);
  });

  it('paginates at page boundaries, changes supported page sizes and resets on sort changes', () => {
    component.loading = false;
    component.student = personalStudent();
    component.activeTab = 'attendance';
    expect(component.attendancePageSizeOptions).toEqual([10, 25, 50]);
    loadAttendanceRecords(Array.from({ length: 11 }, (_, index) =>
      attendanceRecord(index + 1, dateFromOffset(index), index % 2 ? 'ABSENT' : 'PRESENT')
    ));

    expect(component.attendancePageRows[0].record.attendanceDate).toBe('2025-01-11');
    component.onAttendancePageChange(2);
    expect(component.attendancePage).toBe(1);
    expect(component.attendancePageRows).toHaveLength(1);
    expect(component.attendancePageRows[0].record.attendanceDate).toBe('2025-01-01');
    component.onAttendancePageChange(3);
    expect(component.attendancePage).toBe(1);

    component.onAttendancePageSizeChange(25);
    expect(component.attendancePage).toBe(0);
    expect(component.attendancePageSize).toBe(25);
    expect(component.attendancePageRows).toHaveLength(11);
    component.onAttendancePageSizeChange(20);
    expect(component.attendancePageSize).toBe(25);

    component.onAttendancePageChange(2);
    component.onAttendanceSortChange('asc');
    expect(component.attendancePage).toBe(0);
    expect(component.attendancePageRows[0].record.attendanceDate).toBe('2025-01-01');
    component.onAttendancePageSizeChange(10);
    component.onAttendancePageChange(2);
    expect(component.attendancePage).toBe(1);
    loadAttendanceRecords(Array.from({ length: 3 }, (_, index) =>
      attendanceRecord(index + 1, dateFromOffset(index), 'PRESENT')
    ));
    expect(component.attendancePage).toBe(0);
    expect(component.attendancePageRows).toHaveLength(3);
  });

  it('combines status and custom date filters, validates ranges and resets filters', () => {
    component.loading = false;
    component.student = personalStudent();
    component.activeTab = 'attendance';
    loadAttendanceRecords([
      attendanceRecord(1, '2026-10-01', 'PRESENT'),
      attendanceRecord(2, '2026-10-02', 'ABSENT'),
      attendanceRecord(3, '2026-10-03', 'PRESENT'),
      attendanceRecord(4, '2026-10-04', 'PRESENT')
    ]);

    component.onAttendanceDateFilterModeChange('range');
    component.attendanceDateFrom = '2026-10-02';
    component.attendanceDateTo = '2026-10-04';
    component.onAttendanceDateRangeChange();
    component.onAttendanceStatusChange('PRESENT');
    expect(component.attendanceFilteredRecords.map(item => item.attendanceDate)).toEqual(['2026-10-04', '2026-10-03']);

    component.attendanceDateFrom = '2026-10-05';
    component.attendanceDateTo = '2026-10-04';
    component.onAttendanceDateRangeChange();
    expect(component.attendanceFilterError).toBe('The start date must be on or before the end date.');
    expect(component.attendanceFilteredRecords).toHaveLength(0);

    component.resetAttendanceFilters();
    expect(component.attendanceFilterError).toBe('');
    expect(component.attendanceDateFilterMode).toBe('all');
    expect(component.attendanceStatusFilter).toBe('ALL');
    expect(component.attendanceSortDirection).toBe('desc');
    expect(component.attendancePage).toBe(0);
    expect(component.attendanceFilteredRecords).toHaveLength(4);
  });

  it('filters by month and builds leap-year calendars with neutral unrecorded dates', () => {
    component.loading = false;
    component.student = personalStudent();
    component.activeTab = 'attendance';
    loadAttendanceRecords([
      attendanceRecord(1, '2024-02-29', 'PRESENT'),
      attendanceRecord(2, '2024-03-01', 'ABSENT'),
      attendanceRecord(3, '2024-02-29', 'ABSENT')
    ]);

    component.onAttendanceDateFilterModeChange('month');
    component.onAttendanceMonthChange('2024-02');
    component.setAttendanceViewMode('calendar');
    expect(component.attendanceFilteredRecords).toHaveLength(2);
    expect(component.attendanceCalendarDays).toHaveLength(42);
    expect(component.attendanceCalendarWeeks).toHaveLength(6);
    const leapDay = component.attendanceCalendarDays.find(day => day.date === '2024-02-29');
    expect(leapDay?.records.map(item => item.status)).toEqual(['ABSENT', 'PRESENT']);
    expect(leapDay?.ariaLabel).toContain('2 attendance records: Absent, Present');
    expect(component.attendanceCalendarDays.find(day => day.date === '2024-02-28')?.records).toEqual([]);

    component.onAttendanceStatusChange('PRESENT');
    expect(component.attendanceCalendarDays.find(day => day.date === '2024-02-29')?.records.map(item => item.status))
      .toEqual(['PRESENT']);
    component.changeAttendanceCalendarMonth(1);
    expect(component.attendanceSelectedMonth).toBe('2024-03');
    expect(component.attendanceFilteredRecords).toEqual([]);
    expect(component.attendanceCalendarDays.find(day => day.date === '2024-03-01')?.records).toEqual([]);
    expect(component.attendanceCalendarDays).toHaveLength(42);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.attendance-calendar')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('No attendance records match the current filters in this month.');
    component.onAttendanceStatusChange('ALL');
    expect(component.attendanceFilteredRecords.map(item => item.attendanceDate)).toEqual(['2024-03-01']);
  });

  it('formats local calendar dates and keeps load failures separate from zero records', () => {
    component.loading = false;
    component.student = personalStudent();
    component.activeTab = 'attendance';
    loadAttendanceRecords([attendanceRecord(1, '2026-10-16', 'PRESENT')]);
    expect(component.attendancePageRows[0].formattedDate).toBe('16 Oct 2026');
    expect(component.attendancePageRows[0].weekday).toBe('Friday');

    component.attendanceLoading = true;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.attendance-loading')?.getAttribute('aria-busy')).toBe('true');
    component.attendanceLoading = false;

    attendanceService.getAttendanceByStudent.mockReturnValue(throwError(() => ({ error: { message: 'Unavailable' } })));
    component.retryAttendance();
    fixture.detectChanges();
    expect(component.attendanceError).toBe('Unavailable');
    expect(component.attendance).toEqual([]);
    expect(component.attendanceFilteredRecords).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('Attendance information is unavailable');
    expect(fixture.nativeElement.textContent).not.toContain('No attendance records');
  });
});
