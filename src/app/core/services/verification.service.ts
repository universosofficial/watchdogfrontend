import { Injectable, inject, signal, computed, effect } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap, map, catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/api-response.model';
import {
  VerificationStatus,
  VerificationTier,
  BiometricVerificationResult,
  BankAnchorResult
} from '../models/verification.model';
import { NotificationService } from './notification.service';
import { AuthService } from './auth.service';

@Injectable({
  providedIn: 'root'
})
export class VerificationService {
  private http = inject(HttpClient);
  private notificationService = inject(NotificationService);
  private authService = inject(AuthService);
  private router = inject(Router);

  private apiUrl = `${environment.apiUrl}/verification`;

  // Reactive state signals
  readonly status = signal<VerificationStatus | null>(null);
  readonly loading = signal<boolean>(false);
  readonly drawerOpen = signal<boolean>(false);
  // 1 = Biometric Face Verification, 2 = Bank Settlement Anchor
  readonly activeStep = signal<number>(1);

  // Inline Warning Modal for Tier Threshold Exceeded
  readonly warningModalOpen = signal<boolean>(false);
  readonly warningModalContext = signal<{
    title: string;
    message: string;
    currentTier: VerificationTier;
    requiredTier: VerificationTier;
    dealAmount?: number;
  } | null>(null);

  // Computed helper signals
  readonly activeTier = computed<VerificationTier>(() => {
    return this.status()?.active_tier || 'tier_1';
  });

  readonly accountType = computed<'individual' | 'corporate'>(() => {
    return this.status()?.account_type || this.authService.currentUser()?.account_type || 'corporate';
  });

  readonly isIndividual = computed(() => this.accountType() === 'individual');
  readonly isCorporate = computed(() => this.accountType() === 'corporate');

  readonly isBiometricVerified = computed<boolean>(() => {
    const s = this.status();
    if (s?.user?.is_biometric_verified !== undefined) {
      return Boolean(s.user.is_biometric_verified || s.business?.is_biometric_verified);
    }
    const user = this.authService.currentUser();
    const biz = this.authService.activeBusiness();
    return Boolean(user?.is_biometric_verified || biz?.is_biometric_verified);
  });

  readonly isBankVerified = computed<boolean>(() => {
    const s = this.status();
    if (s?.business?.is_bank_verified !== undefined) {
      return Boolean(s.business.is_bank_verified);
    }
    const biz = this.authService.activeBusiness();
    return Boolean(biz?.is_bank_verified);
  });

  readonly isIdVerified = computed<boolean>(() => {
    const s = this.status();
    if ((s as any)?.is_id_verified !== undefined) {
      return Boolean((s as any).is_id_verified);
    }
    const user = this.authService.currentUser() as any;
    const biz = this.authService.activeBusiness() as any;
    return Boolean(user?.id_status === 'verified' || user?.is_id_verified || biz?.id_status === 'verified');
  });

  readonly idStatus = computed<'unverified' | 'pending' | 'verified' | 'rejected'>(() => {
    const s = this.status() as any;
    const raw = s?.user?.id_status || (this.authService.currentUser() as any)?.id_status || 'unverified';
    return raw;
  });

  readonly isIdPending = computed<boolean>(() => this.idStatus() === 'pending');
  readonly isIdRejected = computed<boolean>(() => this.idStatus() === 'rejected');

  readonly idReviewNotes = computed<string | null>(() => {
    const s = this.status() as any;
    return s?.user?.id_review_notes || (this.authService.currentUser() as any)?.id_review_notes || null;
  });

  readonly nubanLiveEnabled = computed<boolean>(() => {
    const s = this.status() as any;
    return s?.nuban_live_enabled !== false;
  });

  readonly manualReviewRequired = computed<boolean>(() => {
    const s = this.status() as any;
    return Boolean(s?.manual_review_required);
  });

  readonly isVerified = computed<boolean>(() => {
    return this.isIdVerified() || this.isBiometricVerified() || this.isBankVerified();
  });

  readonly isCompleteDualVerified = computed<boolean>(() => {
    return (this.isIdVerified() || this.isBankVerified()) && this.isBiometricVerified();
  });

