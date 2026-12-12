import { Component, inject, OnInit, OnDestroy, signal, computed, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { DealService } from '../../../core/services/deal.service';
import { AuthService } from '../../../core/services/auth.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ThemeService } from '../../../core/services/theme.service';
import { VerificationService } from '../../../core/services/verification.service';
import { LivenessService } from '../../../core/services/liveness.service';
import { 
  Deal, 
  DealDetailsResponse, 
  PaymentRecord, 
  DeliveryRecord, 
  Obligation, 
  DisputeRecord 
} from '../../../core/models/deal.model';
import { formatMoneyAmount } from '../../../shared/utils/money.util';
import { triggerHapticFeedback } from '../../../shared/utils/haptics.util';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';

export type FeedEventType = 'payment' | 'delivery' | 'invitation' | 'dispute' | 'milestone' | 'terms';

export interface SocialFeedItem {
  id: string;
  dealId: string;
  dealRef: string;
  dealTitle: string;
  type: FeedEventType;
  timestamp: string;
  actorName: string;
  actorRole: 'buyer' | 'supplier' | 'system';
  isCurrentUserActor: boolean;
  payment?: PaymentRecord & { receiptUrl?: string };
  delivery?: DeliveryRecord & { waybillPhotoUrl?: string };
  dispute?: DisputeRecord;
  obligation?: Obligation;
  dealData?: Deal;
  termsText?: string;
  versionNumber?: number;
  needsRecipientConfirmation?: boolean;
  needsBuyerAcknowledgement?: boolean;
  needsCounterpartyAcceptance?: boolean;
}

@Component({
  selector: 'app-deal-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, StatusBadgeComponent],
  templateUrl: './deal-workspace.component.html',
  styleUrls: ['./deal-workspace.component.css']
})
export class DealWorkspaceComponent implements OnInit, OnDestroy {
  route = inject(ActivatedRoute);
  router = inject(Router);
  dealService = inject(DealService);
  authService = inject(AuthService);
  notificationService = inject(NotificationService);
  themeService = inject(ThemeService);
  verificationService = inject(VerificationService);
  livenessService = inject(LivenessService);

  isProduction = environment.production;

  // Active Deal Signals
  dealId = signal<string>('');
  loading = signal<boolean>(true);
  error = signal<string | null>(null);
  activeDealDetails = signal<DealDetailsResponse | null>(null);
  copiedInviteLink = signal<boolean>(false);
  copiedBankDetails = signal<boolean>(false);

  // Omnichannel Share Modal State
  showShareModal = signal<boolean>(false);
  activeShareTab = signal<'link' | 'ref' | 'sms' | 'email'>('link');
  sharePhoneNumber = signal<string>('');
  shareEmailAddress = signal<string>('');
  shareSmsLoading = signal<boolean>(false);
  shareEmailLoading = signal<boolean>(false);
  copiedDealRef = signal<boolean>(false);
  copiedDealDirectUrl = signal<boolean>(false);

  // Counterparty Verification status
  isCounterpartyVerified = computed(() => {
    const details = this.activeDealDetails();
    if (!details) return false;
    return Boolean(
      (details.participants as any)?.is_counterparty_verified ||
      (details.deal as any)?.is_counterparty_verified ||
      (details.deal as any)?.counterparty_verified
    );
  });

  // Social feed & chat
  feedItems = signal<SocialFeedItem[]>([]);
  chatInputText = signal<string>('');

  // Financial reconciliation summary
  reconciliation = computed(() => {
    const details = this.activeDealDetails();
    if (!details || !details.deal) {
      return { agreedValue: 0, reportedValue: 0, confirmedValue: 0, outstandingValue: 0, currency: 'NGN' };
    }

    const agreedValue = Number(details.deal.amount || 0);
    const payments = details.payments || [];
    const reportedValue = payments.reduce((acc, p) => acc + Number(p.reported_amount || p.expected_amount || 0), 0);
    const confirmedValue = payments
      .filter(p => p.status === 'confirmed')
      .reduce((acc, p) => acc + Number(p.reported_amount || p.expected_amount || 0), 0);
    const outstandingValue = Math.max(0, agreedValue - confirmedValue);

    return {
      agreedValue,
      reportedValue: reportedValue > 0 ? reportedValue : agreedValue,
      confirmedValue,
      outstandingValue,
      currency: details.deal.currency || 'NGN'
    };
  });

  isBuyer = computed(() => this.authService.isBuyer());
  isSeller = computed(() => this.authService.isSeller());

  // Per-deal Role resolution (deterministic via deal.creator_role first, fallback to activePersona for legacy deals)
  getDealRole(deal: Deal | undefined | null): 'buying' | 'supplying' {
    const details = this.activeDealDetails();
    const effectiveDeal = deal || details?.deal;
    const currentBizId = this.authService.activeBusiness()?.id;
    const creatorId = effectiveDeal?.creator_business_id || details?.participants?.creator?.id;

    if (effectiveDeal?.creator_role === 'buyer' || effectiveDeal?.creator_role === 'seller') {
      const isCreator = !!currentBizId && creatorId === currentBizId;
      const myRole = isCreator
        ? effectiveDeal.creator_role
        : (effectiveDeal.creator_role === 'buyer' ? 'seller' : 'buyer');
      return myRole === 'seller' ? 'supplying' : 'buying';
    }

    if (this.authService.isSeller()) return 'supplying';
    if (this.authService.isBuyer()) return 'buying';
    if (!effectiveDeal) return 'buying';
    const creatorIsVerified = details?.participants?.creator?.is_bank_verified;
    if (creatorIsVerified) {
      return creatorId === currentBizId ? 'supplying' : 'buying';
    }
    return creatorId === currentBizId ? 'buying' : 'supplying';
  }

  isCurrentUserCreator(): boolean {
    const details = this.activeDealDetails();
    if (!details) return false;
    const currentBizId = this.authService.activeBusiness()?.id;
    const creatorId = details.deal.creator_business_id || details.participants?.creator?.id;
    return !!currentBizId && creatorId === currentBizId;
  }

  hasCurrentUserAccepted(): boolean {
    const details = this.activeDealDetails();
    if (!details || !details.acceptances_status) return false;
    const isCreator = this.isCurrentUserCreator();
    return isCreator
      ? Boolean(details.acceptances_status.creator_accepted)
      : Boolean(details.acceptances_status.counterparty_accepted);
  }

  getSellerName(): string {
    const details = this.activeDealDetails();
    if (!details) return 'Seller';
    const creatorRole = details.deal.creator_role;
    if (creatorRole === 'seller') {
      return details.participants?.creator?.name || 'Seller';
    }
    if (creatorRole === 'buyer') {
      return details.participants?.counterparty?.name || details.deal.counterparty_business_name || 'Seller';
    }
    return details.participants?.counterparty?.name || details.participants?.creator?.name || 'Seller';
  }

  getEvidenceUrl(photo: { id: string; preview_url?: string }): string {
    const dealId = this.activeDealDetails()?.deal?.id || this.dealId();
    if (photo.preview_url && /^https?:\/\//i.test(photo.preview_url)) {
      return photo.preview_url;
    }
    const token = this.authService.getToken() || '';
    return `${this.dealService.apiUrl}/${dealId}/evidence/${photo.id}/download?token=${encodeURIComponent(token)}`;
  }

  getShareLink(dealId: string): string {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://app.watchdog.univasos.com';
    return `${origin}/d/${dealId}`;
  }

  completingDeal = signal<boolean>(false);

  onCompleteDeal(dealId: string): void {
    if (this.completingDeal()) return;
    this.completingDeal.set(true);
    this.dealService.completeDeal(dealId, 'Delivery and payment verified complete by participant').subscribe({
      next: () => {
        this.completingDeal.set(false);
        triggerHapticFeedback('success');
        this.notificationService.showSuccess('Deal completed and sealed! You can now download the certificate or rate your partner.');
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        this.completingDeal.set(false);
        triggerHapticFeedback('warning');
        this.notificationService.showError(err.error?.error?.message || err.message || 'Unable to complete deal yet.');
      }
    });
  }

  getPartnerName(): string {
    const details = this.activeDealDetails();
    if (!details) return 'Trading Partner';
    const isCreator = this.isCurrentUserCreator();
    if (isCreator) {
      return details.participants?.counterparty?.name || details.deal.counterparty_business_name || 'Supplier Partner';
    } else {
      return details.participants?.creator?.name || details.deal.creator_business_name || 'Buyer Partner';
    }
  }

  // Drawers & Modals Signals
  showWaybillDrawer = signal(false);
  showPaymentDrawer = signal(false);
  showDisputeDrawer = signal(false);
  showTermsModal = signal(false);
  showVersionCompareModal = signal(false);
  previewPhotoUrl = signal<string | null>(null);

  // High-Profile Biometric Step-Up Authorization Modal (1:1 Face Match)
  readonly HIGH_VALUE_THRESHOLD = 3000000; // ₦3,000,000+ requires 1:1 biometric authorization
  showBiometricStepUpModal = signal(false);
  stepUpPendingAction = signal<{
    type: 'confirm_payment' | 'accept_deal';
    dealId: string;
    paymentId?: string;
    amount: number;
    title: string;
  } | null>(null);
  stepUpCameraActive = signal(false);
  stepUpCameraLoading = signal(false);
  stepUpSelfie = signal<string | null>(null);
  stepUpVerifying = signal(false);
  stepUpVerified = signal(false);
  stepUpMatchScore = signal<number | null>(null);
  stepUpError = signal<string | null>(null);
  private stepUpMediaStream: MediaStream | null = null;

  @ViewChild('stepUpVideo') stepUpVideo?: ElementRef<HTMLVideoElement>;
  @ViewChild('stepUpCanvas') stepUpCanvas?: ElementRef<HTMLCanvasElement>;

  // --- One-Time Just-In-Time Verification Modal (Triggered strictly on first Deal Acceptance) ---
  showAcceptVerifyModal = signal<boolean>(false);
  acceptVerifyPendingDealId = signal<string | null>(null);
  acceptVerifyStep = signal<'face' | 'id' | 'done'>('face');
  verifyConsentAccepted = signal<boolean>(false);

  // Step 1: Face Check
  verifyCameraActive = signal<boolean>(false);
  verifyCameraLoading = signal<boolean>(false);
  verifyCameraError = signal<string | null>(null);
  verifyCapturedSelfie = signal<string | null>(null);
  verifyFaceSubmitting = signal<boolean>(false);
  private verifyMediaStream: MediaStream | null = null;

  @ViewChild('verifyVideo') verifyVideo?: ElementRef<HTMLVideoElement>;
  @ViewChild('verifyCanvas') verifyCanvas?: ElementRef<HTMLCanvasElement>;

  // Step 2: Government ID
  readonly verifyIdTypes = [
    { value: 'nin', label: 'NIN Slip', placeholder: '11-digit NIN number', hint: 'Official 11-digit National Identification Number' },
    { value: 'drivers_license', label: "Driver's License", placeholder: 'e.g. AAA00000AA00', hint: 'Federal Road Safety Corps issued license' },
    { value: 'voters_card', label: "Voter's Card", placeholder: '19-character VIN', hint: 'INEC Permanent Voter Card (PVC)' },
    { value: 'passport', label: 'Passport', placeholder: 'e.g. A01234567', hint: 'Official International Passport' }
  ] as const;
  verifyIdType = signal<'nin' | 'drivers_license' | 'voters_card' | 'passport'>('nin');
  verifyIdNumber = signal<string>('');
  verifyIdFile = signal<File | null>(null);
  verifyIdPreview = signal<string | null>(null);
  verifyIdSubmitting = signal<boolean>(false);
  verifyIdError = signal<string | null>(null);

  currentVerifyIdMeta = computed(() => {
    const t = this.verifyIdType();
    return this.verifyIdTypes.find(x => x.value === t) || this.verifyIdTypes[0];
  });

  // Waybill Form State
  waybillCarrier = signal('');
  waybillPlate = signal('');
  waybillDriver = signal('');
  waybillChecklist = signal('');
  waybillFile = signal<File | null>(null);

  // Payment Form State
  paymentMode = signal<'full' | 'instalment'>('full');
  paymentAmount = signal<number | null>(null);
  paymentBankRef = signal('');
  paymentPayerNotes = signal('');
  paymentReceiptFile = signal<File | null>(null);
  paymentReceiptPreview = signal<string | null>(null);
  paymentSubmitting = signal(false);

  // Terms Edit State
  showTermsEditModal = signal(false);
  termsEditText = signal('');
  termsEditSubmitting = signal(false);

  // Dispute Form State
  disputeCategory = signal<'quality' | 'delivery' | 'payment'>('delivery');
  disputeDescription = signal('');

  // Discrepancy Modal
  showDiscrepancyModal = signal<boolean>(false);
  discrepancyType = signal<'funds_not_seen' | 'partial_delivery' | 'delayed'>('funds_not_seen');
  discrepancyNotes = signal<string>('');
  discrepancySubmitting = signal<boolean>(false);

  // --- Live Background Polling & Visibility Sync ---
  private pollingTimer: any = null;
  private visibilityListener = () => {
    if (typeof document !== 'undefined' && !document.hidden) {
      this.silentRefreshDeal();
    }
  };
  lastSyncedAt = signal<Date | null>(null);

  // --- Reputation & Review State ---
  showReviewModal = signal(false);
  reviewRating = signal(5);
  reviewComment = signal('');
  reviewSubmitting = signal(false);
  dealReviews = signal<any[]>([]);
  userHasReviewed = signal(false);

  // --- Structured Dispute Response State ---
  showDisputeResponseModal = signal(false);
  activeDisputeForResponse = signal<DisputeRecord | null>(null);
  disputeResponseText = signal('');
  disputeProposedTerms = signal('');
  disputeResponseSubmitting = signal(false);

  // --- 1-Page Printable Certificate State ---
  showCertificateModal = signal(false);

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const id = params.get('dealId');
      if (id) {
        this.dealId.set(id);
        const shouldClaim = this.route.snapshot.queryParamMap.get('claim') === 'true';
        if (shouldClaim) {
          this.claimAndLoadDeal(id);
        } else {
          this.loadDealContext(id);
        }
      }
    });

    this.route.queryParamMap.subscribe(queryParams => {
      if (queryParams.get('action') === 'waybill') {
        this.showWaybillDrawer.set(true);
      } else if (queryParams.get('action') === 'payment') {
        this.openPaymentDrawer();
      } else if (queryParams.get('action') === 'dispute') {
        this.showDisputeDrawer.set(true);
      } else if (queryParams.get('share') === 'true' || queryParams.get('share') === 'sms') {
        this.openShareModal(queryParams.get('share') === 'sms' ? 'sms' : 'link');
      }
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityListener);
    }

    // 8-second live background sync (only when tab is visible)
    this.pollingTimer = setInterval(() => {
      this.silentRefreshDeal();
    }, 8000);
  }

  private silentRefreshDeal(): void {
    const id = this.dealId();
    if (!id || (typeof document !== 'undefined' && document.hidden) || this.loading() || !this.activeDealDetails()) {
      return;
    }
    this.dealService.getDealById(id).subscribe({
      next: (details) => {
        this.activeDealDetails.set(details);
        this.assembleSocialFeed(details);
        this.lastSyncedAt.set(new Date());
        if (details.deal.status === 'completed') {
          this.loadReviews(id);
        }
      },
      error: () => {}
    });
  }

  private claimAndLoadDeal(dealId: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.dealService.claimDeal(dealId).subscribe({
      next: (res) => {
        // Strip ?claim=true from URL cleanly after claiming
        this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { claim: null },
          queryParamsHandling: 'merge',
          replaceUrl: true
        });
        if (res.role === 'counterparty') {
          this.notificationService.showSuccess('Agreement linked to your account. Review the terms below to sign.');
        }
        this.loadDealContext(dealId, true);
      },
      error: (err) => {
        // If already a participant or non-claimable, still try loading directly to show accurate error/state
        if (err.status === 403 || err.status === 400) {
          this.loading.set(false);
          this.error.set(err.error?.error?.message || 'Unable to claim this agreement link.');
        } else {
          this.loadDealContext(dealId, true);
        }
      }
    });
  }

  ngOnDestroy(): void {
    this.stopStepUpCamera();
    this.stopVerifyCamera();
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
    }
  }

  backToDeals(): void {
    this.router.navigate(['/deals']);
  }

  loadDealContext(dealId: string, skipAutoClaim = false): void {
    this.loading.set(true);
    this.error.set(null);
    this.dealService.getDealById(dealId).subscribe({
      next: (details) => {
        this.activeDealDetails.set(details);
        this.assembleSocialFeed(details);
        this.lastSyncedAt.set(new Date());
        this.loading.set(false);
        if (details.deal.status === 'completed') {
          this.loadReviews(dealId);
        }
      },
      error: (err) => {
        // Auto-recover if counterparty opened a shared deal link directly while unclaimed
        if (err.status === 403 && !skipAutoClaim) {
          this.claimAndLoadDeal(dealId);
          return;
        }
        this.loading.set(false);
        this.error.set(err.error?.error?.message || err.message || 'Failed to load transaction details.');
      }
    });
  }

  private assembleSocialFeed(details: DealDetailsResponse): void {
    const currentBizId = this.authService.activeBusiness()?.id;
    const isCreator = details.deal.creator_business_id === currentBizId;
    const items: SocialFeedItem[] = [];

    // 1. Contract Terms & Agreement
    const partnerAccepted = details.acceptances_status?.counterparty_accepted;
    const isPendingMySignature = !isCreator && !partnerAccepted;

    items.push({
      id: `deal-created-${details.deal.id}`,
      dealId: details.deal.id,
      dealRef: details.deal.reference_no,
      dealTitle: details.deal.title,
      type: 'invitation',
      timestamp: details.deal.created_at,
      actorName: details.participants.creator.name,
      actorRole: 'supplier',
      isCurrentUserActor: isCreator,
      dealData: details.deal,
      termsText: details.current_version?.terms_text || 'Mutual commercial agreement under Digital Watchdog trade protection.',
      versionNumber: details.deal.current_version,
      needsCounterpartyAcceptance: isPendingMySignature
    });

    const token = this.authService.getToken() || '';

    const myDealRole = this.getDealRole(details.deal);
    const sellerDisplayName = this.getSellerName();
    const buyerDisplayName = details.deal.creator_role === 'buyer'
      ? details.participants.creator.name
      : (details.participants.counterparty?.name || details.participants.creator.name || 'Buyer');

    // 2. Deliveries / Waybills
    (details.deliveries || []).forEach(del => {
      const isUploader = myDealRole === 'supplying';
      const waybillPhoto = del.evidence_id
        ? `${this.dealService.apiUrl}/${details.deal.id}/evidence/${del.evidence_id}/download?token=${encodeURIComponent(token)}`
        : ((del as any).waybillPhotoUrl || (del as any).photo_url || '');

      items.push({
        id: `del-${del.id}`,
        dealId: details.deal.id,
        dealRef: details.deal.reference_no,
        dealTitle: details.deal.title,
        type: 'delivery',
        timestamp: del.dispatch_date || del.created_at,
        actorName: isUploader ? (this.authService.activeBusiness()?.name || 'You') : sellerDisplayName,
        actorRole: 'supplier',
        isCurrentUserActor: isUploader,
        delivery: {
          ...del,
          carrier: del.carrier || del.notes || 'Courier / Handover',
          tracking_ref: del.tracking_ref || del.delivery_reference || 'DISPATCH',
          waybillPhotoUrl: waybillPhoto
        },
        needsBuyerAcknowledgement: myDealRole === 'buying' && del.status === 'dispatched'
      });
    });

    // 3. Payments
    (details.payments || []).forEach(pmt => {
      const isPayer = pmt.payer_business_id === currentBizId;
      const receiptPhoto = pmt.evidence_id
        ? `${this.dealService.apiUrl}/${details.deal.id}/evidence/${pmt.evidence_id}/download?token=${encodeURIComponent(token)}`
        : ((pmt as any).receiptUrl || (pmt as any).receipt_url || '');
      const payerName = pmt.payer_business_id === details.participants.creator.id
        ? details.participants.creator.name
        : (details.participants.counterparty?.name || buyerDisplayName);

      items.push({
        id: `pmt-${pmt.id}`,
        dealId: details.deal.id,
        dealRef: details.deal.reference_no,
        dealTitle: details.deal.title,
        type: 'payment',
        timestamp: pmt.created_at,
        actorName: isPayer ? (this.authService.activeBusiness()?.name || 'You') : payerName,
        actorRole: 'buyer',
        isCurrentUserActor: isPayer,
        payment: {
          ...pmt,
          receiptUrl: receiptPhoto
        },
        needsRecipientConfirmation: !isPayer && pmt.status === 'reported'
      });
    });

    // 4. Disputes
    (details.disputes || []).forEach(disp => {
      const isRaiser = disp.raised_by_business_id === currentBizId;
      items.push({
        id: `disp-${disp.id}`,
        dealId: details.deal.id,
        dealRef: details.deal.reference_no,
        dealTitle: details.deal.title,
        type: 'dispute',
        timestamp: disp.created_at,
        actorName: isRaiser ? (this.authService.activeBusiness()?.name || 'You') : 'Trading Partner',
        actorRole: 'buyer',
        isCurrentUserActor: isRaiser,
        dispute: disp
      });
    });

    items.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    this.feedItems.set(items);
  }

  // --- Acceptance & Signing (Seller-Only One-Time Just-In-Time Verification Gate) ---
  onSlideAcceptDeal(dealId: string): void {
    const isSellerForDeal = this.getDealRole(this.activeDealDetails()?.deal) === 'supplying';
    if (isSellerForDeal && !this.verificationService.isCompleteDualVerified()) {
      this.openAcceptVerifyModal(dealId);
      return;
    }

    this.executeAcceptDeal(dealId);
  }

  openAcceptVerifyModal(dealId: string): void {
    this.acceptVerifyPendingDealId.set(dealId);
    this.verifyConsentAccepted.set(false);
    this.verifyCameraError.set(null);
    this.verifyCapturedSelfie.set(null);
    this.verifyIdError.set(null);
    this.verifyFaceSubmitting.set(false);
    this.verifyIdSubmitting.set(false);

    // Resume at Government ID if user already passed Face Check earlier
    if (this.verificationService.isBiometricVerified()) {
      this.acceptVerifyStep.set('id');
    } else {
      this.acceptVerifyStep.set('face');
    }
    this.showAcceptVerifyModal.set(true);
  }

  closeAcceptVerifyModal(): void {
    this.stopVerifyCamera();
    this.showAcceptVerifyModal.set(false);
    this.acceptVerifyPendingDealId.set(null);
    this.verifyCapturedSelfie.set(null);
    this.verifyCameraError.set(null);
    this.verifyIdError.set(null);
  }

  async startVerifyCamera(): Promise<void> {
    this.verifyCameraError.set(null);
    this.verifyCameraLoading.set(true);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera is not supported in this browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false
      });
      this.verifyMediaStream = stream;
      this.verifyCameraActive.set(true);
      this.verifyCameraLoading.set(false);

      setTimeout(async () => {
        if (this.verifyVideo?.nativeElement) {
          const video = this.verifyVideo.nativeElement;
          video.srcObject = stream;
          try {
            await video.play();
            if (this.verifyCanvas?.nativeElement) {
              this.livenessService.startLivenessSession(
                video,
                this.verifyCanvas.nativeElement,
                (dataUrl: string) => {
                  this.verifyCapturedSelfie.set(dataUrl);
                  this.stopVerifyCamera();
                  this.submitVerifyFace();
                }
              );
            }
          } catch {}
        }
      }, 100);
    } catch (err: any) {
      this.verifyCameraLoading.set(false);
      this.verifyCameraActive.set(false);
      this.verifyCameraError.set(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access in browser settings to continue.'
          : (err?.message || 'Unable to access camera.')
      );
    }
  }

  stopVerifyCamera(): void {
    this.livenessService.stopLivenessSession();
    if (this.verifyMediaStream) {
      this.verifyMediaStream.getTracks().forEach(t => t.stop());
      this.verifyMediaStream = null;
    }
    this.verifyCameraActive.set(false);
    this.verifyCameraLoading.set(false);
  }

  captureVerifyFace(): void {
    this.livenessService.stopLivenessSession();
    const video = this.verifyVideo?.nativeElement;
    const canvas = this.verifyCanvas?.nativeElement;
    if (!video || !canvas) return;

    const w = Math.min(video.videoWidth || 640, 640);
    const h = Math.round((video.videoHeight || 480) * (w / (video.videoWidth || 640)));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    this.verifyCapturedSelfie.set(canvas.toDataURL('image/jpeg', 0.85));
    this.stopVerifyCamera();
  }

  useSimulatedVerifyFace(): void {
    this.stopVerifyCamera();
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#15141f';
      ctx.fillRect(0, 0, 320, 240);
      ctx.fillStyle = '#754fba';
      ctx.beginPath();
      ctx.arc(160, 120, 56, 0, Math.PI * 2);
      ctx.fill();
    }
    this.verifyCapturedSelfie.set(canvas.toDataURL('image/jpeg', 0.8));
    this.submitVerifyFace();
  }

  submitVerifyFace(): void {
    const selfie = this.verifyCapturedSelfie();
    if (!selfie) return;
    this.verifyFaceSubmitting.set(true);
    this.verifyCameraError.set(null);

    this.verificationService.verifyBiometricLiveness({
      selfie_image: selfie,
      biometric_consent: this.verifyConsentAccepted()
    }).subscribe({
      next: () => {
        this.verifyFaceSubmitting.set(false);
        this.verifyCapturedSelfie.set(null);
        // If ID is already verified (e.g. bank/ID existed), finish immediately & accept deal
        if (this.verificationService.isIdVerified() || this.verificationService.isBankVerified()) {
          this.completeVerificationAndSignDeal();
        } else {
          this.acceptVerifyStep.set('id');
        }
      },
      error: (err: any) => {
        this.verifyFaceSubmitting.set(false);
        this.verifyCameraError.set(err?.error?.error?.message || err?.message || 'Face check failed. Please retry.');
      }
    });
  }

  selectVerifyIdType(type: 'nin' | 'drivers_license' | 'voters_card' | 'passport'): void {
    this.verifyIdType.set(type);
    this.verifyIdError.set(null);
  }

  onVerifyIdFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    if (file.size > 5 * 1024 * 1024) {
      this.verifyIdError.set('ID document photo must be under 5MB.');
      return;
    }
    this.verifyIdFile.set(file);
    this.verifyIdError.set(null);
    const reader = new FileReader();
    reader.onload = () => this.verifyIdPreview.set(reader.result as string);
    reader.readAsDataURL(file);
  }

  clearVerifyIdFile(): void {
    this.verifyIdFile.set(null);
    this.verifyIdPreview.set(null);
  }

  fillSimulatedVerifyId(): void {
    const t = this.verifyIdType();
    if (t === 'nin') this.verifyIdNumber.set('12345678901');
    else if (t === 'drivers_license') this.verifyIdNumber.set('ABC123456789');
    else if (t === 'voters_card') this.verifyIdNumber.set('90F1A12345678901234');
    else this.verifyIdNumber.set('A12345678');

    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#15141f';
      ctx.fillRect(0, 0, 400, 240);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('OFFICIAL GOVERNMENT ID', 24, 48);
      ctx.fillStyle = '#acbbf3';
      ctx.font = '13px monospace';
      ctx.fillText(`TYPE: ${t.toUpperCase()}`, 24, 92);
      ctx.fillText(`NO: ${this.verifyIdNumber()}`, 24, 122);
    }
    this.verifyIdPreview.set(canvas.toDataURL('image/jpeg', 0.85));
    this.verifyIdError.set(null);
  }

  submitVerifyId(): void {
    const num = this.verifyIdNumber().trim();
    const type = this.verifyIdType();
    if (!num) {
      this.verifyIdError.set('Enter your Government ID number.');
      return;
    }
    if (type === 'nin' && !/^\d{11}$/.test(num)) {
      this.verifyIdError.set('NIN must be exactly 11 digits.');
      return;
    }
    if (!this.verifyIdFile() && !this.verifyIdPreview()) {
      this.verifyIdError.set('Attach a clear photo or scan of your Government ID.');
      return;
    }

    this.verifyIdSubmitting.set(true);
    this.verifyIdError.set(null);

    this.verificationService.uploadGovernmentId({
      id_type: type,
      id_number: num,
      file: this.verifyIdFile(),
      id_document_url: this.verifyIdFile() ? undefined : (this.verifyIdPreview() || undefined),
      identity_consent: this.verifyConsentAccepted()
    }).subscribe({
      next: () => {
        this.verifyIdSubmitting.set(false);
        this.completeVerificationAndSignDeal();
      },
      error: (err: any) => {
        this.verifyIdSubmitting.set(false);
        this.verifyIdError.set(err?.error?.error?.message || err?.message || 'Could not verify Government ID.');
      }
    });
  }

  private completeVerificationAndSignDeal(): void {
    this.acceptVerifyStep.set('done');
    // Refresh global verification & user profile across the entire app
    this.verificationService.fetchStatus().subscribe({ error: () => {} });
    this.authService.getMe().subscribe({ error: () => {} });

    const targetDealId = this.acceptVerifyPendingDealId();
    setTimeout(() => {
      this.closeAcceptVerifyModal();
      if (targetDealId) {
        this.executeAcceptDeal(targetDealId);
      }
    }, 950);
  }

  onSimulateAccept(dealId: string): void {
    this.dealService.simulatePartnerAccept(dealId).subscribe({
      next: () => {
        triggerHapticFeedback('success');
        this.notificationService.showSuccess('Partner signature simulated! Deal is now active.');
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        this.notificationService.showError(err.error?.error?.message || err.message || 'Failed simulating partner signature');
      }
    });
  }

  executeAcceptDeal(dealId: string): void {
    this.dealService.acceptDeal(dealId).subscribe({
      next: () => {
        triggerHapticFeedback('success');
        const verifiedNote = this.verificationService.isCompleteDualVerified()
          ? ' You are verified across Watchdog and this deal is now active.'
          : ' This deal is now signed.';
        this.notificationService.showSuccess(`Agreement signed!${verifiedNote}`);
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        triggerHapticFeedback('warning');
        const code = err.error?.error?.code || err.error?.code;
        const msg = err.error?.error?.message || err.error?.message || 'Failed signing agreement';
        if (code === 'TIER_LIMIT_EXCEEDED' || code === 'VERIFICATION_REQUIRED') {
          this.openAcceptVerifyModal(dealId);
          return;
        }
        this.notificationService.showError(msg);
      }
    });
  }

  // --- Payment Execution ---
  onConfirmPayment(dealId: string, paymentId: string): void {
    this.executeConfirmedPayment(dealId, paymentId);
  }

  // --- Seller Item Photos Upload (When deal created by buyer) ---
  uploadingItemPhotos = signal(false);

  onSellerUploadPhotos(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const dealId = this.activeDealDetails()?.deal?.id;
    if (!dealId) return;

    const files = Array.from(input.files);
    this.uploadingItemPhotos.set(true);

    let completed = 0;
    files.forEach((file, idx) => {
      const fd = new FormData();
      fd.append('file', file, file.name);
      fd.append('notes', `Item Condition Photo #${idx + 1} (${file.name})`);

      this.dealService.uploadEvidence(dealId, fd).subscribe({
        next: () => {
          completed++;
          if (completed === files.length) {
            this.uploadingItemPhotos.set(false);
            this.notificationService.showSuccess(`✓ ${completed} photo(s) uploaded successfully!`);
            this.loadDealContext(dealId);
          }
        },
        error: (err) => {
          console.warn('Failed uploading photo:', err);
          completed++;
          if (completed === files.length) {
            this.uploadingItemPhotos.set(false);
            this.loadDealContext(dealId);
          }
        }
      });
    });

    input.value = '';
  }

  executeConfirmedPayment(dealId: string, paymentId: string): void {
    this.dealService.updatePaymentStatus(dealId, paymentId, 'confirmed', 'Direct transfer verified on bank account').subscribe({
      next: () => {
        triggerHapticFeedback('success');
        this.notificationService.showSuccess('Payment receipt confirmed! Direct transfer marked verified on ledger.');
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        triggerHapticFeedback('warning');
        this.notificationService.showError(err.error?.error?.message || 'Failed confirming payment');
      }
    });
  }

  acknowledgeDelivery(dealId: string, deliveryId: string): void {
    this.dealService.updateDeliveryStatus(dealId, deliveryId, 'delivered', 'Verified intact on site').subscribe({
      next: () => {
        this.notificationService.showSuccess('Delivery verified intact on site!');
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        this.notificationService.showError(err.error?.error?.message || 'Failed verifying delivery');
      }
    });
  }

  // --- Waybill Upload Drawer ---
  onWaybillFileSelected(event: Event): void {
    const target = event.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      this.waybillFile.set(target.files[0]);
    }
  }

  submitWaybillProof(): void {
    const dealId = this.dealId();
    if (!dealId) return;

    const carrier = this.waybillCarrier().trim();
    if (!carrier) {
      this.notificationService.showError('Please enter the carrier or logistics company.');
      return;
    }

    const payload: any = {
      tracking_ref: `WB-${Math.floor(100000 + Math.random() * 900000)}`,
      carrier: this.waybillPlate().trim() ? `${carrier} (${this.waybillPlate().trim()})` : carrier,
      dispatch_date: new Date().toISOString(),
      items: [
        { name: this.waybillChecklist().trim() || 'Contract Consignment', quantity: 1, unit: 'Consignment' }
      ],
      notes: this.waybillDriver().trim() ? `Driver: ${this.waybillDriver().trim()}` : 'Dispatched via verified carrier'
    };

    const proceedWithDelivery = (evidenceId: string | null = null) => {
      if (evidenceId) {
        payload.evidence_id = evidenceId;
      }

      this.dealService.recordDelivery(dealId, payload).subscribe({
        next: () => {
          this.notificationService.showSuccess('Waybill photo uploaded to trade timeline!');
          this.showWaybillDrawer.set(false);
          this.waybillFile.set(null);
          this.loadDealContext(dealId);
        },
        error: (err: any) => {
          this.notificationService.showError(err.error?.error?.message || 'Failed dispatching waybill');
        }
      });
    };

    const file = this.waybillFile();
    if (file) {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('notes', `Waybill dispatch document for carrier ${carrier}`);

      this.dealService.uploadEvidence(dealId, formData).subscribe({
        next: (res) => {
          proceedWithDelivery(res.id);
        },
        error: (err: any) => {
          this.notificationService.showError(err.error?.error?.message || 'Failed uploading waybill proof');
        }
      });
    } else {
      proceedWithDelivery(null);
    }
  }

  // --- Payment Drawer ---
  openPaymentDrawer(): void {
    const remaining = this.reconciliation().outstandingValue;
    this.paymentMode.set('full');
    this.paymentAmount.set(remaining > 0 ? remaining : null);
    this.paymentBankRef.set('');
    this.paymentPayerNotes.set('');
    this.paymentReceiptFile.set(null);
    this.paymentReceiptPreview.set(null);
    this.paymentSubmitting.set(false);
    this.showPaymentDrawer.set(true);
  }

  setPaymentMode(mode: 'full' | 'instalment'): void {
    this.paymentMode.set(mode);
    if (mode === 'full') {
      const remaining = this.reconciliation().outstandingValue;
      this.paymentAmount.set(remaining > 0 ? remaining : null);
    }
  }

  onPaymentReceiptSelected(event: Event): void {
    const target = event.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      const file = target.files[0];
      this.paymentReceiptFile.set(file);

      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (e) => {
          this.paymentReceiptPreview.set(e.target?.result as string);
        };
        reader.readAsDataURL(file);
      } else {
        this.paymentReceiptPreview.set(null);
      }
    }
  }

  clearPaymentReceipt(): void {
    this.paymentReceiptFile.set(null);
    this.paymentReceiptPreview.set(null);
  }

  submitPaymentReport(): void {
    const dealId = this.dealId();
    if (!dealId) return;

    const amount = Number(this.paymentAmount()) || 0;
    if (amount <= 0) {
      this.notificationService.showError('Please enter a valid transfer amount.');
      return;
    }

    const bankRef = this.paymentBankRef().trim();
    if (!bankRef) {
      this.notificationService.showError('Please enter a bank reference or NIP session ID.');
      return;
    }

    this.paymentSubmitting.set(true);

    const proceedWithPayment = (evidenceId: string | null = null) => {
      const dealCurrency = this.activeDealDetails()?.deal?.currency || 'NGN';
      const payload: any = {
        expected_amount: amount,
        reported_amount: amount,
        currency: dealCurrency,
        reference_no: bankRef,
        paid_at: new Date().toISOString(),
        payer_notes: this.paymentPayerNotes().trim() || (this.paymentMode() === 'instalment' ? 'Milestone direct transfer' : 'Direct payment transfer')
      };

      if (evidenceId) {
        payload.evidence_id = evidenceId;
      }

      this.dealService.recordPayment(dealId, payload).subscribe({
        next: () => {
          this.paymentSubmitting.set(false);
          this.notificationService.showSuccess(
            this.paymentMode() === 'instalment'
              ? `Milestone direct transfer of ₦${amount.toLocaleString()} logged on timeline with proof!`
              : `Direct payment proof of ₦${amount.toLocaleString()} logged on timeline with proof!`
          );
          this.showPaymentDrawer.set(false);
          this.clearPaymentReceipt();
          this.loadDealContext(dealId);
        },
        error: (err: any) => {
          this.paymentSubmitting.set(false);
          this.notificationService.showError(err.error?.error?.message || 'Failed recording payment');
        }
      });
    };

    const file = this.paymentReceiptFile();
    if (file) {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('notes', `Payment debit advice / transfer receipt for ref ${bankRef}`);

      this.dealService.uploadEvidence(dealId, formData).subscribe({
        next: (res) => {
          proceedWithPayment(res.id);
        },
        error: (err: any) => {
          this.paymentSubmitting.set(false);
          this.notificationService.showError(err.error?.error?.message || 'Failed uploading payment receipt file');
        }
      });
    } else {
      proceedWithPayment(null);
    }
  }

  // --- Terms Editing ---
  openTermsEdit(): void {
    const details = this.activeDealDetails();
    const currentTerms = details?.current_version?.terms_text || '';
    this.termsEditText.set(currentTerms);
    this.showTermsModal.set(false);
    this.showTermsEditModal.set(true);
  }

  closeTermsEdit(): void {
    this.showTermsEditModal.set(false);
  }

  appendTermsClause(clause: string): void {
    const current = this.termsEditText().trim();
    if (current) {
      this.termsEditText.set(`${current}\n• ${clause}`);
    } else {
      this.termsEditText.set(`• ${clause}`);
    }
  }

  submitTermsRevision(): void {
    const dealId = this.dealId();
    if (!dealId) return;

    const newTerms = this.termsEditText().trim();
    if (!newTerms) {
      this.notificationService.showError('Agreement terms cannot be empty.');
      return;
    }

    this.termsEditSubmitting.set(true);

    this.dealService.updateTerms(dealId, newTerms).subscribe({
      next: (res: any) => {
        this.termsEditSubmitting.set(false);
        const ver = res?.new_version || res?.current_version || ((this.activeDealDetails()?.deal?.current_version || 1) + 1);
        this.notificationService.showSuccess(`Agreement revised to Version ${ver}.0! Both parties must review and sign.`);
        this.showTermsEditModal.set(false);
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        this.termsEditSubmitting.set(false);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Failed updating terms');
      }
    });
  }

  // --- Discrepancy & Dispute ---
  openDiscrepancyModal(): void {
    this.showDiscrepancyModal.set(true);
  }

  closeDiscrepancyModal(): void {
    this.showDiscrepancyModal.set(false);
    this.discrepancyNotes.set('');
  }

  submitDiscrepancy(): void {
    const deal = this.activeDealDetails()?.deal;
    if (!deal) return;
    this.discrepancySubmitting.set(true);

    const desc = this.discrepancyNotes().trim() || `Discrepancy flag: ${this.discrepancyType()}`;
    this.dealService.openDispute(deal.id, {
      category: 'delivery',
      description: desc
    }).subscribe({
      next: () => {
        this.discrepancySubmitting.set(false);
        this.notificationService.showWarning('Issue reported on the deal record. Confirmations are paused until resolved.');
        this.closeDiscrepancyModal();
        this.loadDealContext(deal.id);
      },
      error: (err: any) => {
        this.discrepancySubmitting.set(false);
        this.notificationService.showError(err.error?.error?.message || 'Failed reporting issue');
      }
    });
  }

  submitDisputeFlag(): void {
    const dealId = this.dealId();
    if (!dealId) return;

    const desc = this.disputeDescription().trim();
    if (!desc) {
      this.notificationService.showError('Please describe the issue or reason for the dispute.');
      return;
    }

    triggerHapticFeedback('warning');
    this.dealService.openDispute(dealId, {
      category: this.disputeCategory(),
      description: desc
    }).subscribe({
      next: () => {
        triggerHapticFeedback('warning');
        this.notificationService.showWarning('Issue reported for review. Accountability status updated on ledger.');
        this.showDisputeDrawer.set(false);
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        this.notificationService.showError(err.error?.error?.message || 'Failed reporting issue');
      }
    });
  }

  canResolveActiveDispute(): boolean {
    const details = this.activeDealDetails();
    const myBizId = this.authService.activeBusiness()?.id;
    if (!details || !myBizId) return false;
    const activeDispute = details.disputes?.find(
      d => d.status === 'open' || d.status === 'awaiting_response' || d.status === 'under_review' || d.status === 'resolution_proposed'
    );
    if (!activeDispute) return false;
    return activeDispute.raised_by_business_id === myBizId;
  }

  resolveActiveDispute(dealId: string): void {
    const details = this.activeDealDetails();
    const activeDispute = details?.disputes?.find(d => d.status === 'open' || d.status === 'awaiting_response' || d.status === 'under_review' || d.status === 'resolution_proposed') || details?.disputes?.[0];
    if (!activeDispute) {
      this.notificationService.showInfo('No open dispute found to resolve.');
      return;
    }

    this.dealService.resolveDispute(dealId, activeDispute.id, {
      resolution_notes: 'Confirmed resolved and withdrawn by reporting participant.',
      target_deal_status: 'active'
    }).subscribe({
      next: () => {
        this.notificationService.showSuccess('✓ Issue marked resolved. Deal timeline resumed.');
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        this.notificationService.showError(err.error?.error?.message || err.message || 'Failed resolving dispute');
      }
    });
  }

  downloadAuditDossier(dealId: string): void {
    const details = this.activeDealDetails();
    if (!details) return;

    const record = {
      title: 'WATCHDOG SEALED TRANSACTION EVIDENCE RECORD',
      platform: 'Watchdog by Univasos (Non-Custodial Recordkeeping Platform)',
      legal_disclaimer:
        'Watchdog is an independent electronic recordkeeping platform, not a bank, escrow holder, or arbitrator. ' +
        'This file reproduces factual, timestamped user submissions as recorded on the platform for independent legal, mediation, or dispute review (including under Section 84, Nigerian Evidence Act 2011).',
      reference_no: details.deal.reference_no,
      deal_title: details.deal.title,
      agreed_amount: `${details.deal.currency} ${details.deal.amount}`,
      deal_status: details.deal.status,
      terms_version: details.deal.current_version,
      terms_sha256: details.current_version?.terms_hash || null,
      participants: {
        initiator: details.participants.creator.name,
        counterparty: details.participants.counterparty?.name || 'Counterparty'
      },
      evidence_records_count: details.evidence?.length || 0,
      deliveries_count: details.deliveries?.length || 0,
      payments_count: details.payments?.length || 0,
      disputes_count: details.disputes?.length || 0,
      current_terms: details.current_version.terms_text,
      exported_at_utc: new Date().toISOString()
    };

    const blob = new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `WATCHDOG-EVIDENCE-RECORD-${details.deal.reference_no}.json`;
    a.click();
    URL.revokeObjectURL(url);

    this.notificationService.showSuccess('Sealed transaction evidence record exported.');
  }

  // --- High-Value Biometric Step-Up Authorization ---
  requestStepUpAuthorization(action: {
    type: 'confirm_payment' | 'accept_deal';
    dealId: string;
    paymentId?: string;
    amount: number;
    title: string;
  }): void {
    this.stepUpPendingAction.set(action);
    this.stepUpSelfie.set(null);
    this.stepUpVerified.set(false);
    this.stepUpMatchScore.set(null);
    this.stepUpError.set(null);
    this.showBiometricStepUpModal.set(true);
    setTimeout(() => this.startStepUpCamera(), 120);
  }

  closeBiometricStepUp(): void {
    this.livenessService.resetState();
    this.stopStepUpCamera();
    this.showBiometricStepUpModal.set(false);
    this.stepUpPendingAction.set(null);
  }

  async startStepUpCamera(): Promise<void> {
    this.stepUpCameraLoading.set(true);
    this.stepUpError.set(null);
    this.stepUpSelfie.set(null);

    try {
      this.stepUpMediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });

      this.stepUpCameraLoading.set(false);
      this.stepUpCameraActive.set(true);

      setTimeout(async () => {
        if (this.stepUpVideo?.nativeElement && this.stepUpMediaStream) {
          const video = this.stepUpVideo.nativeElement;
          video.srcObject = this.stepUpMediaStream;
          try {
            await video.play();
            if (this.stepUpCanvas?.nativeElement) {
              this.livenessService.startLivenessSession(
                video,
                this.stepUpCanvas.nativeElement,
                (autoCapturedSelfie: string) => {
                  this.stepUpSelfie.set(autoCapturedSelfie);
                  this.stopStepUpCamera();
                  this.submitBiometricStepUp();
                }
              );
            }
          } catch (e) {
            console.warn('[DealWorkspace] Video play or liveness error:', e);
          }
        }
      }, 100);
    } catch (err: any) {
      this.stepUpCameraLoading.set(false);
      this.stepUpCameraActive.set(false);
      this.stepUpError.set('Unable to access camera sensor. Please allow camera permissions or use simulated 3D scan.');
    }
  }

  captureStepUpPhoto(): void {
    this.livenessService.stopLivenessSession();
    const video = this.stepUpVideo?.nativeElement;
    const canvas = this.stepUpCanvas?.nativeElement;
    if (!video || !canvas) return;

    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      this.stepUpSelfie.set(dataUrl);
      this.stopStepUpCamera();
      this.submitBiometricStepUp();
    }
  }

  useSimulatedStepUpSnapshot(): void {
    this.livenessService.stopLivenessSession();
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#081320';
      ctx.fillRect(0, 0, 400, 400);
      ctx.fillStyle = '#40A8D8';
      ctx.beginPath();
      ctx.arc(200, 180, 80, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#A5D8F3';
      ctx.beginPath();
      ctx.arc(200, 320, 110, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ENROLLED BIOMETRIC OPERATOR', 200, 50);
      ctx.fillText(new Date().toISOString(), 200, 380);
    }
    const simulatedBase64 = canvas.toDataURL('image/jpeg', 0.85);
    this.stepUpSelfie.set(simulatedBase64);
    this.stopStepUpCamera();
    this.submitBiometricStepUp();
  }

  stopStepUpCamera(): void {
    this.livenessService.stopLivenessSession();
    if (this.stepUpMediaStream) {
      this.stepUpMediaStream.getTracks().forEach(t => t.stop());
      this.stepUpMediaStream = null;
    }
    this.stepUpCameraActive.set(false);
  }

  submitBiometricStepUp(): void {
    const selfie = this.stepUpSelfie();
    const pending = this.stepUpPendingAction();
    if (!selfie || !pending) return;

    this.stepUpVerifying.set(true);
    this.stepUpError.set(null);

    this.verificationService.verifyBiometricStepUp({
      live_selfie: selfie,
      deal_id: pending.dealId,
      action: pending.type,
      amount: pending.amount
    }).subscribe({
      next: (res) => {
        this.stepUpVerifying.set(false);
        this.stepUpVerified.set(true);
        this.stepUpMatchScore.set(res.similarity_score || 96);
        this.notificationService.showSuccess(`✓ 1:1 Biometric Match Confirmed (${res.similarity_score}% similarity). High-profile action authorized!`);

        setTimeout(() => {
          const actionToExecute = this.stepUpPendingAction();
          this.closeBiometricStepUp();

          if (actionToExecute) {
            if (actionToExecute.type === 'confirm_payment' && actionToExecute.paymentId) {
              this.executeConfirmedPayment(actionToExecute.dealId, actionToExecute.paymentId);
            } else if (actionToExecute.type === 'accept_deal') {
              this.executeAcceptDeal(actionToExecute.dealId);
            }
          }
        }, 1200);
      },
      error: (err: any) => {
        this.stepUpVerifying.set(false);
        this.stepUpError.set(err.message || '1:1 Biometric match failed. Face does not match registered profile.');
        this.notificationService.showError(this.stepUpError()!);
      }
    });
  }

  // --- Photo Lightbox ---
  openLightbox(url: string): void {
    this.previewPhotoUrl.set(url);
  }

  closeLightbox(): void {
    this.previewPhotoUrl.set(null);
  }

  // --- Utility Helpers ---
  copyToClipboard(text: string, message = 'Details copied to clipboard!'): void {
    if (navigator && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      this.copiedBankDetails.set(true);
      this.notificationService.showSuccess(message);
      setTimeout(() => this.copiedBankDetails.set(false), 2500);
    }
  }

  openShareModal(tab: 'link' | 'ref' | 'sms' | 'email' = 'link'): void {
    this.activeShareTab.set(tab);
    this.showShareModal.set(true);
    const deal = this.activeDealDetails()?.deal;
    if (deal) {
      if ((deal as any).counterparty_phone && !this.sharePhoneNumber()) {
        this.sharePhoneNumber.set((deal as any).counterparty_phone);
      }
      if ((deal as any).counterparty_email && !this.shareEmailAddress()) {
        this.shareEmailAddress.set((deal as any).counterparty_email);
      }
    }
  }

  closeShareModal(): void {
    this.showShareModal.set(false);
  }

  copyDealRef(ref: string): void {
    if (typeof window === 'undefined' || !ref) return;
    navigator.clipboard.writeText(ref);
    this.copiedDealRef.set(true);
    triggerHapticFeedback('selection');
    this.notificationService.showSuccess(`Deal Reference ${ref} copied to clipboard!`);
    setTimeout(() => this.copiedDealRef.set(false), 2500);
  }

  copyDirectShareLink(): void {
    if (typeof window === 'undefined') return;
    const deal = this.activeDealDetails()?.deal;
    if (!deal) return;
    const url = `${window.location.origin}/d/${deal.id}`;
    navigator.clipboard.writeText(url);
    this.copiedDealDirectUrl.set(true);
    triggerHapticFeedback('selection');
    this.notificationService.showSuccess('Protected deal preview link copied!');
    setTimeout(() => this.copiedDealDirectUrl.set(false), 2500);
  }

  shareViaNative(): void {
    if (typeof window === 'undefined') return;
    const deal = this.activeDealDetails()?.deal;
    if (!deal) return;
    const url = `${window.location.origin}/d/${deal.id}`;
    const formatted = this.formatMoney(deal.amount, deal.currency);
    const title = `Protected Agreement: ${deal.title} (${deal.reference_no})`;
    const text = `Review and confirm our commercial agreement for "${deal.title}" (${formatted}) on Digital Watchdog: ${url}`;

    if (navigator.share) {
      navigator.share({ title, text, url }).catch(() => {});
    } else {
      this.copyDirectShareLink();
    }
  }

  sendShareSms(): void {
    const phone = this.sharePhoneNumber().trim();
    const dealId = this.dealId();
    if (!phone) {
      this.notificationService.showError('Please enter a valid phone number.');
      return;
    }
    if (!dealId) return;

    this.shareSmsLoading.set(true);
    this.dealService.shareDealViaSms(dealId, phone).subscribe({
      next: (res) => {
        this.shareSmsLoading.set(false);
        triggerHapticFeedback('success');
        this.notificationService.showSuccess(res.message || 'Deal invite SMS dispatched!');
        this.closeShareModal();
      },
      error: (err) => {
        this.shareSmsLoading.set(false);
        const msg = err.error?.error?.message || err.message || 'Failed sending SMS invite';
        this.notificationService.showError(msg);
      }
    });
  }

  sendShareEmail(): void {
    const email = this.shareEmailAddress().trim();
    const dealId = this.dealId();
    if (!email || !email.includes('@')) {
      this.notificationService.showError('Please enter a valid email address.');
      return;
    }
    if (!dealId) return;

    this.shareEmailLoading.set(true);
    this.dealService.shareDealViaEmail(dealId, email).subscribe({
      next: (res) => {
        this.shareEmailLoading.set(false);
        triggerHapticFeedback('success');
        this.notificationService.showSuccess(res.message || 'Deal invite email dispatched successfully!');
        this.closeShareModal();
      },
      error: (err) => {
        this.shareEmailLoading.set(false);
        const msg = err.error?.error?.message || err.message || 'Failed sending email invite';
        this.notificationService.showError(msg);
      }
    });
  }

  copyInviteLink(dealId: string): void {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/d/${dealId}`;
    navigator.clipboard.writeText(url);
    this.copiedInviteLink.set(true);
    setTimeout(() => this.copiedInviteLink.set(false), 2500);
    this.notificationService.showSuccess('Protected deal preview link copied to clipboard!');
  }

  sendWhatsAppInvite(deal: Deal): void {
    if (typeof window === 'undefined') return;
    const inviteUrl = `${window.location.origin}/d/${deal.id}`;
    const formatted = this.formatMoney(deal.amount, deal.currency);
    const text = encodeURIComponent(
      `Hello! Our protected agreement for "${deal.title}" (${formatted}) is ready on Digital Watchdog. Review item photos & lock the deal here: ${inviteUrl}`
    );
    window.open(`https://wa.me/?text=${text}`, '_blank');
  }

  sendTelegramInvite(deal: Deal): void {
    if (typeof window === 'undefined') return;
    const inviteUrl = `${window.location.origin}/d/${deal.id}`;
    const formatted = this.formatMoney(deal.amount, deal.currency);
    const text = encodeURIComponent(
      `Hello! Our protected agreement for "${deal.title}" (${formatted}) is ready on Digital Watchdog. Review item photos & lock the deal here: ${inviteUrl}`
    );
    window.open(`https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${text}`, '_blank');
  }

  sendChatMessage(): void {
    const text = this.chatInputText().trim();
    if (!text) return;
    const dealId = this.dealId();
    if (!dealId) return;

    const myName = this.authService.activeBusiness()?.name || 'You';
    const newItem: SocialFeedItem = {
      id: `chat-${Date.now()}`,
      dealId,
      dealRef: '',
      dealTitle: '',
      type: 'terms',
      timestamp: new Date().toISOString(),
      actorName: myName,
      actorRole: 'buyer',
      isCurrentUserActor: true,
      termsText: text
    };

    this.feedItems.update(items => [...items, newItem]);
    this.chatInputText.set('');
    this.notificationService.showSuccess('Message sent to trade channel');
  }

  cleanTitle(title: string): string {
    if (!title) return 'Commercial Agreement';
    return title.replace(/\s*\b\d{10,}\b/g, '').replace(/[-_]\d{10,}/g, '').trim() || title;
  }

  formatCompactMoney(amount: number, currency = 'NGN'): string {
    const sym = currency === 'USD' ? '$' : '₦';
    const val = Number(amount || 0);
    if (val >= 1_000_000) {
      const m = (val / 1_000_000).toFixed(val % 1_000_000 === 0 ? 0 : 2);
      return `${sym}${m}M`;
    }
    if (val >= 1_000) {
      const k = (val / 1_000).toFixed(val % 1_000 === 0 ? 0 : 1);
      return `${sym}${k}k`;
    }
    return `${sym}${val.toLocaleString()}`;
  }

  formatMoney(amount: number, currency?: string): string {
    const activeCurr = currency || this.activeDealDetails()?.deal?.currency || 'USD';
    return formatMoneyAmount(amount, activeCurr, 0);
  }

  formatTime(isoStr: string): string {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  formatDate(isoStr: string): string {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  // --- REPUTATION & REVIEWS ---
  loadReviews(dealId: string): void {
    this.dealService.getDealReviews(dealId).subscribe({
      next: (reviews) => {
        this.dealReviews.set(reviews || []);
        const myBizId = this.authService.activeBusiness()?.id;
        const alreadyReviewed = (reviews || []).some((r: any) => r.reviewer_business_id === myBizId);
        this.userHasReviewed.set(alreadyReviewed);
      },
      error: () => {}
    });
  }

  openReviewModal(): void {
    triggerHapticFeedback('selection');
    this.reviewRating.set(5);
    this.reviewComment.set('');
    this.showReviewModal.set(true);
  }

  setReviewRating(rating: number): void {
    this.reviewRating.set(rating);
    triggerHapticFeedback('selection');
  }

  closeReviewModal(): void {
    this.showReviewModal.set(false);
  }

  submitReview(): void {
    const dealId = this.dealId();
    if (!dealId) return;

    this.reviewSubmitting.set(true);
    this.dealService.createDealReview(dealId, this.reviewRating(), this.reviewComment().trim()).subscribe({
      next: () => {
        triggerHapticFeedback('success');
        this.reviewSubmitting.set(false);
        this.showReviewModal.set(false);
        this.notificationService.showSuccess('Thank you! Your rating and review have been recorded.');
        this.loadReviews(dealId);
      },
      error: (err: any) => {
        triggerHapticFeedback('warning');
        this.reviewSubmitting.set(false);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Failed to submit review');
      }
    });
  }

  // --- STRUCTURED DISPUTE RESPONSE ---
  openDisputeResponseModal(dispute?: DisputeRecord): void {
    triggerHapticFeedback('warning');
    const targetDispute = dispute || this.activeDealDetails()?.disputes?.find(d => d.status !== 'resolved') || null;
    this.activeDisputeForResponse.set(targetDispute);
    this.disputeResponseText.set('');
    this.disputeProposedTerms.set('');
    this.showDisputeResponseModal.set(true);
  }

  closeDisputeResponseModal(): void {
    this.showDisputeResponseModal.set(false);
  }

  submitDisputeResponse(): void {
    const dealId = this.dealId();
    const dispute = this.activeDisputeForResponse();
    if (!dealId || !dispute) return;

    const text = this.disputeResponseText().trim();
    if (!text) {
      this.notificationService.showError('Please enter your response explanation.');
      return;
    }

    this.disputeResponseSubmitting.set(true);
    this.dealService.respondToDispute(dealId, dispute.id, {
      response_notes: text,
      counter_proposals: this.disputeProposedTerms().trim() || undefined
    }).subscribe({
      next: () => {
        triggerHapticFeedback('success');
        this.disputeResponseSubmitting.set(false);
        this.showDisputeResponseModal.set(false);
        this.notificationService.showSuccess('Response submitted. Your counterparty and Watchdog have been updated.');
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        triggerHapticFeedback('warning');
        this.disputeResponseSubmitting.set(false);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Failed submitting response');
      }
    });
  }

  // --- 1-PAGE PRINTABLE DEAL CERTIFICATE ---
  openCertificateModal(): void {
    triggerHapticFeedback('selection');
    this.showCertificateModal.set(true);
  }

  closeCertificateModal(): void {
    this.showCertificateModal.set(false);
  }

  printCertificate(): void {
    window.print();
  }
}
