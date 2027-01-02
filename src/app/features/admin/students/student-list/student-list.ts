import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  OnDestroy,
  inject,
  HostListener,
  ViewChild
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { ActivatedRoute, NavigationStart, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { finalize } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { StudentImportComponent } from '../student-import/student-import';
import { ConfirmationDialogComponent } from '../../../../shared/components/confirmation-dialog/confirmation-dialog.component';

import {
  DataTableComponent,
  TableColumn,
  TableAction
} from '../../../../shared/components/data-table/data-table.component';

import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { SearchInputComponent } from '../../../../shared/components/search-input/search-input.component';
import { StudentQuickViewComponent } from '../../../../shared/components/student-quick-view/student-quick-view.component';

import { Student } from '../models/student.model';
import {
  BulkUpdateStudentRequest,
  BulkDeleteStudentsResponse,
  StudentService,
  StudentExportCustomFilters,
  StudentCredentialExportRequest,
  StudentCredentialExportColumn,
  StudentCredentialExportScope
} from '../services/student.service';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import {
  PartialFeedbackInput,
  getPartialFeedbackStatus
} from '../../../../core/models/action-feedback.model';
import { InlineFeedbackComponent } from '../../../../shared/components/inline-feedback/inline-feedback.component';

import { AcademicYearService } from '../../academic/academic-years/services/academic-year.service';
import { AcademicYear } from '../../academic/academic-years/academic-year.model';

import { ClassService } from '../../academic/classes/class.service';
import { AcademicClass } from '../../academic/classes/class.model';

import { SectionService } from '../../academic/classes/section.service';
import { Section } from '../../academic/classes/section.model';

import { School } from '../../academic/schools/school.model';
import { SchoolService } from '../../academic/schools/services/school.service';

import { Branch } from '../../academic/branches/branch.model';
import { BranchService } from '../../academic/branches/services/branch.service';

import { BoardMedium } from '../../academic/board-media/board-medium.model';
import { BoardMediumService } from '../../academic/board-media/services/board-medium.service';

import { StudentForm } from '../student-form/student-form';
import { StudentLoginAccessService } from '../student-login-access/services/student-login-access.service';
import { TokenService } from '../../../../core/auth/token.service';
import {
  ListNavigationContextService,
  ListNavigationRestore
} from '../../../../core/services/list-navigation-context.service';
import {
  StudentExportColumnGroup,
  StudentExportDialogComponent
} from './student-export-dialog';

import {
  FormsModule,
  ReactiveFormsModule
} from '@angular/forms';

interface StudentListRow extends Student {
  enrollmentNumber: string;
  schoolName: string | null;
  originalFee: number;
  discountAmount: number;
  payableAmount: number;
  paidAmount: number;
  remainingAmount: number;
  feeStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

  attendancePercentage: number;
  revealedSecretCode?: string;
  secretCodeLoading?: boolean;
  credentialStatusLabel?: string;
}

interface AdminStudentListNavigationState {
  search: string;
  page: number;
  size: number;
  sortBy: string | null;
  sortDirection: 'asc' | 'desc' | null;
  selectedAcademicYearId: number | null;
  selectedClassId: number | null;
  selectedSectionId: number | null;
  viewMode: 'table' | 'cards';
  visibleColumnKeys: string[];
}

function isAdminStudentListNavigationState(value: unknown): value is AdminStudentListNavigationState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<AdminStudentListNavigationState>;
  const validId = (id: unknown): boolean => id === null ||
    (typeof id === 'number' && Number.isSafeInteger(id) && id > 0);
  return typeof state.search === 'string' &&
    Number.isSafeInteger(state.page) && (state.page ?? -1) >= 0 &&
    Number.isSafeInteger(state.size) && (state.size ?? 0) > 0 && (state.size ?? 501) <= 500 &&
    (state.sortBy === null || typeof state.sortBy === 'string') &&
    (state.sortDirection === null || state.sortDirection === 'asc' || state.sortDirection === 'desc') &&
    validId(state.selectedAcademicYearId) && validId(state.selectedClassId) &&
    validId(state.selectedSectionId) &&
    (state.viewMode === 'table' || state.viewMode === 'cards') &&
    Array.isArray(state.visibleColumnKeys) && state.visibleColumnKeys.every(key => typeof key === 'string');
}

type BulkValidationResult =
  | { kind: 'complete' }
  | { kind: 'partial'; partial: PartialFeedbackInput }
  | { kind: 'invalid' };

