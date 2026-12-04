import { describe, expect, it, vi } from 'vitest';
import { resolveEmailSender } from '../src/core/email/backends';
import { OutboundDispatcherService } from '../src/core/outbound/outbound-dispatcher.service';
import { OutboundWebhookService } from '../src/core/outbound/outbound-webhook.service';
import { QnaService } from '../src/core/qna/qna.service';
import { SapoService } from '../src/core/sapo/sapo.service';
import { TokenEncryptionService } from '../src/core/sapo/token-encryption.service';
import { PrismaSqliteService, type SqlStorageLike } from '../src/db/prisma-sqlite';
import { buildAppEnv, type WorkerEnv } from '../src/env';
import { env } from 'cloudflare:test';

const testEnv = env as unknown as WorkerEnv;

function createInMemorySqlWithTx() {
  const tables = new Map<string, Map<string, Record<string, unknown>>>();
  const selects: string[] = [];
  let txCount = 0;

  const cloneTables = () => {
    const snap = new Map<string, Map<string, Record<string, unknown>>>();
    for (const [k, tbl] of tables.entries()) {
      snap.set(k, new Map([...tbl.entries()].map(([rk, rv]) => [rk, { ...rv }])));
    }
    return snap;
  };

  const transactionSync = <T>(fn: () => T): T => {
    txCount += 1;
    const snapshot = cloneTables();
    try {
      return fn();
    } catch (err) {
      tables.clear();
      for (const [k, v] of snapshot.entries()) tables.set(k, v);
      throw err;
    }
  };

  const sql: SqlStorageLike = {
    exec(query: string, ...bindings: unknown[]) {
      const q = query.trim().replace(/\s+/g, ' ');
      if (/^CREATE TABLE|^CREATE INDEX|^SELECT 1$/i.test(q)) {
        return { toArray: () => [] };
      }

      const insertModel = q.match(
        /^INSERT INTO "([^"]+)" \("id", "shopId", "storeDomain", "productId", "status", "createdAt", "updatedAt", "data"\) VALUES \(\?, \?, \?, \?, \?, \?, \?, \?\) ON CONFLICT\("id"\) DO UPDATE SET/i,
      );
      if (insertModel) {
        const tableName = insertModel[1];
        let table = tables.get(tableName);
        if (!table) {
          table = new Map();
          tables.set(tableName, table);
        }
        const [id, shopId, storeDomain, productId, status, createdAt, updatedAt, data] = bindings;
        table.set(String(id), { id, shopId, storeDomain, productId, status, createdAt, updatedAt, data });
        return { toArray: () => [] };
      }

      const deleteById = q.match(/^DELETE FROM "([^"]+)" WHERE "id" = \?$/i);
      if (deleteById) {
        tables.get(deleteById[1])?.delete(String(bindings[0]));
        return { toArray: () => [] };
      }

      const selectModel = q.match(/^SELECT "data" FROM "([^"]+)"(?:\s+WHERE (.+))?$/i);
      if (selectModel) {
        selects.push(q);
        const tableName = selectModel[1];
        const table = tables.get(tableName);
        if (!table) return { toArray: () => [] };
        const whereClause = selectModel[2] ?? '';
        if (!whereClause) {
          return { toArray: () => [...table.values()].map((r) => ({ data: r.data })) };
        }
        const parts = whereClause.split(' AND ');
        let bindIdx = 0;
        const predicates: Array<(row: Record<string, unknown>) => boolean> = [];
        for (const part of parts) {
          const eqMatch = part.match(/^"([^"]+)" = \?$/);
          if (eqMatch) {
            const col = eqMatch[1];
            const val = bindings[bindIdx++];
            predicates.push((row) => row[col] === val);
            continue;
          }
          const inMatch = part.match(/^"([^"]+)" IN \(([^)]+)\)$/);
          if (inMatch) {
            const col = inMatch[1];
            const count = inMatch[2].split(',').length;
            const vals = bindings.slice(bindIdx, bindIdx + count);
            bindIdx += count;
            predicates.push((row) => vals.includes(row[col]));
            continue;
          }
          const cmpMatch = part.match(/^"([^"]+)" (>=|>|<=|<) \?$/);
          if (cmpMatch) {
            const [, col, op] = cmpMatch;
            const val = Number(bindings[bindIdx++]);
            predicates.push((row) => {
              const cur = Number(row[col]);
              if (op === '>=') return cur >= val;
              if (op === '>') return cur > val;
              if (op === '<=') return cur <= val;
              return cur < val;
            });
            continue;
          }
          const jsonMatch = part.match(/^json_extract\("data", '\$\.([^']+)'\) = \?$/);
          if (jsonMatch) {
            const field = jsonMatch[1];
            const val = bindings[bindIdx++];
            predicates.push((row) => {
              const parsed = JSON.parse(String(row.data)) as Record<string, unknown>;
              return parsed[field] === val;
            });
            continue;
          }
          throw new Error(`Unsupported WHERE clause in test harness: ${part}`);
        }
        const matched = [...table.values()]
          .filter((row) => predicates.every((fn) => fn(row)))
          .map((row) => ({ data: row.data }));
        return { toArray: () => matched };
      }

      throw new Error(`Unexpected SQL in test harness: ${q}`);
    },
  };

  return { sql, transactionSync, selects, getTxCount: () => txCount, tables };
}

