import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach } from 'vitest';
import { Observable, Subject, of } from 'rxjs';

import { AttendanceService } from '../services/attendance.service';
import { AcademicYearService } from '../../academic/academic-years/services/academic-year.service';
import { ClassService } from '../../academic/classes/class.service';
import { SectionService } from '../../academic/classes/section.service';
import { AttendanceOverview } from './attendance-overview';

describe('AttendanceOverview', () => {
  let fixture: ComponentFixture<AttendanceOverview>;
  let component: AttendanceOverview;
  let attendanceService: {
    getDailyOverview: ReturnType<typeof vi.fn>;
    getAttendancePage: ReturnType<typeof vi.fn>;
    getRegister: ReturnType<typeof vi.fn>;
  };
  let classService: { getClasses: ReturnType<typeof vi.fn> };
  let sectionService: { getSections: ReturnType<typeof vi.fn> };
  let getAcademicYears: ReturnType<typeof vi.fn>;

  afterEach(() => vi.useRealTimers());

  const dailyOverview = {
    academicYearId: 1,
    academicYearName: '2026–2027',
    date: '2026-12-14',
    eligibilityAvailable: true,
    eligibilityMessage: null,
    eligibleStudentCount: 10,
    present: 7,
    absent: 1,
    unmarked: 2,
    attendanceRate: 87.5,
    completionRate: 80,
    classSections: []
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T12:00:00.000Z'));
    attendanceService = {
      getDailyOverview: vi.fn().mockReturnValue(of({ success: true, data: dailyOverview })),
      getAttendancePage: vi.fn().mockReturnValue(of({
        success: true,
        data: { content: [], page: 0, size: 50, totalElements: 0, totalPages: 0 }
      })),
      getRegister: vi.fn().mockReturnValue(of({ success: true, data: null }))
    };
    classService = { getClasses: vi.fn().mockReturnValue(of({ success: true, data: [
      { id: 8, academicYearId: 1, name: 'VIII' }
    ] })) };
    sectionService = { getSections: vi.fn().mockReturnValue(of({ success: true, data: [
      { id: 12, classId: 8, name: 'A', createdAt: '', updatedAt: '' }
    ] })) };
    getAcademicYears = vi.fn().mockReturnValue(of({
      success: true,
      data: { content: [{ id: 1, name: '2026–2027', startDate: '2000-01-01',
        endDate: '2099-12-31', isActive: true, isCurrent: true,
        createdAt: '', updatedAt: '' }] }
    }));

    await TestBed.configureTestingModule({
      imports: [AttendanceOverview],
      providers: [
        {
          provide: AttendanceService,
          useValue: attendanceService
        },
        {
          provide: AcademicYearService,
          useValue: { getAll: getAcademicYears }
        },
        {
          provide: ClassService,
          useValue: classService
        },
        {
          provide: SectionService,
          useValue: sectionService
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(AttendanceOverview);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('loads the selected-date overview first and defers detailed records', () => {
    expect(component.activeTab).toBe('overview');
    expect(component.overviewAcademicYearId).toBe(1);
    expect(component.academicYearFilter).toBe(1);
    expect(component.registerSelection?.mode).toBe('month');
    expect(attendanceService.getDailyOverview).toHaveBeenCalledWith(1, component.today);
    expect(attendanceService.getAttendancePage).not.toHaveBeenCalled();
    expect(classService.getClasses).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Eligible students');
    expect(fixture.nativeElement.textContent).toContain('87.5%');
  });

  it('shows distinct register and records actions with a visible Actions heading', async () => {
    const row = {
      classId: 8,
      className: 'VIII',
      sectionId: 12,
      sectionName: 'A',
      eligibleStudentCount: 10,
      present: 7,
      absent: 1,
      unmarked: 2,
      attendanceRate: 87.5,
      completionRate: 80,
      completionStatus: 'PARTIALLY_MARKED' as const
    };
    fixture.destroy();
    attendanceService.getDailyOverview.mockReturnValue(of({
      success: true,
      data: { ...dailyOverview, classSections: [row] }
    }));
    fixture = TestBed.createComponent(AttendanceOverview);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    const actionHeading = root.querySelector('thead th:last-child');
    const primary = root.querySelector('.attendance-action-button--primary') as HTMLButtonElement;
    const secondary = root.querySelector('.attendance-action-button--secondary') as HTMLButtonElement;
    const openRegister = vi.spyOn(component, 'openRegister').mockImplementation(() => undefined);
    const openDetailedRecords = vi.spyOn(component, 'openDetailedRecords').mockImplementation(() => undefined);

    expect(actionHeading?.textContent?.trim()).toBe('Actions');
    expect(primary.textContent).toContain('Open register');
    expect(primary.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(primary.querySelector('use')?.getAttribute('href')).toBe('#sidebar-icon-clipboard-check');
    expect(secondary.textContent).toContain('View records');
    expect(secondary.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(secondary.querySelector('use')?.getAttribute('href')).toBe('#sidebar-icon-notebook');

    primary.click();
    secondary.click();
    expect(openRegister).toHaveBeenCalledWith(row);
    expect(openDetailedRecords).toHaveBeenCalledWith(row);
  });

  it('preselects and displays the current year when page metadata arrives asynchronously', async () => {
    fixture.destroy();
    const delayedYears = new Subject<{
      success: boolean;
      data: { content: typeof component.academicYears };
    }>();
    getAcademicYears.mockReturnValue(delayedYears);
    attendanceService.getDailyOverview.mockClear();
    fixture = TestBed.createComponent(AttendanceOverview);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.overviewAcademicYearId).toBeNull();
    expect(attendanceService.getDailyOverview).not.toHaveBeenCalled();

    delayedYears.next({ success: true, data: { content: [{ id: 6, name: 'Current year',
      startDate: '2026-01-01', endDate: '2026-12-31', isActive: true, isCurrent: true,
      createdAt: '', updatedAt: '' }] } });
    fixture.detectChanges();
    await fixture.whenStable();

    const yearSelect = fixture.nativeElement.querySelector('select[aria-label="Academic year"]') as HTMLSelectElement;
    expect(component.overviewAcademicYearId).toBe(6);
    expect(yearSelect.value).toBe('6');
    expect(attendanceService.getDailyOverview).toHaveBeenCalledWith(6, component.today);
  });

  it('clamps the default overview date to the current academic-year boundary', async () => {
    fixture.destroy();
    vi.setSystemTime(new Date('2027-01-01T12:00:00.000Z'));
    getAcademicYears.mockReturnValue(of({
      success: true,
      data: { content: [{ id: 6, name: '2026', startDate: '2026-01-01',
        endDate: '2026-12-31', isActive: true, isCurrent: true,
        createdAt: '', updatedAt: '' }] }
    }));
    attendanceService.getDailyOverview.mockClear();

    fixture = TestBed.createComponent(AttendanceOverview);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.today).toBe('2027-01-01');
    expect(component.overviewDate).toBe('2026-12-31');
    expect(attendanceService.getDailyOverview).toHaveBeenCalledWith(6, '2026-12-31');
  });

  it('loads detailed records only when that tab is selected', () => {
    component.selectTab('records');

    expect(attendanceService.getAttendancePage).toHaveBeenCalledTimes(1);
    expect(classService.getClasses).toHaveBeenCalledTimes(1);
  });

  it('cancels an obsolete overview request when leaving its tab', () => {
    const cancelled = vi.fn();
    attendanceService.getDailyOverview.mockReturnValue(new Observable(() => cancelled));
    component.onOverviewDateChange('2026-12-13');
    expect(component.overviewLoading).toBe(true);

    component.selectTab('register');

    expect(cancelled).toHaveBeenCalledOnce();
    expect(component.overviewLoading).toBe(false);
  });

  it('cancels an obsolete records request when leaving its tab', () => {
    const cancelled = vi.fn();
    attendanceService.getAttendancePage.mockReturnValue(new Observable(() => cancelled));
    component.selectTab('records');
    expect(component.loading).toBe(true);

    component.selectTab('overview');

    expect(cancelled).toHaveBeenCalledOnce();
    expect(component.loading).toBe(false);
  });

  it('keeps register lazy and opens it with the overview scope', () => {
    expect(attendanceService.getRegister).not.toHaveBeenCalled();
    component.openRegister({ classId: 8, className: 'VIII', sectionId: 12, sectionName: 'A',
      eligibleStudentCount: 0, present: 0, absent: 0, unmarked: 0,
      attendanceRate: null, completionRate: null, completionStatus: 'PENDING' });
    fixture.detectChanges();
    expect(component.activeTab).toBe('register');
    expect(component.registerSelection).toEqual({ academicYearId: 1, classId: 8,
      sectionId: 12, date: component.overviewDate, mode: 'day', search: '', page: 0 });
    expect(attendanceService.getAttendancePage).not.toHaveBeenCalled();
    expect(attendanceService.getRegister).toHaveBeenCalledTimes(1);
  });

  it('preserves a manually selected historical year across tabs', () => {
    component.academicYears.push({ id: 2, name: '2024–2025', startDate: '2024-01-01',
      endDate: '2024-12-31', isActive: false, isCurrent: false,
      createdAt: '', updatedAt: '' });
    component.onOverviewAcademicYearChange('2');
    expect(component.overviewAcademicYearId).toBe(2);
    expect(component.academicYearFilter).toBe(2);
    expect(component.registerSelection?.academicYearId).toBe(2);
    expect(component.registerSelection?.mode).toBe('day');
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('select[aria-label="Academic year"]') as HTMLSelectElement).value).toBe('2');
    component.selectTab('records');
    expect(attendanceService.getAttendancePage.mock.lastCall?.[0].academicYearId).toBe(2);
  });

  it('does not replace a manual historical year when academic metadata reloads', () => {
    component.academicYears.push({ id: 2, name: '2024–2025', startDate: '2024-01-01',
      endDate: '2024-12-31', isActive: false, isCurrent: false,
      createdAt: '', updatedAt: '' });
    component.onOverviewAcademicYearChange('2');
    component['loadAcademicYears']();

    expect(component.overviewAcademicYearId).toBe(2);
    expect(component.academicYearFilter).toBe(2);
    expect(component.registerSelection?.academicYearId).toBe(2);
  });

  it('does not issue an unrestricted initial request when no active current year exists', async () => {
    fixture.destroy();
    getAcademicYears.mockReturnValue(of({ success: true, data: { content: [
      { id: 2, name: 'Current but inactive', startDate: '2024-01-01', endDate: '2024-12-31',
        isActive: false, isCurrent: true, createdAt: '', updatedAt: '' }
    ] } }));
    attendanceService.getDailyOverview.mockClear();
    attendanceService.getAttendancePage.mockClear();
    fixture = TestBed.createComponent(AttendanceOverview);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.overviewAcademicYearId).toBeNull();
    expect(attendanceService.getDailyOverview).not.toHaveBeenCalled();
    component.selectTab('records');
    expect(attendanceService.getAttendancePage).not.toHaveBeenCalled();
  });

  it('uses the existing public Attendance illustration in the shared workspace header', () => {
    const image = fixture.nativeElement.querySelector('.page-title-image img') as HTMLImageElement;

    expect(image).not.toBeNull();
    expect(image.getAttribute('src')).toBe('/assets/images/attendance.png');
    expect(image.getAttribute('alt')).toBe('');
  });

  it('opens Detailed Records for the register period without losing scope', () => {
    component.openRegisterDetailedRecords({ academicYearId: 1, classId: 8,
      sectionId: 12, dateFrom: '2026-01-01', dateTo: '2026-01-31' });
    expect(component.activeTab).toBe('records');
    const query = attendanceService.getAttendancePage.mock.lastCall?.[0];
    expect(query).toMatchObject({ academicYearId: 1, classId: 8, sectionId: 12,
      dateFrom: '2026-01-01', dateTo: '2026-01-31' });
  });

  it('keeps audit fields in a read-only detail panel and closes with Escape', async () => {
    attendanceService.getAttendancePage.mockReturnValue(of({ success: true, data: {
      content: [{ id: 99, studentId: 10, studentName: 'Asha Patel',
        academicYearId: 1, academicYearName: '2026–2027',
        classId: 8, className: 'VIII', sectionId: 12, sectionName: 'A',
        attendanceDate: '2026-12-14', status: 'PRESENT',
        markedByTeacherId: 3, markedByTeacherName: 'Teacher One',
        lastUpdatedByTeacherId: null, lastUpdatedByTeacherName: null }],
      page: 0, size: 50, totalElements: 1, totalPages: 1
    } }));
    component.selectTab('records');
    fixture.detectChanges();
    const trigger = fixture.nativeElement.querySelector('.records-table tbody button') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();
    await Promise.resolve();
    expect(fixture.nativeElement.textContent).toContain('Teacher One');
    expect(fixture.nativeElement.textContent).toContain('Unknown');
    expect(fixture.nativeElement.textContent).toContain('14 Dec 2026');
    const closeButton = fixture.nativeElement.querySelector('#attendance-record-close') as HTMLButtonElement;
    expect(document.activeElement).toBe(closeButton);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(component.selectedRecord).toBeNull();
    fixture.detectChanges();
    await Promise.resolve();
    expect(fixture.nativeElement.querySelector('#attendance-record-close')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('shows the historical eligibility limitation instead of inventing unmarked totals', async () => {
    const historical = {
      ...dailyOverview,
      eligibilityAvailable: false,
      eligibilityMessage: 'Historical enrollment eligibility is unavailable.',
      eligibleStudentCount: null,
      unmarked: null,
      completionRate: null
    };
    attendanceService.getDailyOverview.mockReturnValue(of({ success: true, data: historical }));
    component.onOverviewDateChange('2026-12-13');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(historical.eligibilityMessage);
    expect(fixture.nativeElement.textContent).toContain('Historical roster unavailable');
    expect(fixture.nativeElement.textContent).toContain('Cannot be established for this date');
    expect(component.displayPercent(null)).toBe('—');
  });
});
