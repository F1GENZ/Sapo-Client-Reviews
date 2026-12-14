import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  classifyShopDomainKind,
  DEFAULT_PLAN_PRICE_VND,
  extractStoreProfile,
  formatFallbackShopName,
  readStoreProfile,
  STORE_PROFILE_METADATA_KEY,
} from '../src/core/sapo/store-profile';
import { SapoService } from '../src/core/sapo/sapo.service';
import { TokenEncryptionService } from '../src/core/sapo/token-encryption.service';
import { ShopDomainService } from '../src/core/sapo/shop-domain.service';
import { WebhookService } from '../src/core/sapo/webhook.service';
import { HmacVerifierService } from '../src/core/sapo/hmac-verifier.service';
import { EntitlementService } from '../src/core/billing/entitlement.service';
import type { AppEnv } from '../src/core/config/env.schema';

const STORE_DOMAIN = 'testpartnership.mysapo.net';
const PRIMARY_DOMAIN = 'shop.testpartner.vn';
const EXTRA_DOMAIN = 'promo.testpartner.vn';
const TEST_CLIENT_SECRET = 'test-client-secret-fixture';
const TEST_ENCRYPTION_KEY = 'a'.repeat(64);

const makeEnv = (overrides: Partial<AppEnv> = {}): AppEnv =>
  ({
    NODE_ENV: 'test',
    FRONTEND_URL: 'https://reviews-sapo.f1genz.dev',
    API_BASE_URL: 'https://api-sapo-reviews.f1genz.dev',
    SAPO_CLIENT_ID: 'client-id-123',
    SAPO_CLIENT_SECRET: TEST_CLIENT_SECRET,
    SAPO_SCOPE: 'read_products,write_products,read_orders,write_content,read_script_tags,write_script_tags',
    SAPO_INSTALL_CALLBACK_URL: 'https://api-sapo-reviews.f1genz.dev/api/oauth/install/callback',
    SAPO_LOGIN_CALLBACK_URL: 'https://api-sapo-reviews.f1genz.dev/api/oauth/install/login/callback',
    DATA_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    APP_SESSION_SECRET: 'b'.repeat(64),
    BILLING_ENFORCEMENT_MODE: 'shadow',
    MANUAL_PLAN_GRANTS: [],
    ...overrides,
  }) as AppEnv;

type FakeDbState = {
  install: Record<string, unknown> | null;
  shopDomains: Map<string, Record<string, unknown>>;
  webhookEvents: Map<string, Record<string, unknown>>;
};

