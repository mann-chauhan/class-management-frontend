import type { Routes } from '@angular/router';

export const termsPreviewRoutes: Routes = [
  {
    path: 'terms-of-service',
    loadComponent: () =>
      import('./terms-of-service/terms-of-service.component').then(
        (m) => m.TermsOfServiceComponent,
      ),
  },
];
