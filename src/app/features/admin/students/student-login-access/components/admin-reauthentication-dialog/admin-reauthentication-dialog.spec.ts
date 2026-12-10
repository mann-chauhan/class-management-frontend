import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AdminReauthenticationDialogComponent } from './admin-reauthentication-dialog';

describe('AdminReauthenticationDialogComponent', () => {
  let fixture: ComponentFixture<AdminReauthenticationDialogComponent>;
  let component: AdminReauthenticationDialogComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminReauthenticationDialogComponent]
    }).compileComponents();

    fixture = TestBed.createComponent(AdminReauthenticationDialogComponent);
    component = fixture.componentInstance;
  });

  it('clears the password before emitting it to the parent', () => {
    const submitted = vi.fn();
    component.submitted.subscribe(submitted);
    component.password = 'admin-password';

    component.submit();

    expect(submitted).toHaveBeenCalledWith('admin-password');
    expect(component.password).toBe('');
    expect(component.showPassword).toBe(false);
  });

  it('prevents duplicate submission while busy', () => {
    const submitted = vi.fn();
    component.submitted.subscribe(submitted);
    component.password = 'admin-password';
    component.busy = true;

    component.submit();

    expect(submitted).not.toHaveBeenCalled();
    expect(component.password).toBe('admin-password');
  });

  it('clears the password on cancellation', () => {
    component.password = 'admin-password';
    component.showPassword = true;

    component.cancel();

    expect(component.password).toBe('');
    expect(component.showPassword).toBe(false);
  });

  it('explains conversion consequences in the reauthentication dialog', () => {
    component.operation = 'CONVERT_TO_QUICK_ACCESS';
    component.studentName = 'Password Student';

    expect(component.title).toContain('Convert');
    expect(component.description).toContain('Password login will no longer be available');
    expect(component.description.toLowerCase()).toContain('existing sessions will be revoked');
  });
});
