import { SELF, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { SessionService } from '../src/core/sapo/session.service';
import { TokenEncryptionService } from '../src/core/sapo/token-encryption.service';
import { SqliteRedisService } from '../src/db/sqlite-redis';
import type { WorkerEnv } from '../src/env';
import { buildAppEnv } from '../src/env';

const testEnv = env as unknown as WorkerEnv;
const STORE_DOMAIN = 'sec-audit-demo.mysapo.net';
const SHOP_ID = 'shop_sec_audit_01';

const createToken = (gen = 1): { token: string; frontendUrl: string; cookieName: string } => {
  const appEnv = buildAppEnv(testEnv);
  const dummyRedis = {
    get: async () => null,
    set: async () => 'OK',
    del: async () => 0,
    getDel: async () => null,
    scanKeys: async () => [],
  } as unknown as SqliteRedisService;
  const sessions = new SessionService(appEnv, dummyRedis as never);
  return {
    token: sessions.createSessionToken(STORE_DOMAIN, gen),
    frontendUrl: appEnv.FRONTEND_URL,
    cookieName: appEnv.SESSION_COOKIE_NAME,
  };
};

const seedStore = async (lifecycleGeneration = 1): Promise<void> => {
  const importToken = testEnv.MIGRATION_IMPORT_TOKEN || '';
  const resetRes = await SELF.fetch('https://api-sapo-reviews.f1genz.dev/api/internal/import/reset', {
    method: 'POST',
    headers: { Authorization: `Bearer ${importToken}` },
  });
  expect(resetRes.status).toBe(200);

  const appEnv = buildAppEnv(testEnv);
  const enc = new TokenEncryptionService(appEnv).encrypt('sapo_access_token_sec_audit_123456');
  const nowIso = new Date().toISOString();

  for (const batch of [
    {
      table: 'Shop',
      rows: [{ id: SHOP_ID, storeDomain: STORE_DOMAIN, createdAt: nowIso, updatedAt: nowIso }],
    },
    {
      table: 'AppInstall',
      rows: [
        {
          id: 'install_sec_01',
          shopId: SHOP_ID,
          storeDomain: STORE_DOMAIN,
          accessTokenCiphertext: enc.ciphertext,
          accessTokenIv: enc.iv,
          accessTokenTag: enc.tag,
          scope: 'read_products,write_themes',
          status: 'installed',
          lifecycleGeneration,
          tokenVersion: lifecycleGeneration,
          installedAt: nowIso,
          updatedAt: nowIso,
          createdAt: nowIso,
        },
      ],
    },
  ]) {
    const res = await SELF.fetch('https://api-sapo-reviews.f1genz.dev/api/internal/import/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${importToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
    });
    expect(res.status).toBe(200);
  }
};