@Component({
  selector: 'app-student-list',
  standalone: true,
imports: [
  CommonModule,
    A11yModule,
  FormsModule,
  DataTableComponent,
  PaginationComponent,
  SearchInputComponent,
  ConfirmationDialogComponent,
  StudentQuickViewComponent,
  StudentForm,
  StudentImportComponent,
  InlineFeedbackComponent,
  StudentExportDialogComponent
],
  templateUrl: './student-list.html',
  styleUrl: './student-list.scss'
})
export class StudentList implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);

  readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly studentService = inject(StudentService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly academicYearService = inject(AcademicYearService);
  private readonly classService = inject(ClassService);
  private readonly sectionService = inject(SectionService);
  private readonly schoolService = inject(SchoolService);
  private readonly branchService = inject(BranchService);
  private readonly boardMediumService = inject(BoardMediumService);
  private readonly feedbackService = inject(ActionFeedbackService);
  private readonly loginAccessService = inject(StudentLoginAccessService);
  private readonly tokenService = inject(TokenService);
  private readonly listNavigationContext = inject(ListNavigationContextService);
  private readonly revealTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly pendingRevealRequests = new Map<number, Subscription>();
  private revealGeneration = 0;
  private navigationSubscription?: Subscription;
  private studentListRequestId = 0;
  private confirmedStatusRevision = 0;
  private readonly confirmedStatusOverrides = new Map<
    number,
    { isActive: boolean; revision: number }
  >();
  private readonly lifecycleVerificationIds = new Set<number>();
  private pendingNavigationRestore: ListNavigationRestore<AdminStudentListNavigationState> | null = null;

  editStudentId: number | null = null;
  editPopupOpen = false;
  addPopupOpen = false;
  importPopupOpen = false;

  bulkEditOpen = false;
bulkEditStep: 'edit' | 'preview' = 'edit';

bulkUpdating = false;

bulkSelectedFields = new Set<string>();

bulkGender: 'Male' | 'Female' | null = null;
bulkIsActive: boolean | null = null;

bulkSchoolId: number | null = null;
bulkBranchId: number | null = null;
bulkBoardMediumId: number | null = null;

bulkAcademicYearId: number | null = null;
bulkClassId: number | null = null;
bulkSectionId: number | null = null;

bulkFilteredClasses: AcademicClass[] = [];
bulkSections: Section[] = [];

schools: School[] = [];
branches: Branch[] = [];
boardMedia: BoardMedium[] = [];


bulkEditableFields = [
  {
    key: 'gender',
    label: 'Gender'
  },
  {
    key: 'isActive',
    label: 'Status'
  },
  {
    key: 'schoolId',
    label: 'School'
  },
  {
    key: 'branchId',
    label: 'Branch'
  },
  {
    key: 'boardMediumId',
    label: 'Board Medium'
  },
  {
    key: 'academicYearId',
    label: 'Academic Year'
  },
  {
    key: 'classId',
    label: 'Class'
  },
  {
    key: 'sectionId',
    label: 'Section'
  }
];

  students: StudentListRow[] = [];

  selectedStudentIds: number[] = [];
  bulkSelectionMode = false;

  bulkDeleteOpen = false;
  bulkDeleteSubmitting = false;
  bulkDeleteConfirmationText = '';
  bulkDeleteError = '';
  pendingBulkDeleteIds: number[] = [];
  bulkEditError = '';

  bulkFeedbackMessage = '';
  bulkFeedbackPartial?: PartialFeedbackInput;

  loading = false;
  errorMessage = '';
  lifecycleVerificationRequired = false;
  importSuccessMessage = '';

  search = '';

  // =========================================================
  // VIEW
  // =========================================================

  viewMode: 'table' | 'cards' = 'table';
  private viewModeManuallySelected = false;

  @ViewChild(StudentExportDialogComponent) private exportDialog?: StudentExportDialogComponent;
  @ViewChild('exportPasswordDialog') private exportPasswordDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('exportTrigger') private exportTrigger?: ElementRef<HTMLButtonElement>;
  exportDialogOpen = false;
  exporting = false;
  exportErrorMessage = '';
  exportScope: StudentCredentialExportScope = 'FILTERED';
  exportCustomFilters: StudentExportCustomFilters = {};
  exportStatusFilter: 'ALL' | 'ACTIVE' | 'INACTIVE' = 'ALL';
  exportSecretCodeConfirmed = false;
  exportPassword = '';
  exportPasswordError = '';
  exportPasswordBusy = false;
  private pendingSensitiveExport: StudentCredentialExportRequest | null = null;
  readonly exportColumnOptions: { key: StudentCredentialExportColumn; label: string; standard: boolean }[] = [
    { key: 'STUDENT_NAME', label: 'Name', standard: true },
    { key: 'ROLL_NUMBER', label: 'Roll Number', standard: true },
    { key: 'SCHOOL', label: 'School', standard: true },
    { key: 'ACADEMIC_YEAR', label: 'Academic Year', standard: true },
    { key: 'CLASS', label: 'Class', standard: true },
    { key: 'SECTION', label: 'Section', standard: true },
    { key: 'STATUS', label: 'Student Status', standard: true },
    { key: 'EMAIL', label: 'Email', standard: true },
    { key: 'PHONE', label: 'Phone', standard: true },
    { key: 'ALTERNATE_PHONE', label: 'Alternative Phone', standard: true },
    { key: 'ADDRESS', label: 'Address', standard: true },
    { key: 'ORIGINAL_FEE', label: 'Original Fee', standard: true },
    { key: 'DISCOUNT_AMOUNT', label: 'Discount', standard: true },
    { key: 'PAYABLE_AMOUNT', label: 'Payable', standard: true },
    { key: 'PAID_AMOUNT', label: 'Paid', standard: true },
    { key: 'REMAINING_AMOUNT', label: 'Remaining', standard: true },
    { key: 'FEE_STATUS', label: 'Fee Status', standard: true },
    { key: 'ATTENDANCE_PERCENTAGE', label: 'Attendance %', standard: true },
    { key: 'INSTITUTION_CODE', label: 'Institution Code', standard: true },
    { key: 'LOGIN_METHOD', label: 'Login Method', standard: true },
    { key: 'CREDENTIAL_STATUS', label: 'Credential Status', standard: true },
    { key: 'SECRET_CODE', label: 'Secret Code', standard: false }
  ];
  readonly exportColumnGroups: StudentExportColumnGroup[] = [
    {
      label: 'Student information',
      columns: this.exportColumnOptions.filter(option =>
        ['STUDENT_NAME', 'ROLL_NUMBER', 'SCHOOL', 'STATUS'].includes(option.key))
    },
    {
      label: 'Academic information',
      columns: this.exportColumnOptions.filter(option =>
        ['ACADEMIC_YEAR', 'CLASS', 'SECTION', 'ATTENDANCE_PERCENTAGE'].includes(option.key))
    },
    {
      label: 'Contact information',
      columns: this.exportColumnOptions.filter(option =>
        ['EMAIL', 'PHONE', 'ALTERNATE_PHONE', 'ADDRESS'].includes(option.key))
    },
    {
      label: 'Fee information',
      columns: this.exportColumnOptions.filter(option =>
        ['ORIGINAL_FEE', 'DISCOUNT_AMOUNT', 'PAYABLE_AMOUNT', 'PAID_AMOUNT', 'REMAINING_AMOUNT', 'FEE_STATUS'].includes(option.key))
    },
    {
      label: 'Login credentials',
      columns: this.exportColumnOptions.filter(option =>
        ['INSTITUTION_CODE', 'LOGIN_METHOD', 'CREDENTIAL_STATUS', 'SECRET_CODE'].includes(option.key))
    }
  ];
  exportSelectedColumns: StudentCredentialExportColumn[] = [
    'STUDENT_NAME', 'ROLL_NUMBER', 'SCHOOL', 'ACADEMIC_YEAR', 'CLASS', 'SECTION', 'STATUS',
    'EMAIL', 'PHONE', 'ALTERNATE_PHONE', 'ADDRESS', 'ORIGINAL_FEE', 'DISCOUNT_AMOUNT',
    'PAYABLE_AMOUNT', 'PAID_AMOUNT', 'REMAINING_AMOUNT', 'FEE_STATUS', 'ATTENDANCE_PERCENTAGE'
  ];

  // =========================================================
  // FILTERS
  // =========================================================

  academicYears: AcademicYear[] = [];
  classes: AcademicClass[] = [];
  sections: Section[] = [];

  selectedAcademicYearId: number | null = null;
  selectedClassId: number | null = null;
  selectedSectionId: number | null = null;

  // =========================================================
  // PAGINATION
  // =========================================================

  page = 0;
  size = 50;
  totalElements = 0;
  sortBy: string | null = null;
  sortDirection: 'asc' | 'desc' | null = null;

  // =========================================================
  // CONFIRMATION DIALOG
  // =========================================================

  showConfirmationDialog = false;

  confirmationTitle = '';
  confirmationMessage = '';
  confirmationConfirmLabel = 'Confirm';
  confirmationCancelLabel = 'Cancel';
  confirmationSubmitting = false;

  pendingStudentId: number | null = null;
  pendingAction: 'status' | 'delete' | 'notice' | null = null;
  pendingNewStatus: boolean | null = null;
  confirmationTone: 'primary' | 'success' | 'warning' | 'danger' = 'danger';

  // =========================================================
  // STUDENT QUICK VIEW
  // =========================================================

  quickViewStudentId: number | null = null;

  // =========================================================
  // TABLE COLUMNS
  // =========================================================

  columns: TableColumn[] = [
    {
      key: 'studentName',
      label: 'Name',
      width: '240px',
      type: 'student-name',
      sortable: true,
      value: (row: StudentListRow) => row.name
    },
    {
      key: 'rollNumber',
      label: 'Roll No.',
      width: '120px',
      sortable: true
    },
    {
      key: 'secretCode',
      label: 'Secret Code',
      width: '190px',
      type: 'secret-code'
    },
    {
      key: 'schoolName',
      label: 'School',
      width: '180px',
      type: 'text',
      sortable: true
    },
    {
      key: 'academicYearName',
      label: 'Academic Year',
      width: '150px',
      sortable: true
    },
    {
      key: 'className',
      label: 'Class',
      width: '120px',
      sortable: true
    },
    {
      key: 'sectionName',
      label: 'Section',
      width: '120px',
      sortable: true
    },
    {
      key: 'gender',
      label: 'Gender',
      width: '110px',
      sortable: true
    },
    {
      key: 'boardMediumName',
      label: 'Board-Medium',
      width: '160px',
      sortable: true
    },
    {
      key: 'branchName',
      label: 'Branch',
      width: '140px',
      sortable: true
    },
    {
      key: 'isActive',
      label: 'Status',
      width: '110px',
      type: 'status',
      sortable: true
    },
    {
      key: 'email',
      label: 'Email',
      width: '220px',
      sortable: true
    },
    {
      key: 'phone',
      label: 'Phone',
      width: '140px',
      sortable: true
    },
    {
      key: 'alternatePhone',
      label: 'Alternative Phone',
      width: '160px',
      sortable: true,
      value: (row: StudentListRow) => row.alternatePhone || '—'
    },
    {
      key: 'address',
      label: 'Address',
      width: '240px',
      sortable: true,
      value: (row: StudentListRow) => row.address || '—'
    },
    {
      key: 'originalFee',
      label: 'Original Fee (₹)',
      width: '140px',
      align: 'right',
      sortable: true,
      value: (row: StudentListRow) =>
        this.formatCurrency(row.originalFee)
    },
    {
      key: 'discountAmount',
      label: 'Discount (₹)',
      width: '130px',
      align: 'right',
      sortable: true,
      value: (row: StudentListRow) =>
        this.formatCurrency(row.discountAmount)
    },
    {
      key: 'payableAmount',
      label: 'Payable (₹)',
      width: '130px',
      align: 'right',
      sortable: true,
      value: (row: StudentListRow) =>
        this.formatCurrency(row.paidAmount)
    },
    {
      key: 'remainingAmount',
      label: 'Remaining (₹)',
      width: '140px',
      align: 'right',
      value: (row: StudentListRow) =>
        this.formatCurrency(row.remainingAmount)
    },
    {
      key: 'feeStatus',
      label: 'Fee Status',
      width: '140px',
      type: 'fee-status'
    },
    {
      key: 'attendancePercentage',
      label: 'Attendance %',
      width: '130px',
      align: 'right',
      value: (row: StudentListRow) =>
        `${row.attendancePercentage}%`
    },
  ];

  // =========================================================
  // COLUMN CUSTOMIZATION
  // =========================================================

  visibleColumnKeys: string[] = [
    'studentName',
    'rollNumber',
    'secretCode',
    'schoolName',
    'academicYearName',
    'className',
    'sectionName',
    'gender',
    'boardMediumName',
    'branchName',
    'isActive',
    'email',
    'phone',
    'alternatePhone',
    'address',
    'originalFee',
    'discountAmount',
    'payableAmount',
    'paidAmount',
    'remainingAmount',
    'feeStatus',
    'attendancePercentage'
  ];

  columnMenuOpen = false;

  get visibleColumns(): TableColumn[] {
    return this.columns.filter(column =>
      this.visibleColumnKeys.includes(column.key)
    );
  }

  isColumnVisible(key: string): boolean {
    return this.visibleColumnKeys.includes(key);
  }

  toggleColumn(key: string): void {
    // Name must always remain visible.
    if (key === 'studentName') {
      return;
    }

    if (this.visibleColumnKeys.includes(key)) {
      this.visibleColumnKeys =
        this.visibleColumnKeys.filter(item => item !== key);
    } else {
      this.visibleColumnKeys = [
        ...this.visibleColumnKeys,
        key
      ];
    }
  }

  toggleColumnMenu(): void {
    this.columnMenuOpen = !this.columnMenuOpen;
  }

  closeColumnMenu(): void {
    this.columnMenuOpen = false;
  }

  resetColumns(): void {
    this.visibleColumnKeys = this.columns.map(
      column => column.key
    );
  }

  // =========================================================
  // ACTIONS
  // =========================================================

  readonly getStudentActions = (student: StudentListRow): TableAction[] => [
    { label: 'View Student', type: 'view', iconSymbol: 'eye' },
    { label: 'Edit Student', type: 'edit', iconSymbol: 'pencil', tone: 'primary' },
    student.isActive
      ? { label: 'Deactivate Student', type: 'status', iconSymbol: 'user-minus', tone: 'warning' }
      : { label: 'Activate Student', type: 'status', iconSymbol: 'user-check', tone: 'success' },
    { label: 'Delete Student', type: 'delete', iconSymbol: 'trash', tone: 'danger', danger: true }
  ];

  // =========================================================
  // INIT
  // =========================================================

  ngOnInit(): void {
    this.applyResponsiveViewDefault();
    const navigationRestore = this.listNavigationContext.restoreForReturn(
      'admin-students',
      isAdminStudentListNavigationState
    );
    if (navigationRestore) {
      const state = navigationRestore.state;
      this.search = state.search;
      this.page = state.page;
      this.size = state.size;
      this.sortBy = state.sortBy;
      this.sortDirection = state.sortDirection;
      this.selectedAcademicYearId = state.selectedAcademicYearId;
      this.selectedClassId = state.selectedClassId;
      this.selectedSectionId = state.selectedSectionId;
      this.viewMode = state.viewMode;
      this.viewModeManuallySelected = true;
      const availableColumnKeys = new Set(this.columns.map(column => column.key));
      this.visibleColumnKeys = state.visibleColumnKeys.filter(key => availableColumnKeys.has(key));
      if (this.visibleColumnKeys.length === 0) {
        this.visibleColumnKeys = this.columns.map(column => column.key);
      }
      this.pendingNavigationRestore = navigationRestore;
    }
    this.navigationSubscription = this.router.events?.subscribe(event => {
      if (event instanceof NavigationStart) {
        this.clearRevealedCodes();
      }
    });
    this.loadAcademicYears();
    this.loadClasses();
    this.loadStudents();

    this.route.queryParams.subscribe(params => {
      if (params['created'] === 'true') {
        this.page = 0;
        this.loadStudents();

        this.router.navigate([], {
          queryParams: {},
          replaceUrl: true
        });
      }
    });
  }

  ngOnDestroy(): void {
    this.exportDialogOpen = false;
    this.exportDialog?.close();
    this.pendingSensitiveExport = null;
    this.exportPassword = '';
    this.exportPasswordError = '';
    this.exportPasswordBusy = false;
    this.exportPasswordDialog?.nativeElement.close();
    this.clearRevealedCodes();
    this.navigationSubscription?.unsubscribe();
  }

  onSecretCodeCellAction(event: { action: 'reveal' | 'hide' | 'copy'; row: StudentListRow }): void {
    const row = event?.row;
    if (!row || row.credentialStatus !== 'ACTIVE') return;
    if (event.action === 'hide') {
      this.hideSecretCode(row);
    } else if (event.action === 'copy') {
      void this.copySecretCode(row);
    } else {
      this.revealSecretCode(row);
    }
  }

  private revealSecretCode(row: StudentListRow): void {
    if (row.secretCodeLoading || row.revealedSecretCode) return;
    const generation = this.revealGeneration;
    this.updateSecretCodeState(row.id, { secretCodeLoading: true });
    const request = this.loginAccessService.revealSecretCode(row.id).subscribe({
      next: response => {
        this.pendingRevealRequests.delete(row.id);
        if (generation !== this.revealGeneration || !this.students.some(student => student.id === row.id)) return;
        if (!/^\d{6}$/.test(response?.secretCode ?? '')) {
          this.updateSecretCodeState(row.id, { secretCodeLoading: false });
          this.feedbackService.show({ kind: 'error', message: 'Secret Code could not be verified.' });
          return;
        }
        const expiresAt = this.tokenService.getPayload()?.exp;
        const sessionRemainingMs = typeof expiresAt === 'number'
          ? expiresAt * 1000 - Date.now()
          : 30_000;
        if (sessionRemainingMs <= 0) {
          this.updateSecretCodeState(row.id, { secretCodeLoading: false });
          return;
        }
        this.updateSecretCodeState(row.id, {
          secretCodeLoading: false,
          revealedSecretCode: response.secretCode
        });
        const timer = setTimeout(() => this.hideSecretCode(row), Math.min(30_000, sessionRemainingMs));
        this.revealTimers.set(row.id, timer);
      },
      error: () => {
        this.pendingRevealRequests.delete(row.id);
        if (generation !== this.revealGeneration || !this.students.some(student => student.id === row.id)) return;
        this.updateSecretCodeState(row.id, { secretCodeLoading: false });
        this.feedbackService.show({ kind: 'error', message: 'Unable to reveal this Secret Code.' });
      }
    });
    if (!request.closed) this.pendingRevealRequests.set(row.id, request);
  }

  private hideSecretCode(row: Pick<StudentListRow, 'id'>): void {
    const request = this.pendingRevealRequests.get(row.id);
    request?.unsubscribe();
    this.pendingRevealRequests.delete(row.id);
    const timer = this.revealTimers.get(row.id);
    if (timer) clearTimeout(timer);
    this.revealTimers.delete(row.id);
    this.updateSecretCodeState(row.id, {
      revealedSecretCode: undefined,
      secretCodeLoading: false
    });
  }

  private clearRevealedCodes(): void {
    this.revealGeneration++;
    for (const request of this.pendingRevealRequests.values()) request.unsubscribe();
    this.pendingRevealRequests.clear();
    for (const timer of this.revealTimers.values()) clearTimeout(timer);
    this.revealTimers.clear();
    this.students = this.students.map(row => ({
      ...row,
      revealedSecretCode: undefined,
      secretCodeLoading: false
    }));
    this.cdr.markForCheck();
  }

  private updateSecretCodeState(
    studentId: number,
    changes: Partial<Pick<StudentListRow, 'revealedSecretCode' | 'secretCodeLoading'>>
  ): void {
    this.students = this.students.map(row => row.id === studentId
      ? { ...row, ...changes }
      : row);
    this.cdr.markForCheck();
  }

  @HostListener('document:visibilitychange')
  clearCodesWhenSessionExpires(): void {
    if (document.visibilityState === 'visible' && !this.tokenService.hasToken()) {
      this.clearRevealedCodes();
    }
  }

  private async copySecretCode(row: StudentListRow): Promise<void> {
    if (!row.revealedSecretCode || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(row.revealedSecretCode);
      this.feedbackService.show({ kind: 'success', message: 'Secret Code copied.' });
      this.cdr.markForCheck();
    } catch {
      this.feedbackService.show({ kind: 'error', message: 'Unable to copy the Secret Code.' });
      this.cdr.markForCheck();
    }
  }

  // =========================================================
  // LOAD ACADEMIC YEARS
  // =========================================================

  loadAcademicYears(): void {
    this.academicYearService
      .getAll()
      .subscribe({
        next: (response) => {
          this.academicYears = response.data.content;
        },

        error: (error) => {
          console.error(
            'Failed to load academic years:'
          );

          this.academicYears = [];
        }
      });
  }

  // =========================================================
  // LOAD CLASSES
  // =========================================================

  loadClasses(): void {
    this.classService
      .getClasses()
      .subscribe({
        next: (response) => {
          this.classes = response.data;
        },

        error: (error) => {
          console.error(
            'Failed to load classes:'
          );

          this.classes = [];
        }
      });
  }

  // =========================================================
  // LOAD SECTIONS
  // =========================================================

  loadSections(): void {
    this.sections = [];
    this.selectedSectionId = null;

    if (this.selectedClassId === null) {
      return;
    }

    this.sectionService
      .getSections(this.selectedClassId)
      .subscribe({
        next: (response) => {
          this.sections = response.data;
        },

        error: (error) => {
          console.error(
            'Failed to load sections:'
          );

          this.sections = [];
        }
      });
  }

  // =========================================================
  // LOAD STUDENTS
  // =========================================================

  loadStudents(afterConfirmedDeletion = false): void {
    const requestId = ++this.studentListRequestId;
    const statusRevisionAtRequest = this.confirmedStatusRevision;
    this.clearRevealedCodes();
    this.loading = true;
    this.errorMessage = '';

    this.cdr.detectChanges();

    this.studentService
      .getStudents(
        this.page,
        this.size,
        this.search,
        this.selectedAcademicYearId ?? undefined,
        this.selectedClassId ?? undefined,
        this.selectedSectionId ?? undefined,
        this.sortBy,
        this.sortDirection,
        undefined,
        true
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (requestId !== this.studentListRequestId) {
            return;
          }

          if (response?.success !== true || !response.data) {
            this.loading = false;
            this.errorMessage = afterConfirmedDeletion
              ? 'Student deleted successfully, but the student list could not be refreshed. Reload the list to verify the current records.'
              : this.lifecycleVerificationRequired
                ? 'The latest student status could not be verified. Reload the list before trying another lifecycle action.'
                : response?.message || 'Failed to load students. Please try again.';
            this.cdr.detectChanges();
            return;
          }

          const pageStudents = response.data.content ?? [];
          const totalElements = Number(response.data.totalElements ?? 0);
          const lastAvailablePage = Math.max(Math.ceil(totalElements / this.size) - 1, 0);
          if (this.page > lastAvailablePage) {
            this.page = lastAvailablePage;
            this.loadStudents();
            return;
          }

          this.totalElements = totalElements;
          this.students = pageStudents.map(student => ({
            ...student,
            isActive: this.statusForListResponse(student.id, student.isActive, statusRevisionAtRequest),
            revealedSecretCode: undefined,
            secretCodeLoading: false,
            enrollmentNumber: '',
            originalFee: Number(student.originalFee ?? 0),
            discountAmount: Number(student.discountAmount ?? 0),
            payableAmount: Number(student.payableAmount ?? 0),
            paidAmount: Number(student.paidAmount ?? 0),
            paymentDiscountAmount: Number(student.paymentDiscountAmount ?? 0),
            remainingAmount: Number(student.remainingAmount ?? 0),
            feeStatus: student.feeStatus ?? 'UNPAID',
            attendancePercentage: Number(student.attendancePercentage ?? 0),
            credentialStatusLabel: this.credentialStatusLabel(student)
          }));
          for (const [studentId, override] of this.confirmedStatusOverrides) {
            if (override.revision <= statusRevisionAtRequest) {
              this.confirmedStatusOverrides.delete(studentId);
            }
          }
          this.lifecycleVerificationIds.clear();
          this.lifecycleVerificationRequired = false;
          this.loading = false;
          this.cdr.detectChanges();
          this.restoreListNavigationPresentation();
        },

        error: (error) => {
          if (requestId !== this.studentListRequestId) {
            return;
          }

          console.error(
            'Failed to load students:'
          );

          this.students = [];
          this.totalElements = 0;

          this.errorMessage = afterConfirmedDeletion
            ? 'Student deleted successfully, but the student list could not be refreshed. Reload the list to verify the current records.'
            : this.lifecycleVerificationRequired
              ? 'The latest student status could not be verified. Reload the list before trying another lifecycle action.'
              : 'Failed to load students. Please try again.';

          this.loading = false;

          this.cdr.detectChanges();
          this.restoreListNavigationPresentation();
        }
      });
  }

  private statusForListResponse(
    studentId: number,
    serverStatus: boolean,
    requestRevision: number
  ): boolean {
    const override = this.confirmedStatusOverrides.get(studentId);
    return override && override.revision > requestRevision
      ? override.isActive
      : serverStatus;
  }

  private credentialStatusLabel(student: Student): string {
    switch (student.credentialStatus) {
      case 'ACTIVE': return 'Active';
      case 'REVOKED': return 'Revoked';
      case 'UNAVAILABLE': return 'Unavailable';
      case 'LEGACY_REQUIRES_REPROVISIONING': return 'Reprovisioning Required';
      case 'INELIGIBLE': return 'Unavailable';
      default: return 'Not Provisioned';
    }
  }

  // =========================================================
  // SEARCH
  // =========================================================

  onSearch(value: string): void {
    this.search = value;
    this.page = 0;

    this.loadStudents();
  }

  // =========================================================
  // ACADEMIC YEAR FILTER
  // =========================================================

  onAcademicYearChange(value: string): void {
    this.selectedAcademicYearId =
      value
        ? Number(value)
        : null;

    this.selectedClassId = null;
    this.selectedSectionId = null;

    this.sections = [];

    this.page = 0;

    this.loadStudents();
  }

  get filteredClasses(): AcademicClass[] {
    if (this.selectedAcademicYearId === null) {
      return this.classes;
    }

    return this.classes.filter(
      classItem =>
        classItem.academicYearId ===
        this.selectedAcademicYearId
    );
  }

  // =========================================================
  // CLASS FILTER
  // =========================================================

  onClassChange(value: string): void {
    this.selectedClassId =
      value
        ? Number(value)
        : null;

    this.selectedSectionId = null;
    this.sections = [];

    if (this.selectedClassId !== null) {
      this.loadSections();
    }

    this.page = 0;

    this.loadStudents();
  }

  // =========================================================
  // SECTION FILTER
  // =========================================================

  onSectionChange(value: string): void {
    this.selectedSectionId =
      value
        ? Number(value)
        : null;

    this.page = 0;

    this.loadStudents();
  }

  // =========================================================
  // CLEAR FILTERS
  // =========================================================

  clearFilters(): void {
    this.selectedAcademicYearId = null;
    this.selectedClassId = null;
    this.selectedSectionId = null;

    this.sections = [];

    this.page = 0;

    this.loadStudents();
  }

  get hasActiveFilters(): boolean {
    return (
      this.selectedAcademicYearId !== null ||
      this.selectedClassId !== null ||
      this.selectedSectionId !== null
    );
  }

  // =========================================================
  // PAGINATION
  // =========================================================

  onPageChange(page: number): void {
    this.page = page - 1;

    this.loadStudents();
  }

  onSortChange(event: {
    sortBy: string | null;
    sortDirection: 'asc' | 'desc' | null;
  }): void {
    this.sortBy = event.sortBy;
    this.sortDirection = event.sortDirection;
    this.page = 0;

    this.loadStudents();
  }

  onStudentSelectionChange(selectedIds: number[]): void {
    this.selectedStudentIds = [...new Set(selectedIds)];
}

