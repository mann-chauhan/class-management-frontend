import {
  ChangeDetectorRef,
  Component,
  OnInit,
  OnDestroy,
  inject
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AcademicYearService } from '../../academic/academic-years/services/academic-year.service';
import { ClassService } from '../../academic/classes/class.service';

import { StudentFeeService } from '../services/student-fee.service';
import { StudentFee } from '../models/student-fee.model';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';

@Component({
  selector: 'app-student-fee-list',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    PaginationComponent
  ],
  templateUrl: './student-fee-list.html',
  styleUrl: './student-fee-list.scss'
})
export class StudentFeeList implements OnInit, OnDestroy {

  private readonly academicYearService =
    inject(AcademicYearService);

  private readonly classService =
    inject(ClassService);

  private readonly studentFeeService =
    inject(StudentFeeService);

  private readonly router =
    inject(Router);

  private readonly cdr =
    inject(ChangeDetectorRef);


  // =====================================================
  // DATA
  // =====================================================

  studentFees: StudentFee[] = [];

  page = 0;
  pageSize = 25;
  totalElements = 0;
  totalPages = 0;
  totalPayableAmount = 0;
  totalPaidAmount = 0;
  totalRemainingAmount = 0;
  private searchTimer?: ReturnType<typeof setTimeout>;

  academicYears: any[] = [];

  allClasses: any[] = [];

  classes: any[] = [];


  // =====================================================
  // SERVER-SIDE FILTERS
  // =====================================================

  academicYearFilter: number | 'ALL' = 'ALL';

  classFilter: number | 'ALL' = 'ALL';


  // =====================================================
  // CLIENT-SIDE FILTERS
  // =====================================================

  searchTerm = '';

  statusFilter:
    | 'ALL'
    | 'PAID'
    | 'REMAINING'
    | 'UNPAID' = 'ALL';

  feeRangeFilter:
    | 'ALL'
    | '0_10000'
    | '10000_25000'
    | '25000_PLUS' = 'ALL';


  // =====================================================
  // SORTING
  // =====================================================

  sortField:
    | 'NONE'
    | 'STUDENT_NAME'
    | 'PAYABLE_AMOUNT'
    | 'PAID_AMOUNT'
    | 'REMAINING_AMOUNT' = 'NONE';

  sortDirection:
    | 'ASC'
    | 'DESC' = 'ASC';


  // =====================================================
  // STATE
  // =====================================================

  loading = false;

  errorMessage = '';


  // =====================================================
  // INIT
  // =====================================================

  ngOnInit(): void {

    this.loadAcademicYears();

  }

