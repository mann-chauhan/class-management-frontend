export type AttendanceStatus = 'PRESENT' | 'ABSENT';

export interface Attendance {
  id: number;

  studentId: number;
  studentName: string;

  academicYearId: number;
  academicYearName: string;

  classId: number;
  className: string;

  sectionId: number;
  sectionName: string;

  attendanceDate: string;

  status: AttendanceStatus;

  markedByTeacherId: number;
  markedByTeacherName: string;

  lastUpdatedByTeacherId: number | null;
lastUpdatedByTeacherName: string | null;
}

export interface AttendancePageResponse {
  content: Attendance[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface AttendancePageQuery {
  page: number;
  size: number;
  dateFrom?: string;
  dateTo?: string;
  status?: AttendanceStatus;
  academicYearId?: number;
  classId?: number;
  sectionId?: number;
  search?: string;
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
}

export type AttendanceCompletionStatus =
  | 'COMPLETED'
  | 'PARTIALLY_MARKED'
  | 'PENDING'
  | 'UNAVAILABLE';

export interface AttendanceDailySectionSummary {
  classId: number;
  className: string;
  sectionId: number;
  sectionName: string;
  eligibleStudentCount: number | null;
  present: number;
  absent: number;
  unmarked: number | null;
  attendanceRate: number | null;
  completionRate: number | null;
  completionStatus: AttendanceCompletionStatus;
}

export interface AttendanceDailyOverview {
  academicYearId: number;
  academicYearName: string;
  date: string;
  eligibilityAvailable: boolean;
  eligibilityMessage: string | null;
  eligibleStudentCount: number | null;
  present: number;
  absent: number;
  unmarked: number | null;
  attendanceRate: number | null;
  completionRate: number | null;
  classSections: AttendanceDailySectionSummary[];
}

export interface AttendanceRegisterCell {
  attendanceId: number;
  date: string;
  status: AttendanceStatus;
  markedByName: string | null;
  lastUpdatedByName: string | null;
  className: string;
  sectionName: string;
}

export interface AttendanceRegisterStudent {
  studentId: number;
  studentName: string;
  rollNumber: string | null;
  enrollmentNumber: string | null;
  currentEligible: boolean;
  cells: AttendanceRegisterCell[];
}

export interface AttendanceRegisterQuery {
  academicYearId: number;
  classId: number;
  sectionId: number;
  dateFrom: string;
  dateTo: string;
  search?: string;
  page: number;
  size: number;
}

export interface AttendanceRegisterResponse {
  academicYearId: number;
  academicYearName: string;
  classId: number;
  className: string;
  sectionId: number;
  sectionName: string;
  dateFrom: string;
  dateTo: string;
  businessDate: string;
  content: AttendanceRegisterStudent[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  present: number;
  absent: number;
  currentEligible: number | null;
  currentUnmarked: number | null;
  attendanceRate: number | null;
  currentCompletionRate: number | null;
}
