import { Business } from './business.model';

export interface SafetyWarning {
  id: string;
  user_id?: string;
  deal_id?: string | null;
  deal_ref?: string | null;
  deal_title?: string | null;
  source: 'ai' | 'admin';
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: string;
  title: string;
  message: string;
  signals?: string[];
  risk_score?: number;
  status: 'active' | 'acknowledged' | 'dismissed' | 'escalated';
  created_at: string;
}

export interface User {
  id: string;
  phone?: string | null;
  email?: string;
  full_name: string;
  avatar_url?: string | null;
  account_type?: 'individual' | 'corporate';
  country_code?: string;
  default_currency?: string;
  active_persona?: 'buyer' | 'seller';
  phone_verified?: boolean;
  phone_verified_at?: string | null;
  is_verified?: boolean;
  is_id_verified?: boolean;
  id_type?: string | null;
  id_status?: 'unverified' | 'pending' | 'verified' | 'rejected';
  id_review_notes?: string | null;
  is_platform_admin?: boolean;
  moderation_status?: 'active' | 'warned' | 'restricted' | 'blocked';
  moderation_reason?: string | null;
  restriction_expires_at?: string | null;
  warning_count?: number;
  risk_score?: number;
  is_biometric_verified?: boolean;
  biometric_confidence?: number;
  biometric_verified_at?: string | null;
  kyc_tier?: 'tier_1' | 'tier_2' | 'tier_3';
  nin_hash?: string | null;
  location_permission_status?: 'unknown' | 'granted' | 'denied';
  last_location_label?: string | null;
  last_location_at?: string | null;
  created_at?: string;
}

export interface TrustRadarBadge {
  status: 'safe' | 'provisional' | 'unsafe';
  label: string;
  color: string;
  bg: string;
  icon: string;
  description: string;
}

export interface TrustRadarResult {
  score: number;
  status: 'safe' | 'provisional' | 'unsafe';
  badge: TrustRadarBadge;
  openDisputes?: number;
  completedDeals?: number;
  canCreateDeals: boolean;
  warningBanner?: string | null;
  isDojahVerified?: boolean;
}

export interface AuthSession {
  user: User;
  business: Business | null;
  available_businesses: Business[];
  active_persona?: 'buyer' | 'seller';
  trust_radar?: TrustRadarResult | null;
  active_warnings?: SafetyWarning[];
  token: string;
}
