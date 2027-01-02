import { NavigationStart, Router } from '@angular/router';
import { Subject } from 'rxjs';

import { TokenService } from '../auth/token.service';
import { ListNavigationContextService } from './list-navigation-context.service';

interface StudentState {
  search: string;
  page: number;
  pageSize: number;
  viewMode: 'table' | 'cards';
}

describe('ListNavigationContextService', () => {
  let events: Subject<unknown>;
  let router: { url: string; events: Subject<unknown> };
  let payload: { sub: string; role: string; identity_version?: string };
  let service: ListNavigationContextService;

  const validStudentState = (value: unknown): value is StudentState => {
    if (!value || typeof value !== 'object') return false;
    const state = value as Partial<StudentState>;
    return typeof state.search === 'string' && Number.isSafeInteger(state.page) &&
      (state.page ?? -1) >= 0 &&
      Number.isSafeInteger(state.pageSize) &&
      (state.viewMode === 'table' || state.viewMode === 'cards');
  };

  const navigate = (from: string, to: string): void => {
    router.url = from;
    events.next(new NavigationStart(1, to));
    router.url = to;
  };

  beforeEach(() => {
    events = new Subject();
    router = { url: '/admin/students', events };
    payload = { sub: 'admin@example.test', role: 'ADMIN', identity_version: 'v1' };
    service = new ListNavigationContextService(
      router as unknown as Router,
      {
        getPayload: () => payload,
        hasToken: () => true
      } as unknown as TokenService
    );
  });

  afterEach(() => service.clear());

  it('restores in-memory list filters, pagination, and view mode only on return from detail', () => {
    const state: StudentState = {
      search: 'private search text',
      page: 3,
      pageSize: 25,
      viewMode: 'cards'
    };
    service.capture('admin-students', state, 'student-row-42');
    navigate('/admin/students', '/admin/students/42');
    expect(service.restoreForReturn('admin-students', validStudentState)).toBeNull();

    navigate('/admin/students/42', '/admin/students');
    expect(service.restoreForReturn('admin-students', validStudentState)).toEqual({
      state,
      scrollY: expect.any(Number),
      focusTargetId: 'student-row-42',
      scrollContainerId: 'app-content-area'
    });

    navigate('/admin/students', '/admin/students/42');
    navigate('/admin/students/42', '/admin/students');
    expect(service.restoreForReturn('admin-students', validStudentState)?.state).toEqual(state);
  });

  it('does not restore a saved context for a direct detail visit after leaving the list flow', () => {
    service.capture('admin-students', {
      search: '', page: 0, pageSize: 25, viewMode: 'table'
    });
    navigate('/admin/students', '/admin/dashboard');
    navigate('/admin/dashboard', '/admin/students/42');
    navigate('/admin/students/42', '/admin/students');

    expect(service.restoreForReturn('admin-students', validStudentState)).toBeNull();
  });

  it('keeps sensitive search text in memory without changing the URL or browser storage', () => {
    const currentUrl = router.url;
    const localStorageLength = localStorage.length;
    const sessionStorageLength = sessionStorage.length;
    service.capture('admin-students', {
      search: 'student@example.test', page: 0, pageSize: 25, viewMode: 'table'
    });

    expect(router.url).toBe(currentUrl);
    expect(localStorage.length).toBe(localStorageLength);
    expect(sessionStorage.length).toBe(sessionStorageLength);
  });

  it('clears context when the authenticated identity changes', () => {
    service.capture('admin-students', {
      search: 'student', page: 0, pageSize: 25, viewMode: 'table'
    });
    navigate('/admin/students', '/admin/students/42');
    navigate('/admin/students/42', '/admin/students');
    payload = { sub: 'different-admin@example.test', role: 'ADMIN', identity_version: 'v2' };

    expect(service.restoreForReturn('admin-students', validStudentState)).toBeNull();
  });

  it('clears invalid context instead of retaining it for a later navigation', () => {
    service.capture('admin-students', {
      search: 'student', page: -1, pageSize: 25, viewMode: 'table'
    });
    navigate('/admin/students', '/admin/students/42');
    navigate('/admin/students/42', '/admin/students');

    expect(service.restoreForReturn('admin-students', validStudentState)).toBeNull();
    expect(service.restoreForReturn('admin-students', validStudentState)).toBeNull();
  });

  it('expires stale state and clears it on the login route', () => {
    vi.useFakeTimers();
    try {
      service.capture('admin-students', {
        search: 'student', page: 0, pageSize: 25, viewMode: 'table'
      });
      navigate('/admin/students', '/admin/students/42');
      navigate('/admin/students/42', '/admin/students');
      vi.advanceTimersByTime(30 * 60 * 1000 + 1);
      expect(service.restoreForReturn('admin-students', validStudentState)).toBeNull();

      service.capture('admin-students', {
        search: 'student', page: 0, pageSize: 25, viewMode: 'table'
      });
      navigate('/admin/students', '/login');
      navigate('/login', '/admin/dashboard');
      navigate('/admin/dashboard', '/admin/students/42');
      navigate('/admin/students/42', '/admin/students');
      expect(service.restoreForReturn('admin-students', validStudentState)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores scroll and focuses the originating action or a safe list fallback', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    document.body.innerHTML = '<button id="origin-action">Open row</button><button id="list-heading" tabindex="-1">Students</button>';

    service.restoreScrollAndFocus({ scrollY: 120, focusTargetId: 'origin-action', scrollContainerId: 'missing-scroll' }, 'list-heading');
    expect(document.activeElement?.id).toBe('origin-action');

    service.restoreScrollAndFocus({ scrollY: 240, focusTargetId: 'missing-row-action', scrollContainerId: 'missing-scroll' }, 'list-heading');

    expect(scrollTo).toHaveBeenCalledWith(0, 240);
    expect(document.activeElement?.id).toBe('list-heading');

    scrollTo.mockRestore();
    vi.unstubAllGlobals();
  });

  it('restores the scroll position of the requested in-page scroll container', () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    document.body.innerHTML = '<div id="list-scroll" tabindex="-1"></div>';
    const scrollContainer = document.getElementById('list-scroll')!;

    service.restoreScrollAndFocus({
      scrollY: 360,
      focusTargetId: null,
      scrollContainerId: 'list-scroll'
    }, 'list-scroll');

    expect(scrollContainer.scrollTop).toBe(360);
    vi.unstubAllGlobals();
  });
});
