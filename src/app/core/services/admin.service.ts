import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/api-response.model';

@Injectable({
  providedIn: 'root'
})
export class AdminService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/admin`;

  readonly pendingReviewsCount = signal(0);
  readonly activeWarningsCount = signal(0);
  readonly refreshTick = signal(0);

  triggerRefresh(): void {
    this.refreshTick.update(v => v + 1);
  }

  getOverview(): Observable<any> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/overview`).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not load admin overview');
        return res.data;
      }),
      tap(data => {
        this.pendingReviewsCount.set(Number(data?.users?.pending_review || 0));
        this.activeWarningsCount.set(Number(data?.warnings?.active || 0));
      })
    );
  }

  listUsers(filters: {
    search?: string;
    moderation_status?: string;
    id_status?: string;
    min_risk?: number;
    page?: number;
    limit?: number;
  } = {}): Observable<any> {
    let params = new HttpParams();
    if (filters.search) params = params.set('search', filters.search);
    if (filters.moderation_status && filters.moderation_status !== 'all') params = params.set('moderation_status', filters.moderation_status);
    if (filters.id_status && filters.id_status !== 'all') params = params.set('id_status', filters.id_status);
    if (filters.min_risk && filters.min_risk > 0) params = params.set('min_risk', String(filters.min_risk));
    if (filters.page) params = params.set('page', String(filters.page));
    if (filters.limit) params = params.set('limit', String(filters.limit));

    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/users`, { params }).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not load users');
        return res.data;
      })
    );
  }

  getUserDossier(userId: string): Observable<any> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/users/${encodeURIComponent(userId)}`).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not load user information');
        return res.data;
      })
    );
  }

  getUserIdDocumentBlob(userId: string): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/users/${encodeURIComponent(userId)}/id-document`, {
      responseType: 'blob'
    });
  }

  submitVerifyDecision(userId: string, decision: 'approve' | 'reject', notes = ''): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/users/${encodeURIComponent(userId)}/verify-decision`, {
      decision,
      notes
    }).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Could not save verification decision');
        return res.data;
      })
    );
  }

  moderateUser(
    userId: string,
    payload: {
      action: 'warn' | 'restrict' | 'block' | 'restore';
      reason?: string;
      duration_days?: number | null;
      severity?: 'low' | 'medium' | 'high' | 'critical';
    }
  ): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/users/${encodeURIComponent(userId)}/moderate`, payload).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Could not update user account');
        return res.data;
      })
    );
  }

  setAdminRole(userId: string, is_platform_admin: boolean, reason = ''): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/users/${encodeURIComponent(userId)}/admin-role`, {
      is_platform_admin,
      reason
    }).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Could not update admin role');
        return res.data;
      })
    );
  }

  runAiScan(userId: string, issue_warning = true): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/users/${encodeURIComponent(userId)}/ai-scan`, {
      issue_warning
    }).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Could not run AI safety scan');
        return res.data;
      })
    );
  }

  listWarnings(filters: { status?: string; severity?: string; source?: string; limit?: number } = {}): Observable<any> {
    let params = new HttpParams();
    if (filters.status) params = params.set('status', filters.status);
    if (filters.severity && filters.severity !== 'all') params = params.set('severity', filters.severity);
    if (filters.source && filters.source !== 'all') params = params.set('source', filters.source);
    if (filters.limit) params = params.set('limit', String(filters.limit));

    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/warnings`, { params }).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not load warnings');
        return res.data;
      })
    );
  }

  reviewWarning(warningId: string, decision: 'dismiss' | 'escalate', notes = ''): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/warnings/${encodeURIComponent(warningId)}/review`, {
      decision,
      notes
    }).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Could not update warning');
        return res.data;
      })
    );
  }

  listDeals(filters: { status?: string; search?: string; has_warnings?: boolean; limit?: number } = {}): Observable<any> {
    let params = new HttpParams();
    if (filters.status && filters.status !== 'all') params = params.set('status', filters.status);
    if (filters.search) params = params.set('search', filters.search);
    if (filters.has_warnings) params = params.set('has_warnings', 'true');
    if (filters.limit) params = params.set('limit', String(filters.limit));

    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/deals`, { params }).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not load deals');
        return res.data;
      })
    );
  }

  getDealInvestigation(dealIdOrRef: string): Observable<any> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/deals/${encodeURIComponent(dealIdOrRef)}`).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not load deal investigation dossier');
        return res.data;
      })
    );
  }

  getDealEvidenceBlob(dealId: string, evidenceId: string): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/deals/${encodeURIComponent(dealId)}/evidence/${encodeURIComponent(evidenceId)}`, {
      responseType: 'blob'
    });
  }

  performDealAction(
    dealId: string,
    payload: {
      action: 'add_note' | 'freeze' | 'resolve_dispute' | 'cancel';
      reason: string;
      target_status?: 'active' | 'completed' | 'cancelled';
      notify_parties?: boolean;
    }
  ): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/deals/${encodeURIComponent(dealId)}/action`, payload).pipe(
      map(res => {
        if (!res.success) throw new Error(res.error?.message || 'Could not perform deal action');
        return res.data;
      })
    );
  }

  listAuditLogs(limit = 50): Observable<any> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/audit-logs`, {
      params: new HttpParams().set('limit', String(limit))
    }).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not load audit logs');
        return res.data;
      })
    );
  }

  listTeam(): Observable<{ count: number; accounts: any[] }> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/team`).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not load admin accounts');
        return res.data;
      })
    );
  }

  createTeamMember(payload: { email: string; password: string; full_name: string; role: string }): Observable<any> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/team`, payload).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not create admin account');
        return res.data;
      })
    );
  }

  updateTeamMember(adminId: string, payload: { is_active?: boolean; role?: string }): Observable<any> {
    return this.http.patch<ApiResponse<any>>(`${this.apiUrl}/team/${encodeURIComponent(adminId)}`, payload).pipe(
      map(res => {
        if (!res.success || !res.data) throw new Error(res.error?.message || 'Could not update admin account');
        return res.data;
      })
    );
  }
}