get selectedStudentCount(): number {
  return this.selectedStudentIds.length;
}

get bulkDeleteExpectedPhrase(): string {
  return `DELETE ${this.pendingBulkDeleteIds.length} ELIGIBLE STUDENTS`;
}

get canConfirmBulkDelete(): boolean {
  return !this.bulkDeleteSubmitting &&
    this.bulkDeleteConfirmationText === this.bulkDeleteExpectedPhrase;
}

clearStudentSelection(): void {
  this.selectedStudentIds = [];
}

toggleBulkSelectionMode(): void {
  this.bulkSelectionMode = !this.bulkSelectionMode;

  if (!this.bulkSelectionMode) {
    this.clearStudentSelection();
  }
}

openBulkDelete(): void {
  if (!this.selectedStudentIds.length || this.bulkDeleteSubmitting) {
    return;
  }

  this.pendingBulkDeleteIds = [...this.selectedStudentIds];
  this.bulkDeleteConfirmationText = '';
  this.bulkDeleteError = '';
  this.clearBulkFeedback();
  this.bulkDeleteOpen = true;
}

closeBulkDelete(): void {
  if (this.bulkDeleteSubmitting) {
    return;
  }

  this.bulkDeleteOpen = false;
  this.bulkDeleteConfirmationText = '';
  this.bulkDeleteError = '';
  this.pendingBulkDeleteIds = [];
}

