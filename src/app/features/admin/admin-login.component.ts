import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { LocationService, LocationPayload } from '../../core/services/location.service';

@Component({
  selector: 'app-admin-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="admin-auth-page">
      <div class="admin-auth-card">
        <div class="admin-brand-row">
          <div class="admin-shield-mark" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 28 28" fill="none">
              <path d="M14 3.5L5.5 7.2V14C5.5 19.6 9.1 24.4 14 26C18.9 24.4 22.5 19.6 22.5 14V7.2L14 3.5Z" stroke="#FFFFFF" stroke-width="2.1" stroke-linejoin="round" />
              <path d="M10.4 14.3L12.9 16.7L17.8 11.4" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
          <div>
            <span class="admin-brand-kicker">WATCHDOG TRUST &amp; SAFETY</span>
            <h1 class="admin-auth-title">Admin Console</h1>
          </div>
        </div>

        <p class="admin-auth-sub">
          Sign in with your approved Watchdog admin email or phone number. Regular customer accounts cannot sign in here.
        </p>

        @if (error()) {
          <div class="admin-alert-error" role="alert">{{ error() }}</div>
        }

        <form (ngSubmit)="onSubmit()" novalidate>
          <div class="dw-form-group">
            <label class="dw-label" for="adminIdentifier">Admin email or phone *</label>
            <input
              id="adminIdentifier"
              name="identifier"
              type="text"
              autocomplete="username"
              class="dw-input"
              placeholder="admin@univaswatchdog.com or +234..."
              [ngModel]="identifier()"
              (ngModelChange)="identifier.set($event)"
              required
            />
          </div>

          <div class="dw-form-group">
            <label class="dw-label" for="adminPassword">Password *</label>
            <div class="pw-wrap">
              <input
                id="adminPassword"
                name="password"
                [type]="showPassword() ? 'text' : 'password'"
                autocomplete="current-password"
                class="dw-input"
                placeholder="Enter admin password"
                [ngModel]="password()"
                (ngModelChange)="password.set($event)"
                required
              />
              <button type="button" class="pw-toggle" (click)="showPassword.set(!showPassword())">
                {{ showPassword() ? 'Hide' : 'Show' }}
              </button>
            </div>
          </div>

          <!-- Mandatory Admin Location Verification Gate -->
          <div
            class="admin-loc-gate"
            [class.loc-granted]="locationState() === 'granted'"
            [class.loc-denied]="locationState() === 'denied'"
            role="status"
          >
            <div class="loc-gate-head">
              <div class="loc-gate-title">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
                  <circle cx="12" cy="10" r="3"/>
                </svg>
                @if (locationState() === 'granted') {
                  <strong>Location verified</strong>
                } @else if (locationState() === 'checking') {
                  <strong>Checking your location...</strong>
                } @else if (locationState() === 'denied') {
                  <strong>Location access required</strong>
                } @else {
                  <strong>Location check required</strong>
                }
              </div>

              @if (locationState() !== 'granted') {
                <button
                  type="button"
                  class="loc-allow-btn"
                  [disabled]="locationState() === 'checking' || loading()"
                  (click)="requestAdminLocation()"
                >
                  {{ locationState() === 'checking' ? 'Waiting...' : (locationState() === 'denied' ? 'Retry' : 'Allow location') }}
                </button>
              } @else {
                <span class="loc-ok-pill">✓ Ready</span>
              }
            </div>

            <p class="loc-gate-desc">
              @if (locationState() === 'granted' && capturedLocation()) {
                GPS ready ({{ capturedLocation()!.latitude | number:'1.3-3' }}, {{ capturedLocation()!.longitude | number:'1.3-3' }}). Your sign-in area will be logged for admin security.
              } @else if (locationMessage()) {
                {{ locationMessage() }}
              } @else {
                Admins must allow device location permission before signing in to protect the Admin Console.
              }
            </p>
          </div>

          <button type="submit" class="dw-btn dw-btn-primary admin-submit-btn" [disabled]="loading() || locationState() === 'checking'">
            {{ loading() ? 'Signing in...' : (locationState() === 'checking' ? 'Verifying location...' : 'Sign in to Admin Console') }}
          </button>
        </form>

        <div class="admin-auth-foot">
          <span>Protected by Watchdog Admin Session Isolation, GPS Check &amp; Audit Logging</span>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .admin-auth-page {
      min-height: var(--app-height, 100dvh);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: calc(20px + var(--safe-top, 0px)) 14px calc(24px + var(--safe-bottom, 0px));
      background:
        radial-gradient(circle at 18% 15%, rgba(117, 79, 186, 0.28), transparent 45%),
        radial-gradient(circle at 84% 82%, rgba(91, 49, 161, 0.22), transparent 48%),
        #0f1221;
    }
    .admin-auth-card {
      width: 100%;
      max-width: 430px;
      background: #ffffff;
      border-radius: 22px;
      padding: 30px 28px 24px;
      box-shadow: 0 24px 60px rgba(4, 7, 24, 0.45);
      border: 1px solid rgba(255, 255, 255, 0.14);
    }
    @media (max-width: 480px) {
      .admin-auth-card {
        padding: 24px 18px 20px;
        border-radius: 18px;
      }
      .admin-auth-title {
        font-size: 20px;
      }
    }
    .admin-brand-row {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 14px;
    }
    .admin-shield-mark {
      width: 48px;
      height: 48px;
      border-radius: 14px;
      background: linear-gradient(135deg, #4b238d 0%, #754fba 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      box-shadow: 0 10px 22px rgba(91, 49, 161, 0.34);
    }
    .admin-brand-kicker {
      display: block;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: #5b31a1;
    }
    .admin-auth-title {
      margin: 2px 0 0;
      font-size: 22px;
      font-weight: 800;
      color: #111827;
      line-height: 1.2;
    }
    .admin-auth-sub {
      font-size: 13.5px;
      color: #4b5563;
      line-height: 1.5;
      margin: 0 0 20px;
    }
    .admin-alert-error {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      border-radius: 12px;
      padding: 11px 14px;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 16px;
    }
    .pw-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }
    .pw-wrap .dw-input {
      padding-right: 64px;
    }
    .pw-toggle {
      position: absolute;
      right: 10px;
      background: transparent;
      border: none;
      color: #5b31a1;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      padding: 6px 8px;
    }
    .admin-loc-gate {
      margin: 14px 0 12px;
      padding: 12px 13px;
      border-radius: 12px;
      background: #f5f2ff;
      border: 1px solid #ddd6fe;
      color: #3b1d78;
    }
    .admin-loc-gate.loc-granted {
      background: #ecfdf5;
      border-color: #a7f3d0;
      color: #065f46;
    }
    .admin-loc-gate.loc-denied {
      background: #fef2f2;
      border-color: #fecaca;
      color: #991b1b;
    }
    .loc-gate-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 5px;
    }
    .loc-gate-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
    }
    .loc-gate-desc {
      margin: 0;
      font-size: 12px;
      line-height: 1.45;
      opacity: 0.92;
    }
    .loc-allow-btn {
      border: 1px solid currentColor;
      background: #ffffff;
      color: inherit;
      font-size: 12px;
      font-weight: 700;
      padding: 5px 11px;
      border-radius: 999px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .loc-allow-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .loc-ok-pill {
      display: inline-flex;
      align-items: center;
      padding: 3px 9px;
      border-radius: 999px;
      background: #d1fae5;
      color: #065f46;
      font-size: 11.5px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .admin-submit-btn {
      width: 100%;
      margin-top: 6px;
      height: 46px;
      font-weight: 700;
    }
    .admin-auth-foot {
      margin-top: 20px;
      padding-top: 14px;
      border-top: 1px solid #f1f5f9;
      text-align: center;
      font-size: 11.5px;
      color: #64748b;
    }
  `]
})
export class AdminLoginComponent implements OnInit {
  private adminAuth = inject(AdminAuthService);
  private notification = inject(NotificationService);
  private locationService = inject(LocationService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  identifier = signal('');
  password = signal('');
  showPassword = signal(false);
  loading = signal(false);
  error = signal<string | null>(null);

  locationState = signal<'idle' | 'checking' | 'granted' | 'denied'>('idle');
  capturedLocation = signal<LocationPayload | null>(null);
  locationMessage = signal<string | null>(null);

  ngOnInit(): void {
    if (this.adminAuth.hasValidAdminSession()) {
      this.router.navigate(['/admin']);
    }
  }

  async requestAdminLocation(): Promise<LocationPayload | null> {
    this.locationState.set('checking');
    this.locationMessage.set(null);

    const res = await this.locationService.captureLocation({ timeoutMs: 12000, highAccuracy: true });
    if (res.granted && res.latitude !== undefined && res.longitude !== undefined) {
      const payload: LocationPayload = {
        latitude: res.latitude,
        longitude: res.longitude,
        accuracy_meters: res.accuracy_meters ?? null
      };
      this.capturedLocation.set(payload);
      this.locationState.set('granted');
      this.locationMessage.set(null);
      return payload;
    }

    this.capturedLocation.set(null);
    this.locationState.set('denied');
    this.locationMessage.set(
      res.message || 'Location permission is required before signing in to the Watchdog Admin Console.'
    );
    return null;
  }

  async onSubmit(): Promise<void> {
    const id = this.identifier().trim();
    const pw = this.password();
    if (!id || !pw) {
      this.error.set('Please enter your admin email or phone and password.');
      return;
    }

    this.error.set(null);

    // Strictly enforce location permission BEFORE calling admin sign-in API
    let loc = this.capturedLocation();
    if (!loc) {
      loc = await this.requestAdminLocation();
    }
    if (!loc) {
      this.error.set(
        this.locationMessage() || 'Location permission is required before signing in to the Watchdog Admin Console. Please allow location access and try again.'
      );
      return;
    }

    this.loading.set(true);

    this.adminAuth.login(id, pw, loc).subscribe({
      next: ({ admin }) => {
        this.loading.set(false);
        this.notification.showSuccess(`Welcome, ${admin.full_name}`);
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
        if (returnUrl && returnUrl.startsWith('/admin')) {
          this.router.navigateByUrl(returnUrl);
        } else {
          this.router.navigate(['/admin']);
        }
      },
      error: (err) => {
        this.loading.set(false);
        const code = err.error?.error?.code;
        if (code === 'ADMIN_LOCATION_REQUIRED') {
          this.capturedLocation.set(null);
          this.locationState.set('denied');
        }
        this.error.set(err.error?.error?.message || err.message || 'Invalid admin login details.');
      }
    });
  }
}