const makeFakePrisma = (initialInstall: Record<string, unknown> | null = null) => {
  const state: FakeDbState = {
    install: initialInstall ? { ...initialInstall } : null,
    shopDomains: new Map(),
    webhookEvents: new Map(),
  };

  const prisma = {
    state,
    shop: {
      upsert: vi.fn(async ({ where }: { where: { storeDomain: string } }) => ({
        id: 'shop_1',
        storeDomain: where.storeDomain,
      })),
    },
    appInstall: {
      findUnique: vi.fn(async ({ where }: { where: { storeDomain?: string } }) => {
        if (!state.install) return null;
        if (where.storeDomain && state.install.storeDomain !== where.storeDomain) return null;
        return { ...state.install };
      }),
      upsert: vi.fn(async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
        if (!state.install) {
          state.install = {
            id: 'inst_1',
            createdAt: new Date('2026-12-01T00:00:00.000Z'),
            updatedAt: new Date('2026-12-01T00:00:00.000Z'),
            metadata: null,
            webhookRegistrationStatus: 'registered',
            ...create,
          };
        } else {
          state.install = {
            ...state.install,
            ...update,
            lifecycleGeneration: Number(state.install.lifecycleGeneration ?? 0) + 1,
            tokenVersion: Number(state.install.tokenVersion ?? 0) + 1,
          };
        }
        return { ...state.install };
      }),
    },
    shopDomain: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      upsert: vi.fn(async ({ where, create, update }: { where: { id: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const existing = state.shopDomains.get(where.id);
        const next = existing
          ? { ...existing, ...update, updatedAt: new Date() }
          : { ...create, updatedAt: new Date() };
        state.shopDomains.set(where.id, next);
        return next;
      }),
      findMany: vi.fn(async ({ where }: { where?: { storeDomain?: string; active?: boolean } }) =>
        Array.from(state.shopDomains.values()).filter(
          (row) =>
            (!where?.storeDomain || row.storeDomain === where.storeDomain) &&
            (where?.active === undefined || row.active === where.active),
        ),
      ),
      findFirst: vi.fn(async ({ where }: { where?: { domain?: string; storeDomain?: string; active?: boolean } }) =>
        Array.from(state.shopDomains.values()).find(
          (row) =>
            (!where?.domain || row.domain === where.domain) &&
            (!where?.storeDomain || row.storeDomain === where.storeDomain) &&
            (where?.active === undefined || row.active === where.active),
        ) ?? null,
      ),
    },
    shopBilling: {
      findUnique: vi.fn(async () => null),
    },
    subscriptionSnapshot: {
      findFirst: vi.fn(async () => null),
    },
    webhookEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { id: `evt_${state.webhookEvents.size + 1}`, ...data };
        state.webhookEvents.set(String(row.id), row);
        return { id: String(row.id), status: String(row.status ?? 'received') };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = state.webhookEvents.get(where.id) ?? { id: where.id };
        const next = { ...existing, ...data };
        state.webhookEvents.set(where.id, next);
        return next;
      }),
    },
    $transaction: vi.fn(async (ops: Array<Promise<unknown>>) => Promise.all(ops)),
    $queryRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      const key = String(values[0] ?? '');
      const patch = JSON.parse(String(values[2] ?? '{}')) as Record<string, unknown>;
      const targetDomain = String(values[3] ?? '');
      if (!state.install || state.install.storeDomain !== targetDomain) return [];
      const currentMeta =
        state.install.metadata && typeof state.install.metadata === 'object' && !Array.isArray(state.install.metadata)
          ? { ...(state.install.metadata as Record<string, unknown>) }
          : {};
      const currentSub =
        currentMeta[key] && typeof currentMeta[key] === 'object' && !Array.isArray(currentMeta[key])
          ? { ...(currentMeta[key] as Record<string, unknown>) }
          : {};
      const mergedSub = { ...currentSub, ...patch };
      currentMeta[key] = mergedSub;
      state.install = { ...state.install, metadata: currentMeta };
      return [{ value: mergedSub }];
    }),
  };

  return prisma;
};

