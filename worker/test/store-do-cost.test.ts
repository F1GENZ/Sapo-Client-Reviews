import { describe, expect, it } from 'vitest';
import {
  DURABILITY_SWEEP_PERSIST_INTERVAL_MS,
  readDurabilitySweep,
  recordDurabilitySweep,
} from '../src/core/ops/durability-sweep-state';
import { PrismaSqliteService, type SqlStorageLike } from '../src/db/prisma-sqlite';
import { SqliteRedisService } from '../src/db/sqlite-redis';

type EphemeralRow = { key: string; value: string; expiresAt: number | null };

function createTrackedSql(): {
  sql: SqlStorageLike;
  writes: string[];
  ephemeral: Map<string, EphemeralRow>;
  tables: Map<string, Map<string, Record<string, unknown>>>;
} {
  const writes: string[] = [];
  const ephemeral = new Map<string, EphemeralRow>();
  const tables = new Map<string, Map<string, Record<string, unknown>>>();

  const sql: SqlStorageLike = {
    exec(query: string, ...bindings: unknown[]) {
      const q = query.trim().replace(/\s+/g, ' ');
      if (/^(INSERT|UPDATE|DELETE)\b/i.test(q)) {
        writes.push(q);
      }

      if (/^CREATE TABLE|^CREATE INDEX|^SELECT 1$/i.test(q)) {
        return { toArray: () => [] };
      }

      if (/^SELECT "value", "expiresAt" FROM "Ephemeral" WHERE "key" = \?$/i.test(q)) {
        const row = ephemeral.get(String(bindings[0]));
        return { toArray: () => (row ? [{ value: row.value, expiresAt: row.expiresAt }] : []) };
      }

      if (/^SELECT "expiresAt" FROM "Ephemeral" WHERE "key" = \?$/i.test(q)) {
        const row = ephemeral.get(String(bindings[0]));
        return { toArray: () => (row ? [{ expiresAt: row.expiresAt }] : []) };
      }

      if (/^SELECT "key", "expiresAt" FROM "Ephemeral" WHERE "key" LIKE \?$/i.test(q)) {
        const prefix = String(bindings[0]).replace(/%$/, '');
        const rows = [...ephemeral.values()]
          .filter((r) => r.key.startsWith(prefix))
          .map((r) => ({ key: r.key, expiresAt: r.expiresAt }));
        return { toArray: () => rows };
      }

      if (/^INSERT INTO "Ephemeral"/i.test(q)) {
        const [key, value, expiresAt] = bindings;
        ephemeral.set(String(key), {
          key: String(key),
          value: String(value),
          expiresAt: expiresAt === null || expiresAt === undefined ? null : Number(expiresAt),
        });
        return { toArray: () => [] };
      }

      if (/^DELETE FROM "Ephemeral" WHERE "key" = \?$/i.test(q)) {
        ephemeral.delete(String(bindings[0]));
        return { toArray: () => [] };
      }

      if (/^DELETE FROM "Ephemeral" WHERE "expiresAt" IS NOT NULL AND "expiresAt" <= \?$/i.test(q)) {
        const cutoff = Number(bindings[0]);
        for (const [k, row] of ephemeral.entries()) {
          if (row.expiresAt !== null && row.expiresAt <= cutoff) ephemeral.delete(k);
        }
        return { toArray: () => [] };
      }

      const insertModel = q.match(/^INSERT INTO "([^"]+)" \("id", "shopId", "storeDomain", "productId", "status", "createdAt", "updatedAt", "data"\) VALUES \(\?, \?, \?, \?, \?, \?, \?, \?\) ON CONFLICT\("id"\) DO UPDATE SET/i);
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

      const selectModel = q.match(/^SELECT "data" FROM "([^"]+)"(?:\s+WHERE (.+))?$/i);
      if (selectModel) {
        const tableName = selectModel[1];
        const table = tables.get(tableName);
        if (!table) return { toArray: () => [] };
        const whereClause = selectModel[2] ?? '';
        const cols = [...whereClause.matchAll(/"([^"]+)" = \?/g)].map((m) => m[1]);
        const rows = [...table.values()]
          .filter((row) => cols.every((col, idx) => row[col] === bindings[idx]))
          .map((row) => ({ data: row.data }));
        return { toArray: () => rows };
      }

      throw new Error(`Unexpected SQL in test harness: ${q}`);
    },
  };

  return { sql, writes, ephemeral, tables };
}

