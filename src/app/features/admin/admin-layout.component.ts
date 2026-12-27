import { Component, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterOutlet } from '@angular/router';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { NotificationService } from '../../core/services/notification.service';

@Component({
  selector: 'app-admin-layout',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterOutlet],
  template: `
    <div class="admin-console-shell">
      <header class="admin-topbar">
        <div class="admin-topbar-inner">
          <div class="admin-topbar-brand">
            <div class="admin-logo-box" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 28 28" fill="none">
                <path d="M14 3.5L5.5 7.2V14C5.5 19.6 9.1 24.4 14 26C18.9 24.4 22.5 19.6 22.5 14V7.2L14 3.5Z" stroke="#FFFFFF" stroke-width="2.1" stroke-linejoin="round" />
                <path d="M10.4 14.3L12.9 16.7L17.8 11.4" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
            <div>
              <strong class="admin-brand-title">Watchdog Admin Console</strong>
              <span class="admin-brand-sub">Isolated Trust &amp; Safety Portal</span>
            </div>
          </div>

          <div class="admin-topbar-right">
            @if (adminAuth.currentAdmin(); as adm) {
              <div class="admin-identity-pill">
                <span class="admin-role-tag">{{ formatRole(adm.role) }}</span>
                <span class="admin-identity-name">{{ adm.full_name }}</span>
              </div>
            }
            <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="openPasswordModal()">
              Password
            </button>
            <button type="button" class="dw-btn dw-btn-sm dw-btn-danger" (click)="adminAuth.logout()">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main class="admin-console-main">
        <router-outlet></router-outlet>
      </main>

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
    .admin-console-shell {
      min-height: var(--app-height, 100dvh);
      background: #f4f3f8;
      display: flex;
      flex-direction: column;
    }
    .admin-topbar {
      position: sticky;
      top: 0;
      z-index: 60;
      background: #141729;
      color: #ffffff;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      padding: 12px 20px;
    }
    .admin-topbar-inner {
      max-width: 1120px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      flex-wrap: wrap;
    }
    .admin-topbar-brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .admin-logo-box {
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: linear-gradient(135deg, #5b31a1 0%, #865ce0 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .admin-brand-title {
      display: block;
      font-size: 15.5px;
      font-weight: 800;
      color: #ffffff;
      line-height: 1.2;
    }
    .admin-brand-sub {
      display: block;
      font-size: 11.5px;
      color: rgba(255, 255, 255, 0.65);
    }
    .admin-topbar-right {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .admin-identity-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.14);
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12.5px;
    }
    .admin-role-tag {
      background: #754fba;
      color: #ffffff;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .admin-identity-name {
      font-weight: 600;
      color: #f8fafc;
    }
    .admin-console-main {
      flex: 1;
      padding: 20px 16px 48px;
    }
  `]
})
export class AdminLayoutComponent implements OnInit {
  adminAuth = inject(AdminAuthService);
  private notification = inject(NotificationService);

  showPwModal = signal(false);
  currentPw = signal('');
  newPw = signal('');
  pwSaving = signal(false);
  pwError = signal<string | null>(null);

  ngOnInit(): void {
    // Re-validate admin session against backend on console load
    this.adminAuth.getMe().subscribe({
      error: () => this.adminAuth.logout()
    });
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
