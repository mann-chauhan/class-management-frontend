import { HttpHeaders } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { SKIP_AUTH_REFRESH } from '../../../../../core/interceptors/auth.interceptor';
import { SKIP_GLOBAL_ERROR_REDIRECT } from '../../../../../core/interceptors/error.interceptor';
import { ApiService } from '../../../../../core/services/api.service';
import { StudentLoginAccessService } from './student-login-access.service';

describe('StudentLoginAccessService', () => {
  let service: StudentLoginAccessService;
  let api: {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    api = {
      get: vi.fn(() => of({})),
      post: vi.fn(() => of({}))
    };

    TestBed.configureTestingModule({
      providers: [
        StudentLoginAccessService,
        { provide: ApiService, useValue: api }
      ]
    });

    service = TestBed.inject(StudentLoginAccessService);
  });

  it('loads status from the exact student Login Access endpoint', () => {
    service.getStatus(11).subscribe();

    expect(api.get).toHaveBeenCalledWith('/students/11/login-access');
  });

  it('sends the backend reauthentication wrapper request with the exact operation', () => {
    const request = {
      password: 'admin-password',
      operation: 'SECRET_CODE_REVEAL' as const
    };

    service.reauthenticate(11, request).subscribe();

    const [endpoint, body, options] = api.post.mock.calls[0];
    expect(endpoint).toBe('/students/11/login-access/reauthenticate');
    expect(body).toEqual(request);
    expect(options.context.get(SKIP_AUTH_REFRESH)).toBe(true);
    expect(options.context.get(SKIP_GLOBAL_ERROR_REDIRECT)).toBe(true);
  });

  it('uses the authenticated session for reveal without a proof header or body', () => {
    service.revealSecretCode(11).subscribe();

    const [endpoint, body, options] = api.post.mock.calls[0];
    expect(endpoint).toBe('/students/11/login-access/secret-code/reveal');
    expect(body).toBeUndefined();
    expect(options.headers).toBeUndefined();
    expect(options.context.get(SKIP_AUTH_REFRESH)).toBe(true);
    expect(options.context.get(SKIP_GLOBAL_ERROR_REDIRECT)).toBe(true);
  });

  it('uses the authenticated session for regeneration without a proof header', () => {
    service.regenerateSecretCode(11).subscribe();

    const [endpoint, body, options] = api.post.mock.calls[0];
    expect(endpoint).toBe('/students/11/login-access/secret-code/regenerate');
    expect(body).toBeUndefined();
    expect(options.headers).toBeUndefined();
    expect(options.context.get(SKIP_AUTH_REFRESH)).toBe(true);
    expect(options.context.get(SKIP_GLOBAL_ERROR_REDIRECT)).toBe(true);
  });

  it('sends conversion proof to the dedicated status-only endpoint', () => {
    service.convertToQuickAccess(11, 'conversion-proof').subscribe();

    const [endpoint, body, options] = api.post.mock.calls[0];
    expect(endpoint).toBe('/students/11/login-access/convert');
    expect(body).toBeUndefined();
    expect((options.headers as HttpHeaders).get(
      'X-Admin-Reauthentication-Proof'
    )).toBe('conversion-proof');
    expect(options.context.get(SKIP_AUTH_REFRESH)).toBe(true);
    expect(options.context.get(SKIP_GLOBAL_ERROR_REDIRECT)).toBe(true);
  });
});
