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

  ngOnInit(): void {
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

  ngOnDestroy(): void {
    for (const t of this.timers) {
      clearTimeout(t);
    }
  }
}
