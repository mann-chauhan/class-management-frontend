export interface Student {
  id: number;
  rollNumber: string;
  name: string;
  email: string | null;
  phone: string | null;
  alternatePhone: string | null;
  address: string | null;
  isActive: boolean;
  loginMethod?: 'PASSWORD' | 'PIN';
  credentialStatus?: 'ACTIVE' | 'NOT_PROVISIONED' | 'REVOKED' | 'UNAVAILABLE'
    | 'INELIGIBLE' | 'LEGACY_REQUIRES_REPROVISIONING' | null;

  academicYearId: number;
  academicYearName: string;

  classId: number;
  className: string;

  sectionId: number;
  sectionName: string;

  schoolId: number | null;
  schoolName: string | null;

  gender: 'Male' | 'Female' | null;
  branchId: number | null;
  branchName: string | null;
  boardMediumId: number | null;
  boardMediumName: string | null;

  // Present on paged Admin student-list responses when list summaries are requested.
  attendancePercentage?: number;
  originalFee?: number;
  discountAmount?: number;
  payableAmount?: number;
  paidAmount?: number;
  paymentDiscountAmount?: number;
  remainingAmount?: number;
  feeStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
}

export interface StudentDetails extends Student {
  enrollmentNumber: string;

  academicYearId: number;
  academicYearName: string;

  classId: number;
  className: string;

  sectionId: number;
  sectionName: string;
}

export interface CreateStudentRequest {
  name: string;
  email?: string | null;
  phone?: string | null;
  alternatePhone?: string | null;
  address?: string | null;

  academicYearId: number;
  classId: number;
  sectionId: number;

  schoolId: number | null;

  gender: 'Male' | 'Female' | null;
  branchId: number | null;
  boardMediumId: number | null;

  discountType: 'NONE' | 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: number;

  schoolPerformanceRecords?: CreateInitialStudentSchoolPerformanceRequest[];
}

export interface CreateInitialStudentSchoolPerformanceRequest {
  examName: string;
  examDate: string | null;
  maximumMarks: number;
  obtainedMarks: number;
}

export interface CreateStudentSchoolPerformanceRequest {
  schoolId: number;
  examName: string;
  examDate: string | null;
  maximumMarks: number;
  obtainedMarks: number;
}

export interface UpdateStudentRequest {
  rollNumber: string;
  name: string;
  email: string | null;
  phone?: string | null;
  alternatePhone?: string | null;
  address?: string | null;

  academicYearId: number;
  classId: number;
  sectionId: number;

  schoolId: number | null;

  gender: 'Male' | 'Female' | null;
  branchId: number | null;
  boardMediumId: number | null;
}