describe('Durability & Indexing fixes (P1-8, P1-9, P1-10, P1-11)', () => {
  it('P1-9: rolls back earlier writes in $transaction when a later op throws', async () => {
    const harness = createInMemorySqlWithTx();
    const prisma = new PrismaSqliteService(harness.sql, harness.transactionSync);

    const created = await prisma.appInstall.create({
      data: { shopId: 'shop-tx-1', storeDomain: 'tx-demo.mysapo.net', status: 'installed' },
    });

    await expect(
      prisma.$transaction([
        prisma.appInstall.update({
          where: { id: created.id },
          data: { status: 'uninstalled' },
        }),
        prisma.appInstall.update({
          where: { id: 'non-existent-id' },
          data: { status: 'uninstalled' },
        }),
      ]),
    ).rejects.toThrow(/not found/i);

    const after = await prisma.appInstall.findUnique({ where: { id: created.id } });
    expect(after?.status).toBe('installed');
    expect(harness.getTxCount()).toBe(1);
  });

  it('P1-10: pushes down status/IN/timestamp filters and checks uniqueness without full-table scan', async () => {
    const harness = createInMemorySqlWithTx();
    const prisma = new PrismaSqliteService(harness.sql, harness.transactionSync);

    const now = Date.now();
    await prisma.reviewProduct.create({
      data: {
        shopId: 'shop-idx-1',
        productId: '1001',
        reviewId: 'rev-1',
        rating: 5,
        content: 'Great',
        author: 'A',
        status: 'approved',
        createdAt: BigInt(now - 10_000),
        updatedAt: BigInt(now - 10_000),
      },
    });
    await prisma.reviewProduct.create({
      data: {
        shopId: 'shop-idx-1',
        productId: '1002',
        reviewId: 'rev-2',
        rating: 4,
        content: 'Nice',
        author: 'B',
        status: 'pending',
        createdAt: BigInt(now),
        updatedAt: BigInt(now),
      },
    });

    // Duplicate still throws P2002, and NO select ran without a WHERE clause
    await expect(
      prisma.reviewProduct.create({
        data: {
          shopId: 'shop-idx-1',
          productId: '1001',
          reviewId: 'rev-1',
          rating: 5,
          content: 'Dup',
          author: 'A',
          status: 'approved',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const fullScans = harness.selects.filter((q) => !/\bWHERE\b/i.test(q));
    expect(fullScans).toEqual([]);

    harness.selects.length = 0;
    const rows = await prisma.reviewProduct.findMany({
      where: {
        shopId: 'shop-idx-1',
        status: { in: ['pending', 'hidden'] },
        createdAt: { gte: BigInt(now - 1000) },
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].reviewId).toBe('rev-2');
    expect(harness.selects[0]).toContain('"status" IN (?, ?)');
    expect(harness.selects[0]).toContain('"createdAt" >= ?');
  });

  it('P1-11: outbound dispatcher retries full 5 attempts (no off-by-one) and endpoint remove purges deliveries', async () => {
    const harness = createInMemorySqlWithTx();
    const prisma = new PrismaSqliteService(harness.sql, harness.transactionSync);
    const appEnv = buildAppEnv(testEnv);
    const encryption = new TokenEncryptionService(appEnv);
    const dispatcher = new OutboundDispatcherService(appEnv, prisma as never, encryption);
    const webhooks = new OutboundWebhookService(appEnv, prisma as never, encryption, dispatcher);

    await prisma.appInstall.create({
      data: { shopId: 'shop-hook-1', storeDomain: 'hook-demo.mysapo.net', status: 'installed' },
    });

    const created = await webhooks.create(
      'hook-demo.mysapo.net',
      { url: 'https://hook.example.com/events', events: ['review.created'] },
      async () => ['93.184.216.34'],
    );
    await prisma.outboundWebhookDelivery.create({
      data: {
        endpointId: created.endpoint.id,
        storeDomain: 'hook-demo.mysapo.net',
        event: 'review.created',
        payload: { productId: '1', reviewId: 'r1' },
        status: 'pending',
        nextAttemptAt: new Date(Date.now() - 1000),
      },
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('server error', { status: 500 }));

    try {
      // Run 5 separate dispatch rounds forcing nextAttemptAt into the past each time
      for (let round = 1; round <= 5; round++) {
        const due = await dispatcher.dispatchDue({ resolve: async () => ['93.184.216.34'] });
        expect(due.attempted).toBe(1);
        const [delivery] = await prisma.outboundWebhookDelivery.findMany({
          where: { endpointId: created.endpoint.id },
        });
        expect(delivery.attempts).toBe(round);
        if (round < 5) {
          expect(delivery.nextAttemptAt).not.toBeNull();
          await prisma.outboundWebhookDelivery.update({
            where: { id: delivery.id },
            data: { nextAttemptAt: new Date(Date.now() - 1000) },
          });
        } else {
          expect(delivery.nextAttemptAt).toBeNull();
        }
      }
      // 6th round must attempt 0 because all 5 attempts were exhausted
      const extra = await dispatcher.dispatchDue({ resolve: async () => ['93.184.216.34'] });
      expect(extra.attempted).toBe(0);
      expect(fetchSpy).toHaveBeenCalledTimes(5);
    } finally {
      fetchSpy.mockRestore();
    }

    // Removing the endpoint atomically deletes its delivery rows
    await webhooks.remove('hook-demo.mysapo.net', created.endpoint.id);
    const orphaned = await prisma.outboundWebhookDelivery.findMany({
      where: { endpointId: created.endpoint.id },
    });
    expect(orphaned).toHaveLength(0);
  });

  it('P1-11: Resend & SendGrid email senders pass AbortSignal from withDeadline to fetch', async () => {
    const signals: Array<AbortSignal | undefined> = [];
    const fakeFetch: typeof fetch = async (_input, init) => {
      signals.push(init?.signal ?? undefined);
      return new Response('{}', { status: 200 });
    };
    const resend = resolveEmailSender(
      {
        enabled: true,
        backend: 'resend',
        api_key: 'rk_test',
        from_email: 'noreply@shop.vn',
        from_name: 'Shop',
        delay_days: 3,
        discount_code: '',
        subject_tpl: '',
        body_tpl: '',
        smtp: null,
      },
      (s) => s,
      fakeFetch,
    );
    const sendgrid = resolveEmailSender(
      {
        enabled: true,
        backend: 'sendgrid',
        api_key: 'sg_test',
        from_email: 'noreply@shop.vn',
        from_name: 'Shop',
        delay_days: 3,
        discount_code: '',
        subject_tpl: '',
        body_tpl: '',
        smtp: null,
      },
      (s) => s,
      fakeFetch,
    );
    await resend!.send({ from: 'noreply@shop.vn', to: ['a@b.com'], subject: 'Hi', text: 'Body', html: '<p>Body</p>' });
    await sendgrid!.send({ from: 'noreply@shop.vn', to: ['a@b.com'], subject: 'Hi', text: 'Body', html: '<p>Body</p>' });
    expect(signals).toHaveLength(2);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[1]).toBeInstanceOf(AbortSignal);
  });

  it('P1-8: completeInstall passes post-install background tasks to waitUntil and QnaService awaits emitOutbound', async () => {
    const appEnv = buildAppEnv(testEnv);
    const scheduled: Array<Promise<unknown>> = [];
    const registerForInstall = vi.fn().mockResolvedValue(undefined);
    const writeStorefrontConfig = vi.fn().mockResolvedValue(undefined);
    const backfillStore = vi.fn().mockResolvedValue(undefined);

    const harness = createInMemorySqlWithTx();
    const prisma = new PrismaSqliteService(harness.sql, harness.transactionSync);
    const encryption = new TokenEncryptionService(appEnv);

    const sapo = new SapoService(
      appEnv,
      prisma as never,
      { consume: vi.fn().mockResolvedValue({ flow: 'install', storeDomain: 'bg-demo.mysapo.net', redirectTo: '/dashboard' }) } as never,
      {
        exchangeCode: vi.fn().mockResolvedValue({ access_token: 'tok_123456', scope: 'read_products' }),
        getShop: vi.fn().mockResolvedValue({ domain: 'bg-demo.mysapo.net', alias: 'bg-demo.mysapo.net' }),
      } as never,
      { createHandoff: vi.fn().mockResolvedValue({ handoffCode: 'h1', storeDomain: 'bg-demo.mysapo.net', redirectTo: '/dashboard' }) } as never,
      encryption,
      {
        collectDomains: vi.fn().mockReturnValue(['bg-demo.mysapo.net']),
        saveMapping: vi.fn().mockResolvedValue(undefined),
      } as never,
      { acquireLifecycleLock: vi.fn().mockResolvedValue({ key: 'k', token: 't' }), release: vi.fn().mockResolvedValue(undefined) } as never,
      { registerForInstall } as never,
      { writeStorefrontConfig } as never,
      { backfillStore } as never,
      { ensure: vi.fn().mockResolvedValue({ installed: true, src: 'loader.js' }) } as never,
      (p) => {
        scheduled.push(p);
      },
    );

    await sapo.processInstallCallback('code_1', 'state_1');
    expect(scheduled).toHaveLength(1);
    await Promise.all(scheduled);
    expect(registerForInstall).toHaveBeenCalledTimes(1);
    expect(writeStorefrontConfig).toHaveBeenCalledTimes(1);
    expect(backfillStore).toHaveBeenCalledTimes(1);

    // QnaService awaits outbound.enqueue before returning (reuses appInstall created by processInstallCallback)
    let enqueueResolved = false;
    const qna = new QnaService(
      prisma as never,
      { upsertQuestion: vi.fn().mockResolvedValue({ id: 'q1' }) } as never,
      { upsertProduct: vi.fn().mockResolvedValue(undefined) } as never,
      {
        enqueue: vi.fn().mockImplementation(async () => {
          await new Promise((r) => setTimeout(r, 10));
          enqueueResolved = true;
        }),
      } as never,
    );
    await qna.submitQuestion('bg-demo.mysapo.net', '999', { question: 'Con hang khong?', author: 'Khach' });
    expect(enqueueResolved).toBe(true);
  });
});
