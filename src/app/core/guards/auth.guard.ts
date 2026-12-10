import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';

import { AuthStateService } from '../auth/auth-state.service';
import { APP_CONSTANTS } from '../constants/app.constants';

export const authGuard: CanActivateFn = () => {


    // Development mode: bypass authentication

    if (APP_CONSTANTS.DEV_BYPASS_GUARDS) {

        return true;

    }

    const router = inject(Router);
    const authStateService = inject(AuthStateService);

    return authStateService.restoreSession().pipe(
        map(restored =>
            restored
                ? true
                : router.createUrlTree(['/login'])
        )
    );
};