confirmBulkDelete(): void {
  if (!this.canConfirmBulkDelete || !this.pendingBulkDeleteIds.length) {
    return;
  }

  const studentIds = [...this.pendingBulkDeleteIds];
  this.bulkDeleteSubmitting = true;
  this.bulkDeleteError = '';

  this.studentService.bulkDeleteStudents({
    studentIds,
    deleteLinkedData: true
  }).pipe(
    finalize(() => {
      this.bulkDeleteSubmitting = false;
      this.cdr.detectChanges();
    })
  ).subscribe({
    next: response => {
      const result = response?.success !== true
        ? { kind: 'invalid' as const }
        : this.validateBulkDeleteResponse(response.data, studentIds);

      if (result.kind === 'complete') {
        const remainingTotal = Math.max(0, this.totalElements - studentIds.length);
        const lastPage = Math.max(0, Math.ceil(remainingTotal / this.size) - 1);

        this.page = Math.min(this.page, lastPage);
        this.closeCompletedBulkDelete();
        this.feedbackService.show({
          kind: 'success',
          message: `${studentIds.length} students deleted successfully.`
        });
        this.loadStudents();
        return;
      }

      if (result.kind === 'partial') {
        this.setBulkFeedback(
          'Some selected student deletions could not be confirmed. The list was refreshed.',
          result.partial
        );
        this.feedbackService.show({
          kind: 'warning',
          message: 'Some selected student deletions could not be confirmed.'
        });
        this.closeUnconfirmedBulkDelete();
        this.loadStudents();
        return;
      }

      this.setBulkFeedback(
        'The student deletion result could not be confirmed. The list was refreshed.'
      );
      this.feedbackService.show({
        kind: 'warning',
        message: 'The student deletion result could not be confirmed.'
      });
      this.closeUnconfirmedBulkDelete();
      this.loadStudents();
    },
    error: (error: unknown) => {
      this.bulkDeleteError = this.isFinancialHistoryDeletionError(error)
        ? 'One or more selected students have payment history. Their financial records are protected; remove them from this deletion selection.'
        : 'Failed to delete the selected students. Please try again.';
      this.cdr.detectChanges();
    }
  });
}

