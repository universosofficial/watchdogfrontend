import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (authService.hasValidSession()) {
    return true;
  }

  // If visiting a specific deal room link while unauthenticated, gracefully route to the public preview
  const dealMatch = state.url.match(/^\/deals\/([a-zA-Z0-9-]+)(?:\?.*)?$/);
  if (dealMatch && dealMatch[1] !== 'new') {
    return router.createUrlTree(['/d', dealMatch[1]]);
  }

  const returnUrl = state.url && state.url !== '/' && state.url !== '/dashboard' ? state.url : null;
  return router.createUrlTree(['/auth/login'], returnUrl ? { queryParams: { returnUrl } } : undefined);
};
