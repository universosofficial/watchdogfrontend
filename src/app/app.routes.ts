import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { adminAuthGuard } from './core/guards/admin-auth.guard';
import { LoginComponent } from './features/auth/login/login.component';
import { RegisterComponent } from './features/auth/register/register.component';
import { MainLayoutComponent } from './layout/main-layout.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { DealListComponent } from './features/deals/deal-list/deal-list.component';
import { DealCreateComponent } from './features/deals/deal-create/deal-create.component';
import { DealWorkspaceComponent } from './features/deals/deal-workspace/deal-workspace.component';
import { SettingsComponent } from './features/settings/settings.component';
import { ProfileComponent } from './features/profile/profile.component';
import { AdminLoginComponent } from './features/admin/admin-login.component';
import { AdminLayoutComponent } from './features/admin/admin-layout.component';
import { AdminPortalComponent } from './features/admin/admin-portal.component';
import { LegalComponent } from './features/legal/legal.component';
import { DealPublicPreviewComponent } from './features/deals/deal-public-preview/deal-public-preview.component';

export const routes: Routes = [
  // =========================================================================
  // SEPARATE STANDALONE ADMIN CONSOLE ROUTES (Isolated URL, Login & Session)
  // =========================================================================
  {
    path: 'admin/login',
    component: AdminLoginComponent
  },
  {
    path: 'admin',
    component: AdminLayoutComponent,
    canActivate: [adminAuthGuard],
    canActivateChild: [adminAuthGuard],
    children: [
      {
        path: '',
        redirectTo: 'overview',
        pathMatch: 'full'
      },
      {
        path: 'overview',
        component: AdminPortalComponent,
        data: { tab: 'overview' }
      },
      {
        path: 'reviews',
        component: AdminPortalComponent,
        data: { tab: 'reviews' }
      },
      {
        path: 'kyc',
        redirectTo: 'reviews',
        pathMatch: 'full'
      },
      {
        path: 'users',
        component: AdminPortalComponent,
        data: { tab: 'users' }
      },
      {
        path: 'warnings',
        component: AdminPortalComponent,
        data: { tab: 'warnings' }
      },
      {
        path: 'deals',
        component: AdminPortalComponent,
        data: { tab: 'deals' }
      },
      {
        path: 'team',
        component: AdminPortalComponent,
        data: { tab: 'team' }
      }
    ]
  },

  // =========================================================================
  // PUBLIC CUSTOMER AUTH & LEGAL ROUTES
  // =========================================================================
  {
    path: 'auth/login',
    component: LoginComponent
  },
  {
    path: 'auth/register',
    component: RegisterComponent
  },
  {
    path: 'terms',
    component: LegalComponent
  },
  {
    path: 'privacy',
    component: LegalComponent
  },
  // Unauthenticated Public Deal Preview (for shared WhatsApp / SMS links)
  {
    path: 'd/:dealId',
    component: DealPublicPreviewComponent
  },

  // =========================================================================
  // PROTECTED CUSTOMER APP SHELL (Buyers & Sellers only — zero Admin UI)
  // =========================================================================
  {
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      {
        path: '',
        redirectTo: 'dashboard',
        pathMatch: 'full'
      },
      {
        path: 'dashboard',
        component: DashboardComponent
      },
      {
        path: 'deals',
        component: DealListComponent
      },
      {
        path: 'deals/new',
        component: DealCreateComponent
      },
      {
        path: 'deals/:dealId',
        component: DealWorkspaceComponent
      },
      {
        path: 'profile',
        component: ProfileComponent
      },
      {
        path: 'settings',
        component: SettingsComponent
      },
      {
        path: 'verification',
        redirectTo: 'deals',
        pathMatch: 'full'
      },
      {
        path: 'registry',
        redirectTo: 'dashboard',
        pathMatch: 'full'
      }
    ]
  },

  // Fallback Wildcard
  {
    path: '**',
    redirectTo: 'dashboard'
  }
];
