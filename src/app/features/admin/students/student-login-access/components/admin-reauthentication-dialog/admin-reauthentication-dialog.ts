import { A11yModule } from '@angular/cdk/a11y';
import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  Renderer2,
  SimpleChanges,
  ViewChild,
  inject
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { AdminLoginAccessOperation } from '../../models/student-login-access.model';

@Component({
  selector: 'app-admin-reauthentication-dialog',
  standalone: true,
  imports: [A11yModule, FormsModule],
  templateUrl: './admin-reauthentication-dialog.html',
  styleUrl: './admin-reauthentication-dialog.scss'
})
export class AdminReauthenticationDialogComponent
  implements AfterViewInit, OnChanges, OnDestroy {

  private static nextId = 0;
  private readonly renderer = inject(Renderer2);
  private removeEscapeListener?: () => void;
  private previouslyFocused: HTMLElement | null = null;
  private viewReady = false;
  private localValidationError = '';

  @ViewChild('dialog') private dialog?: ElementRef<HTMLElement>;
  @ViewChild('passwordInput') private passwordInput?: ElementRef<HTMLInputElement>;

  readonly titleId = `admin-reauthentication-title-${++AdminReauthenticationDialogComponent.nextId}`;
  readonly messageId = `admin-reauthentication-message-${AdminReauthenticationDialogComponent.nextId}`;

  @Input() visible = false;
  @Input() operation: AdminLoginAccessOperation | null = null;
  @Input() studentName = 'this student';
  @Input() busy = false;
  @Input() errorMessage = '';

  @Output() submitted = new EventEmitter<string>();
  @Output() cancelled = new EventEmitter<void>();

  password = '';
  showPassword = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['visible']) {
      return;
    }

    if (this.visible) {
      this.open();
    } else {
      this.close();
    }
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    if (this.visible) {
      this.focusDialog();
    }
  }

  ngOnDestroy(): void {
    this.clearPassword();
    this.removeEscapeListener?.();
  }

  get isRegeneration(): boolean {
    return this.operation === 'SECRET_CODE_REGENERATE';
  }

  get isConversion(): boolean {
    return this.operation === 'CONVERT_TO_QUICK_ACCESS';
  }

  get title(): string {
    if (this.isConversion) {
      return 'Confirm Admin Password to Convert';
    }
    return this.isRegeneration
      ? 'Confirm Admin Password to Regenerate'
      : 'Confirm Admin Password';
  }

  get description(): string {
    if (this.isConversion) {
      return `Enter your Admin password to convert ${this.studentName} to Institution Code and Security Code login. Password login will no longer be available and existing sessions will be revoked.`;
    }
    if (this.isRegeneration) {
      return `Enter your Admin password to create a new Secret Code for ${this.studentName}. The current code will stop being valid.`;
    }

    return `Enter your Admin password to reveal the current Secret Code for ${this.studentName}.`;
  }

  get resolvedErrorMessage(): string {
    return this.localValidationError || this.errorMessage;
  }

  submit(): void {
    if (this.busy) {
      return;
    }

    if (!this.password.trim()) {
      this.localValidationError = 'Admin password is required.';
      this.focusPasswordInput();
      return;
    }

    const password = this.password;
    this.clearPassword();
    this.localValidationError = '';
    this.submitted.emit(password);
  }

  cancel(): void {
    if (this.busy) {
      return;
    }

    this.clearPassword();
    this.localValidationError = '';
    this.cancelled.emit();
  }

  onOverlayClick(): void {
    this.cancel();
  }

  onPasswordChange(): void {
    this.localValidationError = '';
  }

  private open(): void {
    this.clearPassword();
    this.localValidationError = '';
    this.previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    this.removeEscapeListener?.();
    this.removeEscapeListener = this.renderer.listen(
      'document',
      'keydown',
      (event: KeyboardEvent) => {
        if (!this.visible || this.busy || event.key !== 'Escape') {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        this.cancel();
      }
    );

    if (this.viewReady) {
      this.focusDialog();
    }
  }

  private close(): void {
    this.removeEscapeListener?.();
    this.removeEscapeListener = undefined;
    this.clearPassword();
    this.localValidationError = '';

    const target = this.previouslyFocused;
    this.previouslyFocused = null;
    if (target && target.isConnected && !target.hasAttribute('disabled')) {
      queueMicrotask(() => target.focus());
    }
  }

  private focusDialog(): void {
    queueMicrotask(() => this.dialog?.nativeElement.focus());
  }

  private focusPasswordInput(): void {
    queueMicrotask(() => this.passwordInput?.nativeElement.focus());
  }

  private clearPassword(): void {
    this.password = '';
    this.showPassword = false;
  }
}
