import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import {
  EntitlementService,
  getFeaturesForPlan,
  normalizeSapoPlanTier,
  parseBillingEnforcementMode,
  parseManualPlanGrants,
} from '../src/core/billing/entitlement.service';
import { AiController } from '../src/core/ai/ai.controller';
import { PublicReviewController } from '../src/core/review/public-review.controller';
import { OutboundWebhookController } from '../src/core/outbound/outbound-webhook.controller';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
const STORE = 'demo-shop.mysapo.net';

type MockDbOptions = {
  billing?: Record<string, unknown> | null;
  snapshot?: Record<string, unknown> | null;
};

const makeService = (
  options: {
    mode?: 'shadow' | 'enforce';
    grantsRaw?: string;
    db?: MockDbOptions;
    now?: number;
  } = {},
) => {
  const prisma = {
    shopBilling: {
      findUnique: vi.fn().mockResolvedValue(options.db?.billing ?? null),
    },
    subscriptionSnapshot: {
      findFirst: vi.fn().mockResolvedValue(options.db?.snapshot ?? null),
    },
  };
  const env = {
    BILLING_ENFORCEMENT_MODE: options.mode ?? 'shadow',
    MANUAL_PLAN_GRANTS: parseManualPlanGrants(options.grantsRaw ?? '[]'),
  };
  const service = new EntitlementService(env, prisma as never, () => options.now ?? NOW);
  return { service, prisma };
};

describe('Sapo Billing / Entitlement helpers', () => {
  it('parses enforcement mode safely with shadow default', () => {
    expect(parseBillingEnforcementMode(undefined)).toBe('shadow');
    expect(parseBillingEnforcementMode('')).toBe('shadow');
    expect(parseBillingEnforcementMode('SHADOW')).toBe('shadow');
    expect(parseBillingEnforcementMode('enforce')).toBe('enforce');
    expect(parseBillingEnforcementMode('ENFORCE')).toBe('enforce');
    expect(parseBillingEnforcementMode('invalid')).toBe('shadow');
  });

  it('normalizes plan tiers into free vs paid', () => {
    expect(normalizeSapoPlanTier(undefined)).toBe('free');
    expect(normalizeSapoPlanTier('Free')).toBe('free');
    expect(normalizeSapoPlanTier('starter')).toBe('free');
    expect(normalizeSapoPlanTier('paid')).toBe('paid');
    expect(normalizeSapoPlanTier('Pro')).toBe('paid');
    expect(normalizeSapoPlanTier('super_heavy')).toBe('paid');
  });

  it('parses MANUAL_PLAN_GRANTS fail-closed and drops malformed entries', () => {
    expect(parseManualPlanGrants(undefined)).toEqual([]);
    expect(parseManualPlanGrants('not-json')).toEqual([]);
    expect(parseManualPlanGrants('{"storeDomain":"a.mysapo.net"}')).toEqual([]);

    const mixed = JSON.stringify([
      { storeDomain: 'HTTPS://Shop-A.mysapo.net/', plan: 'pro', expires_at: '2030-01-01T00:00:00.000Z', note: 'vip' },
      { storeDomain: 'nodot', plan: 'paid', expires_at: '2030-01-01T00:00:00.000Z' },
      { storeDomain: 'shop-b.mysapo.net', plan: 'free', expires_at: '2030-01-01T00:00:00.000Z' },
      { storeDomain: 'shop-c.mysapo.net', plan: 'paid', expires_at: 'bad-date' },
      { shopDomain: 'shop-d.mysapo.net', plan: 'super_heavy', expires_at: 1_900_000_000_000 },
      null,
    ]);

    expect(parseManualPlanGrants(mixed)).toEqual([
      {
        storeDomain: 'shop-a.mysapo.net',
        plan: 'paid',
        expires_at: Date.parse('2030-01-01T00:00:00.000Z'),
        note: 'vip',
      },
      {
        storeDomain: 'shop-d.mysapo.net',
        plan: 'paid',
        expires_at: 1_900_000_000_000,
        note: '',
      },
    ]);
  });

  it('separates free core features from paid premium features', () => {
    expect(getFeaturesForPlan('free')).toEqual({
      core_widgets: true,
      qna: true,
      media_upload: true,
      ai_reply: false,
      ai_highlights: false,
      outbound_webhooks: false,
    });
    expect(getFeaturesForPlan('paid')).toEqual({
      core_widgets: true,
      qna: true,
      media_upload: true,
      ai_reply: true,
      ai_highlights: true,
      outbound_webhooks: true,
    });
  });
});

