import { Injectable, inject, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, map, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/api-response.model';

const ADMIN_TOKEN_KEY = 'dw_admin_token';
const ADMIN_PROFILE_KEY = 'dw_admin_profile';

export interface AdminProfile {
  id: string;
  email?: string | null;
  phone?: string | null;
  full_name: string;
  role: 'super_admin' | 'reviewer' | 'moderator';
  auth_source: 'admin_account' | 'user_admin';
  is_platform_admin: boolean;
  last_login_at?: string | null;
  last_login_latitude?: number | null;
  last_login_longitude?: number | null;
  last_login_location_label?: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class AdminAuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private apiUrl = `${environment.apiUrl}/admin/auth`;

  readonly token = signal<string | null>(this.getStoredToken());
  readonly currentAdmin = signal<AdminProfile | null>(this.getStoredAdmin());
  readonly isAdminAuthenticated = computed(() => this.isAdminTokenValid(this.token()) && !!this.currentAdmin());

  constructor() {
    if (this.token() && !this.isAdminTokenValid(this.token())) {
      this.clearSession();
    }
  }

  hasValidAdminSession(): boolean {
    const tok = this.token();
    if (!tok || !this.isAdminTokenValid(tok) || !this.currentAdmin()) {
      if (tok) this.clearSession();
      return false;
    }
    return true;
  }

  getToken(): string | null {
    return this.token();
  }

  login(
    identifier: string,
    password: string,
    location: { latitude: number; longitude: number; accuracy_meters?: number | null }
  ): Observable<{ admin: AdminProfile; token: string }> {
    return this.http.post<ApiResponse<{ admin: AdminProfile; token: string }>>(`${this.apiUrl}/login`, {
      identifier: identifier.trim(),
      password,
      location
    }).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Admin sign-in failed');
        }
        return res.data;
      }),
      tap(data => {
        this.setSession(data.admin, data.token);
      })
    );
  }

  getMe(): Observable<AdminProfile> {
    return this.http.get<ApiResponse<{ admin: AdminProfile }>>(`${this.apiUrl}/me`).pipe(
      map(res => {
        if (!res.success || !res.data?.admin) {
          throw new Error(res.error?.message || 'Admin session expired');
        }
        return res.data.admin;
      }),
      tap(admin => {
        this.currentAdmin.set(admin);
        try { sessionStorage.setItem(ADMIN_PROFILE_KEY, JSON.stringify(admin)); } catch {}
      })
    );
  }

  changePassword(current_password: string, new_password: string): Observable<{ message: string; token: string }> {
    return this.http.post<ApiResponse<{ message: string; token: string }>>(`${this.apiUrl}/change-password`, {
      current_password,
      new_password
    }).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Could not update password');
        }
        return res.data;
      }),
      tap(data => {
        if (data.token) {
          this.token.set(data.token);
          try { sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token); } catch {}
        }
      })
    );
  }

  logout(): void {
    const activeToken = this.token();
    if (activeToken) {
      this.http.post(`${this.apiUrl}/logout`, {}, {
        headers: { Authorization: `Bearer ${activeToken}` }
      }).subscribe({ error: () => {} });
    }
    this.clearSession();
    this.router.navigate(['/admin/login']);
  }

  private setSession(admin: AdminProfile, token: string): void {
    this.token.set(token);
    this.currentAdmin.set(admin);
    try {
      sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
      sessionStorage.setItem(ADMIN_PROFILE_KEY, JSON.stringify(admin));
    } catch {}
  }

  private clearSession(): void {
    this.token.set(null);
    this.currentAdmin.set(null);
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      sessionStorage.removeItem(ADMIN_PROFILE_KEY);
    } catch {}
  }

  private isAdminTokenValid(token: string | null): boolean {
    if (!token || typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const payload = JSON.parse(atob(padded));
      if (payload.scope !== 'admin') return false;
      if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) return false;
      return true;
    } catch {
      return false;
    }
  }

  private getStoredToken(): string | null {
    try {
      const tok = sessionStorage.getItem(ADMIN_TOKEN_KEY);
      return this.isAdminTokenValid(tok) ? tok : null;
    } catch {
      return null;
    }
  }

  private getStoredAdmin(): AdminProfile | null {
    try {
      const raw = sessionStorage.getItem(ADMIN_PROFILE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
}
