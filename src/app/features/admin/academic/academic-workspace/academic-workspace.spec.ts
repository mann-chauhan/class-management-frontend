import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';

import { AcademicWorkspaceComponent } from './academic-workspace';
import { DashboardService } from '../../dashboard/services/dashboard.service';
import { SchoolService } from '../schools/services/school.service';

describe('AcademicWorkspaceComponent workspace tabs', () => {
  let fixture: ComponentFixture<AcademicWorkspaceComponent>;
  let component: AcademicWorkspaceComponent;
  let queryParamGet: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    queryParamGet = vi.fn(() => null);

    await TestBed.configureTestingModule({
      imports: [AcademicWorkspaceComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: queryParamGet } } }
        },
        {
          provide: DashboardService,
          useValue: { getAcademicStructureDashboard: vi.fn(() => of({ data: null })) }
        },
        {
          provide: SchoolService,
          useValue: { getAll: vi.fn(() => of({ data: { content: [] } })) }
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(AcademicWorkspaceComponent);
    component = fixture.componentInstance;
  });

  it('keeps the required Academic Management tab order', () => {
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.workspace-tabs button') as NodeListOf<HTMLButtonElement>
    ).map(button => button.textContent?.trim());

    expect(labels.slice(0, 3)).toEqual([
      'Academic Overview',
      'Password Management',
      'Student Login Access'
    ]);
  });

  it('switches to Student Login Access without navigating away from the workspace', () => {
    component.setActiveTab('student-login-access');

    expect(component.activeTab).toBe('student-login-access');
  });

  it('selects Student Login Access for a legacy workspace bookmark query', () => {
    queryParamGet.mockReturnValue('student-login-access');
    component.ngOnInit();

    expect(component.activeTab).toBe('student-login-access');
  });
});
