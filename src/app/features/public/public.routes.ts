import { Routes } from '@angular/router';
import { termsPreviewRoutes } from './legal/terms-preview.routes';

export const publicRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./public-layout.component').then((m) => m.PublicLayoutComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./landing-page/landing-page.component').then((m) => m.LandingPageComponent),
      },
      {
        path: 'features/academic-management',
        loadComponent: () =>
          import('./feature-pages/academic-management/academic-management-feature-page.component').then(
            (m) => m.AcademicManagementFeaturePageComponent,
          ),
      },
      {
        path: 'features/teaching-operations',
        loadComponent: () =>
          import('./feature-pages/teaching-operations/teaching-operations-feature-page.component').then(
            (m) => m.TeachingOperationsFeaturePageComponent,
          ),
      },
      {
        path: 'features/fee-management',
        loadComponent: () =>
          import('./feature-pages/fee-management/fee-management-feature-page.component').then(
            (m) => m.FeeManagementFeaturePageComponent,
          ),
      },
      ...termsPreviewRoutes,
    ],
  },
];
