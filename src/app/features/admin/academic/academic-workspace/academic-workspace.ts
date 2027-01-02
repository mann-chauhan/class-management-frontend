import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { DashboardService } from '../../dashboard/services/dashboard.service';
import {
  AcademicStructureClass,
  AcademicStructureDashboardData,
  AcademicStructureSection,
  AcademicStructureSubject
} from '../../dashboard/models/dashboard.model';
import { SchoolComponent } from '../schools/school';
import { School } from '../schools/school.model';
import { SchoolService } from '../schools/services/school.service';
import { AcademicYearsComponent } from '../academic-years/academic-years';
import { ClassesComponent } from '../classes/classes';
import { SubjectsComponent } from '../subjects/subjects';
import { PasswordManagementComponent } from '../password-management/password-management';
import { BranchComponent } from '../branches/branch';
import { BoardMediumComponent } from '../board-media/board-medium';
import { StudentLoginAccessManagementComponent } from '../../students/student-login-access-management/student-login-access-management';

type AcademicTab =
  | 'overview'
  | 'academic-years'
  | 'schools'
  | 'branches'
  | 'board-medium'
  | 'classes'
  | 'subjects'
  | 'password-management'
  | 'student-login-access';

interface AcademicNavigationTab {
  id: AcademicTab;
  label: string;
  icon: string;
}

@Component({
  selector: 'app-academic-workspace',
  standalone: true,
  imports: [
    CommonModule,
    AcademicYearsComponent,
    SchoolComponent,
    ClassesComponent,
    SubjectsComponent,
    PasswordManagementComponent,
    BranchComponent,
    BoardMediumComponent,
    StudentLoginAccessManagementComponent
  ],
  templateUrl: './academic-workspace.html',
  styleUrl: './academic-workspace.scss'
})
export class AcademicWorkspaceComponent implements OnInit {
  private readonly dashboardService = inject(DashboardService);
  private readonly schoolService = inject(SchoolService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly route = inject(ActivatedRoute);

  readonly managementTabs: AcademicNavigationTab[] = [
    { id: 'overview', label: 'Academic Overview', icon: 'dashboard' },
    { id: 'academic-years', label: 'Academic Years', icon: 'calendar-check' },
    { id: 'schools', label: 'Schools', icon: 'school' },
    { id: 'branches', label: 'Branches', icon: 'bank' },
    { id: 'board-medium', label: 'Board / Medium', icon: 'book-open' },
    { id: 'classes', label: 'Classes', icon: 'graduation-cap' },
    { id: 'subjects', label: 'Subjects', icon: 'notebook' }
  ];

  readonly securityTabs: AcademicNavigationTab[] = [
    { id: 'password-management', label: 'Password Management', icon: 'shield-check' },
    { id: 'student-login-access', label: 'Student Login Access', icon: 'shield-user' }
  ];

  readonly classPreviewLimit = 6;
  readonly detailPreviewLimit = 5;
  readonly schoolPreviewLimit = 6;

  activeTab: AcademicTab = 'overview';
  academicData: AcademicStructureDashboardData | null = null;
  schools: School[] = [];
  schoolPreview: School[] = [];
  schoolTotalElements: number | null = null;
  loading = false;
  schoolsLoading = false;
  schoolsLoaded = false;
  errorMessage = '';
  schoolsError = '';
  expandedClasses = false;
  readonly expandedSections = new Set<number>();
  readonly expandedSubjects = new Set<number>();

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.get('tab') === 'student-login-access') {
      this.activeTab = 'student-login-access';
    }
    this.loadOverview();
  }

  setActiveTab(tab: AcademicTab): void {
    this.activeTab = tab;
  }

  get classes(): AcademicStructureClass[] {
    return this.academicData?.classes ?? [];
  }

  get visibleClasses(): AcademicStructureClass[] {
    return this.expandedClasses ? this.classes : this.classes.slice(0, this.classPreviewLimit);
  }

  get hiddenClassCount(): number {
    return Math.max(0, this.classes.length - this.classPreviewLimit);
  }

  get hasSchools(): boolean {
    return this.schoolPreview.length > 0;
  }

  get schoolCountLabel(): string {
    if (this.schoolTotalElements === null) return '—';
    return String(this.schoolTotalElements);
  }

  get schoolPreviewLabel(): string {
    if (this.schoolTotalElements === null) return '';
    const shown = Math.min(this.schoolPreview.length, this.schoolTotalElements);
    return `Showing ${shown} of ${this.schoolTotalElements} schools`;
  }

  visibleSections(classItem: AcademicStructureClass): AcademicStructureSection[] {
    return this.expandedSections.has(classItem.id)
      ? classItem.sections
      : classItem.sections.slice(0, this.detailPreviewLimit);
  }

  visibleSubjects(classItem: AcademicStructureClass): AcademicStructureSubject[] {
    return this.expandedSubjects.has(classItem.id)
      ? classItem.subjects
      : classItem.subjects.slice(0, this.detailPreviewLimit);
  }

  hiddenSections(classItem: AcademicStructureClass): number {
    return Math.max(0, classItem.sections.length - this.detailPreviewLimit);
  }

  hiddenSubjects(classItem: AcademicStructureClass): number {
    return Math.max(0, classItem.subjects.length - this.detailPreviewLimit);
  }

  toggleSections(classId: number): void {
    this.toggleSetValue(this.expandedSections, classId);
  }

  toggleSubjects(classId: number): void {
    this.toggleSetValue(this.expandedSubjects, classId);
  }

  retrySchools(): void {
    this.loadSchools();
  }

  private toggleSetValue(values: Set<number>, id: number): void {
    if (values.has(id)) values.delete(id);
    else values.add(id);
  }

  private loadOverview(): void {
    this.loading = true;
    this.errorMessage = '';
    this.dashboardService.getAcademicStructureDashboard().subscribe({
      next: response => {
        this.academicData = response.data;
        this.loadSchools();
      },
      error: error => {
        console.error('Failed to load academic structure:', error);
        this.errorMessage = error?.error?.message || 'Failed to load academic overview.';
        this.loading = false;
        this.cdr.markForCheck();
      }
    });
  }

  private loadSchools(): void {
    this.schoolsLoading = true;
    this.schoolsLoaded = false;
    this.schoolsError = '';
    this.schoolService.getAll(0, 50).subscribe({
      next: response => {
        const page = response.data;
        this.schools = page.content ?? [];
        this.schoolPreview = this.schools.slice(0, this.schoolPreviewLimit);
        this.schoolTotalElements = Number.isFinite(page.totalElements)
          ? Math.max(0, page.totalElements)
          : null;
        this.schoolsLoading = false;
        this.schoolsLoaded = true;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: error => {
        console.error('Failed to load schools:', error);
        this.schools = [];
        this.schoolPreview = [];
        this.schoolTotalElements = null;
        this.schoolsError = error?.error?.message || 'Schools could not be loaded.';
        this.schoolsLoading = false;
        this.schoolsLoaded = true;
        this.loading = false;
        this.cdr.markForCheck();
      }
    });
  }
}
