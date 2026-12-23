import { Injectable, inject } from '@angular/core';
import {
  HttpClient,
  HttpContext,
  HttpHeaders,
  HttpParams
} from '@angular/common/http';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class ApiService {

  private readonly http = inject(HttpClient);

  private readonly baseUrl = environment.apiBaseUrl;

  get<T>(
    endpoint: string,
    params?: HttpParams
  ): Observable<T> {
    return this.http.get<T>(
      `${this.baseUrl}${endpoint}`,
      { params }
    );
  }

  getBlob(endpoint: string): Observable<Blob> {
  return this.http.get(
    `${this.baseUrl}${endpoint}`,
    {
      responseType: 'blob'
    }
  );
}

  postBlob(endpoint: string, body: unknown, headers?: HttpHeaders, context?: HttpContext): Observable<Blob> {
    return this.http.post(`${this.baseUrl}${endpoint}`, body, { responseType: 'blob', headers, context });
  }

  post<T>(
    endpoint: string,
    body?: unknown,
    options?: {
      headers?: HttpHeaders;
      context?: HttpContext;
    }
  ): Observable<T> {
    return this.http.post<T>(
      `${this.baseUrl}${endpoint}`,
      body,
      options
    );
  }

  postFormData<T>(
  endpoint: string,
  formData: FormData
): Observable<T> {
  return this.http.post<T>(
    `${this.baseUrl}${endpoint}`,
    formData
  );
}

  put<T>(
    endpoint: string,
    body: unknown
  ): Observable<T> {
    return this.http.put<T>(
      `${this.baseUrl}${endpoint}`,
      body
    );
  }

  patch<T>(
    endpoint: string,
    body: unknown = {}
  ): Observable<T> {
    return this.http.patch<T>(
      `${this.baseUrl}${endpoint}`,
      body
    );
  }

  delete<T>(
    endpoint: string,
    body?: unknown
  ): Observable<T> {
    return this.http.delete<T>(
      `${this.baseUrl}${endpoint}`,
      body === undefined ? {} : { body }
    );
  }
}
