import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  inject
} from '@angular/core';
import { Subscription } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

export type ReceiptMediaType = 'logo' | 'signature' | 'stamp' | 'badge';
export type ReceiptMediaOwner = 'admin' | 'student' | 'settings';

@Component({
  selector: 'app-receipt-image',
  standalone: true,
  imports: [CommonModule],
  template: `@if (imageUrl) { <img [src]="imageUrl" [alt]="alt" [class]="imageClass"> }`,
  styles: [`
    :host { display: contents; }

    img {
      display: block;
      width: 100%;
      height: 100%;
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }

    img.receipt-logo {
      width: 48px;
      height: 48px;
      flex: 0 0 48px;
    }

    img.receipt-badge {
      width: 42px;
      height: 42px;
      flex: 0 0 42px;
    }

    img.receipt-signature {
      width: 110px;
      height: 45px;
      flex: 0 0 110px;
    }

    img.signature-image {
      width: 145px;
      height: 55px;
      flex: 0 0 145px;
    }

    img.receipt-stamp {
      width: 70px;
      height: 70px;
      flex: 0 0 70px;
    }

    @media (max-width: 640px) {
      img.receipt-logo {
        width: 40px;
        height: 40px;
        flex-basis: 40px;
      }

      img.receipt-badge {
        width: 36px;
        height: 36px;
        flex-basis: 36px;
      }
    }
  `]
})
export class ReceiptImageComponent implements OnChanges, OnDestroy {
  @Input() mediaPath: string | null = null;
  @Input() receiptId: number | null = null;
  @Input() mediaType: ReceiptMediaType = 'logo';
  @Input() mediaOwner: ReceiptMediaOwner = 'admin';
  @Input() alt = '';
  @Input() imageClass = '';

  private readonly api = inject(ApiService);
  private readonly cdr = inject(ChangeDetectorRef);
  private request?: Subscription;
  private objectUrl: string | null = null;

  imageUrl = '';

  ngOnChanges(_changes: SimpleChanges): void {
    this.request?.unsubscribe();
    this.releaseObjectUrl();
    this.imageUrl = '';

    if (!this.mediaPath) return;

    if (this.mediaOwner !== 'settings' && !this.receiptId) return;

    const endpoint = this.mediaOwner === 'settings'
      ? `/receipt-settings/media/${this.mediaType}`
      : this.mediaOwner === 'student'
        ? `/student/fee-receipts/${this.receiptId}/media/${this.mediaType}`
        : `/fee-receipts/${this.receiptId}/media/${this.mediaType}`;

    this.request = this.api.getBlob(endpoint).subscribe({
      next: blob => {
        this.objectUrl = URL.createObjectURL(blob);
        this.imageUrl = this.objectUrl;
        this.cdr.markForCheck();
      },
      error: () => {
        this.imageUrl = '';
        this.cdr.markForCheck();
      }
    });
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
    this.releaseObjectUrl();
  }

  private releaseObjectUrl(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }
}
