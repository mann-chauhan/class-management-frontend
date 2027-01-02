import { CommonModule } from '@angular/common';
import { HttpHeaders } from '@angular/common/http';
import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  inject
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { ConfirmationDialogComponent } from '../../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { ApiService } from '../../../../core/services/api.service';
import { API_ENDPOINTS } from '../../../../core/constants/api-endpoints';

import { StudentFee } from '../models/student-fee.model';
import { FeeReceipt } from '../models/fee-receipt.model';
import { StudentFeeService } from '../services/student-fee.service';
import { ReceiptService } from '../services/receipt.service';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { InlineFeedbackComponent } from '../../../../shared/components/inline-feedback/inline-feedback.component';
import { TokenService } from '../../../../core/auth/token.service';
import { formatMoneyInput, parseDecimalInput, parseMoneyInput } from '../utils/money-input';

interface PaymentRequest {
  studentFeeId: number;
  amount: number;
  paymentDate: string;
  paymentMethod: string;
  paymentType: string;
  discountType: string;
  discountValue: number;
  notes: string | null;
}

interface PendingPaymentOperation {
  version: 2;
  identitySubject: string;
  role: string;
  studentFeeId: number;
  idempotencyKey: string;
  /** Canonical serialized request; retained only to replay an uncertain write. */
  requestFingerprint: string | null;
}

@Component({
  selector: 'app-add-payment',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ConfirmationDialogComponent,
    InlineFeedbackComponent
  ],
  templateUrl: './add-payment.html',
  styleUrl: './add-payment.scss'
})
export class AddPayment implements OnInit {

  @Input() popupMode = false;
  @Input() studentFeeId: number | null = null;

