import { Component, inject, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DealService } from '../../../core/services/deal.service';
import { AuthService } from '../../../core/services/auth.service';
import { Deal } from '../../../core/models/deal.model';
import { NotificationService } from '../../../core/services/notification.service';
import { formatMoneyAmount } from '../../../shared/utils/money.util';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';

@Component({
  selector: 'app-deal-list',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, StatusBadgeComponent, EmptyStateComponent],
  templateUrl: './deal-list.component.html',
  styleUrls: ['./deal-list.component.css']
})
export class DealListComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private dealService = inject(DealService);
  private router = inject(Router);
  authService = inject(AuthService);
  private notificationService = inject(NotificationService);

  loading = signal(true);
  deals = signal<Deal[]>([]);
  totalCount = signal(0);

  // Filters
  selectedStatus = signal<string>('all');
  selectedRole = signal<'all' | 'buying' | 'selling'>('all');
  filterTrust = signal<'all' | 'verified' | 'unverified'>('all');
  searchQuery = signal<string>('');

  // Join / Add Deal by Reference Number Modal
  showJoinRefModal = signal<boolean>(false);
  joinRefInput = signal<string>('');
  joinRefLoading = signal<boolean>(false);
  joinRefError = signal<string | null>(null);
  joinRefPreview = signal<any | null>(null);
  joinRefClaiming = signal<boolean>(false);

  statusTabs = [
    { label: 'All Deals', value: 'all' },
    { label: 'In Progress', value: 'active' },
    { label: 'Needs Signature', value: 'awaiting_acceptance' },
    { label: 'Pending Invite', value: 'draft' },
    { label: 'Issue Reported', value: 'disputed' },
    { label: 'Completed', value: 'completed' }
  ];

  primaryCurrency = computed(() => {
    const first = this.deals().find(d => !!d.currency);
    return first?.currency || this.authService.currentUser()?.default_currency || 'USD';
  });

  totalSecuredVolume = computed(() => {
    return this.deals().reduce((acc, d) => acc + Number(d.amount || 0), 0);
  });

  activeDealsCount = computed(() => {
    return this.deals().filter(d => d.status === 'active').length;
  });

  pendingDealsCount = computed(() => {
    return this.deals().filter(d => d.status === 'draft' || d.status === 'awaiting_acceptance').length;
  });

  completedDealsCount = computed(() => {
    return this.deals().filter(d => d.status === 'completed').length;
  });

  getDealRole(deal: Deal): 'buying' | 'selling' {
    if (deal.caller_deal_role === 'seller') return 'selling';
    if (deal.caller_deal_role === 'buyer') return 'buying';

    const currentBizId = this.authService.activeBusiness()?.id;
    const isCreator = deal.caller_role === 'creator'
      || (!!currentBizId && deal.creator_business_id === currentBizId);

    if (deal.creator_role === 'buyer' || deal.creator_role === 'seller') {
      const myRole = isCreator
        ? deal.creator_role
        : (deal.creator_role === 'buyer' ? 'seller' : 'buyer');
      return myRole === 'seller' ? 'selling' : 'buying';
    }
    return isCreator ? 'buying' : 'selling';
  }

  getPartnerLabel(deal: Deal): string {
    const currentBizId = this.authService.activeBusiness()?.id;
    const isCreator = deal.caller_role === 'creator'
      || (!!currentBizId && deal.creator_business_id === currentBizId);
    const partnerName = isCreator ? deal.counterparty_business_name : deal.creator_business_name;
    const isService = deal.deal_type === 'service';
    const fallback = this.getDealRole(deal) === 'buying'
      ? (isService ? 'Service provider' : 'Seller')
      : (isService ? 'Client' : 'Buyer');
    return (partnerName && partnerName.trim()) ? partnerName.trim() : fallback;
  }

  getRoleVerb(deal: Deal): string {
    const isService = deal.deal_type === 'service';
    if (this.getDealRole(deal) === 'buying') {
      return isService ? 'Hiring' : 'Buying from';
    }
    return isService ? 'Providing to' : 'Selling to';
  }

  filteredDeals = computed(() => {
    const query = this.searchQuery().toLowerCase().trim();
    const roleFilter = this.selectedRole();
    const trust = this.filterTrust();
    let list = this.deals();

    if (roleFilter !== 'all') {
      list = list.filter(d => this.getDealRole(d) === roleFilter);
    }

    if (trust === 'verified') {
      list = list.filter(d => Boolean(d.is_counterparty_verified || d.counterparty_verified || d.is_partner_verified));
    } else if (trust === 'unverified') {
      list = list.filter(d => !Boolean(d.is_counterparty_verified || d.counterparty_verified || d.is_partner_verified));
    }

    if (!query) return list;

    return list.filter(deal =>
      deal.title.toLowerCase().includes(query) ||
      deal.reference_no.toLowerCase().includes(query) ||
      (deal.counterparty_business_name && deal.counterparty_business_name.toLowerCase().includes(query)) ||
      (deal.creator_business_name && deal.creator_business_name.toLowerCase().includes(query))
    );
  });

  ngOnInit(): void {
    this.route.queryParams.subscribe(params => {
      const statusParam = params['status'];
      if (statusParam && this.statusTabs.some(t => t.value === statusParam)) {
        this.selectedStatus.set(statusParam);
      } else if (!statusParam) {
        this.selectedStatus.set('all');
      }

      const filterParam = params['filter'];
      if (filterParam === 'verified' || filterParam === 'unverified') {
        this.filterTrust.set(filterParam);
      } else {
        this.filterTrust.set('all');
      }

      if (params['join'] === 'true') {
        this.openJoinRefModal();
      }

      this.fetchDeals();
    });
  }

  fetchDeals(): void {
    this.loading.set(true);
    const status = this.selectedStatus() === 'all' ? undefined : this.selectedStatus();

    this.dealService.listDeals({ status, limit: 50 }).subscribe({
      next: (res) => {
        this.deals.set(res.deals || []);
        this.totalCount.set(res.pagination?.total || (res.deals ? res.deals.length : 0));
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  onStatusChange(status: string): void {
    this.selectedStatus.set(status);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: status === 'all' ? { status: null } : { status },
      queryParamsHandling: 'merge'
    });
  }

  onSearchChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchQuery.set(input.value);
  }

  hasActiveFilters = computed(() => {
    return this.selectedStatus() !== 'all' || this.selectedRole() !== 'all' || this.filterTrust() !== 'all' || !!this.searchQuery().trim();
  });

  resetAllFilters(): void {
    this.selectedRole.set('all');
    this.searchQuery.set('');
    this.filterTrust.set('all');
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { status: null, filter: null },
      queryParamsHandling: 'merge'
    });
    this.onStatusChange('all');
  }

  openDeal(dealId: string): void {
    this.router.navigate(['/deals', dealId]);
  }

  openJoinRefModal(): void {
    this.joinRefInput.set('');
    this.joinRefError.set(null);
    this.joinRefPreview.set(null);
    this.joinRefLoading.set(false);
    this.joinRefClaiming.set(false);
    this.showJoinRefModal.set(true);
  }

  closeJoinRefModal(): void {
    this.showJoinRefModal.set(false);
    this.joinRefError.set(null);
    this.joinRefPreview.set(null);
    if (this.route.snapshot.queryParams['join']) {
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { join: null },
        queryParamsHandling: 'merge',
        replaceUrl: true
      });
    }
  }

  private normalizeRefInput(raw: string): string {
    return raw.trim().replace(/^.*\/d\//i, '').split(/[?#]/)[0].trim();
  }

  lookupDealByRef(): void {
    const cleanRef = this.normalizeRefInput(this.joinRefInput());
    if (!cleanRef) {
      this.joinRefError.set('Enter a deal reference number (e.g. DW-DEAL-2026-...) or paste a deal link.');
      return;
    }

    this.joinRefLoading.set(true);
    this.joinRefError.set(null);
    this.joinRefPreview.set(null);

    this.dealService.getPublicDealPreview(cleanRef).subscribe({
      next: (data) => {
        this.joinRefLoading.set(false);
        this.joinRefPreview.set(data);
      },
      error: (err) => {
        this.joinRefLoading.set(false);
        this.joinRefError.set(
          err.error?.error?.message || err.message || 'No deal found with that reference number. Double-check and try again.'
        );
      }
    });
  }

  confirmJoinDealByRef(): void {
    const preview = this.joinRefPreview();
    const targetRef = preview?.deal?.reference_no || this.normalizeRefInput(this.joinRefInput());
    if (!targetRef) {
      this.joinRefError.set('Enter a valid deal reference number.');
      return;
    }

    this.joinRefClaiming.set(true);
    this.joinRefError.set(null);

    this.dealService.claimDeal(targetRef).subscribe({
      next: (res) => {
        this.joinRefClaiming.set(false);
        this.closeJoinRefModal();
        this.notificationService.showSuccess(
          res.role === 'creator'
            ? 'Opened your deal.'
            : 'Deal added to your account! Review the terms and sign to activate.'
        );
        this.router.navigate(['/deals', res.deal_id]);
      },
      error: (err) => {
        this.joinRefClaiming.set(false);
        this.joinRefError.set(
          err.error?.error?.message || err.message || 'Could not add this deal. Check the reference number or status.'
        );
      }
    });
  }

  copyDealLink(dealId: string, event: Event): void {
    event.stopPropagation();
    const url = `${window.location.origin}/d/${dealId}`;
    navigator.clipboard?.writeText(url);
    this.notificationService.showSuccess('Protected deal preview link copied to clipboard.');
  }

  formatCurrency(amount: number, currency?: string): string {
    return formatMoneyAmount(amount, currency || this.primaryCurrency(), 2);
  }

  formatDate(dateStr: string): string {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric'
    });
  }
}
