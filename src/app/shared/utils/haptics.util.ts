import { Capacitor } from '@capacitor/core';

/**
 * Visceral Tactile Feedback Utility
 * Uses Capacitor Native Haptics on iOS / Android, and falls back to Web Vibration API on mobile browsers.
 */
export function triggerHapticFeedback(type: 'selection' | 'success' | 'warning' | 'heavy' = 'selection'): void {
  try {
    const haptics = (Capacitor as any)?.Plugins?.Haptics || (typeof window !== 'undefined' ? (window as any)?.Capacitor?.Plugins?.Haptics : null);
    if (haptics) {
      if (type === 'success') {
        if (haptics.notification) {
          haptics.notification({ type: 'SUCCESS' });
        } else if (haptics.impact) {
          haptics.impact({ style: 'MEDIUM' });
        }
      } else if (type === 'warning') {
        if (haptics.notification) {
          haptics.notification({ type: 'WARNING' });
        } else if (haptics.impact) {
          haptics.impact({ style: 'HEAVY' });
        }
      } else if (type === 'heavy') {
        if (haptics.impact) {
          haptics.impact({ style: 'HEAVY' });
        }
      } else {
        if (haptics.selectionStart) {
          haptics.selectionStart();
        } else if (haptics.impact) {
          haptics.impact({ style: 'LIGHT' });
        }
      }
      return;
    }

    // Web vibration fallback for Android Chrome & mobile browsers
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      if (type === 'success') {
        navigator.vibrate([24, 48, 24]);
      } else if (type === 'warning') {
        navigator.vibrate([40, 80, 40]);
      } else if (type === 'heavy') {
        navigator.vibrate(50);
      } else {
        navigator.vibrate(18);
      }
    }
  } catch {
    // Fail silently on non-haptic devices / desktop browsers
  }
}
