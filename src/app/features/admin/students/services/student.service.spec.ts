import { TestBed } from '@angular/core/testing';
import { HttpContext } from '@angular/common/http';
import { of } from 'rxjs';

import { ApiService } from '../../../../core/services/api.service';
import { SKIP_AUTH_REFRESH } from '../../../../core/interceptors/auth.interceptor';
import { StudentCredentialExportRequest, StudentService } from './student.service';

describe('StudentService sensitive export authorization', () => {
  let service: StudentService;
  let api: {
    get: ReturnType<typeof vi.fn>;
    patch: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
    postBlob: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    api = {
      get: vi.fn(() => of({})),
      patch: vi.fn(() => of({ success: true, message: 'ok', data: undefined })),
      post: vi.fn(() => of({})),
      postBlob: vi.fn(() => of(new Blob()))
    };
    TestBed.configureTestingModule({
      providers: [StudentService, { provide: ApiService, useValue: api }]
    });
    service = TestBed.inject(StudentService);
  });

  it('does not trigger token refresh when password confirmation returns 401', () => {
    const request: StudentCredentialExportRequest = {
      scope: 'SELECTED', studentIds: [4], columns: ['SECRET_CODE'], format: 'CSV'
    };
    service.reauthenticateCredentialExport('password', request).subscribe();

    const [path, body, options] = api.post.mock.calls[0];
    expect(path).toBe('/students/login-access/export/reauthenticate');
    expect(body).toEqual({ password: 'password', exportRequest: request });
    expect((options.context as HttpContext).get(SKIP_AUTH_REFRESH)).toBe(true);
  });

  it('sends the one-use proof only as a request header for the file export', () => {
    service.exportStudentsCsv({
      scope: 'SELECTED', studentIds: [4], columns: ['SECRET_CODE'], format: 'CSV'
    }, 'one-use-proof').subscribe();

    const [path, , headers] = api.postBlob.mock.calls[0];
    expect(path).toBe('/students/login-access/export');
    expect(headers.get('X-Admin-Reauthentication-Proof')).toBe('one-use-proof');
  });

  it('requests page summaries for the student table but not full-page exports', () => {
    service.getStudents(0, 10, '', undefined, undefined, undefined, 'name', 'asc', undefined, true)
      .subscribe();

    const [, tableParams] = api.get.mock.calls[0];
    expect(tableParams.get('includeSummary')).toBe('true');

    service.getStudentsForExport().subscribe();

    const [, exportParams] = api.get.mock.calls[1];
    expect(exportParams.has('includeSummary')).toBe(false);
  });

  it('preserves an explicit false in the student status patch request', () => {
    service.updateStatus(42, false).subscribe();

    expect(api.patch).toHaveBeenCalledWith('/students/42/status', { isActive: false });
  });
});
