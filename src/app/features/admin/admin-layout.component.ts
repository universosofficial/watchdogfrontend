import { Component, inject, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { AdminService } from '../../core/services/admin.service';
import { NotificationService } from '../../core/services/notification.service';

@Component({
  selector: 'app-admin-layout',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="adm-shell">
      @if (mobileSidebarOpen()) {
        <div class="adm-backdrop" (click)="closeMobileSidebar()"></div>
      }

      <!-- 1. Left Admin Sidebar -->
      <aside
        class="adm-sidebar"
        [class.collapsed]="sidebarCollapsed()"
        [class.mobile-open]="mobileSidebarOpen()"
        aria-label="Admin Sidebar Navigation"
      >
        <div class="adm-sb-header">
          <a routerLink="/admin/overview" class="adm-sb-brand" (click)="closeMobileSidebar()">
            <div class="adm-logo-box" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 28 28" fill="none">
                <path d="M14 3.5L5.5 7.2V14C5.5 19.6 9.1 24.4 14 26C18.9 24.4 22.5 19.6 22.5 14V7.2L14 3.5Z" stroke="#FFFFFF" stroke-width="2.1" stroke-linejoin="round" />
                <path d="M10.4 14.3L12.9 16.7L17.8 11.4" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
            <div class="adm-brand-copy">
              <strong>Watchdog</strong>
              <span>ADMIN CONSOLE</span>
            </div>
          </a>

          <button
            type="button"
            class="adm-collapse-btn"
            (click)="toggleSidebar()"
            [title]="sidebarCollapsed() ? 'Expand sidebar' : 'Collapse sidebar'"
            aria-label="Toggle sidebar"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="3" width="18" height="18" rx="2" /><line x1="9" y1="3" x2="9" y2="21" />
            </svg>
          </button>

          <button
            type="button"
            class="adm-mobile-close-btn"
            (click)="closeMobileSidebar()"
            aria-label="Close sidebar"
          >&times;</button>
        </div>

        <nav class="adm-sb-nav">
          <div class="adm-nav-group">
            <span class="adm-nav-label">Monitoring</span>

            <a routerLink="/admin/overview" routerLinkActive="active" class="adm-nav-item" (click)="closeMobileSidebar()" title="Overview">
              <span class="adm-nav-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
              </span>
              <span class="adm-nav-text">Overview</span>
            </a>

            <a routerLink="/admin/reviews" routerLinkActive="active" class="adm-nav-item" (click)="closeMobileSidebar()" title="Review Users">
              <span class="adm-nav-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" />
                  <polyline points="17 11 19 13 23 9" />
                </svg>
              </span>
              <span class="adm-nav-text">Review Users</span>
              @if (adminService.pendingReviewsCount() > 0) {
                <span class="adm-nav-badge warn">{{ adminService.pendingReviewsCount() }}</span>
              }
            </a>

            <a routerLink="/admin/warnings" routerLinkActive="active" class="adm-nav-item" (click)="closeMobileSidebar()" title="AI Warnings">
              <span class="adm-nav-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </span>
              <span class="adm-nav-text">AI Warnings</span>
              @if (adminService.activeWarningsCount() > 0) {
                <span class="adm-nav-badge danger">{{ adminService.activeWarningsCount() }}</span>
              }
            </a>
          </div>

          <div class="adm-nav-group">
            <span class="adm-nav-label">Management</span>

            <a routerLink="/admin/users" routerLinkActive="active" class="adm-nav-item" (click)="closeMobileSidebar()" title="Users & Controls">
              <span class="adm-nav-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <span class="adm-nav-text">Users &amp; Controls</span>
            </a>

            <a routerLink="/admin/deals" routerLinkActive="active" class="adm-nav-item" (click)="closeMobileSidebar()" title="Deals & Logs">
              <span class="adm-nav-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" />
                </svg>
              </span>
              <span class="adm-nav-text">Deals &amp; Logs</span>
            </a>

            <a routerLink="/admin/team" routerLinkActive="active" class="adm-nav-item" (click)="closeMobileSidebar()" title="Admin Access">
              <span class="adm-nav-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </span>
              <span class="adm-nav-text">Admin Access</span>
            </a>

            <button type="button" class="adm-nav-item adm-nav-btn" (click)="closeMobileSidebar(); openPasswordModal()" title="Change Password">
              <span class="adm-nav-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
                </svg>
              </span>
              <span class="adm-nav-text">Change Password</span>
            </button>
          </div>
        </nav>

        <div class="adm-sb-footer">
          @if (adminAuth.currentAdmin(); as adm) {
            <div class="adm-sb-profile">
              <div class="adm-avatar">{{ getInitials(adm.full_name) }}</div>
              <div class="adm-sb-user-meta">
                <strong>{{ adm.full_name }}</strong>
                <span>{{ formatRole(adm.role) }}</span>
              </div>
              <button type="button" class="adm-sb-logout-icon" (click)="adminAuth.logout()" title="Sign out" aria-label="Sign out">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
                </svg>
              </button>
            </div>
          }
        </div>
      </aside>

      <!-- 2. Main Viewport (Sticky Top Header + Routed Content) -->
      <div class="adm-viewport">
        <header class="adm-header" aria-label="Admin Top Header">
          <div class="adm-header-left">
            <button type="button" class="adm-menu-btn" (click)="openMobileSidebar()" aria-label="Open menu">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            <div class="adm-page-heading">
              <h1>{{ pageMeta().title }}</h1>
              <p>{{ pageMeta().subtitle }}</p>
            </div>
          </div>

          <div class="adm-header-right">
            <form class="adm-quick-search" (ngSubmit)="runQuickSearch()">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                name="quickSearch"
                placeholder="Search user, phone, or DW-DEAL..."
                [ngModel]="quickSearch()"
                (ngModelChange)="quickSearch.set($event)"
              />
            </form>

            <button type="button" class="adm-hdr-btn adm-mobile-search-btn" (click)="toggleMobileSearch()" title="Search user or deal" aria-label="Search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </button>

            <button type="button" class="adm-hdr-btn" (click)="adminService.triggerRefresh()" title="Refresh data" aria-label="Refresh">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
              <span class="adm-hdr-btn-label">Refresh</span>
            </button>

            <button type="button" class="adm-hdr-btn adm-hide-xs" (click)="openPasswordModal()" title="Change admin password" aria-label="Change admin password">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span class="adm-hdr-btn-label">Password</span>
            </button>

            <button type="button" class="adm-hdr-btn danger" (click)="adminAuth.logout()" title="Sign out" aria-label="Sign out">
              <span class="adm-hdr-btn-label">Sign out</span>
              <svg class="adm-mobile-only-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          </div>
        </header>

        @if (mobileSearchOpen()) {
          <form class="adm-mobile-search-bar" (ngSubmit)="runQuickSearch()">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              name="mobileQuickSearch"
              placeholder="Search name, phone, or DW-DEAL-..."
              [ngModel]="quickSearch()"
              (ngModelChange)="quickSearch.set($event)"
            />
            <button type="submit" class="dw-btn dw-btn-sm dw-btn-primary">Go</button>
          </form>
        }

        <main class="adm-main">
          <router-outlet></router-outlet>
        </main>

        <!-- Mobile Bottom Navigation Bar (Auto-hides when modals or keyboard open) -->
        <nav class="adm-bottom-nav mobile-bottom-nav" aria-label="Admin Mobile Navigation">
          <a routerLink="/admin/overview" routerLinkActive="active" class="adm-bnav-item">
            <span class="adm-bnav-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                <rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </span>
            <span>Home</span>
          </a>

          <a routerLink="/admin/reviews" routerLinkActive="active" class="adm-bnav-item">
            <span class="adm-bnav-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" />
                <polyline points="17 11 19 13 23 9" />
              </svg>
              @if (adminService.pendingReviewsCount() > 0) {
                <span class="adm-bnav-dot warn">{{ adminService.pendingReviewsCount() }}</span>
              }
            </span>
            <span>Reviews</span>
          </a>

          <a routerLink="/admin/deals" routerLinkActive="active" class="adm-bnav-item">
            <span class="adm-bnav-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" />
              </svg>
            </span>
            <span>Deals</span>
          </a>

          <a routerLink="/admin/warnings" routerLinkActive="active" class="adm-bnav-item">
            <span class="adm-bnav-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              @if (adminService.activeWarningsCount() > 0) {
                <span class="adm-bnav-dot danger">{{ adminService.activeWarningsCount() }}</span>
              }
            </span>
            <span>Alerts</span>
          </a>

          <a routerLink="/admin/users" routerLinkActive="active" class="adm-bnav-item">
            <span class="adm-bnav-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </span>
            <span>Users</span>
          </a>
        </nav>
      </div>

      <!-- Change Admin Password Modal -->
      @if (showPwModal()) {
        <div class="modal-backdrop" (click)="closePasswordModal()" role="dialog" aria-modal="true" aria-label="Change Admin Password">
          <div class="modal-dialog" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div>
                <h3 class="modal-title">Change Admin Password</h3>
                <p class="modal-subtitle">Updates your Admin Console password and signs out older admin sessions.</p>
              </div>
              <button type="button" class="modal-close" (click)="closePasswordModal()" aria-label="Close">&times;</button>
            </div>
            <div class="modal-body">
              @if (pwError()) {
                <div class="alert alert-danger mb-3">{{ pwError() }}</div>
              }
              <div class="dw-form-group">
                <label class="dw-label" for="admCurrPw">Current password *</label>
                <input id="admCurrPw" type="password" class="dw-input" [ngModel]="currentPw()" (ngModelChange)="currentPw.set($event)" />
              </div>
              <div class="dw-form-group mb-0">
                <label class="dw-label" for="admNewPw">New password (min 8 characters) *</label>
                <input id="admNewPw" type="password" class="dw-input" [ngModel]="newPw()" (ngModelChange)="newPw.set($event)" />
              </div>
            </div>
            <div class="modal-footer">
              <button type="button" class="dw-btn dw-btn-secondary" (click)="closePasswordModal()">Cancel</button>
              <button type="button" class="dw-btn dw-btn-primary" [disabled]="pwSaving()" (click)="savePassword()">
                {{ pwSaving() ? 'Saving...' : 'Update password' }}
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .adm-shell {
      display: flex;
      min-height: var(--app-height, 100dvh);
      background: #f4f3f8;
      color: #0f172a;
    }

    /* ===== LEFT SIDEBAR ===== */
    .adm-sidebar {
      width: 262px;
      flex-shrink: 0;
      background: #121526;
      color: #e2e8f0;
      display: flex;
      flex-direction: column;
      position: sticky;
      top: 0;
      height: var(--app-height, 100dvh);
      border-right: 1px solid rgba(255, 255, 255, 0.06);
      transition: width 0.2s ease, transform 0.22s ease;
      z-index: 120;
    }
    .adm-sidebar.collapsed {
      width: 78px;
    }
    .adm-sb-header {
      height: 68px;
      padding: 0 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    }
    .adm-sb-brand {
      display: flex;
      align-items: center;
      gap: 11px;
      text-decoration: none;
      min-width: 0;
    }
    .adm-logo-box {
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: linear-gradient(135deg, #5b31a1 0%, #865ce0 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      box-shadow: 0 8px 18px rgba(91, 49, 161, 0.35);
    }
    .adm-brand-copy {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .adm-brand-copy strong {
      color: #ffffff;
      font-size: 15.5px;
      font-weight: 800;
      line-height: 1.15;
    }
    .adm-brand-copy span {
      color: #a78bfa;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.09em;
      margin-top: 2px;
    }
    .adm-sidebar.collapsed .adm-brand-copy,
    .adm-sidebar.collapsed .adm-nav-label,
    .adm-sidebar.collapsed .adm-nav-text,
    .adm-sidebar.collapsed .adm-nav-badge,
    .adm-sidebar.collapsed .adm-sb-user-meta,
    .adm-sidebar.collapsed .adm-sb-logout-icon {
      display: none;
    }
    .adm-collapse-btn {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.04);
      color: #94a3b8;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .adm-collapse-btn:hover {
      background: rgba(255, 255, 255, 0.1);
      color: #ffffff;
    }
    .adm-mobile-close-btn {
      display: none;
      background: transparent;
      border: none;
      color: #cbd5e1;
      font-size: 24px;
      line-height: 1;
      cursor: pointer;
    }

    .adm-sb-nav {
      flex: 1;
      overflow-y: auto;
      padding: 16px 12px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .adm-nav-group {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .adm-nav-label {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #64748b;
      padding: 0 10px 6px;
    }
    .adm-nav-item {
      display: flex;
      align-items: center;
      gap: 11px;
      padding: 10px 12px;
      border-radius: 11px;
      color: #cbd5e1;
      text-decoration: none;
      font-size: 13.5px;
      font-weight: 600;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .adm-nav-btn {
      width: 100%;
      background: transparent;
      border: none;
      text-align: left;
      cursor: pointer;
    }
    .adm-sidebar.collapsed .adm-nav-item {
      justify-content: center;
      padding: 11px;
    }
    .adm-nav-item:hover {
      background: rgba(255, 255, 255, 0.06);
      color: #ffffff;
    }
    .adm-nav-item.active {
      background: linear-gradient(135deg, #5b31a1 0%, #754fba 100%);
      color: #ffffff;
      box-shadow: 0 8px 18px rgba(91, 49, 161, 0.34);
    }
    .adm-nav-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .adm-nav-text {
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .adm-nav-badge {
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .adm-nav-badge.warn { background: #f59e0b; color: #111827; }
    .adm-nav-badge.danger { background: #ef4444; color: #ffffff; }

    .adm-sb-footer {
      padding: 12px;
      border-top: 1px solid rgba(255, 255, 255, 0.07);
    }
    .adm-sb-profile {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 9px 10px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.05);
    }
    .adm-sidebar.collapsed .adm-sb-profile {
      justify-content: center;
      padding: 8px;
    }
    .adm-avatar {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: #754fba;
      color: #ffffff;
      font-size: 12.5px;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .adm-sb-user-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .adm-sb-user-meta strong {
      font-size: 13px;
      color: #ffffff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .adm-sb-user-meta span {
      font-size: 11px;
      color: #94a3b8;
    }
    .adm-sb-logout-icon {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border: none;
      background: rgba(239, 68, 68, 0.14);
      color: #fca5a5;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .adm-sb-logout-icon:hover {
      background: rgba(239, 68, 68, 0.28);
      color: #ffffff;
    }

    /* ===== MAIN VIEWPORT + STICKY HEADER ===== */
    .adm-viewport {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .adm-header {
      position: sticky;
      top: 0;
      z-index: 80;
      min-height: 68px;
      background: #ffffff;
      border-bottom: 1px solid #e7e5f2;
      padding: 10px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .adm-header-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .adm-menu-btn {
      display: none;
      width: 38px;
      height: 38px;
      border-radius: 10px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #1e293b;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .adm-page-heading h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
      color: #111827;
      line-height: 1.2;
    }
    .adm-page-heading p {
      margin: 2px 0 0;
      font-size: 12.5px;
      color: #64748b;
    }

    .adm-header-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .adm-quick-search {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #f4f3f8;
      border: 1px solid #e5e2f0;
      border-radius: 10px;
      padding: 0 11px;
      height: 36px;
      color: #64748b;
    }
    .adm-quick-search input {
      border: none;
      background: transparent;
      outline: none;
      font-size: 13px;
      color: #0f172a;
      width: 190px;
    }
    .adm-hdr-btn {
      height: 36px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #334155;
      font-size: 12.5px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .adm-hdr-btn:hover {
      background: #f8fafc;
      border-color: #cbd5e1;
    }
    .adm-hdr-btn.danger {
      background: #fef2f2;
      border-color: #fecaca;
      color: #b91c1c;
    }
    .adm-hdr-btn.danger:hover {
      background: #fee2e2;
    }
    .adm-mobile-only-icon,
    .adm-mobile-search-btn {
      display: none;
    }

    .adm-mobile-search-bar {
      display: none;
    }

    .adm-main {
      flex: 1;
      padding: 22px 24px 48px;
      max-width: 1240px;
      width: 100%;
      overflow-x: clip;
    }

    .adm-backdrop {
      display: none;
    }

    .adm-bottom-nav {
      display: none;
    }

    @media (max-width: 1024px) {
      .adm-sidebar {
        position: fixed;
        left: 0;
        top: 0;
        bottom: 0;
        width: min(286px, 84vw) !important;
        height: var(--app-height, 100dvh);
        padding-top: var(--safe-top, 0px);
        padding-bottom: var(--safe-bottom, 0px);
        transform: translateX(-100%);
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35);
      }
      .adm-sidebar.mobile-open {
        transform: translateX(0);
      }
      .adm-collapse-btn {
        display: none;
      }
      .adm-mobile-close-btn {
        display: inline-flex;
        width: 34px;
        height: 34px;
        align-items: center;
        justify-content: center;
        border-radius: 8px;
      }
      .adm-menu-btn {
        display: inline-flex;
      }
      .adm-backdrop {
        display: block;
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.5);
        backdrop-filter: blur(3px);
        z-index: 110;
      }
      .adm-header {
        min-height: 60px;
        padding: calc(8px + var(--safe-top, 0px)) 14px 8px;
        flex-wrap: nowrap;
        gap: 10px;
      }
      .adm-header-left {
        flex: 1;
        min-width: 0;
        gap: 10px;
      }
      .adm-page-heading {
        min-width: 0;
      }
      .adm-page-heading h1 {
        font-size: 16.5px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .adm-header-right {
        flex-wrap: nowrap;
        flex-shrink: 0;
        gap: 6px;
      }
      .adm-quick-search {
        display: none;
      }
      .adm-mobile-search-btn {
        display: inline-flex;
      }
      .adm-mobile-search-bar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 14px;
        background: #ffffff;
        border-bottom: 1px solid #e7e5f2;
        color: #64748b;
      }
      .adm-mobile-search-bar input {
        flex: 1;
        min-width: 0;
        height: 38px;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        background: #f8fafc;
        padding: 0 12px;
        font-size: 15px;
        color: #0f172a;
        outline: none;
      }
      .adm-main {
        padding: 14px calc(12px + var(--safe-right, 0px)) calc(88px + var(--safe-bottom, 0px)) calc(12px + var(--safe-left, 0px));
      }

      /* Mobile Bottom Navigation Bar */
      .adm-bottom-nav {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        align-items: center;
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        height: calc(64px + var(--safe-bottom, 0px));
        padding: 6px calc(6px + var(--safe-right, 0px)) calc(6px + var(--safe-bottom, 0px)) calc(6px + var(--safe-left, 0px));
        background: rgba(255, 255, 255, 0.96);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border-top: 1px solid #e7e5f2;
        box-shadow: 0 -6px 24px rgba(15, 23, 42, 0.08);
        z-index: 95;
      }
      .adm-bnav-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 3px;
        padding: 5px 2px;
        border-radius: 12px;
        color: #64748b;
        text-decoration: none;
        font-size: 11px;
        font-weight: 600;
        transition: color 0.15s ease, background 0.15s ease;
      }
      .adm-bnav-item.active {
        color: #5b31a1;
        font-weight: 800;
      }
      .adm-bnav-item.active .adm-bnav-icon {
        background: #ede9fe;
        color: #5b31a1;
      }
      .adm-bnav-icon {
        position: relative;
        width: 38px;
        height: 28px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s ease;
      }
      .adm-bnav-dot {
        position: absolute;
        top: -3px;
        right: 0;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        font-size: 9.5px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: 2px solid #ffffff;
      }
      .adm-bnav-dot.warn { background: #f59e0b; color: #111827; }
      .adm-bnav-dot.danger { background: #ef4444; color: #ffffff; }
    }

    @media (max-width: 1024px) and (max-height: 560px) {
      .adm-bottom-nav {
        height: calc(54px + var(--safe-bottom, 0px));
        padding-top: 4px;
        padding-bottom: calc(4px + var(--safe-bottom, 0px));
      }
      .adm-bnav-item {
        font-size: 10px;
        gap: 1px;
      }
      .adm-bnav-icon {
        height: 24px;
      }
      .adm-main {
        padding-bottom: calc(74px + var(--safe-bottom, 0px));
      }
    }

    @media (max-width: 640px) {
      .adm-page-heading p {
        display: none;
      }
      .adm-hdr-btn-label {
        display: none;
      }
      .adm-hide-xs {
        display: none !important;
      }
      .adm-mobile-only-icon {
        display: inline-flex;
      }
      .adm-hdr-btn {
        width: 36px;
        height: 36px;
        padding: 0;
        justify-content: center;
      }
    }
  `]
})
export class AdminLayoutComponent implements OnInit {
  adminAuth = inject(AdminAuthService);
  adminService = inject(AdminService);
  private notification = inject(NotificationService);
  private router = inject(Router);

  sidebarCollapsed = signal(false);
  mobileSidebarOpen = signal(false);
  mobileSearchOpen = signal(false);
  currentUrl = signal('/admin/overview');
  quickSearch = signal('');

  showPwModal = signal(false);
  currentPw = signal('');
  newPw = signal('');
  pwSaving = signal(false);
  pwError = signal<string | null>(null);

  pageMeta = computed(() => {
    const url = this.currentUrl();
    if (url.includes('/admin/reviews') || url.includes('/admin/kyc')) {
      return { title: 'Review Users', subtitle: 'Check submitted personal details, AI risk score, and private ID before approving.' };
    }
    if (url.includes('/admin/users')) {
      return { title: 'Users & Controls', subtitle: 'Search accounts, run AI safety checks, warn, restrict, block, or restore users.' };
    }
    if (url.includes('/admin/warnings')) {
      return { title: 'AI Warnings', subtitle: 'Review scam alerts, phishing attempts, and suspicious deal activity.' };
    }
    if (url.includes('/admin/deals')) {
      return { title: 'Deals & Logs', subtitle: 'Monitor platform deals, open disputes, and the full admin audit log.' };
    }
    if (url.includes('/admin/team')) {
      return { title: 'Admin Access', subtitle: 'Create and manage separate Admin Console logins and roles.' };
    }
    return { title: 'Overview', subtitle: 'Live Watchdog platform health, pending ID reviews, and AI safety alerts.' };
  });

  ngOnInit(): void {
    this.currentUrl.set(this.router.url);
    this.router.events.pipe(
      filter(e => e instanceof NavigationEnd)
    ).subscribe((e: any) => {
      this.currentUrl.set(e.urlAfterRedirects || e.url);
      this.mobileSidebarOpen.set(false);
    });

    this.adminAuth.getMe().subscribe({
      error: () => this.adminAuth.logout()
    });
    // Populate live sidebar badges immediately
    this.adminService.getOverview().subscribe({ error: () => {} });
  }

  toggleSidebar(): void {
    this.sidebarCollapsed.update(v => !v);
  }

  openMobileSidebar(): void {
    this.mobileSidebarOpen.set(true);
  }

  closeMobileSidebar(): void {
    this.mobileSidebarOpen.set(false);
  }

  toggleMobileSearch(): void {
    this.mobileSearchOpen.update(v => !v);
  }

  runQuickSearch(): void {
    const q = this.quickSearch().trim();
    this.mobileSearchOpen.set(false);
    if (q.toUpperCase().startsWith('DW-DEAL')) {
      this.router.navigate(['/admin/deals'], { queryParams: { q } });
      return;
    }
    this.router.navigate(['/admin/users'], q ? { queryParams: { q } } : undefined);
  }

  getInitials(name: string): string {
    const parts = String(name || 'AD').trim().split(/\s+/);
    return ((parts[0]?.[0] || 'A') + (parts[1]?.[0] || parts[0]?.[1] || 'D')).toUpperCase();
  }

  formatRole(role: string): string {
    if (role === 'super_admin') return 'Super Admin';
    if (role === 'moderator') return 'Moderator';
    return 'Reviewer';
  }

  openPasswordModal(): void {
    this.currentPw.set('');
    this.newPw.set('');
    this.pwError.set(null);
    this.showPwModal.set(true);
  }

  closePasswordModal(): void {
    this.showPwModal.set(false);
  }

  savePassword(): void {
    if (!this.currentPw() || this.newPw().length < 8) {
      this.pwError.set('Enter your current password and a new password of at least 8 characters.');
      return;
    }
    this.pwSaving.set(true);
    this.pwError.set(null);
    this.adminAuth.changePassword(this.currentPw(), this.newPw()).subscribe({
      next: () => {
        this.pwSaving.set(false);
        this.closePasswordModal();
        this.notification.showSuccess('Admin password updated!');
      },
      error: (err) => {
        this.pwSaving.set(false);
        this.pwError.set(err.error?.error?.message || err.message || 'Could not update password.');
      }
    });
  }
}
