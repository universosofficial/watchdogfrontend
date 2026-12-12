import { Component, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { DealService } from '../../../core/services/deal.service';
import { AuthService } from '../../../core/services/auth.service';
import { NotificationService } from '../../../core/services/notification.service';
import { DealType } from '../../../core/models/deal.model';

export interface PrePaymentPhoto {
  file: File;
  previewUrl: string | null;
  name: string;
  isImage: boolean;
}

@Component({
  selector: 'app-deal-create',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './deal-create.component.html',
  styleUrls: ['./deal-create.component.css']
})
export class DealCreateComponent implements OnInit {
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private dealService = inject(DealService);
  authService = inject(AuthService);
  private router = inject(Router);
  private notificationService = inject(NotificationService);

  loading = signal(false);
  statusFeedback = signal<string>('Creating Protected Deal...');
  errorMessage = signal<string | null>(null);
  showDetailedFlawsAndSerial = signal(false);

  // Deal type flexibility: Product / Goods vs Service / Work
  dealType = signal<DealType>('product');

  // Quick-add terms helpers (never prefilled — user taps to build terms effortlessly or types freely)
  readonly productQuickTermClauses = [
    {
      label: 'Matches photos & condition',
      text: 'Item must match the agreed description and condition photos.'
    },
    {
      label: 'Inspect at handover',
      text: 'Buyer inspects the item upon handover before confirming completion.'
    },
    {
      label: 'Direct transfer (0% fee)',
      text: 'Payment is made directly via bank transfer with the receipt uploaded to Watchdog.'
    },
    {
      label: 'Installment payments allowed',
      text: 'Payment may be made in agreed installments, with each payment receipt logged on Watchdog.'
    },
    {
      label: 'Refund if item differs',
      text: 'If the delivered item differs from what was agreed, seller accepts return and refunds payment.'
    },
    {
      label: 'Original box & accessories',
      text: 'Includes original packaging and all agreed accessories.'
    },
    {
      label: 'On-time delivery',
      text: 'Seller delivers on or before the agreed delivery date.'
    }
  ];

  readonly serviceQuickTermClauses = [
    {
      label: 'Agreed scope & deliverables',
      text: 'Service provider will deliver the exact scope and deliverables described in this agreement.'
    },
    {
      label: 'Deposit & balance installments',
      text: 'Payment is made in agreed installments (e.g. deposit upfront, balance on completion), with every receipt logged on Watchdog.'
    },
    {
      label: 'Revisions before sign-off',
      text: 'Reasonable revisions to match the agreed brief are included before final sign-off.'
    },
    {
      label: 'Direct transfer (0% fee)',
      text: 'Payment is made directly between client and service provider with receipts uploaded to Watchdog.'
    },
    {
      label: 'Completed by due date',
      text: 'Service will be completed and handed over on or before the agreed completion date.'
    },
    {
      label: 'Rework or refund if undelivered',
      text: 'If the agreed service is not delivered as specified, provider will rework or refund the affected amount.'
    }
  ];

  quickTermClauses = computed(() =>
    this.dealType() === 'service' ? this.serviceQuickTermClauses : this.productQuickTermClauses
  );

  // Pre-Payment Condition & Photo Locking (Core USP)
  itemPhotos = signal<PrePaymentPhoto[]>([]);
  serialNumber = signal<string>('');
  disclosedFlaws = signal<string>('');
  selectedAccessories = signal<string[]>([]);
  availableAccessories = [
    'Original Packaging / Box',
    'Original Power Charger / Cable',
    'Official Purchase Receipt',
    'Manufacturer Warranty Slip',
    'Protective Sleeve / Cover',
    'Spare Keys / Components'
  ];

  // Dual Initiator Support: Seller initiating to Buyer, or Buyer initiating to Seller
  initiatorRole = signal<'seller' | 'buyer'>(this.authService.activePersona() || 'seller');

  currencies = [
    { code: 'NGN', symbol: '₦', name: 'Nigerian Naira' },
    { code: 'USD', symbol: '$', name: 'US Dollar' },
    { code: 'GBP', symbol: '£', name: 'British Pound' },
    { code: 'EUR', symbol: '€', name: 'Euro' },
    { code: 'KES', symbol: 'KSh', name: 'Kenyan Shilling' },
    { code: 'GHS', symbol: 'GH₵', name: 'Ghanaian Cedi' },
    { code: 'ZAR', symbol: 'R', name: 'South African Rand' }
  ];

  dealForm: FormGroup = this.fb.group({
    title: ['', [Validators.required, Validators.minLength(3)]],
    description: [''],
    counterparty_phone: ['', [Validators.required, Validators.pattern(/^[0-9\+\s\-]{7,18}$/)]],
    invited_email: [''],
    amount: ['', [Validators.required, Validators.min(0.01)]],
    currency: [this.authService.currentUser()?.default_currency || 'NGN', [Validators.required]],
    expected_end_date: [''],
    terms_text: ['', [Validators.required, Validators.minLength(10)]]
  });

  get f() {
    return this.dealForm.controls;
  }

  ngOnInit(): void {
    this.route.queryParams.subscribe(params => {
      if (params['role'] === 'buyer' || params['role'] === 'seller') {
        this.setInitiatorRole(params['role']);
      }
      if (params['type'] === 'service' || params['type'] === 'product') {
        this.dealType.set(params['type']);
      }
      if (params['partner']) {
        const partnerName = String(params['partner']).trim();
        this.dealForm.patchValue({
          title: `Deal with ${partnerName}`,
          description: `Protected trade agreement with ${partnerName}.`
        });
      }
    });
  }

  adjustAmount(delta: number): void {
    const current = Number(this.dealForm.get('amount')?.value) || 0;
    const step = this.dealForm.get('currency')?.value === 'NGN' ? 5000 : 10;
    const next = Math.max(0, current + (delta * step));
    this.dealForm.patchValue({ amount: next > 0 ? next : '' });
  }

  getCurrencySymbol(): string {
    const code = this.dealForm.get('currency')?.value || 'NGN';
    return this.currencies.find(c => c.code === code)?.symbol || '₦';
  }

  getAmountInputWidthCh(): number {
    const raw = this.dealForm.get('amount')?.value;
    const str = raw !== null && raw !== undefined && String(raw).length > 0 ? String(raw) : '0';
    return Math.min(9.5, Math.max(1.4, str.length + 0.45));
  }

  setDealType(type: DealType): void {
    if (this.dealType() === type) return;
    this.dealType.set(type);
    if (type === 'service') {
      this.showDetailedFlawsAndSerial.set(false);
    }
  }

  setInitiatorRole(role: 'seller' | 'buyer'): void {
    if (this.initiatorRole() === role) return;
    this.initiatorRole.set(role);

    if (this.authService.activePersona() !== role) {
      this.authService.switchPersona(role).subscribe({
        next: () => {},
        error: (e) => console.warn('Could not sync persona preference:', e)
      });
    }
  }

  toggleDetailedFlaws(): void {
    this.showDetailedFlawsAndSerial.update(v => !v);
  }

  isClauseSelected(clauseText: string): boolean {
    const current = String(this.dealForm.get('terms_text')?.value || '');
    return current.includes(clauseText);
  }

  toggleQuickClause(clauseText: string): void {
    const ctrl = this.dealForm.get('terms_text');
    if (!ctrl) return;
    const current = String(ctrl.value || '').trim();
    const lines = current ? current.split('\n').map(l => l.trim()).filter(Boolean) : [];

    const existingIdx = lines.findIndex(line => line.includes(clauseText));
    if (existingIdx >= 0) {
      lines.splice(existingIdx, 1);
    } else {
      lines.push(`• ${clauseText}`);
    }

    ctrl.setValue(lines.join('\n'));
    ctrl.markAsTouched();
    ctrl.updateValueAndValidity();
  }

  toggleAccessory(acc: string): void {
    this.selectedAccessories.update(list => {
      if (list.includes(acc)) {
        return list.filter(item => item !== acc);
      } else {
        return [...list, acc];
      }
    });
  }

  onPhotosSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const currentCount = this.itemPhotos().length;
    const remainingSlots = 8 - currentCount;
    if (remainingSlots <= 0) {
      this.notificationService.showError('Maximum 8 photos allowed per agreement baseline.');
      return;
    }

    const filesToAdd = Array.from(input.files).slice(0, remainingSlots);
    const newPhotos: PrePaymentPhoto[] = [];
    const allowDocs = this.dealType() === 'service';

    for (const file of filesToAdd) {
      const isImage = file.type.startsWith('image/');
      if (!isImage && !allowDocs) {
        continue;
      }
      const previewUrl = isImage ? URL.createObjectURL(file) : null;
      newPhotos.push({
        file,
        previewUrl,
        name: file.name,
        isImage
      });
    }

    this.itemPhotos.update(existing => [...existing, ...newPhotos]);
    input.value = '';
  }

  removePhoto(index: number): void {
    this.itemPhotos.update(list => {
      const updated = [...list];
      const removed = updated.splice(index, 1);
      if (removed[0]?.previewUrl) {
        URL.revokeObjectURL(removed[0].previewUrl);
      }
      return updated;
    });
  }

  onSubmit(): void {
    const isSeller = this.initiatorRole() === 'seller';

    if (this.dealForm.invalid) {
      this.dealForm.markAllAsTouched();
      return;
    }

    const val = this.dealForm.value;

    this.loading.set(true);
    this.statusFeedback.set('Creating deal...');
    this.errorMessage.set(null);

    // Build tamper-proof terms with locked condition / scope details
    let finalTerms = val.terms_text.trim();
    const isService = this.dealType() === 'service';
    const photosToUpload = (isService || isSeller) ? this.itemPhotos() : [];
    const serial = !isService ? this.serialNumber().trim() : '';
    const flaws = !isService ? this.disclosedFlaws().trim() : '';
    const accessories = !isService ? this.selectedAccessories() : [];

    if (serial) {
      finalTerms += `\n[VERIFIED SERIAL/IMEI/MODEL]: ${serial}`;
    }
    if (flaws) {
      finalTerms += `\n[DISCLOSED FLAWS / WEAR]: ${flaws}`;
    }
    if (accessories.length > 0) {
      finalTerms += `\n[INCLUDED ACCESSORIES]: ${accessories.join(', ')}`;
    }
    if (photosToUpload.length > 0) {
      finalTerms += isService
        ? `\n[PROJECT ATTACHMENTS]: ${photosToUpload.length} brief / reference file(s) sealed to contract ledger.`
        : `\n[PRE-PAYMENT EVIDENCE]: ${photosToUpload.length} item baseline photos sealed to contract ledger.`;
    }

    const payload = {
      title: val.title.trim(),
      description: val.description ? val.description.trim() : null,
      counterparty_phone: val.counterparty_phone.trim(),
      invited_phone: val.counterparty_phone.trim(),
      invited_email: val.invited_email ? val.invited_email.trim() : undefined,
      amount: Number(val.amount),
      currency: val.currency.toUpperCase(),
      expected_delivery_date: val.expected_end_date || undefined,
      terms_text: finalTerms,
      creator_role: this.initiatorRole(),
      deal_type: this.dealType()
    };

    this.dealService.createDeal(payload).subscribe({
      next: (created) => {
        const recipient = isSeller
          ? (isService ? 'Client' : 'Buyer')
          : (isService ? 'Service provider' : 'Seller');

        if (photosToUpload.length === 0) {
          this.loading.set(false);
          this.notificationService.showSuccess(`Deal created! Share the link with the ${recipient.toLowerCase()}. Ref: ${created.reference_no}`);
          this.router.navigate(['/deals', created.id], { queryParams: { share: 'true' } });
          return;
        }

        this.statusFeedback.set(`Uploading ${photosToUpload.length} file(s)...`);

        // Upload baseline photos / service briefs sequentially/in-parallel to evidence ledger
        const uploadObservables = photosToUpload.map((p, idx) => {
          const fd = new FormData();
          fd.append('file', p.file, p.name);
          fd.append('notes', isService ? `Project Brief / Sample #${idx + 1} (${p.name})` : `Pre-Payment Baseline Proof #${idx + 1} (${p.name})`);
          return this.dealService.uploadEvidence(created.id, fd).pipe(
            catchError(err => {
              console.warn(`Failed uploading evidence file ${p.name}:`, err);
              return of(null);
            })
          );
        });

        forkJoin(uploadObservables).subscribe({
          next: () => {
            this.loading.set(false);
            this.notificationService.showSuccess(
              `Deal created with ${photosToUpload.length} locked photos & dispatched to ${recipient}! Ref: ${created.reference_no}`
            );
            this.router.navigate(['/deals', created.id], { queryParams: { share: 'true' } });
          },
          error: () => {
            this.loading.set(false);
            this.router.navigate(['/deals', created.id], { queryParams: { share: 'true' } });
          }
        });
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMessage.set(
          err.error?.error?.message || 
          err.error?.message || 
          'Failed to create transaction agreement. Please verify details.'
        );
      }
    });
  }
}