  readonly verificationChecklist = computed(() => {
    const phone = Boolean(this.status()?.user?.phone_verified || this.authService.currentUser()?.phone_verified);
    const bio = this.isBiometricVerified();
    const idOk = this.isIdVerified() || this.isBankVerified();
    const complete = bio && idOk;

    let reqStep = 1;
    if (!bio) reqStep = 1;
    else if (!idOk) reqStep = 2;

    return {
      account_type: this.status()?.account_type || 'individual',
      phone_verified: phone,
      biometric_verified: bio,
      id_verified: this.isIdVerified(),
      bank_verified: this.isBankVerified(),
      is_complete: complete,
      required_step: reqStep
    };
  });

  readonly isTier1 = computed(() => this.activeTier() === 'tier_1');
  readonly isTier2 = computed(() => this.activeTier() === 'tier_2');
  readonly isTier3 = computed(() => this.activeTier() === 'tier_3');

  readonly tierShieldBadge = computed(() => {
    const tier = this.activeTier();
    const dual = this.isCompleteDualVerified();
    const single = this.isVerified();

    if (dual || tier === 'tier_3') {
      return {
        label: 'TIER 3: DUAL-ANCHOR VERIFIED',
        shortLabel: 'Dual-Anchor Verified',
        themeClass: 'tier-badge-tier3',
        icon: '',
        unlocked: true,
        limitText: 'Unlimited Ceiling'
      };
    }
    if (single || tier === 'tier_2') {
      return {
        label: this.isIdVerified() ? 'TIER 2: GOVERNMENT ID VERIFIED' : (this.isBankVerified() ? 'TIER 2: BANK ANCHORED' : 'TIER 2: BIOMETRIC VERIFIED'),
        shortLabel: 'Verified',
        themeClass: 'tier-badge-tier2',
        icon: '',
        unlocked: true,
        limitText: 'Up to ₦5,000,000'
      };
    }
    // Tier 1 (Unverified)
    return {
      label: 'TIER 1: UNVERIFIED SELLER',
      shortLabel: 'Action Restricted',
      themeClass: 'tier-badge-tier1',
      icon: '⚠️',
      unlocked: false,
      limitText: 'Verification Required'
    };
  });

  constructor() {
    // Automatically sync verification status whenever a user logs in, and clear on logout
    effect(() => {
      const tok = this.authService.token();
      if (tok) {
        this.fetchStatus().subscribe({ error: () => {} });
      } else {
        this.status.set(null);
      }
    });
  }

