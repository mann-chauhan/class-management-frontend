import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { HttpParams } from '@angular/common/http';

import { ApiService } from '../../../../core/services/api.service';
import {
  Attendance,
  AttendanceDailyOverview,
  AttendanceRegisterQuery,
  AttendanceRegisterResponse,
  AttendancePageQuery,
  AttendancePageResponse
} from '../models/attendance.model';

interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

@Injectable({
  providedIn: 'root'
})
export class AttendanceService {

  private readonly api = inject(ApiService);

  getAttendance(): Observable<ApiResponse<Attendance[]>> {
    return this.api.get<ApiResponse<Attendance[]>>(
      '/attendance'
    );
  }

  getAttendancePage(
    query: AttendancePageQuery
  ): Observable<ApiResponse<AttendancePageResponse>> {
    let params = new HttpParams()
      .set('page', query.page)
      .set('size', query.size);

    const optionalParams: Record<string, string | number | undefined> = {
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      status: query.status,
      academicYearId: query.academicYearId,
      classId: query.classId,
      sectionId: query.sectionId,
      search: query.search,
      sortBy: query.sortBy,
      sortDirection: query.sortDirection
    };

    Object.entries(optionalParams).forEach(([key, value]) => {
      if (value !== undefined && value !== '') {
        params = params.set(key, value);
      }
    });

    return this.api.get<ApiResponse<AttendancePageResponse>>(
      '/attendance/page',
      params
    );
  }

  getDailyOverview(
    academicYearId: number,
    date: string
  ): Observable<ApiResponse<AttendanceDailyOverview>> {
    const params = new HttpParams()
      .set('academicYearId', academicYearId)
      .set('date', date);

    return this.api.get<ApiResponse<AttendanceDailyOverview>>(
      '/attendance/overview',
      params
    );
  }

  getRegister(query: AttendanceRegisterQuery): Observable<ApiResponse<AttendanceRegisterResponse>> {
    let params = new HttpParams()
      .set('academicYearId', query.academicYearId)
      .set('classId', query.classId)
      .set('sectionId', query.sectionId)
      .set('dateFrom', query.dateFrom)
      .set('dateTo', query.dateTo)
      .set('page', query.page)
      .set('size', query.size);
    if (query.search) {
      params = params.set('search', query.search);
    }
    return this.api.get<ApiResponse<AttendanceRegisterResponse>>('/attendance/register', params);
  }

  getAttendanceByStudent(
    studentId: number
  ): Observable<ApiResponse<Attendance[]>> {
    return this.api.get<ApiResponse<Attendance[]>>(
      `/attendance/student/${studentId}`
    );
  }
}
