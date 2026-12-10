import { Injectable, inject } from '@angular/core';
import { HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

import { ApiResponse } from '../models/fee-structure.model';
import { StudentFee, StudentFeePage } from '../models/student-fee.model';
import { FeePayment } from '../models/fee-payment.model';

import { ApiService } from '../../../../core/services/api.service';
import { API_ENDPOINTS } from '../../../../core/constants/api-endpoints';

@Injectable({
  providedIn: 'root'
})
export class StudentFeeService {

  private readonly api = inject(ApiService);

  // =========================================================
  // STUDENT FEES
  // =========================================================

  getAdminPage(request: {
    academicYearId?: number;
    classId?: number;
    search: string;
    status: string;
    feeRange: string;
    sortField: string;
    sortDirection: string;
    page: number;
    size: number;
  }): Observable<ApiResponse<StudentFeePage>> {
    let params = new HttpParams()
      .set('search', request.search)
      .set('status', request.status)
      .set('feeRange', request.feeRange)
      .set('sortField', request.sortField)
      .set('sortDirection', request.sortDirection)
      .set('page', request.page)
      .set('size', request.size);

    if (request.academicYearId !== undefined) {
      params = params.set('academicYearId', request.academicYearId);
    }
    if (request.classId !== undefined) {
      params = params.set('classId', request.classId);
    }

    return this.api.get<ApiResponse<StudentFeePage>>(
      `${API_ENDPOINTS.STUDENT_FEES.BASE}/page`,
      params
    );
  }

  getAll(
    academicYearId?: number
  ): Observable<ApiResponse<StudentFee[]>> {

    let params = new HttpParams();

    if (academicYearId !== undefined) {
      params = params.set(
        'academicYearId',
        academicYearId
      );
    }

    return this.api.get<ApiResponse<StudentFee[]>>(
      API_ENDPOINTS.STUDENT_FEES.BASE,
      params
    );
  }

  getByClass(
    academicYearId: number,
    classId: number
  ): Observable<ApiResponse<StudentFee[]>> {

    const params = new HttpParams()
      .set(
        'academicYearId',
        academicYearId
      )
      .set(
        'classId',
        classId
      );

    return this.api.get<ApiResponse<StudentFee[]>>(
      API_ENDPOINTS.STUDENT_FEES.BY_CLASS,
      params
    );
  }

getById(
  id: number
): Observable<StudentFee> {

  return this.api
    .get<ApiResponse<StudentFee>>(
      API_ENDPOINTS.STUDENT_FEES.BY_ID(id)
    )
    .pipe(
      map(response => response.data)
    );
}

update(
  id: number,
  request: {
    discountType: string;
    discountValue: number;
  }
): Observable<StudentFee> {

  return this.api
    .put<ApiResponse<StudentFee>>(
      API_ENDPOINTS.STUDENT_FEES.BY_ID(id),
      request
    )
    .pipe(
      map(response => response.data)
    );
}

  // =========================================================
  // ADMIN PAYMENT HISTORY
  // =========================================================

getPayments(
  studentFeeId: number
): Observable<FeePayment[]> {

  return this.api
    .get<ApiResponse<FeePayment[]>>(
      API_ENDPOINTS.FEE_PAYMENTS.BY_STUDENT_FEE(
        studentFeeId
      )
    )
    .pipe(
      map(response => response.data)
    );
}

  // =========================================================
  // EDIT / REVISE PAYMENT
  // =========================================================

updatePayment(
  paymentId: number,
  request: {
    amount: number;
    paymentDate: string;
    paymentMethod: string;
    paymentType: string;
    discountType: string;
    discountValue: number;
    notes: string | null;
    revisionReason: string;
  }
): Observable<FeePayment> {

  return this.api
    .put<ApiResponse<FeePayment>>(
      API_ENDPOINTS.FEE_PAYMENTS.BY_ID(paymentId),
      request
    )
    .pipe(
      map(response => response.data)
    );
}
  // =========================================================
  // STUDENT - MY FEES
  // =========================================================

  getMyFees(): Observable<StudentFee[]> {

    return this.api
      .get<ApiResponse<StudentFee[]>>(
        API_ENDPOINTS.STUDENT_FEES.MY
      )
      .pipe(
        map(response => response.data)
      );
  }

  // =========================================================
  // STUDENT - MY PAYMENTS
  // =========================================================

  getMyPayments(
    studentFeeId: number
  ): Observable<FeePayment[]> {

    return this.api
      .get<ApiResponse<FeePayment[]>>(
        API_ENDPOINTS.FEE_PAYMENTS.MY(
          studentFeeId
        )
      )
      .pipe(
        map(response => response.data)
      );
  }
}
