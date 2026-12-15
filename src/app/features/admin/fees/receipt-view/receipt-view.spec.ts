import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';

import { FeeReceipt } from '../models/fee-receipt.model';
import { ReceiptService } from '../services/receipt.service';
import { ReceiptViewComponent } from './receipt-view';

const originalWindowPrint = window.print;
const originalCreateObjectUrl = URL.createObjectURL;
const originalRevokeObjectUrl = URL.revokeObjectURL;

describe('ReceiptViewComponent', () => {
  let fixture: ComponentFixture<ReceiptViewComponent>;
  let component: ReceiptViewComponent;
  let receiptService: {
    getById: ReturnType<typeof vi.fn>;
    downloadPdf: ReturnType<typeof vi.fn>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let studentFeeId: string | null;

  const receipt: FeeReceipt = {
    id: 88,
    paymentId: 22,
    receiptNumber: 'RCP-88',
    issuedAt: '2026-12-15T10:00:00',
    institutionName: 'Campus Edge',
    institutionTagline: null,
    institutionAddress: null,
    institutionPhone: null,
    institutionEmail: null,
    institutionWebsite: null,
    receiptTitle: 'Fee Receipt',
    logoPath: null,
    signaturePath: null,
    signatureName: null,
    signatureDesignation: null,
    stampPath: null,
    badgePath: null,
    footerText: null,
    showAddress: false,
    showPhone: false,
    showEmail: false,
    showWebsite: false,
    primaryColor: '#2563eb',
    accentColor: '#64748b',
    backgroundColor: '#ffffff',
    studentName: 'Synthetic Student',
    studentRollNumber: 'S-1',
    academicYear: '2026-2027',
    className: 'Class 1',
    sectionName: 'A',
    originalFee: 1000,
    studentDiscount: 0,
    payableAmount: 1000,
    previousPaidAmount: 0,
    paymentAmount: 500,
    paymentDiscount: 0,
    totalPaidAmount: 500,
    remainingAmount: 500,
    paymentMethod: 'CASH',
    paymentType: 'INSTALLMENT',
    notes: null,
    status: 'VERIFIED',
    createdAt: '2026-12-15T10:00:00'
  };

  beforeEach(async () => {
    studentFeeId = null;
    receiptService = {
      getById: vi.fn(() => of(receipt)),
      downloadPdf: vi.fn()
    };
    router = { navigate: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [ReceiptViewComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: { get: () => '88' },
              queryParamMap: {
                get: (key: string) => key === 'studentFeeId' ? studentFeeId : null
              }
            }
          }
        },
        { provide: ReceiptService, useValue: receiptService },
        { provide: Router, useValue: router }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(ReceiptViewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalWindowPrint) {
      Object.defineProperty(window, 'print', { configurable: true, value: originalWindowPrint });
    } else {
      Reflect.deleteProperty(window, 'print');
    }
    if (originalCreateObjectUrl) {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectUrl });
    } else {
      Reflect.deleteProperty(URL, 'createObjectURL');
    }
    if (originalRevokeObjectUrl) {
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevokeObjectUrl });
    } else {
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });

  it('invokes browser printing from the loaded receipt Print button', () => {
    const print = vi.fn();
    Object.defineProperty(window, 'print', { configurable: true, value: print });
    fixture.detectChanges();

    const printButton = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>
    ).find(button => button.textContent?.trim() === 'Print');

    expect(printButton).toBeDefined();
    printButton!.click();
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('returns to the originating Student Fee Details for valid fee context', () => {
    studentFeeId = '57';

    component.goBack();

    expect(router.navigate).toHaveBeenCalledWith(['/admin/fees/student-fees', 57]);
  });

  it.each([null, '', 'invalid', '0', '-2', '1.5', '9007199254740992', 'https://example.invalid']) (
    'uses the existing fallback for missing or invalid fee context (%s)',
    (context) => {
      studentFeeId = context;

      component.goBack();

      expect(router.navigate).toHaveBeenCalledWith(['/admin/fees/student-fees']);
    }
  );

  it('downloads the existing receipt PDF and revokes its temporary object URL', () => {
    const pdf = new Blob(['synthetic receipt'], { type: 'application/pdf' });
    const createObjectUrl = vi.fn(() => 'blob:receipt-test');
    const revokeObjectUrl = vi.fn();
    let clickedHref = '';
    let downloadedFilename = '';
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectUrl });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clickedHref = this.href;
      downloadedFilename = this.download;
    });
    receiptService.downloadPdf.mockReturnValue(of(pdf));

    component.downloadPdf();

    expect(receiptService.downloadPdf).toHaveBeenCalledWith(88);
    expect(createObjectUrl).toHaveBeenCalledWith(pdf);
    expect(clickedHref).toBe('blob:receipt-test');
    expect(downloadedFilename).toBe('receipt-RCP-88.pdf');
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:receipt-test');
  });
});
