import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Meta, Title } from '@angular/platform-browser';

import { TermsOfServiceComponent } from './terms-of-service.component';

describe('TermsOfServiceComponent', () => {
  let fixture: ComponentFixture<TermsOfServiceComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TermsOfServiceComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(TermsOfServiceComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it('renders the legal document with accessible section navigation', () => {
    const host = fixture.nativeElement as HTMLElement;
    const sectionLinks = Array.from(
      host.querySelectorAll<HTMLAnchorElement>('.toc-panel a'),
      (link) => link.hash,
    );

    expect(host.querySelector('h1')?.textContent?.trim()).toBe('Terms of Service');
    expect(sectionLinks).toEqual([
      '#payment-terms',
      '#cancellation-and-termination',
      '#general-conditions',
      '#applicable-law',
    ]);
    expect(host.querySelectorAll('.legal-section')).toHaveLength(4);
  });

  it('sets the Terms page title and description', () => {
    const title = TestBed.inject(Title);
    const meta = TestBed.inject(Meta);

    expect(title.getTitle()).toBe('Terms of Service | CMS');
    expect(meta.getTag("name='description'")?.content).toBe(
      'Review the terms and conditions governing use of the CMS website, services, subscriptions, payments, cancellations and account responsibilities.',
    );
  });
});