  /**
   * Fetch current dual-anchor status, verified bank details, and transaction limits
   */
  fetchStatus(): Observable<VerificationStatus> {
    this.loading.set(true);
    return this.http.get<ApiResponse<VerificationStatus>>(`${this.apiUrl}/status`).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Failed to fetch verification status');
        }
        return res.data;
      }),
      tap(data => {
        this.status.set(data);
        this.loading.set(false);
      }),
      catchError(err => {
        this.loading.set(false);
        return throwError(() => err);
      })
    );
  }

  /**
   * Navigate to the Verification Center Component
   */
  openDrawer(step?: number) {
    if (step) {
      this.activeStep.set(step);
    } else {
      const checklist = this.verificationChecklist();
      this.activeStep.set(checklist.required_step || 1);
    }
    this.drawerOpen.set(false);
    this.router.navigate(['/verification'], { queryParams: { step: this.activeStep() } });
  }

  goToVerification(step?: number) {
    this.openDrawer(step);
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  /**
   * Warning Modal Controls
   */
  openWarningModal(context: {
    title?: string;
    message?: string;
    currentTier?: VerificationTier;
    requiredTier?: VerificationTier;
    dealAmount?: number;
  }) {
    const curTier = context.currentTier || this.activeTier();
    const reqTier = context.requiredTier || (context.dealAmount && context.dealAmount > 5000000 ? 'tier_3' : 'tier_2');

    this.warningModalContext.set({
      title: context.title || 'Transaction Clearance Required',
      message:
        context.message ||
        `This deal amount exceeds your current clearance tier. Complete bank identity verification or 3D facial verification to unlock higher deal volumes.`,
      currentTier: curTier,
      requiredTier: reqTier,
      dealAmount: context.dealAmount
    });
    this.warningModalOpen.set(true);
  }

  closeWarningModal() {
    this.warningModalOpen.set(false);
    this.warningModalContext.set(null);
  }

  upgradeFromModal() {
    const ctx = this.warningModalContext();
    this.closeWarningModal();
    const targetStep = !this.isBiometricVerified() ? 1 : 2;
    this.openDrawer(targetStep);
  }

  /**
   * 3D Biometric Facial Liveness Verification
   */
  verifyBiometricLiveness(payload: {
    selfie_image: string;
    id_photo?: string;
    biometric_consent?: boolean;
  }): Observable<BiometricVerificationResult> {
    return this.http.post<ApiResponse<BiometricVerificationResult>>(`${this.apiUrl}/biometric/liveness`, payload).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Biometric liveness verification failed');
        }
        return res.data;
      }),
      tap(data => {
        if (data.trust_radar) {
          this.authService.trustRadar.set(data.trust_radar);
        }
        this.fetchStatus().subscribe({ error: () => {} });
        this.authService.getMe().subscribe({ error: () => {} });
      })
    );
  }

  /**
   * Backward-compatible alias for biometric verification
   */
  verifyDojahLiveness(payload: {
    selfie_image: string;
    id_photo?: string;
  }): Observable<BiometricVerificationResult> {
    return this.verifyBiometricLiveness(payload);
  }

  /**
   * High-Profile Deal Biometric Step-Up Authorization (1:1 Face Match)
   * Matches live selfie against enrolled user's baseline face template
   */
  verifyBiometricStepUp(payload: {
    live_selfie: string;
    deal_id?: string;
    action?: string;
    amount?: number;
  }): Observable<{
    success: boolean;
    authorized: boolean;
    auth_id: string;
    reference: string;
    similarity_score: number;
    liveness_score: number;
    user_name: string;
    timestamp: string;
  }> {
    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/biometric/step-up`, payload).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Biometric step-up authorization failed');
        }
        return res.data;
      })
    );
  }

  /**
   * Query Trust Radar badge and risk score
   */
  getTrustRadar(businessId?: string): Observable<any> {
    const url = businessId ? `${this.apiUrl}/trust-radar/${businessId}` : `${this.apiUrl}/trust-radar`;
    return this.http.get<ApiResponse<any>>(url).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Failed fetching trust score');
        }
        return res.data;
      })
    );
  }

  /**
   * Fetch list of supported Nigerian commercial banks & fintech institutions
   */
  getSupportedBanks(): Observable<Array<{ name: string; code: string; slug?: string }>> {
    return this.http.get<ApiResponse<{ banks: Array<{ name: string; code: string; slug?: string }> }>>(`${this.apiUrl}/banks`).pipe(
      map(res => {
        if (!res.success || !res.data?.banks) {
          throw new Error(res.error?.message || 'Failed to fetch supported banks');
        }
        return res.data.banks;
      })
    );
  }

  /**
   * Resolves NUBAN account number against CBN/NIBSS directory
   */
  resolveBankAccount(accountNumber: string, bankCode: string): Observable<{
    account_number: string;
    account_name: string;
    bank_code: string;
    bank_name: string;
  }> {
    return this.http.post<ApiResponse<{
      account_number: string;
      account_name: string;
      bank_code: string;
      bank_name: string;
    }>>(`${this.apiUrl}/bank/resolve`, {
      account_number: accountNumber,
      bank_code: bankCode
    }).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Failed to resolve bank account');
        }
        return res.data;
      })
    );
  }

  /**
   * Upload and verify official Government ID (NIN, Driver's License, Voter's Card, Passport)
   * Uses multipart/form-data whenever a File is attached so binary photos go straight to Cloudinary/Storage
   */
  uploadGovernmentId(payload: {
    id_type: string;
    id_number: string;
    file?: File | null;
    id_document_url?: string;
    notes?: string;
    identity_consent?: boolean;
  }): Observable<any> {
    this.loading.set(true);

    let body: any = payload;
    if (payload.file) {
      const formData = new FormData();
      formData.append('id_type', payload.id_type);
      formData.append('id_number', payload.id_number);
      formData.append('document', payload.file);
      formData.append('identity_consent', String(payload.identity_consent === true));
      if (payload.notes) {
        formData.append('notes', payload.notes);
      }
      body = formData;
    }

    return this.http.post<ApiResponse<any>>(`${this.apiUrl}/government-id`, body).pipe(
      tap((res) => {
        this.loading.set(false);
        if (res.success) {
          const isPending = res.data?.id_status === 'pending' || res.data?.id_status === 'pending_review';
          this.notificationService.showSuccess(
            isPending
              ? 'Government ID submitted for quick compliance review.'
              : 'Government ID verified successfully!'
          );
          this.fetchStatus().subscribe({ error: () => {} });
          this.authService.getMe().subscribe({ error: () => {} });
        }
      }),
      map((res) => {
        if (!res.success) throw new Error(res.error?.message || 'Failed verifying Government ID');
        return res.data;
      }),
      catchError((err) => {
        this.loading.set(false);
        const msg = err.error?.error?.message || err.error?.message || err.message || 'Failed verifying Government ID';
        this.notificationService.showError(msg);
        return throwError(() => err);
      })
    );
  }

  /**
   * Anchors and locks verified bank account to current seller profile
   */
  anchorBankAccount(payload: {
    accountNumber: string;
    bankCode: string;
    bankName: string;
  }): Observable<BankAnchorResult> {
    return this.http.post<ApiResponse<BankAnchorResult>>(`${this.apiUrl}/bank`, {
      account_number: payload.accountNumber,
      bank_code: payload.bankCode,
      bank_name: payload.bankName
    }).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Failed to anchor bank account');
        }
        return res.data;
      }),
      tap(data => {
        const activeBiz = this.authService.activeBusiness();
        if (activeBiz && data.bank_anchor) {
          const updatedBiz = {
            ...activeBiz,
            bank_name: data.bank_anchor.bank_name,
            bank_code: data.bank_anchor.bank_code,
            verified_account_number: data.bank_anchor.verified_account_number,
            verified_account_name: data.bank_anchor.verified_account_name,
            is_bank_verified: true,
            trust_status: 'safe' as const
          };
          this.authService.activeBusiness.set(updatedBiz);
        }
        this.fetchStatus().subscribe();
      })
    );
  }

  /**
   * Platform Admin: Fetch KYC Government ID review queue
   */
  getAdminKycQueue(status: 'pending' | 'verified' | 'rejected' | 'all' = 'pending'): Observable<{
    status_filter: string;
    counts: { pending: number; verified: number; rejected: number };
    items: Array<{
      user_id: string;
      full_name: string;
      phone: string;
      email: string;
      account_type: string;
      id_type: string;
      id_number: string;
      id_status: string;
      id_verified_at: string | null;
      id_review_notes: string | null;
      id_reviewed_at: string | null;
      verification_method: string | null;
      is_biometric_verified: boolean;
      biometric_confidence: number | null;
      submitted_at: string;
      has_document: boolean;
      business_id: string | null;
      business_name: string | null;
      is_bank_verified: boolean;
      bank_name: string | null;
      verified_account_name: string | null;
    }>;
  }> {
    return this.http.get<ApiResponse<any>>(`${this.apiUrl}/admin/kyc-queue?status=${encodeURIComponent(status)}`).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Failed loading KYC review queue');
        }
        return res.data;
      })
    );
  }

  /**
   * Platform Admin: Download a user's private Government ID document as authenticated Blob
   */
  getAdminKycDocumentBlob(userId: string): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/admin/kyc/${encodeURIComponent(userId)}/document`, {
      responseType: 'blob'
    });
  }

  /**
   * Platform Admin: Approve or Reject a user's Government ID submission
   */
  submitAdminKycDecision(userId: string, decision: 'approve' | 'reject', notes = ''): Observable<any> {
    return this.http.post<ApiResponse<any>>(
      `${this.apiUrl}/admin/kyc/${encodeURIComponent(userId)}/decision`,
      { decision, notes }
    ).pipe(
      map(res => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || 'Failed submitting review decision');
        }
        return res.data;
      })
    );
  }
}
