import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/api-response.model';
import { AuthService } from './auth.service';

export interface LocationPayload {
  latitude: number;
  longitude: number;
  accuracy_meters?: number | null;
}

export interface LocationCaptureResult {
  granted: boolean;
  latitude?: number;
  longitude?: number;
  accuracy_meters?: number | null;
  reason?: 'denied' | 'timeout' | 'unavailable' | 'unsupported';
  message?: string;
}

@Injectable({
  providedIn: 'root'
})
export class LocationService {
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private apiUrl = `${environment.apiUrl}/auth/location`;

  /**
   * Requests device GPS / browser Geolocation cross-platform (Web + Android Capacitor APK).
   */
  async captureLocation(options: { timeoutMs?: number; highAccuracy?: boolean } = {}): Promise<LocationCaptureResult> {
    const timeoutMs = options.timeoutMs ?? 10000;
    const highAccuracy = options.highAccuracy ?? true;

    if (Capacitor.isNativePlatform()) {
      try {
        let perm = await Geolocation.checkPermissions();
        if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
          perm = await Geolocation.requestPermissions();
        }
        if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
          return {
            granted: false,
            reason: 'denied',
            message: 'Location permission was blocked on this phone. Turn on Location for Watchdog in your phone Settings and try again.'
          };
        }

        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: highAccuracy,
          timeout: timeoutMs,
          maximumAge: 60000
        });

        return {
          granted: true,
          latitude: Number(pos.coords.latitude.toFixed(7)),
          longitude: Number(pos.coords.longitude.toFixed(7)),
          accuracy_meters: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null
        };
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (msg.includes('denied') || msg.includes('permission')) {
          return {
            granted: false,
            reason: 'denied',
            message: 'Location permission was denied. Allow Location for Watchdog in your phone Settings and try again.'
          };
        }
        if (msg.includes('timeout')) {
          return {
            granted: false,
            reason: 'timeout',
            message: 'Taking too long to get your GPS signal. Turn on phone Location/GPS and try again.'
          };
        }
        return {
          granted: false,
          reason: 'unavailable',
          message: 'Could not read your device location right now. Make sure GPS/Location is turned on.'
        };
      }
    }

    // Standard Web Browser Geolocation API
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return {
        granted: false,
        reason: 'unsupported',
        message: 'This browser does not support location access.'
      };
    }

    return new Promise<LocationCaptureResult>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            granted: true,
            latitude: Number(pos.coords.latitude.toFixed(7)),
            longitude: Number(pos.coords.longitude.toFixed(7)),
            accuracy_meters: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null
          });
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            resolve({
              granted: false,
              reason: 'denied',
              message: 'Location permission is blocked in your browser. Click the site settings/lock icon beside the address bar, allow Location, and try again.'
            });
          } else if (err.code === err.TIMEOUT) {
            resolve({
              granted: false,
              reason: 'timeout',
              message: 'Location lookup timed out. Make sure Location Services are turned on and try again.'
            });
          } else {
            resolve({
              granted: false,
              reason: 'unavailable',
              message: 'Could not determine your location right now. Check your network or GPS and try again.'
            });
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          timeout: timeoutMs,
          maximumAge: 60000
        }
      );
    });
  }

  /**
   * Sends a user location check (granted or denied) to the backend and syncs the local user signal.
   */
  async saveUserLocation(payload: {
    permission_status: 'granted' | 'denied';
    event_type: string;
    deal_id?: string | null;
    location?: LocationPayload | null;
  }): Promise<any> {
    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<any>>(this.apiUrl, payload)
      );
      const data = res?.data;
      if (data?.recorded) {
        this.authService.patchCurrentUser({
          location_permission_status: data.permission_status,
          ...(data.location_label !== undefined ? { last_location_label: data.location_label } : {}),
          ...(data.recorded_at ? { last_location_at: data.recorded_at } : {})
        });
      }
      return data;
    } catch {
      if (payload.permission_status === 'denied') {
        this.authService.patchCurrentUser({ location_permission_status: 'denied' });
      }
      return null;
    }
  }

  /**
   * Optional soft location capture for user deal milestones (accept, payment, delivery).
   * NEVER blocks the user if they deny permission, time out, or already opted out.
   */
  async captureOptionalMilestoneLocation(): Promise<
    ({ permission_status: 'granted' } & LocationPayload) | { permission_status: 'denied' } | null
  > {
    const currentStatus = this.authService.currentUser()?.location_permission_status;
    if (currentStatus === 'denied') {
      return null;
    }

    const res = await this.captureLocation({ timeoutMs: 4200, highAccuracy: false });
    if (res.granted && res.latitude !== undefined && res.longitude !== undefined) {
      return {
        permission_status: 'granted',
        latitude: res.latitude,
        longitude: res.longitude,
        accuracy_meters: res.accuracy_meters ?? null
      };
    }

    if (res.reason === 'denied') {
      this.authService.patchCurrentUser({ location_permission_status: 'denied' });
      return { permission_status: 'denied' };
    }

    return null;
  }

  googleMapsUrl(lat?: number | string | null, lon?: number | string | null): string | null {
    if (lat === null || lat === undefined || lon === null || lon === undefined) return null;
    const nLat = Number(lat);
    const nLon = Number(lon);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLon)) return null;
    return `https://www.google.com/maps?q=${nLat},${nLon}`;
  }

  formatEventLabel(eventType?: string | null): string {
    const map: Record<string, string> = {
      user_login: 'Signed in',
      profile_enable: 'Enabled in Profile',
      deal_accept: 'Signed deal',
      payment_recorded: 'Uploaded payment proof',
      payment_confirmed: 'Confirmed payment',
      delivery_recorded: 'Marked delivered',
      delivery_confirmed: 'Confirmed delivery',
      admin_login: 'Admin sign-in'
    };
    return (eventType && map[eventType]) || eventType || 'Activity';
  }
}
