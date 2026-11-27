import { Injectable, signal } from '@angular/core';

export type AppTheme = 'light';

@Injectable({
  providedIn: 'root'
})
export class ThemeService {
  private readonly STORAGE_KEY = 'dw_theme_preference';

  // Permanently locked to Caku Light Theme
  readonly currentTheme = signal<AppTheme>('light');

  constructor() {
    this.enforceLightTheme();
  }

  private enforceLightTheme(): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const body = document.body;

    root.setAttribute('data-theme', 'light');
    root.classList.add('theme-light');
    root.classList.remove('dark', 'theme-dark');
    body.classList.add('theme-light');
    body.classList.remove('dark', 'theme-dark');

    try {
      localStorage.removeItem(this.STORAGE_KEY);
      localStorage.removeItem('dw_theme');
    } catch {
      // Ignore in restricted environments
    }
  }

  toggleTheme(): AppTheme {
    this.enforceLightTheme();
    return 'light';
  }

  setTheme(_theme: string): void {
    this.enforceLightTheme();
  }

  isDark(): boolean {
    return false;
  }
}
