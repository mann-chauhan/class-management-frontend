import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject
} from '@angular/core';

import { GlobalSearchService } from '../../../core/services/global-search.service';

import {
  GlobalSearchStudentFee,
  GlobalSearchStudentQuickView
} from '../global-search/global-search.models';

import { finalize } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';


@Component({
  selector: 'app-student-quick-view',
  standalone: true,
  templateUrl: './student-quick-view.component.html',
  styleUrl: './student-quick-view.component.scss'
})
export class StudentQuickViewComponent implements OnChanges {

  // =========================================================
  // INPUTS
  // =========================================================

  @Input()
  studentId: number | null = null;


  // =========================================================
  // OUTPUTS
  // =========================================================

  @Output()
  closed = new EventEmitter<void>();

@Output() openStudent = new EventEmitter<number>();


  // =========================================================
  // SERVICES
  // =========================================================

  private readonly searchService =
    inject(GlobalSearchService);

  private readonly destroyRef =
    inject(DestroyRef);

  private readonly cdr =
    inject(ChangeDetectorRef);


  // =========================================================
  // STATE
  // =========================================================

  student:
    GlobalSearchStudentQuickView | null = null;

  loading = false;

  errorMessage = '';

  financialSummary: {
    payable: number;
    paid: number;
    outstanding: number;
    discount: number;
  } | null = null;

  private readonly currencyFormatter = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2
  });

  private requestId = 0;


  // =========================================================
  // INPUT CHANGE
  // =========================================================

  ngOnChanges(): void {

    if (!this.studentId) {

      this.student = null;

      this.loading = false;

      this.errorMessage = '';

      this.financialSummary = null;

      return;
    }

    this.loadStudent(
      this.studentId
    );

  }


  // =========================================================
  // LOAD STUDENT
  // =========================================================

  private loadStudent(
    studentId: number
  ): void {

    const currentRequestId =
      ++this.requestId;


    this.student = null;

    this.loading = true;

    this.errorMessage = '';

    this.financialSummary = null;

    this.cdr.detectChanges();


    this.searchService
      .getStudentQuickView(studentId)
      .pipe(

        takeUntilDestroyed(
          this.destroyRef
        ),

        finalize(() => {

          if (
            currentRequestId !==
            this.requestId
          ) {
            return;
          }

          this.loading = false;

          this.cdr.detectChanges();

        })

      )
      .subscribe({

        next: student => {

          if (
            currentRequestId !==
            this.requestId
          ) {
            return;
          }

          this.student =
            student;

          this.errorMessage = student
            ? ''
            : 'Student information is unavailable.';

          this.financialSummary = student
            ? this.summarizeFees(student.fees ?? [])
            : null;

          this.cdr.detectChanges();

        },

        error: error => {

          if (
            currentRequestId !==
            this.requestId
          ) {
            return;
          }

          console.error(
            'Student quick view failed:',
            error
          );

          this.student = null;

          this.financialSummary = null;

          this.errorMessage = 'Student information is unavailable.';

          this.cdr.detectChanges();

        }

      });

  }


  // =========================================================
  // CLOSE
  // =========================================================

  close(): void {

    ++this.requestId;

    this.student = null;

    this.loading = false;

    this.errorMessage = '';

    this.financialSummary = null;

    this.closed.emit();

  }


  // =========================================================
  // OPEN STUDENT
  // =========================================================

open(): void {
  if (!this.studentId) return;
  this.openStudent.emit(this.studentId);
}


  formatCurrency(amount: number): string {
    const safeAmount = Number.isFinite(amount) ? amount : 0;
    return `₹${this.currencyFormatter.format(safeAmount)}`;
  }


  private summarizeFees(fees: GlobalSearchStudentFee[]): {
    payable: number;
    paid: number;
    outstanding: number;
    discount: number;
  } {
    return fees.reduce((summary, fee) => ({
      payable: summary.payable + fee.payableAmount,
      paid: summary.paid + fee.paidAmount,
      outstanding: summary.outstanding + fee.remainingAmount,
      discount: summary.discount + fee.discountAmount
    }), {
      payable: 0,
      paid: 0,
      outstanding: 0,
      discount: 0
    });
  }


  // =========================================================
  // ESCAPE
  // =========================================================

  @HostListener(
    'document:keydown.escape'
  )
  onEscape(): void {

    if (
      this.studentId ||
      this.loading
    ) {

      this.close();

    }

  }

}
