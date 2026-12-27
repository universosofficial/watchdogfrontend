import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { RouterOutlet, Router } from '@angular/router';
import { Location } from '@angular/common';
import { ToastNotificationComponent } from './shared/components/toast-notification/toast-notification.component';
import { Capacitor } from '@capacitor/core';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ToastNotificationComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App implements OnInit, OnDestroy {
  protected title = 'frontend';
  private router = inject(Router);
  private location = inject(Location);

  // Choreographed Caku Figma-grade launch curtain: 'draw' -> 'lockup' -> 'lift'
  showPreloader = signal(true);
  preloaderStage = signal<'draw' | 'lockup' | 'lift'>('draw');

  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private viewportCleanup: Array<() => void> = [];
  private baselineViewportHeight = 0;
  private baselineViewportWidth = 0;

  ngOnInit(): void {
    this.initResponsiveViewportHeight();

    const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
    const hostname = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
    const isAdminHost = hostname.startsWith('admin.') || hostname.includes('watchdogadmin');
    const isAdminRoute = pathname.startsWith('/admin');

    // Dedicated Admin subdomain (e.g. admin.univaswatchdog.com): route straight into Admin Console
    if (isAdminHost && !isAdminRoute) {
      this.showPreloader.set(false);
      this.router.navigateByUrl('/admin', { replaceUrl: true });
      return;
    }

    // Skip consumer launch curtain on standalone Admin Console routes
    if (isAdminRoute) {
      this.showPreloader.set(false);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      this.preloaderStage.set('lockup');
      this.timers.push(setTimeout(() => this.preloaderStage.set('lift'), 380));
      this.timers.push(setTimeout(() => this.showPreloader.set(false), 680));
    } else {
      // Beat 2: Horizontal glide + masked typography unveil
      this.timers.push(setTimeout(() => this.preloaderStage.set('lockup'), 580));
      // Beat 3: Silk rounded-curtain lift unveiling Login screen underneath
      this.timers.push(setTimeout(() => this.preloaderStage.set('lift'), 1750));
      // Unmount cleanly after lift completes
      this.timers.push(setTimeout(() => this.showPreloader.set(false), 2380));
    }

    if (Capacitor.isNativePlatform()) {
      const appPlugin = (Capacitor as any)?.Plugins?.App || (window as any)?.Capacitor?.Plugins?.App;
      if (appPlugin?.addListener) {
        appPlugin.addListener('backButton', (data: { canGoBack?: boolean }) => {
          const currentUrl = this.router.url;
          if (currentUrl === '/deals' || currentUrl === '/dashboard' || currentUrl === '/auth/login' || currentUrl === '/') {
            if (appPlugin.exitApp) appPlugin.exitApp();
          } else if (data?.canGoBack) {
            this.location.back();
          } else {
            this.router.navigate(['/deals']);
          }
        });
      }
    }
  }

  private initResponsiveViewportHeight(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const root = document.documentElement;
    const isEditableFocused = () => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const syncViewport = () => {
      const vv = window.visualViewport;
      const currentW = Math.round(vv?.width || window.innerWidth);
      const currentH = Math.round(vv?.height || window.innerHeight);
      const offsetTop = Math.max(0, Math.round(vv?.offsetTop || 0));

      if (currentH <= 0) return;

      // Reset baseline on first run or orientation/width change
      if (
        this.baselineViewportWidth === 0 ||
        Math.abs(currentW - this.baselineViewportWidth) > 40 ||
        currentH > this.baselineViewportHeight
      ) {
        this.baselineViewportWidth = currentW;
        this.baselineViewportHeight = Math.max(window.innerHeight, currentH);
      }

      root.style.setProperty('--app-height', `${currentH}px`);
      root.style.setProperty('--vv-offset-top', `${offsetTop}px`);

      const shrunkVsWindow = window.innerHeight - currentH;
      const shrunkVsBaseline = this.baselineViewportHeight - currentH;
      const keyboardOpen =
        currentW <= 900 &&
        isEditableFocused() &&
        (shrunkVsWindow > 120 || shrunkVsBaseline > 140);

      root.classList.toggle('keyboard-open', keyboardOpen);
    };

    syncViewport();

    // Keep html.modal-open synchronized whenever any modal/dialog mounts or unmounts anywhere in the app
    const syncModalState = () => {
      const hasModal = Boolean(
        document.querySelector('.modal-backdrop, .dw-modal-backdrop, .dossier-modal-backdrop, .palette-backdrop')
      );
      root.classList.toggle('modal-open', hasModal);
    };
    syncModalState();

    const modalObserver = new MutationObserver(syncModalState);
    if (document.body) {
      modalObserver.observe(document.body, { childList: true, subtree: true });
      this.viewportCleanup.push(() => {
        modalObserver.disconnect();
        root.classList.remove('modal-open');
      });
    }

    const onResize = () => syncViewport();
    const onOrientation = () => {
      this.baselineViewportWidth = 0;
      this.baselineViewportHeight = 0;
      setTimeout(syncViewport, 120);
      setTimeout(syncViewport, 360);
    };
    const onFocusChange = () => setTimeout(syncViewport, 120);

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onOrientation, { passive: true });
    document.addEventListener('focusin', onFocusChange, { passive: true });
    document.addEventListener('focusout', onFocusChange, { passive: true });

    this.viewportCleanup.push(
      () => window.removeEventListener('resize', onResize),
      () => window.removeEventListener('orientationchange', onOrientation),
      () => document.removeEventListener('focusin', onFocusChange),
      () => document.removeEventListener('focusout', onFocusChange)
    );

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onResize);
      window.visualViewport.addEventListener('scroll', onResize);
      this.viewportCleanup.push(
        () => window.visualViewport?.removeEventListener('resize', onResize),
        () => window.visualViewport?.removeEventListener('scroll', onResize)
      );
    }
  }

  ngOnDestroy(): void {
    for (const t of this.timers) {
      clearTimeout(t);
    }
    for (const cleanup of this.viewportCleanup) {
      cleanup();
    }
  }
}
