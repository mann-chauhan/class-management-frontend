import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  OnInit,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import {
  AttendanceStatus
} from '../../../admin/attendance/models/attendance.model';

import {
  MarkAttendanceRequest
} from '../models/attendance-request.model';

import {
  TeacherAttendanceAssignment
} from '../models/teacher-attendance-assignment.model';

import {
  AttendanceStudent
} from '../models/attendance-student.model';

import {
  TeacherAttendance
} from '../services/teacher-attendance';
import { RouterLink } from '@angular/router';

import { PermissionService } from '../../../../core/auth/permission.service';
import { TokenService } from '../../../../core/auth/token.service';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { InlineFeedbackComponent } from '../../../../shared/components/inline-feedback/inline-feedback.component';
import { environment } from '../../../../../environments/environment';
import { calendarDateInTimeZone } from '../../../../shared/utils/calendar-date';

export function formatAttendanceBusinessDate(date: Date): string {
  return calendarDateInTimeZone(date, environment.attendanceBusinessTimeZone);
}

@Component({
  selector: 'app-mark-attendance',
  standalone: true,

  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    InlineFeedbackComponent
  ],

  templateUrl: './mark-attendance.html',
  styleUrl: './mark-attendance.scss'
})
export class MarkAttendanceComponent implements OnInit {

  today = formatAttendanceBusinessDate(new Date());

  private readonly attendanceService =
    inject(TeacherAttendance);

  private readonly cdr =
    inject(ChangeDetectorRef);

  private readonly destroyRef = inject(DestroyRef);

  private readonly permissionService =
  inject(PermissionService);

  private readonly tokenService = inject(TokenService);

  private readonly feedbackService =
  inject(ActionFeedbackService);

  canMarkAttendance(): boolean {
  return this.permissionService.hasPermission(
    'ATTENDANCE_MARK'
  );
}

  


  // =========================================================
  // ASSIGNMENTS
  // =========================================================

  assignments: TeacherAttendanceAssignment[] = [];

  selectedAssignmentId: number | null = null;

  loadingAssignments = false;

  private assignmentsLoaded = false;


  // =========================================================
  // STUDENTS
  // =========================================================

  students: AttendanceStudent[] = [];

  studentStatuses: Record<number, AttendanceStatus> = {};

  studentSearch = '';

  attendanceFilter: 'ALL' | AttendanceStatus = 'ALL';

  loadingStudents = false;

  private requestSequence = 0;
  private assignmentRequestSequence = 0;


  // =========================================================
  // ATTENDANCE
  // =========================================================

  attendanceDate = this.getTodayDate();

  markingAttendance = false;


  // =========================================================
  // MESSAGES
  // =========================================================

  errorMessage = '';



  // =========================================================
  // INIT
  // =========================================================

