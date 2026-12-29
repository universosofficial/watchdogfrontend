import { Injectable, inject, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { User, AuthSession, TrustRadarResult, SafetyWarning } from '../models/user.model';
import { Business } from '../models/business.model';
import { ApiResponse } from '../models/api-response.model';
import { NotificationService } from './notification.service';

const TOKEN_KEY = 'dw_auth_token';
const USER_KEY = 'dw_auth_user';
const ACTIVE_BUSINESS_KEY = 'dw_active_business';
const AVAILABLE_BUSINESSES_KEY = 'dw_available_businesses';
const ACTIVE_PERSONA_KEY = 'dw_active_persona';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private notificationService = inject(NotificationService);

  private apiUrl = `${environment.apiUrl}/auth`;

  // Reactive state signals (tab-scoped sessionStorage so entering the app never silently bypasses login)
  readonly token = signal<string | null>(this.getStoredToken());
  readonly currentUser = signal<User | null>(this.getStoredUser());
  readonly activeBusiness = signal<Business | null>(this.getStoredBusiness());
  readonly availableBusinesses = signal<Business[]>(this.getStoredAvailableBusinesses());
  readonly activePersona = signal<'buyer' | 'seller'>(this.getStoredPersona());
  readonly trustRadar = signal<TrustRadarResult | null>(null);
  readonly activeWarnings = signal<SafetyWarning[]>([]);

  readonly isAuthenticated = computed(() => this.isTokenValid(this.token()) && !!this.currentUser());
  readonly isBuyer = computed(() => this.activePersona() === 'buyer');
  readonly isSeller = computed(() => this.activePersona() === 'seller');

  constructor() {
    // Clear any legacy persistent tokens in localStorage so entering the app requires signing in
    this.clearLegacyLocalStorage();

    // If stored token is missing/expired/corrupted, wipe session immediately
    if (this.token() && !this.isTokenValid(this.token())) {
      this.clearSessionState();
      return;
    }

    // Defer profile sync until after DI construction completes so jwtInterceptor avoids NG0200 circular dependency
    if (this.token()) {
      setTimeout(() => {
        if (this.token()) {
          this.getMe().subscribe({
            error: (err) => {
              if (err?.status === 401 || err?.status === 403) {
                this.logout();
              }
            }
          });
        }
      }, 0);
    }
  }

  hasValidSession(): boolean {
    const tok = this.token();
    if (!tok || !this.isTokenValid(tok) || !this.currentUser()) {
      if (tok) {
        this.clearSessionState();
      }
      return false;
    }
    return true;
  }

  private isTokenValid(token: string | null): boolean {
    if (!token || typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const payload = JSON.parse(atob(padded));
      if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  private clearLegacyLocalStorage(): void {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem(ACTIVE_BUSINESS_KEY);
      localStorage.removeItem(AVAILABLE_BUSINESSES_KEY);
      localStorage.removeItem(ACTIVE_PERSONA_KEY);
    } catch {}
  }

  private clearSessionState(): void {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(USER_KEY);
      sessionStorage.removeItem(ACTIVE_BUSINESS_KEY);
      sessionStorage.removeItem(AVAILABLE_BUSINESSES_KEY);
      sessionStorage.removeItem(ACTIVE_PERSONA_KEY);
    } catch {}
    this.clearLegacyLocalStorage();

    this.token.set(null);
    this.currentUser.set(null);
    this.activeBusiness.set(null);
    this.availableBusinesses.set([]);
    this.activePersona.set('buyer');
    this.trustRadar.set(null);
    this.activeWarnings.set([]);
  }

  /**
   * Request 6-digit SMS OTP for phone verification or password reset
   */
  requestOtp(phone: string, purpose: 'registration' | 'password_reset' | 'login' = 'registration'): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/request-otp`, { phone, purpose }).pipe(
      map(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Failed to send verification code');
        }
        return res.data;
      })
    );
  }

  /**
   * Phone registration with OTP verification
   */
  registerPhone(payload: {
    phone: string;
    otp: string;
    full_name: string;
    password?: string;
    country_code?: string;
    default_currency?: string;
    active_persona?: 'buyer' | 'seller';
    account_type?: 'individual' | 'corporate';
    terms_accepted?: boolean;
    age_confirmed?: boolean;
    business_name?: string;
  }): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/register-phone`, payload).pipe(
      map(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Registration failed');
        }
        return res.data;
      }),
      tap(data => {
        this.setSession({
          user: data.user,
          business: data.business || null,
          available_businesses: data.available_businesses || (data.business ? [data.business] : []),
          active_persona: data.active_persona || payload.active_persona || 'buyer',
          trust_radar: data.trust_radar || null,
          token: data.token
        });
      })
    );
  }

  /**
   * Phone-only login with password
   */
  loginPhone(credentials: { phone: string; password: string }): Observable<AuthSession> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/login-phone`, credentials).pipe(
      map(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Login failed');
        }
        return res.data;
      }),
      tap(data => {
        this.setSession({
          user: data.user,
          business: data.business || null,
          available_businesses: data.available_businesses || (data.business ? [data.business] : []),
          active_persona: data.active_persona || 'buyer',
          trust_radar: data.trust_radar || null,
          active_warnings: data.active_warnings || [],
          token: data.token
        });
      })
    );
  }

  /**
   * Legacy universal login
   */
  login(credentials: { email?: string; phone?: string; password: string }): Observable<AuthSession> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/login`, credentials).pipe(
      map(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Login failed');
        }
        return res.data;
      }),
      tap(data => {
        this.setSession({
          user: data.user,
          business: data.business || null,
          available_businesses: data.available_businesses || (data.business ? [data.business] : []),
          active_persona: data.active_persona || 'buyer',
          trust_radar: data.trust_radar || null,
          active_warnings: data.active_warnings || [],
          token: data.token
        });
      })
    );
  }

  /**
   * Switch between Buyer and Seller mode dynamically
   */
  switchPersona(persona: 'buyer' | 'seller'): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/switch-persona`, { persona }).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Failed switching workspace mode');
        return res.data;
      }),
      tap(data => {
        this.activePersona.set(persona);
        sessionStorage.setItem(ACTIVE_PERSONA_KEY, persona);
        if (data.token) {
          this.token.set(data.token);
          sessionStorage.setItem(TOKEN_KEY, data.token);
        }
        if (data.trust_radar) {
          this.trustRadar.set(data.trust_radar);
        }

        if (Array.isArray(data.active_warnings)) {
          this.activeWarnings.set(data.active_warnings);
        }
        const user = this.currentUser();
        if (user) {
          const updatedUser = { ...user, active_persona: persona };
          this.currentUser.set(updatedUser);
          sessionStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
        }
        this.notificationService.showSuccess(`Switched to ${persona === 'buyer' ? 'Buyer mode' : 'Seller mode'}`);
      })
    );
  }

  /**
   * Request password reset code via SMS
   */
  forgotPasswordRequestOtp(phone: string): Observable<any> {
    return this.requestOtp(phone, 'password_reset');
  }

  /**
   * Reset password with SMS OTP code
   */
  resetPassword(payload: { phone: string; otp: string; new_password: string }): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/reset-password`, payload).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Failed resetting password');
        return res.data;
      })
    );
  }

  /**
   * Fetch current authenticated user session
   */
  getMe(): Observable<any> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/me`).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Failed retrieving profile');
        return res.data;
      }),
      tap(data => {
        if (data.user) {
          const cleanUser = this.sanitizeUser(data.user)!;
          this.currentUser.set(cleanUser);
          sessionStorage.setItem(USER_KEY, JSON.stringify(cleanUser));
          if (cleanUser.active_persona) {
            this.activePersona.set(cleanUser.active_persona);
            sessionStorage.setItem(ACTIVE_PERSONA_KEY, cleanUser.active_persona);
          }
        }

        if (data.trust_radar) {
          this.trustRadar.set(data.trust_radar);
        }

        if (Array.isArray(data.active_warnings)) {
          this.activeWarnings.set(data.active_warnings);
        }

        const businesses: Business[] = data.businesses || [];
        this.availableBusinesses.set(businesses);
        sessionStorage.setItem(AVAILABLE_BUSINESSES_KEY, JSON.stringify(businesses));

        if (data.active_business_id) {
          const matched = businesses.find(b => b.id === data.active_business_id);
          if (matched) {
            this.activeBusiness.set(matched);
            sessionStorage.setItem(ACTIVE_BUSINESS_KEY, JSON.stringify(matched));
          }
        }
      })
    );
  }

  switchBusiness(businessId: string): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/switch-business`, { businessId }).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Failed switching business context');
        return res.data;
      }),
      tap(data => {
        if (data.token) {
          this.token.set(data.token);
          sessionStorage.setItem(TOKEN_KEY, data.token);
        }
        if (data.business) {
          this.activeBusiness.set(data.business);
          sessionStorage.setItem(ACTIVE_BUSINESS_KEY, JSON.stringify(data.business));
        }
        if (data.trust_radar) {
          this.trustRadar.set(data.trust_radar);
        }

        if (Array.isArray(data.active_warnings)) {
          this.activeWarnings.set(data.active_warnings);
        }
        this.notificationService.showSuccess(`Switched to ${data.business?.name || 'your business'}`);
      })
    );
  }

  updateProfile(payload: {
    full_name?: string;
    email?: string;
    phone?: string;
    default_currency?: string;
    business_name?: string;
    address?: string;
  }): Observable<any> {
    return this.http.put<ApiResponse<any>>(`${this.apiUrl}/me`, payload).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Failed updating profile');
        return res.data;
      }),
      tap(data => {
        if (data.user) {
          const cleanUser = this.sanitizeUser(data.user)!;
          this.currentUser.set(cleanUser);
          sessionStorage.setItem(USER_KEY, JSON.stringify(cleanUser));
        }
        if (data.business) {
          this.activeBusiness.set(data.business);
          sessionStorage.setItem(ACTIVE_BUSINESS_KEY, JSON.stringify(data.business));
        }
        this.notificationService.showSuccess('Profile information saved successfully');
      })
    );
  }

  uploadAvatar(file: File): Observable<{ avatar_url: string; user: User }> {
    const formData = new FormData();
    formData.append('avatar', file);
    return this.http.post<ApiResponse<{ avatar_url: string; user: User }>>(`${this.apiUrl}/avatar`, formData).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not upload profile photo');
        return res.data;
      }),
      tap(data => {
        if (data.user) {
          const cleanUser = this.sanitizeUser(data.user)!;
          this.currentUser.set(cleanUser);
          sessionStorage.setItem(USER_KEY, JSON.stringify(cleanUser));
        } else if (data.avatar_url && this.currentUser()) {
          const updated = { ...this.currentUser()!, avatar_url: data.avatar_url };
          this.currentUser.set(updated);
          sessionStorage.setItem(USER_KEY, JSON.stringify(updated));
        }
        this.notificationService.showSuccess('Profile photo saved!');
      })
    );
  }

  removeAvatar(): Observable<any> {
    return this.http.delete<ApiResponse<{ avatar_url: null; user: User }>>(`${this.apiUrl}/avatar`).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Failed removing profile photo');
        return res.data;
      }),
      tap(data => {
        if (data?.user) {
          const cleanUser = this.sanitizeUser(data.user)!;
          this.currentUser.set(cleanUser);
          sessionStorage.setItem(USER_KEY, JSON.stringify(cleanUser));
        } else if (this.currentUser()) {
          const updated = { ...this.currentUser()!, avatar_url: null };
          this.currentUser.set(updated);
          sessionStorage.setItem(USER_KEY, JSON.stringify(updated));
        }
        this.notificationService.showSuccess('Profile photo removed');
      })
    );
  }

  logout(): void {
    const activeToken = this.token();
    if (activeToken) {
      // Revoke server-side JWT immediately via token_version bump before clearing local state
      this.http.post(`${this.apiUrl}/logout`, {}, {
        headers: { Authorization: `Bearer ${activeToken}` }
      }).subscribe({ error: () => {} });
    }
    this.clearSessionState();
    this.router.navigate(['/auth/login']);
  }

  getToken(): string | null {
    return this.token();
  }

  setSession(session: AuthSession): void {
    const cleanUser = this.sanitizeUser(session.user)!;
    this.token.set(session.token);
    this.currentUser.set(cleanUser);
    this.activeBusiness.set(session.business);
    this.availableBusinesses.set(session.available_businesses);
    const persona = session.active_persona || cleanUser?.active_persona || 'buyer';
    this.activePersona.set(persona);
    if (session.trust_radar) {
      this.trustRadar.set(session.trust_radar);
    }
    if (Array.isArray(session.active_warnings)) {
      this.activeWarnings.set(session.active_warnings);
    }

    sessionStorage.setItem(TOKEN_KEY, session.token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(cleanUser));
    sessionStorage.setItem(ACTIVE_PERSONA_KEY, persona);

    if (session.business) {
      sessionStorage.setItem(ACTIVE_BUSINESS_KEY, JSON.stringify(session.business));
    }
    if (session.available_businesses) {
      sessionStorage.setItem(AVAILABLE_BUSINESSES_KEY, JSON.stringify(session.available_businesses));
    }
  }

  changePassword(current_password: string, new_password: string): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/change-password`, { current_password, new_password }).pipe(
      map(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Failed to change password');
        }
        // Rotate local JWT cleanly after backend increments token_version to sign out other devices
        if (res.data?.token) {
          this.token.set(res.data.token);
          try { sessionStorage.setItem(TOKEN_KEY, res.data.token); } catch {}
        }
        return res.data;
      })
    );
  }

  exportUserData(): Observable<any> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/data-export`).pipe(
      map(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Failed to export account data');
        }
        return res.data;
      })
    );
  }

  getUserConsents(): Observable<{ policy_version: string; consents: Array<{ id: string; consent_type: string; status: string; policy_version: string; created_at: string }> }> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/consents`).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Failed to load consent records');
        }
        return res.data;
      })
    );
  }

  patchCurrentUser(partial: Partial<User>): void {
    const cur = this.currentUser();
    if (!cur) return;
    const next = { ...cur, ...partial };
    this.currentUser.set(next);
    try { sessionStorage.setItem(USER_KEY, JSON.stringify(next)); } catch {}
  }

  withdrawConsent(consentType: 'biometric_liveness' | 'government_id' | 'device_location'): Observable<{ consent_type: string; status: string; deleted_files: string[]; message: string }> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/consents/withdraw`, { consent_type: consentType }).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Failed to withdraw consent');
        }
        return res.data;
      }),
      tap(() => {
        if (consentType === 'device_location') {
          this.patchCurrentUser({
            location_permission_status: 'denied',
            last_location_label: null,
            last_location_at: null
          });
        }
      })
    );
  }

  acknowledgeWarning(warningId: string): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/warnings/${encodeURIComponent(warningId)}/acknowledge`, {}).pipe(
      map(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Could not update warning');
        }
        return res.data;
      }),
      tap(() => {
        this.activeWarnings.update(list => list.filter(w => w.id !== warningId));
      })
    );
  }

  deleteAccount(password: string): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/delete-account`, { password }).pipe(
      map(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Failed to delete account');
        }
        return res.data;
      }),
      tap(() => {
        this.logout();
      })
    );
  }

  private getStoredToken(): string | null {
    try {
      const tok = sessionStorage.getItem(TOKEN_KEY);
      return this.isTokenValid(tok) ? tok : null;
    } catch {
      return null;
    }
  }

  private sanitizeUser(user: User | null): User | null {
    if (!user) return null;
    const rawEmail = typeof user.email === 'string' ? user.email.trim() : '';
    if (!rawEmail || /@phone\.digitalwatchdog\.ng$/i.test(rawEmail)) {
      return { ...user, email: undefined as any };
    }
    return user;
  }

  private getStoredUser(): User | null {
    try {
      const data = sessionStorage.getItem(USER_KEY);
      return data ? this.sanitizeUser(JSON.parse(data)) : null;
    } catch {
      return null;
    }
  }

  private getStoredBusiness(): Business | null {
    try {
      const data = sessionStorage.getItem(ACTIVE_BUSINESS_KEY);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  private getStoredAvailableBusinesses(): Business[] {
    try {
      const data = sessionStorage.getItem(AVAILABLE_BUSINESSES_KEY);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  private getStoredPersona(): 'buyer' | 'seller' {
    try {
      const data = sessionStorage.getItem(ACTIVE_PERSONA_KEY);
      return data === 'seller' ? 'seller' : 'buyer';
    } catch {
      return 'buyer';
    }
  }
}
