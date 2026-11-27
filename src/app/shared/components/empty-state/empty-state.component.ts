import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'dw-empty-state',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="dw-empty-box">
      <div class="dw-empty-illustration" aria-hidden="true">
        <svg width="72" height="72" viewBox="0 0 72 72" fill="none">
          <rect x="10" y="12" width="38" height="48" rx="6" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5" fill="var(--bg-elevated)"/>
          <line x1="18" y1="24" x2="36" y2="24" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.5" stroke-linecap="round"/>
          <line x1="18" y1="32" x2="40" y2="32" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5" stroke-linecap="round"/>
          <line x1="18" y1="40" x2="32" y2="40" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5" stroke-linecap="round"/>
          <path d="M48 31L59 35.5V44C59 51.2 54.3 57.5 48 60C41.7 57.5 37 51.2 37 44V35.5L48 31Z" fill="var(--bg-surface)" stroke="var(--watchdog-cerulean, #40A8D8)" stroke-width="1.75" stroke-linejoin="round"/>
          <path d="M44 45.5L46.8 48.3L52.5 42.5" stroke="var(--watchdog-cerulean, #40A8D8)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>
      <h3 class="dw-empty-title">{{ title }}</h3>
      <p class="dw-empty-desc">{{ description }}</p>
      <div class="dw-empty-actions">
        @if (actionLabel && actionRoute) {
          <a [routerLink]="actionRoute" class="dw-btn dw-btn-primary">
            {{ actionLabel }}
          </a>
        } @else if (actionLabel) {
          <button type="button" class="dw-btn dw-btn-primary" (click)="actionClick.emit()">
            {{ actionLabel }}
          </button>
        }
        @if (secondaryActionLabel && secondaryActionRoute) {
          <a [routerLink]="secondaryActionRoute" class="dw-btn dw-btn-secondary">
            {{ secondaryActionLabel }}
          </a>
        } @else if (secondaryActionLabel) {
          <button type="button" class="dw-btn dw-btn-secondary" (click)="secondaryActionClick.emit()">
            {{ secondaryActionLabel }}
          </button>
        }
      </div>
    </div>
  `,
  styles: [`
    .dw-empty-box {
      padding: 60px 24px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
    }
    .dw-empty-illustration {
      width: 76px;
      height: 76px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-primary);
      margin-bottom: 6px;
    }
    .dw-empty-title {
      font-family: var(--font-heading);
      font-size: 1.15rem;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--text-primary);
      margin: 0;
    }
    .dw-empty-desc {
      font-size: 0.84375rem;
      color: var(--text-secondary);
      max-width: 400px;
      margin: 0 0 14px;
      line-height: 1.55;
    }
    .dw-empty-actions {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      flex-wrap: wrap;
    }
  `]
})
export class EmptyStateComponent {
  @Input() title: string = 'No agreements found';
  @Input() description: string = 'There are no records matching your current view.';
  @Input() actionLabel?: string;
  @Input() actionRoute?: string;
  @Input() secondaryActionLabel?: string;
  @Input() secondaryActionRoute?: string;
  @Output() actionClick = new EventEmitter<void>();
  @Output() secondaryActionClick = new EventEmitter<void>();
}
