import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv, BillingEnforcementMode, ManualPlanGrant } from '../config/env.schema';
import type { PrismaService } from '../database/prisma.service';

export type SapoPlanTier = 'free' | 'paid';

export type SapoFeatureKey =
  | 'core_widgets'
  | 'qna'
  | 'media_upload'
  | 'ai_reply'
  | 'ai_highlights'
  | 'outbound_webhooks';

export type EntitlementSource = 'manual' | 'billing' | 'subscription' | 'none';

export interface SapoEntitlementResolution {
  storeDomain: string;
  /** Effective plan after applying BILLING_ENFORCEMENT_MODE. */
  plan: SapoPlanTier;
  /** Underlying plan strictly from grants/billing/subscription records (ignores shadow override). */
  rawPlan: SapoPlanTier;
  source: EntitlementSource;
  enforcementMode: BillingEnforcementMode;
  /** Effective unlock flag exposed to admin UI / session probe. */
  featuresUnlocked: boolean;
  /** True when the shop is Free and would be blocked if enforcementMode were switched to `enforce`. */
  wouldBlockInEnforce: boolean;
  expiresAt: number | null;
  /** Effective feature flags (all paid features allowed in shadow mode). */
  features: Record<SapoFeatureKey, boolean>;
  /** Strict feature flags based purely on rawPlan. */
  rawFeatures: Record<SapoFeatureKey, boolean>;
}

const PAID_PLAN_NAMES = new Set([
  'paid',
  'pro',
  'super',
  'super_heavy',
  'superheavy',
  'super heavy',
  'plus',
  'premium',
  'growth',
  'enterprise',
]);

export const normalizeSapoPlanTier = (plan: unknown): SapoPlanTier => {
  if (typeof plan !== 'string') return 'free';
  const clean = plan.trim().toLowerCase();
  return PAID_PLAN_NAMES.has(clean) ? 'paid' : 'free';
};

export const normalizeStoreDomainKey = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    ?.split('?')[0]
    ?.replace(/\.$/, '') ?? '';
};

export const parseBillingEnforcementMode = (value: unknown): BillingEnforcementMode => {
  const clean = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return clean === 'enforce' ? 'enforce' : 'shadow';
};

/**
 * Fail-closed parser for MANUAL_PLAN_GRANTS (JSON array of `{ storeDomain, plan, expires_at, note }`).
 * Malformed JSON, non-arrays, invalid domains, unsupported plans, or invalid timestamps are silently dropped.
 */
export const parseManualPlanGrants = (value: unknown): ManualPlanGrant[] => {
  if (Array.isArray(value)) {
    return validateManualGrantEntries(value);
  }
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return validateManualGrantEntries(parsed);
};

const validateManualGrantEntries = (entries: unknown[]): ManualPlanGrant[] => {
  const grants: ManualPlanGrant[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const storeDomain = normalizeStoreDomainKey(item.storeDomain ?? item.shopDomain ?? item.domain);
    const plan = normalizeSapoPlanTier(item.plan);
    const expiresAt =
      typeof item.expires_at === 'string'
        ? Date.parse(item.expires_at)
        : typeof item.expires_at === 'number'
          ? item.expires_at
          : typeof item.expiresAt === 'string'
            ? Date.parse(item.expiresAt)
            : typeof item.expiresAt === 'number'
              ? item.expiresAt
              : NaN;
    if (!storeDomain || !storeDomain.includes('.') || plan !== 'paid' || !Number.isFinite(expiresAt)) {
      continue;
    }
    const noteRaw = typeof item.note === 'string' ? item.note.trim() : '';
    grants.push({
      storeDomain,
      plan: 'paid',
      expires_at: expiresAt,
      note: noteRaw.slice(0, 200),
    });
  }
  return grants;
};

export const getFeaturesForPlan = (plan: SapoPlanTier): Record<SapoFeatureKey, boolean> => {
  const isPaid = plan === 'paid';
  return {
    core_widgets: true,
    qna: true,
    media_upload: true,
    ai_reply: isPaid,
    ai_highlights: isPaid,
    outbound_webhooks: isPaid,
  };
};

const toEpochMs = (value: unknown): number | null => {
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const t = Date.parse(value);
    return Number.isFinite(t) ? t : null;
  }
  return null;
};

const isPaidRecordActive = (
  record: { plan?: unknown; isActive?: unknown; isPaid?: unknown; status?: unknown; expiresAt?: unknown } | null | undefined,
  nowMs: number,
): { paid: boolean; expiresAt: number | null } => {
  if (!record) return { paid: false, expiresAt: null };
  const tier = normalizeSapoPlanTier(record.plan);
  const status = typeof record.status === 'string' ? record.status.trim().toLowerCase() : 'active';
  const expiresAt = toEpochMs(record.expiresAt);
  const notExpired = expiresAt === null || expiresAt > nowMs;
  const activeFlag = record.isActive === true;
  const paidFlag = record.isPaid === true;
  const statusAllowed = !['canceled', 'cancelled', 'expired', 'declined', 'uninstalled', 'inactive'].includes(status);
  const paid = tier === 'paid' && activeFlag && paidFlag && statusAllowed && notExpired;
  return { paid, expiresAt };
};

