import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { StudentExportDialogComponent } from './student-export-dialog';
import { StudentService } from '../services/student.service';

describe('Student export custom filters (zoneless)', () => {
  let fixture: ComponentFixture<StudentExportDialogComponent>;
  let component: StudentExportDialogComponent;
  const options = {
    academicYears: [{ id: 1, name: 'Year', parentId: null }, { id: 2, name: 'Other year', parentId: null }],
    classes: [{ id: 10, name: 'Class 10', parentId: 1 }, { id: 11, name: 'Class 11', parentId: 2 }],
    sections: [{ id: 20, name: 'A', parentId: 10 }, { id: 21, name: 'B', parentId: 11 }],
    schools: [{ id: 30, name: 'School', parentId: null }]
  };
  let service: { getExportFilterOptions: ReturnType<typeof vi.fn>; countExportStudents: ReturnType<typeof vi.fn> };
  const settleCount = async () => { await new Promise(resolve => setTimeout(resolve, 360)); await fixture.whenStable(); };
  beforeEach(async () => {
    service = { getExportFilterOptions: vi.fn().mockReturnValue(of(options)), countExportStudents: vi.fn().mockReturnValue(of({ count: 4 })) };
    await TestBed.configureTestingModule({ imports: [StudentExportDialogComponent], providers: [provideZonelessChangeDetection(), { provide: StudentService, useValue: service }] }).compileComponents();
    fixture = TestBed.createComponent(StudentExportDialogComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('selectedColumns', ['STUDENT_NAME']);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  });
  afterEach(() => fixture.destroy());
  it('loads tenant options, counts matches and enables standard download without secrets', async () => {
    component.selectScope('CUSTOM');
    await settleCount();
    expect(service.countExportStudents).toHaveBeenCalledWith({});
    expect(fixture.nativeElement.textContent).toContain('4 matching students');
    expect(component.downloadDisabled).toBe(false);
    expect(component.secretCodeSelected).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('dialog').length).toBe(1);
    expect(getComputedStyle(fixture.nativeElement.querySelector('dialog')).display).toBe('none');
  });
  it('keeps ordinary export available while disabling Secret Code when the server reports unavailable', async () => {
    service.getExportFilterOptions.mockReturnValue(of({ ...options, secretCodeExportAvailable: false }));
    component.columnGroups = [{ label: 'Credentials', columns: [{ key: 'SECRET_CODE', label: 'Secret Code', standard: false }] }];
    component.loadCustomOptions(); await fixture.whenStable();
    expect(component.downloadDisabled).toBe(false);
    expect((fixture.nativeElement.querySelector('[aria-label="Export Secret Code"]') as HTMLInputElement).disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Unavailable');
    fixture.componentRef.setInput('selectedColumns', ['SECRET_CODE']);
    fixture.componentRef.setInput('secretCodeConfirmed', true);
    await fixture.whenStable();
    expect(component.downloadDisabled).toBe(true);
  });

  it('cascades academic choices and clears invalid children without altering main list filters', async () => {
    component.selectScope('CUSTOM');
    component.customFilters = { academicYearId: 1, classIds: [10], sectionIds: [20], schoolIds: [30] };
    expect(component.availableClasses.map(c => c.id)).toEqual([10]);
    expect(component.availableSections.map(c => c.id)).toEqual([20]);
    component.customFilters.academicYearId = 2;
    component.filtersChanged('year');
    expect(component.customFilters.classIds).toEqual([]);
    expect(component.customFilters.sectionIds).toEqual([]);
    expect(component.availableClasses.map(c => c.id)).toEqual([11]);
    await settleCount();
    expect(service.countExportStudents).toHaveBeenLastCalledWith({ academicYearId: 2, classIds: [], sectionIds: [], schoolIds: [30] });
  });
  it('debounces and cancels stale counts; zero matches disable export', async () => {
    const stale = new Subject<{ count: number }>();
    service.countExportStudents.mockReturnValueOnce(stale).mockReturnValue(of({ count: 0 }));
    component.selectScope('CUSTOM');
    await new Promise(resolve => setTimeout(resolve, 330));
    component.customFilters.search = 'roll';
    component.filtersChanged();
    stale.next({ count: 99 });
    expect(component.matchingCount).toBeNull();
    await settleCount();
    expect(fixture.nativeElement.textContent).toContain('No students match');
    expect(component.downloadDisabled).toBe(true);
    component.customFilters.search = 'one'; component.filtersChanged();
    component.customFilters.search = 'two'; component.filtersChanged();
    await settleCount();
    expect(service.countExportStudents).toHaveBeenCalledTimes(3);
    expect(service.countExportStudents).toHaveBeenLastCalledWith({ search: 'two' });
  });
  it('sends multi-value categories and prunes only incompatible sections', async () => {
    component.selectScope('CUSTOM');
    component.customFilters = { classIds: [10,11], sectionIds: [20,21], active: true };
    component.updateValues('classIds', [10]);
    expect(component.customFilters.sectionIds).toEqual([20]);
    component.updateValues('activeValues', [true,false]);
    component.updateValues('genders', ['Male','Female']);
    expect(component.customFilters.active).toBeUndefined();
    await settleCount();
    expect(service.countExportStudents).toHaveBeenLastCalledWith({ classIds:[10],sectionIds:[20],activeValues:[true,false],genders:['Male','Female'] });
    expect(fixture.nativeElement.querySelectorAll('select[multiple]').length).toBe(0);
    expect(fixture.nativeElement.querySelectorAll('app-searchable-selector').length).toBe(9);
    component.removeFilter('activeValues');
    expect(component.customFilters.activeValues).toBeUndefined();
    expect(component.matchingCount).toBeNull();
  });

  it('fails closed on option or count failures and resets custom filters', async () => {
    service.getExportFilterOptions.mockReturnValueOnce(throwError(() => new Error('failed')));
    component.selectScope('CUSTOM'); await fixture.whenStable();
    expect(component.downloadDisabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Unable to load');
    service.countExportStudents.mockReturnValue(throwError(() => new Error('failed')));
    component.loadCustomOptions(); await settleCount();
    expect(component.downloadDisabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Unable to count');
    component.customFilters = { search: 'old', classIds: [10] };
    component.resetFilters(); expect(component.customFilters).toEqual({});
  });
  it('requires confirmation for sensitive custom export and cancels requests on close', async () => {
    component.selectScope('CUSTOM'); await settleCount();
    fixture.componentRef.setInput('selectedColumns', ['SECRET_CODE']); await fixture.whenStable();
    expect(component.downloadDisabled).toBe(true);
    fixture.componentRef.setInput('secretCodeConfirmed', true); await fixture.whenStable();
    expect(component.downloadDisabled).toBe(false);
    component.filtersChanged(); component.onDialogClosed();
    await settleCount();
    expect(service.countExportStudents).toHaveBeenCalledTimes(1);
  });
});
