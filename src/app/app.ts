import { Component, OnInit, inject } from '@angular/core';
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
export class App implements OnInit {
  protected title = 'frontend';
  private router = inject(Router);
  private location = inject(Location);

  ngOnInit(): void {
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
}