describe('Security hardening (P1-5, P1-6, P1-7, P2-7)', () => {
  beforeEach(async () => {
    await seedStore(1);
  });

  it('P1-5: rejects DELETE media when session token predates current lifecycleGeneration', async () => {
    const mediaKey = `reviews/${STORE_DOMAIN}/123456/secTestPhoto000001.png`;
    await testEnv.MEDIA_BUCKET?.put(mediaKey, new Uint8Array([1, 2, 3, 4]));

    // Simulate shop uninstall + reinstall raising lifecycleGeneration to 2
    await seedStore(2);

    const stale = createToken(1);
    const staleRes = await SELF.fetch(`https://api-sapo-reviews.f1genz.dev/api/public/media/file/${mediaKey}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${stale.token}`,
        Origin: stale.frontendUrl,
        Referer: `${stale.frontendUrl}/`,
      },
    });
    expect(staleRes.status).toBe(401);
    expect(await testEnv.MEDIA_BUCKET?.get(mediaKey)).not.toBeNull();

    // Current lifecycleGeneration token succeeds
    const fresh = createToken(2);
    const okRes = await SELF.fetch(`https://api-sapo-reviews.f1genz.dev/api/public/media/file/${mediaKey}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${fresh.token}`,
        Origin: fresh.frontendUrl,
        Referer: `${fresh.frontendUrl}/`,
      },
    });
    expect(okRes.status).toBe(200);
    expect(await testEnv.MEDIA_BUCKET?.get(mediaKey)).toBeNull();
  });

  it('P1-6: revokes Bearer JWT on POST /api/auth/logout and blocks subsequent API + media DELETE calls', async () => {
    const { token, frontendUrl, cookieName } = createToken(1);
    const headers = {
      Authorization: `Bearer ${token}`,
      Cookie: `${cookieName}=${encodeURIComponent(token)}`,
      Origin: frontendUrl,
      Referer: `${frontendUrl}/`,
    };

    const beforeRes = await SELF.fetch('https://api-sapo-reviews.f1genz.dev/api/app/session', { headers });
    expect(beforeRes.status).toBe(200);

    const logoutRes = await SELF.fetch('https://api-sapo-reviews.f1genz.dev/api/auth/logout', {
      method: 'POST',
      headers,
    });
    expect(logoutRes.status).toBe(200);

    const afterSessionRes = await SELF.fetch('https://api-sapo-reviews.f1genz.dev/api/app/session', { headers });
    expect(afterSessionRes.status).toBe(401);

    const mediaKey = `reviews/${STORE_DOMAIN}/123456/revokedDelete00001.png`;
    const afterDeleteRes = await SELF.fetch(`https://api-sapo-reviews.f1genz.dev/api/public/media/file/${mediaKey}`, {
      method: 'DELETE',
      headers,
    });
    expect(afterDeleteRes.status).toBe(401);
  });

  it('P1-7: enforces WEBHOOK_BODY_LIMIT (256kb) and REQUEST_BODY_LIMIT (1mb) with HTTP 413', async () => {
    const oversizedWebhook = JSON.stringify({ id: 1, pad: 'x'.repeat(270 * 1024) });
    const whRes = await SELF.fetch('https://api-sapo-reviews.f1genz.dev/api/webhooks/sapo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-sapo-topic': 'orders/updated',
        'x-sapo-shop-domain': STORE_DOMAIN,
      },
      body: oversizedWebhook,
    });
    expect(whRes.status).toBe(413);

    const oversizedPublic = JSON.stringify({ content: 'a'.repeat(1100 * 1024) });
    const pubRes = await SELF.fetch(
      `https://api-sapo-reviews.f1genz.dev/api/public/qna/12345?storeDomain=${STORE_DOMAIN}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-store-domain': STORE_DOMAIN,
        },
        body: oversizedPublic,
      },
    );
    expect(pubRes.status).toBe(413);
  });

  it('P2-7: public CORS does not reflect arbitrary Origin with credentials; trusted Origin reflects with credentials', async () => {
    const evilRes = await SELF.fetch(
      `https://api-sapo-reviews.f1genz.dev/api/public/reviews/config/widget?storeDomain=${STORE_DOMAIN}`,
      {
        headers: { Origin: 'https://evil-attacker.example' },
      },
    );
    expect(evilRes.status).toBe(200);
    expect(evilRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(evilRes.headers.get('access-control-allow-credentials')).toBeNull();

    const preflightEvil = await SELF.fetch(
      `https://api-sapo-reviews.f1genz.dev/api/public/reviews/config/widget?storeDomain=${STORE_DOMAIN}`,
      {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil-attacker.example' },
      },
    );
    expect(preflightEvil.status).toBe(204);
    expect(preflightEvil.headers.get('access-control-allow-origin')).toBe('*');
    expect(preflightEvil.headers.get('access-control-allow-credentials')).toBeNull();

    const appEnv = buildAppEnv(testEnv);
    const trustedPublicGet = await SELF.fetch(
      `https://api-sapo-reviews.f1genz.dev/api/public/reviews/config/widget?storeDomain=${STORE_DOMAIN}`,
      {
        headers: { Origin: appEnv.FRONTEND_URL },
      },
    );
    expect(trustedPublicGet.status).toBe(200);
    expect(trustedPublicGet.headers.get('access-control-allow-origin')).toBe('*');
    expect(trustedPublicGet.headers.get('access-control-allow-credentials')).toBeNull();

    const trustedUploadPreflight = await SELF.fetch(
      'https://api-sapo-reviews.f1genz.dev/api/public/media/upload',
      {
        method: 'OPTIONS',
        headers: { Origin: appEnv.FRONTEND_URL },
      },
    );
    expect(trustedUploadPreflight.status).toBe(204);
    expect(trustedUploadPreflight.headers.get('access-control-allow-origin')).toBe(appEnv.FRONTEND_URL);
    expect(trustedUploadPreflight.headers.get('access-control-allow-credentials')).toBe('true');

    const { token } = createToken(1);
    const trustedAdmin = await SELF.fetch('https://api-sapo-reviews.f1genz.dev/api/app/session', {
      headers: { Authorization: `Bearer ${token}`, Origin: appEnv.FRONTEND_URL },
    });
    expect(trustedAdmin.status).toBe(200);
    expect(trustedAdmin.headers.get('access-control-allow-origin')).toBe(appEnv.FRONTEND_URL);
    expect(trustedAdmin.headers.get('access-control-allow-credentials')).toBe('true');
  });

  it('P2-7: unhandled 500 errors do not leak raw err.message to clients', async () => {
    const { createApp } = await import('../src/app');
    const throwingSql = {
      exec() {
        throw new Error('SENSITIVE_INTERNAL_SQL_PATH_LEAK');
      },
    };
    const fakePrisma = {
      shop: {
        findUnique: async () => {
          throw new Error('SENSITIVE_INTERNAL_SQL_PATH_LEAK');
        },
        findFirst: async () => {
          throw new Error('SENSITIVE_INTERNAL_SQL_PATH_LEAK');
        },
      },
      $queryRaw: async () => {
        throw new Error('SENSITIVE_INTERNAL_SQL_PATH_LEAK');
      },
    };
    const fakeRedis = new SqliteRedisService(
      { exec: () => ({ toArray: () => [] }) },
      'sapo-review',
    );
    const { app } = createApp(fakePrisma as never, fakeRedis, testEnv);
    const res = await app.fetch(
      new Request(`https://api-sapo-reviews.f1genz.dev/api/public/reviews/config/widget?storeDomain=${STORE_DOMAIN}`),
      testEnv,
    );
    expect(res.status).toBe(500);
    const body = (await res.json()) as { message: string };
    expect(body.message).toBe('Internal server error');
    expect(JSON.stringify(body)).not.toContain('SENSITIVE_INTERNAL_SQL_PATH_LEAK');
    expect(throwingSql).toBeDefined();
  });
});