  @Output() closePopup = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly studentFeeService = inject(StudentFeeService);
  private readonly receiptService = inject(ReceiptService);
  private readonly api = inject(ApiService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly feedbackService = inject(ActionFeedbackService);
  private readonly tokenService = inject(TokenService);
  private readonly moneyFormatter = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  studentFee: StudentFee | null = null;

  // --------------------------------------------------
  // PAYMENT-LEVEL DISCOUNT
  // --------------------------------------------------

  discountType = 'NONE';
  discountValue: number | null = 0;
  discountValueInput = '0.00';
  discountInputError = '';

  // --------------------------------------------------
  // PAYMENT
  // --------------------------------------------------

  amount: number | null = null;
  amountInput = '';
  amountInputError = '';
  paymentDate = new Date().toISOString().split('T')[0];
  paymentMethod = 'CASH';
  paymentType = 'INSTALLMENT';
  notes = '';

  // --------------------------------------------------
  // STATE
  // --------------------------------------------------

  loading = true;
  saving = false;
  errorMessage = '';
  feeLoadFailed = false;

  private pendingOperation: PendingPaymentOperation | null = null;
  private pendingOperationCorrupt = false;
  pendingOperationNeedsReview = false;

  showConfirmation = false;

  ngOnInit(): void {

    const id = this.popupMode
      ? this.studentFeeId
      : Number(this.route.snapshot.paramMap.get('id'));

    if (!id) {
      this.errorMessage = 'Invalid student fee ID.';
      this.loading = false;
      return;
    }

    this.loadStudentFee(id);
  }

  private loadStudentFee(id: number): void {

    this.loading = true;
    this.errorMessage = '';
    this.feeLoadFailed = false;

    this.studentFeeService.getById(id).subscribe({

      next: (response: any) => {

        this.studentFee =
          response?.data ?? response;

        this.loading = false;
        this.feeLoadFailed = false;

        if (!this.studentFee) {

          this.errorMessage =
            'Student fee information was not found.';

          this.cdr.detectChanges();
          return;
        }

        /*
         * Payment-level discount starts fresh.
         *
         * IMPORTANT:
         * Do not load StudentFee.discountType/value here.
         * That discount belongs to the fee itself, not this payment.
         */
        this.discountType = 'NONE';
        this.discountValue = 0;
        this.discountValueInput = '0.00';
        this.discountInputError = '';

        if (this.studentFee.status === 'PAID' || this.remainingAmount <= 0) {

          this.errorMessage =
            'This student fee is already fully paid.';

          this.amount = null;
          this.amountInput = '';

          this.cdr.detectChanges();
          return;
        }

        /*
         * Default payment to the current remaining amount.
         */
        this.amount = this.remainingAmount;
        this.amountInput = formatMoneyInput(this.amount);

        /*
         * Since the default amount clears the fee,
         * select Full Payment.
         */
        this.paymentType = 'FULL_PAYMENT';

        this.restorePendingPayment();

        this.cdr.detectChanges();
      },

      error: (error) => {

        this.errorMessage =
          error?.error?.message ||
          error?.message ||
          'Failed to load student fee.';

        this.loading = false;
        this.feeLoadFailed = true;

        this.cdr.detectChanges();
      }
    });
  }

  retryLoadStudentFee(): void {
    if (this.loading) return;

    const id = this.popupMode
      ? this.studentFeeId
      : Number(this.route.snapshot.paramMap.get('id'));
    if (!id || id <= 0) return;

    this.loadStudentFee(id);
  }

  // ==================================================
  // CURRENT REMAINING AMOUNT
  // ==================================================

  get remainingAmount(): number {

    if (!this.studentFee) {
      return 0;
    }

    return this.roundMoney(
      Number(this.studentFee.remainingAmount ?? 0)
    );
  }

  get feeStatusLabel(): string {
    const labels: Record<string, string> = {
      PAID: 'Paid',
      REMAINING: 'Remaining',
      UNPAID: 'Unpaid'
    };
    return labels[this.studentFee?.status ?? ''] ?? this.studentFee?.status ?? 'Unknown';
  }

  formatAmount(value: number | null | undefined): string {
    const amount = Number(value ?? 0);
    return this.moneyFormatter.format(Number.isFinite(amount) ? amount : 0);
  }

  // ==================================================
  // ORIGINAL FEE
  // ==================================================

  get originalAmount(): number {

    if (!this.studentFee) {
      return 0;
    }

    return this.roundMoney(
      Number(this.studentFee.originalAmount ?? 0)
    );
  }

  // ==================================================
  // PREVIOUSLY PAID
  // ==================================================

  get paidAmount(): number {

    if (!this.studentFee) {
      return 0;
    }

    return this.roundMoney(
      Number(this.studentFee.paidAmount ?? 0)
    );
  }

  // ==================================================
  // PAYMENT DISCOUNT
  // ==================================================

  get paymentAmount(): number {

    return this.roundMoney(
      Number(this.amount ?? 0)
    );
  }

  get calculatedDiscountAmount(): number {

    const value = this.roundMoney(
      Number(this.discountValue ?? 0)
    );

    if (value <= 0) {
      return 0;
    }

    switch (this.discountType) {

      case 'PERCENTAGE':

        return this.roundMoney(
          this.paymentAmount * value / 100
        );

      case 'FIXED_AMOUNT':

        return this.roundMoney(
          Math.min(value, this.paymentAmount)
        );

      case 'NONE':
      default:

        return 0;
    }
  }

  /**
   * Actual amount collected from the student.
   */
  get amountCollected(): number {

    return this.paymentAmount;
  }

  /**
   * Total amount by which the fee is reduced.
   *
   * Payment collected + payment discount.
   */
  get feeReductionAmount(): number {

    return this.roundMoney(
      this.paymentAmount +
      this.calculatedDiscountAmount
    );
  }

  // ==================================================
  // PAYMENT RESULT
  // ==================================================

  get remainingAfterPayment(): number {

    return this.roundMoney(
      Math.max(
        0,
        this.remainingAmount -
        this.feeReductionAmount
      )
    );
  }

  get totalPaidAfterPayment(): number {

    return this.roundMoney(
      this.paidAmount +
      this.paymentAmount
    );
  }

  get isPaymentEntryValid(): boolean {
    const discountValue = Number(this.discountValue ?? 0);
    const discountIsValid = Number.isFinite(discountValue) &&
      discountValue >= 0 &&
      (this.discountType !== 'PERCENTAGE' || discountValue <= 100) &&
      (this.discountType !== 'FIXED_AMOUNT' || discountValue <= this.paymentAmount) &&
      (this.discountType !== 'NONE' || discountValue === 0);
    const paymentTypeIsValid =
      (this.paymentType !== 'FULL_PAYMENT' || this.feeReductionAmount === this.remainingAmount) &&
      (this.paymentType !== 'INSTALLMENT' || this.feeReductionAmount !== this.remainingAmount);

    return this.amount !== null &&
      this.amount !== undefined &&
      Number.isFinite(this.amount) &&
      this.amount > 0 &&
      discountIsValid &&
      paymentTypeIsValid &&
      !this.amountInputError &&
      !this.discountInputError &&
      !this.exceedsRemainingAmount;
  }

  get willBeFullyPaid(): boolean {

    return (
      this.isPaymentEntryValid &&
      this.feeReductionAmount > 0 &&
      this.remainingAfterPayment === 0
    );
  }

  get exceedsRemainingAmount(): boolean {

    return (
      this.feeReductionAmount >
      this.remainingAmount
    );
  }

  // ==================================================
  // DISCOUNT EVENTS
  // ==================================================

  onDiscountTypeChange(): void {

    this.errorMessage = '';

    if (this.discountType === 'NONE') {
      this.discountValue = 0;
      this.discountValueInput = '0.00';
      this.discountInputError = '';
    } else {
      this.discountValueInput = formatMoneyInput(this.discountValue ?? 0);
    }

    if (
      this.discountValue === null ||
      this.discountValue === undefined
    ) {
      this.discountValue = 0;
    }

    if (this.discountType !== 'NONE') this.onDiscountValueChange();

    /*
     * Full Payment automatically uses the
     * maximum amount that can be applied after
     * considering the discount.
     */
    if (this.paymentType === 'FULL_PAYMENT' && !this.discountInputError) {
      this.updateFullPaymentAmount();
    }

    this.cdr.detectChanges();
  }

  onDiscountValueChange(): void {

    this.errorMessage = '';

    const parsed = parseDecimalInput(this.discountValueInput, 'Discount');
    this.discountInputError = parsed.error;
    this.discountValue = parsed.value;

    if (!parsed.error && parsed.value !== null) {
      if (this.discountType === 'PERCENTAGE' && parsed.value > 100) {
        this.discountInputError = 'Percentage discount cannot exceed 100%.';
      } else if (this.discountType === 'FIXED_AMOUNT' && parsed.value > this.paymentAmount) {
        this.discountInputError = 'Fixed discount cannot exceed the payment amount.';
      }

    }

    if (!this.discountInputError && this.paymentType === 'FULL_PAYMENT') {
      this.updateFullPaymentAmount();
    }

    if (!this.discountInputError && this.discountType === 'FIXED_AMOUNT' &&
        parsed.value !== null && parsed.value > this.paymentAmount) {
      this.discountInputError = 'Fixed discount cannot exceed the payment amount.';
    }

    if (!this.discountInputError && this.feeReductionAmount > this.remainingAmount) {
      this.discountInputError = 'Payment amount plus discount cannot exceed the remaining balance.';
    } else if (!this.discountInputError && this.paymentType === 'INSTALLMENT' &&
        this.feeReductionAmount === this.remainingAmount) {
      this.discountInputError = 'Use Full Payment when the payment clears the complete remaining balance.';
    }

    this.cdr.detectChanges();
  }

  // ==================================================
  // PAYMENT TYPE
  // ==================================================

  onPaymentTypeChange(): void {

    this.errorMessage = '';

    if (this.paymentType === 'FULL_PAYMENT') {

      this.onDiscountValueChange();

    } else {

      this.amount = null;
      this.amountInput = '';
      this.amountInputError = '';
      this.onDiscountValueChange();
    }

    this.cdr.detectChanges();
  }

  onAmountChange(): void {
    this.errorMessage = '';

    const parsed = parseMoneyInput(this.amountInput, 'Payment amount');
    this.amountInputError = parsed.error;
    this.amount = parsed.value;
    if (!parsed.error && parsed.value !== null) {
      if (parsed.value <= 0) {
        this.amountInputError = 'Payment amount must be greater than ₹0.';
      } else if (parsed.value > this.remainingAmount) {
        this.amountInputError = 'Payment amount cannot exceed the remaining balance.';
      }
    }

    this.onDiscountValueChange();

    this.cdr.detectChanges();
  }

  /**
   * For Full Payment, calculate the collected amount
   * needed to completely clear the remaining fee.
   *
   * Example:
   *
   * Remaining = 10,000
   * Discount = 1,000
   * Collected = 9,000
   */
  private updateFullPaymentAmount(): void {

    if (this.discountType === 'NONE') {

      this.amount = this.remainingAmount;
      this.amountInput = formatMoneyInput(this.amount);
      return;
    }

    if (this.discountType === 'FIXED_AMOUNT') {

      const discount =
        this.roundMoney(
          Number(this.discountValue ?? 0)
        );

      this.amount = this.roundMoney(
        Math.max(
          0,
          this.remainingAmount - discount
        )
      );
      this.amountInput = formatMoneyInput(this.amount);

      return;
    }

    if (this.discountType === 'PERCENTAGE') {

      const percentage =
        this.roundMoney(
          Number(this.discountValue ?? 0)
        );

      if (percentage >= 100) {

        this.amount = 0;
        this.amountInput = formatMoneyInput(this.amount);
        return;
      }

      this.amount = this.roundMoney(
        this.remainingAmount /
        (1 + percentage / 100)
      );
      this.amountInput = formatMoneyInput(this.amount);
    }
  }

  // ==================================================
  // PAYMENT AMOUNT
  // ==================================================


  // ==================================================
  // SAVE PAYMENT
  // ==================================================

  savePayment(): void {

    if (this.pendingOperationNeedsReview) {
      this.errorMessage = 'Review this fee\'s payment history before clearing the saved retry or starting another payment.';
      this.showConfirmation = false;
      this.cdr.detectChanges();
      return;
    }

    if (this.studentFee && this.pendingOperation?.requestFingerprint &&
        JSON.stringify(this.buildPaymentRequest()) !== this.pendingOperation.requestFingerprint) {
      this.restorePendingPayment();
      this.errorMessage = 'A previous payment outcome is still uncertain. Its saved details were restored; submit them unchanged to reconcile before entering another payment.';
      this.showConfirmation = false;
      this.cdr.detectChanges();
      return;
    }

    this.errorMessage = '';

    if (this.discountInputError) {
      this.errorMessage = this.discountInputError;
      this.cdr.detectChanges();
      return;
    }

    if (this.amountInputError) {
      this.errorMessage = this.amountInputError;
      this.cdr.detectChanges();
      return;
    }

    if (this.amount === null || this.amount === undefined) {
      this.errorMessage = 'Payment amount is required.';
      this.cdr.detectChanges();
      return;
    }

    if (!this.studentFee) {

      this.errorMessage =
        'Student fee information is not available.';

      this.cdr.detectChanges();
      return;
    }

    if (this.studentFee.status === 'PAID' || this.remainingAmount <= 0) {
      this.errorMessage = 'This student fee is already fully paid.';
      this.cdr.detectChanges();
      return;
    }

    // ------------------------------------------------
    // DISCOUNT VALIDATION
    // ------------------------------------------------

    if (
      this.discountValue === null ||
      this.discountValue === undefined ||
      Number.isNaN(Number(this.discountValue))
    ) {

      this.errorMessage =
        'Discount value is required.';

      this.cdr.detectChanges();
      return;
    }

    this.discountValue =
      this.roundMoney(
        Number(this.discountValue)
      );

    if (this.discountValue < 0) {

      this.errorMessage =
        'Discount value cannot be negative.';

      this.cdr.detectChanges();
      return;
    }

    if (
      this.discountType === 'PERCENTAGE' &&
      this.discountValue > 100
    ) {

      this.errorMessage =
        'Percentage discount cannot exceed 100%.';

      this.cdr.detectChanges();
      return;
    }

    if (
      this.discountType === 'FIXED_AMOUNT' &&
      this.discountValue > this.paymentAmount
    ) {

      this.errorMessage =
        'Fixed discount cannot exceed the payment amount.';

      this.cdr.detectChanges();
      return;
    }

    // ------------------------------------------------
    // PAYMENT AMOUNT VALIDATION
    // ------------------------------------------------

    if (
      this.amount === null ||
      this.amount === undefined ||
      Number.isNaN(Number(this.amount))
    ) {

      this.errorMessage =
        'Payment amount is required.';

      this.cdr.detectChanges();
      return;
    }

    this.amount =
      this.roundMoney(
        Number(this.amount)
      );

    if (this.amount <= 0) {

      this.errorMessage =
        'Payment amount must be greater than ₹0.';

      this.cdr.detectChanges();
      return;
    }

    /*
     * Payment + discount cannot exceed
     * the current remaining fee.
     */
    if (this.exceedsRemainingAmount) {

      this.errorMessage =
        `Payment amount plus discount cannot exceed the remaining amount of ₹${this.remainingAmount.toFixed(2)}.`;

      this.cdr.detectChanges();
      return;
    }

    // ------------------------------------------------
    // PAYMENT DATE
    // ------------------------------------------------

    if (!this.paymentDate) {

      this.errorMessage =
        'Payment date is required.';

      this.cdr.detectChanges();
      return;
    }

    const today =
      new Date()
        .toISOString()
        .split('T')[0];

    if (this.paymentDate > today) {

      this.errorMessage =
        'Payment date cannot be in the future.';

      this.cdr.detectChanges();
      return;
    }

    // ------------------------------------------------
    // PAYMENT METHOD
    // ------------------------------------------------

    if (!this.paymentMethod) {

      this.errorMessage =
        'Please select a payment method.';

      this.cdr.detectChanges();
      return;
    }

    // ------------------------------------------------
    // PAYMENT TYPE
    // ------------------------------------------------

    if (!this.paymentType) {

      this.errorMessage =
        'Please select a payment type.';

      this.cdr.detectChanges();
      return;
    }

    /*
     * Full payment means the fee must become
     * completely paid after payment + discount.
     */
    if (
      this.paymentType === 'FULL_PAYMENT' &&
      this.feeReductionAmount !==
      this.remainingAmount
    ) {

      this.errorMessage =
        'For Full Payment, the payment plus discount must exactly clear the remaining amount.';

      this.cdr.detectChanges();
      return;
    }

    /*
     * Installment cannot clear the entire fee.
     */
    if (
      this.paymentType === 'INSTALLMENT' &&
      this.feeReductionAmount ===
      this.remainingAmount
    ) {

      this.errorMessage =
        'Use Full Payment when the payment plus discount clears the complete remaining amount.';

      this.cdr.detectChanges();
      return;
    }

    // ------------------------------------------------
    // NOTES
    // ------------------------------------------------

    if (
      this.notes &&
      this.notes.length > 500
    ) {

      this.errorMessage =
        'Notes cannot exceed 500 characters.';

      this.cdr.detectChanges();
      return;
    }

    // ------------------------------------------------
    // CONFIRMATION
    // ------------------------------------------------

    this.showConfirmation = true;

    this.cdr.detectChanges();
  }

  // ==================================================
  // CONFIRM PAYMENT
  // ==================================================

  confirmPayment(): void {

    if (this.saving) {
      return;
    }

    if (
      !this.studentFee ||
      this.amount === null ||
      this.amount === undefined
    ) {
      return;
    }

    this.showConfirmation = false;
    this.errorMessage = '';

    const request = this.buildPaymentRequest();

    const identitySubject = this.tokenService.getIdentitySubject();
    const role = this.tokenService.getRole();
    if (!identitySubject || role !== 'ADMIN' || this.pendingOperationCorrupt) {
      this.errorMessage = this.pendingOperationCorrupt
        ? 'A previous payment attempt needs review. Check the payment history before starting another payment.'
        : 'Unable to safely prepare this payment. Please sign in again and retry.';
      return;
    }

    const storageKey = this.pendingPaymentStorageKey(identitySubject, role);
    if (!storageKey) {
      this.errorMessage = 'Unable to safely prepare this payment. Please sign in again and retry.';
      return;
    }

    const currentFingerprint = JSON.stringify(request);
    let operation = this.pendingOperation;
    if (operation && (operation.identitySubject !== identitySubject ||
        operation.role !== role || operation.studentFeeId !== this.studentFee.id)) {
      // A component can outlive an auth transition in unusual navigation flows.
      // Never replay one user's uncertain operation under another user's session.
      operation = null;
      this.pendingOperation = null;
    }
    operation ??= this.readPendingPaymentOperation(identitySubject, role);
    if (this.pendingOperationCorrupt) {
      this.pendingOperationNeedsReview = true;
      this.errorMessage = 'A previous payment attempt needs review. Check the payment history before starting another payment.';
      return;
    }
    let requestToSend = request;
    let reconcilingChangedRequest = false;

    if (operation?.requestFingerprint) {
      try {
        requestToSend = JSON.parse(operation.requestFingerprint) as PaymentRequest;
      } catch {
        this.pendingOperationCorrupt = true;
        this.errorMessage = 'A previous payment attempt needs review. Check the payment history before starting another payment.';
        return;
      }
      reconcilingChangedRequest = currentFingerprint !== operation.requestFingerprint;
    } else {
      operation = {
        version: 2,
        identitySubject,
        role,
        studentFeeId: this.studentFee.id,
        idempotencyKey: operation?.idempotencyKey ?? globalThis.crypto.randomUUID(),
        requestFingerprint: currentFingerprint
      };
    }

    if (!this.storePendingPaymentOperation(storageKey, operation)) {
      this.errorMessage = 'Browser session storage is unavailable. The payment was not sent; enable it and retry.';
      return;
    }
    this.pendingOperation = operation;
    this.saving = true;

    this.api.post(
      API_ENDPOINTS.FEE_PAYMENTS.BASE,
      requestToSend,
      { headers: new HttpHeaders().set('Idempotency-Key', operation.idempotencyKey) }
    ).subscribe({

      next: (response: any) => {
        this.clearPendingIdempotencyKey();

        if (this.popupMode) {
          this.saving = false;
          this.saved.emit();
          return;
        }

        const paymentId: unknown = response?.data?.id;
        if (!this.isValidRecordId(paymentId)) {
          this.finishWithoutReceipt(
            'Payment was recorded successfully, but its receipt could not be opened. Review the payment history in Student Fee Details.'
          );
          return;
        }

        // Keep the form locked while resolving the receipt so a second submit
        // cannot create another payment during this follow-up request.
        this.receiptService.getByStudentFee(this.studentFee!.id).subscribe({
          next: (receipts) => {
            const receipt = Array.isArray(receipts)
              ? receipts.find((candidate: FeeReceipt) => candidate.paymentId === paymentId)
              : undefined;

            if (!receipt || !this.isValidRecordId(receipt.id)) {
              this.finishWithoutReceipt(
                'Payment was recorded successfully, but its receipt could not be opened. Review the payment history in Student Fee Details.'
              );
              return;
            }

            this.saving = false;
            this.feedbackService.show({
              kind: 'success',
              message: reconcilingChangedRequest
                ? 'The previous payment was confirmed. The changed details were not submitted.'
                : response?.message || 'Payment recorded successfully.',
              persistAcrossNavigation: true
            });

            this.router.navigate(
              ['/admin/fees/receipts', receipt.id],
              { queryParams: { studentFeeId: this.studentFee!.id } }
            );
          },
          error: () => {
            this.finishWithoutReceipt(
              'Payment was recorded successfully, but its receipt could not be opened. Review the payment history in Student Fee Details.'
            );
          }
        });
      },

      error: (error) => {

        this.saving = false;

        if ([400, 403, 404, 422].includes(Number(error?.status))) {
          this.clearPendingIdempotencyKey();
        }

        this.errorMessage = error?.status === 409
          ? 'This payment key is associated with different details. No new payment was sent. Review payment history before continuing.'
          : error?.error?.message || error?.message || 'Payment outcome is not confirmed. Retry without changing the payment details.';

        this.cdr.detectChanges();
      }
    });
  }

  private pendingPaymentStorageKey(identitySubject: string, role: string): string | null {
    return this.studentFee
      ? `cms.pendingFeePayment.v2.${encodeURIComponent(role)}.${encodeURIComponent(identitySubject)}.${this.studentFee.id}`
      : null;
  }

  private isValidRecordId(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
  }

  private finishWithoutReceipt(message: string): void {
    this.saving = false;
    this.feedbackService.show({
      kind: 'warning',
      message,
      persistAcrossNavigation: true
    });

    if (this.studentFee) {
      this.router.navigate(['/admin/fees/student-fees', this.studentFee.id]);
    }

    this.cdr.detectChanges();
  }

  private buildPaymentRequest(): PaymentRequest {
    return {
      studentFeeId: this.studentFee!.id,
      amount: this.roundMoney(Number(this.amount ?? 0)),
      paymentDate: this.paymentDate,
      paymentMethod: this.paymentMethod,
      paymentType: this.paymentType,
      discountType: this.discountType,
      discountValue: this.roundMoney(Number(this.discountValue ?? 0)),
      notes: this.notes?.trim() || null
    };
  }

  private readPendingPaymentOperation(
    identitySubject: string,
    role: string
  ): PendingPaymentOperation | null {
    if (!this.studentFee) return null;
    const storageKey = this.pendingPaymentStorageKey(identitySubject, role);
    if (!storageKey) return null;

    try {
      const serialized = globalThis.sessionStorage.getItem(storageKey);
      if (serialized) {
        const operation = JSON.parse(serialized) as PendingPaymentOperation;
        if (operation.version !== 2 ||
            operation.identitySubject !== identitySubject ||
            operation.role !== role ||
            operation.studentFeeId !== this.studentFee.id ||
            !/^[0-9a-f-]{36}$/i.test(operation.idempotencyKey) ||
            typeof operation.requestFingerprint !== 'string') {
          this.pendingOperationCorrupt = true;
          this.pendingOperationNeedsReview = true;
          return null;
        }
        const request = JSON.parse(operation.requestFingerprint) as PaymentRequest;
        if (request.studentFeeId !== this.studentFee.id) {
          this.pendingOperationCorrupt = true;
          this.pendingOperationNeedsReview = true;
          return null;
        }
        return operation;
      }

      // Phase 2B stored only a UUID, without the account identity or request
      // details. It cannot safely be associated with the current user after an
      // account switch, so require history review instead of guessing.
      const legacyKey = globalThis.sessionStorage.getItem(
        `cms.pendingFeePayment.${this.studentFee.id}`
      );
      if (legacyKey) {
        this.pendingOperationCorrupt = true;
        this.pendingOperationNeedsReview = true;
      }
      return null;
    } catch {
      this.pendingOperationCorrupt = true;
      this.pendingOperationNeedsReview = true;
      return null;
    }
  }

  private storePendingPaymentOperation(
    storageKey: string,
    operation: PendingPaymentOperation
  ): boolean {
    try {
      globalThis.sessionStorage.setItem(storageKey, JSON.stringify(operation));
      return true;
    } catch {
      return false;
    }
  }

  private restorePendingPayment(): void {
    const identitySubject = this.tokenService.getIdentitySubject();
    const role = this.tokenService.getRole();
    if (!identitySubject || role !== 'ADMIN') return;

    this.pendingOperation = this.readPendingPaymentOperation(identitySubject, role);
    if (!this.pendingOperation?.requestFingerprint) return;

    try {
      const request = JSON.parse(this.pendingOperation.requestFingerprint) as PaymentRequest;
      this.amount = request.amount;
      this.amountInput = formatMoneyInput(request.amount);
      this.paymentDate = request.paymentDate;
      this.paymentMethod = request.paymentMethod;
      this.paymentType = request.paymentType;
      this.discountType = request.discountType;
      this.discountValue = request.discountValue;
      this.discountValueInput = formatMoneyInput(request.discountValue);
      this.notes = request.notes ?? '';
    } catch {
      this.pendingOperationCorrupt = true;
      this.pendingOperationNeedsReview = true;
    }
  }

  clearPendingPaymentAfterHistoryReview(): void {
    if (!this.pendingOperationNeedsReview || !this.studentFee) return;

    const identitySubject = this.tokenService.getIdentitySubject();
    const role = this.tokenService.getRole();
    const storageKey = identitySubject && role === 'ADMIN'
      ? this.pendingPaymentStorageKey(identitySubject, role)
      : null;
    if (!storageKey) {
      this.errorMessage = 'Sign in as an Admin to resolve the previous payment attempt.';
      return;
    }

    try {
      globalThis.sessionStorage.removeItem(storageKey);
      globalThis.sessionStorage.removeItem(`cms.pendingFeePayment.${this.studentFee.id}`);
    } catch {
      this.errorMessage = 'The saved retry could not be cleared. Check browser session storage and try again.';
      return;
    }

    this.pendingOperation = null;
    this.pendingOperationCorrupt = false;
    this.pendingOperationNeedsReview = false;
    this.errorMessage = 'Saved retry cleared after your history review. A new submission will create a separate payment.';
  }

  private clearPendingIdempotencyKey(): void {
    const operation = this.pendingOperation;
    const storageKey = operation
      ? this.pendingPaymentStorageKey(operation.identitySubject, operation.role)
      : null;
    try {
      if (storageKey) globalThis.sessionStorage.removeItem(storageKey);
      if (this.studentFee) {
        globalThis.sessionStorage.removeItem(`cms.pendingFeePayment.${this.studentFee.id}`);
      }
    } catch {
      // The server outcome is definitive; inaccessible browser storage can be ignored.
    }
    this.pendingOperation = null;
    this.pendingOperationCorrupt = false;
    this.pendingOperationNeedsReview = false;
  }

  // ==================================================
  // CONFIRMATION
  // ==================================================

  cancelConfirmation(): void {

    this.showConfirmation = false;

    this.cdr.detectChanges();
  }

  // ==================================================
  // CANCEL
  // ==================================================
  cancel(): void {

    if (this.popupMode) {
      this.closePopup.emit();
      return;
    }

    this.router.navigate(['/admin/fees/student-fees']);
  }
  // ==================================================
  // MONEY
  // ==================================================

  private roundMoney(value: number): number {

    return Math.round(
      (Number(value) + Number.EPSILON) * 100
    ) / 100;
  }
}