export const findActiveManualGrant = (
  grants: readonly ManualPlanGrant[],
  storeDomain: string,
  nowMs: number,
): ManualPlanGrant | null => {
  const normalized = normalizeStoreDomainKey(storeDomain);
  if (!normalized) return null;
  let best: ManualPlanGrant | null = null;
  for (const grant of grants) {
    if (grant.storeDomain === normalized && grant.plan === 'paid' && nowMs < grant.expires_at) {
      if (!best || grant.expires_at > best.expires_at) {
        best = grant;
      }
    }
  }
  return best;
};

@Injectable()
export class EntitlementService {
  private readonly logger = new Logger(EntitlementService.name);

  constructor(
    @Inject(APP_ENV) private readonly env: Pick<AppEnv, 'BILLING_ENFORCEMENT_MODE' | 'MANUAL_PLAN_GRANTS'>,
    private readonly prisma: PrismaService,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get enforcementMode(): BillingEnforcementMode {
    return parseBillingEnforcementMode(this.env.BILLING_ENFORCEMENT_MODE);
  }

  async resolveEntitlement(storeDomain: string): Promise<SapoEntitlementResolution> {
    const normalized = normalizeStoreDomainKey(storeDomain);
    const nowMs = this.now();
    const mode = this.enforcementMode;

    let rawPlan: SapoPlanTier = 'free';
    let source: EntitlementSource = 'none';
    let expiresAt: number | null = null;

    const manualGrant = findActiveManualGrant(this.env.MANUAL_PLAN_GRANTS ?? [], normalized, nowMs);
    if (manualGrant) {
      rawPlan = 'paid';
      source = 'manual';
      expiresAt = manualGrant.expires_at;
    } else if (normalized) {
      const billing = await this.prisma.shopBilling
        ?.findUnique({ where: { storeDomain: normalized } })
        .catch(() => null);
      const billingCheck = isPaidRecordActive(billing, nowMs);
      if (billingCheck.paid) {
        rawPlan = 'paid';
        source = 'billing';
        expiresAt = billingCheck.expiresAt;
      } else {
        const snapshot = await this.prisma.subscriptionSnapshot
          ?.findFirst({
            where: { storeDomain: normalized },
            orderBy: { syncedAt: 'desc' },
          })
          .catch(() => null);
        const snapCheck = isPaidRecordActive(snapshot, nowMs);
        if (snapCheck.paid) {
          rawPlan = 'paid';
          source = 'subscription';
          expiresAt = snapCheck.expiresAt;
        }
      }
    }

    const rawFeatures = getFeaturesForPlan(rawPlan);
    const effectivePlan: SapoPlanTier = mode === 'shadow' ? 'paid' : rawPlan;
    const features = mode === 'shadow' ? getFeaturesForPlan('paid') : rawFeatures;
    const featuresUnlocked = effectivePlan === 'paid';
    const wouldBlockInEnforce = mode === 'shadow' && rawPlan === 'free';

    return {
      storeDomain: normalized,
      plan: effectivePlan,
      rawPlan,
      source,
      enforcementMode: mode,
      featuresUnlocked,
      wouldBlockInEnforce,
      expiresAt,
      features,
      rawFeatures,
    };
  }

  async isFeatureAllowed(storeDomain: string, feature: SapoFeatureKey): Promise<boolean> {
    const resolution = await this.resolveEntitlement(storeDomain);
    if (resolution.rawFeatures[feature]) return true;
    if (resolution.enforcementMode === 'shadow') {
      this.logger.warn(
        `[billing:shadow] store=${resolution.storeDomain} feature=${feature} rawPlan=${resolution.rawPlan} would be blocked in enforce mode`,
      );
      return true;
    }
    return false;
  }

  async assertFeatureAllowed(storeDomain: string, feature: SapoFeatureKey): Promise<SapoEntitlementResolution> {
    const resolution = await this.resolveEntitlement(storeDomain);
    if (resolution.rawFeatures[feature]) return resolution;

    if (resolution.enforcementMode === 'shadow') {
      this.logger.warn(
        `[billing:shadow] store=${resolution.storeDomain} feature=${feature} rawPlan=${resolution.rawPlan} allowed via shadow mode`,
      );
      return resolution;
    }

    throw new ForbiddenException({
      code: 'plan_upgrade_required',
      feature,
      plan: resolution.rawPlan,
      enforcementMode: resolution.enforcementMode,
      message: `Tính năng "${feature}" yêu cầu gói trả phí (hiện tại: ${resolution.rawPlan}).`,
    });
  }
}
