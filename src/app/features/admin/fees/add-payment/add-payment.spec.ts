import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { TokenService } from '../../../../core/auth/token.service';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { ApiService } from '../../../../core/services/api.service';
import { StudentFeeService } from '../services/student-fee.service';
import { ReceiptService } from '../services/receipt.service';
import { AddPayment } from './add-payment';

describe('AddPayment', () => {
  let component: AddPayment;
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
    receiptService = { getByStudentFee: vi.fn().mockReturnValue(of([])) };
    router = { navigate: vi.fn() };
    feedback = { show: vi.fn() };
    TestBed.configureTestingModule({
      imports: [AddPayment],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => '1' } } } },
        { provide: Router, useValue: router },
        { provide: StudentFeeService, useValue: { getById: vi.fn().mockReturnValue(of({ data: fee })) } },
        { provide: ApiService, useValue: api },
        { provide: ReceiptService, useValue: receiptService },
        { provide: ActionFeedbackService, useValue: feedback },
        { provide: TokenService, useValue: {
          getIdentitySubject: () => identitySubject,
          getRole: () => role
        } }
      ]
    });
    component = TestBed.createComponent(AddPayment).componentInstance;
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
