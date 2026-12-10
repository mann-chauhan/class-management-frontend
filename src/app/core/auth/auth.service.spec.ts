import {
  provideHttpClient
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(),
        provideHttpClientTesting()
      ]
    });

    service = TestBed.inject(AuthService);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('posts the exact Student Quick Access request to the public endpoint', () => {
    const request = {
      institutionCode: 'ABCDEFGH',
      secretCode: '001234'
    };

    service.studentQuickAccessLogin(request).subscribe();

    const httpRequest = httpTesting.expectOne(
      `${environment.apiBaseUrl}/auth/student/quick-access`
    );

    expect(httpRequest.request.method).toBe('POST');
    expect(httpRequest.request.body).toEqual(request);
    httpRequest.flush({
      success: true,
      message: 'Login successful',
      data: { accessToken: 'access-token', refreshToken: 'refresh-token' },
      errors: null
    });
  });

  it('posts refresh tokens to the existing refresh endpoint', () => {
    service.refresh('old-refresh-token').subscribe();

    const httpRequest = httpTesting.expectOne(
      `${environment.apiBaseUrl}/auth/refresh`
    );

    expect(httpRequest.request.method).toBe('POST');
    expect(httpRequest.request.body).toEqual({
      refreshToken: 'old-refresh-token'
    });
    httpRequest.flush({
      success: true,
      message: 'Token refreshed successfully',
      data: {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token'
      },
      errors: null
    });
  });
});
