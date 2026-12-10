import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { ReceiptImageComponent } from './receipt-image.component';

describe('ReceiptImageComponent', () => {
  let api: { getBlob: ReturnType<typeof vi.fn> };
  let createObjectUrl: ReturnType<typeof vi.fn>;
  let revokeObjectUrl: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    api = { getBlob: vi.fn(() => of(new Blob(['image']))) };
    createObjectUrl = vi.fn(() => 'blob:receipt-image');
    revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectUrl });
    TestBed.configureTestingModule({
      imports: [ReceiptImageComponent],
      providers: [{ provide: ApiService, useValue: api }]
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads receipt media through the authenticated student ownership route', () => {
    const fixture = TestBed.createComponent(ReceiptImageComponent);
    fixture.componentRef.setInput('mediaPath', 'uploads/receipts/logo.png');
    fixture.componentRef.setInput('receiptId', 42);
    fixture.componentRef.setInput('mediaType', 'logo');
    fixture.componentRef.setInput('mediaOwner', 'student');
    fixture.detectChanges();

    expect(api.getBlob).toHaveBeenCalledWith('/student/fee-receipts/42/media/logo');
    expect(fixture.nativeElement.querySelector('img').getAttribute('src')).toBe('blob:receipt-image');

    fixture.destroy();
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:receipt-image');
  });

  it('loads admin settings through the authenticated settings route', () => {
    const fixture = TestBed.createComponent(ReceiptImageComponent);
    fixture.componentRef.setInput('mediaPath', 'uploads/receipts/signature.jpeg');
    fixture.componentRef.setInput('mediaType', 'signature');
    fixture.componentRef.setInput('mediaOwner', 'settings');
    fixture.detectChanges();

    expect(api.getBlob).toHaveBeenCalledWith('/receipt-settings/media/signature');
  });

  it('keeps receipt branding images within their original boxes', () => {
    const imageSizes = [
      ['receipt-logo', '48px', '48px'],
      ['receipt-badge', '42px', '42px'],
      ['receipt-signature', '110px', '45px'],
      ['signature-image', '145px', '55px'],
      ['receipt-stamp', '70px', '70px']
    ];

    for (const [imageClass, width, height] of imageSizes) {
      const fixture = TestBed.createComponent(ReceiptImageComponent);
      fixture.componentRef.setInput('mediaPath', 'uploads/receipts/branding.png');
      fixture.componentRef.setInput('receiptId', 42);
      fixture.componentRef.setInput('imageClass', imageClass);
      fixture.detectChanges();

      const image = fixture.nativeElement.querySelector('img') as HTMLImageElement;
      const style = getComputedStyle(image);
      expect(style.width).toBe(width);
      expect(style.height).toBe(height);
      expect(style.objectFit).toBe('contain');

      fixture.destroy();
    }
  });

  it('never renders a legacy external path directly', () => {
    const fixture = TestBed.createComponent(ReceiptImageComponent);
    fixture.componentRef.setInput('mediaPath', 'https://example.invalid/private-logo.png');
    fixture.componentRef.setInput('receiptId', 12);
    fixture.componentRef.setInput('mediaType', 'logo');
    fixture.componentRef.setInput('mediaOwner', 'admin');
    fixture.detectChanges();

    expect(api.getBlob).toHaveBeenCalledWith('/fee-receipts/12/media/logo');
    expect(fixture.nativeElement.querySelector('img')?.getAttribute('src')).not.toBe(
      'https://example.invalid/private-logo.png'
    );
  });
});
