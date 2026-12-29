import { Component, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { VerificationService } from '../../core/services/verification.service';
import { ThemeService } from '../../core/services/theme.service';
import { NotificationService } from '../../core/services/notification.service';
import { LocationService } from '../../core/services/location.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterLink],
  templateUrl: './profile.component.html',
  styleUrls: ['./profile.component.css']
})
export class ProfileComponent implements OnInit {
  private fb = inject(FormBuilder);
  authService = inject(AuthService);
  verificationService = inject(VerificationService);
  themeService = inject(ThemeService);
  private notificationService = inject(NotificationService);
  private locationService = inject(LocationService);

  saving = signal(false);
  uploadingAvatar = signal(false);
  exportingData = signal(false);
  updatingLocation = signal(false);
  withdrawingConsent = signal<'biometric_liveness' | 'government_id' | 'device_location' | null>(null);
  confirmWithdrawType = signal<'biometric_liveness' | 'government_id' | 'device_location' | null>(null);
  showDeactivateModal = signal(false);
  deactivatePassword = signal('');
  deactivating = signal(false);
  deactivateError = signal<string | null>(null);
  profileForm: FormGroup = this.fb.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    email: ['', [Validators.email]],
    phone: ['', [Validators.required]],
    default_currency: ['USD', [Validators.required]],
    business_name: [''],
    address: ['']
  });

  currencies = [
    { code: 'NGN', symbol: '₦', name: 'Nigerian Naira' },
    { code: 'USD', symbol: '$', name: 'US Dollar' },
    { code: 'GBP', symbol: '£', name: 'British Pound' },
    { code: 'EUR', symbol: '€', name: 'Euro' },
    { code: 'KES', symbol: 'KSh', name: 'Kenyan Shilling' },
    { code: 'GHS', symbol: 'GH₵', name: 'Ghanaian Cedi' },
    { code: 'ZAR', symbol: 'R', name: 'South African Rand' }
  ];

  ngOnInit(): void {
    this.populateForm();
  }

  getDisplayEmail(email?: string | null): string {
    if (!email || /@phone\.digitalwatchdog\.ng$/i.test(email.trim())) return '';
    return email.trim();
  }

  populateForm(): void {
    const user = this.authService.currentUser();
    const biz = this.authService.activeBusiness();

    if (user) {
      this.profileForm.patchValue({
        full_name: user.full_name || '',
        email: this.getDisplayEmail(user.email),
        phone: user.phone || '',
        default_currency: user.default_currency || 'USD',
        business_name: biz?.name || '',
        address: biz?.address || ''
      });
    }
  }

  onSaveProfile(): void {
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      this.notificationService.showError('Please check the required profile fields.');
      return;
    }

    this.saving.set(true);
    const val = this.profileForm.value;

    this.authService.updateProfile({
      full_name: val.full_name,
      email: val.email,
      phone: val.phone,
      default_currency: val.default_currency,
      business_name: val.business_name,
      address: val.address
    }).subscribe({
      next: () => {
        this.saving.set(false);
      },
      error: (err) => {
        this.saving.set(false);
        this.notificationService.showError(err.message || 'Failed saving profile');
      }
    });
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

  onAvatarSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    if (file.size > 5 * 1024 * 1024) {
      this.notificationService.showError('Image must be under 5MB.');
      input.value = '';
      return;
    }

    if (!file.type.startsWith('image/')) {
      this.notificationService.showError('Please upload a valid image file (JPG, PNG, or WebP).');
      input.value = '';
      return;
    }

    this.uploadingAvatar.set(true);
    this.authService.uploadAvatar(file).subscribe({
      next: () => {
        this.uploadingAvatar.set(false);
        input.value = '';
      },
      error: (err) => {
        this.uploadingAvatar.set(false);
        input.value = '';
        this.notificationService.showError(err.message || 'Could not upload your photo. Please try again.');
      }
    });
  }

  onRemoveAvatar(): void {
    if (!this.authService.currentUser()?.avatar_url) return;
    this.uploadingAvatar.set(true);
    this.authService.removeAvatar().subscribe({
      next: () => {
        this.uploadingAvatar.set(false);
      },
      error: (err) => {
        this.uploadingAvatar.set(false);
        this.notificationService.showError(err.message || 'Failed removing photo');
      }
    });
  }

  onExportMyData(): void {
    if (this.exportingData()) return;
    this.exportingData.set(true);
    this.authService.exportUserData().subscribe({
      next: (data) => {
        this.exportingData.set(false);
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `WATCHDOG-MY-DATA-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        this.notificationService.showSuccess('Your account data file has been downloaded.');
      },
      error: (err) => {
        this.exportingData.set(false);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Could not download your data right now.');
      }
    });
  }

  openWithdrawModal(type: 'biometric_liveness' | 'government_id' | 'device_location'): void {
    this.confirmWithdrawType.set(type);
  }

  async onEnableLocationFromProfile(): Promise<void> {
    if (this.updatingLocation()) return;
    this.updatingLocation.set(true);
    const res = await this.locationService.captureLocation({ timeoutMs: 10000, highAccuracy: false });
    if (res.granted && res.latitude !== undefined && res.longitude !== undefined) {
      const saved = await this.locationService.saveUserLocation({
        permission_status: 'granted',
        event_type: 'profile_enable',
        location: {
          latitude: res.latitude,
          longitude: res.longitude,
          accuracy_meters: res.accuracy_meters ?? null
        }
      });
      this.updatingLocation.set(false);
      const area = saved?.location_label ? ` (${saved.location_label})` : '';
      this.notificationService.showSuccess(`Device location turned on${area}.`);
    } else {
      this.updatingLocation.set(false);
      this.notificationService.showInfo(res.message || 'Location access is off — you can still use Watchdog normally.');
    }
  }

  closeWithdrawModal(): void {
    this.confirmWithdrawType.set(null);
  }

  confirmWithdrawConsent(): void {
    const type = this.confirmWithdrawType();
    if (!type || this.withdrawingConsent()) return;
    this.withdrawingConsent.set(type);
    this.authService.withdrawConsent(type).subscribe({
      next: (res) => {
        this.withdrawingConsent.set(null);
        this.confirmWithdrawType.set(null);
        this.verificationService.fetchStatus().subscribe({ error: () => {} });
        this.authService.getMe().subscribe({ error: () => {} });
        this.notificationService.showSuccess(res.message || 'Your verification details have been removed.');
      },
      error: (err) => {
        this.withdrawingConsent.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Could not remove your details right now.');
      }
    });
  }

  openDeactivateModal(): void {
    this.deactivatePassword.set('');
    this.deactivateError.set(null);
    this.showDeactivateModal.set(true);
  }

  closeDeactivateModal(): void {
    this.showDeactivateModal.set(false);
    this.deactivatePassword.set('');
    this.deactivateError.set(null);
  }

  confirmDeactivateAccount(): void {
    const pw = this.deactivatePassword().trim();
    if (!pw) {
      this.deactivateError.set('Enter your current password to confirm.');
      return;
    }
    this.deactivating.set(true);
    this.deactivateError.set(null);
    this.authService.deleteAccount(pw).subscribe({
      next: () => {
        this.deactivating.set(false);
        this.closeDeactivateModal();
        this.notificationService.showInfo('Your account has been turned off and your ID details have been deleted.');
      },
      error: (err) => {
        this.deactivating.set(false);
        this.deactivateError.set(err.error?.error?.message || err.message || 'Could not deactivate account.');
      }
    });
  }
}
