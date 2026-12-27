import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AdminAuthService } from '../services/admin-auth.service';

export const adminAuthGuard: CanActivateFn = (_route, state) => {
  const adminAuth = inject(AdminAuthService);
  const router = inject(Router);

  if (adminAuth.hasValidAdminSession()) {
    return true;
  }

  const returnUrl = state.url && state.url !== '/admin' && state.url !== '/admin/login' ? state.url : null;
  return router.createUrlTree(['/admin/login'], returnUrl ? { queryParams: { returnUrl } } : undefined);
};