describe('EntitlementService — shadow mode (safe default)', () => {
  it('identifies a free shop accurately while keeping paid features allowed with wouldBlockInEnforce=true', async () => {
    const { service } = makeService({ mode: 'shadow' });
    const res = await service.resolveEntitlement(STORE);

    expect(res).toMatchObject({
      storeDomain: STORE,
      rawPlan: 'free',
      plan: 'paid',
      source: 'none',
      enforcementMode: 'shadow',
      featuresUnlocked: true,
      wouldBlockInEnforce: true,
    });
    expect(res.rawFeatures.ai_reply).toBe(false);
    expect(res.features.ai_reply).toBe(true);

    expect(await service.isFeatureAllowed(STORE, 'ai_highlights')).toBe(true);
    await expect(service.assertFeatureAllowed(STORE, 'ai_reply')).resolves.toMatchObject({
      rawPlan: 'free',
      wouldBlockInEnforce: true,
    });
  });
});

describe('EntitlementService — enforce mode', () => {
  it('blocks free shops from paid features (403) while keeping free core features open', async () => {
    const { service } = makeService({ mode: 'enforce' });
    const res = await service.resolveEntitlement(STORE);

    expect(res).toMatchObject({
      storeDomain: STORE,
      rawPlan: 'free',
      plan: 'free',
      source: 'none',
      enforcementMode: 'enforce',
      featuresUnlocked: false,
      wouldBlockInEnforce: false,
    });

    expect(await service.isFeatureAllowed(STORE, 'core_widgets')).toBe(true);
    expect(await service.isFeatureAllowed(STORE, 'qna')).toBe(true);
    expect(await service.isFeatureAllowed(STORE, 'ai_highlights')).toBe(false);

    await expect(service.assertFeatureAllowed(STORE, 'core_widgets')).resolves.toMatchObject({ plan: 'free' });
    await expect(service.assertFeatureAllowed(STORE, 'ai_reply')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.assertFeatureAllowed(STORE, 'ai_highlights')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.assertFeatureAllowed(STORE, 'outbound_webhooks')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('unlocks paid features when ShopBilling is active, paid, and unexpired', async () => {
    const { service } = makeService({
      mode: 'enforce',
      db: {
        billing: {
          plan: 'pro',
          status: 'active',
          isActive: true,
          isPaid: true,
          expiresAt: new Date(NOW + 7 * DAY),
        },
      },
    });
    const res = await service.resolveEntitlement(STORE);
    expect(res).toMatchObject({
      rawPlan: 'paid',
      plan: 'paid',
      source: 'billing',
      featuresUnlocked: true,
    });
    await expect(service.assertFeatureAllowed(STORE, 'ai_reply')).resolves.toMatchObject({ plan: 'paid' });
  });

  it('fails closed to free when ShopBilling is expired or canceled', async () => {
    const expired = makeService({
      mode: 'enforce',
      db: {
        billing: {
          plan: 'pro',
          status: 'active',
          isActive: true,
          isPaid: true,
          expiresAt: new Date(NOW - 1000),
        },
      },
    }).service;
    expect((await expired.resolveEntitlement(STORE)).plan).toBe('free');
    await expect(expired.assertFeatureAllowed(STORE, 'ai_highlights')).rejects.toBeInstanceOf(ForbiddenException);

    const canceled = makeService({
      mode: 'enforce',
      db: {
        billing: {
          plan: 'pro',
          status: 'canceled',
          isActive: true,
          isPaid: true,
          expiresAt: new Date(NOW + DAY),
        },
      },
    }).service;
    expect((await canceled.resolveEntitlement(STORE)).plan).toBe('free');
  });

  it('falls back to latest active SubscriptionSnapshot when ShopBilling is absent', async () => {
    const { service } = makeService({
      mode: 'enforce',
      db: {
        billing: null,
        snapshot: {
          plan: 'super',
          status: 'active',
          isActive: true,
          isPaid: true,
          expiresAt: new Date(NOW + DAY),
        },
      },
    });
    expect(await service.resolveEntitlement(STORE)).toMatchObject({
      plan: 'paid',
      source: 'subscription',
      featuresUnlocked: true,
    });
  });

  it('honors live MANUAL_PLAN_GRANTS and ignores expired or other-store grants', async () => {
    const activeGrants = JSON.stringify([
      { storeDomain: STORE, plan: 'super', expires_at: new Date(NOW + DAY).toISOString(), note: 'partner' },
    ]);
    const activeSvc = makeService({ mode: 'enforce', grantsRaw: activeGrants }).service;
    expect(await activeSvc.resolveEntitlement(STORE)).toMatchObject({
      plan: 'paid',
      rawPlan: 'paid',
      source: 'manual',
      featuresUnlocked: true,
    });
    expect(await activeSvc.isFeatureAllowed(STORE, 'ai_reply')).toBe(true);

    const expiredGrants = JSON.stringify([
      { storeDomain: STORE, plan: 'super', expires_at: new Date(NOW - DAY).toISOString(), note: 'old' },
    ]);
    const expiredSvc = makeService({ mode: 'enforce', grantsRaw: expiredGrants }).service;
    expect((await expiredSvc.resolveEntitlement(STORE)).plan).toBe('free');

    const otherStoreGrants = JSON.stringify([
      { storeDomain: 'other.mysapo.net', plan: 'paid', expires_at: new Date(NOW + DAY).toISOString() },
    ]);
    const otherSvc = makeService({ mode: 'enforce', grantsRaw: otherStoreGrants }).service;
    expect((await otherSvc.resolveEntitlement(STORE)).plan).toBe('free');
  });
});

describe('Controller integration with EntitlementService', () => {
  it('gates AiController, OutboundWebhookController and PublicReviewController highlights in enforce vs shadow mode', async () => {
    const suggestReply = vi.fn().mockResolvedValue({ suggestion: 'Cảm ơn bạn', model: 'm' });
    const generateAdmin = vi.fn().mockResolvedValue({ status: 'generated' });
    const getPublic = vi.fn().mockResolvedValue({ summary: 'Tốt', pros: [], cons: [], review_count: 5, updated_at: NOW });
    const createHook = vi.fn().mockResolvedValue({ id: 'wh_1' });

    const enforceEnt = makeService({ mode: 'enforce' }).service;
    const aiEnforce = new AiController(
      { suggestReply, workersAiAvailable: true, model: 'm' } as never,
      { generateAdmin } as never,
      enforceEnt,
    );
    await expect(
      aiEnforce.replySuggestion({ content: 'tốt', rating: 5 } as never, { storeDomain: STORE }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      aiEnforce.generateHighlights({ productId: '123' } as never, { storeDomain: STORE }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(suggestReply).not.toHaveBeenCalled();
    expect(generateAdmin).not.toHaveBeenCalled();

    const pubEnforce = new PublicReviewController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { getPublic } as never,
      enforceEnt,
    );
    expect(await pubEnforce.getHighlights('123', STORE, undefined)).toEqual({ data: null });
    expect(getPublic).not.toHaveBeenCalled();

    const hooksEnforce = new OutboundWebhookController({ create: createHook } as never, enforceEnt);
    await expect(
      hooksEnforce.create({ url: 'https://example.com', events: ['review.created'] } as never, { storeDomain: STORE }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Shadow mode allows through without throwing
    const shadowEnt = makeService({ mode: 'shadow' }).service;
    const aiShadow = new AiController(
      { suggestReply, workersAiAvailable: true, model: 'm' } as never,
      { generateAdmin } as never,
      shadowEnt,
    );
    await expect(
      aiShadow.replySuggestion({ content: 'tốt', rating: 5 } as never, { storeDomain: STORE }),
    ).resolves.toEqual({ data: { suggestion: 'Cảm ơn bạn', model: 'm' } });

    const pubShadow = new PublicReviewController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { getPublic } as never,
      shadowEnt,
    );
    expect(await pubShadow.getHighlights('123', STORE, undefined)).toMatchObject({ data: { summary: 'Tốt' } });
  });
});
