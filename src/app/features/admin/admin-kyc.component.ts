import { Component, inject, OnInit, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { AuthService } from '../../core/services/auth.service';
import { VerificationService } from '../../core/services/verification.service';
import { NotificationService } from '../../core/services/notification.service';

@Component({
  selector: 'app-admin-kyc',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="dw-page-shell dw-narrow">
      <header class="dw-page-header">
        <div>
          <h1 class="dw-page-title">KYC Review Queue</h1>
          <p class="dw-page-subtitle">Review uploaded Government IDs, verify against face &amp; bank name checks, and approve or reject in one click.</p>
        </div>
        <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="loadQueue()" [disabled]="loading()">
          {{ loading() ? 'Refreshing...' : 'Refresh' }}
        </button>
      </header>

      @if (!authService.currentUser()?.is_platform_admin) {
        <section class="dw-card dw-card-padded">
          <h2 class="dw-card-title">Compliance admin access required</h2>
          <p class="text-sm text-secondary mt-2 mb-4">
            This review queue is restricted to designated Watchdog compliance reviewers. Configure <code>KYC_ADMIN_PHONES</code> or set <code>is_platform_admin = 1</code> for authorized admin accounts.
          </p>
          <a routerLink="/dashboard" class="dw-btn dw-btn-primary">&larr; Return to Dashboard</a>
        </section>
      } @else {
        <!-- Filter Tabs -->
        <div class="dw-tabs mb-4" role="tablist">
          <button type="button" class="dw-tab-btn" [class.active]="activeFilter() === 'pending'" (click)="setFilter('pending')">
            Pending ({{ counts().pending }})
          </button>
          <button type="button" class="dw-tab-btn" [class.active]="activeFilter() === 'verified'" (click)="setFilter('verified')">
            Approved ({{ counts().verified }})
          </button>
          <button type="button" class="dw-tab-btn" [class.active]="activeFilter() === 'rejected'" (click)="setFilter('rejected')">
            Rejected ({{ counts().rejected }})
          </button>
          <button type="button" class="dw-tab-btn" [class.active]="activeFilter() === 'all'" (click)="setFilter('all')">
            All
          </button>
        </div>

        @if (error()) {
          <div class="alert alert-danger mb-4">{{ error() }}</div>
        }

        @if (loading() && items().length === 0) {
          <div class="dw-card dw-card-padded text-center text-secondary">Loading submissions...</div>
        } @else if (items().length === 0) {
          <div class="dw-card dw-card-padded text-center">
            <strong>No {{ activeFilter() === 'all' ? '' : activeFilter() }} Government ID submissions</strong>
            <p class="text-sm text-muted mt-1 mb-0">New Seller &amp; Service Provider IDs will appear here automatically.</p>
          </div>
        } @else {
          <div class="kyc-list">
            @for (item of items(); track item.user_id) {
              <article class="dw-card dw-card-padded kyc-item">
                <div class="kyc-top">
                  <div>
                    <div class="kyc-name-row">
                      <strong>{{ item.full_name }}</strong>
                      <span class="dw-badge" [ngClass]="badgeClass(item.id_status)">
                        {{ item.id_status | uppercase }}
                      </span>
                    </div>
                    <div class="text-xs text-muted font-mono mt-1">
                      {{ item.phone }} @if (item.business_name) { &middot; {{ item.business_name }} }
                    </div>
                  </div>
                  <span class="text-xs text-muted">{{ item.submitted_at | date:'medium' }}</span>
                </div>

                <div class="kyc-meta-grid">
                  <div class="kyc-meta-pill">
                    <span class="meta-k">Document</span>
                    <strong class="font-mono">{{ (item.id_type || 'ID') | uppercase }} &middot; {{ item.id_number }}</strong>
                  </div>
                  <div class="kyc-meta-pill">
                    <span class="meta-k">3D Face Check</span>
                    <strong>{{ item.is_biometric_verified ? '✓ Passed (' + (item.biometric_confidence || 95) + '%)' : 'Not completed' }}</strong>
                  </div>
                  <div class="kyc-meta-pill">
                    <span class="meta-k">CBN Bank Anchor</span>
                    @if (item.is_bank_verified) {
                      <strong>✓ {{ item.verified_account_name }} ({{ item.bank_name }})</strong>
                    } @else {
                      <span class="text-muted">Not anchored</span>
                    }
                  </div>
                </div>

                @if (item.id_review_notes) {
                  <div class="kyc-notes-box">
                    <strong>Review notes:</strong> {{ item.id_review_notes }}
                  </div>
                }

                <div class="kyc-actions">
                  <button
                    type="button"
                    class="dw-btn dw-btn-sm dw-btn-secondary"
                    (click)="openDocumentPreview(item)"
                    [disabled]="loadingDocFor() === item.user_id"
                  >
                    {{ loadingDocFor() === item.user_id ? 'Opening...' : 'View Private ID Scan' }}
                  </button>

                  @if (item.id_status !== 'verified') {
                    <button
                      type="button"
                      class="dw-btn dw-btn-sm dw-btn-primary"
                      (click)="approveItem(item)"
                      [disabled]="processingUserId() === item.user_id"
                    >
                      {{ processingUserId() === item.user_id ? 'Approving...' : '✓ Approve ID' }}
                    </button>
                  }

                  @if (item.id_status !== 'rejected') {
                    <button
                      type="button"
                      class="dw-btn dw-btn-sm dw-btn-ghost text-rose"
                      (click)="openRejectModal(item)"
                      [disabled]="processingUserId() === item.user_id"
                    >
                      Reject
                    </button>
                  }
                </div>
              </article>
            }
          </div>
        }
      }

      <!-- Private ID Document Preview Modal -->
      @if (previewItem()) {
        <div class="modal-backdrop" (click)="closeDocumentPreview()" role="dialog" aria-modal="true" aria-label="Government ID Preview">
          <div class="modal-dialog modal-lg" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div>
                <h3 class="modal-title">{{ previewItem()!.full_name }}</h3>
                <p class="modal-subtitle font-mono">
                  {{ (previewItem()!.id_type || 'ID') | uppercase }} &middot; {{ previewItem()!.id_number }}
                </p>
              </div>
              <button type="button" class="modal-close" (click)="closeDocumentPreview()" aria-label="Close">&times;</button>
            </div>
            <div class="modal-body text-center">
              @if (previewIsPdf() && previewSafeUrl()) {
                <iframe [src]="previewSafeUrl()!" class="kyc-doc-pdf" title="Government ID PDF"></iframe>
              } @else if (previewRawUrl()) {
                <img [src]="previewRawUrl()!" alt="Uploaded Government ID" class="kyc-doc-img" />
              }
            </div>
            <div class="modal-footer">
              <button type="button" class="dw-btn dw-btn-secondary" (click)="closeDocumentPreview()">Close</button>
              @if (previewItem()!.id_status !== 'rejected') {
                <button type="button" class="dw-btn dw-btn-ghost text-rose" (click)="openRejectFromPreview()">Reject</button>
              }
              @if (previewItem()!.id_status !== 'verified') {
                <button type="button" class="dw-btn dw-btn-primary" (click)="approveFromPreview()" [disabled]="processingUserId() !== null">
                  ✓ Approve ID
                </button>
              }
            </div>
          </div>
        </div>
      }

      <!-- Reject Reason Modal -->
      @if (rejectTarget()) {
        <div class="modal-backdrop" (click)="closeRejectModal()" role="dialog" aria-modal="true" aria-label="Reject Government ID">
          <div class="modal-dialog" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div>
                <h3 class="modal-title">Reject Government ID</h3>
                <p class="modal-subtitle">Tell {{ rejectTarget()!.full_name }} what needs to be fixed so they can re-upload.</p>
              </div>
              <button type="button" class="modal-close" (click)="closeRejectModal()" aria-label="Close">&times;</button>
            </div>
            <div class="modal-body">
              <div class="dw-form-group mb-0">
                <label class="dw-label" for="rejectReason">Rejection reason *</label>
                <textarea
                  id="rejectReason"
                  rows="3"
                  class="dw-textarea"
                  placeholder="e.g. Photo is blurry or cropped — please upload a clear image showing your full name and ID number."
                  [ngModel]="rejectReason()"
                  (ngModelChange)="rejectReason.set($event)"
                ></textarea>
              </div>
            </div>
            <div class="modal-footer">
              <button type="button" class="dw-btn dw-btn-secondary" (click)="closeRejectModal()">Cancel</button>
              <button
                type="button"
                class="dw-btn dw-btn-danger"
                [disabled]="rejectReason().trim().length < 5 || processingUserId() !== null"
                (click)="confirmReject()"
              >
                Confirm rejection
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .kyc-list { display: flex; flex-direction: column; gap: 14px; }
    .kyc-item { display: flex; flex-direction: column; gap: 12px; }
    .kyc-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .kyc-name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .kyc-meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px; }
    .kyc-meta-pill { background: #f8f7fc; border: 1px solid #e7e3f3; border-radius: 10px; padding: 9px 11px; display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; }
    .meta-k { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; }
    .kyc-notes-box { background: #fff7ed; border: 1px solid #fed7aa; border-radius: 10px; padding: 9px 12px; font-size: 12.5px; color: #9a3412; }
    .kyc-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 4px; border-top: 1px solid #f1f5f9; }
    .kyc-doc-img { max-width: 100%; max-height: 60vh; border-radius: 10px; border: 1px solid #e2e8f0; object-fit: contain; }
    .kyc-doc-pdf { width: 100%; height: 60vh; border: 1px solid #e2e8f0; border-radius: 10px; }
  `]
})
export class AdminKycComponent implements OnInit, OnDestroy {
  authService = inject(AuthService);
  private verificationService = inject(VerificationService);
  private notificationService = inject(NotificationService);
  private sanitizer = inject(DomSanitizer);

  activeFilter = signal<'pending' | 'verified' | 'rejected' | 'all'>('pending');
  loading = signal(false);
  error = signal<string | null>(null);
  counts = signal({ pending: 0, verified: 0, rejected: 0 });
  items = signal<any[]>([]);

  processingUserId = signal<string | null>(null);
  loadingDocFor = signal<string | null>(null);

  previewItem = signal<any | null>(null);
  previewRawUrl = signal<string | null>(null);
  previewSafeUrl = signal<SafeResourceUrl | null>(null);
  previewIsPdf = signal(false);

  rejectTarget = signal<any | null>(null);
  rejectReason = signal('');

  ngOnInit(): void {
    if (this.authService.currentUser()?.is_platform_admin) {
      this.loadQueue();
    }
  }

  ngOnDestroy(): void {
    this.revokePreviewUrl();
  }

  setFilter(filter: 'pending' | 'verified' | 'rejected' | 'all'): void {
    this.activeFilter.set(filter);
    this.loadQueue();
  }

  loadQueue(): void {
    this.loading.set(true);
    this.error.set(null);
    this.verificationService.getAdminKycQueue(this.activeFilter()).subscribe({
      next: (data) => {
        this.counts.set(data.counts);
        this.items.set(data.items);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err.error?.error?.message || err.message || 'Could not load KYC queue.');
      }
    });
  }

  badgeClass(status: string): string {
    if (status === 'verified') return 'dw-badge-success';
    if (status === 'rejected') return 'dw-badge-danger';
    return 'dw-badge-warning';
  }

  openDocumentPreview(item: any): void {
    this.loadingDocFor.set(item.user_id);
    this.verificationService.getAdminKycDocumentBlob(item.user_id).subscribe({
      next: (blob) => {
        this.loadingDocFor.set(null);
        this.revokePreviewUrl();
        const objectUrl = URL.createObjectURL(blob);
        const isPdf = blob.type === 'application/pdf';
        this.previewIsPdf.set(isPdf);
        this.previewRawUrl.set(objectUrl);
        this.previewSafeUrl.set(isPdf ? this.sanitizer.bypassSecurityTrustResourceUrl(objectUrl) : null);
        this.previewItem.set(item);
      },
      error: (err) => {
        this.loadingDocFor.set(null);
        this.notificationService.showError(err.error?.error?.message || 'Could not load private ID document.');
      }
    });
  }

  closeDocumentPreview(): void {
    this.previewItem.set(null);
    this.revokePreviewUrl();
  }

  private revokePreviewUrl(): void {
    const raw = this.previewRawUrl();
    if (raw) {
      URL.revokeObjectURL(raw);
      this.previewRawUrl.set(null);
      this.previewSafeUrl.set(null);
    }
  }

  approveItem(item: any): void {
    this.processingUserId.set(item.user_id);
    this.verificationService.submitAdminKycDecision(item.user_id, 'approve', 'Verified by compliance review').subscribe({
      next: () => {
        this.processingUserId.set(null);
        this.notificationService.showSuccess(`${item.full_name} approved and verified across Watchdog.`);
        this.closeDocumentPreview();
        this.loadQueue();
      },
      error: (err) => {
        this.processingUserId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Approval failed');
      }
    });
  }

  approveFromPreview(): void {
    const item = this.previewItem();
    if (item) this.approveItem(item);
  }

  openRejectModal(item: any): void {
    this.rejectTarget.set(item);
    this.rejectReason.set('');
  }

  openRejectFromPreview(): void {
    const item = this.previewItem();
    this.closeDocumentPreview();
    if (item) this.openRejectModal(item);
  }

  closeRejectModal(): void {
    this.rejectTarget.set(null);
    this.rejectReason.set('');
  }

  confirmReject(): void {
    const target = this.rejectTarget();
    const reason = this.rejectReason().trim();
    if (!target || reason.length < 5) return;

    this.processingUserId.set(target.user_id);
    this.verificationService.submitAdminKycDecision(target.user_id, 'reject', reason).subscribe({
      next: () => {
        this.processingUserId.set(null);
        this.closeRejectModal();
        this.notificationService.showInfo(`Submission for ${target.full_name} marked rejected with feedback.`);
        this.loadQueue();
      },
      error: (err) => {
        this.processingUserId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Rejection failed');
      }
    });
  }
}