openBulkEdit(): void {
  if (!this.selectedStudentIds.length) {
    return;
  }

  this.bulkEditStep = 'edit';
  this.bulkEditOpen = true;
  this.bulkEditError = '';
  this.clearBulkFeedback();
  this.bulkSelectedFields.clear();

  this.resetBulkEditValues();
  this.loadBulkEditOptions();
}

private loadBulkEditOptions(): void {
  this.schoolService
    .getAll()
    .subscribe({
      next: response => {
        this.schools = response.data.content;
        this.cdr.detectChanges();
      },
      error: error => {
        console.error('Failed to load schools:', error);
        this.schools = [];
      }
    });

  this.branchService
    .getAll(0, 100, 'name,asc')
    .subscribe({
      next: response => {
        this.branches = (response.content ?? [])
          .filter((branch: Branch) => branch.isActive);
        this.cdr.detectChanges();
      },
      error: error => {
        console.error('Failed to load branches:', error);
        this.branches = [];
      }
    });

  this.boardMediumService
    .getAll(0, 100, 'name,asc')
    .subscribe({
      next: response => {
        this.boardMedia = (response.content ?? [])
          .filter((boardMedium: BoardMedium) => boardMedium.isActive);
        this.cdr.detectChanges();
      },
      error: error => {
        console.error('Failed to load board-media:', error);
        this.boardMedia = [];
      }
    });
}

closeBulkEdit(): void {
  if (this.bulkUpdating) {
    return;
  }

  this.bulkEditOpen = false;
  this.bulkEditStep = 'edit';
  this.bulkEditError = '';
}

toggleBulkField(field: string): void {
  if (this.bulkSelectedFields.has(field)) {
    this.bulkSelectedFields.delete(field);
  } else {
    this.bulkSelectedFields.add(field);
  }
}

isBulkFieldSelected(field: string): boolean {
  return this.bulkSelectedFields.has(field);
}

private resetBulkEditValues(): void {
  this.bulkGender = null;
  this.bulkIsActive = null;

  this.bulkSchoolId = null;
  this.bulkBranchId = null;
  this.bulkBoardMediumId = null;

  this.bulkAcademicYearId = null;
  this.bulkClassId = null;
  this.bulkSectionId = null;

  this.bulkFilteredClasses = [];
  this.bulkSections = [];
}

onBulkAcademicYearChange(): void {
  this.bulkClassId = null;
  this.bulkSectionId = null;

  this.bulkFilteredClasses = [];
  this.bulkSections = [];

  if (this.bulkAcademicYearId === null) {
    return;
  }

  this.bulkFilteredClasses = this.classes.filter(
    classroom =>
      Number(classroom.academicYearId) ===
      Number(this.bulkAcademicYearId)
  );
}

onBulkClassChange(): void {
  this.bulkSectionId = null;
  this.bulkSections = [];

  if (this.bulkClassId === null) {
    return;
  }

  this.sectionService
    .getSections(this.bulkClassId)
    .subscribe({
      next: response => {
        this.bulkSections = response.data;
        this.cdr.detectChanges();
      },
      error: error => {
        console.error(
          'Failed to load bulk edit sections:',
          error
        );

        this.bulkSections = [];
      }
    });
}

getBulkSchoolName(): string {
  return this.schools.find(
    school => school.id === this.bulkSchoolId
  )?.name ?? 'No School';
}

getBulkBranchName(): string {
  return this.branches.find(
    branch => branch.id === this.bulkBranchId
  )?.name ?? 'No Branch';
}

getBulkBoardMediumName(): string {
  return this.boardMedia.find(
    board => board.id === this.bulkBoardMediumId
  )?.name ?? 'No Board Medium';
}

getBulkAcademicYearName(): string {
  return this.academicYears.find(
    year => year.id === this.bulkAcademicYearId
  )?.name ?? '';
}

getBulkClassName(): string {
  return this.bulkFilteredClasses.find(
    classroom => classroom.id === this.bulkClassId
  )?.name ?? '';
}

getBulkSectionName(): string {
  return this.bulkSections.find(
    section => section.id === this.bulkSectionId
  )?.name ?? '';
}

previewBulkEdit(): void {
  if (!this.bulkSelectedFields.size) {
    this.errorMessage =
      'Select at least one field to update.';
    return;
  }

  const academicFields = [
    'academicYearId',
    'classId',
    'sectionId'
  ];

  const hasAcademicField = academicFields.some(
    field => this.bulkSelectedFields.has(field)
  );

  if (hasAcademicField) {
    const allAcademicFieldsSelected =
      academicFields.every(
        field => this.bulkSelectedFields.has(field)
      );

    if (!allAcademicFieldsSelected) {
      this.errorMessage =
        'Select Academic Year, Class and Section together.';
      return;
    }

    if (
      this.bulkAcademicYearId === null ||
      this.bulkClassId === null ||
      this.bulkSectionId === null
    ) {
      this.errorMessage =
        'Academic Year, Class and Section are required.';
      return;
    }
  }

  if (
    this.bulkSelectedFields.has('isActive') &&
    this.bulkIsActive === null
  ) {
    this.errorMessage = 'Status is required.';
    return;
  }

  this.errorMessage = '';
  this.bulkEditStep = 'preview';
}