const makeRedisStub = () => {
  const store = new Map<string, unknown>();
  return {
    get: vi.fn(async <T>(key: string) => (store.get(key) as T) ?? null),
    set: vi.fn(async (key: string, value: unknown) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
  };
};

describe('store-profile helpers', () => {
  it('extracts store profile from flat and wrapped Sapo payloads without empty overwrites', () => {
    expect(
      extractStoreProfile({
        id: 1,
        name: '  Test Partnership Store  ',
        domain: 'https://www.shop.testpartner.vn/',
        email: 'owner@testpartner.vn',
      }),
    ).toEqual({
      name: 'Test Partnership Store',
      primaryDomain: 'shop.testpartner.vn',
      email: 'owner@testpartner.vn',
    });

    expect(
      extractStoreProfile({
        store: {
          name: 'Cửa Hàng Sapo',
          primary_domain: 'cuahang.vn',
          email: '',
        },
      }),
    ).toEqual({
      name: 'Cửa Hàng Sapo',
      primaryDomain: 'cuahang.vn',
    });
  });

  it('classifies ShopDomain.kind into mysapo, primary, and custom accurately', () => {
    expect(classifyShopDomainKind(STORE_DOMAIN, STORE_DOMAIN)).toBe('mysapo');
    expect(classifyShopDomainKind(STORE_DOMAIN, PRIMARY_DOMAIN)).toBe('mysapo');
    expect(classifyShopDomainKind(PRIMARY_DOMAIN, PRIMARY_DOMAIN)).toBe('primary');
    expect(classifyShopDomainKind(EXTRA_DOMAIN, PRIMARY_DOMAIN)).toBe('custom');
  });

  it('builds a clean fallback display name from storeDomain', () => {
    expect(formatFallbackShopName('f1genz-seafoods.mysapo.net')).toBe('F1genz Seafoods');
    expect(formatFallbackShopName('testpartnership.mysapo.net')).toBe('Testpartnership');
  });
});

describe('SapoService storeProfile persistence & GET /api/app/session contract', () => {
  const buildSapoService = (options: {
    env?: AppEnv;
    prisma: ReturnType<typeof makeFakePrisma>;
    sapoApi?: Record<string, unknown>;
    entitlement?: EntitlementService;
  }) => {
    const env = options.env ?? makeEnv();
    const redis = makeRedisStub();
    const shopDomains = new ShopDomainService(redis as never, options.prisma as never);
    const tokenEncryption = new TokenEncryptionService(env);
    const sapoApi = {
      exchangeCode: vi.fn(async () => ({ access_token: 'fixture-access-token' })),
      getShop: vi.fn(async () => ({
        id: 42,
        name: 'Cửa hàng Test Partnership',
        domain: PRIMARY_DOMAIN,
        email: 'hi@testpartner.vn',
        domains: [STORE_DOMAIN, PRIMARY_DOMAIN, EXTRA_DOMAIN],
      })),
      ...options.sapoApi,
    };
    const oauthState = {
      consume: vi.fn(async (_state: string | undefined, flow: 'install' | 'login') => ({
        flow,
        storeDomain: STORE_DOMAIN,
        redirectTo: '/dashboard',
        createdAt: Date.now(),
      })),
    };
    const sessionService = {
      createHandoff: vi.fn(async (storeDomain: string, redirectTo?: string) => ({
        handoffCode: 'sapo_handoff_test',
        storeDomain,
        redirectTo: redirectTo ?? '/dashboard',
      })),
    };
    const lifecycleLocks = {
      acquireLifecycleLock: vi.fn(async () => ({ key: 'lock', token: 'tok' })),
      release: vi.fn(async () => undefined),
    };
    const entitlement = options.entitlement ?? new EntitlementService(env, options.prisma as never);

    const service = new SapoService(
      env,
      options.prisma as never,
      oauthState as never,
      sapoApi as never,
      sessionService as never,
      tokenEncryption,
      shopDomains,
      lifecycleLocks as never,
      { registerForInstall: vi.fn(async () => ({ status: 'registered' })) } as never,
      { writeStorefrontConfig: vi.fn(async () => undefined) } as never,
      { backfillStore: vi.fn(async () => undefined) } as never,
      { ensure: vi.fn(async () => undefined) } as never,
      undefined,
      entitlement,
    );

    return { service, sapoApi, tokenEncryption };
  };

  it('persists store_profile into AppInstall.metadata without clobbering existing keys and classifies ShopDomain kinds on install', async () => {
    const prisma = makeFakePrisma({
      id: 'inst_1',
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      status: 'active',
      featuresUnlocked: true,
      lifecycleGeneration: 1,
      tokenVersion: 1,
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      installedAt: new Date('2026-12-01T08:00:00.000Z'),
      metadata: {
        widget_config: { accentColor: '#2563eb' },
      },
    });

    const { service } = buildSapoService({ prisma });
    await service.processInstallCallback('oauth_code_1', 'state_1');

    const meta = prisma.state.install?.metadata as Record<string, unknown>;
    expect(meta.widget_config).toEqual({ accentColor: '#2563eb' });
    const profile = readStoreProfile(meta);
    expect(profile).toMatchObject({
      name: 'Cửa hàng Test Partnership',
      primaryDomain: PRIMARY_DOMAIN,
      email: 'hi@testpartner.vn',
    });

    expect(prisma.state.shopDomains.get(`${STORE_DOMAIN}:${STORE_DOMAIN}`)?.kind).toBe('mysapo');
    expect(prisma.state.shopDomains.get(`${STORE_DOMAIN}:${PRIMARY_DOMAIN}`)?.kind).toBe('primary');
    expect(prisma.state.shopDomains.get(`${STORE_DOMAIN}:${EXTRA_DOMAIN}`)?.kind).toBe('custom');
  });

  it('refreshes store_profile during processLoginCallback', async () => {
    const prisma = makeFakePrisma({
      id: 'inst_1',
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      status: 'active',
      featuresUnlocked: true,
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      metadata: { widget_config: { reviewLayout: 'grid' } },
    });

    const { service } = buildSapoService({
      prisma,
      sapoApi: {
        getShop: vi.fn(async () => ({
          id: 42,
          name: 'Tên Mới Sau Login',
          domain: PRIMARY_DOMAIN,
          email: 'login@testpartner.vn',
        })),
      },
    });

    await service.processLoginCallback('oauth_code_2', 'state_2');
    const meta = prisma.state.install?.metadata as Record<string, unknown>;
    expect(meta.widget_config).toEqual({ reviewLayout: 'grid' });
    expect(readStoreProfile(meta)).toMatchObject({
      name: 'Tên Mới Sau Login',
      primaryDomain: PRIMARY_DOMAIN,
      email: 'login@testpartner.vn',
    });
  });

  it('returns enriched /api/app/session fields and accurate billingStatus across shadow, paid, and enforce modes', async () => {
    const originalCreatedAt = new Date('2026-12-01T08:00:00.000Z');
    const reinstalledAt = new Date('2026-12-05T10:30:00.000Z');
    const baseInstall = {
      id: 'inst_1',
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      status: 'active',
      featuresUnlocked: true,
      webhookRegistrationStatus: 'registered',
      createdAt: originalCreatedAt,
      installedAt: reinstalledAt,
      metadata: {
        [STORE_PROFILE_METADATA_KEY]: {
          name: 'F1GENZ Demo Sapo',
          primaryDomain: PRIMARY_DOMAIN,
          email: 'demo@testpartner.vn',
          updatedAt: '2026-12-05T10:30:00.000Z',
        },
      },
    };

    // 1. Shadow mode + free rawPlan => billingStatus = 'shadow_active'
    const shadowPrisma = makeFakePrisma(baseInstall);
    const { service: shadowSvc, sapoApi: shadowApi } = buildSapoService({
      env: makeEnv({ BILLING_ENFORCEMENT_MODE: 'shadow' }),
      prisma: shadowPrisma,
    });
    const shadowProbe = await shadowSvc.getSessionProbe(STORE_DOMAIN);
    expect(shadowProbe).toMatchObject({
      storeDomain: STORE_DOMAIN,
      shopName: 'F1GENZ Demo Sapo',
      primaryDomain: PRIMARY_DOMAIN,
      sapoAdminUrl: `https://${STORE_DOMAIN}/admin`,
      storefrontUrl: `https://${PRIMARY_DOMAIN}`,
      installedAt: reinstalledAt.toISOString(),
      planPriceVnd: DEFAULT_PLAN_PRICE_VND,
      billingStatus: 'shadow_active',
      status: 'active',
      featuresUnlocked: true,
      plan: 'paid',
      rawPlan: 'free',
      billingEnforcementMode: 'shadow',
      webhookStatus: 'registered',
    });
    expect(shadowApi.getShop).not.toHaveBeenCalled();

    // 2. Enforce mode + free rawPlan => billingStatus = 'inactive'
    const enforceFreePrisma = makeFakePrisma(baseInstall);
    const { service: enforceFreeSvc } = buildSapoService({
      env: makeEnv({ BILLING_ENFORCEMENT_MODE: 'enforce' }),
      prisma: enforceFreePrisma,
    });
    expect(await enforceFreeSvc.getSessionProbe(STORE_DOMAIN)).toMatchObject({
      billingStatus: 'inactive',
      featuresUnlocked: false,
      rawPlan: 'free',
      planPriceVnd: 119000,
    });

    // 3. Enforce mode + paid grant => billingStatus = 'active'
    const enforcePaidPrisma = makeFakePrisma(baseInstall);
    const { service: enforcePaidSvc } = buildSapoService({
      env: makeEnv({
        BILLING_ENFORCEMENT_MODE: 'enforce',
        MANUAL_PLAN_GRANTS: [
          {
            storeDomain: STORE_DOMAIN,
            plan: 'paid',
            expires_at: Date.now() + 86_400_000,
            note: 'qa',
          },
        ],
      }),
      prisma: enforcePaidPrisma,
    });
    expect(await enforcePaidSvc.getSessionProbe(STORE_DOMAIN)).toMatchObject({
      billingStatus: 'active',
      featuresUnlocked: true,
      rawPlan: 'paid',
      plan: 'paid',
      trialDays: 7,
      trialExpired: false,
      trialRemainingMs: 0,
    });
  });

  it('computes 7-day trial window, remaining countdown, and expiration state from installedAt', async () => {
    const DAY_MS = 86_400_000;
    const recentInstalledAt = new Date(Date.now() - 2 * DAY_MS);
    const activeTrialPrisma = makeFakePrisma({
      id: 'inst_trial_active',
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      status: 'active',
      featuresUnlocked: true,
      createdAt: recentInstalledAt,
      installedAt: recentInstalledAt,
      metadata: {
        [STORE_PROFILE_METADATA_KEY]: {
          name: 'Shop Đang Dùng Thử',
          primaryDomain: PRIMARY_DOMAIN,
        },
      },
    });
    const { service: activeSvc } = buildSapoService({
      env: makeEnv({ TRIAL_DAYS: 7 }),
      prisma: activeTrialPrisma,
    });
    const activeProbe = await activeSvc.getSessionProbe(STORE_DOMAIN);
    expect(activeProbe.trialDays).toBe(7);
    expect(activeProbe.trialExpired).toBe(false);
    expect(activeProbe.trialEndsAt).toBe(new Date(recentInstalledAt.getTime() + 7 * DAY_MS).toISOString());
    expect(Number(activeProbe.trialRemainingMs)).toBeGreaterThan(4 * DAY_MS);
    expect(Number(activeProbe.trialRemainingMs)).toBeLessThanOrEqual(5 * DAY_MS);

    const oldInstalledAt = new Date(Date.now() - 10 * DAY_MS);
    const expiredTrialPrisma = makeFakePrisma({
      id: 'inst_trial_expired',
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      status: 'active',
      featuresUnlocked: true,
      createdAt: oldInstalledAt,
      installedAt: oldInstalledAt,
      metadata: {
        [STORE_PROFILE_METADATA_KEY]: {
          name: 'Shop Hết Hạn Dùng Thử',
          primaryDomain: PRIMARY_DOMAIN,
        },
      },
    });
    const { service: expiredSvc } = buildSapoService({
      env: makeEnv({ TRIAL_DAYS: 7 }),
      prisma: expiredTrialPrisma,
    });
    const expiredProbe = await expiredSvc.getSessionProbe(STORE_DOMAIN);
    expect(expiredProbe.trialDays).toBe(7);
    expect(expiredProbe.trialExpired).toBe(true);
    expect(expiredProbe.trialRemainingMs).toBe(0);
    expect(expiredProbe.trialEndsAt).toBe(new Date(oldInstalledAt.getTime() + 7 * DAY_MS).toISOString());
  });

  it('lazy-fetches getShop once for legacy installs without store_profile and caches it; falls back silently on API failure', async () => {
    const env = makeEnv();
    const enc = new TokenEncryptionService(env).encrypt('sapo_legacy_token_xyz');
    const prisma = makeFakePrisma({
      id: 'inst_legacy',
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      status: 'active',
      featuresUnlocked: true,
      accessTokenCiphertext: enc.ciphertext,
      accessTokenIv: enc.iv,
      accessTokenTag: enc.tag,
      createdAt: new Date('2026-11-15T00:00:00.000Z'),
      metadata: { widget_config: { theme: 'light' } },
    });

    const { service, sapoApi } = buildSapoService({
      env,
      prisma,
      sapoApi: {
        getShop: vi.fn(async () => ({
          id: 99,
          name: 'Shop Cũ Đã Lazy Backfill',
          domain: PRIMARY_DOMAIN,
          email: 'legacy@testpartner.vn',
        })),
      },
    });

    const first = await service.getSessionProbe(STORE_DOMAIN);
    expect(sapoApi.getShop).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({
      shopName: 'Shop Cũ Đã Lazy Backfill',
      primaryDomain: PRIMARY_DOMAIN,
      storefrontUrl: `https://${PRIMARY_DOMAIN}`,
    });
    // Cached in metadata alongside widget_config
    const meta = prisma.state.install?.metadata as Record<string, unknown>;
    expect(meta.widget_config).toEqual({ theme: 'light' });
    expect(readStoreProfile(meta)?.name).toBe('Shop Cũ Đã Lazy Backfill');

    // Second call uses cache, no extra Sapo API call
    const second = await service.getSessionProbe(STORE_DOMAIN);
    expect(sapoApi.getShop).toHaveBeenCalledTimes(1);
    expect(second.shopName).toBe('Shop Cũ Đã Lazy Backfill');

    // Failure case falls back cleanly without throwing
    const failingPrisma = makeFakePrisma({
      id: 'inst_fail',
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      status: 'active',
      featuresUnlocked: true,
      accessTokenCiphertext: enc.ciphertext,
      accessTokenIv: enc.iv,
      accessTokenTag: enc.tag,
      createdAt: new Date('2026-11-15T00:00:00.000Z'),
      metadata: null,
    });
    const { service: failingSvc } = buildSapoService({
      env,
      prisma: failingPrisma,
      sapoApi: {
        getShop: vi.fn(async () => {
          throw new Error('Sapo timeout');
        }),
      },
    });
    const fallbackProbe = await failingSvc.getSessionProbe(STORE_DOMAIN);
    expect(fallbackProbe).toMatchObject({
      storeDomain: STORE_DOMAIN,
      shopName: 'Testpartnership',
      primaryDomain: STORE_DOMAIN,
      sapoAdminUrl: `https://${STORE_DOMAIN}/admin`,
      storefrontUrl: `https://${STORE_DOMAIN}`,
    });
  });
});

describe('WebhookService store/update sync', () => {
  it('syncs store_profile into AppInstall.metadata and updates ShopDomain kinds on store/update webhook', async () => {
    const env = makeEnv();
    const prisma = makeFakePrisma({
      id: 'inst_1',
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      status: 'active',
      lifecycleGeneration: 1,
      metadata: { spam_config: { enabled: true } },
    });
    prisma.state.shopDomains.set(`${STORE_DOMAIN}:${STORE_DOMAIN}`, {
      id: `${STORE_DOMAIN}:${STORE_DOMAIN}`,
      shopId: 'shop_1',
      storeDomain: STORE_DOMAIN,
      domain: STORE_DOMAIN,
      kind: 'custom',
      active: true,
    });

    const redis = makeRedisStub();
    const shopDomains = new ShopDomainService(redis as never, prisma as never);
    const hmacVerifier = new HmacVerifierService(env);
    const webhookService = new WebhookService(
      prisma as never,
      hmacVerifier,
      shopDomains,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const payload = {
      name: 'Tên Site Mới Từ Webhook',
      domain: PRIMARY_DOMAIN,
      email: 'updated@testpartner.vn',
      domains: [STORE_DOMAIN, PRIMARY_DOMAIN, EXTRA_DOMAIN],
    };
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const signature = createHmac('sha256', TEST_CLIENT_SECRET).update(rawBody).digest('base64');

    const res = await webhookService.handle({
      headers: {
        'x-sapo-hmac-sha256': signature,
        'x-sapo-topic': 'store/update',
        'x-sapo-shop-domain': STORE_DOMAIN,
      },
      query: {},
      body: payload,
      rawBody,
    });

    expect(res).toMatchObject({ ok: true, topic: 'store/update', storeDomain: STORE_DOMAIN });
    const meta = prisma.state.install?.metadata as Record<string, unknown>;
    expect(meta.spam_config).toEqual({ enabled: true });
    expect(readStoreProfile(meta)).toMatchObject({
      name: 'Tên Site Mới Từ Webhook',
      primaryDomain: PRIMARY_DOMAIN,
      email: 'updated@testpartner.vn',
    });
    expect(prisma.state.shopDomains.get(`${STORE_DOMAIN}:${STORE_DOMAIN}`)?.kind).toBe('mysapo');
    expect(prisma.state.shopDomains.get(`${STORE_DOMAIN}:${PRIMARY_DOMAIN}`)?.kind).toBe('primary');
    expect(prisma.state.shopDomains.get(`${STORE_DOMAIN}:${EXTRA_DOMAIN}`)?.kind).toBe('custom');
  });
});
