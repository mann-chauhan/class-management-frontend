import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { TokenService } from '../../../../core/auth/token.service';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { ApiService } from '../../../../core/services/api.service';
import { StudentFeeService } from '../services/student-fee.service';
import { ReceiptService } from '../services/receipt.service';
import { AddPayment } from './add-payment';

describe('AddPayment', () => {
  let fixture: ComponentFixture<AddPayment>;
  let component: AddPayment;
  let studentFeeService: { getById: ReturnType<typeof vi.fn> };
  let api: { post: ReturnType<typeof vi.fn> };
  let receiptService: { getByStudentFee: ReturnType<typeof vi.fn> };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let feedback: { show: ReturnType<typeof vi.fn> };
  let identitySubject: string;
  let role: string;

  const fee = { id: 1, remainingAmount: 500 } as any;

  beforeEach(() => {
    sessionStorage.clear();
    identitySubject = 'admin-user-1';
    role = 'ADMIN';
    api = { post: vi.fn() };
    studentFeeService = { getById: vi.fn().mockReturnValue(of({ data: fee })) };
    receiptService = { getByStudentFee: vi.fn().mockReturnValue(of([])) };
    router = { navigate: vi.fn() };
    feedback = { show: vi.fn() };
    TestBed.configureTestingModule({
      imports: [AddPayment],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => '1' } } } },
        { provide: Router, useValue: router },
        { provide: StudentFeeService, useValue: studentFeeService },
        { provide: ApiService, useValue: api },
        { provide: ReceiptService, useValue: receiptService },
        { provide: ActionFeedbackService, useValue: feedback },
        { provide: TokenService, useValue: {
          getIdentitySubject: () => identitySubject,
          getRole: () => role
        } }
      ]
    });
    fixture = TestBed.createComponent(AddPayment);
    component = fixture.componentInstance;
    component.studentFee = fee;
    component.amount = 100;
  });

  function createReloadedComponent(): AddPayment {
    const reloaded = TestBed.createComponent(AddPayment).componentInstance;
    reloaded.studentFee = fee;
    reloaded.amount = 500;
    (reloaded as any).restorePendingPayment();
    return reloaded;
  }

  it('requires amount before confirmation', () => {
    component.amount = null;
    component.savePayment();
    expect(component.showConfirmation).toBe(false);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('offers a safe retry when the initial fee lookup fails', () => {
    studentFeeService.getById
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of({ data: fee }));
    component.studentFee = null;

    fixture.detectChanges();

    expect(component.feeLoadFailed).toBe(true);
    const retry = fixture.nativeElement.querySelector('.payment-load-retry') as HTMLButtonElement;
    expect(retry).not.toBeNull();
    retry.click();
    fixture.detectChanges();

    expect(studentFeeService.getById).toHaveBeenCalledTimes(2);
    expect(component.feeLoadFailed).toBe(false);
    expect(component.studentFee).toEqual(fee);
    expect(fixture.nativeElement.querySelector('.payment-load-retry')).toBeNull();
  });

  it('accepts exact rupees and paise while rejecting invalid, negative, over-precision and over-balance entries', () => {
    component.amountInput = '125.45';
    component.onAmountChange();
    expect(component.amount).toBe(125.45);
    expect(component.amountInputError).toBe('');

    for (const input of ['', '-1', '1.234', '500.01', '12x']) {
      component.amountInput = input;
      component.onAmountChange();
      expect(component.amountInputError).not.toBe('');
      expect(component.isPaymentEntryValid).toBe(false);
    }
  });

  it('keeps payment discount separate from cash received in the live summary', () => {
    component.studentFee = { ...fee, paidAmount: 50 } as any;
    component.paymentType = 'INSTALLMENT';
    component.amountInput = '100.25';
    component.onAmountChange();
    component.discountType = 'FIXED_AMOUNT';
    component.onDiscountTypeChange();
    component.discountValueInput = '25.50';
    component.onDiscountValueChange();

    expect(component.amountCollected).toBe(100.25);
    expect(component.calculatedDiscountAmount).toBe(25.5);
    expect(component.feeReductionAmount).toBe(125.75);
    expect(component.totalPaidAfterPayment).toBe(150.25);
    expect(component.isPaymentEntryValid).toBe(true);
  });

  it('renders the validated summary as a vertical ledger and keeps discount outside total cash paid', () => {
    component.popupMode = true;
    fixture.detectChanges();
    component.studentFee = {
      ...fee,
      payableAmount: 1000,
      paidAmount: 150,
      remainingAmount: 500,
      status: 'REMAINING'
    } as any;
    component.paymentType = 'INSTALLMENT';
    component.amount = 100;
    component.amountInputError = '';
    component.discountType = 'FIXED_AMOUNT';
    component.discountValue = 25;
    component.discountInputError = '';
    fixture.changeDetectorRef.detectChanges();

    const preview: HTMLElement = fixture.nativeElement.querySelector('.payment-preview');
    expect(preview.textContent).toContain('Previous balance');
    expect(preview.textContent).toContain('Current payment · amount received');
    expect(preview.textContent).toContain('Payment discount · not cash received');
    expect(preview.textContent).toContain('Remaining balance after payment');
    expect(preview.textContent).toContain('Total paid after payment');
    expect(preview.textContent).toContain('₹500.00');
    expect(preview.textContent).toContain('₹100.00');
    expect(preview.textContent).toContain('₹25.00');
    expect(preview.textContent).toContain('₹375.00');
    expect(preview.textContent).toContain('₹250.00');
    expect(preview.querySelector('.preview-grid')).toBeNull();
    expect(preview.querySelector('.preview-arrow')).toBeNull();
    expect(component.totalPaidAfterPayment).toBe(250);
    expect(component.feeReductionAmount).toBe(125);
  });

  it('shows valid zero balance as a provisional settlement and hides that message for invalid input', () => {
    component.popupMode = true;
    fixture.detectChanges();
    component.studentFee = { ...fee, paidAmount: 200, remainingAmount: 500, status: 'REMAINING' } as any;
    component.paymentType = 'FULL_PAYMENT';
    component.amount = 475;
    component.amountInputError = '';
    component.discountType = 'FIXED_AMOUNT';
    component.discountValue = 25;
    component.discountInputError = '';
    fixture.changeDetectorRef.detectChanges();

    const preview: HTMLElement = fixture.nativeElement.querySelector('.payment-preview');
    expect(component.isPaymentEntryValid).toBe(true);
    expect(preview.querySelector('.preview-balance--settled')).not.toBeNull();
    expect(preview.querySelector('.preview-balance-copy > strong')?.textContent?.trim()).toBe('₹0.00');
    expect(preview.querySelector('.preview-balance-message--settled')?.textContent)
      .toContain('Fee will be fully settled after this payment is recorded');
    expect(preview.querySelector('.preview-balance-message--settled svg use')?.getAttribute('href'))
      .toBe('#sidebar-icon-check-circle');

    component.amountInputError = 'Payment amount is invalid.';
    fixture.changeDetectorRef.detectChanges();
    expect(component.isPaymentEntryValid).toBe(false);
    expect(preview.querySelector('.preview-balance--settled')).toBeNull();
    expect(preview.querySelector('.preview-invalid')?.textContent)
      .toContain('valid payment amount and discount');
    expect(preview.textContent).not.toContain('Fee will be fully settled');
  });

  it('keeps Record Payment disabled for invalid or pending-review states and while saving', () => {
    component.popupMode = true;
    fixture.detectChanges();
    component.amount = null;
    fixture.changeDetectorRef.detectChanges();
    let recordButton = fixture.nativeElement.querySelector('.form-actions .btn-primary') as HTMLButtonElement;
    expect(recordButton.disabled).toBe(true);

    component.amount = 100;
    component.amountInputError = '';
    component.pendingOperationNeedsReview = true;
    fixture.changeDetectorRef.detectChanges();
    recordButton = fixture.nativeElement.querySelector('.form-actions .btn-primary') as HTMLButtonElement;
    expect(recordButton.disabled).toBe(true);

    component.pendingOperationNeedsReview = false;
    component.saving = true;
    fixture.changeDetectorRef.detectChanges();
    recordButton = fixture.nativeElement.querySelector('.form-actions .btn-primary') as HTMLButtonElement;
    expect(recordButton.disabled).toBe(true);
    expect((fixture.nativeElement.querySelector('.form-actions .btn-secondary') as HTMLButtonElement).disabled).toBe(true);
  });

  it('switches full-payment and installment amounts without retaining stale entry text', () => {
    component.studentFee = { ...fee, remainingAmount: 500 } as any;
    component.amountInput = '125.00';
    component.onAmountChange();

    component.paymentType = 'FULL_PAYMENT';
    component.onPaymentTypeChange();
    expect(component.amount).toBe(500);
    expect(component.amountInput).toBe('500.00');

    component.paymentType = 'INSTALLMENT';
    component.onPaymentTypeChange();
    expect(component.amount).toBeNull();
    expect(component.amountInput).toBe('');

    component.amountInput = '500.00';
    component.onAmountChange();
    expect(component.isPaymentEntryValid).toBe(false);
    expect(component.discountInputError).toContain('Use Full Payment');

    component.paymentType = 'FULL_PAYMENT';
    component.onPaymentTypeChange();
    expect(component.discountInputError).toBe('');
    expect(component.isPaymentEntryValid).toBe(true);
  });

  it('reuses the existing full-payment discount calculation when switching discount types', () => {
    component.studentFee = { ...fee, remainingAmount: 1100 } as any;
    component.paymentType = 'FULL_PAYMENT';
    component.amount = 1100;
    component.amountInput = '1100.00';

    component.discountType = 'PERCENTAGE';
    component.onDiscountTypeChange();
    component.discountValueInput = '10';
    component.onDiscountValueChange();
    expect(component.amount).toBe(1000);
    expect(component.calculatedDiscountAmount).toBe(100);
    expect(component.isPaymentEntryValid).toBe(true);

    component.discountType = 'NONE';
    component.onDiscountTypeChange();
    expect(component.discountValue).toBe(0);
    expect(component.amount).toBe(1100);
    expect(component.calculatedDiscountAmount).toBe(0);
    expect(component.isPaymentEntryValid).toBe(true);
  });

  it('does not open confirmation for invalid text input', () => {
    component.amountInput = 'not money';
    component.onAmountChange();
    component.savePayment();

    expect(component.showConfirmation).toBe(false);
    expect(component.errorMessage).toContain('valid payment amount');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('does not accept a fee marked Paid even when its remaining field is inconsistent', () => {
    component.studentFee = { ...fee, status: 'PAID', remainingAmount: 10 } as any;
    component.amount = 5;
    component.savePayment();

    expect(component.showConfirmation).toBe(false);
    expect(component.errorMessage).toContain('already fully paid');
  });

  it('records payment only after confirmation and toasts in route mode', () => {
    api.post.mockReturnValue(of({ message: 'Paid', data: { id: 42 } }));
    receiptService.getByStudentFee.mockReturnValue(of([
      { id: 900, paymentId: 42 }
    ]));
    component.savePayment();
    expect(component.showConfirmation).toBe(true);
    component.confirmPayment();
    expect(api.post).toHaveBeenCalled();
    expect(receiptService.getByStudentFee).toHaveBeenCalledWith(1);
    expect(router.navigate).toHaveBeenCalledWith(
      ['/admin/fees/receipts', 900],
      { queryParams: { studentFeeId: 1 } }
    );
    expect(feedback.show).toHaveBeenCalledWith({
      kind: 'success', message: 'Paid', persistAcrossNavigation: true
    });
  });

  it('selects only the receipt whose paymentId matches the created payment', () => {
    api.post.mockReturnValue(of({ message: 'Paid', data: { id: 42 } }));
    receiptService.getByStudentFee.mockReturnValue(of([
      { id: 899, paymentId: 41 },
      { id: 900, paymentId: 42 }
    ]));

    component.confirmPayment();

    expect(router.navigate).toHaveBeenCalledWith(
      ['/admin/fees/receipts', 900],
      { queryParams: { studentFeeId: 1 } }
    );
  });

  it('returns to fee details when no receipt matches the confirmed payment id', () => {
    api.post.mockReturnValue(of({ message: 'Paid', data: { id: 42 } }));
    receiptService.getByStudentFee.mockReturnValue(of([
      { id: 899, paymentId: 41 }
    ]));

    component.confirmPayment();

    expect(router.navigate).toHaveBeenCalledWith(['/admin/fees/student-fees', 1]);
    expect(feedback.show).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'warning',
      message: expect.stringContaining('Payment was recorded successfully')
    }));
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('does not open a receipt or look up receipts when payment creation fails', () => {
    api.post.mockReturnValue(throwError(() => ({ status: 500, error: { message: 'Payment failed' } })));

    component.confirmPayment();

    expect(receiptService.getByStudentFee).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(component.errorMessage).toBe('Payment failed');
  });

  it('reports a saved payment and returns to fee details when receipt lookup fails without resubmitting', () => {
    api.post.mockReturnValue(of({ message: 'Paid', data: { id: 42 } }));
    receiptService.getByStudentFee.mockReturnValue(throwError(() => new Error('Receipt unavailable')));

    component.confirmPayment();

    expect(api.post).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/admin/fees/student-fees', 1]);
    expect(feedback.show).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'warning',
      message: expect.stringContaining('Payment was recorded successfully'),
      persistAcrossNavigation: true
    }));
    expect(component.errorMessage).not.toContain('Payment failed');
  });

  it('keeps duplicate submissions blocked while resolving a receipt', () => {
    const receiptRequest = new Subject<any[]>();
    api.post.mockReturnValue(of({ message: 'Paid', data: { id: 42 } }));
    receiptService.getByStudentFee.mockReturnValue(receiptRequest);

    component.confirmPayment();
    expect(component.saving).toBe(true);
    component.confirmPayment();
    expect(api.post).toHaveBeenCalledTimes(1);

    receiptRequest.next([{ id: 900, paymentId: 42 }]);
    receiptRequest.complete();
    expect(router.navigate).toHaveBeenCalledWith(
      ['/admin/fees/receipts', 900],
      { queryParams: { studentFeeId: 1 } }
    );
  });

  it('treats a missing payment id as a saved payment that needs history review', () => {
    api.post.mockReturnValue(of({ message: 'Paid', data: {} }));

    component.confirmPayment();

    expect(receiptService.getByStudentFee).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/admin/fees/student-fees', 1]);
    expect(feedback.show).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'warning',
      message: expect.stringContaining('Payment was recorded successfully')
    }));
  });

  it('restores the same scoped request and key after reload for an uncertain result', () => {
    api.post.mockReturnValue(throwError(() => ({ status: 0, message: 'Network error' })));
    component.confirmPayment();
    const firstKey = api.post.mock.calls[0][2].headers.get('Idempotency-Key');

    const reloaded = createReloadedComponent();
    expect(reloaded.amount).toBe(100);
    reloaded.confirmPayment();

    expect(api.post.mock.calls[1][1].amount).toBe(100);
    expect(api.post.mock.calls[1][2].headers.get('Idempotency-Key')).toBe(firstKey);
  });

  it('reconciles the original request before submitting changed details and retains protection on 409', () => {
    api.post.mockReturnValue(throwError(() => ({ status: 0, message: 'Network error' })));
    component.confirmPayment();
    const firstKey = api.post.mock.calls[0][2].headers.get('Idempotency-Key');

    component.amount = 125;
    api.post.mockReturnValue(throwError(() => ({ status: 409, error: { message: 'Conflict' } })));
    component.confirmPayment();

    expect(api.post.mock.calls[1][1].amount).toBe(100);
    expect(api.post.mock.calls[1][2].headers.get('Idempotency-Key')).toBe(firstKey);
    expect(component.errorMessage).toContain('No new payment was sent');
    expect(sessionStorage.getItem('cms.pendingFeePayment.v2.ADMIN.admin-user-1.1')).not.toBeNull();
  });

  it('restores pending details before showing the confirmation dialog after edits', () => {
    api.post.mockReturnValue(throwError(() => ({ status: 0, message: 'Network error' })));
    component.confirmPayment();
    component.amount = 125;

    component.savePayment();

    expect(component.amount).toBe(100);
    expect(component.showConfirmation).toBe(false);
    expect(component.errorMessage).toContain('saved details were restored');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(component.saving).toBe(false);
  });

  it('does not reuse another authenticated user’s pending operation', () => {
    api.post.mockReturnValue(throwError(() => ({ status: 0, message: 'Network error' })));
    component.confirmPayment();
    const firstKey = api.post.mock.calls[0][2].headers.get('Idempotency-Key');

    identitySubject = 'admin-user-2';
    const secondUser = createReloadedComponent();
    api.post.mockReturnValue(throwError(() => ({ status: 0, message: 'Network error' })));
    secondUser.confirmPayment();

    expect(api.post.mock.calls[1][2].headers.get('Idempotency-Key')).not.toBe(firstKey);
    expect(sessionStorage.getItem('cms.pendingFeePayment.v2.ADMIN.admin-user-2.1')).not.toBeNull();
  });

  it('does not reuse a legacy key that has no authenticated-user binding', () => {
    sessionStorage.setItem('cms.pendingFeePayment.1', '12345678-1234-4234-8234-123456789abc');
    api.post.mockReturnValue(throwError(() => ({ status: 0, message: 'Network error' })));
    component.confirmPayment();

    expect(api.post).not.toHaveBeenCalled();
    expect(component.errorMessage).toContain('previous payment attempt needs review');
    expect(component.pendingOperationNeedsReview).toBe(true);

    component.clearPendingPaymentAfterHistoryReview();
    expect(sessionStorage.getItem('cms.pendingFeePayment.1')).toBeNull();
    expect(component.pendingOperationNeedsReview).toBe(false);

    component.confirmPayment();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][2].headers.get('Idempotency-Key'))
      .not.toBe('12345678-1234-4234-8234-123456789abc');
    expect(component.saving).toBe(false);
  });

  it('does not replay an in-memory operation after the authenticated user changes', () => {
    api.post.mockReturnValue(throwError(() => ({ status: 0, message: 'Network error' })));
    component.confirmPayment();
    const firstKey = api.post.mock.calls[0][2].headers.get('Idempotency-Key');

    identitySubject = 'admin-user-2';
    api.post.mockReturnValue(throwError(() => ({ status: 0, message: 'Network error' })));
    component.confirmPayment();

    expect(api.post.mock.calls[1][2].headers.get('Idempotency-Key')).not.toBe(firstKey);
    expect(api.post.mock.calls[1][1].amount).toBe(100);
  });

  it('clears the pending operation only after a definitive success', () => {
    api.post.mockReturnValue(of({ message: 'Paid', data: { id: 42 } }));
    receiptService.getByStudentFee.mockReturnValue(of([{ id: 900, paymentId: 42 }]));
    component.confirmPayment();

    expect(sessionStorage.getItem('cms.pendingFeePayment.v2.ADMIN.admin-user-1.1')).toBeNull();
  });

  it('emits saved in popup mode without a child success toast', () => {
    component.popupMode = true;
    api.post.mockReturnValue(of({ message: 'Paid' }));
    const saved = vi.spyOn(component.saved, 'emit');
    component.confirmPayment();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(feedback.show).not.toHaveBeenCalled();
  });
});