saveBulkEdit(): void {
  if (this.bulkUpdating || !this.selectedStudentIds.length) {
    return;
  }

  const selectedFields = Array.from(this.bulkSelectedFields).filter(
    field => this.bulkEditableFields.some(
      editableField => editableField.key === field
    )
  );
  const request: BulkUpdateStudentRequest = {
    studentIds: [...this.selectedStudentIds],
    selectedFields
  };

  if (this.bulkSelectedFields.has('gender')) {
    request.gender = this.bulkGender;
  }
  if (
    this.bulkSelectedFields.has('isActive') &&
    this.bulkIsActive !== null
  ) {
    request.isActive = this.bulkIsActive;
  }
  if (this.bulkSelectedFields.has('schoolId')) {
    request.schoolId = this.bulkSchoolId;
  }
  if (this.bulkSelectedFields.has('branchId')) {
    request.branchId = this.bulkBranchId;
  }
  if (this.bulkSelectedFields.has('boardMediumId')) {
    request.boardMediumId = this.bulkBoardMediumId;
  }
  if (
    this.bulkSelectedFields.has('academicYearId') &&
    this.bulkAcademicYearId !== null
  ) {
    request.academicYearId = this.bulkAcademicYearId;
  }
  if (
    this.bulkSelectedFields.has('classId') &&
    this.bulkClassId !== null
  ) {
    request.classId = this.bulkClassId;
  }
  if (
    this.bulkSelectedFields.has('sectionId') &&
    this.bulkSectionId !== null
  ) {
    request.sectionId = this.bulkSectionId;
  }

  this.bulkUpdating = true;
  this.bulkEditError = '';

  this.studentService
    .bulkUpdateStudents(request)
    .pipe(
      finalize(() => {
        this.bulkUpdating = false;
        this.cdr.detectChanges();
      })
    )
    .subscribe({
      next: response => {
        const result = response?.success !== true
          ? { kind: 'invalid' as const }
          : this.validateBulkUpdateResponse(response.data, request.studentIds);

        if (result.kind === 'complete') {
          this.closeCompletedBulkEdit();
          this.feedbackService.show({
            kind: 'success',
            message: `${request.studentIds.length} students updated successfully.`
          });
          this.loadStudents();
          return;
        }

        if (result.kind === 'partial') {
          this.setBulkFeedback(
            'Some selected student updates could not be confirmed. The list was refreshed.',
            result.partial
          );
          this.feedbackService.show({
            kind: 'warning',
            message: 'Some selected student updates could not be confirmed.'
          });
          this.closeUnconfirmedBulkEdit();
          this.loadStudents();
          return;
        }

        this.setBulkFeedback(
          'The student update result could not be confirmed. The list was refreshed.'
        );
        this.feedbackService.show({
          kind: 'warning',
          message: 'The student update result could not be confirmed.'
        });
        this.closeUnconfirmedBulkEdit();
        this.loadStudents();
      },
      error: () => {
        this.bulkEditError =
          'Failed to update students. Please try again.';
        this.cdr.detectChanges();
      }
    });
}

private validateBulkUpdateResponse(
  data: unknown,
  submittedIds: number[]
): BulkValidationResult {
  if (!Array.isArray(data)) {
    return { kind: 'invalid' };
  }

  const requestedIds = new Set(submittedIds);
  if (requestedIds.size !== submittedIds.length) {
    return { kind: 'invalid' };
  }

  const returnedIds: number[] = [];
  const returnedIdSet = new Set<number>();

  for (const item of data) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { kind: 'invalid' };
    }

    const idValue = (item as { id?: unknown }).id;
    if (typeof idValue !== 'number'
      || !Number.isInteger(idValue)
      || !requestedIds.has(idValue)
      || returnedIdSet.has(idValue)) {
      return { kind: 'invalid' };
    }

    const id = idValue;
    returnedIds.push(id);
    returnedIdSet.add(id);
  }

  if (returnedIds.length === submittedIds.length) {
    return { kind: 'complete' };
  }

  const partial: PartialFeedbackInput = {
    requested: submittedIds.length,
    succeeded: returnedIds.length,
    unknown: submittedIds.length - returnedIds.length,
    retryability: 'unknown'
  };

  return getPartialFeedbackStatus(partial) === 'invalid'
    ? { kind: 'invalid' }
    : { kind: 'partial', partial };
}

private validateBulkDeleteResponse(
  data: unknown,
  submittedIds: number[]
): BulkValidationResult {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { kind: 'invalid' };
  }

  const result = data as Partial<BulkDeleteStudentsResponse>;
  if (typeof result.deletedCount !== 'number'
    || !Number.isInteger(result.deletedCount)
    || result.deletedCount < 0
    || !Array.isArray(result.deletedStudentIds)) {
    return { kind: 'invalid' };
  }

  const requestedIds = new Set(submittedIds);
  if (requestedIds.size !== submittedIds.length) {
    return { kind: 'invalid' };
  }

  const deletedCount = result.deletedCount;
  const deletedIds = result.deletedStudentIds;
  if (typeof deletedCount !== 'number' || !Number.isInteger(deletedCount) || deletedCount < 0
    || !Array.isArray(deletedIds)) {
    return { kind: 'invalid' };
  }
  const deletedIdSet = new Set<number>();
  for (const id of deletedIds) {
    if (!Number.isInteger(id) || !requestedIds.has(id) || deletedIdSet.has(id)) {
      return { kind: 'invalid' };
    }
    deletedIdSet.add(id);
  }

  if (deletedCount !== deletedIds.length) {
    return { kind: 'invalid' };
  }

  if (deletedIds.length === submittedIds.length) {
    return { kind: 'complete' };
  }

  const partial: PartialFeedbackInput = {
    requested: submittedIds.length,
    succeeded: deletedIds.length,
    unknown: submittedIds.length - deletedIds.length,
    retryability: 'unknown'
  };

  return getPartialFeedbackStatus(partial) === 'invalid'
    ? { kind: 'invalid' }
    : { kind: 'partial', partial };
}

private setBulkFeedback(
  message: string,
  partial?: PartialFeedbackInput
): void {
  this.bulkFeedbackMessage = message;
  this.bulkFeedbackPartial = partial;
}

private clearBulkFeedback(): void {
  this.bulkFeedbackMessage = '';
  this.bulkFeedbackPartial = undefined;
}

private closeCompletedBulkDelete(): void {
  this.bulkDeleteOpen = false;
  this.bulkDeleteConfirmationText = '';
  this.bulkDeleteError = '';
  this.pendingBulkDeleteIds = [];
  this.selectedStudentIds = [];
  this.bulkSelectionMode = false;
}

private closeUnconfirmedBulkDelete(): void {
  this.closeCompletedBulkDelete();
}

private closeCompletedBulkEdit(): void {
  this.bulkEditOpen = false;
  this.bulkEditStep = 'edit';
  this.bulkEditError = '';
  this.selectedStudentIds = [];
  this.bulkSelectionMode = false;
}

