import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of, throwError } from 'rxjs';

import { AcademicWorkspaceComponent } from './academic-workspace';
import { DashboardService } from '../../dashboard/services/dashboard.service';
import { SchoolService } from '../schools/services/school.service';
import { AcademicStructureDashboardData } from '../../dashboard/models/dashboard.model';
import { School } from '../schools/school.model';

describe('AcademicWorkspaceComponent', () => {
  let fixture: ComponentFixture<AcademicWorkspaceComponent>;
  let component: AcademicWorkspaceComponent;
  let queryParamGet: ReturnType<typeof vi.fn>;
  let getDashboard: ReturnType<typeof vi.fn>;
  let getSchools: ReturnType<typeof vi.fn>;

  const makeSchool = (id: number): School => ({
    id,
    name: `School ${id}`,
    code: `SCH-${id}`,
    address: null,
    phone: null,
    email: null,
    isActive: id % 2 === 1,
    createdAt: '2026-01-01T00:00:00',
    updatedAt: '2026-01-01T00:00:00'
  });

  const makeDashboard = (classCount = 8, currentAcademicYear: string | null = '2026–27'): AcademicStructureDashboardData => ({
    totalAcademicYears: 3,
    totalClasses: 24,
    totalSections: 72,
    totalSubjects: 120,
    currentAcademicYear,
    classes: Array.from({ length: currentAcademicYear ? classCount : 0 }, (_, index) => ({
      id: index + 1,
      name: index === 0 || index === 1 ? 'Class 1' : `Class ${index + 1}`,
      sectionCount: 6,
      subjectCount: 6,
      sections: Array.from({ length: 6 }, (__, sectionIndex) => ({
        id: (index + 1) * 100 + sectionIndex + 1,
        name: `Section ${String.fromCharCode(65 + sectionIndex)}`
      })),
      subjects: Array.from({ length: 6 }, (__, subjectIndex) => ({
        id: (index + 1) * 100 + subjectIndex + 1,
        name: `Subject ${subjectIndex + 1}`,
        code: `SUB-${index + 1}-${subjectIndex + 1}`
      }))
    }))
  });

  const makeSchoolPage = (schools: School[], totalElements = schools.length) => ({
    data: { content: schools, totalElements, totalPages: 1, size: 50, number: 0 }
  });

  beforeEach(async () => {
    queryParamGet = vi.fn(() => null);
    getDashboard = vi.fn(() => of({ data: makeDashboard(0) }));
    getSchools = vi.fn(() => of(makeSchoolPage([])));

    await TestBed.configureTestingModule({
      imports: [AcademicWorkspaceComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: queryParamGet } } }
        },
        { provide: DashboardService, useValue: { getAcademicStructureDashboard: getDashboard } },
        { provide: SchoolService, useValue: { getAll: getSchools } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(AcademicWorkspaceComponent);
    component = fixture.componentInstance;
  });

  it('renders the required nine tabs in the specified order with outline icons', () => {
    fixture.detectChanges();

    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.workspace-tabs button') as NodeListOf<HTMLButtonElement>
    );

    expect(buttons.map(button => button.textContent?.trim())).toEqual([
      'Academic Overview',
      'Academic Years',
      'Schools',
      'Branches',
      'Board / Medium',
      'Classes',
      'Subjects',
      'Password Management',
      'Student Login Access'
    ]);
    expect(buttons.every(button => button.querySelector('svg[aria-hidden="true"] use') !== null)).toBe(true);
    expect(buttons[6].getAttribute('data-academic-tab')).toBe('subjects');
    expect(buttons[7].getAttribute('data-academic-tab')).toBe('password-management');
  });

  it('renders the original academic illustration beside the workspace heading', () => {
    fixture.detectChanges();

    const illustration = fixture.nativeElement.querySelector('.workspace-title-image img') as HTMLImageElement | null;
    expect(illustration?.getAttribute('src')).toBe('/assets/images/academics.png');
    expect(illustration?.getAttribute('alt')).toBe('Academic Management');
    expect(fixture.nativeElement.querySelector('.workspace-header .workspace-title-icon')).toBeNull();
  });

  it('keeps Student Login Access selection and the legacy query bookmark behavior', () => {
    component.setActiveTab('student-login-access');
    expect(component.activeTab).toBe('student-login-access');

    queryParamGet.mockReturnValue('student-login-access');
    component.ngOnInit();
    expect(component.activeTab).toBe('student-login-access');
  });

  it('shows workspace totals and bounded current-year class and school previews', () => {
    const schools = Array.from({ length: 8 }, (_, index) => makeSchool(index + 1));
    getDashboard.mockReturnValue(of({ data: makeDashboard() }));
    getSchools.mockReturnValue(of(makeSchoolPage(schools, 8)));

    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('2026–27');
    expect(text).toContain('Across academic years');
    expect(text).toContain('24');
    expect(text).toContain('Showing 6 of 8 schools');
    expect(fixture.nativeElement.querySelectorAll('.class-structure-card')).toHaveLength(6);
    expect(fixture.nativeElement.querySelectorAll('.school-card')).toHaveLength(6);
    expect(getSchools).toHaveBeenCalledWith(0, 50);

    const moreClasses = fixture.nativeElement.querySelector('.collection-more .more-link') as HTMLButtonElement;
    expect(moreClasses.textContent).toContain('+2 more classes');
    moreClasses.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.class-structure-card')).toHaveLength(8);

    const sectionMore = fixture.nativeElement.querySelector('.detail-group .more-link') as HTMLButtonElement;
    expect(sectionMore.textContent).toContain('+1 more');
    sectionMore.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.class-structure-card:first-child .detail-group:first-child .tag')).toHaveLength(6);

    const subjectMore = fixture.nativeElement.querySelector('.class-structure-card:first-child .detail-group:nth-child(2) .more-link') as HTMLButtonElement;
    subjectMore.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.class-structure-card:first-child .detail-group:nth-child(2) .tag')).toHaveLength(6);
    expect(fixture.nativeElement.textContent).toContain('SUB-1-6');
  });

  it('distinguishes current-year class preview scope when there is no current year', () => {
    getDashboard.mockReturnValue(of({ data: makeDashboard(0, null) }));

    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Not set');
    expect(text).toContain('Set a current academic year');
    expect(text).not.toContain('No classes configured');
    expect(text).toContain('24');
  });

  it('does not display a failed school request as zero', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    getDashboard.mockReturnValue(of({ data: makeDashboard(0) }));
    getSchools.mockReturnValue(throwError(() => ({ error: { message: 'School service unavailable' } })));

    fixture.detectChanges();

    expect(component.schoolCountLabel).toBe('—');
    expect(fixture.nativeElement.textContent).toContain('School service unavailable');
    expect(fixture.nativeElement.textContent).toContain('Retry');
    consoleError.mockRestore();
  });
});
