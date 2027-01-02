import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { TokenService } from '../auth/token.service';
import { ApiService } from './api.service';
import { ListNavigationContextService } from './list-navigation-context.service';
import { ProfileResponse, ProfileService } from './profile.service';

describe('ProfileService profile reuse', () => {
  let api: { get: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn> };
  let tokenPayload: { sub: string; iat: number; role: string };
  let listNavigationContext: { clear: ReturnType<typeof vi.fn> };

  const response: ProfileResponse = {
    success: true,
    message: 'ok',
    errors: null,
    data: {
      id: 1,
      firstName: 'Tara',
      lastName: 'Shah',
      email: 'tara@example.com',
      institutionCode: null,
      role: 'ADMIN',
      isActive: true,
      phone: null,
      rollNumber: null,
      teacherNumber: null,
      enrollmentNumber: null,
      academicYear: null,
      className: null,
      section: null
    }
  };

  beforeEach(async () => {
    tokenPayload = { sub: 'tara@example.com', iat: 100, role: 'ADMIN' };
    listNavigationContext = { clear: vi.fn() };
    api = {
      get: vi.fn(() => of(response)),
      put: vi.fn(() => of(response))
    };

    await TestBed.configureTestingModule({
      providers: [
        ProfileService,
        { provide: ApiService, useValue: api },
        { provide: ListNavigationContextService, useValue: listNavigationContext },
        { provide: TokenService, useValue: { getPayload: vi.fn(() => tokenPayload) } }
      ]
    }).compileComponents();
  });

  it('shares the profile request across layout, dashboard and profile consumers', () => {
    const service = TestBed.inject(ProfileService);
    const first = vi.fn();
    const second = vi.fn();

    service.getMyProfile().subscribe(first);
    service.getMyProfile().subscribe(second);

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith(response);
    expect(second).toHaveBeenCalledWith(response);
  });

  it('does not reuse a cached profile after the authenticated identity changes', () => {
    const service = TestBed.inject(ProfileService);

    service.getMyProfile().subscribe();
    tokenPayload = { sub: 'another@example.com', iat: 101, role: 'ADMIN' };
    service.getMyProfile().subscribe();

    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('refreshes the cached profile after an institution-code update', () => {
    const service = TestBed.inject(ProfileService);

    service.getMyProfile().subscribe();
    service.updateInstitutionCode({ institutionCode: 'NEWCODE' }).subscribe();
    service.getMyProfile().subscribe();

    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(listNavigationContext.clear).toHaveBeenCalledTimes(1);
  });
});
