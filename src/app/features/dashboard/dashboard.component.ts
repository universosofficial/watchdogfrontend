import { Component, inject, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DealService } from '../../core/services/deal.service';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { ThemeService } from '../../core/services/theme.service';
import { VerificationService } from '../../core/services/verification.service';
import { Deal } from '../../core/models/deal.model';
import { formatMoneyAmount } from '../../shared/utils/money.util';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, StatusBadgeComponent],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.css']
})
export class DashboardComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  dealService = inject(DealService);
  authService = inject(AuthService);
  notificationService = inject(NotificationService);
  themeService = inject(ThemeService);
  verificationService = inject(VerificationService);

  deals = signal<Deal[]>([]);
  loading = signal<boolean>(true);
  trackedDealsFilter = signal<'all' | 'active' | 'pending' | 'completed'>('all');
  showAllWatchlist = signal<boolean>(false);

  // Primary currency detected from user deals or user profile
  primaryCurrency = computed(() => {
    const firstDealWithCurrency = this.deals().find(d => !!d.currency);
    return firstDealWithCurrency?.currency || this.authService.currentUser()?.default_currency || 'USD';
  });

  // Key Summary Metrics — STRICT MUTUAL ACCOUNTING:
  // ONLY counts deals accepted by both parties (active, in_progress, completed)
  // Excludes unaccepted (draft, awaiting_acceptance) and cancelled deals
  totalSecuredVolume = computed(() => {
    return this.deals()
      .filter(d => d.status === 'active' || (d.status as string) === 'in_progress' || d.status === 'completed')
      .reduce((acc, d) => acc + (Number(d.amount) || 0), 0);
  });

  activeDealsCount = computed(() => this.deals().filter(d => d.status === 'active').length);
  pendingDealsCount = computed(() => this.deals().filter(d => d.status === 'draft' || d.status === 'awaiting_acceptance').length);
  completedDealsCount = computed(() => this.deals().filter(d => d.status === 'completed').length);

  // Verified deals: mutually active/completed where the trading partner has verified identity
  verifiedDeals = computed(() => {
    return this.deals().filter(d => 
      (d.status === 'active' || d.status === 'completed') && 
      Boolean(d.is_counterparty_verified || d.counterparty_verified || d.is_partner_verified)
    );
  });
  verifiedDealsCount = computed(() => this.verifiedDeals().length);

  // Unverified deals: transactions in process where counterparty identity is not yet verified
  unverifiedDeals = computed(() => {
    return this.deals().filter(d => 
      d.status !== 'cancelled' && 
      d.status !== 'terminated' && 
      !Boolean(d.is_counterparty_verified || d.counterparty_verified || d.is_partner_verified)
    );
  });
  unverifiedDealsCount = computed(() => this.unverifiedDeals().length);

  // Deals requiring immediate user action (signature or issue resolution)
  attentionDeals = computed(() => {
    return this.deals()
      .filter(d => d.status === 'draft' || d.status === 'awaiting_acceptance' || d.status === 'disputed')
      .slice(0, 3);
  });

  // Authentic trading partners extracted strictly from the user's real deals (Zero synthetic placeholders)
  frequentPartners = computed(() => {
    const list = this.deals();
    const partnersMap = new Map<string, { name: string; dealsCount: number; verified: boolean }>();

    for (const d of list) {
      const name = this.getDealRole(d) === 'buying'
        ? (d.counterparty_business_name || d.creator_business_name)
        : (d.creator_business_name || d.counterparty_business_name);
      if (name && name.trim() && name !== 'Buyer' && name !== 'Seller') {
        const clean = name.trim();
        const partnerVerified = Boolean(d.is_counterparty_verified || d.counterparty_verified || d.is_partner_verified);
        const existing = partnersMap.get(clean);
        if (existing) {
          existing.dealsCount++;
          if (partnerVerified) existing.verified = true;
        } else {
          partnersMap.set(clean, { name: clean, dealsCount: 1, verified: partnerVerified });
        }
      }
    }

    return Array.from(partnersMap.values())
      .sort((a, b) => b.dealsCount - a.dealsCount)
      .slice(0, 6);
  });

  // Deals where the CURRENT user is the Seller and needs one-time Watchdog seller verification to sign
  sellerPendingVerificationDeals = computed(() => {
    if (this.verificationService.isCompleteDualVerified()) return [];
    return this.deals().filter(d =>
      this.getDealRole(d) === 'supplying' &&
      (d.status === 'draft' || d.status === 'awaiting_acceptance')
    );
  });

  // Filtered Recent Deals
  filteredTrackedDeals = computed(() => {
    const list = this.deals();
    const filter = this.trackedDealsFilter();
    if (filter === 'active') return list.filter(d => d.status === 'active').slice(0, 8);
    if (filter === 'pending') return list.filter(d => d.status === 'draft' || d.status === 'awaiting_acceptance').slice(0, 8);
    if (filter === 'completed') return list.filter(d => d.status === 'completed').slice(0, 8);
    return list.slice(0, 8);
  });

  ngOnInit(): void {
    this.route.queryParams.subscribe(params => {
      if (params['dealId']) {
        this.router.navigate(['/deals', params['dealId']], { queryParamsHandling: 'preserve' });
        return;
      }
      if (params['compose'] === 'true') {
        this.router.navigate(['/deals/new']);
        return;
      }
      this.refreshDeals();
    });
  }

  refreshDeals(): void {
    this.loading.set(true);
    this.dealService.listDeals({ limit: 50 }).subscribe({
      next: (res) => {
        this.deals.set(res.deals || []);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  enterDealRoom(dealId: string): void {
    this.router.navigate(['/deals', dealId]);
  }

  getDealRole(deal: Deal | undefined | null): 'buying' | 'supplying' {
    if (!deal) return 'buying';
    if (deal.caller_deal_role === 'seller') return 'supplying';
    if (deal.caller_deal_role === 'buyer') return 'buying';

    const currentBizId = this.authService.activeBusiness()?.id;
    const isCreator = deal.caller_role === 'creator'
      || (!!currentBizId && deal.creator_business_id === currentBizId);

    if (deal.creator_role === 'buyer' || deal.creator_role === 'seller') {
      const myRole = isCreator
        ? deal.creator_role
        : (deal.creator_role === 'buyer' ? 'seller' : 'buyer');
      return myRole === 'seller' ? 'supplying' : 'buying';
    }
    return isCreator ? 'buying' : 'supplying';
  }

  getPartnerLabel(deal: Deal): string {
    const currentBizId = this.authService.activeBusiness()?.id;
    const isCreator = deal.caller_role === 'creator'
      || (!!currentBizId && deal.creator_business_id === currentBizId);
    const partnerName = isCreator ? deal.counterparty_business_name : deal.creator_business_name;
    if (partnerName && partnerName.trim()) return partnerName.trim();
    const isService = deal.deal_type === 'service';
    return this.getDealRole(deal) === 'buying'
      ? (isService ? 'Service provider' : 'Seller')
      : (isService ? 'Client' : 'Buyer');
  }

  cleanTitle(title: string): string {
    if (!title) return 'Protected Agreement';
    return title.replace(/\s*\b\d{10,}\b/g, '').replace(/[-_]\d{10,}/g, '').trim() || title;
  }

  formatMoney(amount: number, currency?: string): string {
    return formatMoneyAmount(amount, currency || this.primaryCurrency(), 0);
  }

  getUserDisplayName(): string {
    const user = this.authService.currentUser();
    const biz = this.authService.activeBusiness();
    if (!user) return 'Partner';
    return user.full_name?.split(' ')[0] || biz?.name || 'Partner';
  }

  getUserInitials(): string {
    const user = this.authService.currentUser();
    if (!user || !user.full_name) return 'WD';
    const parts = user.full_name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return user.full_name.slice(0, 2).toUpperCase();
  }

  getPartnerInitials(name: string): string {
    if (!name) return 'TP';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  getPartnerAvatarGradient(name: string): string {
    const gradients = [
      'linear-gradient(135deg, #40A8D8 0%, #2581AE 100%)',
      'linear-gradient(135deg, #1E3A5F 0%, #0D2238 100%)',
      'linear-gradient(135deg, #0D9488 0%, #0F766E 100%)',
      'linear-gradient(135deg, #334155 0%, #1E293B 100%)',
      'linear-gradient(135deg, #4A8DB7 0%, #2C5E80 100%)',
      'linear-gradient(135deg, #059669 0%, #047857 100%)'
    ];
    let hash = 0;
    for (let i = 0; i < (name || '').length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % gradients.length;
    return gradients[index];
  }

  getDealProgress(status: string): { percent: number; label: string; step: number } {
    switch (status) {
      case 'draft':
      case 'awaiting_acceptance':
        return { percent: 25, label: 'Step 1 of 4: Agree & Sign', step: 1 };
      case 'active':
        return { percent: 50, label: 'Step 2 of 4: Handover & Waybill', step: 2 };
      case 'in_transit':
      case 'awaiting_inspection':
        return { percent: 75, label: 'Step 3 of 4: Buyer Inspection', step: 3 };
      case 'completed':
        return { percent: 100, label: 'Step 4 of 4: Verified & Settled', step: 4 };
      case 'disputed':
        return { percent: 60, label: 'Case Takeover: Dispute Review', step: 2 };
      case 'cancelled':
        return { percent: 0, label: 'Cancelled', step: 0 };
      default:
        return { percent: 35, label: 'In Progress', step: 2 };
    }
  }

  startDealWithPartner(partnerName: string): void {
    this.router.navigate(['/deals/new'], { queryParams: { partner: partnerName } });
  }
}
