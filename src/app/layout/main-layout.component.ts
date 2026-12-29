import { Component, inject, signal, computed, HostListener, OnInit } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet, NavigationEnd } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/services/auth.service';
import { NotificationService } from '../core/services/notification.service';
import { ThemeService } from '../core/services/theme.service';
import { VerificationService } from '../core/services/verification.service';
import { DealService } from '../core/services/deal.service';
import { LocationService } from '../core/services/location.service';
import { Deal } from '../core/models/deal.model';
import { TierWarningModalComponent } from '../shared/components/tier-warning-modal/tier-warning-modal.component';
import { environment } from '../../environments/environment';
import { filter } from 'rxjs';

interface ActivityAlert {
  id: string;
  dealId: string;
  title: string;
  subtitle: string;
  ref: string;
  time: string;
  type: 'success' | 'warning' | 'danger' | 'info';
}

interface PaletteAction {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  icon: 'plus' | 'dashboard' | 'deals' | 'shield' | 'user' | 'settings' | 'theme';
}

const READ_NOTIFS_STORAGE_KEY = 'dw_read_notification_ids';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    FormsModule,
    TierWarningModalComponent
  ],
  templateUrl: './main-layout.component.html',
  styleUrls: ['./main-layout.component.css']
})
export class MainLayoutComponent implements OnInit {
  authService = inject(AuthService);
  notificationService = inject(NotificationService);
  themeService = inject(ThemeService);
  verificationService = inject(VerificationService);
  dealService = inject(DealService);
  locationService = inject(LocationService);
  private router = inject(Router);
  readonly websiteUrl = environment.websiteUrl;
  readonly isProduction = environment.production;

  locationBannerDismissed = signal(this.isLocationPromptDismissed());
  locationPromptBusy = signal(false);

  showLocationPromptBanner = computed(() => {
    if (this.locationBannerDismissed()) return false;
    const user = this.authService.currentUser();
    if (!user) return false;
    const status = user.location_permission_status;
    return !status || status === 'unknown';
  });

  sidebarCollapsed = signal(false);
  mobileMenuOpen = signal(false);
  userMenuOpen = signal(false);
  notificationsOpen = signal(false);
  showCommandPalette = signal(false);
  devToolsOpen = signal(false);
  dealsCount = signal(0);
  currentUrl = signal('/dashboard');

  isDashboardRoute = computed(() => {
    const clean = this.currentUrl().split('?')[0].split('#')[0];
    return clean === '/' || clean === '/dashboard';
  });

  // Interactive Command Palette Search State
  commandSearch = signal('');
  cachedDeals = signal<Deal[]>([]);

  private readonly baseCommands: PaletteAction[] = [
    { id: 'new-deal', title: 'Start New Deal', subtitle: 'Create a new deal with agreed rules', keywords: 'create new deal agreement contract', icon: 'plus' },
    { id: 'dashboard', title: 'Go to Home', subtitle: 'View your total deals, alerts, and recent activity', keywords: 'dashboard overview home summary', icon: 'dashboard' },
    { id: 'deals', title: 'Browse All Deals', subtitle: 'Filter and search all your deals', keywords: 'deals ledger table list all', icon: 'deals' },
    { id: 'profile', title: 'My Profile', subtitle: 'Your contact details and verification status', keywords: 'profile account avatar name phone', icon: 'user' },
    { id: 'settings', title: 'Settings', subtitle: 'Team, password, alerts, and developer tools', keywords: 'settings password team api webhooks', icon: 'settings' }
  ];

  filteredCommands = computed(() => {
    const q = this.commandSearch().trim().toLowerCase();
    if (!q) return this.baseCommands;
    return this.baseCommands.filter(
      cmd =>
        cmd.title.toLowerCase().includes(q) ||
        cmd.subtitle.toLowerCase().includes(q) ||
        cmd.keywords.includes(q)
    );
  });

  filteredPaletteDeals = computed(() => {
    const q = this.commandSearch().trim().toLowerCase();
    if (!q) return [];
    return this.cachedDeals()
      .filter(d =>
        (d.title || '').toLowerCase().includes(q) ||
        (d.reference_no || '').toLowerCase().includes(q) ||
        (d.counterparty_business_name || '').toLowerCase().includes(q) ||
        (d.creator_business_name || '').toLowerCase().includes(q)
      )
      .slice(0, 5);
  });

  // Notification Center with Persistent Read/Unread State
  recentNotifications = signal<ActivityAlert[]>([]);
  readNotificationIds = signal<Set<string>>(this.loadReadIds());

  unreadCount = computed(() => {
    const read = this.readNotificationIds();
    return this.recentNotifications().filter(n => !read.has(n.id)).length;
  });

  private loadReadIds(): Set<string> {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem(READ_NOTIFS_STORAGE_KEY);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  }