  ngOnInit(): void {
    this.permissionService.state$
      .pipe(
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(state => {
        if (state === 'loaded' && this.canMarkAttendance()) {
          if (!this.assignmentsLoaded && !this.loadingAssignments) {
            this.loadAssignments();
          } else {
            this.restoreRememberedAssignment();
          }
          return;
        }

        this.clearAssignmentContext();
      });
  }


  // =========================================================
  // LOAD ASSIGNMENTS
  // =========================================================

  loadAssignments(): void {

    const requestId = ++this.assignmentRequestSequence;

    this.loadingAssignments = true;

    this.errorMessage = '';

    this.attendanceService
      .getMyTeacherAssignments()
      .subscribe({

        next: (response) => {

          if (requestId !== this.assignmentRequestSequence) {
            return;
          }

          if (this.permissionService.loadState !== 'loaded' || !this.canMarkAttendance()) {
            this.clearAssignmentContext();
            return;
          }

          this.assignments =
            response.data ?? [];
          this.assignmentsLoaded = true;

          if (this.selectedAssignmentId !== null &&
              !this.assignments.some(item => item.id === this.selectedAssignmentId)) {
            this.selectedAssignmentId = null;
          }

          this.loadingAssignments = false;

          if (this.selectedAssignmentId !== null && this.canMarkAttendance()) {
            this.onAssignmentChange();
          } else {
            this.selectedAssignmentId = null;
            this.restoreRememberedAssignment();
          }

          this.cdr.detectChanges();
        },

        error: (error) => {

          if (requestId !== this.assignmentRequestSequence) {
            return;
          }

          this.assignmentsLoaded = false;

          console.error(
            'Failed to load teacher assignments:',
            error
          );

          this.errorMessage =
            error?.error?.message ||
            'Failed to load your assignments.';

          this.loadingAssignments = false;

          this.cdr.detectChanges();
        }

      });
  }


  // =========================================================
  // ASSIGNMENT CHANGE
  // =========================================================

  onAssignmentChange(): void {

    if (!this.canMarkAttendance()) {
      this.requestSequence += 1;
      this.loadingStudents = false;
      this.selectedAssignmentId = null;
      this.students = [];
      this.studentStatuses = {};
      this.errorMessage = 'You do not have permission to mark attendance.';
      return;
    }

    this.rememberSelectedAssignment();

    this.requestSequence += 1;

    this.students = [];

    this.studentStatuses = {};
    this.studentSearch = '';
    this.attendanceFilter = 'ALL';

    this.errorMessage = '';

    if (!this.selectedAssignmentId) {
      return;
    }

    this.loadStudents(
      this.selectedAssignmentId
    );
  }


  // =========================================================
  // LOAD STUDENTS
  // =========================================================

  loadStudents(
    assignmentId: number
  ): void {

    const requestId = ++this.requestSequence;

    this.loadingStudents = true;

    this.attendanceService
      .getAttendanceStudents(assignmentId)
      .subscribe({

        next: (response) => {

          if (requestId !== this.requestSequence) {
            return;
          }

          this.students =
            response.data ?? [];

          this.setDefaultStatuses();

          this.loadingStudents = false;

          this.cdr.detectChanges();
        },

        error: (error) => {

          if (requestId !== this.requestSequence) {
            return;
          }

          console.error(
            'Failed to load attendance students:',
            error
          );

          this.students = [];

          this.errorMessage =
            error?.error?.message ||
            'Failed to load students.';

          this.loadingStudents = false;

          this.cdr.detectChanges();
        }

      });
  }


  // =========================================================
  // DEFAULT STATUS
  // =========================================================

  setDefaultStatuses(): void {

    this.studentStatuses = {};

    for (const student of this.students) {

      this.studentStatuses[
        student.studentId
      ] = 'PRESENT';
    }
  }


  // =========================================================
  // CHANGE STATUS
  // =========================================================

  setStatus(
    studentId: number,
    status: AttendanceStatus
  ): void {

    this.studentStatuses[studentId] =
      status;
  }

  getPresentCount(): number {
  return this.students.filter(student =>
    this.studentStatuses[student.studentId] === 'PRESENT'
  ).length;
}

getAbsentCount(): number {
  return this.students.filter(student =>
    this.studentStatuses[student.studentId] === 'ABSENT'
  ).length;
}

  get visibleStudents(): AttendanceStudent[] {
    const query = this.studentSearch.trim().toLowerCase();

    return this.students.filter(student => {
      const status = this.studentStatuses[student.studentId] ?? 'PRESENT';
      const matchesStatus = this.attendanceFilter === 'ALL' || status === this.attendanceFilter;
      const matchesSearch = !query ||
        student.name.toLowerCase().includes(query) ||
        (student.rollNumber ?? '').toLowerCase().includes(query);

      return matchesStatus && matchesSearch;
    });
  }

  getAttendanceFilterCount(filter: 'ALL' | AttendanceStatus): number {
    if (filter === 'ALL') return this.students.length;
    return this.students.filter(student =>
      this.studentStatuses[student.studentId] === filter
    ).length;
  }

  setAttendanceFilter(filter: 'ALL' | AttendanceStatus): void {
    this.attendanceFilter = filter;
  }

  private assignmentPreferenceKey(): string | null {
    const identity = this.tokenService.getIdentitySubject()?.trim().toLowerCase();
    if (!identity || this.tokenService.getRole() !== 'TEACHER') return null;

    // Keep the account email out of browser storage keys. The preference is
    // still validated against the current teacher's authoritative assignments.
    let firstHash = 0x811c9dc5;
    let secondHash = 5381;
    for (let index = 0; index < identity.length; index += 1) {
      const code = identity.charCodeAt(index);
      firstHash = Math.imul(firstHash ^ code, 0x01000193);
      secondHash = Math.imul(secondHash, 33) ^ code;
    }

    return `cms.teacher-attendance-assignment.v1.${(firstHash >>> 0).toString(36)}.${(secondHash >>> 0).toString(36)}`;
  }

  private readRememberedAssignmentId(): number | null {
    if (!this.assignmentsLoaded || !this.canMarkAttendance()) return null;

    const key = this.assignmentPreferenceKey();
    if (!key) return null;

    try {
      const stored = sessionStorage.getItem(key);
      if (stored === null) return null;

      const assignmentId = Number(stored);
      if (!Number.isSafeInteger(assignmentId) || assignmentId <= 0 ||
          !this.assignments.some(item => item.id === assignmentId)) {
        sessionStorage.removeItem(key);
        return null;
      }

      return assignmentId;
    } catch {
      return null;
    }
  }

  private restoreRememberedAssignment(): void {
    if (!this.assignmentsLoaded || this.loadingAssignments ||
        this.selectedAssignmentId !== null || !this.canMarkAttendance()) {
      return;
    }

    const rememberedAssignmentId = this.readRememberedAssignmentId();
    if (rememberedAssignmentId === null) return;

    this.selectedAssignmentId = rememberedAssignmentId;
    this.onAssignmentChange();
    this.cdr.detectChanges();
  }

  private clearAssignmentContext(): void {
    this.assignmentRequestSequence += 1;
    this.requestSequence += 1;
    this.loadingAssignments = false;
    this.loadingStudents = false;
    this.assignmentsLoaded = false;
    this.assignments = [];
    this.selectedAssignmentId = null;
    this.students = [];
    this.studentStatuses = {};
    this.studentSearch = '';
    this.attendanceFilter = 'ALL';
  }

  private rememberSelectedAssignment(): void {
    const key = this.assignmentPreferenceKey();
    if (!key) return;

    try {
      if (this.selectedAssignmentId === null ||
          !this.assignments.some(item => item.id === this.selectedAssignmentId)) {
        sessionStorage.removeItem(key);
        return;
      }
      sessionStorage.setItem(key, String(this.selectedAssignmentId));
    } catch {
      // Storage is optional; assignment selection remains usable without it.
    }
  }


  // =========================================================
  // MARK ATTENDANCE
  // =========================================================

  markAttendance(): void {

    if (this.markingAttendance) {
      return;
    }

    if (!this.canMarkAttendance()) {
  this.errorMessage =
    'You do not have permission to mark attendance.';
  return;
}

    this.errorMessage = '';

    if (!this.selectedAssignmentId) {

      this.errorMessage =
        'Please select an assignment.';

      return;
    }


    if (!this.attendanceDate) {

      this.errorMessage =
        'Please select an attendance date.';

      return;
    }


    if (this.students.length === 0) {

      this.errorMessage =
        'No students are available for this assignment.';

      return;
    }


    const request: MarkAttendanceRequest = {

      assignmentId:
        this.selectedAssignmentId,

      attendanceDate:
        this.attendanceDate,

      students:
        this.students.map(student => ({

          studentId:
            student.studentId,

          status:
            this.studentStatuses[
              student.studentId
            ] ?? 'PRESENT'

        }))
    };


    this.markingAttendance = true;


    this.attendanceService
      .markAttendance(request)
      .subscribe({

        next: (response) => {

          this.feedbackService.show({
            kind: 'success',
            message: response.message || 'Attendance marked successfully.'
          });

          this.markingAttendance = false;

          this.cdr.detectChanges();
        },

        error: (error) => {
          this.errorMessage =
            this.mutationMessage(error, 'Failed to mark attendance.');

          this.markingAttendance = false;

          this.cdr.detectChanges();
        }

      });
  }


  // =========================================================
  // TODAY
  // =========================================================

  private getTodayDate(): string {
    return formatAttendanceBusinessDate(new Date());
  }

  private mutationMessage(error: any, fallback: string): string {
    return error?.error?.message || fallback;
  }

}
