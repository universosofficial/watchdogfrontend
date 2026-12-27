import { Component, inject, OnInit, OnDestroy, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { AdminService } from '../../core/services/admin.service';
import { NotificationService } from '../../core/services/notification.service';

type AdminTab = 'overview' | 'reviews' | 'users' | 'warnings' | 'deals' | 'team';

@Component({
  selector: 'app-admin-portal',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="dw-page-shell admin-shell">
      <header class="dw-page-header">
        <div>
          <h1 class="dw-page-title">Admin Portal</h1>
          <p class="dw-page-subtitle">
            Review user info before verification, act on AI safety warnings, and warn, restrict, or block accounts.
          </p>
        </div>
        <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="refreshCurrentTab()" [disabled]="loading()">
          {{ loading() ? 'Refreshing...' : 'Refresh' }}
        </button>
      </header>

      @if (!adminAuth.currentAdmin()) {
        <section class="dw-card dw-card-padded">
          <h2 class="dw-card-title">Admin sign-in required</h2>
          <p class="text-sm text-secondary mt-2 mb-4">
            Please sign in through the Watchdog Admin Console login page.
          </p>
          <a routerLink="/admin/login" class="dw-btn dw-btn-primary">Go to Admin Sign-In &rarr;</a>
        </section>
      } @else {
        <!-- Primary Admin Tabs -->
        <nav class="dw-tabs admin-tabs mb-4" role="tablist" aria-label="Admin sections">
          <button type="button" class="dw-tab-btn" [class.active]="activeTab() === 'overview'" (click)="setTab('overview')">
            Overview
          </button>
          <button type="button" class="dw-tab-btn" [class.active]="activeTab() === 'reviews'" (click)="setTab('reviews')">
            Review Users
            @if ((overview()?.users?.pending_review || 0) > 0) {
              <span class="tab-pill warn">{{ overview()!.users.pending_review }}</span>
            }
          </button>
          <button type="button" class="dw-tab-btn" [class.active]="activeTab() === 'users'" (click)="setTab('users')">
            Users &amp; Controls
          </button>
          <button type="button" class="dw-tab-btn" [class.active]="activeTab() === 'warnings'" (click)="setTab('warnings')">
            AI Warnings
            @if ((overview()?.warnings?.active || 0) > 0) {
              <span class="tab-pill danger">{{ overview()!.warnings.active }}</span>
            }
          </button>
          <button type="button" class="dw-tab-btn" [class.active]="activeTab() === 'deals'" (click)="setTab('deals')">
            Deals &amp; Logs
          </button>
          <button type="button" class="dw-tab-btn" [class.active]="activeTab() === 'team'" (click)="setTab('team')">
            Admin Access
          </button>
        </nav>

        @if (error()) {
          <div class="alert alert-danger mb-4">{{ error() }}</div>
        }

        <!-- ==================== TAB 1: OVERVIEW ==================== -->
        @if (activeTab() === 'overview') {
          <div class="admin-kpi-grid mb-4">
            <button type="button" class="dw-card admin-kpi-card" (click)="setTab('reviews')">
              <span class="kpi-label">Waiting for Review</span>
              <strong class="kpi-value text-amber">{{ overview()?.users?.pending_review ?? 0 }}</strong>
              <span class="kpi-sub">Check user info before approving</span>
            </button>
            <button type="button" class="dw-card admin-kpi-card" (click)="setTab('warnings')">
              <span class="kpi-label">Active AI Warnings</span>
              <strong class="kpi-value text-rose">{{ overview()?.warnings?.active ?? 0 }}</strong>
              <span class="kpi-sub">{{ overview()?.warnings?.high_risk ?? 0 }} high or critical alerts</span>
            </button>
            <button type="button" class="dw-card admin-kpi-card" (click)="setTab('users')">
              <span class="kpi-label">Total Accounts</span>
              <strong class="kpi-value">{{ overview()?.users?.total ?? 0 }}</strong>
              <span class="kpi-sub">{{ overview()?.users?.verified ?? 0 }} verified &middot; {{ (overview()?.users?.restricted || 0) + (overview()?.users?.blocked || 0) }} restricted/blocked</span>
            </button>
            <button type="button" class="dw-card admin-kpi-card" (click)="setTab('deals')">
              <span class="kpi-label">Deals &amp; Issues</span>
              <strong class="kpi-value">{{ overview()?.deals?.total ?? 0 }}</strong>
              <span class="kpi-sub">{{ overview()?.deals?.active ?? 0 }} active &middot; {{ overview()?.deals?.disputed ?? 0 }} disputed</span>
            </button>
          </div>

          <div class="dw-card dw-card-padded mb-4 status-strip-card">
            <div class="status-pill-row">
              <span class="dw-badge" [ngClass]="overview()?.manual_review_enabled ? 'dw-badge-success' : 'dw-badge-neutral'">
                Pre-verification review: {{ overview()?.manual_review_enabled ? 'Active' : 'Fast-track mode' }}
              </span>
              <span class="dw-badge dw-badge-success">
                AI Warning Monitor: Active ({{ overview()?.ai_llm_enabled ? 'AI + Smart Rules' : 'Smart Rules Engine' }})
              </span>
              <span class="dw-badge dw-badge-neutral">
                Human Review Required (NDPA Compliant)
              </span>
            </div>
            <p class="text-xs text-muted mt-2 mb-0">
              Watchdog AI watches deals, chats, and identity checks in real time to flag scam patterns and warn users. Only a human admin can restrict or block an account.
            </p>
          </div>

          <section class="dw-card dw-card-padded">
            <h2 class="dw-card-title mb-3">Recent admin actions</h2>
            @if ((overview()?.recent_actions?.length || 0) === 0) {
              <p class="text-sm text-muted mb-0">No admin actions recorded yet.</p>
            } @else {
              <div class="log-list">
                @for (act of overview()!.recent_actions; track act.id) {
                  <div class="log-row">
                    <div>
                      <span class="dw-badge" [ngClass]="actionBadgeClass(act.action_type)">{{ formatActionLabel(act.action_type) }}</span>
                      <strong class="ml-2">{{ act.target_user_name || 'User' }}</strong>
                      <div class="text-xs text-secondary mt-1">{{ act.reason }}</div>
                    </div>
                    <div class="text-right text-xs text-muted">
                      <div>by {{ act.admin_name || 'Admin' }}</div>
                      <div>{{ act.created_at | date:'short' }}</div>
                    </div>
                  </div>
                }
              </div>
            }
          </section>
        }

        <!-- ==================== TAB 2: REVIEW USERS (PRE-VERIFICATION) ==================== -->
        @if (activeTab() === 'reviews') {
          <div class="filter-bar mb-4">
            <button type="button" class="filter-chip" [class.active]="reviewFilter() === 'pending'" (click)="setReviewFilter('pending')">
              Waiting for review
            </button>
            <button type="button" class="filter-chip" [class.active]="reviewFilter() === 'verified'" (click)="setReviewFilter('verified')">
              Verified
            </button>
            <button type="button" class="filter-chip" [class.active]="reviewFilter() === 'rejected'" (click)="setReviewFilter('rejected')">
              Rejected
            </button>
            <button type="button" class="filter-chip" [class.active]="reviewFilter() === 'all'" (click)="setReviewFilter('all')">
              All users
            </button>
          </div>

          @if (loading() && reviewUsers().length === 0) {
            <div class="dw-card dw-card-padded text-center text-secondary">Loading user submissions...</div>
          } @else if (reviewUsers().length === 0) {
            <div class="dw-card dw-card-padded text-center">
              <strong>No users in this queue</strong>
              <p class="text-sm text-muted mt-1 mb-0">When sellers or service providers submit their info and ID for verification, they appear here for review.</p>
            </div>
          } @else {
            <div class="admin-list">
              @for (u of reviewUsers(); track u.id) {
                <article class="dw-card dw-card-padded admin-item-card">
                  <div class="item-head">
                    <div>
                      <div class="item-title-row">
                        <strong>{{ u.full_name }}</strong>
                        <span class="dw-badge" [ngClass]="idBadgeClass(u.id_status)">{{ formatIdStatus(u.id_status) }}</span>
                        @if (u.moderation_status !== 'active') {
                          <span class="dw-badge" [ngClass]="modBadgeClass(u.moderation_status)">{{ u.moderation_status | uppercase }}</span>
                        }
                        <span class="risk-pill" [ngClass]="riskClass(u.risk_score)">AI Risk: {{ u.risk_score }}/100</span>
                      </div>
                      <div class="text-xs text-muted font-mono mt-1">
                        {{ u.phone }} @if (u.business_name) { &middot; {{ u.business_name }} } @if (u.email) { &middot; {{ u.email }} }
                      </div>
                    </div>
                    <span class="text-xs text-muted">Joined {{ u.created_at | date:'mediumDate' }}</span>
                  </div>

                  <div class="meta-grid">
                    <div class="meta-box">
                      <span class="meta-k">Government ID</span>
                      <strong class="font-mono">{{ u.id_type ? ((u.id_type | uppercase) + ' · ' + (u.id_number || 'Uploaded')) : 'Not uploaded' }}</strong>
                    </div>
                    <div class="meta-box">
                      <span class="meta-k">Face Check</span>
                      <strong>{{ u.is_biometric_verified ? '✓ Passed (' + (u.biometric_confidence || 95) + '%)' : 'Not done yet' }}</strong>
                    </div>
                    <div class="meta-box">
                      <span class="meta-k">Bank Match</span>
                      <strong>{{ u.is_bank_verified ? '✓ Bank matched' : 'Not linked' }}</strong>
                    </div>
                    <div class="meta-box">
                      <span class="meta-k">Deals &amp; Alerts</span>
                      <strong>{{ u.deals_count }} deal{{ u.deals_count === 1 ? '' : 's' }} &middot; {{ u.active_warnings_count }} alert{{ u.active_warnings_count === 1 ? '' : 's' }}</strong>
                    </div>
                  </div>

                  <div class="item-actions">
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-primary" (click)="openDossier(u.id)">
                      Review Full Info &amp; ID
                    </button>
                    @if (u.has_id_document && u.id_status !== 'verified') {
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="quickApproveUser(u)" [disabled]="busyId() === u.id">
                        ✓ Quick Approve
                      </button>
                    }
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost" (click)="openModerationModal(u, 'warn')">Warn</button>
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost text-rose" (click)="openModerationModal(u, 'block')">Block</button>
                  </div>
                </article>
              }
            </div>
          }
        }

        <!-- ==================== TAB 3: USERS & CONTROLS ==================== -->
        @if (activeTab() === 'users') {
          <div class="dw-card dw-card-padded mb-4">
            <div class="search-controls-row">
              <input
                type="text"
                class="dw-input search-input"
                placeholder="Search by name, phone number, email, or business..."
                [ngModel]="userSearch()"
                (ngModelChange)="userSearch.set($event)"
                (keydown.enter)="loadAllUsers()"
              />
              <select class="dw-select status-select" [ngModel]="userModFilter()" (ngModelChange)="userModFilter.set($event); loadAllUsers()">
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="warned">Warned</option>
                <option value="restricted">Restricted</option>
                <option value="blocked">Blocked</option>
              </select>
              <button type="button" class="dw-btn dw-btn-sm dw-btn-primary" (click)="loadAllUsers()">Search</button>
            </div>
          </div>

          @if (loading() && allUsers().length === 0) {
            <div class="dw-card dw-card-padded text-center text-secondary">Loading users...</div>
          } @else if (allUsers().length === 0) {
            <div class="dw-card dw-card-padded text-center text-muted">No matching users found.</div>
          } @else {
            <div class="admin-list">
              @for (u of allUsers(); track u.id) {
                <article class="dw-card dw-card-padded admin-item-card">
                  <div class="item-head">
                    <div>
                      <div class="item-title-row">
                        <strong>{{ u.full_name }}</strong>
                        <span class="dw-badge" [ngClass]="modBadgeClass(u.moderation_status)">
                          {{ formatModStatus(u.moderation_status) }}
                        </span>
                        <span class="dw-badge" [ngClass]="idBadgeClass(u.id_status)">
                          {{ formatIdStatus(u.id_status) }}
                        </span>
                        @if (u.is_platform_admin) {
                          <span class="dw-badge dw-badge-purple">Admin</span>
                        }
                        <span class="risk-pill" [ngClass]="riskClass(u.risk_score)">Risk: {{ u.risk_score }}/100</span>
                      </div>
                      <div class="text-xs text-muted font-mono mt-1">
                        {{ u.phone }} @if (u.business_name) { &middot; {{ u.business_name }} } &middot; {{ u.deals_count }} deal(s) &middot; {{ u.warning_count }} warning(s)
                      </div>
                      @if (u.moderation_reason) {
                        <div class="reason-note mt-2">Note: {{ u.moderation_reason }}</div>
                      }
                    </div>
                  </div>

                  <div class="item-actions">
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="openDossier(u.id)">
                      Review Info
                    </button>
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="triggerAiScan(u)" [disabled]="busyId() === u.id">
                      {{ busyId() === u.id ? 'Scanning...' : 'Run AI Check' }}
                    </button>

                    @if (u.id !== adminAuth.currentAdmin()?.id) {
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost" (click)="openModerationModal(u, 'warn')">
                        Warn
                      </button>
                      @if (u.moderation_status !== 'restricted') {
                        <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost text-amber" (click)="openModerationModal(u, 'restrict')">
                          Restrict
                        </button>
                      }
                      @if (u.moderation_status !== 'blocked') {
                        <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost text-rose" (click)="openModerationModal(u, 'block')">
                          Block
                        </button>
                      }
                      @if (u.moderation_status !== 'active') {
                        <button type="button" class="dw-btn dw-btn-sm dw-btn-primary" (click)="restoreUser(u)" [disabled]="busyId() === u.id">
                          Restore Access
                        </button>
                      }
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost" (click)="toggleAdmin(u)" [disabled]="busyId() === u.id">
                        {{ u.is_platform_admin ? 'Remove Admin' : 'Make Admin' }}
                      </button>
                    }
                  </div>
                </article>
              }
            </div>
          }
        }

        <!-- ==================== TAB 4: AI WARNINGS ==================== -->
        @if (activeTab() === 'warnings') {
          <div class="filter-bar mb-4">
            <button type="button" class="filter-chip" [class.active]="warningStatusFilter() === 'active'" (click)="setWarningFilter('active')">
              Active alerts
            </button>
            <button type="button" class="filter-chip" [class.active]="warningStatusFilter() === 'acknowledged'" (click)="setWarningFilter('acknowledged')">
              Seen by user
            </button>
            <button type="button" class="filter-chip" [class.active]="warningStatusFilter() === 'dismissed'" (click)="setWarningFilter('dismissed')">
              Dismissed
            </button>
            <button type="button" class="filter-chip" [class.active]="warningStatusFilter() === 'all'" (click)="setWarningFilter('all')">
              All warnings
            </button>
          </div>

          @if (loading() && warnings().length === 0) {
            <div class="dw-card dw-card-padded text-center text-secondary">Loading AI safety warnings...</div>
          } @else if (warnings().length === 0) {
            <div class="dw-card dw-card-padded text-center">
              <strong>No warnings in this view</strong>
              <p class="text-sm text-muted mt-1 mb-0">Watchdog AI automatically logs suspicious deal wording, OTP phishing, duplicate IDs, and unusual activity here.</p>
            </div>
          } @else {
            <div class="admin-list">
              @for (w of warnings(); track w.id) {
                <article class="dw-card dw-card-padded admin-item-card" [class.warn-critical]="w.severity === 'critical'">
                  <div class="item-head">
                    <div>
                      <div class="item-title-row">
                        <span class="dw-badge" [ngClass]="severityBadgeClass(w.severity)">{{ w.severity | uppercase }}</span>
                        <span class="dw-badge" [ngClass]="w.source === 'ai' ? 'dw-badge-purple' : 'dw-badge-neutral'">
                          {{ w.source === 'ai' ? 'AI Detected' : 'Admin Warning' }}
                        </span>
                        <strong>{{ w.title }}</strong>
                      </div>
                      <div class="text-xs text-muted mt-1">
                        User: <strong>{{ w.user_name }}</strong> ({{ w.user_phone }})
                        @if (w.deal_ref) {
                          &middot; Deal: <a [routerLink]="['/deals', w.deal_id]" class="text-link font-mono">{{ w.deal_ref }}</a>
                        }
                        &middot; {{ w.created_at | date:'short' }}
                      </div>
                    </div>
                    <span class="risk-pill" [ngClass]="riskClass(w.risk_score)">Score {{ w.risk_score }}/100</span>
                  </div>

                  <p class="text-sm text-secondary mb-2">{{ w.message }}</p>

                  @if (w.signals?.length) {
                    <ul class="signal-list">
                      @for (sig of w.signals; track $index) {
                        <li>{{ sig }}</li>
                      }
                    </ul>
                  }

                  <div class="item-actions">
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="openDossier(w.user_id)">
                      Review User
                    </button>
                    @if (w.status !== 'dismissed') {
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost" (click)="decideWarning(w, 'dismiss')" [disabled]="busyId() === w.id">
                        Dismiss
                      </button>
                    }
                    @if (w.status === 'active') {
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost text-amber" (click)="decideWarning(w, 'escalate')" [disabled]="busyId() === w.id">
                        Escalate
                      </button>
                    }
                    @if (w.user_id !== adminAuth.currentAdmin()?.id) {
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost text-amber" (click)="openModerationModal({ id: w.user_id, full_name: w.user_name }, 'restrict')">
                        Restrict User
                      </button>
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost text-rose" (click)="openModerationModal({ id: w.user_id, full_name: w.user_name }, 'block')">
                        Block User
                      </button>
                    }
                  </div>
                </article>
              }
            </div>
          }
        }

        <!-- ==================== TAB 5: DEALS & LOGS ==================== -->
        @if (activeTab() === 'deals') {
          <section class="dw-card dw-card-padded mb-4">
            <div class="section-head-row mb-3">
              <h2 class="dw-card-title mb-0">Platform deals oversight</h2>
              <select class="dw-select status-select" [ngModel]="dealStatusFilter()" (ngModelChange)="dealStatusFilter.set($event); loadDealsAndLogs()">
                <option value="all">All deals</option>
                <option value="disputed">Disputed</option>
                <option value="active">Active</option>
                <option value="awaiting_acceptance">Waiting to sign</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            @if (platformDeals().length === 0) {
              <p class="text-sm text-muted mb-0">No deals found for this filter.</p>
            } @else {
              <div class="log-list">
                @for (d of platformDeals(); track d.id) {
                  <div class="log-row">
                    <div>
                      <div class="item-title-row">
                        <strong class="font-mono text-xs">{{ d.reference_no }}</strong>
                        <span>{{ d.title }}</span>
                        <span class="dw-badge" [ngClass]="d.status === 'disputed' ? 'dw-badge-danger' : (d.status === 'active' ? 'dw-badge-success' : 'dw-badge-neutral')">
                          {{ d.status }}
                        </span>
                        @if (d.active_warnings > 0) {
                          <span class="dw-badge dw-badge-danger">{{ d.active_warnings }} AI alert</span>
                        }
                      </div>
                      <div class="text-xs text-muted mt-1">
                        {{ d.creator_name || 'Creator' }} &harr; {{ d.counterparty_name || 'Not joined yet' }}
                        &middot; {{ d.currency }} {{ d.amount | number:'1.0-0' }}
                      </div>
                    </div>
                    <span class="text-xs text-muted">{{ d.created_at | date:'shortDate' }}</span>
                  </div>
                }
              </div>
            }
          </section>

          <section class="dw-card dw-card-padded">
            <h2 class="dw-card-title mb-3">Audit log</h2>
            @if (auditModActions().length === 0) {
              <p class="text-sm text-muted mb-0">No moderation events logged yet.</p>
            } @else {
              <div class="log-list">
                @for (a of auditModActions(); track a.id) {
                  <div class="log-row">
                    <div>
                      <span class="dw-badge" [ngClass]="actionBadgeClass(a.action_type)">{{ formatActionLabel(a.action_type) }}</span>
                      <strong class="ml-2">{{ a.target_user_name }}</strong>
                      <div class="text-xs text-secondary mt-1">{{ a.reason }}</div>
                    </div>
                    <div class="text-right text-xs text-muted">
                      <div>{{ a.admin_name }}</div>
                      <div>{{ a.created_at | date:'short' }}</div>
                    </div>
                  </div>
                }
              </div>
            }
          </section>
        }

        <!-- ==================== TAB 6: ADMIN ACCESS (SEPARATE ADMIN LOGINS) ==================== -->
        @if (activeTab() === 'team') {
          <section class="dw-card dw-card-padded mb-4">
            <h2 class="dw-card-title mb-1">Create separate Admin login</h2>
            <p class="text-xs text-muted mb-3">
              Admin logins work only at the Admin Console URL (/admin/login) and are completely separate from customer accounts.
            </p>
            <div class="team-create-grid">
              <div class="dw-form-group mb-0">
                <label class="dw-label" for="newAdmName">Full name *</label>
                <input id="newAdmName" type="text" class="dw-input" placeholder="e.g. Chinedu Compliance" [ngModel]="newAdminName()" (ngModelChange)="newAdminName.set($event)" />
              </div>
              <div class="dw-form-group mb-0">
                <label class="dw-label" for="newAdmEmail">Admin email *</label>
                <input id="newAdmEmail" type="email" class="dw-input" placeholder="reviewer@univaswatchdog.com" [ngModel]="newAdminEmail()" (ngModelChange)="newAdminEmail.set($event)" />
              </div>
              <div class="dw-form-group mb-0">
                <label class="dw-label" for="newAdmPass">Password (min 8 chars) *</label>
                <input id="newAdmPass" type="password" class="dw-input" placeholder="Strong admin password" [ngModel]="newAdminPassword()" (ngModelChange)="newAdminPassword.set($event)" />
              </div>
              <div class="dw-form-group mb-0">
                <label class="dw-label" for="newAdmRole">Role</label>
                <select id="newAdmRole" class="dw-select" [ngModel]="newAdminRole()" (ngModelChange)="newAdminRole.set($event)">
                  <option value="super_admin">Super Admin (Full control)</option>
                  <option value="reviewer">ID Reviewer</option>
                  <option value="moderator">Safety Moderator</option>
                </select>
              </div>
            </div>
            <div class="mt-3">
              <button type="button" class="dw-btn dw-btn-sm dw-btn-primary" [disabled]="creatingAdmin()" (click)="createDedicatedAdmin()">
                {{ creatingAdmin() ? 'Creating...' : '+ Add Admin Login' }}
              </button>
            </div>
          </section>

          <section class="dw-card dw-card-padded">
            <h2 class="dw-card-title mb-3">Dedicated Admin Console accounts</h2>
            @if (adminTeam().length === 0) {
              <p class="text-sm text-muted mb-0">No separate admin accounts created yet.</p>
            } @else {
              <div class="log-list">
                @for (adm of adminTeam(); track adm.id) {
                  <div class="log-row">
                    <div>
                      <div class="item-title-row">
                        <strong>{{ adm.full_name }}</strong>
                        <span class="dw-badge dw-badge-purple">{{ adm.role }}</span>
                        <span class="dw-badge" [ngClass]="adm.is_active ? 'dw-badge-success' : 'dw-badge-danger'">
                          {{ adm.is_active ? 'Active' : 'Disabled' }}
                        </span>
                      </div>
                      <div class="text-xs text-muted font-mono mt-1">
                        {{ adm.email }} @if (adm.last_login_at) { &middot; Last login {{ adm.last_login_at | date:'short' }} }
                      </div>
                    </div>
                    @if (adm.id !== adminAuth.currentAdmin()?.id) {
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" [disabled]="busyId() === adm.id" (click)="toggleTeamMemberActive(adm)">
                        {{ adm.is_active ? 'Disable' : 'Re-enable' }}
                      </button>
                    }
                  </div>
                }
              </div>
            }
          </section>
        }
      }

      <!-- ==================== USER INFORMATION REVIEW MODAL ==================== -->
      @if (dossierOpen()) {
        <div class="modal-backdrop" (click)="closeDossier()" role="dialog" aria-modal="true" aria-label="User Information Review">
          <div class="modal-dialog modal-lg dossier-modal" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div>
                <h3 class="modal-title">User Information Review</h3>
                <p class="modal-subtitle">
                  @if (dossier()) {
                    {{ dossier()!.user.full_name }} &middot; {{ dossier()!.user.phone }}
                  } @else {
                    Loading full account profile...
                  }
                </p>
              </div>
              <button type="button" class="modal-close" (click)="closeDossier()" aria-label="Close">&times;</button>
            </div>

            <div class="modal-body">
              @if (dossierLoading()) {
                <p class="text-center text-secondary py-4">Loading user information and AI safety check...</p>
              } @else if (dossier(); as d) {
                <!-- AI Pre-Verification Safety Summary -->
                <div class="ai-briefing-box mb-4" [ngClass]="'level-' + (d.ai_risk_briefing?.risk_level || 'low')">
                  <div class="ai-brief-top">
                    <div>
                      <span class="dw-badge" [ngClass]="severityBadgeClass(d.ai_risk_briefing?.risk_level || 'low')">
                        AI Risk Score: {{ d.ai_risk_briefing?.risk_score ?? 0 }}/100 ({{ (d.ai_risk_briefing?.risk_level || 'low') | uppercase }})
                      </span>
                      <p class="text-sm mt-2 mb-0"><strong>{{ d.ai_risk_briefing?.recommendation }}</strong></p>
                    </div>
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="triggerAiScan(d.user, true)" [disabled]="busyId() === d.user.id">
                      {{ busyId() === d.user.id ? 'Checking...' : 'Re-run AI Check' }}
                    </button>
                  </div>

                  @if (d.ai_risk_briefing?.positives?.length) {
                    <div class="brief-list good mt-3">
                      <span class="meta-k">Verified positives</span>
                      <ul>
                        @for (p of d.ai_risk_briefing.positives; track $index) {
                          <li>✓ {{ p }}</li>
                        }
                      </ul>
                    </div>
                  }
                  @if (d.ai_risk_briefing?.warnings?.length) {
                    <div class="brief-list bad mt-2">
                      <span class="meta-k">Things to check carefully</span>
                      <ul>
                        @for (w of d.ai_risk_briefing.warnings; track $index) {
                          <li>! {{ w }}</li>
                        }
                      </ul>
                    </div>
                  }
                </div>

                <!-- Submitted Personal & Business Info -->
                <h4 class="dossier-section-title">Personal &amp; Account Details</h4>
                <div class="meta-grid mb-4">
                  <div class="meta-box">
                    <span class="meta-k">Full Name</span>
                    <strong>{{ d.user.full_name }}</strong>
                  </div>
                  <div class="meta-box">
                    <span class="meta-k">Phone Number</span>
                    <strong class="font-mono">{{ d.user.phone }} {{ d.user.phone_verified ? '(✓ Verified)' : '(Unverified)' }}</strong>
                  </div>
                  <div class="meta-box">
                    <span class="meta-k">Email</span>
                    <strong>{{ d.user.email || 'Not provided' }}</strong>
                  </div>
                  <div class="meta-box">
                    <span class="meta-k">Account Status</span>
                    <strong>{{ formatModStatus(d.user.moderation_status) }} &middot; {{ formatIdStatus(d.user.id_status) }}</strong>
                  </div>
                  <div class="meta-box">
                    <span class="meta-k">Government ID</span>
                    <strong class="font-mono">{{ d.user.id_type ? ((d.user.id_type | uppercase) + ' · ' + d.user.id_number) : 'None uploaded' }}</strong>
                  </div>
                  <div class="meta-box">
                    <span class="meta-k">Face Check</span>
                    <strong>{{ d.user.is_biometric_verified ? '✓ Passed (' + (d.user.biometric_confidence || 95) + '%)' : 'Not done' }}</strong>
                  </div>
                </div>

                @if (d.businesses?.length) {
                  <h4 class="dossier-section-title">Business &amp; Bank Details</h4>
                  <div class="meta-grid mb-4">
                    @for (b of d.businesses; track b.id) {
                      <div class="meta-box">
                        <span class="meta-k">{{ b.role | uppercase }} &middot; {{ b.entity_type }}</span>
                        <strong>{{ b.name }}</strong>
                        <span class="text-xs text-muted">
                          {{ b.is_bank_verified ? ('✓ ' + b.bank_name + ' · ' + b.verified_account_name) : 'No bank account matched' }}
                        </span>
                        @if (b.address) {
                          <span class="text-xs text-muted">{{ b.address }}</span>
                        }
                      </div>
                    }
                  </div>
                }

                <!-- Private Government ID Document Viewer -->
                @if (d.user.has_id_document) {
                  <h4 class="dossier-section-title">Uploaded Government ID Photo</h4>
                  <div class="id-preview-panel mb-4">
                    @if (dossierDocLoading()) {
                      <p class="text-sm text-secondary mb-0">Loading private ID photo...</p>
                    } @else if (dossierDocIsPdf() && dossierDocSafeUrl()) {
                      <iframe [src]="dossierDocSafeUrl()!" class="kyc-doc-pdf" title="Uploaded Government ID PDF"></iframe>
                    } @else if (dossierDocRawUrl()) {
                      <img [src]="dossierDocRawUrl()!" alt="Uploaded Government ID" class="kyc-doc-img" />
                    } @else {
                      <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="loadDossierDocument(d.user.id)">
                        Load Private ID Photo
                      </button>
                    }
                  </div>
                }

                <!-- User Warnings History -->
                @if (d.warnings?.length) {
                  <h4 class="dossier-section-title">Warnings on This Account ({{ d.warnings.length }})</h4>
                  <div class="log-list mb-4">
                    @for (w of d.warnings; track w.id) {
                      <div class="log-row">
                        <div>
                          <span class="dw-badge" [ngClass]="severityBadgeClass(w.severity)">{{ w.severity | uppercase }}</span>
                          <strong class="ml-2">{{ w.title }}</strong>
                          <div class="text-xs text-secondary mt-1">{{ w.message }}</div>
                        </div>
                        <span class="text-xs text-muted">{{ w.status }}</span>
                      </div>
                    }
                  </div>
                }

                <!-- Verification Decision Input (when ID is uploaded) -->
                @if (d.user.has_id_document) {
                  <div class="dw-form-group mb-0">
                    <label class="dw-label" for="verifyDecisionNotes">Review note (required if rejecting)</label>
                    <textarea
                      id="verifyDecisionNotes"
                      rows="2"
                      class="dw-textarea"
                      placeholder="e.g. Name and photo match clearly — approved. Or explain why the ID was rejected."
                      [ngModel]="verifyNotes()"
                      (ngModelChange)="verifyNotes.set($event)"
                    ></textarea>
                  </div>
                }
              }
            </div>

            @if (dossier(); as d) {
              <div class="modal-footer dossier-footer">
                <div class="footer-left-actions">
                  @if (d.user.id !== adminAuth.currentAdmin()?.id) {
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost" (click)="openModerationModal(d.user, 'warn')">Warn</button>
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost text-amber" (click)="openModerationModal(d.user, 'restrict')">Restrict</button>
                    <button type="button" class="dw-btn dw-btn-sm dw-btn-ghost text-rose" (click)="openModerationModal(d.user, 'block')">Block</button>
                  }
                </div>
                <div class="footer-right-actions">
                  <button type="button" class="dw-btn dw-btn-sm dw-btn-secondary" (click)="closeDossier()">Close</button>
                  @if (d.user.has_id_document && d.user.id_status !== 'rejected') {
                    <button
                      type="button"
                      class="dw-btn dw-btn-sm dw-btn-danger"
                      [disabled]="busyId() === d.user.id || verifyNotes().trim().length < 5"
                      (click)="submitDossierVerify('reject')"
                    >
                      Reject ID
                    </button>
                  }
                  @if (d.user.has_id_document && d.user.id_status !== 'verified') {
                    <button
                      type="button"
                      class="dw-btn dw-btn-sm dw-btn-primary"
                      [disabled]="busyId() === d.user.id"
                      (click)="submitDossierVerify('approve')"
                    >
                      ✓ Approve &amp; Verify User
                    </button>
                  }
                </div>
              </div>
            }
          </div>
        </div>
      }

      <!-- ==================== WARN / RESTRICT / BLOCK MODAL ==================== -->
      @if (modTarget()) {
        <div class="modal-backdrop" (click)="closeModerationModal()" role="dialog" aria-modal="true" aria-label="Account moderation">
          <div class="modal-dialog" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div>
                <h3 class="modal-title">{{ moderationTitle() }}</h3>
                <p class="modal-subtitle">Account: {{ modTarget()!.full_name }}</p>
              </div>
              <button type="button" class="modal-close" (click)="closeModerationModal()" aria-label="Close">&times;</button>
            </div>

            <div class="modal-body">
              <p class="text-sm text-secondary mb-3">{{ moderationExplainer() }}</p>

              @if (modAction() === 'warn') {
                <div class="dw-form-group">
                  <label class="dw-label" for="modSeverity">Warning level</label>
                  <select id="modSeverity" class="dw-select" [ngModel]="modSeverity()" (ngModelChange)="modSeverity.set($event)">
                    <option value="medium">Medium — Gentle reminder</option>
                    <option value="high">High — Serious warning</option>
                    <option value="critical">Critical — Final warning before suspension</option>
                  </select>
                </div>
              }

              @if (modAction() === 'restrict') {
                <div class="dw-form-group">
                  <label class="dw-label" for="modDuration">How long should the restriction last?</label>
                  <select id="modDuration" class="dw-select" [ngModel]="modDurationDays()" (ngModelChange)="modDurationDays.set($event)">
                    <option [ngValue]="3">3 days</option>
                    <option [ngValue]="7">7 days</option>
                    <option [ngValue]="30">30 days</option>
                    <option [ngValue]="null">Until an admin removes it</option>
                  </select>
                </div>
              }

              <div class="dw-form-group mb-0">
                <label class="dw-label" for="modReason">Reason (shown clearly to the user) *</label>
                <textarea
                  id="modReason"
                  rows="3"
                  class="dw-textarea"
                  placeholder="Write a simple, clear reason for this action..."
                  [ngModel]="modReason()"
                  (ngModelChange)="modReason.set($event)"
                ></textarea>
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="dw-btn dw-btn-secondary" (click)="closeModerationModal()">Cancel</button>
              <button
                type="button"
                class="dw-btn"
                [ngClass]="modAction() === 'block' ? 'dw-btn-danger' : 'dw-btn-primary'"
                [disabled]="modReason().trim().length < 4 || busyId() !== null"
                (click)="confirmModeration()"
              >
                {{ busyId() !== null ? 'Saving...' : 'Confirm ' + modAction() }}
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .admin-shell { max-width: 1080px; }
    .admin-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
    .tab-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; font-size: 11px; font-weight: 700; margin-left: 6px; }
    .tab-pill.warn { background: #fef3c7; color: #92400e; }
    .tab-pill.danger { background: #fee2e2; color: #991b1b; }
    .admin-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; }
    .admin-kpi-card { text-align: left; padding: 18px; display: flex; flex-direction: column; gap: 4px; cursor: pointer; border: 1px solid var(--border-subtle); transition: transform 0.15s ease, box-shadow 0.15s ease; }
    .admin-kpi-card:hover { transform: translateY(-1px); box-shadow: var(--shadow-md); }
    .kpi-label { font-size: 12px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi-value { font-size: 28px; font-weight: 800; color: var(--text-primary); line-height: 1.15; }
    .kpi-sub { font-size: 12px; color: var(--text-secondary); }
    .text-amber { color: #b45309 !important; }
    .text-rose { color: #be123c !important; }
    .status-pill-row { display: flex; flex-wrap: wrap; gap: 8px; }
    .filter-bar { display: flex; flex-wrap: wrap; gap: 8px; }
    .filter-chip { border: 1px solid var(--border-subtle); background: #fff; color: var(--text-secondary); padding: 7px 14px; border-radius: 999px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .filter-chip.active { background: #5B31A1; border-color: #5B31A1; color: #fff; }
    .search-controls-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .search-input { flex: 1 1 240px; }
    .status-select { width: auto; min-width: 160px; }
    .admin-list { display: flex; flex-direction: column; gap: 14px; }
    .admin-item-card { display: flex; flex-direction: column; gap: 12px; }
    .admin-item-card.warn-critical { border-left: 4px solid #dc2626; }
    .item-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
    .item-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px; }
    .meta-box { background: #f8f7fc; border: 1px solid #e7e3f3; border-radius: 10px; padding: 9px 11px; display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; }
    .meta-k { font-size: 10.5px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; }
    .item-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid #f1f5f9; }
    .risk-pill { display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; }
    .risk-low { background: #ecfdf5; color: #065f46; }
    .risk-medium { background: #fef3c7; color: #92400e; }
    .risk-high { background: #ffedd5; color: #9a3412; }
    .risk-critical { background: #fee2e2; color: #991b1b; }
    .dw-badge-purple { background: #ede9fe; color: #5b21b6; }
    .reason-note { background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412; border-radius: 8px; padding: 7px 10px; font-size: 12.5px; }
    .signal-list { margin: 0 0 4px 18px; padding: 0; font-size: 12.5px; color: var(--text-secondary); display: flex; flex-direction: column; gap: 3px; }
    .log-list { display: flex; flex-direction: column; gap: 10px; }
    .log-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 10px 12px; background: #f8fafc; border-radius: 10px; border: 1px solid #eef2f7; flex-wrap: wrap; }
    .section-head-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .ai-briefing-box { border-radius: 12px; padding: 14px; border: 1px solid #e2e8f0; background: #f8fafc; }
    .ai-briefing-box.level-low { background: #f0fdf4; border-color: #bbf7d0; }
    .ai-briefing-box.level-medium { background: #fffbeb; border-color: #fde68a; }
    .ai-briefing-box.level-high, .ai-briefing-box.level-critical { background: #fef2f2; border-color: #fecaca; }
    .ai-brief-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .brief-list ul { margin: 4px 0 0; padding-left: 16px; font-size: 12.5px; }
    .brief-list.good li { color: #065f46; }
    .brief-list.bad li { color: #991b1b; }
    .dossier-section-title { font-size: 13px; font-weight: 700; color: var(--text-primary); margin: 0 0 8px; }
    .id-preview-panel { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px; text-align: center; }
    .kyc-doc-img { max-width: 100%; max-height: 52vh; border-radius: 10px; object-fit: contain; }
    .kyc-doc-pdf { width: 100%; height: 52vh; border: 0; border-radius: 8px; }
    .dossier-footer { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .footer-left-actions, .footer-right-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .text-link { color: #5B31A1; text-decoration: underline; }
    .ml-2 { margin-left: 8px; }
    .team-create-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
  `]
})
export class AdminPortalComponent implements OnInit, OnDestroy {
  adminAuth = inject(AdminAuthService);
  private adminService = inject(AdminService);
  private notificationService = inject(NotificationService);
  private router = inject(Router);
  private sanitizer = inject(DomSanitizer);

  activeTab = signal<AdminTab>('overview');
  loading = signal(false);
  error = signal<string | null>(null);
  busyId = signal<string | null>(null);

  overview = signal<any | null>(null);

  // Review Users tab
  reviewFilter = signal<'pending' | 'verified' | 'rejected' | 'all'>('pending');
  reviewUsers = signal<any[]>([]);

  // Users & Controls tab
  userSearch = signal('');
  userModFilter = signal('all');
  allUsers = signal<any[]>([]);

  // AI Warnings tab
  warningStatusFilter = signal('active');
  warnings = signal<any[]>([]);

  // Deals & Logs tab
  dealStatusFilter = signal('all');
  platformDeals = signal<any[]>([]);
  auditModActions = signal<any[]>([]);

  // Admin Access / Team tab
  adminTeam = signal<any[]>([]);
  newAdminName = signal('');
  newAdminEmail = signal('');
  newAdminPassword = signal('');
  newAdminRole = signal('reviewer');
  creatingAdmin = signal(false);

  // User Information Review Dossier Modal
  dossierOpen = signal(false);
  dossierLoading = signal(false);
  dossier = signal<any | null>(null);
  verifyNotes = signal('');
  dossierDocLoading = signal(false);
  dossierDocRawUrl = signal<string | null>(null);
  dossierDocSafeUrl = signal<SafeResourceUrl | null>(null);
  dossierDocIsPdf = signal(false);

  // Moderation Modal (Warn / Restrict / Block)
  modTarget = signal<any | null>(null);
  modAction = signal<'warn' | 'restrict' | 'block'>('warn');
  modReason = signal('');
  modSeverity = signal<'medium' | 'high' | 'critical'>('high');
  modDurationDays = signal<number | null>(7);

  moderationTitle = computed(() => {
    const act = this.modAction();
    if (act === 'warn') return 'Send Warning to User';
    if (act === 'restrict') return 'Restrict Account';
    return 'Block Account';
  });

  moderationExplainer = computed(() => {
    const act = this.modAction();
    if (act === 'warn') {
      return 'This shows a clear safety warning banner on the user\'s app until they acknowledge it.';
    }
    if (act === 'restrict') {
      return 'Restricted users can still read and finish existing deals, but cannot start or join new deals.';
    }
    return 'Blocking signs this user out right away and prevents them from logging back in until an admin restores their account.';
  });

  ngOnInit(): void {
    if (!this.adminAuth.currentAdmin()) return;
    if (this.router.url.includes('/admin/kyc')) {
      this.activeTab.set('reviews');
    }
    this.loadOverview();
    if (this.activeTab() === 'reviews') {
      this.loadReviewQueue();
    }
  }

  ngOnDestroy(): void {
    this.revokeDossierDocUrl();
  }

  setTab(tab: AdminTab): void {
    this.activeTab.set(tab);
    this.error.set(null);
    if (tab === 'overview') this.loadOverview();
    else if (tab === 'reviews') this.loadReviewQueue();
    else if (tab === 'users') this.loadAllUsers();
    else if (tab === 'warnings') this.loadWarnings();
    else if (tab === 'deals') this.loadDealsAndLogs();
    else if (tab === 'team') this.loadAdminTeam();
  }

  refreshCurrentTab(): void {
    this.loadOverview();
    if (this.activeTab() !== 'overview') {
      this.setTab(this.activeTab());
    }
  }

  loadOverview(): void {
    this.loading.set(true);
    this.adminService.getOverview().subscribe({
      next: (data) => {
        this.overview.set(data);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err.error?.error?.message || err.message || 'Could not load admin overview.');
      }
    });
  }

  setReviewFilter(filter: 'pending' | 'verified' | 'rejected' | 'all'): void {
    this.reviewFilter.set(filter);
    this.loadReviewQueue();
  }

  loadReviewQueue(): void {
    this.loading.set(true);
    this.adminService.listUsers({ id_status: this.reviewFilter(), limit: 50 }).subscribe({
      next: (data) => {
        this.reviewUsers.set(data.users || []);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err.error?.error?.message || err.message || 'Could not load review queue.');
      }
    });
  }

  loadAllUsers(): void {
    this.loading.set(true);
    this.adminService.listUsers({
      search: this.userSearch().trim(),
      moderation_status: this.userModFilter(),
      limit: 50
    }).subscribe({
      next: (data) => {
        this.allUsers.set(data.users || []);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err.error?.error?.message || err.message || 'Could not load users.');
      }
    });
  }

  setWarningFilter(status: string): void {
    this.warningStatusFilter.set(status);
    this.loadWarnings();
  }

  loadWarnings(): void {
    this.loading.set(true);
    this.adminService.listWarnings({ status: this.warningStatusFilter(), limit: 80 }).subscribe({
      next: (data) => {
        this.warnings.set(data.warnings || []);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err.error?.error?.message || err.message || 'Could not load AI warnings.');
      }
    });
  }

  loadDealsAndLogs(): void {
    this.loading.set(true);
    this.adminService.listDeals({ status: this.dealStatusFilter(), limit: 40 }).subscribe({
      next: (data) => {
        this.platformDeals.set(data.deals || []);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
    this.adminService.listAuditLogs(40).subscribe({
      next: (data) => this.auditModActions.set(data.moderation_actions || []),
      error: () => {}
    });
  }

  loadAdminTeam(): void {
    this.loading.set(true);
    this.adminService.listTeam().subscribe({
      next: (data) => {
        this.adminTeam.set(data.accounts || []);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err.error?.error?.message || err.message || 'Could not load admin accounts.');
      }
    });
  }

  createDedicatedAdmin(): void {
    const full_name = this.newAdminName().trim();
    const email = this.newAdminEmail().trim();
    const password = this.newAdminPassword();
    if (!full_name || !email || password.length < 8) {
      this.notificationService.showError('Enter name, valid email, and a password of at least 8 characters.');
      return;
    }
    this.creatingAdmin.set(true);
    this.adminService.createTeamMember({ full_name, email, password, role: this.newAdminRole() }).subscribe({
      next: () => {
        this.creatingAdmin.set(false);
        this.newAdminName.set('');
        this.newAdminEmail.set('');
        this.newAdminPassword.set('');
        this.notificationService.showSuccess(`Admin login created for ${email}.`);
        this.loadAdminTeam();
      },
      error: (err) => {
        this.creatingAdmin.set(false);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Could not create admin login.');
      }
    });
  }

  toggleTeamMemberActive(adm: any): void {
    this.busyId.set(adm.id);
    this.adminService.updateTeamMember(adm.id, { is_active: !adm.is_active }).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notificationService.showSuccess(`${adm.full_name} ${adm.is_active ? 'disabled' : 're-enabled'}.`);
        this.loadAdminTeam();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Could not update admin account.');
      }
    });
  }

  // --- User Information Review Dossier ---
  openDossier(userId: string): void {
    this.dossierOpen.set(true);
    this.dossierLoading.set(true);
    this.dossier.set(null);
    this.verifyNotes.set('');
    this.revokeDossierDocUrl();

    this.adminService.getUserDossier(userId).subscribe({
      next: (data) => {
        this.dossier.set(data);
        this.dossierLoading.set(false);
        if (data?.user?.has_id_document) {
          this.loadDossierDocument(userId);
        }
      },
      error: (err) => {
        this.dossierLoading.set(false);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Could not load user information.');
        this.closeDossier();
      }
    });
  }

  loadDossierDocument(userId: string): void {
    this.dossierDocLoading.set(true);
    this.adminService.getUserIdDocumentBlob(userId).subscribe({
      next: (blob) => {
        this.dossierDocLoading.set(false);
        this.revokeDossierDocUrl();
        const url = URL.createObjectURL(blob);
        const isPdf = blob.type === 'application/pdf';
        this.dossierDocIsPdf.set(isPdf);
        this.dossierDocRawUrl.set(url);
        this.dossierDocSafeUrl.set(isPdf ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null);
      },
      error: () => {
        this.dossierDocLoading.set(false);
      }
    });
  }

  closeDossier(): void {
    this.dossierOpen.set(false);
    this.dossier.set(null);
    this.revokeDossierDocUrl();
  }

  private revokeDossierDocUrl(): void {
    const raw = this.dossierDocRawUrl();
    if (raw) {
      URL.revokeObjectURL(raw);
      this.dossierDocRawUrl.set(null);
      this.dossierDocSafeUrl.set(null);
    }
  }

  quickApproveUser(u: any): void {
    this.busyId.set(u.id);
    this.adminService.submitVerifyDecision(u.id, 'approve', 'User info and ID reviewed and approved').subscribe({
      next: () => {
        this.busyId.set(null);
        this.notificationService.showSuccess(`${u.full_name} is now verified across Watchdog.`);
        this.refreshCurrentTab();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Approval failed.');
      }
    });
  }

  submitDossierVerify(decision: 'approve' | 'reject'): void {
    const d = this.dossier();
    if (!d) return;
    const notes = this.verifyNotes().trim();
    if (decision === 'reject' && notes.length < 5) {
      this.notificationService.showError('Please write a short note explaining why the ID was rejected.');
      return;
    }

    this.busyId.set(d.user.id);
    this.adminService.submitVerifyDecision(d.user.id, decision, notes || 'Reviewed and approved').subscribe({
      next: () => {
        this.busyId.set(null);
        this.notificationService.showSuccess(
          decision === 'approve'
            ? `${d.user.full_name} approved and verified!`
            : `ID for ${d.user.full_name} rejected with your note.`
        );
        this.closeDossier();
        this.refreshCurrentTab();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Decision failed.');
      }
    });
  }

  // --- AI On-Demand Scan ---
  triggerAiScan(u: any, reloadDossier = false): void {
    this.busyId.set(u.id);
    this.adminService.runAiScan(u.id, true).subscribe({
      next: (res) => {
        this.busyId.set(null);
        const msg = res.issued_warning
          ? `AI Check complete (Risk ${res.risk_score}/100): warning issued to ${u.full_name}.`
          : `AI Check complete for ${u.full_name}: Risk ${res.risk_score}/100 (${res.risk_level}).`;
        this.notificationService.showInfo(msg);
        if (reloadDossier) this.openDossier(u.id);
        this.refreshCurrentTab();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'AI check failed.');
      }
    });
  }

  // --- Moderation Modal (Warn / Restrict / Block / Restore / Admin Role) ---
  openModerationModal(user: any, action: 'warn' | 'restrict' | 'block'): void {
    this.modTarget.set(user);
    this.modAction.set(action);
    this.modReason.set('');
    this.modSeverity.set('high');
    this.modDurationDays.set(7);
  }

  closeModerationModal(): void {
    this.modTarget.set(null);
    this.modReason.set('');
  }

  confirmModeration(): void {
    const target = this.modTarget();
    const reason = this.modReason().trim();
    if (!target || reason.length < 4) return;

    this.busyId.set(target.id);
    this.adminService.moderateUser(target.id, {
      action: this.modAction(),
      reason,
      severity: this.modSeverity(),
      duration_days: this.modAction() === 'restrict' ? this.modDurationDays() : null
    }).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notificationService.showSuccess(`Action saved for ${target.full_name}.`);
        this.closeModerationModal();
        if (this.dossierOpen() && this.dossier()?.user?.id === target.id) {
          this.openDossier(target.id);
        }
        this.refreshCurrentTab();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Moderation failed.');
      }
    });
  }

  restoreUser(u: any): void {
    this.busyId.set(u.id);
    this.adminService.moderateUser(u.id, { action: 'restore', reason: 'Restored to active status by admin' }).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notificationService.showSuccess(`${u.full_name} restored to full access.`);
        this.refreshCurrentTab();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Could not restore account.');
      }
    });
  }

  toggleAdmin(u: any): void {
    const nextAdmin = !u.is_platform_admin;
    this.busyId.set(u.id);
    this.adminService.setAdminRole(u.id, nextAdmin).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notificationService.showSuccess(
          nextAdmin ? `${u.full_name} is now a Watchdog Admin.` : `Admin access removed for ${u.full_name}.`
        );
        this.refreshCurrentTab();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Could not change admin role.');
      }
    });
  }

  decideWarning(w: any, decision: 'dismiss' | 'escalate'): void {
    this.busyId.set(w.id);
    this.adminService.reviewWarning(w.id, decision).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notificationService.showInfo(decision === 'dismiss' ? 'Warning dismissed.' : 'Warning escalated for action.');
        this.refreshCurrentTab();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notificationService.showError(err.error?.error?.message || err.message || 'Could not update warning.');
      }
    });
  }

  // --- Display helpers ---
  riskClass(score: number): string {
    const s = Number(score || 0);
    if (s >= 70) return 'risk-critical';
    if (s >= 45) return 'risk-high';
    if (s >= 20) return 'risk-medium';
    return 'risk-low';
  }

  idBadgeClass(status: string): string {
    if (status === 'verified') return 'dw-badge-success';
    if (status === 'rejected') return 'dw-badge-danger';
    if (status === 'pending') return 'dw-badge-warning';
    return 'dw-badge-neutral';
  }

  formatIdStatus(status: string): string {
    if (status === 'verified') return 'Verified';
    if (status === 'pending') return 'Waiting Review';
    if (status === 'rejected') return 'ID Rejected';
    return 'Unverified';
  }

  modBadgeClass(status: string): string {
    if (status === 'blocked') return 'dw-badge-danger';
    if (status === 'restricted' || status === 'warned') return 'dw-badge-warning';
    return 'dw-badge-success';
  }

  formatModStatus(status: string): string {
    if (status === 'blocked') return 'Blocked';
    if (status === 'restricted') return 'Restricted';
    if (status === 'warned') return 'Warned';
    return 'Active';
  }

  severityBadgeClass(sev: string): string {
    if (sev === 'critical' || sev === 'high') return 'dw-badge-danger';
    if (sev === 'medium') return 'dw-badge-warning';
    return 'dw-badge-success';
  }

  actionBadgeClass(type: string): string {
    if (type === 'block' || type === 'reject_kyc') return 'dw-badge-danger';
    if (type === 'restrict' || type === 'warn' || type === 'escalate_warning') return 'dw-badge-warning';
    if (type === 'approve_kyc' || type === 'restore') return 'dw-badge-success';
    return 'dw-badge-neutral';
  }

  formatActionLabel(type: string): string {
    const map: Record<string, string> = {
      warn: 'Warned',
      restrict: 'Restricted',
      block: 'Blocked',
      restore: 'Restored',
      approve_kyc: 'Verified User',
      reject_kyc: 'Rejected ID',
      grant_admin: 'Made Admin',
      revoke_admin: 'Removed Admin',
      dismiss_warning: 'Dismissed Alert',
      escalate_warning: 'Escalated Alert'
    };
    return map[type] || type;
  }
}
