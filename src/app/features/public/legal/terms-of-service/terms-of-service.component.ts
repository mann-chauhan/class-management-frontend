import { DOCUMENT } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';

import { FooterComponent } from '../../landing-page/sections/footer/footer.component';
import { NavbarComponent } from '../../landing-page/sections/navbar/navbar.component';

const PAGE_TITLE = 'Terms of Service | CMS';
const PAGE_DESCRIPTION =
  'Review the terms and conditions governing use of the CMS website, services, subscriptions, payments, cancellations and account responsibilities.';

@Component({
  selector: 'app-terms-of-service',
  standalone: true,
  imports: [NavbarComponent, FooterComponent],
  templateUrl: './terms-of-service.component.html',
  styleUrl: './terms-of-service.component.scss',
})
export class TermsOfServiceComponent implements OnInit, OnDestroy {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private previousTitle = '';
  private previousDescription: string | null = null;

  ngOnInit(): void {
    this.previousTitle = this.title.getTitle();
    this.previousDescription = this.meta.getTag("name='description'")?.content ?? null;

    this.title.setTitle(PAGE_TITLE);
    this.meta.updateTag({ name: 'description', content: PAGE_DESCRIPTION });
  }

  navigateToSection(event: MouseEvent, sectionId: string): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }

    event.preventDefault();

    void this.router
      .navigate([], {
        relativeTo: this.route,
        fragment: sectionId,
        queryParamsHandling: 'preserve',
      })
      .then(() => {
        const section = this.document.getElementById(sectionId);
        const prefersReducedMotion =
          this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ??
          false;

        section?.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      });
  }

  ngOnDestroy(): void {
    this.title.setTitle(this.previousTitle);

    if (this.previousDescription) {
      this.meta.updateTag({ name: 'description', content: this.previousDescription });
    } else {
      this.meta.removeTag("name='description'");
    }
  }
}
