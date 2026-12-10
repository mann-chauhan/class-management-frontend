import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';

import { StudentLoginAccessService } from './services/student-login-access.service';
import { StudentLoginAccessPanelComponent } from './student-login-access-panel';
import { LoginAccessStatusResponse } from './models/student-login-access.model';

describe('StudentLoginAccessPanelComponent', () => {
  let fixture: ComponentFixture<StudentLoginAccessPanelComponent>;
  let component: StudentLoginAccessPanelComponent;
  let service: {
    getStatus: ReturnType<typeof vi.fn>;
    reauthenticate: ReturnType<typeof vi.fn>;
    revealSecretCode: ReturnType<typeof vi.fn>;
    regenerateSecretCode: ReturnType<typeof vi.fn>;
  };
  let originalClipboard: PropertyDescriptor | undefined;

  const activeStatus: LoginAccessStatusResponse = {
    studentId: 11,
    loginMethod: 'PIN',
    quickAccessFeatureEnabled: true,
    eligible: true,
    credentialStatus: 'ACTIVE',
    credentialVersion: 12,
    createdAt: '2026-11-27T06:00:00',
    updatedAt: '2026-11-27T06:00:00',
    revokedAt: null
  };

  const futureExpiry = (): string =>
    new Date(Date.now() + 60_000).toISOString();

  beforeEach(async () => {
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    service = {
      getStatus: vi.fn(() => of(activeStatus)),
      reauthenticate: vi.fn(() => of({
        success: true,
        message: 'ok',
        data: { proof: 'proof-token', expiresAt: futureExpiry() }
      })),
      revealSecretCode: vi.fn(() => of({ secretCode: '001284' })),
      regenerateSecretCode: vi.fn(() => of({ secretCode: '001285' }))
    };

    await TestBed.configureTestingModule({
      imports: [StudentLoginAccessPanelComponent],
      providers: [
        { provide: StudentLoginAccessService, useValue: service }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(StudentLoginAccessPanelComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('studentId', 11);
    fixture.componentRef.setInput('studentName', 'Test Student');
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('loads status and exposes only actions allowed by the backend status', () => {
    expect(service.getStatus).toHaveBeenCalledWith(11);
    expect(component.status).toEqual(activeStatus);
    expect(component.canReveal).toBe(true);
    expect(component.canRegenerate).toBe(true);
  });

  it('reveals through the active Admin session and preserves a leading-zero Secret Code', () => {
    component.beginReveal();

    expect(service.reauthenticate).not.toHaveBeenCalled();
    expect(service.revealSecretCode).toHaveBeenCalledWith(11);
    expect(component.secretCode).toBe('001284');
  });

  it('confirms regeneration, uses the distinct operation, and refreshes status', () => {
    component.beginRegeneration();
    expect(component.regenerationConfirmationVisible).toBe(true);

    component.confirmRegeneration();

    expect(service.reauthenticate).not.toHaveBeenCalled();
    expect(service.regenerateSecretCode).toHaveBeenCalledWith(11);
    expect(service.getStatus).toHaveBeenCalledTimes(2);
    expect(component.secretCode).toBe('001285');
  });

  it('prevents duplicate reveal requests while one is pending', () => {
    const pending = new Subject<{ secretCode: string }>();
    service.revealSecretCode.mockReturnValue(pending.asObservable());

    component.beginReveal();
    component.beginReveal();

    expect(service.revealSecretCode).toHaveBeenCalledTimes(1);
    pending.complete();
  });

  it('reports operation failures without exposing security details', () => {
    service.revealSecretCode
      .mockReturnValueOnce(throwError(() => ({ status: 503 })))
      .mockReturnValueOnce(of({ secretCode: '009999' }));

    component.beginReveal();
    expect(component.secretCode).toBeNull();
    expect(component.actionError).toBe(
      'Security services are temporarily unavailable. Please try again later.'
    );

    component.beginReveal();

    expect(service.revealSecretCode).toHaveBeenCalledTimes(2);
    expect(component.secretCode).toBe('009999');
  });

  it('clears the displayed Secret Code when the student changes', () => {
    component.beginReveal();
    expect(component.secretCode).toBe('001284');

    fixture.componentRef.setInput('studentId', 12);
    fixture.detectChanges();

    expect(component.secretCode).toBeNull();
    expect(service.getStatus).toHaveBeenCalledWith(12);
  });

  it('clears the displayed Secret Code when it is closed', () => {
    component.beginReveal();
    expect(component.secretCode).toBe('001284');

    component.closeSecretCode();

    expect(component.secretCode).toBeNull();
  });

  it('copies the displayed Secret Code without persisting it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    component.beginReveal();
    await component.copySecretCode();

    expect(writeText).toHaveBeenCalledWith('001284');
    expect(component.secretCode).toBe('001284');
    expect(component.secretCodeCopyFeedback).toBe('Secret Code copied.');
  });

  it('automatically hides the displayed Secret Code after thirty seconds', () => {
    vi.useFakeTimers();

    component.beginReveal();
    expect(component.secretCode).toBe('001284');

    vi.advanceTimersByTime(30_000);

    expect(component.secretCode).toBeNull();
  });

  it('does not offer actions for a non-provisioned credential', () => {
    service.getStatus.mockReturnValue(of({
      ...activeStatus,
      credentialStatus: 'NOT_PROVISIONED'
    }));

    component.retryStatus();

    expect(component.canReveal).toBe(false);
    expect(component.canRegenerate).toBe(false);
  });

  it('maps security infrastructure failures to safe user feedback', () => {
    service.getStatus.mockReturnValue(throwError(() => ({ status: 503 })));

    component.retryStatus();

    expect(component.statusError).toBe(
      'Security services are temporarily unavailable. Please try again later.'
    );
  });

  it.each([
    [401, 'Your session has expired. Please log in again.'],
    [403, 'You do not have permission to perform this action.'],
    [429, 'Too many requests. Please try again later.'],
    [503, 'Security services are temporarily unavailable. Please try again later.']
  ])('maps session operation HTTP %s to safe feedback', (status, message) => {
    service.revealSecretCode.mockReturnValue(throwError(() => ({ status })));

    component.beginReveal();

    expect(component.actionError).toBe(message);
  });

  it('ignores a pending status response after the component is destroyed', () => {
    const pendingStatus = new Subject<LoginAccessStatusResponse>();
    service.getStatus.mockReturnValue(pendingStatus.asObservable());

    component.retryStatus();
    expect(component.status).toBeNull();

    fixture.destroy();
    pendingStatus.next({ ...activeStatus, credentialVersion: 99 });

    expect(component.status).toBeNull();
    expect(component.statusLoading).toBe(true);
  });

  it('does not repopulate the Secret Code when a protected response arrives after destruction', () => {
    const pendingOperation = new Subject<{ secretCode: string }>();
    service.revealSecretCode.mockReturnValue(pendingOperation.asObservable());

    component.beginReveal();
    expect(service.revealSecretCode).toHaveBeenCalledWith(11);

    fixture.destroy();
    pendingOperation.next({ secretCode: '001999' });

    expect(component.secretCode).toBeNull();
  });

  it('ignores stale responses and errors across an A-to-B-to-A student context cycle', () => {
    const statusRequests: Array<Subject<LoginAccessStatusResponse>> = [];
    service.getStatus.mockImplementation(() => {
      const request = new Subject<LoginAccessStatusResponse>();
      statusRequests.push(request);
      return request.asObservable();
    });

    component.retryStatus();
    fixture.componentRef.setInput('studentId', 12);
    fixture.detectChanges();
    fixture.componentRef.setInput('studentId', 11);
    fixture.detectChanges();

    expect(statusRequests).toHaveLength(3);
    statusRequests[0].next({ ...activeStatus, credentialVersion: 20 });
    statusRequests[1].error({ status: 503 });

    expect(component.status).toBeNull();
    expect(component.statusError).toBe('');

    statusRequests[2].next({ ...activeStatus, credentialVersion: 21 });

    expect(component.status?.credentialVersion).toBe(21);
    expect(component.statusError).toBe('');
  });

  it('does not let a stale protected-operation error mutate the current student context', () => {
    const pendingOperation = new Subject<{ secretCode: string }>();
    service.revealSecretCode.mockReturnValue(pendingOperation.asObservable());

    component.beginReveal();
    fixture.componentRef.setInput('studentId', 12);
    fixture.detectChanges();

    pendingOperation.error({ status: 503 });

    expect(component.actionError).toBe('');
    expect(component.secretCode).toBeNull();
  });

  it('keeps regeneration busy while the post-regeneration status refresh is pending', () => {
    const pendingStatusRefresh = new Subject<LoginAccessStatusResponse>();
    service.getStatus.mockReturnValue(pendingStatusRefresh.asObservable());

    component.beginRegeneration();
    component.confirmRegeneration();

    expect(component.secretCode).toBe('001285');
    expect(component.protectedOperationLoading).toBe(true);
    expect(component.status).toBeNull();
    expect(component.statusLoading).toBe(true);
    expect(component.canReveal).toBe(false);
    expect(component.canRegenerate).toBe(false);
    expect(service.regenerateSecretCode).toHaveBeenCalledTimes(1);

    pendingStatusRefresh.next({ ...activeStatus, credentialVersion: 13 });

    expect(component.protectedOperationLoading).toBe(false);
    expect(component.statusLoading).toBe(false);
    expect(component.status?.credentialVersion).toBe(13);
  });

  it('leaves actions unavailable after a failed regeneration status refresh and retries status only', () => {
    const pendingStatusRefresh = new Subject<LoginAccessStatusResponse>();
    service.getStatus
      .mockReturnValueOnce(pendingStatusRefresh.asObservable())
      .mockReturnValueOnce(of({ ...activeStatus, credentialVersion: 14 }));

    component.beginRegeneration();
    component.confirmRegeneration();
    pendingStatusRefresh.error({ status: 503 });

    expect(component.protectedOperationLoading).toBe(false);
    expect(component.status).toBeNull();
    expect(component.canReveal).toBe(false);
    expect(component.canRegenerate).toBe(false);
    expect(component.statusError).toBe(
      'Security services are temporarily unavailable. Please try again later.'
    );

    component.retryStatus();

    expect(service.regenerateSecretCode).toHaveBeenCalledTimes(1);
    expect(service.getStatus).toHaveBeenCalledTimes(3);
    expect(component.status?.credentialVersion).toBe(14);
  });
});
