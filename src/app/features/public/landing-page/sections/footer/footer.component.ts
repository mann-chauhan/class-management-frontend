import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { termsPreviewRoutes } from '../../../legal/terms-preview.routes';

@Component({
  selector: 'app-footer',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './footer.component.html',
  styleUrl: './footer.component.scss',
})
export class FooterComponent {
  readonly landingSectionPrefix = input('');
  readonly showTermsOfService = termsPreviewRoutes.length > 0;

  sectionHref(sectionId: string): string {
    return `${this.landingSectionPrefix()}#${sectionId}`;
  }
}
