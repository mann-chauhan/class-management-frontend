import {
  HttpContext,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';

import { errorInterceptor, SKIP_GLOBAL_ERROR_REDIRECT } from './error.interceptor';

describe('errorInterceptor', () => {
  let http: HttpClient;
  let httpTesting: HttpTestingController;
  let router: { url: string; navigate: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    router = { url: '/admin/students/11', navigate: vi.fn() };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: router }
      ]
    });

    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('keeps a proof-consuming Login Access 403 local to the feature', () => {
    let error: unknown;
    http.get('/login-access', {
      context: new HttpContext().set(SKIP_GLOBAL_ERROR_REDIRECT, true)
    }).subscribe({ error: value => { error = value; } });

    httpTesting.expectOne('/login-access')
      .flush({}, { status: 403, statusText: 'Forbidden' });

    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('keeps the Login Access status GET on the existing global 403 path', () => {
    let error: unknown;
    http.get('/students/11/login-access').subscribe({
      error: value => { error = value; }
    });

    httpTesting.expectOne('/students/11/login-access')
      .flush({}, { status: 403, statusText: 'Forbidden' });

    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(router.navigate).toHaveBeenCalledWith(['/access-denied']);
  });

  it('preserves the existing global redirect for ordinary 403 responses', () => {
    http.get('/ordinary').subscribe({ error: () => undefined });

    httpTesting.expectOne('/ordinary')
      .flush({}, { status: 403, statusText: 'Forbidden' });

    expect(router.navigate).toHaveBeenCalledWith(['/access-denied']);
  });
});
