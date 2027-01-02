import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach } from 'vitest';
import { Subject, of } from 'rxjs';
import { AttendanceService } from '../services/attendance.service';
import { SectionService } from '../../academic/classes/section.service';
import { AttendanceRegister } from './attendance-register';
import { AttendanceRegisterResponse } from '../models/attendance.model';

describe('AttendanceRegister', () => {
  let fixture: ComponentFixture<AttendanceRegister>;
  let component: AttendanceRegister;
  let getRegister: ReturnType<typeof vi.fn>;
  let getSections: ReturnType<typeof vi.fn>;

  afterEach(() => vi.useRealTimers());

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T12:00:00.000Z'));
    getRegister = vi.fn().mockReturnValue(of({ success: true, data: null }));
    getSections = vi.fn().mockReturnValue(of({ success: true, data: [
      { id: 3, classId: 2, name: 'A', createdAt: '', updatedAt: '' }
    ] }));
    await TestBed.configureTestingModule({
      imports: [AttendanceRegister],
      providers: [
        { provide: AttendanceService, useValue: { getRegister } },
        { provide: SectionService, useValue: { getSections } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(AttendanceRegister);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('academicYears', [{ id: 1, name: '2026',
      startDate: '2026-01-01', endDate: '2026-12-31', isActive: true, isCurrent: true,
      createdAt: '', updatedAt: '' }]);
    // Match the actual /classes response: sections are returned by the separate /sections API.
    fixture.componentRef.setInput('classes', [{ id: 2, name: 'VIII', academicYearId: 1 }]);
  });

  it('does not fetch until a valid class and section are selected', () => {
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: null, sectionId: null, date: '2026-01-02',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();
    expect(getRegister).not.toHaveBeenCalled();
    component.onClassChange('2');
    expect(getSections).toHaveBeenCalledWith(2);
    expect(getRegister).not.toHaveBeenCalled();
    component.onSectionChange('3');
    expect(getRegister).toHaveBeenCalledTimes(1);
  });

  it('waits for class metadata before resolving an Overview-provided class and section', () => {
    fixture.componentRef.setInput('classes', []);
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: 2, sectionId: 3, date: '2026-01-02',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();

    expect(getSections).not.toHaveBeenCalled();
    expect(getRegister).not.toHaveBeenCalled();

    fixture.componentRef.setInput('classes', [{ id: 2, name: 'VIII', academicYearId: 1 }]);
    fixture.detectChanges();

    expect(getSections).toHaveBeenCalledWith(2);
    expect(getRegister.mock.lastCall?.[0]).toMatchObject({ academicYearId: 1, classId: 2, sectionId: 3 });
  });

  it('loads multiple sections for the selected class and displays their API names', async () => {
    getSections.mockReturnValue(of({ success: true, data: [
      { id: 3, classId: 2, name: 'A', createdAt: '', updatedAt: '' },
      { id: 4, classId: 2, name: 'B', createdAt: '', updatedAt: '' }
    ] }));
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: null, sectionId: null, date: '2026-01-02',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();
    component.onClassChange('2');
    fixture.detectChanges();

    const sectionSelect = fixture.nativeElement.querySelector('select[aria-label="Register section"]') as HTMLSelectElement;
    expect(getSections).toHaveBeenCalledTimes(1);
    expect(Array.from(sectionSelect.options).map(option => option.textContent?.trim()))
      .toEqual(['Select section', 'A', 'B']);
    expect(getRegister).not.toHaveBeenCalled();
    component.onSectionChange('4');
    expect(getRegister.mock.lastCall?.[0]).toMatchObject({ academicYearId: 1, classId: 2, sectionId: 4 });
  });

  it('does not query the register for classes with no sections', () => {
    getSections.mockReturnValue(of({ success: true, data: [] }));
    fixture.componentRef.setInput('classes', [{ id: 9, name: 'No sections', academicYearId: 1 }]);
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: null, sectionId: null, date: '2026-01-02',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();
    component.onClassChange('9');
    fixture.detectChanges();

    expect(getSections).toHaveBeenCalledWith(9);
    expect(getRegister).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('No sections are configured for this class.');
  });

  it('cancels stale section lookups when the class changes and only loads the new class section', () => {
    const staleSections = new Subject<{ success: boolean; data: { id: number; classId: number; name: string; createdAt: string; updatedAt: string }[] }>();
    getSections.mockReturnValueOnce(staleSections.asObservable()).mockReturnValue(of({ success: true, data: [
      { id: 30, classId: 5, name: 'C', createdAt: '', updatedAt: '' }
    ] }));
    fixture.componentRef.setInput('classes', [
      { id: 2, name: 'VIII', academicYearId: 1 },
      { id: 5, name: 'IX', academicYearId: 1 }
    ]);
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: null, sectionId: null, date: '2026-01-02',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();
    component.onClassChange('2');
    component.onClassChange('5');
    expect(staleSections.observed).toBe(false);
    staleSections.next({ success: true, data: [
      { id: 3, classId: 2, name: 'A', createdAt: '', updatedAt: '' }
    ] });
    fixture.detectChanges();

    expect(component.sectionOptions.map(section => section.id)).toEqual([30]);
    expect(getRegister).not.toHaveBeenCalled();
    component.onSectionChange('3');
    expect(getRegister).not.toHaveBeenCalled();
    component.onSectionChange('30');
    expect(getRegister).toHaveBeenCalledTimes(1);
    expect(getRegister.mock.lastCall?.[0]).toMatchObject({ classId: 5, sectionId: 30 });
  });

  it('caches sections by class and rejects section rows mapped to another class', () => {
    fixture.componentRef.setInput('classes', [
      { id: 2, name: 'VIII', academicYearId: 1 },
      { id: 5, name: 'IX', academicYearId: 1 }
    ]);
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: null, sectionId: null, date: '2026-01-02',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();
    component.onClassChange('2');
    component.onClassChange('5');
    expect(component.sectionOptions).toEqual([]);
    component.onClassChange('2');

    expect(getSections).toHaveBeenCalledTimes(2);
    expect(component.sectionOptions.map(section => section.id)).toEqual([3]);
  });

  it('loads the selected historical class and sends its exact year, class, and section', () => {
    getSections.mockReturnValue(of({ success: true, data: [
      { id: 3, classId: 7, name: 'Historical A', createdAt: '', updatedAt: '' }
    ] }));
    fixture.componentRef.setInput('academicYears', [
      { id: 1, name: '2026', startDate: '2026-01-01', endDate: '2026-12-31', isActive: true, isCurrent: true, createdAt: '', updatedAt: '' },
      { id: 2, name: '2025', startDate: '2025-01-01', endDate: '2025-12-31', isActive: false, isCurrent: false, createdAt: '', updatedAt: '' }
    ]);
    fixture.componentRef.setInput('classes', [
      { id: 2, name: 'VIII', academicYearId: 1 },
      { id: 7, name: 'VII', academicYearId: 2 }
    ]);
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 2, classId: null, sectionId: null, date: '2025-04-15',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();
    component.onClassChange('7');
    component.onSectionChange('3');

    expect(getSections).toHaveBeenCalledWith(7);
    expect(getRegister.mock.lastCall?.[0]).toMatchObject({ academicYearId: 2, classId: 7, sectionId: 3 });
  });

  it('resets class, section, and page when changing academic year', () => {
    fixture.componentRef.setInput('academicYears', [
      { id: 1, name: '2026', startDate: '2026-01-01', endDate: '2026-12-31', isActive: true, isCurrent: true, createdAt: '', updatedAt: '' },
      { id: 2, name: '2025', startDate: '2025-01-01', endDate: '2025-12-31', isActive: false, isCurrent: false, createdAt: '', updatedAt: '' }
    ]);
    fixture.componentRef.setInput('classes', [
      { id: 2, name: 'VIII', academicYearId: 1 },
      { id: 7, name: 'VII', academicYearId: 2 }
    ]);
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: 2, sectionId: 3, date: '2026-06-15',
      mode: 'month', search: 'Asha', page: 2
    });
    fixture.detectChanges();
    getRegister.mockClear();
    component.onYearChange('2');

    expect(component.yearId).toBe(2);
    expect(component.classId).toBeNull();
    expect(component.sectionId).toBeNull();
    expect(component.page).toBe(0);
    expect(component.anchor).toBe('2025-01-01');
    expect(getRegister).not.toHaveBeenCalled();
  });

  it('uses calendar days for leap February, weekly windows and month transitions', () => {
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: 2, sectionId: 3, date: '2026-02-28',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();
    component.onModeChange('month');
    expect(component.period).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    component.navigate(1);
    expect(component.period).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    component.onAnchorChange('2026-03-01');
    component.onModeChange('week');
    expect(component.period).toEqual({ from: '2026-02-23', to: '2026-03-01' });
    component.onAnchorChange('2026-12-31');
    component.navigate(1);
    expect(component.anchor).toBe('2026-12-31');
  });

  it('shows only current eligible missing cells as unmarked and opens recorded details', async () => {
    const date = component.today;
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: 2, sectionId: 3, date,
      mode: 'day', search: '', page: 0
    });
    const data: AttendanceRegisterResponse = {
      academicYearId: 1, academicYearName: '2026', classId: 2, className: 'VIII',
      sectionId: 3, sectionName: 'A', dateFrom: date, dateTo: date, businessDate: date,
      page: 0, size: 25, totalElements: 2, totalPages: 1, present: 1, absent: 0,
      currentEligible: 1, currentUnmarked: 1, attendanceRate: 100, currentCompletionRate: 0,
      content: [
        { studentId: 10, studentName: 'Asha', rollNumber: '10', enrollmentNumber: null,
          currentEligible: true, cells: [] },
        { studentId: 11, studentName: 'Kiran', rollNumber: null, enrollmentNumber: 'E11',
          currentEligible: false, cells: [{ attendanceId: 50, date, status: 'PRESENT',
            markedByName: 'Teacher One', lastUpdatedByName: null, className: 'VIII', sectionName: 'A' }] }
      ]
    };
    getRegister.mockReturnValue(of({ success: true, data }));
    fixture.detectChanges();
    expect(component.statusFor(data.content[0], date)).toBe('U');
    expect(component.statusFor(data.content[1], date)).toBe('P');
    expect(component.statusFor(data.content[0], '2026-12-30')).toBe('—');
    expect(component.statusFor(data.content[0], '2027-01-01')).toBe('—');
    expect(fixture.nativeElement.textContent).toContain('Kiran');
    const detailTrigger = fixture.nativeElement.querySelector('button.status-cell') as HTMLButtonElement;
    expect(detailTrigger).toBeTruthy();
    detailTrigger.click();
    fixture.detectChanges();
    // showDetails queues only focus restoration; flush that microtask instead of waiting
    // for broader Angular stability, which is unrelated to this synchronous panel update.
    await Promise.resolve();
    expect(fixture.nativeElement.textContent).toContain('Teacher One');
    expect(fixture.nativeElement.textContent).toContain('Unknown');
  });

  it('cancels an obsolete register request when the period changes', () => {
    const first = new Subject<{ success: boolean; data: AttendanceRegisterResponse }>();
    getRegister.mockReturnValueOnce(first.asObservable())
      .mockReturnValue(of({ success: true, data: null }));
    fixture.componentRef.setInput('initialSelection', {
      academicYearId: 1, classId: 2, sectionId: 3, date: '2026-01-02',
      mode: 'day', search: '', page: 0
    });
    fixture.detectChanges();
    expect(first.observed).toBe(true);
    component.navigate(1);
    expect(first.observed).toBe(false);
    expect(getRegister).toHaveBeenCalledTimes(2);
  });
});