  private persistReadIds(set: Set<string>): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(READ_NOTIFS_STORAGE_KEY, JSON.stringify(Array.from(set).slice(-100)));
    } catch {}
  }

  isNotificationRead(id: string): boolean {
    return this.readNotificationIds().has(id);
  }

  markNotificationRead(id: string): void {
    const next = new Set(this.readNotificationIds());
    next.add(id);
    this.readNotificationIds.set(next);
    this.persistReadIds(next);
  }

  markAllNotificationsRead(): void {
    const next = new Set(this.readNotificationIds());
    for (const n of this.recentNotifications()) {
      next.add(n.id);
    }
    this.readNotificationIds.set(next);
    this.persistReadIds(next);
  }

  toggleDevTools(): void {
    this.devToolsOpen.update(v => !v);
  }

  switchWorkspaceMode(persona: 'buyer' | 'seller'): void {
    if (this.authService.activePersona() !== persona) {
      this.authService.switchPersona(persona).subscribe({
        next: () => {
          this.loadDealsCount();
        }
      });
    }
  }

  ngOnInit(): void {
    this.currentUrl.set(this.router.url);
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: any) => {
      this.currentUrl.set(event.urlAfterRedirects || event.url);
      this.mobileMenuOpen.set(false);
    });

    this.loadDealsCount();
  }

  loadDealsCount(): void {
    this.dealService.getDashboardSummary().subscribe({
      next: (summary) => {
        if (summary?.metrics?.active_deals !== undefined) {
          this.dealsCount.set(summary.metrics.active_deals);
        }
      },
      error: () => {}
    });

    this.dealService.listDeals({ limit: 30 }).subscribe({
      next: (res) => {
        const list = res.deals || [];
        this.cachedDeals.set(list);

        const alerts: ActivityAlert[] = [];
        for (const d of list.slice(0, 8)) {
          const isPartnerVerified = Boolean(d.is_counterparty_verified || d.counterparty_verified || d.is_partner_verified);
          const timeStr = d.updated_at || d.created_at
            ? new Date(d.updated_at || d.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
            : 'Recent';

          if (d.status === 'disputed') {
            alerts.push({
              id: `dispute-${d.id}-${d.updated_at || ''}`,
              dealId: d.id,
              title: 'Issue reported',
              subtitle: d.title,
              ref: d.reference_no,
              time: timeStr,
              type: 'danger'
            });
          } else if ((d.status === 'draft' || d.status === 'awaiting_acceptance') && !isPartnerVerified) {
            alerts.push({
              id: `unverified-${d.id}-${d.status}`,
              dealId: d.id,
              title: 'Partner not verified yet',
              subtitle: d.title,
              ref: d.reference_no,
              time: timeStr,
              type: 'warning'
            });
          } else if (d.status === 'draft' || d.status === 'awaiting_acceptance') {
            alerts.push({
              id: `pending-${d.id}`,
              dealId: d.id,
              title: 'Waiting for both sides to sign',
              subtitle: d.title,
              ref: d.reference_no,
              time: timeStr,
              type: 'info'
            });
          } else if (d.status === 'active') {
            alerts.push({
              id: `active-${d.id}-${isPartnerVerified ? 'v' : 'u'}`,
              dealId: d.id,
              title: isPartnerVerified ? 'Deal in progress (Verified)' : 'Deal in progress',
              subtitle: d.title,
              ref: d.reference_no,
              time: timeStr,
              type: isPartnerVerified ? 'success' : 'warning'
            });
          } else if (d.status === 'completed') {
            alerts.push({
              id: `completed-${d.id}`,
              dealId: d.id,
              title: 'Deal finished',
              subtitle: d.title,
              ref: d.reference_no,
              time: timeStr,
              type: 'success'
            });
          }
        }
        this.recentNotifications.set(alerts.slice(0, 6));
      },
      error: () => {}
    });
  }

  @HostListener('window:keydown', ['$event'])
  handleGlobalShortcuts(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

    // Cmd+K or Ctrl+K -> Command Palette
    if ((event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K')) {
      event.preventDefault();
      if (this.showCommandPalette()) {
        this.closeCommandPalette();
      } else {
        this.openCommandPalette();
      }
      return;
    }

    // Cmd+B or Ctrl+B -> Toggle Sidebar Collapse
    if ((event.metaKey || event.ctrlKey) && (event.key === 'b' || event.key === 'B')) {
      event.preventDefault();
      this.toggleSidebar();
      return;
    }

    // Escape -> Close Command Palette & Menus
    if (event.key === 'Escape') {
      this.closeCommandPalette();
      this.userMenuOpen.set(false);
      this.notificationsOpen.set(false);
      this.mobileMenuOpen.set(false);
      return;
    }

    // Single-key shortcuts when NOT inside an input:
    if (!isInput && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (event.key === 'n' || event.key === 'N') {
        event.preventDefault();
        this.navigateToNewDeal();
      }
    }
  }

  toggleSidebar(): void {
    this.sidebarCollapsed.update(v => !v);
  }

  toggleMobileMenu(): void {
    this.mobileMenuOpen.update(v => !v);
  }

  closeMobileMenu(): void {
    this.mobileMenuOpen.set(false);
  }

  toggleUserMenu(): void {
    this.notificationsOpen.set(false);
    this.userMenuOpen.update(v => !v);
  }

  closeUserMenu(): void {
    this.userMenuOpen.set(false);
  }

  toggleNotifications(): void {
    this.userMenuOpen.set(false);
    this.notificationsOpen.update(v => !v);
  }

  closeNotifications(): void {
    this.notificationsOpen.set(false);
  }

  navigateToNewDeal(): void {
    this.closeMobileMenu();
    this.router.navigate(['/deals/new']);
  }

  getBreadcrumbPage(): string {
    const url = this.currentUrl();
    if (url.includes('/deals/new')) return 'New Deal';
    if (url.includes('/deals/')) return 'Deal Room';
    if (url.includes('/deals')) return 'All Deals';
    if (url.includes('/profile')) return 'Profile';
    if (url.includes('/settings')) return 'Settings';
    if (url.includes('/admin')) return 'Admin Portal';
    return 'Home';
  }

  quickSwitchBusiness(businessId: string): void {
    if (businessId && businessId !== this.authService.activeBusiness()?.id) {
      this.authService.switchBusiness(businessId).subscribe({
        next: () => {
          this.closeUserMenu();
          this.notificationService.showSuccess(`Switched to ${this.authService.activeBusiness()?.name}`);
          this.router.navigateByUrl('/', { skipLocationChange: true }).then(() => {
            this.router.navigate(['/dashboard']);
          });
        }
      });
    }
  }

  openCommandPalette(): void {
    this.commandSearch.set('');
    this.showCommandPalette.set(true);
  }

  closeCommandPalette(): void {
    this.showCommandPalette.set(false);
    this.commandSearch.set('');
  }

  onPaletteEnter(): void {
    const deals = this.filteredPaletteDeals();
    if (deals.length > 0) {
      this.openDealFromPalette(deals[0].id);
      return;
    }
    const cmds = this.filteredCommands();
    if (cmds.length > 0) {
      this.runCommand(cmds[0].id);
    }
  }

  openDealFromPalette(dealId: string): void {
    this.closeCommandPalette();
    this.router.navigate(['/deals', dealId]);
  }

  runCommand(action: string): void {
    this.closeCommandPalette();
    switch (action) {
      case 'new-deal':
        this.navigateToNewDeal();
        break;
      case 'dashboard':
        this.router.navigate(['/dashboard']);
        break;
      case 'deals':
        this.router.navigate(['/deals']);
        break;
      case 'profile':
        this.router.navigate(['/profile']);
        break;
      case 'settings':
        this.router.navigate(['/settings']);
        break;
      case 'attach-proof':
        this.router.navigate(['/dashboard'], { queryParams: { action: 'waybill' } });
        break;
      case 'log-transfer':
        this.router.navigate(['/dashboard'], { queryParams: { action: 'payment' } });
        break;
      case 'report-issue':
        this.router.navigate(['/dashboard'], { queryParams: { action: 'dispute' } });
        break;
    }
  }

  acknowledgeSafetyWarning(warningId: string): void {
    this.authService.acknowledgeWarning(warningId).subscribe({
      next: () => this.notificationService.showInfo('Safety notice marked as read.'),
      error: () => {}
    });
  }

  private isLocationPromptDismissed(): boolean {
    try {
      return sessionStorage.getItem('dw_loc_prompt_dismissed') === '1';
    } catch {
      return false;
    }
  }

  private dismissLocationPromptLocal(): void {
    this.locationBannerDismissed.set(true);
    try { sessionStorage.setItem('dw_loc_prompt_dismissed', '1'); } catch {}
  }

  async onAllowUserLocation(): Promise<void> {
    if (this.locationPromptBusy()) return;
    this.locationPromptBusy.set(true);
    const res = await this.locationService.captureLocation({ timeoutMs: 10000, highAccuracy: false });
    if (res.granted && res.latitude !== undefined && res.longitude !== undefined) {
      const saved = await this.locationService.saveUserLocation({
        permission_status: 'granted',
        event_type: 'user_login',
        location: {
          latitude: res.latitude,
          longitude: res.longitude,
          accuracy_meters: res.accuracy_meters ?? null
        }
      });
      this.locationPromptBusy.set(false);
      this.dismissLocationPromptLocal();
      const area = saved?.location_label ? ` (${saved.location_label})` : '';
      this.notificationService.showSuccess(`Location safety check turned on${area}.`);
    } else {
      await this.locationService.saveUserLocation({
        permission_status: 'denied',
        event_type: 'user_login'
      });
      this.locationPromptBusy.set(false);
      this.dismissLocationPromptLocal();
      this.notificationService.showInfo('No problem — you can keep using Watchdog without sharing your location.');
    }
  }

  async onSkipUserLocation(): Promise<void> {
    if (this.locationPromptBusy()) return;
    this.locationPromptBusy.set(true);
    await this.locationService.saveUserLocation({
      permission_status: 'denied',
      event_type: 'user_login'
    });
    this.locationPromptBusy.set(false);
    this.dismissLocationPromptLocal();
    this.notificationService.showInfo('Skipped — you can turn location on anytime in Profile.');
  }

  logout(): void {
    this.userMenuOpen.set(false);
    this.closeMobileMenu();
    this.authService.logout();
  }
}
