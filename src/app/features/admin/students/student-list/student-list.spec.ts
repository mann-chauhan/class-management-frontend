import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ActivatedRoute, NavigationStart, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';

import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { Student } from '../models/student.model';
import { StudentService } from '../services/student.service';
import { AcademicYearService } from '../../academic/academic-years/services/academic-year.service';
import { ClassService } from '../../academic/classes/class.service';
import { SectionService } from '../../academic/classes/section.service';
import { SchoolService } from '../../academic/schools/services/school.service';
import { BranchService } from '../../academic/branches/services/branch.service';
import { BoardMediumService } from '../../academic/board-media/services/board-medium.service';
import { StudentList } from './student-list';
import { StudentLoginAccessService } from '../student-login-access/services/student-login-access.service';
import { TokenService } from '../../../../core/auth/token.service';
import { ListNavigationContextService } from '../../../../core/services/list-navigation-context.service';

describe('StudentList feedback workflows', () => {
  let component: StudentList;
  let fixture: ComponentFixture<StudentList>;
  let studentService: {
    getStudents: ReturnType<typeof vi.fn>;
    updateStatus: ReturnType<typeof vi.fn>;
    deleteStudent: ReturnType<typeof vi.fn>;
    bulkUpdateStudents: ReturnType<typeof vi.fn>;
    bulkDeleteStudents: ReturnType<typeof vi.fn>;
    exportStudentsCsv: ReturnType<typeof vi.fn>;
    reauthenticateCredentialExport: ReturnType<typeof vi.fn>;
    getExportFilterOptions: ReturnType<typeof vi.fn>;
    countExportStudents: ReturnType<typeof vi.fn>;
  };
  let feedbackService: { show: ReturnType<typeof vi.fn> };
  let loginAccessService: { revealSecretCode: ReturnType<typeof vi.fn> };
  let routerEvents: Subject<unknown>;
  let copyToClipboard: ReturnType<typeof vi.fn>;
  let tokenHasToken: ReturnType<typeof vi.fn>;
  let routerNavigate: ReturnType<typeof vi.fn>;
  let navigationContext: {
    capture: ReturnType<typeof vi.fn>;
    restoreForReturn: ReturnType<typeof vi.fn>;
    restoreScrollAndFocus: ReturnType<typeof vi.fn>;
  };
  let exportDialog: HTMLDialogElement;
  let showExportDialog: ReturnType<typeof vi.fn>;
  let closeExportDialog: ReturnType<typeof vi.fn>;

  const student = (id = 1): Student => ({
    id,
    rollNumber: `R-${id}`,
    name: `Student ${id}`,
    email: `student${id}@example.com`,
    phone: null,
    alternatePhone: null,
    address: null,
    isActive: false,
    academicYearId: 1,
    academicYearName: '2026',
    classId: 2,
    className: 'A',
    sectionId: 3,
    sectionName: 'Blue',
    schoolId: null,
    schoolName: null,
    gender: null,
    branchId: null,
    branchName: null,
    boardMediumId: null,
    boardMediumName: null
  });

  beforeEach(async () => {
    studentService = {
      getStudents: vi.fn(() => of({
        success: true,
        message: 'ok',
        data: { content: [], totalElements: 0 }
      })),
      updateStatus: vi.fn(() => of({ success: true, message: 'ok', data: undefined })),
      deleteStudent: vi.fn(() => of({ success: true, message: 'ok', data: undefined })),
      bulkUpdateStudents: vi.fn(() => of({ success: true, message: 'ok', data: [] })),
      bulkDeleteStudents: vi.fn(() => of({
        success: true,
        message: 'ok',
        data: { deletedCount: 0, deletedStudentIds: [] }
      })),
      getExportFilterOptions: vi.fn().mockReturnValue(of({ academicYears: [], classes: [], sections: [], schools: [] })),
      countExportStudents: vi.fn().mockReturnValue(of({ count: 1 })),
      exportStudentsCsv: vi.fn(() => of(new Blob(['csv'], { type: 'text/csv' }))),
      reauthenticateCredentialExport: vi.fn(() => of({ proof: 'signed', expiresAt: new Date().toISOString() }))
    };
    feedbackService = { show: vi.fn() };
    loginAccessService = { revealSecretCode: vi.fn(() => of({ secretCode: '001234' })) };
    tokenHasToken = vi.fn(() => true);
    routerEvents = new Subject();
    routerNavigate = vi.fn();
    navigationContext = {
      capture: vi.fn(),
      restoreForReturn: vi.fn(() => null),
      restoreScrollAndFocus: vi.fn()
    };
    copyToClipboard = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: copyToClipboard }
    });

    await TestBed.configureTestingModule({
      imports: [StudentList],
      providers: [
        provideZonelessChangeDetection(),
        { provide: StudentService, useValue: studentService },
        { provide: ActionFeedbackService, useValue: feedbackService },
        { provide: Router, useValue: { navigate: routerNavigate, events: routerEvents } },
        { provide: ListNavigationContextService, useValue: navigationContext },
        { provide: ActivatedRoute, useValue: { queryParams: of({}) } },
        { provide: StudentLoginAccessService, useValue: loginAccessService },
        { provide: TokenService, useValue: { getPayload: () => ({ exp: Math.floor(Date.now() / 1000) + 3600 }), hasToken: tokenHasToken } },
        { provide: AcademicYearService, useValue: { getAll: vi.fn(() => of({ data: { content: [] } })) } },
        { provide: ClassService, useValue: { getClasses: vi.fn(() => of({ data: [] })) } },
        { provide: SectionService, useValue: { getSections: vi.fn(() => of({ data: [] })) } },
        { provide: SchoolService, useValue: { getAll: vi.fn(() => of({ data: { content: [] } })) } },
        { provide: BranchService, useValue: { getAll: vi.fn(() => of({ content: [] })) } },
        { provide: BoardMediumService, useValue: { getAll: vi.fn(() => of({ content: [] })) } },
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(StudentList);
    component = fixture.componentInstance;
    fixture.autoDetectChanges();
    exportDialog = fixture.nativeElement.querySelector('#studentExportDialog');
    showExportDialog = vi.fn(() => exportDialog.setAttribute('open', ''));
    closeExportDialog = vi.fn(() => {
      exportDialog.removeAttribute('open');
      exportDialog.dispatchEvent(new Event('close'));
    });
    Object.defineProperty(exportDialog, 'showModal', { configurable: true, value: showExportDialog });
    Object.defineProperty(exportDialog, 'close', { configurable: true, value: closeExportDialog });
    const passwordDialog = fixture.nativeElement.querySelector('.export-password-dialog') as HTMLDialogElement;
    Object.defineProperty(passwordDialog, 'showModal', { configurable: true,
      value: () => passwordDialog.setAttribute('open', '') });
    Object.defineProperty(passwordDialog, 'close', { configurable: true,
      value: () => {
        if (!passwordDialog.hasAttribute('open')) return;
        passwordDialog.removeAttribute('open');
        passwordDialog.dispatchEvent(new Event('close'));
      } });
    feedbackService.show.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    fixture?.destroy();
  });

  it('uses the paged student response summaries without loading full histories', () => {
    const pageStudent: Student = {
      ...student(),
      attendancePercentage: 87.5,
      originalFee: 1200,
      discountAmount: 100,
      payableAmount: 1100,
      paidAmount: 500,
      paymentDiscountAmount: 50,
      remainingAmount: 550,
      feeStatus: 'PARTIALLY_PAID'
    };
    studentService.getStudents.mockReturnValue(of({
      success: true,
      message: 'ok',
      data: { content: [pageStudent], totalElements: 1 }
    }));

    component.loadStudents();

    expect(studentService.getStudents.mock.calls.at(-1)?.at(-1)).toBe(true);
    expect(component.students[0]).toMatchObject({
      attendancePercentage: 87.5,
      originalFee: 1200,
      discountAmount: 100,
      payableAmount: 1100,
      paidAmount: 500,
      paymentDiscountAmount: 50,
      remainingAmount: 550,
      feeStatus: 'PARTIALLY_PAID'
    });
    expect(component.loading).toBe(false);
  });

  it('restores list filters and pagination before making a fresh server request', () => {
    navigationContext.restoreForReturn.mockReturnValue({
      state: {
        search: 'Asha',
        page: 2,
        size: 25,
        sortBy: 'firstName',
        sortDirection: 'desc',
        selectedAcademicYearId: 1,
        selectedClassId: 2,
        selectedSectionId: 3,
        viewMode: 'cards',
        visibleColumnKeys: ['studentName', 'rollNumber']
      },
      scrollY: 320,
      focusTargetId: 'admin-student-open-21'
    });
    component.ngOnDestroy();
    studentService.getStudents.mockClear();
    component.ngOnInit();

    expect(studentService.getStudents).toHaveBeenCalledWith(
      2, 25, 'Asha', 1, 2, 3, 'firstName', 'desc', undefined, true
    );
    expect(component.viewMode).toBe('cards');
    expect(component.visibleColumnKeys).toEqual(['studentName', 'rollNumber']);
    expect(navigationContext.restoreScrollAndFocus).toHaveBeenCalledWith(
      expect.objectContaining({ scrollY: 320, focusTargetId: 'admin-student-open-21' }),
      'admin-students-heading'
    );
  });

  it('clamps a stale page and fetches the valid page again', () => {
    studentService.getStudents.mockClear();
    studentService.getStudents.mockReturnValue(of({
      success: true,
      message: 'ok',
      data: { content: [], totalElements: 12 }
    }));
    component.size = 10;
    component.page = 4;

    component.loadStudents();

    expect(studentService.getStudents).toHaveBeenCalledTimes(2);
    expect(studentService.getStudents.mock.calls.map(call => call[0])).toEqual([4, 1]);
    expect(component.page).toBe(1);
  });

  it('clears bulk selections before opening a student workspace and captures only list state', () => {
    component.selectedStudentIds = [2, 3];
    component.bulkSelectionMode = true;
    component.search = 'Asha';
    component.page = 1;

    component.openStudentWorkspace(7);

    expect(component.selectedStudentIds).toEqual([]);
    expect(component.bulkSelectionMode).toBe(false);
    expect(navigationContext.capture).toHaveBeenCalledWith(
      'admin-students',
      expect.objectContaining({ search: 'Asha', page: 1, viewMode: component.viewMode }),
      expect.any(String),
      'admin-students-scroll'
    );
    expect(navigationContext.capture.mock.calls[0][1]).not.toHaveProperty('selectedStudentIds');
    expect(routerNavigate).toHaveBeenCalledWith(['/admin/students', 7]);
  });

  it('renders a Secret Code reveal after the first HTTP response under zoneless change detection', async () => {
    const response = new Subject<{ secretCode: string }>();
    loginAccessService.revealSecretCode.mockReturnValue(response.asObservable());
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const };
    component.students = [row as never];
    fixture.detectChanges();

    expect(component.visibleColumns.some(column => column.key === 'secretCode')).toBe(true);
    expect(fixture.nativeElement.querySelector('.secret-code-mask')).toBeTruthy();
    expect(component.students[0].revealedSecretCode).toBeUndefined();
    const revealButton = fixture.nativeElement.querySelector('button[aria-label="Reveal Secret Code"]') as HTMLButtonElement;
    revealButton.click();
    expect(loginAccessService.revealSecretCode).toHaveBeenCalledWith(1);
    expect(loginAccessService.revealSecretCode).toHaveBeenCalledTimes(1);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.secret-code-loading')).toBeTruthy();

    response.next({ secretCode: '001234' });
    response.complete();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.secret-code-value')?.textContent.trim()).toBe('001234');
    expect(fixture.nativeElement.querySelector('button[aria-label="Hide Secret Code"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.secret-code-loading')).toBeNull();
    expect(component.students[0].revealedSecretCode).toBe('001234');
  });

  it('copies and hides the revealed code on the first click', async () => {
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const, revealedSecretCode: '001234' };
    component.students = [row];
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('button[aria-label="Copy Secret Code"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(copyToClipboard).toHaveBeenCalledWith('001234');
    expect(feedbackService.show).toHaveBeenCalledWith({ kind: 'success', message: 'Secret Code copied.' });

    (fixture.nativeElement.querySelector('button[aria-label="Hide Secret Code"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(component.students[0].revealedSecretCode).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.secret-code-mask')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.secret-code-value')).toBeNull();
  });

  it('automatically masks the code after 30 seconds without another interaction', async () => {
    const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const };
    component.students = [row];
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('button[aria-label="Reveal Secret Code"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(component.students[0].revealedSecretCode).toBe('001234');
    expect(fixture.nativeElement.querySelector('.secret-code-value')?.textContent.trim()).toBe('001234');

    const autoHide = timeoutSpy.mock.calls.find(([, delay]) => delay === 30_000)?.[0] as (() => void) | undefined;
    expect(autoHide).toBeDefined();
    autoHide?.();
    await fixture.whenStable();
    expect(component.students[0].revealedSecretCode).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.secret-code-mask')).toBeTruthy();
    timeoutSpy.mockRestore();
  });

  it('clears the reveal after session expiry and renders the mask automatically', async () => {
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const, revealedSecretCode: '001234' };
    component.students = [row];
    fixture.detectChanges();
    tokenHasToken.mockReturnValue(false);

    document.dispatchEvent(new Event('visibilitychange'));
    await fixture.whenStable();

    expect(component.students[0].revealedSecretCode).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.secret-code-mask')).toBeTruthy();
  });

  it('renders reveal failure and clears loading without another click', async () => {
    const response = new Subject<{ secretCode: string }>();
    loginAccessService.revealSecretCode.mockReturnValue(response.asObservable());
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const };
    component.students = [row];
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('button[aria-label="Reveal Secret Code"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    response.error(new Error('failed'));
    await fixture.whenStable();

    expect(component.students[0].secretCodeLoading).toBe(false);
    expect(fixture.nativeElement.querySelector('.secret-code-loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.secret-code-mask')).toBeTruthy();
    expect(feedbackService.show).toHaveBeenCalledWith({ kind: 'error', message: 'Unable to reveal this Secret Code.' });
  });

  it('does not reveal a response after the user hides a pending request', async () => {
    const response = new Subject<{ secretCode: string }>();
    loginAccessService.revealSecretCode.mockReturnValue(response.asObservable());
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const };
    component.students = [row];
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('button[aria-label="Reveal Secret Code"]') as HTMLButtonElement).click();
    expect(response.observed).toBe(true);
    component.onSecretCodeCellAction({ action: 'hide', row });
    response.next({ secretCode: '001234' });
    response.complete();
    await fixture.whenStable();

    expect(component.students[0].revealedSecretCode).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.secret-code-mask')).toBeTruthy();
  });

  it('cancels a pending reveal when the student row is deleted', () => {
    const response = new Subject<{ secretCode: string }>();
    loginAccessService.revealSecretCode.mockReturnValue(response.asObservable());
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const };
    component.students = [row];
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('button[aria-label="Reveal Secret Code"]') as HTMLButtonElement).click();
    expect(response.observed).toBe(true);

    component.deleteStudent(row);
    component.confirmAction();
    response.next({ secretCode: '001234' });
    response.complete();

    expect(component.students).toEqual([]);
    expect(response.observed).toBe(false);
  });

  it('cancels a pending reveal during navigation cleanup', () => {
    const response = new Subject<{ secretCode: string }>();
    loginAccessService.revealSecretCode.mockReturnValue(response.asObservable());
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const };
    component.students = [row];
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('button[aria-label="Reveal Secret Code"]') as HTMLButtonElement).click();
    expect(response.observed).toBe(true);

    routerEvents.next(new NavigationStart(2, '/admin/dashboard'));
    response.next({ secretCode: '001234' });
    response.complete();

    expect(response.observed).toBe(false);
    expect(component.students[0].revealedSecretCode).toBeUndefined();
  });

  it('clears pending and revealed codes on pagination and navigation', () => {
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const, revealedSecretCode: '001234' };
    component.students = [row];
    component.onPageChange(2);
    expect(component.students).toEqual([]);

    const navigableRow: any = { ...student(), credentialStatus: 'ACTIVE' as const, revealedSecretCode: '001234' };
    component.students = [navigableRow];
    routerEvents.next(new NavigationStart(1, '/admin/dashboard'));
    expect(component.students[0].revealedSecretCode).toBeUndefined();
  });

  it('keeps Secret Code out of default and select-all-standard export selections', () => {
    expect(component.exportSelectedColumns).not.toContain('SECRET_CODE');
    component.selectAllStandardExportColumns();
    expect(component.exportSelectedColumns).not.toContain('SECRET_CODE');
    const groupedKeys = component.exportColumnGroups.flatMap(group => group.columns.map(column => column.key)).sort();
    const availableKeys = component.exportColumnOptions.map(column => column.key).sort();
    expect(groupedKeys).toEqual(availableKeys);
    expect(new Set(groupedKeys).size).toBe(availableKeys.length);
  });

  it('opens and closes the export modal on the first click and restores focus', async () => {
    const trigger = fixture.nativeElement.querySelector('.export-btn') as HTMLButtonElement;
    trigger.click();
    await fixture.whenStable();

    expect(showExportDialog).toHaveBeenCalledTimes(1);
    expect(exportDialog.open).toBe(true);
    expect(fixture.nativeElement.querySelector('#studentExportTitle')?.textContent).toContain('Export Students');
    expect(fixture.nativeElement.querySelector('.page')?.classList.contains('export-modal-open')).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    (fixture.nativeElement.querySelector('[aria-label="Close export dialog"]') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(closeExportDialog).toHaveBeenCalledTimes(1);
    expect(exportDialog.open).toBe(false);
    expect(getComputedStyle(exportDialog).display).toBe('none');
    expect(document.activeElement).toBe(trigger);
    expect(component.exportSecretCodeConfirmed).toBe(false);
  });

  it('hides the initial dialog and keeps one instance through X, Cancel and Escape cycles', async () => {
    expect(getComputedStyle(exportDialog).display).toBe('none');
    const trigger = fixture.nativeElement.querySelector('.export-btn') as HTMLButtonElement;
    for (const action of ['x', 'cancel', 'escape', 'native-close']) {
      trigger.click();
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelectorAll('dialog.student-export-dialog').length).toBe(1);
      expect(exportDialog.open).toBe(true);
      expect(getComputedStyle(exportDialog).display).toBe('flex');
      if (action === 'escape') {
        exportDialog.dispatchEvent(new Event('cancel', { cancelable: true }));
      } else if (action === 'native-close') {
        exportDialog.close();
      } else {
        const selector = action === 'x' ? '.export-modal-close' : '.export-cancel-button';
        (fixture.nativeElement.querySelector(selector) as HTMLButtonElement).click();
      }
      await fixture.whenStable();
      expect(exportDialog.hasAttribute('open')).toBe(false);
      expect(getComputedStyle(exportDialog).display).toBe('none');
      expect(component.exportDialogOpen).toBe(false);
      expect(fixture.nativeElement.querySelector('.page').classList.contains('export-modal-open')).toBe(false);
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);
    }
  });

  it('selects download scope and keeps selected-student scope unavailable without a selection', async () => {
    (fixture.nativeElement.querySelector('.export-btn') as HTMLButtonElement).click();
    const selectedScope = fixture.nativeElement.querySelector(
      'input[name="studentExportScope"][value="SELECTED"]'
    ) as HTMLInputElement;
    expect(selectedScope.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('.export-scope-option.disabled')?.textContent)
      .toContain('Select students in the list first');
    component.exportErrorMessage = 'Select one or more students first.';

    (fixture.nativeElement.querySelector(
      'input[name="studentExportScope"][value="INSTITUTION"]'
    ) as HTMLInputElement).click();
    await fixture.whenStable();

    expect(component.exportScope).toBe('INSTITUTION');
    expect(exportDialog.open).toBe(true);
    expect(getComputedStyle(exportDialog).display).toBe('flex');
    expect(component.exportErrorMessage).toBe('');
    expect(fixture.nativeElement.querySelector('.export-status-filter')).toBeNull();
  });

  it('requires explicit confidential export confirmation and never includes Secret Code in select-all standard', async () => {
    (fixture.nativeElement.querySelector('.export-btn') as HTMLButtonElement).click();
    (fixture.nativeElement.querySelector('button.export-text-action') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(component.exportSelectedColumns).not.toContain('SECRET_CODE');

    (fixture.nativeElement.querySelector('input[aria-label="Export Secret Code"]') as HTMLInputElement).click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.credential-export-warning')).toBeTruthy();
    const download = fixture.nativeElement.querySelector('.export-download-button') as HTMLButtonElement;
    expect(download.disabled).toBe(true);

    (fixture.nativeElement.querySelector('input[aria-label="Confirm confidential Secret Code export"]') as HTMLInputElement).click();
    await fixture.whenStable();
    expect(download.disabled).toBe(false);
    expect(component.exportSecretCodeConfirmed).toBe(true);
  });

  it('shows loading during export, ignores duplicate submissions, then closes after a successful CSV response', async () => {
    const response = new Subject<Blob>();
    studentService.exportStudentsCsv.mockReturnValue(response.asObservable());
    (component as any).downloadExportBlob = vi.fn();
    (fixture.nativeElement.querySelector('.export-btn') as HTMLButtonElement).click();
    (fixture.nativeElement.querySelector('.export-download-button') as HTMLButtonElement).click();

    expect(studentService.exportStudentsCsv).toHaveBeenCalledTimes(1);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.export-download-button')?.textContent).toContain('Preparing');
    component.exportStudentsCsv();
    expect(studentService.exportStudentsCsv).toHaveBeenCalledTimes(1);

    response.next(new Blob(['csv'], { type: 'text/csv' }));
    response.complete();
    await fixture.whenStable();

    expect((component as any).downloadExportBlob).toHaveBeenCalledTimes(1);
    expect(component.exporting).toBe(false);
    expect(exportDialog.open).toBe(false);
    expect(getComputedStyle(exportDialog).display).toBe('none');
    expect(feedbackService.show).toHaveBeenCalledWith({ kind: 'success', message: 'Student CSV downloaded.' });
  });

  it('exports custom filters independently of list filters and selected student IDs', () => {
    (component as any).downloadExportBlob = vi.fn();
    component.exportScope = 'CUSTOM';
    component.selectedClassId = 99;
    component.selectedStudentIds = [123];
    component.exportCustomFilters = { academicYearId: 1, classIds: [2, 3], sectionIds: [4], schoolIds: [5], active: true };
    component.exportStudentsCsv();
    expect(studentService.exportStudentsCsv).toHaveBeenCalledWith(expect.objectContaining({
      scope: 'CUSTOM', customFilters: component.exportCustomFilters,
      classId: undefined, studentIds: undefined, search: undefined
    }), undefined);
  });

  it('shows export failures in the modal without losing the selected scope or columns', async () => {
    studentService.exportStudentsCsv.mockReturnValue(throwError(() => new Error('export failed')));
    component.exportScope = 'INSTITUTION';
    (fixture.nativeElement.querySelector('.export-btn') as HTMLButtonElement).click();
    (fixture.nativeElement.querySelector('.export-download-button') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(component.exporting).toBe(false);
    expect(component.exportScope).toBe('INSTITUTION');
    expect(exportDialog.open).toBe(true);
    expect(getComputedStyle(exportDialog).display).toBe('flex');
    expect(fixture.nativeElement.querySelector('.export-error')?.textContent)
      .toContain('Failed to export students');
  });

  it('renders Secret Code controls in card view and masks the value by default', () => {
    const row: any = { ...student(), credentialStatus: 'ACTIVE' as const };
    component.students = [row];
    component.viewMode = 'cards';
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.student-card-secret-code .secret-code-mask')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.student-card-secret-code button[aria-label="Reveal Secret Code"]'))
      .toBeTruthy();
  });

  it('defaults to cards on narrow screens while preserving the manual view choice', () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 768 });
    component.onViewportResize();
    expect(component.viewMode).toBe('cards');

    component.setViewMode('table');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    component.onViewportResize();
    expect(component.viewMode).toBe('table');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
  });

  it('requires explicit confirmation before sending a Secret Code export', () => {
    component.exportScope = 'SELECTED';
    component.selectedStudentIds = [1];
    component.exportSelectedColumns = ['SECRET_CODE'];
    component.exportStudentsCsv();
    expect(studentService.exportStudentsCsv).not.toHaveBeenCalled();
    expect(component.exportErrorMessage).toContain('Confirm');
  });

  it('sends the selected scope, filters, and explicit column selection after confirmation', () => {
    component.exportScope = 'FILTERED';
    component.search = 'Asha';
    component.selectedAcademicYearId = 7;
    component.selectedClassId = 8;
    component.selectedSectionId = 9;
    component.exportStatusFilter = 'ACTIVE';
    component.exportSelectedColumns = ['STUDENT_NAME', 'SECRET_CODE'];
    component.exportSecretCodeConfirmed = true;
    (component as any).downloadExportBlob = vi.fn();

    component.exportStudentsCsv();
    expect(studentService.exportStudentsCsv).not.toHaveBeenCalled();
    component.exportPassword = 'admin-password';
    component.confirmExportPassword();
    expect(studentService.reauthenticateCredentialExport).toHaveBeenCalledOnce();
    expect(studentService.exportStudentsCsv).toHaveBeenCalledWith({
      scope: 'FILTERED', studentIds: undefined, search: 'Asha',
      academicYearId: 7, classId: 8, sectionId: 9, active: true,
      columns: ['STUDENT_NAME', 'SECRET_CODE'], format: 'CSV'
    }, 'signed');
    expect((component as any).downloadExportBlob).toHaveBeenCalledTimes(1);
  });

  it('never downloads when password verification fails', () => {
    studentService.reauthenticateCredentialExport.mockReturnValue(
      throwError(() => new Error('invalid credentials'))
    );
    component.exportScope = 'SELECTED';
    component.selectedStudentIds = [1];
    component.exportSelectedColumns = ['SECRET_CODE'];
    component.exportSecretCodeConfirmed = true;
    component.exportStudentsCsv();
    component.exportPassword = 'incorrect';
    component.confirmExportPassword();

    expect(studentService.exportStudentsCsv).not.toHaveBeenCalled();
    expect(component.exportPassword).toBe('');
    expect(component.exportPasswordError).toContain('Unable to verify');
  });

  it('discards a pending sensitive selection when confirmation is cancelled', () => {
    component.exportScope = 'SELECTED';
    component.selectedStudentIds = [1];
    component.exportSelectedColumns = ['SECRET_CODE'];
    component.exportSecretCodeConfirmed = true;
    component.exportStudentsCsv();
    component.cancelExportPassword();
    component.exportPassword = 'later';
    component.confirmExportPassword();

    expect(studentService.reauthenticateCredentialExport).not.toHaveBeenCalled();
    expect(studentService.exportStudentsCsv).not.toHaveBeenCalled();
  });

  it('clears password state and prevents a late proof response from starting a download after destroy', () => {
    const verification = new Subject<{ proof: string; expiresAt: string }>();
    studentService.reauthenticateCredentialExport.mockReturnValue(verification.asObservable());
    component.exportScope = 'SELECTED';
    component.selectedStudentIds = [1];
    component.exportSelectedColumns = ['SECRET_CODE'];
    component.exportSecretCodeConfirmed = true;
    component.exportStudentsCsv();
    component.exportPassword = 'sensitive-input';
    component.confirmExportPassword();

    fixture.destroy();
    verification.next({ proof: 'late-proof', expiresAt: new Date().toISOString() });
    verification.complete();

    expect(component.exportPassword).toBe('');
    expect(component.exportPasswordError).toBe('');
    expect(component.exportPasswordBusy).toBe(false);
    expect((component as any).pendingSensitiveExport).toBeNull();
    expect(studentService.exportStudentsCsv).not.toHaveBeenCalled();
  });

  it('cancels an in-flight file request when the component is destroyed', () => {
    const download = new Subject<Blob>();
    studentService.exportStudentsCsv.mockReturnValue(download.asObservable());
    (component as any).downloadExportBlob = vi.fn();
    component.exportScope = 'INSTITUTION';
    component.exportSelectedColumns = ['STUDENT_NAME'];

    component.exportStudentsCsv();
    fixture.destroy();
    download.next(new Blob(['late file']));
    download.complete();

    expect((component as any).downloadExportBlob).not.toHaveBeenCalled();
  });

  it('keeps the status confirmation visible while pending and ignores duplicate confirmation', () => {
    const pending = new Subject<unknown>();
    studentService.updateStatus.mockReturnValue(pending.asObservable());
    const row = student();
    component.students = [row as never];
    component.toggleStatus(row);

    component.confirmAction();
    component.confirmAction();
    fixture.detectChanges();

    expect(studentService.updateStatus).toHaveBeenCalledTimes(1);
    expect(component.showConfirmationDialog).toBe(true);
    expect(fixture.nativeElement.querySelector('.confirmation-dialog').textContent)
      .toContain('Updating...');

    pending.next({ success: true, message: 'ok', data: undefined });
    pending.complete();
    fixture.detectChanges();

    expect(component.students[0].isActive).toBe(true);
    expect(component.showConfirmationDialog).toBe(false);
    expect(component.pendingStudentId).toBeNull();
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success',
      message: 'Student activated successfully.'
    });
  });

  it('updates the current row and rendered status after activation clears revealed codes', () => {
    const response = new Subject<unknown>();
    studentService.updateStatus.mockReturnValue(response.asObservable());
    const originalRow = student();
    component.students = [originalRow as never];
    component.setViewMode('cards');

    component.toggleStatus(originalRow);
    const currentRowAfterSecretCleanup = component.students[0];
    expect(currentRowAfterSecretCleanup).not.toBe(originalRow);

    component.confirmAction();
    expect(studentService.updateStatus).toHaveBeenCalledWith(originalRow.id, true);
    response.next({
      success: true,
      message: 'Student status updated successfully',
      data: undefined
    });
    response.complete();
    fixture.detectChanges();

    const displayedRow = component.students.find(row => row.id === originalRow.id);
    expect(displayedRow?.isActive).toBe(true);
    expect(fixture.nativeElement.querySelector('.student-status')?.textContent)
      .toContain('Active');
  });

  it('updates the current row and rendered status after deactivation clears revealed codes', () => {
    const response = new Subject<unknown>();
    studentService.updateStatus.mockReturnValue(response.asObservable());
    const originalRow = { ...student(), isActive: true };
    component.students = [originalRow as never];
    component.setViewMode('cards');

    component.toggleStatus(originalRow);
    const currentRowAfterSecretCleanup = component.students[0];
    expect(currentRowAfterSecretCleanup).not.toBe(originalRow);

    component.confirmAction();
    expect(studentService.updateStatus).toHaveBeenCalledWith(originalRow.id, false);
    response.next({
      success: true,
      message: 'Student status updated successfully',
      data: undefined
    });
    response.complete();
    fixture.detectChanges();

    const displayedRow = component.students.find(row => row.id === originalRow.id);
    expect(displayedRow?.isActive).toBe(false);
    expect(fixture.nativeElement.querySelector('.student-status')?.textContent)
      .toContain('Inactive');
  });

  it('updates a replacement row by ID and preserves unrelated row state after a delayed response', () => {
    const response = new Subject<unknown>();
    studentService.updateStatus.mockReturnValue(response.asObservable());
    const originalRow = student();
    const unrelatedRow = { ...student(2), isActive: true };
    component.students = [originalRow as never, unrelatedRow as never];
    component.toggleStatus(originalRow);
    component.confirmAction();

    const replacementRow = { ...component.students[0], name: 'Updated Name' };
    component.students = [replacementRow, unrelatedRow as never];
    response.next({ success: true, message: 'Student status updated successfully', data: undefined });
    response.complete();
    fixture.detectChanges();

    expect(originalRow.isActive).toBe(false);
    expect(component.students[0].id).toBe(originalRow.id);
    expect(component.students[0].name).toBe('Updated Name');
    expect(component.students[0].isActive).toBe(true);
    expect(component.students[0].revealedSecretCode).toBeUndefined();
    expect(component.students[1]).toBe(unrelatedRow);
  });

  it('does not update or report success when the status envelope says the mutation failed', () => {
    const row = student();
    component.students = [row as never];
    studentService.updateStatus.mockReturnValue(of({
      success: false,
      message: 'Status change rejected',
      data: undefined
    }));

    component.toggleStatus(row);
    component.confirmAction();

    expect(component.students[0].isActive).toBe(false);
    expect(component.errorMessage).toBe('Status change rejected');
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('ignores older student-list results after a newer filter request', () => {
    const older = new Subject<unknown>();
    const newer = new Subject<unknown>();
    studentService.getStudents
      .mockReturnValueOnce(older.asObservable())
      .mockReturnValueOnce(newer.asObservable());

    component.loadStudents();
    component.search = 'current query';
    component.page = 0;
    component.loadStudents();
    newer.next({
      success: true,
      message: 'ok',
      data: { content: [{ ...student(), name: 'Current result' }], totalElements: 1 }
    });
    newer.complete();
    older.next({
      success: true,
      message: 'ok',
      data: { content: [{ ...student(), name: 'Stale result' }], totalElements: 1 }
    });
    older.complete();

    expect(component.students[0].name).toBe('Current result');
    expect(component.loading).toBe(false);
  });

  it('requires an authoritative reload after an uncertain status failure before another mutation', () => {
    const row = student();
    component.students = [row as never];
    studentService.updateStatus.mockReturnValue(throwError(() => new Error('network failure')));

    component.toggleStatus(row);
    component.confirmAction();
    component.toggleStatus(row);

    expect(studentService.updateStatus).toHaveBeenCalledTimes(1);
    expect(component.lifecycleVerificationRequired).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Reload student list');

    studentService.getStudents.mockReturnValue(of({
      success: true,
      message: 'ok',
      data: { content: [{ ...row, isActive: true }], totalElements: 1 }
    }));
    component.loadStudents();
    fixture.detectChanges();

    expect(component.lifecycleVerificationRequired).toBe(false);
    expect(component.students[0].isActive).toBe(true);
  });

  it('keeps a confirmed status when a list request started before the mutation returns late', () => {
    const staleList = new Subject<unknown>();
    studentService.getStudents.mockReturnValue(staleList.asObservable());
    const row = student();
    component.students = [row as never];
    component.setViewMode('cards');
    component.loadStudents();
    component.toggleStatus(component.students[0]);
    component.confirmAction();

    staleList.next({
      success: true,
      message: 'ok',
      data: { content: [{ ...row, isActive: false, revealedSecretCode: '001234' }], totalElements: 1 }
    });
    staleList.complete();
    fixture.detectChanges();

    expect(component.students[0].isActive).toBe(true);
    expect(component.students[0].revealedSecretCode).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.student-status')?.textContent)
      .toContain('Active');
  });

  it('sends no request when status confirmation is cancelled', () => {
    const row = student();
    component.students = [row as never];
    component.toggleStatus(row);
    component.cancelConfirmation();

    expect(studentService.updateStatus).not.toHaveBeenCalled();
    expect(component.students[0].isActive).toBe(false);
  });

  it('ignores a late status response after the component is destroyed', () => {
    const response = new Subject<unknown>();
    studentService.updateStatus.mockReturnValue(response.asObservable());
    const row = student();
    component.students = [row as never];
    component.toggleStatus(row);
    component.confirmAction();

    fixture.destroy();
    response.next({ success: true, message: 'ok', data: undefined });
    response.complete();

    expect(component.students[0].isActive).toBe(false);
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('shows deactivation guidance instead of sending a delete for an active student', () => {
    const row = { ...student(), isActive: true };
    component.students = [row as never];

    component.deleteStudent(row);
    fixture.detectChanges();

    expect(component.confirmationTitle).toBe('Deactivate student first');
    expect(component.confirmationMessage).toContain('cannot be permanently deleted');
    component.confirmAction();
    expect(studentService.deleteStudent).not.toHaveBeenCalled();
    expect(component.showConfirmationDialog).toBe(false);
  });

  it('states that payment history blocks deletion while unpaid fee assignments alone do not', () => {
    const row = student();
    component.students = [row as never];
    component.deleteStudent(row);

    expect(component.confirmationMessage).toContain('Students with payment history cannot be deleted');
    expect(component.confirmationMessage).toContain('unpaid fee assignments alone do not prevent deletion');
  });

  it('returns contextual student actions with existing icon symbols and semantic tones', () => {
    const inactiveActions = component.getStudentActions(student() as never);
    const activeActions = component.getStudentActions({ ...student(), isActive: true } as never);

    expect(inactiveActions.map(action => action.label)).toEqual([
      'View Student', 'Edit Student', 'Activate Student', 'Delete Student'
    ]);
    expect(inactiveActions[2]).toMatchObject({ iconSymbol: 'user-check', tone: 'success' });
    expect(activeActions[2]).toMatchObject({ label: 'Deactivate Student', iconSymbol: 'user-minus', tone: 'warning' });
    expect(activeActions[3]).toMatchObject({ iconSymbol: 'trash', tone: 'danger' });
  });

  it('shows import success, refreshes the list, and clears the message after three seconds', () => {
    vi.useFakeTimers();

    try {
      const initialLoadCount = studentService.getStudents.mock.calls.length;

      component.onStudentsImported();
      fixture.detectChanges();

      expect(studentService.getStudents).toHaveBeenCalledTimes(initialLoadCount + 1);
      expect(fixture.nativeElement.querySelector('.success-state')?.textContent)
        .toContain('Students imported successfully.');

      vi.advanceTimersByTime(2999);
      fixture.detectChanges();
      expect(component.importSuccessMessage).toBe('Students imported successfully.');

      vi.advanceTimersByTime(1);
      fixture.detectChanges();
      expect(component.importSuccessMessage).toBe('');
      expect(fixture.nativeElement.querySelector('.success-state')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a student row unchanged and closes the dialog after status failure', () => {
    studentService.updateStatus.mockReturnValue(throwError(() => new Error('failure')));
    const row = student();
    component.students = [row as never];
    component.toggleStatus(row);
    component.confirmAction();

    expect(row.isActive).toBe(false);
    expect(component.showConfirmationDialog).toBe(false);
    expect(component.pendingStudentId).toBeNull();
    expect(component.errorMessage).toContain('Could not confirm the status update');
    expect(feedbackService.show).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).toBeTruthy();
  });

  it('keeps the student row and count unchanged after delete failure', () => {
    studentService.deleteStudent.mockReturnValue(
      throwError(() => new Error('failure'))
    );
    const row = student();
    component.students = [row as never];
    component.totalElements = 1;
    component.deleteStudent(row);
    component.confirmAction();
    fixture.detectChanges();

    expect(studentService.deleteStudent).toHaveBeenCalledTimes(1);
    expect(component.students).toEqual([row]);
    expect(component.totalElements).toBe(1);
    expect(component.errorMessage).toContain('Could not confirm deletion');
    expect(component.confirmationSubmitting).toBe(false);
    expect(feedbackService.show).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-inline-feedback')).toBeTruthy();
  });

  it('explains the safe inactive path when financial history blocks deletion', () => {
    studentService.deleteStudent.mockReturnValue(throwError(() => ({
      error: { code: 'STUDENT_FINANCIAL_HISTORY' }
    })));
    const row = student();
    component.students = [row as never];
    component.deleteStudent(row);
    component.confirmAction();

    expect(component.students).toEqual([row]);
    expect(component.errorMessage).toContain('payment history');
    expect(component.errorMessage).toContain('payments and receipts remain available');
  });

  it('keeps the delete confirmation visible while pending and removes only after success', () => {
    const pending = new Subject<unknown>();
    studentService.deleteStudent.mockReturnValue(pending.asObservable());
    const row = student();
    component.students = [row as never];
    component.totalElements = 1;
    component.deleteStudent(row);
    component.confirmAction();
    fixture.detectChanges();

    expect(component.showConfirmationDialog).toBe(true);
    expect(fixture.nativeElement.querySelector('.confirmation-dialog').textContent)
      .toContain('Deleting...');
    expect(component.students).toHaveLength(1);

    pending.next({ success: true, message: 'ok', data: undefined });
    pending.complete();
    fixture.detectChanges();

    expect(component.students).toHaveLength(0);
    expect(component.totalElements).toBe(0);
    expect(component.showConfirmationDialog).toBe(false);
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success',
      message: 'Student deleted successfully.'
    });
  });

  it('does not remove a student when deletion returns a failure envelope', () => {
    const row = student();
    component.students = [row as never];
    component.totalElements = 1;
    studentService.deleteStudent.mockReturnValue(of({
      success: false,
      message: 'Deletion rejected',
      data: undefined
    }));

    component.deleteStudent(row);
    component.confirmAction();

    expect(component.students).toHaveLength(1);
    expect(component.totalElements).toBe(1);
    expect(component.errorMessage).toBe('Deletion rejected');
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('moves to the nearest valid page after deleting the final row on the last page', () => {
    const row = student(21);
    const earlierRows = Array.from({ length: 10 }, (_, index) => ({
      ...student(index + 1),
      isActive: false
    }));
    component.students = [row as never];
    component.page = 2;
    component.size = 10;
    component.totalElements = 21;
    studentService.getStudents.mockReturnValue(of({
      success: true,
      message: 'ok',
      data: { content: earlierRows, totalElements: 20 }
    }));

    component.deleteStudent(row);
    component.confirmAction();

    expect(component.page).toBe(1);
    expect(studentService.getStudents).toHaveBeenLastCalledWith(
      1, 10, '', undefined, undefined, undefined, null, null, undefined, true
    );
    expect(component.totalElements).toBe(20);
    expect(component.students).toHaveLength(10);
  });

  it('validates bulk update IDs and reports a complete result without inventing details', () => {
    component.selectedStudentIds = [1, 2];
    component.bulkSelectedFields.add('gender');
    component.bulkEditOpen = true;
    studentService.bulkUpdateStudents.mockReturnValue(of({
      success: true,
      message: 'ok',
      data: [{ id: 1 }, { id: 2 }]
    }));

    component.saveBulkEdit();

    expect(studentService.bulkUpdateStudents).toHaveBeenCalledWith({
      studentIds: [1, 2],
      selectedFields: ['gender'],
      gender: null
    });
    expect(component.bulkEditOpen).toBe(false);
    expect(component.selectedStudentIds).toEqual([]);
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success',
      message: '2 students updated successfully.'
    });
  });

  it('sends an explicit false status in a bulk update', () => {
    component.selectedStudentIds = [1];
    component.bulkSelectedFields.add('isActive');
    component.bulkIsActive = false;
    component.bulkEditOpen = true;
    studentService.bulkUpdateStudents.mockReturnValue(of({
      success: true,
      message: 'ok',
      data: [{ id: 1 }]
    }));

    component.saveBulkEdit();

    expect(studentService.bulkUpdateStudents).toHaveBeenCalledWith({
      studentIds: [1],
      selectedFields: ['isActive'],
      isActive: false
    });
  });

  it('deduplicates selected student IDs before bulk requests', () => {
    component.onStudentSelectionChange([3, 3, 7, 3]);

    expect(component.selectedStudentIds).toEqual([3, 7]);
    expect(component.selectedStudentCount).toBe(2);
  });

  it('reports a valid partial bulk update with unknown remainder', () => {
    component.selectedStudentIds = [1, 2];
    component.bulkSelectedFields.add('gender');
    component.bulkEditOpen = true;
    studentService.bulkUpdateStudents.mockReturnValue(of({
      success: true,
      message: 'partial',
      data: [{ id: 1 }]
    }));

    component.saveBulkEdit();

    expect(component.bulkFeedbackPartial).toEqual({
      requested: 2,
      succeeded: 1,
      unknown: 1,
      retryability: 'unknown'
    });
    expect(component.bulkFeedbackMessage).toContain('could not be confirmed');
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'warning',
      message: 'Some selected student updates could not be confirmed.'
    });
  });

  it('rejects malformed bulk update results without claiming success', () => {
    component.selectedStudentIds = [1, 2];
    component.bulkSelectedFields.add('gender');
    component.bulkEditOpen = true;
    studentService.bulkUpdateStudents.mockReturnValue(of({
      success: true,
      message: 'ok',
      data: [{ id: 99 }]
    }));

    component.saveBulkEdit();

    expect(component.bulkFeedbackPartial).toBeUndefined();
    expect(component.bulkFeedbackMessage).toContain('could not be confirmed');
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'warning',
      message: 'The student update result could not be confirmed.'
    });
  });

  it('keeps bulk update context open for HTTP errors', () => {
    component.selectedStudentIds = [1, 2];
    component.bulkSelectedFields.add('gender');
    component.bulkEditOpen = true;
    studentService.bulkUpdateStudents.mockReturnValue(
      throwError(() => new Error('failure'))
    );

    component.saveBulkEdit();

    expect(component.bulkEditOpen).toBe(true);
    expect(component.selectedStudentIds).toEqual([1, 2]);
    expect(component.bulkEditError).toBe('Failed to update students. Please try again.');
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('uses the exact bulk-delete request and reports a complete validated result', () => {
    const pending = new Subject<unknown>();
    studentService.bulkDeleteStudents.mockReturnValue(pending.asObservable());
    component.selectedStudentIds = [1, 2];
    component.openBulkDelete();
    component.bulkDeleteConfirmationText = component.bulkDeleteExpectedPhrase;
    component.confirmBulkDelete();
    component.confirmBulkDelete();

    expect(studentService.bulkDeleteStudents).toHaveBeenCalledTimes(1);
    expect(studentService.bulkDeleteStudents).toHaveBeenCalledWith({
      studentIds: [1, 2],
      deleteLinkedData: true
    });
    expect(component.bulkDeleteOpen).toBe(true);

    pending.next({
      success: true,
      message: 'ok',
      data: { deletedCount: 2, deletedStudentIds: [1, 2] }
    });
    pending.complete();

    expect(component.bulkDeleteOpen).toBe(false);
    expect(component.selectedStudentIds).toEqual([]);
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success',
      message: '2 students deleted successfully.'
    });
  });

  it('reports partial bulk deletion and keeps no stale selection', () => {
    component.selectedStudentIds = [1, 2];
    component.openBulkDelete();
    component.bulkDeleteConfirmationText = component.bulkDeleteExpectedPhrase;
    studentService.bulkDeleteStudents.mockReturnValue(of({
      success: true,
      message: 'partial',
      data: { deletedCount: 1, deletedStudentIds: [1] }
    }));

    component.confirmBulkDelete();

    expect(component.selectedStudentIds).toEqual([]);
    expect(component.bulkFeedbackPartial).toEqual({
      requested: 2,
      succeeded: 1,
      unknown: 1,
      retryability: 'unknown'
    });
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'warning',
      message: 'Some selected student deletions could not be confirmed.'
    });
  });

  it('keeps bulk-delete confirmation and typed input after HTTP failure', () => {
    component.selectedStudentIds = [1, 2];
    component.openBulkDelete();
    component.bulkDeleteConfirmationText = component.bulkDeleteExpectedPhrase;
    studentService.bulkDeleteStudents.mockReturnValue(
      throwError(() => new Error('failure'))
    );

    component.confirmBulkDelete();

    expect(component.bulkDeleteOpen).toBe(true);
    expect(component.pendingBulkDeleteIds).toEqual([1, 2]);
    expect(component.bulkDeleteConfirmationText)
      .toBe('DELETE 2 ELIGIBLE STUDENTS');
    expect(component.bulkDeleteError).toBe('Failed to delete the selected students. Please try again.');
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('keeps bulk selection for a financial-history rejection', () => {
    component.selectedStudentIds = [1, 2];
    component.openBulkDelete();
    component.bulkDeleteConfirmationText = component.bulkDeleteExpectedPhrase;
    studentService.bulkDeleteStudents.mockReturnValue(throwError(() => ({
      error: { code: 'STUDENT_FINANCIAL_HISTORY' }
    })));

    component.confirmBulkDelete();

    expect(component.bulkDeleteOpen).toBe(true);
    expect(component.bulkDeleteError).toContain('payment history');
    expect(component.selectedStudentIds).toEqual([1, 2]);
  });

  it('describes payment-based eligibility in the bulk-delete confirmation', () => {
    component.selectedStudentIds = [1];
    component.openBulkDelete();
    fixture.detectChanges();

    const description = fixture.nativeElement.querySelector('#bulkDeleteDescription')?.textContent ?? '';
    expect(description).toContain('inactive students with no payment records');
    expect(description).toContain('Unpaid fee assignments alone do not prevent deletion');
    expect(description).toContain('Any payment history blocks deletion');
  });
});