private closeUnconfirmedBulkEdit(): void {
  this.closeCompletedBulkEdit();
}

  // =========================================================
  // TABLE ACTIONS
  // =========================================================

  onAction(event: any): void {
    const id = Number(
      event.row['id']
    );

    switch (event.action.type) {

      case 'view':
        this.openStudentQuickView(id);
        break;

      case 'edit':
        this.openEditStudent(id);
        break;

      case 'status':
        this.toggleStatus(
          event.row
        );
        break;

      case 'delete':
        this.deleteStudent(
          event.row
        );
        break;
    }
  }

  // =========================================================
  // STATUS
  // =========================================================

  toggleStatus(student: Student): void {
    if (this.confirmationSubmitting) {
      return;
    }

    if (this.lifecycleVerificationIds.has(student.id)) {
      this.errorMessage = 'Reload the student list to verify the current status before trying another lifecycle action.';
      this.lifecycleVerificationRequired = true;
      return;
    }

    const currentStudent = this.students.find(row => row.id === student.id);
    if (!currentStudent) {
      this.errorMessage = 'This student is no longer in the current list. Reload the student list before continuing.';
      return;
    }

    this.clearRevealedCodes();

    const newStatus =
      !currentStudent.isActive;

    this.pendingStudentId = currentStudent.id;
    this.pendingAction = 'status';
    this.pendingNewStatus = newStatus;

    this.confirmationTitle =
      newStatus
        ? 'Activate student?'
        : 'Deactivate student?';

    this.confirmationMessage =
      newStatus
        ? `${currentStudent.name} will become active again. Other authentication or institutional restrictions may still apply.`
        : `Deactivation is reversible. ${currentStudent.name}'s academic and financial history will remain.`;

    this.confirmationConfirmLabel =
      newStatus
        ? 'Activate'
        : 'Deactivate';

    this.confirmationTone = newStatus ? 'success' : 'warning';

    this.showConfirmationDialog = true;
  }

  // =========================================================
  // DELETE
  // =========================================================

  deleteStudent(student: Student): void {
    if (this.confirmationSubmitting) {
      return;
    }

    if (this.lifecycleVerificationIds.has(student.id)) {
      this.errorMessage = 'Reload the student list to verify the current status before trying another lifecycle action.';
      this.lifecycleVerificationRequired = true;
      return;
    }

    const currentStudent = this.students.find(row => row.id === student.id);
    if (!currentStudent) {
      this.errorMessage = 'This student is no longer in the current list. Reload the student list before continuing.';
      return;
    }

    this.pendingStudentId = currentStudent.id;
    this.pendingNewStatus = null;

    if (currentStudent.isActive) {
      this.pendingAction = 'notice';
      this.confirmationTitle = 'Deactivate student first';
      this.confirmationMessage = `${currentStudent.name} is active and cannot be permanently deleted. Deactivate the student first; this does not remove academic or financial history.`;
      this.confirmationConfirmLabel = 'Understood';
      this.confirmationTone = 'warning';
      this.showConfirmationDialog = true;
      return;
    }

    this.pendingAction = 'delete';

    this.confirmationTitle =
      'Permanently delete student?';

    this.confirmationMessage =
      `Permanently delete ${currentStudent.name} and the associated student account, attendance and enrollment records? Students with payment history cannot be deleted; unpaid fee assignments alone do not prevent deletion.`;

    this.confirmationConfirmLabel =
      'Delete student';

    this.confirmationTone = 'danger';

    this.showConfirmationDialog = true;
  }

  // =========================================================
  // CONFIRM ACTION
  // =========================================================

  confirmAction(): void {
    const action = this.pendingAction;

    if (!action || this.confirmationSubmitting) {
      return;
    }

    if (action === 'notice') {
      this.clearConfirmation();
      this.cdr.detectChanges();
      return;
    }

    const studentId = this.pendingStudentId;
    if (studentId === null) {
      return;
    }

    if (action === 'status') {
      const newStatus =
        this.pendingNewStatus;

      if (newStatus === null) {
        return;
      }

      this.confirmationSubmitting = true;
      this.confirmationConfirmLabel = 'Updating...';
      this.confirmationCancelLabel = 'Please wait...';

      this.studentService
        .updateStatus(
          studentId,
          newStatus
        )
        .pipe(
          takeUntilDestroyed(this.destroyRef),
          finalize(() => {
            if (this.destroyRef.destroyed) return;
            this.confirmationSubmitting = false;
            if (this.showConfirmationDialog) {
              this.confirmationConfirmLabel = newStatus ? 'Activate' : 'Deactivate';
              this.confirmationCancelLabel = 'Cancel';
            }
            this.cdr.detectChanges();
          })
        )
        .subscribe({
          next: response => {
            if (response?.success !== true) {
              this.errorMessage = response?.message || 'Failed to update student status. Please try again.';
              this.clearConfirmation();
              this.cdr.detectChanges();
              return;
            }

            const revision = ++this.confirmedStatusRevision;
            this.confirmedStatusOverrides.set(studentId, { isActive: newStatus, revision });
            this.students = this.students.map(row => row.id === studentId
              ? { ...row, isActive: newStatus }
              : row);

            this.feedbackService.show({
              kind: 'success',
              message: newStatus
                ? 'Student activated successfully.'
                : 'Student deactivated successfully.'
            });

            this.clearConfirmation();

            this.cdr.detectChanges();
          },

          error: () => {
            this.requireLifecycleVerification(studentId);
            this.errorMessage = 'Could not confirm the status update. Reload the student list to verify the current status before trying again.';

            this.clearConfirmation();

            this.cdr.detectChanges();
          }
        });
    }

    if (action === 'delete') {
      this.confirmationSubmitting = true;
      this.confirmationConfirmLabel = 'Deleting...';
      this.confirmationCancelLabel = 'Please wait...';

      this.studentService
        .deleteStudent(studentId)
        .pipe(
          takeUntilDestroyed(this.destroyRef),
          finalize(() => {
            if (this.destroyRef.destroyed) return;
            this.confirmationSubmitting = false;
            if (this.showConfirmationDialog) {
              this.confirmationConfirmLabel = 'Delete student';
              this.confirmationCancelLabel = 'Cancel';
            }
            this.cdr.detectChanges();
          })
        )
        .subscribe({
          next: response => {
            if (response?.success !== true) {
              this.errorMessage = response?.message || 'Failed to delete student. Please try again.';
              this.clearConfirmation();
              this.cdr.detectChanges();
              return;
            }

            const wasOnCurrentPage = this.students.some(row => row.id === studentId);
            this.hideSecretCode({ id: studentId });
            this.students = this.students.filter(row => row.id !== studentId);
            this.selectedStudentIds = this.selectedStudentIds.filter(id => id !== studentId);
            this.confirmedStatusOverrides.delete(studentId);
            if (wasOnCurrentPage) {
              this.totalElements = Math.max(0, this.totalElements - 1);
              const lastPage = Math.max(0, Math.ceil(this.totalElements / this.size) - 1);
              this.page = Math.min(this.page, lastPage);
            }

            this.feedbackService.show({
              kind: 'success',
              message: 'Student deleted successfully.'
            });

            this.clearConfirmation();
            this.cdr.detectChanges();
            this.loadStudents(true);
          },

          error: (error: unknown) => {
            if (this.isFinancialHistoryDeletionError(error)) {
              this.errorMessage = 'This student has payment history. The backend prevents deletion so payments and receipts remain available.';
            } else {
              this.requireLifecycleVerification(studentId);
              this.errorMessage = 'Could not confirm deletion. Reload the student list to verify the current records before trying again.';
            }

            this.clearConfirmation();

            this.cdr.detectChanges();
          }
        });
    }
  }

  private isFinancialHistoryDeletionError(error: unknown): boolean {
    return (error as { error?: { code?: string } } | null)?.error?.code
      === 'STUDENT_FINANCIAL_HISTORY';
  }

  private requireLifecycleVerification(studentId: number): void {
    this.studentListRequestId++;
    this.loading = false;
    this.lifecycleVerificationIds.add(studentId);
    this.lifecycleVerificationRequired = true;
  }

  // =========================================================
  // CANCEL CONFIRMATION
  // =========================================================

  cancelConfirmation(): void {
    if (this.confirmationSubmitting) {
      return;
    }

    this.clearConfirmation();
  }

  private clearConfirmation(): void {
    this.showConfirmationDialog = false;

    this.pendingStudentId = null;
    this.pendingAction = null;
    this.pendingNewStatus = null;
    this.confirmationSubmitting = false;
    this.confirmationConfirmLabel = 'Confirm';
    this.confirmationCancelLabel = 'Cancel';
    this.confirmationTone = 'danger';
  }

  // =========================================================
  // VIEW MODE
  // =========================================================

  setViewMode(
    mode: 'table' | 'cards'
  ): void {
    this.viewMode = mode;
    this.viewModeManuallySelected = true;
  }

  @HostListener('window:resize')
  onViewportResize(): void {
    if (!this.viewModeManuallySelected) {
      this.applyResponsiveViewDefault();
    }
  }

  private applyResponsiveViewDefault(): void {
    if (typeof window !== 'undefined') {
      this.viewMode = window.innerWidth <= 900 ? 'cards' : 'table';
    }
  }

  // =========================================================
  // EXPORT
  // =========================================================

  openExportDialog(): void {
    if (!this.exportDialog || this.exporting) return;
    this.exportErrorMessage = '';
    this.exportSecretCodeConfirmed = false;
    this.exportDialog.open();
    this.exportDialogOpen = true;
    this.cdr.markForCheck();
  }

  closeExportDialog(): void {
    this.exportDialog?.close();
    this.finishExportDialogClose();
  }

  onExportDialogClosed(): void {
    this.finishExportDialogClose();
  }

  clearExportError(): void {
    this.exportErrorMessage = '';
  }

  private finishExportDialogClose(): void {
    this.cancelExportPassword();
    if (!this.exportDialogOpen) return;
    this.exportDialogOpen = false;
    this.exportSecretCodeConfirmed = false;
    this.exportErrorMessage = '';
    this.cdr.markForCheck();
    this.exportTrigger?.nativeElement.focus();
  }

  isExportColumnSelected(key: StudentCredentialExportColumn): boolean {
    return this.exportSelectedColumns.includes(key);
  }

  toggleExportColumn(key: StudentCredentialExportColumn): void {
    this.exportErrorMessage = '';
    if (this.isExportColumnSelected(key)) {
      this.exportSelectedColumns = this.exportSelectedColumns.filter(item => item !== key);
      if (key === 'SECRET_CODE') this.exportSecretCodeConfirmed = false;
      return;
    }
    this.exportSelectedColumns = [...this.exportSelectedColumns, key];
    if (key === 'SECRET_CODE') this.exportSecretCodeConfirmed = false;
  }

  selectAllStandardExportColumns(): void {
    this.exportErrorMessage = '';
    this.exportSelectedColumns = this.exportColumnOptions
      .filter(option => option.standard)
      .map(option => option.key);
    this.exportSecretCodeConfirmed = false;
  }

  clearExportSelection(): void {
    this.exportErrorMessage = '';
    this.exportSelectedColumns = [];
    this.exportSecretCodeConfirmed = false;
  }

  get secretCodeExportSelected(): boolean {
    return this.exportSelectedColumns.includes('SECRET_CODE');
  }

  exportStudentsCsv(): void {
    if (this.exporting) {
      return;
    }
    if (!this.exportSelectedColumns.length) {
      this.exportErrorMessage = 'Choose at least one export column.';
      return;
    }
    if (this.exportScope === 'SELECTED' && !this.selectedStudentIds.length) {
      this.exportErrorMessage = 'Select one or more students first.';
      return;
    }
    if (this.secretCodeExportSelected && !this.exportSecretCodeConfirmed) {
      this.exportErrorMessage = 'Confirm the confidential Secret Code export before downloading.';
      return;
    }

    this.clearRevealedCodes();

    this.exportErrorMessage = '';
    const scope = this.exportScope;
    const active = this.exportStatusFilter === 'ALL'
      ? null : this.exportStatusFilter === 'ACTIVE';
    const request: StudentCredentialExportRequest = {
      scope,
      customFilters: scope === 'CUSTOM' ? { ...this.exportCustomFilters } : undefined,
      studentIds: scope === 'SELECTED' ? [...this.selectedStudentIds] : undefined,
      search: scope === 'FILTERED' ? this.search : undefined,
      academicYearId: scope === 'FILTERED' ? this.selectedAcademicYearId : undefined,
      classId: scope === 'FILTERED' ? this.selectedClassId : undefined,
      sectionId: scope === 'FILTERED' ? this.selectedSectionId : undefined,
      active: scope === 'FILTERED' ? active : undefined,
      columns: [...this.exportSelectedColumns],
      format: 'CSV' as const
    };

    if (this.secretCodeExportSelected) {
      this.pendingSensitiveExport = request;
      this.exportPassword = '';
      this.exportPasswordError = '';
      this.exportPasswordDialog?.nativeElement.showModal();
      this.cdr.markForCheck();
      return;
    }
    this.startExport(request);
  }

  cancelExportPassword(): void {
    if (this.exportPasswordBusy) return;
    this.exportPasswordDialog?.nativeElement.close();
    this.pendingSensitiveExport = null;
    this.exportPassword = '';
    this.exportPasswordError = '';
    this.cdr.markForCheck();
  }

  confirmExportPassword(): void {
    const request = this.pendingSensitiveExport;
    if (!request || !this.exportPassword || this.exportPasswordBusy) return;
    this.exportPasswordBusy = true;
    const password = this.exportPassword;
    this.exportPassword = '';
    this.studentService.reauthenticateCredentialExport(password, request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
      next: response => {
        this.exportPasswordBusy = false;
        this.pendingSensitiveExport = null;
        this.exportPasswordDialog?.nativeElement.close();
        this.startExport(request, response.proof);
      },
      error: () => {
        this.exportPasswordBusy = false;
        this.exportPasswordError = 'Unable to verify your password. Check it and try again.';
        this.cdr.markForCheck();
      }
      });
  }

  private startExport(request: StudentCredentialExportRequest, proof?: string): void {
    this.exporting = true;
    this.cdr.markForCheck();
    this.studentService.exportStudentsCsv(request, proof)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
      next: blob => {
        this.downloadExportBlob(blob);
        this.exporting = false;
        this.exportSecretCodeConfirmed = false;
        this.feedbackService.show({ kind: 'success', message: 'Student CSV downloaded.' });
        this.closeExportDialog();
        this.cdr.markForCheck();
      },
      error: () => {
        this.exporting = false;
        this.exportErrorMessage = 'Failed to export students. Please review the selection and try again.';
        this.cdr.markForCheck();
      }
      });
  }

  private downloadExportBlob(blob: Blob): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `students-${this.getExportDate()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private getExportDate(): string {
    const date = new Date();

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  // =========================================================
  // STUDENT QUICK VIEW
  // =========================================================

  openStudentQuickView(
    studentId: number
  ): void {
    if (
      !Number.isFinite(studentId) ||
      studentId <= 0
    ) {
      return;
    }

    this.quickViewStudentId = studentId;

    this.cdr.detectChanges();
  }

  closeStudentQuickView(): void {
    this.quickViewStudentId = null;

    this.cdr.detectChanges();
  }

  openStudentWorkspace(
    studentId: number
  ): void {
    if (!Number.isSafeInteger(studentId) || studentId <= 0) return;

    this.listNavigationContext.capture('admin-students', {
      search: this.search,
      page: this.page,
      size: this.size,
      sortBy: this.sortBy,
      sortDirection: this.sortDirection,
      selectedAcademicYearId: this.selectedAcademicYearId,
      selectedClassId: this.selectedClassId,
      selectedSectionId: this.selectedSectionId,
      viewMode: this.viewMode,
      visibleColumnKeys: [...this.visibleColumnKeys]
    }, this.viewMode === 'cards'
      ? `admin-student-open-${studentId}`
      : `admin-students-student-name-${studentId}`, 'admin-students-scroll');
    this.selectedStudentIds = [];
    this.bulkSelectionMode = false;
    this.closeStudentQuickView();

    this.router.navigate([
      '/admin/students',
      studentId
    ]);
  }

  private restoreListNavigationPresentation(): void {
    const context = this.pendingNavigationRestore;
    if (!context) return;
    this.pendingNavigationRestore = null;
    this.listNavigationContext.restoreScrollAndFocus(context, 'admin-students-heading');
  }

  private formatCurrency(value: number): string {
    return `₹${Number(value || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }

  // =========================================================
  // EDIT STUDENT POPUP
  // =========================================================

  openEditStudent(studentId: number): void {
    if (!Number.isFinite(studentId) || studentId <= 0) {
      return;
    }

    this.editStudentId = studentId;
    this.editPopupOpen = true;

    this.cdr.detectChanges();
  }

  openAddStudent(): void {
    this.addPopupOpen = true;
    this.cdr.detectChanges();
  }

  closeAddStudent(): void {
    this.addPopupOpen = false;
    this.cdr.detectChanges();
  }

openStudentImport(): void {
  this.importPopupOpen = true;
}

closeStudentImport(): void {
  this.importPopupOpen = false;
}

onStudentsImported(): void {
  this.loadStudents();
  this.importSuccessMessage = 'Students imported successfully.';
  this.cdr.detectChanges();

  setTimeout(() => {
    this.importSuccessMessage = '';
    this.cdr.detectChanges();
  }, 3000);
}

  onStudentCreated(): void {
    this.closeAddStudent();

    this.page = 0;
    this.loadStudents();
  }

  closeEditStudent(): void {
    this.editPopupOpen = false;
    this.editStudentId = null;

    this.cdr.detectChanges();
  }

  onStudentSaved(): void {
    this.closeEditStudent();

    // Refresh the current page without changing
    // search, filters or pagination.
    this.loadStudents();
  }

  getStudentInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    const first = parts[0]?.charAt(0) ?? '';
    const last = parts.length > 1 ? parts.at(-1)?.charAt(0) ?? '' : '';
    return `${first}${last}`.toUpperCase();
  }



}
