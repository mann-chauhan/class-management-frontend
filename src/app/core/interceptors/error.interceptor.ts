import {
  HttpErrorResponse,
  HttpContextToken,
  HttpInterceptorFn
} from '@angular/common/http';

import { inject } from '@angular/core';

import { Router } from '@angular/router';

import {
  catchError,
  throwError
} from 'rxjs';

/** Feature requests that must render their own safe, contextual 403 state. */
export const SKIP_GLOBAL_ERROR_REDIRECT = new HttpContextToken<boolean>(() => false);


export const errorInterceptor: HttpInterceptorFn = (
  req,
  next
) => {

  const router = inject(Router);


  return next(req).pipe(

    catchError(
      (error: HttpErrorResponse) => {

        const currentUrl =
          router.url;


        switch (error.status) {

          // =================================================
          // 401 - UNAUTHORIZED
          // =================================================
          //
          // Authentication errors are handled by the
          // authentication interceptor.
          //
          case 401:
            break;


          // =================================================
          // 403 - FORBIDDEN
          // =================================================

          case 403:

            if (
              !req.context.get(SKIP_GLOBAL_ERROR_REDIRECT) &&
              !currentUrl.startsWith(
                '/access-denied'
              )
            ) {

              void router.navigate([
                '/access-denied'
              ]);

            }

            break;


          // =================================================
          // 404 - NOT FOUND
          // =================================================
          //
          // IMPORTANT:
          //
          // Do NOT automatically navigate to /not-found.
          //
          // An API 404 can be a valid application state.
          //
          // Example:
          //
          // Teacher exists
          //      ↓
          // No role assignment exists
          //      ↓
          // Assignment API returns 404
          //      ↓
          // Component handles it
          //
          case 404:
            break;


          // =================================================
          // SERVER ERRORS
          // =================================================
          //
          // API server errors belong to the calling feature.
          // Rethrow them unchanged so local CRUD handlers can
          // show a safe backend message without leaving the page.

          case 500:
          case 501:
          case 502:
          case 503:
          case 504:
            break;


          // =================================================
          // OTHER APPLICATION ERRORS
          // =================================================
          //
          // 400, 409, 422, etc.
          //
          // Let the calling component/service handle them.
          //

          default:
            break;
        }


        // ===================================================
        // ALWAYS RETHROW
        // ===================================================
        //
        // This allows the original service/component
        // to handle the error appropriately.
        //

        return throwError(
          () => error
        );

      }
    )

  );
};
