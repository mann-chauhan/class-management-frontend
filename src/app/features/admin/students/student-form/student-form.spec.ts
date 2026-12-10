import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';

import { AcademicYearService } from '../../academic/academic-years/services/academic-year.service';
import { BoardMediumService } from '../../academic/board-media/services/board-medium.service';
import { BranchService } from '../../academic/branches/services/branch.service';
import { ClassService } from '../../academic/classes/class.service';
import { SchoolService } from '../../academic/schools/services/school.service';
import { SectionService } from '../../academic/classes/section.service';
import { FeeStructureService } from '../../fees/services/fee-structure.service';
import { StudentService } from '../services/student.service';
import { StudentForm } from './student-form';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { StudentLoginAccessService } from '../student-login-access/services/student-login-access.service';

describe('StudentForm initial school performance', () => {
  let fixture: ComponentFixture<StudentForm>;
  let component: StudentForm;
  let studentService: {
    createStudent: ReturnType<typeof vi.fn>;
    updateStudent: ReturnType<typeof vi.fn>;
    getStudentCreationAvailability: ReturnType<typeof vi.fn>;
  };
  let schoolService: {
    getAll: ReturnType<typeof vi.fn>;
    getActiveSchools: ReturnType<typeof vi.fn>;
  };
  let feedbackService: { show: ReturnType<typeof vi.fn> };
  let loginAccessService: { getStatus: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    studentService = {
      createStudent: vi.fn(() => of({})),
      updateStudent: vi.fn(() => of({})),
      getStudentCreationAvailability: vi.fn(() => of({
        data: { available: true, message: 'Student creation is available.' }
      }))
    };
    schoolService = {
      getAll: vi.fn(() => of({ data: { content: [] } })),
      getActiveSchools: vi.fn(() => of({
        data: { content: [], totalPages: 0 }
      }))
    };
    feedbackService = { show: vi.fn() };
    loginAccessService = {
      getStatus: vi.fn(() => of({
        studentId: 21,
        loginMethod: 'PASSWORD',
        quickAccessFeatureEnabled: false,
        eligible: false,
        credentialStatus: null,
        credentialVersion: null,
        createdAt: null,
        updatedAt: null,
        revokedAt: null
      }))
    };

    await TestBed.configureTestingModule({
      imports: [StudentForm],
      providers: [
        { provide: StudentService, useValue: studentService },
        { provide: SchoolService, useValue: schoolService },
        { provide: AcademicYearService, useValue: { getAll: vi.fn(() => of({ data: { content: [] } })) } },
        { provide: BoardMediumService, useValue: { getAll: vi.fn(() => of({ content: [] })) } },
        { provide: BranchService, useValue: { getAll: vi.fn(() => of({ content: [] })) } },
        { provide: ClassService, useValue: { getClasses: vi.fn(() => of({ data: [] })) } },
        { provide: SectionService, useValue: { getSections: vi.fn(() => of({ data: [] })) } },
        { provide: FeeStructureService, useValue: { getAll: vi.fn(() => of([])) } },
        {
          provide: Router,
          useValue: { navigate: vi.fn() }
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: vi.fn(() => null) } } }
        },
        { provide: ActionFeedbackService, useValue: feedbackService },
        { provide: StudentLoginAccessService, useValue: loginAccessService }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(StudentForm);
    component = fixture.componentInstance;
    component.popupMode = true;
    component.studentCreationAvailable = true;
  });

  it('starts with no initial records and omits the collection from creation payloads', () => {
    fillValidCreateForm();
    component.studentForm.get('schoolId')?.setValue(null);

    component.onSubmit();

    const request = studentService.createStudent.mock.calls[0][0];
    expect(component.initialPerformanceRecords.length).toBe(0);
    expect(request).not.toHaveProperty('schoolPerformanceRecords');
  });

  it('allows optional email and never sends a manually entered password', () => {
    fillValidCreateForm();
    component.studentForm.get('email')?.setValue('');

    component.onSubmit();

    const request = studentService.createStudent.mock.calls[0][0];
    expect(request.email).toBeNull();
    expect(request).not.toHaveProperty('password');
    expect(fixture.nativeElement.querySelector('#password')).toBeNull();
  });

  it('keeps create disabled and avoids POST when availability is false', () => {
    component.isEditMode = false;
    component.studentCreationAvailable = false;
    component.studentCreationAvailabilityMessage =
      'Student Quick Access student creation is temporarily unavailable.';

    fillValidCreateForm();
    component.onSubmit();

    expect(studentService.createStudent).not.toHaveBeenCalled();
    expect(component.errorMessage).toContain('temporarily unavailable');
  });

  it('refreshes creation availability through the read-only status endpoint', () => {
    component.isEditMode = false;
    studentService.getStudentCreationAvailability.mockReturnValue(of({
      data: { available: false, message: 'Unavailable for this environment.' }
    }));

    component.refreshStudentCreationAvailability();

    expect(studentService.getStudentCreationAvailability).toHaveBeenCalledTimes(1);
    expect(component.studentCreationAvailable).toBe(false);
    expect(component.studentCreationAvailabilityMessage).toBe('Unavailable for this environment.');
  });

  it('hides the editable form while availability is being checked', () => {
    component.isEditMode = false;
    component.studentCreationAvailable = false;
    component.studentCreationAvailabilityLoading = true;
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Checking student creation');
  });

  it('shows loading on the first popup render and reveals the form when readiness succeeds', () => {
    const pending = new Subject<unknown>();
    studentService.getStudentCreationAvailability.mockReturnValue(pending.asObservable());
    component.popupMode = true;
    component.studentCreationAvailable = false;

    fixture.detectChanges();

    expect(studentService.getStudentCreationAvailability).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('Checking student creation');
    expect(fixture.nativeElement.querySelector('form')).toBeNull();

    pending.next({ data: { available: true, message: 'Ready.' } });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
  });

  it('replaces the editable form with the unavailable state and styled actions', () => {
    component.isEditMode = false;
    component.studentCreationAvailable = false;
    component.studentCreationAvailabilityMessage = 'Student Quick Access is disabled.';
    studentService.getStudentCreationAvailability.mockReturnValue(of({
      data: { available: false, message: 'Student Quick Access is disabled.' }
    }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Student creation is currently unavailable');
    expect(fixture.nativeElement.textContent).toContain('New student accounts use Institution Code and Security Code');
    expect(fixture.nativeElement.querySelector('.availability-retry')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.cancel-btn')).not.toBeNull();
  });

  it('prevents duplicate availability retries while the first request is pending', () => {
    const pending = new Subject<unknown>();
    studentService.getStudentCreationAvailability.mockReturnValue(pending.asObservable());
    component.isEditMode = false;
    component.studentCreationAvailable = false;

    component.refreshStudentCreationAvailability();
    component.refreshStudentCreationAvailability();

    expect(studentService.getStudentCreationAvailability).toHaveBeenCalledTimes(1);
    pending.next({ data: { available: true, message: 'Student creation is available.' } });
    pending.complete();
  });

  it('renders the form only after availability succeeds', () => {
    component.isEditMode = false;
    component.studentCreationAvailable = false;
    studentService.getStudentCreationAvailability.mockReturnValue(of({
      data: { available: true, message: 'Student creation is available.' }
    }));

    component.refreshStudentCreationAvailability();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
  });

  it('uses a safe message when the availability request fails', () => {
    component.isEditMode = false;
    component.studentCreationAvailable = false;
    studentService.getStudentCreationAvailability.mockReturnValue(throwError(() => ({
      status: 503,
      error: { message: 'Redis password=super-secret internal diagnostic' }
    })));

    component.refreshStudentCreationAvailability();
    fixture.detectChanges();

    expect(component.studentCreationAvailabilityError)
      .toBe('Quick Access provisioning is currently unavailable in this runtime.');
    expect(fixture.nativeElement.textContent)
      .toContain('Could not verify student creation availability');
    expect(fixture.nativeElement.textContent).not.toContain('super-secret');
  });

  it('cancels a late availability response when the Add Student dialog is destroyed', () => {
    const pending = new Subject<unknown>();
    studentService.getStudentCreationAvailability.mockReturnValue(pending.asObservable());
    component.refreshStudentCreationAvailability();

    expect(pending.observed).toBe(true);
    fixture.destroy();

    expect(pending.observed).toBe(false);
    pending.next({ data: { available: true } });
    expect(component.studentCreationAvailable).toBe(false);
  });

  it('disables dependent academic fields and enforces backend field lengths', () => {
    fixture.detectChanges();

    expect((fixture.nativeElement.querySelector('#classId') as HTMLSelectElement).disabled).toBe(true);
    expect((fixture.nativeElement.querySelector('#sectionId') as HTMLSelectElement).disabled).toBe(true);

    component.studentForm.get('academicYearId')?.setValue(1);
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('#classId') as HTMLSelectElement).disabled).toBe(false);
    expect((fixture.nativeElement.querySelector('#sectionId') as HTMLSelectElement).disabled).toBe(true);

    component.studentForm.get('classId')?.setValue(2);
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('#sectionId') as HTMLSelectElement).disabled).toBe(false);

    component.studentForm.get('name')?.setValue('n'.repeat(256));
    component.studentForm.get('phone')?.setValue('1'.repeat(21));
    component.studentForm.get('address')?.setValue('a'.repeat(256));
    expect(component.studentForm.get('name')?.hasError('maxlength')).toBe(true);
    expect(component.studentForm.get('phone')?.hasError('maxlength')).toBe(true);
    expect(component.studentForm.get('address')?.hasError('maxlength')).toBe(true);
  });

  it('ignores stale class responses after the academic year changes', () => {
    const firstResponse = new Subject<{ data: unknown[] }>();
    const secondResponse = new Subject<{ data: unknown[] }>();
    const classService = TestBed.inject(ClassService) as unknown as {
      getClasses: ReturnType<typeof vi.fn>;
    };
    classService.getClasses
      .mockReset()
      .mockReturnValueOnce(firstResponse)
      .mockReturnValueOnce(secondResponse);

    component.studentForm.get('academicYearId')?.setValue(1);
    component.onAcademicYearChange();
    component.studentForm.get('academicYearId')?.setValue(2);
    component.onAcademicYearChange();

    secondResponse.next({ data: [{ id: 22, name: 'Class 2', academicYearId: 2 }] });
    firstResponse.next({ data: [{ id: 11, name: 'Class 1', academicYearId: 1 }] });

    expect(component.filteredClasses.map(classroom => classroom.id)).toEqual([22]);
  });

  it('clamps discount input before calculating the final payable amount', () => {
    component.feeStructure = { feeAmount: 1000 } as any;
    component.discountType = 'PERCENTAGE';
    component.discountValue = 150;

    component.onDiscountValueChange();

    expect(component.discountValue).toBe(100);
    expect(component.discountAmount).toBe(1000);
    expect(component.payableAmount).toBe(0);
  });

  it('maps one or more records without child school IDs and trims exam names', () => {
    fillValidCreateForm();
    addRecord({ examName: '  Final Exam  ', examDate: '2026-10-31' });
    addRecord({ examName: 'Midterm', examDate: null, maximumMarks: 80, obtainedMarks: 64 });

    component.onSubmit();

    expect(studentService.createStudent).toHaveBeenCalledWith(expect.objectContaining({
      schoolPerformanceRecords: [
        {
          examName: 'Final Exam',
          examDate: '2026-10-31',
          maximumMarks: 100,
          obtainedMarks: 75
        },
        {
          examName: 'Midterm',
          examDate: null,
          maximumMarks: 80,
          obtainedMarks: 64
        }
      ]
    }));
    expect(studentService.createStudent.mock.calls[0][0].schoolPerformanceRecords
      .every((record: { schoolId?: number }) => record.schoolId === undefined)).toBe(true);
  });

  it('blocks adding an initial record until the top-level school is selected', () => {
    expect(component.canAddInitialPerformanceRecord()).toBe(false);

    component.addInitialPerformanceRecord();

    expect(component.initialPerformanceRecords.length).toBe(0);
    expect(component.initialPerformanceNotice).toContain('Select the student\'s school');
  });

  it('displays the selected top-level school as the inherited school for every record', () => {
    const centralSchool = { id: 4, name: 'Central School', code: 'CS', address: null, phone: null, email: null, isActive: true, createdAt: '', updatedAt: '' };
    schoolService.getAll.mockReturnValue(of({ data: { content: [centralSchool] } }));
    component.studentForm.get('schoolId')?.setValue(4);
    component.addInitialPerformanceRecord();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('select[id^="performance-school-"]')).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('.inherited-school-value').textContent).toContain('Central School');
  });

  it('restores the previous school when a pending-record school change is cancelled', () => {
    component.popupMode = true;
    component.ngOnInit();
    component.studentForm.get('schoolId')?.setValue(4);
    component.addInitialPerformanceRecord();
    component.studentForm.get('schoolId')?.setValue(5);
    expect(component.schoolChangeDialogOpen).toBe(true);
    component.cancelSchoolChange();

    expect(component.studentForm.get('schoolId')?.value).toBe(4);
  });

  it('renders contextual school-change confirmation controls and keeps the previous selection pending confirmation', () => {
    component.popupMode = true;
    component.ngOnInit();
    component.studentForm.get('schoolId')?.setValue(4);
    component.addInitialPerformanceRecord();
    component.studentForm.get('schoolId')?.setValue(5);
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Change student school?');
    expect(dialog.textContent).toContain('pending initial exam records');
    expect(dialog.querySelector('.confirm-button')).toBeTruthy();
    expect(dialog.querySelector('.cancel-button')).toBeTruthy();
    expect(component.studentForm.get('schoolId')?.value).toBe(4);
  });

  it('reopens cleanly after cancelling a school-change confirmation', () => {
    component.popupMode = true;
    component.ngOnInit();
    component.studentForm.get('schoolId')?.setValue(4);
    component.addInitialPerformanceRecord();
    component.studentForm.get('schoolId')?.setValue(5);
    component.cancelSchoolChange();
    component.studentForm.get('schoolId')?.setValue(6);

    expect(component.schoolChangeDialogOpen).toBe(true);
    expect(component.pendingSchoolId).toBe(6);
    expect(component.initialPerformanceRecords.length).toBe(1);
  });

  it('accepts a confirmed school change for all pending records', () => {
    component.popupMode = true;
    component.ngOnInit();
    component.studentForm.get('schoolId')?.setValue(4);
    component.addInitialPerformanceRecord();
    component.addInitialPerformanceRecord();
    component.studentForm.get('schoolId')?.setValue(5);
    component.confirmSchoolChange();

    expect(component.studentForm.get('schoolId')?.value).toBe(5);
  });

  it('removes a record before submission', () => {
    fillValidCreateForm();
    addRecord({ examName: 'First' });
    addRecord({ examName: 'Second' });

    component.removeInitialPerformanceRecord(0);
    component.onSubmit();

    const request = studentService.createStudent.mock.calls[0][0];
    expect(request.schoolPerformanceRecords).toHaveLength(1);
    expect(request.schoolPerformanceRecords[0].examName).toBe('Second');
  });

  it('rejects invalid marks and exam names before creating the student', () => {
    fillValidCreateForm();
    addRecord({
      examName: 'x'.repeat(161),
      maximumMarks: 100,
      obtainedMarks: 101
    });

    component.onSubmit();

    expect(studentService.createStudent).not.toHaveBeenCalled();
    expect(component.initialPerformanceRecords.at(0).invalid).toBe(true);
  });

  it('revalidates obtained marks when maximum marks changes', () => {
    component.studentForm.get('schoolId')?.setValue(1);
    addRecord({ maximumMarks: 100, obtainedMarks: 90 });
    const record = component.initialPerformanceRecords.at(0);

    expect(record.valid).toBe(true);

    record.get('maximumMarks')?.setValue(80);

    expect(record.hasError('obtainedExceedsMaximum')).toBe(true);
    expect(record.invalid).toBe(true);
  });

  it('caps the initial record collection at 50 records', () => {
    component.studentForm.get('schoolId')?.setValue(1);
    for (let index = 0; index < 51; index += 1) {
      component.addInitialPerformanceRecord();
    }

    expect(component.initialPerformanceRecords.length).toBe(50);
  });

  it('does not add initial records to edit requests', () => {
    component.isEditMode = true;
    component.studentId = 21;
    (component as unknown as { loadEditFormState: () => void }).loadEditFormState();
    component.studentForm.patchValue({
      rollNumber: '26S001',
      name: 'Student',
      email: 'student@example.com',
      academicYearId: 1,
      classId: 2,
      sectionId: 3
    });

    component.onSubmit();

    const request = studentService.updateStudent.mock.calls[0][1];
    expect(request).not.toHaveProperty('schoolPerformanceRecords');
  });

  it('keeps email required when editing a PASSWORD student', () => {
    component.isEditMode = true;
    component.studentId = 21;
    loginAccessService.getStatus.mockReturnValue(of({
      studentId: 21,
      loginMethod: 'PASSWORD',
      quickAccessFeatureEnabled: false,
      eligible: false,
      credentialStatus: null,
      credentialVersion: null,
      createdAt: null,
      updatedAt: null,
      revokedAt: null
    }));
    (component as unknown as { loadEditFormState: () => void }).loadEditFormState();
    component.studentForm.patchValue({
      rollNumber: '26S001',
      name: 'Student',
      email: '',
      academicYearId: 1,
      classId: 2,
      sectionId: 3
    });

    component.onSubmit();

    expect(component.studentForm.get('email')?.hasError('required')).toBe(true);
    expect(studentService.updateStudent).not.toHaveBeenCalled();
  });

  it('allows a PIN student to be edited without email and sends null', () => {
    component.isEditMode = true;
    component.studentId = 21;
    loginAccessService.getStatus.mockReturnValue(of({
      studentId: 21,
      loginMethod: 'PIN',
      quickAccessFeatureEnabled: true,
      eligible: true,
      credentialStatus: 'ACTIVE',
      credentialVersion: 1,
      createdAt: null,
      updatedAt: null,
      revokedAt: null
    }));
    (component as unknown as { loadEditFormState: () => void }).loadEditFormState();
    component.studentForm.patchValue({
      rollNumber: '26S001',
      name: 'Student',
      email: '',
      academicYearId: 1,
      classId: 2,
      sectionId: 3
    });

    component.onSubmit();

    expect(studentService.updateStudent).toHaveBeenCalledWith(
      21,
      expect.objectContaining({ email: null })
    );
  });

  it('emits one non-persistent success feedback for popup create', () => {
    fillValidCreateForm();

    component.onSubmit();

    expect(feedbackService.show).toHaveBeenCalledTimes(1);
    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success',
      message: 'Student created successfully.',
      persistAcrossNavigation: false
    });
  });

  it('shows persistent success feedback for standalone update', () => {
    component.popupMode = false;
    component.isEditMode = true;
    component.studentId = 21;
    (component as unknown as { loadEditFormState: () => void }).loadEditFormState();
    component.studentForm.patchValue({
      rollNumber: '26S001',
      name: 'Student',
      email: 'student@example.com',
      academicYearId: 1,
      classId: 2,
      sectionId: 3
    });

    component.onSubmit();

    expect(feedbackService.show).toHaveBeenCalledWith({
      kind: 'success',
      message: 'Student updated successfully.',
      persistAcrossNavigation: true
    });
  });

  it('prevents duplicate submissions while the create request is pending', () => {
    const pending = new Subject<unknown>();
    studentService.createStudent.mockReturnValue(pending.asObservable());
    fillValidCreateForm();

    component.onSubmit();
    component.onSubmit();

    expect(studentService.createStudent).toHaveBeenCalledTimes(1);
    pending.error({ error: { details: { password: 'secret' } } });
    expect(component.errorMessages).toEqual(['Failed to create student.']);
    expect(component.errorMessages.join(' ')).not.toContain('secret');
  });

  it('explains when Quick Access provisioning is disabled', () => {
    fillValidCreateForm();
    studentService.createStudent.mockReturnValueOnce(
      throwError(() => ({
        status: 503,
        error: { message: 'Student Quick Access is temporarily unavailable' }
      }))
    );

    component.onSubmit();

    expect(component.errorMessage).toBe(
      'Student Quick Access is not enabled yet. Student creation is temporarily unavailable.'
    );
    expect(component.studentForm.get('name')?.value).toBe('Student');
    expect(component.saving).toBe(false);
  });

  it('preserves the duplicate-email conflict message', () => {
    fillValidCreateForm();
    studentService.createStudent.mockReturnValueOnce(
      throwError(() => ({
        status: 409,
        error: { message: 'Email already exists' }
      }))
    );

    component.onSubmit();

    expect(component.errorMessage).toBe('Email already exists');
  });

  it('preserves values and uses inline feedback after update failure', () => {
    component.isEditMode = true;
    component.studentId = 21;
    (component as unknown as { loadEditFormState: () => void }).loadEditFormState();
    component.studentForm.patchValue({ name: 'Updated Student', rollNumber: '26S001', email: 'student@example.com', academicYearId: 1, classId: 2, sectionId: 3 });
    studentService.updateStudent.mockReturnValue(throwError(() => ({ error: { details: { password: 'secret' } } })));

    component.onSubmit();

    expect(component.studentForm.get('name')?.value).toBe('Updated Student');
    expect(component.errorMessage).toBe('Failed to update student.');
    expect(component.saving).toBe(false);
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  it('prevents duplicate update submissions', () => {
    const pending = new Subject<unknown>();
    component.isEditMode = true;
    component.studentId = 21;
    (component as unknown as { loadEditFormState: () => void }).loadEditFormState();
    component.studentForm.patchValue({ name: 'Updated Student', rollNumber: '26S001', email: 'student@example.com', academicYearId: 1, classId: 2, sectionId: 3 });
    studentService.updateStudent.mockReturnValue(pending.asObservable());

    component.onSubmit();
    component.onSubmit();

    expect(studentService.updateStudent).toHaveBeenCalledTimes(1);
  });

  it('keeps validation errors local and does not submit an invalid form', () => {
    component.onSubmit();

    expect(studentService.createStudent).not.toHaveBeenCalled();
    expect(component.errorMessages.length).toBeGreaterThan(0);
    expect(feedbackService.show).not.toHaveBeenCalled();
  });

  function fillValidCreateForm(): void {
    component.studentForm.patchValue({
      name: 'Student',
      email: 'student@example.com',
      academicYearId: 1,
      classId: 2,
      sectionId: 3,
      schoolId: 1,
      gender: null,
      branchId: null,
      boardMediumId: null
    });
  }

  function addRecord(overrides: {
    examName?: string;
    examDate?: string | null;
    maximumMarks?: number;
    obtainedMarks?: number;
    } = {}): void {
    component.addInitialPerformanceRecord();
    component.initialPerformanceRecords
      .at(component.initialPerformanceRecords.length - 1)
      .patchValue({
      examName: overrides.examName ?? 'Exam',
      examDate: overrides.examDate === undefined ? null : overrides.examDate,
      maximumMarks: overrides.maximumMarks ?? 100,
      obtainedMarks: overrides.obtainedMarks ?? 75
      });
  }
});