  ngOnDestroy(): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
  }


  // =====================================================
  // LOAD ACADEMIC YEARS
  // =====================================================

  loadAcademicYears(): void {

    this.loading = true;
    this.errorMessage = '';

    this.academicYearService.getAll().subscribe({

      next: (response) => {

        this.academicYears =
          response.data.content ?? [];


        const currentYear =
          this.academicYearService.findCurrentYear(this.academicYears);


        if (currentYear) {

          this.academicYearFilter =
            currentYear.id;

        } else {

          this.academicYearFilter =
            'ALL';

        }


        this.loadClasses();

      },

      error: (error) => {

        console.error(
          'Failed to load academic years:',
          error
        );

        this.loading = false;

        this.errorMessage =
          error?.error?.message ||
          error?.message ||
          'Failed to load academic years.';

        this.cdr.detectChanges();

      }

    });

  }


  // =====================================================
  // LOAD CLASSES
  // =====================================================

  loadClasses(): void {

    this.classService.getClasses().subscribe({

      next: (response) => {

        this.allClasses =
          response.data ?? [];

        this.filterClassesByYear();

        this.loadStudentFees();

      },

      error: (error) => {

        console.error(
          'Failed to load classes:',
          error
        );

        this.loading = false;

        this.errorMessage =
          error?.error?.message ||
          error?.message ||
          'Failed to load classes.';

        this.cdr.detectChanges();

      }

    });

  }


  // =====================================================
  // FILTER CLASSES BY ACADEMIC YEAR
  // =====================================================

  filterClassesByYear(): void {

    if (this.academicYearFilter === 'ALL') {

      this.classes = [
        ...this.allClasses
      ];

    } else {

      this.classes =
        this.allClasses.filter(
          (item: any) =>
            item.academicYearId ===
            this.academicYearFilter
        );

    }

    this.classFilter = 'ALL';

  }


  // =====================================================
  // ACADEMIC YEAR CHANGE
  // =====================================================

  onAcademicYearChange(): void {

    this.classFilter = 'ALL';

    this.filterClassesByYear();

    this.page = 0;
    this.loadStudentFees();

  }


  // =====================================================
  // CLASS CHANGE
  // =====================================================

  onClassChange(): void {
    this.page = 0;
    this.loadStudentFees();

  }


  // =====================================================
  // LOAD STUDENT FEES
  // =====================================================

  loadStudentFees(): void {
    this.loading = true;
    this.errorMessage = '';

    this.studentFeeService.getAdminPage({
      academicYearId: this.academicYearFilter === 'ALL' ? undefined : this.academicYearFilter,
      classId: this.classFilter === 'ALL' ? undefined : this.classFilter,
      search: this.searchTerm.trim(),
      status: this.statusFilter,
      feeRange: this.feeRangeFilter,
      sortField: this.sortField,
      sortDirection: this.sortDirection,
      page: this.page,
      size: this.pageSize
    }).subscribe({
      next: (response) => {
        const data = response.data;
        this.studentFees = data?.content ?? [];
        this.page = data?.page ?? 0;
        this.pageSize = data?.size ?? this.pageSize;
        this.totalElements = data?.totalElements ?? 0;
        this.totalPages = data?.totalPages ?? 0;
        this.totalPayableAmount = Number(data?.totalPayable ?? 0);
        this.totalPaidAmount = Number(data?.totalPaid ?? 0);
        this.totalRemainingAmount = Number(data?.totalRemaining ?? 0);
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (error) => this.handleLoadError(error, 'Failed to load student fees.')
    });
  }

  // =====================================================
  // LOAD ERROR
  // =====================================================

  private handleLoadError(
    error: any,
    fallbackMessage: string
  ): void {

    console.error(
      'Failed to load student fees:',
      error
    );

    this.studentFees = [];
    this.totalElements = 0;
    this.totalPages = 0;
    this.totalPayableAmount = 0;
    this.totalPaidAmount = 0;
    this.totalRemainingAmount = 0;

    this.loading = false;

    this.errorMessage =
      error?.error?.message ||
      error?.message ||
      fallbackMessage;

    this.cdr.detectChanges();

  }


  // The API applies all filters and sorting to the complete matching dataset.
  get filteredStudentFees(): StudentFee[] {
    return this.studentFees;
  }

  get totalPayable(): number {
    return this.totalPayableAmount;
  }

  get totalPaid(): number {
    return this.totalPaidAmount;
  }

  get totalRemaining(): number {
    return this.totalRemainingAmount;
  }

  // =====================================================
  // SEARCH CHANGE
  // =====================================================

  onSearchChange(): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
    this.searchTimer = setTimeout(() => {
      this.page = 0;
      this.loadStudentFees();
    }, 250);

  }


  // =====================================================
  // STATUS CHANGE
  // =====================================================

  onStatusFilterChange(): void {
    this.page = 0;
    this.loadStudentFees();

  }


  // =====================================================
  // FEE RANGE CHANGE
  // =====================================================

  onFeeRangeChange(): void {
    this.page = 0;
    this.loadStudentFees();

  }


  // =====================================================
  // SORT CHANGE
  // =====================================================

  onSortChange(): void {

    if (
      this.sortField === 'NONE'
    ) {

      this.sortDirection = 'ASC';

    }

    this.page = 0;
    this.loadStudentFees();

  }


  // =====================================================
  // SORT DIRECTION
  // =====================================================

  toggleSortDirection(): void {

    if (
      this.sortField === 'NONE'
    ) {

      return;

    }

    this.sortDirection =
      this.sortDirection === 'ASC'
        ? 'DESC'
        : 'ASC';

    this.page = 0;
    this.loadStudentFees();

  }

  pageChange(uiPage: number): void {
    if (!Number.isInteger(uiPage) || uiPage < 1 || uiPage > this.totalPages) {
      return;
    }
    this.page = uiPage - 1;
    this.loadStudentFees();

  }


  // =====================================================
  // RESET FILTERS
  // =====================================================

  resetFilters(): void {

    // Reset server-side filters
    this.academicYearFilter = 'ALL';
    this.classFilter = 'ALL';

    // Reset client-side filters
    this.searchTerm = '';
    this.statusFilter = 'ALL';
    this.feeRangeFilter = 'ALL';

    // Reset sorting
    this.sortField = 'NONE';
    this.sortDirection = 'ASC';
    this.page = 0;

    // Show all classes
    this.filterClassesByYear();

    // Reload all student fees
    this.loadStudentFees();

  }


  // =====================================================
  // STATUS CLASS
  // =====================================================

  getStatusClass(
    status: string
  ): string {

    switch (status) {

      case 'PAID':
        return 'status-paid';

      case 'REMAINING':
        return 'status-remaining';

      default:
        return 'status-unpaid';

    }

  }


  // =====================================================
  // VIEW STUDENT FEE
  // =====================================================

  viewStudentFee(
    fee: StudentFee
  ): void {

    this.closeActionMenu();

    this.router.navigate([
      '/admin/fees/student-fees',
      fee.id
    ]);

  }


  // =====================================================
  // EDIT STUDENT FEE
  // =====================================================

  editStudentFee(
    fee: StudentFee
  ): void {

    this.closeActionMenu();

    this.router.navigate([
      '/admin/fees/student-fees',
      fee.id,
      'edit'
    ]);

  }


  // =====================================================
  // ADD PAYMENT
  // =====================================================

  addPayment(
    fee: StudentFee
  ): void {

    this.closeActionMenu();

    if (fee.remainingAmount <= 0) {
      return;
    }

    this.router.navigate([
      '/admin/fees/student-fees',
      fee.id,
      'payment'
    ]);

  }


  // =====================================================
  // VIEW RECEIPTS
  // =====================================================

  viewReceipts(
    fee: StudentFee
  ): void {

    this.closeActionMenu();

    this.router.navigate([
      '/admin/fees/student-fees',
      fee.id,
      'receipts'
    ]);

  }


  // =====================================================
  // ACTION MENU
  // =====================================================

  openActionMenuId: number | null = null;


  toggleActionMenu(
    feeId: number
  ): void {

    this.openActionMenuId =
      this.openActionMenuId === feeId
        ? null
        : feeId;

  }


  closeActionMenu(): void {

    this.openActionMenuId = null;

  }

}
