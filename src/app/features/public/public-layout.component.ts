import { DOCUMENT, ViewportScroller } from '@angular/common';
import { Component, Injector, ViewEncapsulation, afterNextRender, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

@Component({
  selector: 'app-public-layout',
  imports: [RouterOutlet],
  template: '<router-outlet />',
  styleUrl: './public-layout.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class PublicLayoutComponent {
  constructor() {
    const router = inject(Router);
    const viewport = inject(ViewportScroller);
    const document = inject(DOCUMENT);
    const injector = inject(Injector);
    let currentPage: string | undefined;

    router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe(({ urlAfterRedirects }) => {
      const { fragment } = router.parseUrl(urlAfterRedirects);
      const [page] = urlAfterRedirects.split(/[?#]/, 1);
      if (page === currentPage) {
        return;
      }
      currentPage = page;

      afterNextRender(() => {
        if (fragment) {
          document.getElementById(fragment)?.scrollIntoView();
        } else {
          viewport.scrollToPosition([0, 0]);
        }
      }, { injector });
    });
  }
}