describe('StoreDO SQLite write cost optimizations', () => {
  it('keeps volatile lock:, rate:, and popup-feed: keys in memory with zero SQLite writes', async () => {
    const tracked = createTrackedSql();
    const redis = new SqliteRedisService(tracked.sql, 'sapo-review');

    const lock = await redis.acquireLock('lock:durability-sweep', 120);
    expect(lock).not.toBeNull();
    expect(await redis.acquireLock('lock:durability-sweep', 120)).toBeNull();
    expect(await redis.releaseLock(lock!)).toBe(true);
    expect(await redis.releaseLock(lock!)).toBe(false);

    expect(await redis.incr('rate:public:1.2.3.4', 60)).toBe(1);
    expect(await redis.incr('rate:public:1.2.3.4', 60)).toBe(2);
    expect(await redis.ttl('rate:public:1.2.3.4')).toBeGreaterThan(0);

    await redis.set('popup-feed:shop1:4', { items: [], updated_at: 123 }, 60);
    expect(await redis.get<{ updated_at: number }>('popup-feed:shop1:4')).toEqual({
      items: [],
      updated_at: 123,
    });
    expect(await redis.del('popup-feed:shop1:4')).toBe(1);
    expect(await redis.del('popup-feed:shop1:4')).toBe(0);

    expect(tracked.writes).toEqual([]);
    expect(tracked.ephemeral.size).toBe(0);
  });

  it('persists durable keys with ON CONFLICT DO UPDATE and skips no-op deletes', async () => {
    const tracked = createTrackedSql();
    const redis = new SqliteRedisService(tracked.sql, 'sapo-review');

    await redis.set('oauth-state:abc', { shop: 'demo.mysapo.net' }, 600);
    await redis.set('oauth-state:abc', { shop: 'demo2.mysapo.net' }, 600);
    expect(await redis.get<{ shop: string }>('oauth-state:abc')).toEqual({ shop: 'demo2.mysapo.net' });

    const beforeNoopDel = tracked.writes.length;
    expect(await redis.del('oauth-state:nonexistent')).toBe(0);
    expect(tracked.writes.length).toBe(beforeNoopDel);

    expect(tracked.writes.every((q) => !/INSERT OR REPLACE/i.test(q))).toBe(true);
    expect(tracked.writes.some((q) => /ON CONFLICT\("key"\) DO UPDATE/i.test(q))).toBe(true);
  });

  it('throttles idle durability-sweep persistence across warm runs and cold starts', async () => {
    const tracked = createTrackedSql();
    const redisWarm = new SqliteRedisService(tracked.sql, 'sapo-review');
    const t0 = 1_700_000_000_000;

    expect(await recordDurabilitySweep(redisWarm, { at: t0, skipped: null, errors: [] })).toBe(true);
    expect(tracked.writes.length).toBe(1);

    // Warm idle sweep 15 minutes later -> zero SQLite writes, fresh timestamp returned from memory.
    expect(await recordDurabilitySweep(redisWarm, { at: t0 + 15 * 60_000, skipped: null, errors: [] })).toBe(false);
    expect(tracked.writes.length).toBe(1);
    expect((await readDurabilitySweep(redisWarm))?.at).toBe(t0 + 15 * 60_000);

    // Simulate DO eviction / cold start (new SqliteRedisService over same SQLite storage).
    const redisCold = new SqliteRedisService(tracked.sql, 'sapo-review');
    expect(await recordDurabilitySweep(redisCold, { at: t0 + 30 * 60_000, skipped: null, errors: [] })).toBe(false);
    expect(tracked.writes.length).toBe(1);
    expect((await readDurabilitySweep(redisCold))?.at).toBe(t0 + 30 * 60_000);

    // Activity or error forces immediate persist; recovery also persists immediately.
    expect(
      await recordDurabilitySweep(redisCold, { at: t0 + 45 * 60_000, skipped: null, errors: ['boom'] }),
    ).toBe(true);
    expect(tracked.writes.length).toBe(2);

    expect(await recordDurabilitySweep(redisCold, { at: t0 + 60 * 60_000, skipped: null, errors: [] })).toBe(true);
    expect(tracked.writes.length).toBe(3);

    // Once the 6h heartbeat window elapses, idle sweep persists once again.
    expect(
      await recordDurabilitySweep(redisCold, {
        at: t0 + 60 * 60_000 + DURABILITY_SWEEP_PERSIST_INTERVAL_MS,
        skipped: null,
        errors: [],
      }),
    ).toBe(true);
    expect(tracked.writes.length).toBe(4);
  });

  it('uses ON CONFLICT DO UPDATE for PrismaSqliteService model updates', async () => {
    const tracked = createTrackedSql();
    const prisma = new PrismaSqliteService(tracked.sql);

    const created = await prisma.appInstall.create({
      data: {
        shopId: 'shop-1',
        storeDomain: 'demo.mysapo.net',
        status: 'installed',
      },
    });
    const updated = await prisma.appInstall.update({
      where: { id: created.id },
      data: { status: 'uninstalled' },
    });

    expect(updated.status).toBe('uninstalled');
    expect(tracked.writes.length).toBe(2);
    expect(tracked.writes.every((q) => /ON CONFLICT\("id"\) DO UPDATE/i.test(q))).toBe(true);
  });
});
