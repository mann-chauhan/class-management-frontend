import { Injectable } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';

import { TokenService } from '../auth/token.service';

export type ListNavigationFlow =
  | 'admin-students'
  | 'admin-exams'
  | 'teacher-exams'
  | 'teacher-attendance'
  | 'super-admin-admins'
  | 'admin-fees';

export interface ListNavigationRestore<T> {
  state: T;
  scrollY: number;
  focusTargetId: string | null;
  scrollContainerId: string;
}

interface StoredListNavigationContext {
  state: unknown;
  scrollY: number;
  focusTargetId: string | null;
  scrollContainerId: string;
  identity: string;
  capturedAt: number;
}

interface NavigationTransition {
  from: string;
  to: string;
}

@Injectable({ providedIn: 'root' })
export class ListNavigationContextService {
  private static readonly MAX_AGE_MS = 30 * 60 * 1000;

  private readonly contexts = new Map<ListNavigationFlow, StoredListNavigationContext>();
  private readonly expirationTimers = new Map<ListNavigationFlow, ReturnType<typeof setTimeout>>();
  private lastTransition: NavigationTransition | null = null;

  constructor(
    private readonly router: Router,
    private readonly tokenService: TokenService
  ) {
    this.router.events?.subscribe(event => {
      if (event instanceof NavigationStart) {
        this.handleNavigationStart(this.router.url ?? '/', event.url);
      }
    });
  }

  capture<T>(
    flow: ListNavigationFlow,
    state: T,
    focusTargetId?: string | null,
    scrollContainerId = 'app-content-area'
  ): void {
    const identity = this.currentIdentity();
    if (!identity) {
      this.clear();
      return;
    }

    const activeElement = typeof document !== 'undefined'
      && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    const previousTimer = this.expirationTimers.get(flow);
    if (previousTimer) clearTimeout(previousTimer);

    const context: StoredListNavigationContext = {
      state,
      scrollY: this.currentScrollPosition(scrollContainerId),
      focusTargetId: focusTargetId ?? (activeElement?.id || null),
      scrollContainerId,
      identity,
      capturedAt: Date.now()
    };
    this.contexts.set(flow, context);
    this.expirationTimers.set(flow, setTimeout(() => {
      if (this.contexts.get(flow) === context) this.clear();
    }, ListNavigationContextService.MAX_AGE_MS));
  }

  restoreForReturn<T>(
    flow: ListNavigationFlow,
    isValidState: (value: unknown) => value is T
  ): ListNavigationRestore<T> | null {
    const context = this.contexts.get(flow);
    if (!context) return null;

    const identity = this.currentIdentity();
    if (!identity || identity !== context.identity) {
      this.clear();
      return null;
    }

    if (Date.now() - context.capturedAt > ListNavigationContextService.MAX_AGE_MS) {
      this.clear();
      return null;
    }

    if (!isValidState(context.state)) {
      this.clear();
      return null;
    }

    if (!this.isReturnTransition(flow)) {
      return null;
    }

    return {
      state: context.state,
      scrollY: context.scrollY,
      focusTargetId: context.focusTargetId,
      scrollContainerId: context.scrollContainerId
    };
  }

  restoreScrollAndFocus(
    context: Pick<ListNavigationRestore<unknown>, 'scrollY' | 'focusTargetId' | 'scrollContainerId'>,
    fallbackElementId: string
  ): void {
    const restore = (): void => {
      if (typeof document === 'undefined') return;
      const scrollContainer = document.getElementById(context.scrollContainerId);
      if (scrollContainer) {
        scrollContainer.scrollTop = Math.max(0, context.scrollY);
      } else if (typeof window !== 'undefined') {
        window.scrollTo(0, Math.max(0, context.scrollY));
      }

      const target = context.focusTargetId
        ? document.getElementById(context.focusTargetId)
        : null;
      const fallback = document.getElementById(fallbackElementId);
      (target ?? fallback)?.focus({ preventScroll: true });
    };

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(restore);
    } else {
      setTimeout(restore, 0);
    }
  }

  clear(): void {
    this.contexts.clear();
    for (const timer of this.expirationTimers.values()) clearTimeout(timer);
    this.expirationTimers.clear();
  }

  private handleNavigationStart(fromUrl: string, toUrl: string): void {
    const identity = this.currentIdentity();
    if (!identity || [...this.contexts.values()].some(context => context.identity !== identity)) {
      this.clear();
    }

    const from = this.pathOnly(fromUrl);
    const to = this.pathOnly(toUrl);
    this.lastTransition = { from, to };

    if (to === '/login' || from === '/login') {
      this.clear();
      return;
    }

    for (const [flow] of this.contexts) {
      const listPath = this.listPath(flow);
      const fromIsList = from === listPath;
      const toIsList = to === listPath;
      const fromIsDetail = this.isDetailPath(flow, from);
      const toIsDetail = this.isDetailPath(flow, to);

      if ((fromIsList && toIsDetail) || (fromIsDetail && toIsList) ||
          (fromIsDetail && toIsDetail)) {
        continue;
      }

      this.deleteContext(flow);
    }
  }

  private currentScrollPosition(scrollContainerId: string): number {
    if (typeof document !== 'undefined') {
      const scrollContainer = document.getElementById(scrollContainerId);
      if (scrollContainer) return scrollContainer.scrollTop;
    }
    return typeof window === 'undefined' ? 0 : window.scrollY;
  }

  private isReturnTransition(flow: ListNavigationFlow): boolean {
    if (!this.lastTransition) return false;
    return this.isDetailPath(flow, this.lastTransition.from)
      && this.lastTransition.to === this.listPath(flow);
  }

  private listPath(flow: ListNavigationFlow): string {
    switch (flow) {
      case 'admin-students': return '/admin/students';
      case 'admin-exams': return '/admin/exams';
      case 'teacher-exams': return '/teacher/exams';
      case 'teacher-attendance': return '/teacher/attendance';
      case 'super-admin-admins': return '/super-admin/admins';
      case 'admin-fees': return '/admin/fees/student-fees';
    }
  }

  private isDetailPath(flow: ListNavigationFlow, path: string): boolean {
    switch (flow) {
      case 'admin-students':
        return /^\/admin\/students\/\d+$/.test(path);
      case 'admin-exams':
        return /^\/admin\/exams\/\d+\/marks$/.test(path);
      case 'teacher-exams':
        return /^\/teacher\/exams\/\d+\/marks$/.test(path);
      case 'teacher-attendance':
        return /^\/teacher\/attendance\/edit\/\d+$/.test(path);
      case 'super-admin-admins':
        return /^\/super-admin\/admins\/\d+\/details$/.test(path);
      case 'admin-fees':
        return /^\/admin\/fees\/(?:student-fees\/\d+(?:\/(?:edit|payment|receipts))?|receipts\/\d+)$/.test(path);
    }
  }

  private currentIdentity(): string | null {
    const payload = this.tokenService.getPayload();
    if (!this.tokenService.hasToken() || !payload?.sub || !payload.role) return null;

    const identityVersion = payload.identity_version ?? '';
    return `${payload.sub}\u0000${payload.role}\u0000${identityVersion}`;
  }

  private deleteContext(flow: ListNavigationFlow): void {
    this.contexts.delete(flow);
    const timer = this.expirationTimers.get(flow);
    if (timer) clearTimeout(timer);
    this.expirationTimers.delete(flow);
  }

  private pathOnly(url: string): string {
    const path = url.split(/[?#]/, 1)[0] || '/';
    return path.length > 1 ? path.replace(/\/+$/, '') : path;
  }
}
