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
import { LocationService } from '../../../core/services/location.service';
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

export type FeedEventType = 'payment' | 'delivery' | 'invitation' | 'dispute' | 'milestone' | 'terms' | 'terms_revision' | 'chat';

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
  payment?: PaymentRecord & { receiptUrl?: string; isImageReceipt?: boolean };
  delivery?: DeliveryRecord & { waybillPhotoUrl?: string; isImageProof?: boolean };
  dispute?: DisputeRecord;
  obligation?: Obligation;
  dealData?: Deal;
  termsText?: string;
  messageText?: string;
  versionNumber?: number;
  isCurrentVersion?: boolean;
  needsRecipientConfirmation?: boolean;
  needsBuyerAcknowledgement?: boolean;
  needsSellerAcknowledgement?: boolean;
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
  locationService = inject(LocationService);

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

  // Social feed & persistent live chat
  feedItems = signal<SocialFeedItem[]>([]);
  chatInputText = signal<string>('');
  chatSending = signal<boolean>(false);

  // Financial reconciliation summary (supports single & multi-installment payments)
  reconciliation = computed(() => {
    const details = this.activeDealDetails();
    if (!details || !details.deal) {
      return {
        agreedValue: 0,
        reportedValue: 0,
        pendingValue: 0,
        confirmedValue: 0,
        outstandingValue: 0,
        paymentCount: 0,
        currency: 'NGN'
      };
    }

    const agreedValue = Number(details.deal.amount || 0);
    const payments = details.payments || [];
    const reportedValue = payments
      .filter(p => p.status !== 'disputed')
      .reduce((acc, p) => acc + Number(p.reported_amount || p.expected_amount || 0), 0);
    const confirmedValue = payments
      .filter(p => p.status === 'confirmed')
      .reduce((acc, p) => acc + Number(p.reported_amount || p.expected_amount || 0), 0);
    const pendingValue = payments
      .filter(p => p.status === 'reported' || p.status === 'acknowledged')
      .reduce((acc, p) => acc + Number(p.reported_amount || p.expected_amount || 0), 0);
    const outstandingValue = Math.max(0, agreedValue - confirmedValue);

    return {
      agreedValue,
      reportedValue,
      pendingValue,
      confirmedValue,
      outstandingValue,
      paymentCount: payments.length,
      currency: details.deal.currency || 'NGN'
    };
  });

  // Deal type helpers (Product / Goods vs Service / Work)
  isServiceDeal = computed(() => this.activeDealDetails()?.deal?.deal_type === 'service');

  // Filter item/project evidence cleanly so payment receipts & delivery waybills don't clutter the item gallery
  baselineEvidence = computed(() => {
    const details = this.activeDealDetails();
    if (!details?.evidence) return [];
    return details.evidence.filter(e => !e.is_linked_receipt_or_delivery);
  });

  // Delivery / completion status summary
  hasConfirmedDelivery = computed(() => {
    const deliveries = this.activeDealDetails()?.deliveries || [];
    return deliveries.some(d => d.status === 'confirmed' || d.status === 'delivered' || Boolean(d.buyer_confirmed_at));
  });

  unconfirmedSellerDelivery = computed(() => {
    const deliveries = this.activeDealDetails()?.deliveries || [];
    return deliveries.find(d => !d.buyer_confirmed_at && d.status === 'dispatched') || null;
  });

  isBuyer = computed(() => this.authService.isBuyer());
  isSeller = computed(() => this.authService.isSeller());

  // Per-deal Role resolution: ALWAYS trusts authoritative server `caller_deal_role` first,
  // then deterministic `access_role` + `creator_role`. NEVER misclassifies a Buyer as a Seller.
  getDealRole(deal: Deal | undefined | null): 'buying' | 'supplying' {
    const details = this.activeDealDetails();
    const effectiveDeal = deal || details?.deal;

    const serverRole = details?.caller_deal_role || effectiveDeal?.caller_deal_role;
    if (serverRole === 'seller') return 'supplying';
    if (serverRole === 'buyer') return 'buying';

    const currentBizId = this.authService.activeBusiness()?.id;
    const creatorId = effectiveDeal?.creator_business_id || details?.participants?.creator?.id;
    const isCreator = details?.access_role === 'creator'
      || effectiveDeal?.caller_role === 'creator'
      || (!!currentBizId && creatorId === currentBizId);

    if (effectiveDeal?.creator_role === 'buyer' || effectiveDeal?.creator_role === 'seller') {
      const myRole = isCreator
        ? effectiveDeal.creator_role
        : (effectiveDeal.creator_role === 'buyer' ? 'seller' : 'buyer');
      return myRole === 'seller' ? 'supplying' : 'buying';
    }

    if (!effectiveDeal) return 'buying';
    return isCreator ? 'buying' : 'supplying';
  }

  isCurrentUserCreator(): boolean {
    const details = this.activeDealDetails();
    if (!details) return false;
    if (details.access_role === 'creator') return true;
    if (details.access_role === 'counterparty') return false;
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

  didPartnerProposeCurrentVersion(): boolean {
    const details = this.activeDealDetails();
    if (!details || (details.deal.current_version || 1) <= 1) return false;
    const proposerBizId = details.acceptances_status?.proposed_by_business_id || details.current_version?.created_by_business_id;
    const myBizId = this.authService.activeBusiness()?.id
      || (this.isCurrentUserCreator() ? details.deal.creator_business_id : details.deal.counterparty_business_id);
    if (!proposerBizId || !myBizId) return false;
    return proposerBizId !== myBizId;
  }

  previousAgreementVersion() {
    const details = this.activeDealDetails();
    if (!details?.all_versions || details.all_versions.length < 2) return null;
    const currentNum = details.deal.current_version || 1;
    return details.all_versions.find(v => v.version_number === currentNum - 1) || details.all_versions[1] || null;
  }

  getSellerName(): string {
    const details = this.activeDealDetails();
    const fallback = this.isServiceDeal() ? 'Service Provider' : 'Seller';
    if (!details) return fallback;
    const creatorRole = details.deal.creator_role;
    if (creatorRole === 'seller') {
      return details.participants?.creator?.name || fallback;
    }
    if (creatorRole === 'buyer') {
      return details.participants?.counterparty?.name || details.deal.counterparty_business_name || fallback;
    }
    return details.participants?.counterparty?.name || details.participants?.creator?.name || fallback;
  }

  getBuyerName(): string {
    const details = this.activeDealDetails();
    const fallback = this.isServiceDeal() ? 'Client' : 'Buyer';
    if (!details) return fallback;
    const creatorRole = details.deal.creator_role;
    if (creatorRole === 'buyer') {
      return details.participants?.creator?.name || fallback;
    }
    if (creatorRole === 'seller') {
      return details.participants?.counterparty?.name || details.deal.counterparty_business_name || fallback;
    }
    return details.participants?.creator?.name || fallback;
  }

  resolveMediaUrl(rawUrl?: string | null, evidenceId?: string | null): string {
    const apiOrigin = environment.apiUrl.replace(/\/api\/v1\/?$/, '');
    if (rawUrl) {
      if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
      if (rawUrl.startsWith('/')) return `${apiOrigin}${rawUrl}`;
      return `${apiOrigin}/${rawUrl}`;
    }
    if (evidenceId) {
      const dealId = this.activeDealDetails()?.deal?.id || this.dealId();
      return `${this.dealService.apiUrl}/${dealId}/evidence/${evidenceId}/download`;
    }
    return '';
  }

  isImageFile(mimeType?: string | null, fileName?: string | null): boolean {
    if (mimeType) {
      return mimeType.toLowerCase().startsWith('image/');
    }
    if (fileName) {
      return /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(fileName);
    }
    return true;
  }

  getEvidenceUrl(photo: { id: string; preview_url?: string }): string {
    return this.resolveMediaUrl(photo.preview_url, photo.id);
  }

  canCurrentUserConfirmPayment(pmt: PaymentRecord): boolean {
    if (!pmt || pmt.status !== 'reported') return false;
    const details = this.activeDealDetails();
    if (!details) return false;
    const myDealRole = this.getDealRole(details.deal);
    const myBizId = this.authService.activeBusiness()?.id
      || (this.isCurrentUserCreator() ? details.deal.creator_business_id : details.deal.counterparty_business_id);
    const recordedByBiz = pmt.recorded_by_business_id || pmt.payer_business_id;
    const recordedBySeller = recordedByBiz === pmt.recipient_business_id && pmt.recipient_business_id !== pmt.payer_business_id;

    // Seller can ALWAYS confirm any pending payment (especially Buyer's payment proofs).
    // Buyer can confirm/acknowledge a pending payment receipt that the Seller uploaded.
    if (myDealRole === 'supplying') return true;
    if (myDealRole === 'buying' && recordedBySeller && recordedByBiz !== myBizId) return true;
    return false;
  }

  getPaymentRecorderLabel(pmt: PaymentRecord): string {
    const details = this.activeDealDetails();
    const isService = this.isServiceDeal();
    const recordedByBiz = pmt.recorded_by_business_id || pmt.payer_business_id;
    const sellerBizId = details?.deal?.seller_business_id || pmt.recipient_business_id;
    const isSellerRecorder = recordedByBiz === sellerBizId && sellerBizId !== pmt.payer_business_id;
    if (pmt.recorded_by_business_name) {
      return `${pmt.recorded_by_business_name} (${isSellerRecorder ? (isService ? 'Provider' : 'Seller') : (isService ? 'Client' : 'Buyer')})`;
    }
    return isSellerRecorder ? (isService ? 'Service Provider' : 'Seller') : (isService ? 'Client' : 'Buyer');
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
        this.notificationService.showSuccess('Deal finished! You can now download your certificate or rate your partner.');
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
    const isService = this.isServiceDeal();
    if (!details) return 'Trading Partner';
    const isCreator = this.isCurrentUserCreator();
    if (isCreator) {
      const fallback = this.getDealRole(details.deal) === 'buying'
        ? (isService ? 'Service Provider' : 'Seller')
        : (isService ? 'Client' : 'Buyer');
      return details.participants?.counterparty?.name || details.deal.counterparty_business_name || fallback;
    } else {
      const fallback = this.getDealRole(details.deal) === 'buying'
        ? (isService ? 'Service Provider' : 'Seller')
        : (isService ? 'Client' : 'Buyer');
      return details.participants?.creator?.name || details.deal.creator_business_name || fallback;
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
  acceptVerifyStep = signal<'face' | 'id' | 'pending_review' | 'done'>('face');
  verifyConsentAccepted = signal<boolean>(false);

  // Hybrid 0-Cost CBN Bank Name Fast-Track (NUBAN via Paystack)
  verifyBanks = signal<Array<{ name: string; code: string }>>([]);
  verifyBankCode = signal<string>('');
  verifyBankAccount = signal<string>('');
  verifyBankResolvedName = signal<string | null>(null);
  verifyBankResolving = signal<boolean>(false);
  verifyBankAnchoring = signal<boolean>(false);
  verifyBankError = signal<string | null>(null);
  showBankFastTrack = signal<boolean>(false);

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

  // Waybill / Delivery / Service Completion Form State
  waybillCarrier = signal('');
  waybillPlate = signal('');
  waybillDriver = signal('');
  waybillChecklist = signal('');
  waybillFile = signal<File | null>(null);
  waybillSubmitting = signal(false);

  // Payment Form State (supports Full & Installments for BOTH Buyer and Seller)
  paymentMode = signal<'full' | 'instalment'>('full');
  paymentAmount = signal<number | null>(null);
  paymentMethod = signal<string>('bank_transfer');
  paymentInstallmentLabel = signal<string>('');
  paymentBankRef = signal('');
  paymentPayerNotes = signal('');
  paymentConfirmImmediately = signal<boolean>(true);
  paymentReceiptFile = signal<File | null>(null);
  paymentReceiptPreview = signal<string | null>(null);
  paymentSubmitting = signal(false);

  // Terms Edit & Diff State
  showTermsEditModal = signal(false);
  showPreviousTermsDiff = signal(false);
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

    // 4-second live background sync (delivers partner chat messages, revisions, receipts & confirmations)
    this.pollingTimer = setInterval(() => {
      this.silentRefreshDeal();
    }, 4000);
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
          this.notificationService.showSuccess('Deal added to your account. Check the terms below and sign.');
        }
        this.loadDealContext(dealId, true);
      },
      error: (err) => {
        // If already a participant or non-claimable, still try loading directly to show accurate error/state
        if (err.status === 403 || err.status === 400) {
          this.loading.set(false);
          this.error.set(err.error?.error?.message || 'Could not open this deal link.');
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
    const currentBizId = this.authService.activeBusiness()?.id
      || (this.isCurrentUserCreator() ? details.deal.creator_business_id : details.deal.counterparty_business_id);
    const isCreator = this.isCurrentUserCreator();
    const myDealRole = this.getDealRole(details.deal);
    const isService = details.deal.deal_type === 'service';
    const items: SocialFeedItem[] = [];

    const sortedVersions = [...(details.all_versions || [])].sort((a, b) => a.version_number - b.version_number);
    const v1 = sortedVersions[0];

    // 1. Original Deal Creation Event (v1.0)
    items.push({
      id: `deal-created-${details.deal.id}`,
      dealId: details.deal.id,
      dealRef: details.deal.reference_no,
      dealTitle: details.deal.title,
      type: 'invitation',
      timestamp: details.deal.created_at,
      actorName: details.participants.creator.name,
      actorRole: details.deal.creator_role === 'seller' ? 'supplier' : 'buyer',
      isCurrentUserActor: isCreator,
      dealData: details.deal,
      termsText: v1?.terms_text || details.current_version?.terms_text || 'Mutual commercial agreement under Digital Watchdog.',
      versionNumber: 1,
      isCurrentVersion: details.deal.current_version === 1,
      needsCounterpartyAcceptance: details.deal.current_version === 1 && !this.hasCurrentUserAccepted()
    });

    // 1b. Terms Revisions (v2.0, v3.0, ...) rendered prominently in Timeline so BOTH parties see changes & confirm!
    sortedVersions
      .filter(v => v.version_number > 1)
      .forEach(ver => {
        const isSelfProposer = Boolean(currentBizId && ver.created_by_business_id === currentBizId);
        const isCurrent = ver.version_number === details.deal.current_version;
        const awaitingMyConfirm = isCurrent
          && ['draft', 'awaiting_acceptance'].includes(details.deal.status)
          && !this.hasCurrentUserAccepted();

        items.push({
          id: `terms-v${ver.version_number}-${ver.id}`,
          dealId: details.deal.id,
          dealRef: details.deal.reference_no,
          dealTitle: details.deal.title,
          type: 'terms_revision',
          timestamp: ver.created_at,
          actorName: isSelfProposer
            ? (this.authService.activeBusiness()?.name || 'You')
            : (ver.created_by_business_name || this.getPartnerName()),
          actorRole: 'system',
          isCurrentUserActor: isSelfProposer,
          termsText: ver.terms_text,
          versionNumber: ver.version_number,
          isCurrentVersion: isCurrent,
          needsCounterpartyAcceptance: awaitingMyConfirm
        });
      });

    const sellerDisplayName = this.getSellerName();
    const buyerDisplayName = this.getBuyerName();

    // 2. Deliveries / Service Completions (supports BOTH Seller & Buyer marking delivered/completed!)
    (details.deliveries || []).forEach(del => {
      const recordedByBiz = del.recorded_by_business_id || del.sender_business_id;
      const isSelfRecorder = Boolean(currentBizId && recordedByBiz === currentBizId);
      const recordedBySeller = recordedByBiz === details.deal.seller_business_id || recordedByBiz === del.sender_business_id;
      const actorName = isSelfRecorder
        ? (this.authService.activeBusiness()?.name || 'You')
        : (del.recorded_by_business_name || (recordedBySeller ? sellerDisplayName : buyerDisplayName));

      const rawProofUrl = (del as any).waybillPhotoUrl || del.waybill_url || null;
      const waybillPhoto = this.resolveMediaUrl(rawProofUrl, del.evidence_id);
      const isImg = this.isImageFile(del.evidence_mime_type, del.evidence_file_name);

      items.push({
        id: `del-${del.id}`,
        dealId: details.deal.id,
        dealRef: details.deal.reference_no,
        dealTitle: details.deal.title,
        type: 'delivery',
        timestamp: del.dispatch_date || del.created_at,
        actorName,
        actorRole: recordedBySeller ? 'supplier' : 'buyer',
        isCurrentUserActor: isSelfRecorder,
        delivery: {
          ...del,
          carrier: del.carrier || del.notes || (isService ? 'Service completion' : 'Direct handover'),
          tracking_ref: del.tracking_ref || del.delivery_reference || (isService ? 'SERVICE' : 'HANDOVER'),
          waybillPhotoUrl: waybillPhoto,
          isImageProof: isImg
        },
        needsBuyerAcknowledgement: myDealRole === 'buying' && !del.buyer_confirmed_at && del.status !== 'confirmed',
        needsSellerAcknowledgement: myDealRole === 'supplying' && !del.seller_confirmed_at && del.status !== 'confirmed'
      });
    });

    // 3. Payments & Receipts (supports Full & Installments logged by EITHER Buyer or Seller!)
    (details.payments || []).forEach(pmt => {
      const recordedByBiz = pmt.recorded_by_business_id || pmt.payer_business_id;
      const isSelfRecorder = Boolean(currentBizId && recordedByBiz === currentBizId);
      const rawReceiptUrl = pmt.receiptUrl || pmt.receipt_url || null;
      const receiptPhoto = this.resolveMediaUrl(rawReceiptUrl, pmt.evidence_id);
      const isImg = this.isImageFile(pmt.evidence_mime_type, pmt.evidence_file_name);

      const recorderName = isSelfRecorder
        ? (this.authService.activeBusiness()?.name || 'You')
        : (pmt.recorded_by_business_name || (recordedByBiz === details.participants.creator.id
            ? details.participants.creator.name
            : (details.participants.counterparty?.name || buyerDisplayName)));

      items.push({
        id: `pmt-${pmt.id}`,
        dealId: details.deal.id,
        dealRef: details.deal.reference_no,
        dealTitle: details.deal.title,
        type: 'payment',
        timestamp: pmt.created_at,
        actorName: recorderName,
        actorRole: recordedByBiz === pmt.recipient_business_id ? 'supplier' : 'buyer',
        isCurrentUserActor: isSelfRecorder,
        payment: {
          ...pmt,
          receiptUrl: receiptPhoto,
          isImageReceipt: isImg
        },
        needsRecipientConfirmation: this.canCurrentUserConfirmPayment(pmt)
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
        actorName: isRaiser ? (this.authService.activeBusiness()?.name || 'You') : this.getPartnerName(),
        actorRole: 'buyer',
        isCurrentUserActor: isRaiser,
        dispute: disp
      });
    });

    // 5. Persistent Bilateral Chat Messages
    (details.messages || []).forEach(msg => {
      const isSelfSender = Boolean(currentBizId && msg.sender_business_id === currentBizId);
      const senderIsSeller = Boolean(details.deal.seller_business_id && msg.sender_business_id === details.deal.seller_business_id);
      const senderLabel = isSelfSender
        ? (this.authService.activeBusiness()?.name || 'You')
        : (msg.sender_business_name || msg.sender_user_name || this.getPartnerName());

      items.push({
        id: `msg-${msg.id}`,
        dealId: details.deal.id,
        dealRef: details.deal.reference_no,
        dealTitle: details.deal.title,
        type: 'chat',
        timestamp: msg.created_at,
        actorName: senderLabel,
        actorRole: senderIsSeller ? 'supplier' : 'buyer',
        isCurrentUserActor: isSelfSender,
        messageText: msg.message_text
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
    this.verifyBankError.set(null);
    this.verifyBankResolvedName.set(null);
    this.showBankFastTrack.set(false);

    if (this.verifyBanks().length === 0) {
      this.verificationService.getSupportedBanks().subscribe({
        next: (banks) => this.verifyBanks.set(banks),
        error: () => {}
      });
    }

    // Resume at appropriate step if user already completed earlier steps
    if (this.verificationService.isBiometricVerified() && this.verificationService.isIdPending()) {
      this.acceptVerifyStep.set('pending_review');
    } else if (this.verificationService.isBiometricVerified()) {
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
      next: (res: any) => {
        this.verifyIdSubmitting.set(false);
        if (res?.id_status === 'pending') {
          this.acceptVerifyStep.set('pending_review');
          this.verificationService.fetchStatus().subscribe({ error: () => {} });
          this.authService.getMe().subscribe({ error: () => {} });
          return;
        }
        this.completeVerificationAndSignDeal();
      },
      error: (err: any) => {
        this.verifyIdSubmitting.set(false);
        this.verifyIdError.set(err?.error?.error?.message || err?.message || 'Could not verify Government ID.');
      }
    });
  }

  onVerifyBankAccountInput(val: string): void {
    const digits = (val || '').replace(/\D/g, '').slice(0, 10);
    this.verifyBankAccount.set(digits);
    this.verifyBankResolvedName.set(null);
    this.verifyBankError.set(null);
    if (digits.length === 10 && this.verifyBankCode()) {
      this.resolveVerifyBank();
    }
  }

  onVerifyBankCodeChange(code: string): void {
    this.verifyBankCode.set(code);
    this.verifyBankResolvedName.set(null);
    this.verifyBankError.set(null);
    if (this.verifyBankAccount().length === 10 && code) {
      this.resolveVerifyBank();
    }
  }

  resolveVerifyBank(): void {
    const acc = this.verifyBankAccount().trim();
    const code = this.verifyBankCode().trim();
    if (acc.length !== 10 || !code) return;

    this.verifyBankResolving.set(true);
    this.verifyBankError.set(null);
    this.verificationService.resolveBankAccount(acc, code).subscribe({
      next: (res) => {
        this.verifyBankResolving.set(false);
        this.verifyBankResolvedName.set(res.account_name);
      },
      error: (err: any) => {
        this.verifyBankResolving.set(false);
        this.verifyBankResolvedName.set(null);
        this.verifyBankError.set(err?.error?.error?.message || err?.message || 'Could not resolve bank account name.');
      }
    });
  }

  anchorVerifyBankAndContinue(): void {
    const acc = this.verifyBankAccount().trim();
    const code = this.verifyBankCode().trim();
    const bank = this.verifyBanks().find(b => b.code === code);
    if (acc.length !== 10 || !code) {
      this.verifyBankError.set('Select your bank and enter your 10-digit account number.');
      return;
    }

    this.verifyBankAnchoring.set(true);
    this.verifyBankError.set(null);
    this.verificationService.anchorBankAccount({
      accountNumber: acc,
      bankCode: code,
      bankName: bank?.name || code
    }).subscribe({
      next: () => {
        this.verifyBankAnchoring.set(false);
        this.notificationService.showSuccess('Bank account name matched! You are now verified on Watchdog.');
        this.completeVerificationAndSignDeal();
      },
      error: (err: any) => {
        this.verifyBankAnchoring.set(false);
        this.verifyBankError.set(err?.error?.error?.message || err?.message || 'That bank account name does not match the name on your Watchdog profile.');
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

  async executeAcceptDeal(dealId: string): Promise<void> {
    // Soft optional location check on deal signing — never blocks the user if denied
    const loc = await this.locationService.captureOptionalMilestoneLocation();
    this.dealService.acceptDeal(dealId, loc).subscribe({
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

  async executeConfirmedPayment(dealId: string, paymentId: string): Promise<void> {
    const loc = await this.locationService.captureOptionalMilestoneLocation();
    this.dealService.updatePaymentStatus(dealId, paymentId, 'confirmed', 'Payment proof verified and confirmed on ledger', undefined, loc).subscribe({
      next: () => {
        triggerHapticFeedback('success');
        this.notificationService.showSuccess('Payment confirmed! Deal balance updated.');
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        triggerHapticFeedback('warning');
        this.notificationService.showError(err.error?.error?.message || 'Failed confirming payment');
      }
    });
  }

  onDisputePayment(dealId: string, paymentId: string): void {
    this.dealService.updatePaymentStatus(dealId, paymentId, 'disputed', 'Payment proof flagged for review').subscribe({
      next: () => {
        triggerHapticFeedback('warning');
        this.notificationService.showWarning('Payment receipt flagged as disputed.');
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        this.notificationService.showError(err.error?.error?.message || 'Failed flagging payment');
      }
    });
  }

  async acknowledgeDelivery(dealId: string, deliveryId: string): Promise<void> {
    const isService = this.isServiceDeal();
    const note = isService ? 'Service completion confirmed' : 'Delivery confirmed intact';
    const loc = await this.locationService.captureOptionalMilestoneLocation();
    this.dealService.updateDeliveryStatus(dealId, deliveryId, 'confirmed', note, loc).subscribe({
      next: () => {
        triggerHapticFeedback('success');
        this.notificationService.showSuccess(
          isService ? 'Service completion confirmed!' : 'Delivery confirmed!'
        );
        this.loadDealContext(dealId);
      },
      error: (err: any) => {
        this.notificationService.showError(err.error?.error?.message || 'Failed confirming delivery');
      }
    });
  }

  // --- Delivery / Service Completion Drawer (Available to BOTH Seller & Buyer!) ---
  openWaybillDrawer(): void {
    this.waybillCarrier.set('');
    this.waybillPlate.set('');
    this.waybillDriver.set('');
    this.waybillChecklist.set('');
    this.waybillFile.set(null);
    this.waybillSubmitting.set(false);
    this.showWaybillDrawer.set(true);
  }

  onWaybillFileSelected(event: Event): void {
    const target = event.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      this.waybillFile.set(target.files[0]);
    }
  }

  submitWaybillProof(): void {
    const dealId = this.dealId();
    if (!dealId || this.waybillSubmitting()) return;

    const isService = this.isServiceDeal();
    const isSeller = this.getDealRole(this.activeDealDetails()?.deal) === 'supplying';
    const methodText = this.waybillCarrier().trim()
      || (isService
        ? (isSeller ? 'Service completed & delivered' : 'Service received & confirmed')
        : (isSeller ? 'Direct handover / delivery' : 'Item received in person'));
    const refText = this.waybillPlate().trim();

    this.waybillSubmitting.set(true);

    const payload: any = {
      delivery_reference: refText || undefined,
      carrier: methodText,
      dispatch_date: new Date().toISOString(),
      items: [
        {
          name: this.waybillChecklist().trim() || this.activeDealDetails()?.deal?.title || (isService ? 'Agreed Service' : 'Agreed Item'),
          quantity: 1,
          unit: isService ? 'Service' : 'Item'
        }
      ],
      notes: [
        this.waybillDriver().trim() ? `Contact: ${this.waybillDriver().trim()}` : '',
        this.waybillChecklist().trim()
      ].filter(Boolean).join(' | ') || (isService ? 'Marked service completed' : 'Marked product delivered')
    };

    const proceedWithDelivery = async (evidenceId: string | null = null) => {
      if (evidenceId) {
        payload.evidence_id = evidenceId;
      }

      const loc = await this.locationService.captureOptionalMilestoneLocation();
      if (loc) {
        payload.location = loc;
      }

      this.dealService.recordDelivery(dealId, payload).subscribe({
        next: () => {
          this.waybillSubmitting.set(false);
          triggerHapticFeedback('success');
          this.notificationService.showSuccess(
            isService
              ? 'Service completion logged on the timeline!'
              : (isSeller ? 'Delivery logged on the timeline!' : 'Product marked as delivered & received!')
          );
          this.showWaybillDrawer.set(false);
          this.waybillFile.set(null);
          this.loadDealContext(dealId);
        },
        error: (err: any) => {
          this.waybillSubmitting.set(false);
          this.notificationService.showError(err.error?.error?.message || 'Failed recording delivery update');
        }
      });
    };

    const file = this.waybillFile();
    if (file) {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('notes', isService ? `Service deliverable / proof (${methodText})` : `Delivery proof (${methodText})`);

      this.dealService.uploadEvidence(dealId, formData).subscribe({
        next: (res) => {
          proceedWithDelivery(res.id);
        },
        error: (err: any) => {
          this.waybillSubmitting.set(false);
          this.notificationService.showError(err.error?.error?.message || 'Failed uploading proof file');
        }
      });
    } else {
      proceedWithDelivery(null);
    }
  }

  // --- Payment & Receipt Drawer (Available to BOTH Buyer & Seller, Full or Installments!) ---
  openPaymentDrawer(): void {
    const remaining = this.reconciliation().outstandingValue;
    const agreed = this.reconciliation().agreedValue;
    const isSeller = this.getDealRole(this.activeDealDetails()?.deal) === 'supplying';
    const existingCount = this.reconciliation().paymentCount;

    this.paymentMode.set(remaining > 0 && remaining < agreed ? 'instalment' : 'full');
    this.paymentAmount.set(remaining > 0 ? remaining : (agreed > 0 ? agreed : null));
    this.paymentMethod.set('bank_transfer');
    this.paymentInstallmentLabel.set(existingCount > 0 ? `Installment #${existingCount + 1}` : '');
    this.paymentBankRef.set('');
    this.paymentPayerNotes.set('');
    this.paymentConfirmImmediately.set(isSeller);
    this.paymentReceiptFile.set(null);
    this.paymentReceiptPreview.set(null);
    this.paymentSubmitting.set(false);
    this.showPaymentDrawer.set(true);
  }

  setPaymentMode(mode: 'full' | 'instalment'): void {
    this.paymentMode.set(mode);
    const remaining = this.reconciliation().outstandingValue;
    if (mode === 'full') {
      this.paymentAmount.set(remaining > 0 ? remaining : null);
      this.paymentInstallmentLabel.set('');
    } else {
      const existingCount = this.reconciliation().paymentCount;
      if (!this.paymentInstallmentLabel().trim()) {
        this.paymentInstallmentLabel.set(existingCount === 0 ? '1st installment / Deposit' : `Installment #${existingCount + 1}`);
      }
    }
  }

  setInstallmentPercent(percent: number): void {
    const base = this.reconciliation().outstandingValue > 0
      ? this.reconciliation().outstandingValue
      : this.reconciliation().agreedValue;
    const computedAmt = Math.round((base * percent) / 100);
    if (computedAmt > 0) {
      this.paymentAmount.set(computedAmt);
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
    if (!dealId || this.paymentSubmitting()) return;

    const amount = Number(this.paymentAmount()) || 0;
    if (amount <= 0) {
      this.notificationService.showError('Please enter a valid payment amount.');
      return;
    }

    const bankRef = this.paymentBankRef().trim() || `RCPT-${Date.now().toString().slice(-6)}`;
    const isSeller = this.getDealRole(this.activeDealDetails()?.deal) === 'supplying';
    const isInstallment = this.paymentMode() === 'instalment';

    this.paymentSubmitting.set(true);

    const proceedWithPayment = async (evidenceId: string | null = null) => {
      const dealCurrency = this.activeDealDetails()?.deal?.currency || 'NGN';
      const loc = await this.locationService.captureOptionalMilestoneLocation();
      const payload: any = {
        expected_amount: amount,
        reported_amount: amount,
        currency: dealCurrency,
        reference_no: bankRef,
        payment_method: this.paymentMethod() || 'bank_transfer',
        payment_type: isInstallment ? 'installment' : 'full',
        installment_label: isInstallment ? (this.paymentInstallmentLabel().trim() || 'Installment payment') : null,
        confirm_immediately: isSeller ? this.paymentConfirmImmediately() : false,
        paid_at: new Date().toISOString(),
        notes: this.paymentPayerNotes().trim() || (isInstallment ? 'Installment payment receipt' : 'Full payment receipt'),
        ...(loc ? { location: loc } : {})
      };

      if (evidenceId) {
        payload.evidence_id = evidenceId;
      }

      this.dealService.recordPayment(dealId, payload).subscribe({
        next: () => {
          this.paymentSubmitting.set(false);
          triggerHapticFeedback('success');
          const formattedAmt = this.formatMoney(amount, dealCurrency);
          this.notificationService.showSuccess(
            isSeller && this.paymentConfirmImmediately()
              ? `Payment receipt of ${formattedAmt} uploaded & confirmed!`
              : `Payment receipt of ${formattedAmt} uploaded to timeline!`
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
      formData.append('notes', `Payment receipt (${isInstallment ? 'installment' : 'full'}) ref ${bankRef}`);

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

  // --- Terms Editing & Revision Confirmation ---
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
    if (!dealId || this.termsEditSubmitting()) return;

    const newTerms = this.termsEditText().trim();
    if (!newTerms) {
      this.notificationService.showError('Agreement terms cannot be empty.');
      return;
    }

    const currentTerms = (this.activeDealDetails()?.current_version?.terms_text || '').trim();
    if (newTerms === currentTerms) {
      this.notificationService.showInfo('Make a change to the terms text before saving a new version.');
      return;
    }

    this.termsEditSubmitting.set(true);

    this.dealService.updateTerms(dealId, newTerms).subscribe({
      next: (res: any) => {
        this.termsEditSubmitting.set(false);
        const ver = res?.new_version || res?.current_version || ((this.activeDealDetails()?.deal?.current_version || 1) + 1);
        triggerHapticFeedback('success');
        this.notificationService.showSuccess(
          `Terms updated to v${ver}.0! ${this.getPartnerName()} will see the changes and confirm.`
        );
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
        this.notificationService.showWarning('Issue reported. Updates are paused until it is resolved.');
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

    this.notificationService.showSuccess('Deal record downloaded!');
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
        this.notificationService.showSuccess(`✓ Face matched (${res.similarity_score}%). Action approved!`);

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
        this.stepUpError.set(err.message || 'Face check did not match your profile. Please try again.');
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
    this.notificationService.showSuccess(`Deal code ${ref} copied!`);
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
    this.notificationService.showSuccess('Deal link copied!');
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
    const kindNote = deal.deal_type === 'service'
      ? 'Review the service terms & confirm the deal here'
      : 'Review the terms & confirm the deal here';
    const text = encodeURIComponent(
      `Hello! Our protected agreement for "${deal.title}" (${formatted}) is ready on Digital Watchdog. ${kindNote}: ${inviteUrl}`
    );
    window.open(`https://wa.me/?text=${text}`, '_blank');
  }

  sendTelegramInvite(deal: Deal): void {
    if (typeof window === 'undefined') return;
    const inviteUrl = `${window.location.origin}/d/${deal.id}`;
    const formatted = this.formatMoney(deal.amount, deal.currency);
    const kindNote = deal.deal_type === 'service'
      ? 'Review the service terms & confirm the deal here'
      : 'Review the terms & confirm the deal here';
    const text = encodeURIComponent(
      `Hello! Our protected agreement for "${deal.title}" (${formatted}) is ready on Digital Watchdog. ${kindNote}: ${inviteUrl}`
    );
    window.open(`https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${text}`, '_blank');
  }

  sendChatMessage(): void {
    const text = this.chatInputText().trim();
    if (!text || this.chatSending()) return;
    const dealId = this.dealId();
    if (!dealId) return;

    this.chatSending.set(true);

    this.dealService.sendDealMessage(dealId, text).subscribe({
      next: (savedMsg) => {
        this.chatSending.set(false);
        this.chatInputText.set('');
        triggerHapticFeedback('selection');

        const currentDetails = this.activeDealDetails();
        if (currentDetails) {
          const existing = currentDetails.messages || [];
          const incomingWarn = (savedMsg as any)?.ai_warning;
          const existingWarns = currentDetails.deal_warnings || [];
          const nextWarns = incomingWarn && incomingWarn.id && !existingWarns.some(w => w.id === incomingWarn.id)
            ? [incomingWarn, ...existingWarns]
            : existingWarns;
          const nextDetails: DealDetailsResponse = {
            ...currentDetails,
            messages: existing.some(m => m.id === savedMsg.id) ? existing : [...existing, savedMsg],
            deal_warnings: nextWarns
          };
          this.activeDealDetails.set(nextDetails);
          this.assembleSocialFeed(nextDetails);
          if (incomingWarn?.title) {
            this.notificationService.showError(`${incomingWarn.title}`);
          }
        }
      },
      error: (err: any) => {
        this.chatSending.set(false);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Failed to send message');
      }
    });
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
        this.notificationService.showSuccess('Reply sent. Your partner has been notified.');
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
