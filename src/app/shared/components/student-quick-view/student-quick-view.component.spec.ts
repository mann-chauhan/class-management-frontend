import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';

import { GlobalSearchService } from '../../../core/services/global-search.service';
import { GlobalSearchStudentQuickView } from '../global-search/global-search.models';
import { StudentQuickViewComponent } from './student-quick-view.component';

describe('StudentQuickViewComponent profile', () => {
  let fixture: ComponentFixture<StudentQuickViewComponent>;
  let service: {
    getStudentQuickView: ReturnType<typeof vi.fn>;
  };

  const studentProfile = (
    id: number,
    name: string
  ): GlobalSearchStudentQuickView => ({
    id,
    name,
    email: 'student.with.a.long.address@example.com',
    phone: '555-0101',
    rollNumber: `R-${id}`,
    enrollmentNumber: `E-${id}`,
    className: 'Class 8',
    sectionName: 'A',
    academicYearName: '2026-27',
    gender: 'Female',
    isActive: true,
    attendance: {
      total: 8,
      present: 6,
      absent: 2,
      percentage: 75,
      recent: [{ date: '2026-12-01', status: 'PRESENT' }]
    },
    fees: [
      {
        id: id * 10,
        originalAmount: 1000,
        discountAmount: 100,
        payableAmount: 900,
        paidAmount: 500,
        remainingAmount: 400,
        status: 'PARTIAL',
        payments: [{
          amount: 500,
          paymentDate: '2026-11-15',
          paymentMethod: 'CASH',
          paymentType: 'INSTALLMENT',
          status: 'COMPLETED'
        }]
      },
      {
        id: id * 10 + 1,
        originalAmount: 500,
        discountAmount: 50,
        payableAmount: 450,
        paidAmount: 450,
        remainingAmount: 0,
        status: 'PAID',
        payments: []
      }
    ]
  });

  beforeEach(async () => {
    service = {
      getStudentQuickView: vi.fn(() => of(null))
    };

    await TestBed.configureTestingModule({
      imports: [StudentQuickViewComponent],
      providers: [
        { provide: GlobalSearchService, useValue: service }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(StudentQuickViewComponent);
  });

  it('renders profile, attendance and accurate aggregate fee totals', () => {
    service.getStudentQuickView.mockReturnValue(of(studentProfile(7, 'Samira Patel')));
    fixture.componentRef.setInput('studentId', 7);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(service.getStudentQuickView).toHaveBeenCalledWith(7);
    expect(text).toContain('Samira Patel');
    expect(text).toContain('R-7');
    expect(text).toContain('Attendance rate');
    expect(text).toContain('75%');
    expect(text).toContain('₹1,350');
    expect(text).toContain('₹950');
    expect(text).toContain('₹400');
    expect(text).toContain('₹150');
    expect(text).toContain('student.with.a.long.address@example.com');
  });

  it('shows a graceful unavailable state when the selected record is missing', () => {
    service.getStudentQuickView.mockReturnValue(of(null));
    fixture.componentRef.setInput('studentId', 99);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Student details unavailable');
    expect(fixture.nativeElement.querySelector('[role="status"]')).not.toBeNull();
  });

  it('does not let an earlier student response replace the latest selection', () => {
    const firstResponse = new Subject<GlobalSearchStudentQuickView | null>();
    const secondResponse = new Subject<GlobalSearchStudentQuickView | null>();
    service.getStudentQuickView
      .mockReturnValueOnce(firstResponse)
      .mockReturnValueOnce(secondResponse);

    fixture.componentRef.setInput('studentId', 20);
    fixture.detectChanges();
    fixture.componentRef.setInput('studentId', 21);
    fixture.detectChanges();

    secondResponse.next(studentProfile(21, 'Jordan Lee'));
    secondResponse.complete();
    firstResponse.next(studentProfile(20, 'Jamie Lee'));
    firstResponse.complete();
    fixture.detectChanges();

    expect(service.getStudentQuickView).toHaveBeenNthCalledWith(1, 20);
    expect(service.getStudentQuickView).toHaveBeenNthCalledWith(2, 21);
    expect(fixture.nativeElement.textContent).toContain('Jordan Lee');
    expect(fixture.nativeElement.textContent).not.toContain('Jamie Lee');
  });
});
