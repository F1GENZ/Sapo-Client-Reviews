import { randomUUID } from 'node:crypto';
import type { RedisLock, RedisService } from '../core/redis/redis.service';
import type { SqlStorageLike } from './prisma-sqlite';

export type RedisServiceContract = Pick<
  RedisService,
  | 'isConfigured'
  | 'keyPrefix'
  | 'namespaced'
  | 'onModuleDestroy'
  | 'get'
  | 'set'
  | 'del'
  | 'delMany'
  | 'getDel'
  | 'setNx'
  | 'acquireLock'
  | 'releaseLock'
  | 'incr'
  | 'ttl'
  | 'scanKeys'
  | 'ping'
>;

const VOLATILE_KEY_PREFIXES = ['lock:', 'rate:', 'popup-feed:', 'hl-probe:'] as const;
const MAX_VOLATILE_ENTRIES = 2_000;
const SQLITE_PURGE_INTERVAL_MS = 5 * 60_000;

type MemoryEntry = {
  value: string;
  expiresAt: number | null;
};

export class SqliteRedisService implements RedisServiceContract {
  readonly isMemoryMode = false;
  readonly isConfigured = true;
  readonly keyPrefix: string;
  private readonly memory = new Map<string, MemoryEntry>();
  private lastPurgeAt = 0;

  constructor(
    private readonly sql: SqlStorageLike,
    private readonly prefix = 'sapo-review',
  ) {
    this.keyPrefix = prefix;
  }

  namespaced(key: string): string {
    const normalized = key.replace(/^:+/, '');
    return `${this.prefix}:${normalized}`;
  }

  private buildKey(key: string): string {
    return this.namespaced(key);
  }

  private isVolatileKey(key: string): boolean {
    const normalized = key.replace(/^:+/, '');
    return VOLATILE_KEY_PREFIXES.some((prefix) => normalized.startsWith(prefix));
  }

  async onModuleDestroy(): Promise<void> {
    this.memory.clear();
  }

  private purgeMemory(nowMs: number): void {
    for (const [k, entry] of this.memory.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= nowMs) {
        this.memory.delete(k);
      }
    }
  }

  private readMemory(fullKey: string): string | null {
    const entry = this.memory.get(fullKey);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.memory.delete(fullKey);
      return null;
    }
    return entry.value;
  }

  private writeMemory(fullKey: string, value: string, ttlSeconds?: number): void {
    const now = Date.now();
    if (this.memory.size >= MAX_VOLATILE_ENTRIES && !this.memory.has(fullKey)) {
      this.purgeMemory(now);
      if (this.memory.size >= MAX_VOLATILE_ENTRIES) {
        const oldest = this.memory.keys().next().value;
        if (oldest !== undefined) this.memory.delete(oldest);
      }
    }
    const expiresAt = ttlSeconds && ttlSeconds > 0 ? now + Math.floor(ttlSeconds) * 1000 : null;
    this.memory.set(fullKey, { value, expiresAt });
  }

  private purgeExpired(nowMs: number, force = false): void {
    if (!force && nowMs - this.lastPurgeAt < SQLITE_PURGE_INTERVAL_MS) return;
    this.lastPurgeAt = nowMs;
    this.sql.exec('DELETE FROM "Ephemeral" WHERE "expiresAt" IS NOT NULL AND "expiresAt" <= ?', nowMs);
  }

  private readEntry(fullKey: string): string | null {
    const now = Date.now();
    const rows = this.sql
      .exec('SELECT "value", "expiresAt" FROM "Ephemeral" WHERE "key" = ?', fullKey)
      .toArray();
    const row = rows[0];
    if (!row) return null;
    if (row.expiresAt !== null && row.expiresAt !== undefined && Number(row.expiresAt) <= now) {
      this.sql.exec('DELETE FROM "Ephemeral" WHERE "key" = ?', fullKey);
      return null;
    }
    return String(row.value);
  }

  private writeEntry(fullKey: string, value: string, ttlSeconds?: number): void {
    const expiresAt = ttlSeconds && ttlSeconds > 0 ? Date.now() + Math.floor(ttlSeconds) * 1000 : null;
    this.sql.exec(
      'INSERT INTO "Ephemeral" ("key", "value", "expiresAt") VALUES (?, ?, ?) ON CONFLICT("key") DO UPDATE SET "value" = excluded."value", "expiresAt" = excluded."expiresAt"',
      fullKey,
      value,
      expiresAt,
    );
  }

  getClient(): null {
    return null;
  }

  async ping(): Promise<boolean> {
    try {
      this.sql.exec('SELECT 1').toArray();
      return true;
    } catch {
      return false;
    }
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    const fullKey = this.buildKey(key);
    const raw = this.isVolatileKey(key) ? this.readMemory(fullKey) : this.readEntry(fullKey);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return raw as unknown as T;
    }
  }

  async set(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
    const payload = typeof value === 'string' ? value : JSON.stringify(value);
    const fullKey = this.buildKey(key);
    if (this.isVolatileKey(key)) {
      this.writeMemory(fullKey, payload, ttlSeconds);
      return;
    }
    this.writeEntry(fullKey, payload, ttlSeconds);
  }

  async setNx(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    const fullKey = this.buildKey(key);
    const safeTtl = Math.max(1, Math.floor(ttlSeconds));
    const payload = typeof value === 'string' ? value : JSON.stringify(value);
    if (this.isVolatileKey(key)) {
      if (this.readMemory(fullKey) !== null) return false;
      this.writeMemory(fullKey, payload, safeTtl);
      return true;
    }
    this.purgeExpired(Date.now());
    if (this.readEntry(fullKey) !== null) return false;
    this.writeEntry(fullKey, payload, safeTtl);
    return true;
  }

  async del(...keys: string[]): Promise<number> {
    let deleted = 0;
    for (const k of keys) {
      const fullKey = this.buildKey(k);
      if (this.isVolatileKey(k)) {
        if (this.readMemory(fullKey) !== null) {
          this.memory.delete(fullKey);
          deleted += 1;
        }
        continue;
      }
      if (this.readEntry(fullKey) !== null) {
        this.sql.exec('DELETE FROM "Ephemeral" WHERE "key" = ?', fullKey);
        deleted += 1;
      }
    }
    return deleted;
  }

  async delMany(keys: string[]): Promise<number> {
    if (!keys.length) return 0;
    return this.del(...keys);
  }

  async getDel<T = unknown>(key: string): Promise<T | null> {
    const fullKey = this.buildKey(key);
    const volatile = this.isVolatileKey(key);
    const raw = volatile ? this.readMemory(fullKey) : this.readEntry(fullKey);
    if (raw === null) return null;
    if (volatile) {
      this.memory.delete(fullKey);
    } else {
      this.sql.exec('DELETE FROM "Ephemeral" WHERE "key" = ?', fullKey);
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      return raw as unknown as T;
    }
  }

  async getAndDel<T = unknown>(key: string): Promise<T | null> {
    return this.getDel<T>(key);
  }

  async compareAndDel(key: string, expected: string): Promise<boolean> {
    const fullKey = this.buildKey(key);
    const volatile = this.isVolatileKey(key);
    const raw = volatile ? this.readMemory(fullKey) : this.readEntry(fullKey);
    if (raw !== expected) return false;
    if (volatile) {
      this.memory.delete(fullKey);
    } else {
      this.sql.exec('DELETE FROM "Ephemeral" WHERE "key" = ?', fullKey);
    }
    return true;
  }

  async acquireLock(key: string, ttlSeconds: number): Promise<RedisLock | null> {
    const owner = randomUUID();
    const acquired = await this.setNx(key, owner, ttlSeconds);
    return acquired ? { key, owner } : null;
  }

  async releaseLock(lock: RedisLock): Promise<boolean> {
    return this.compareAndDel(lock.key, lock.owner);
  }

  async incr(key: string, ttlSeconds?: number): Promise<number> {
    const fullKey = this.buildKey(key);
    const now = Date.now();
    if (this.isVolatileKey(key)) {
      const existing = this.memory.get(fullKey);
      const active = existing && (existing.expiresAt === null || existing.expiresAt > now);
      const next = active ? (Number(existing.value) || 0) + 1 : 1;
      const expiresAt = active
        ? existing.expiresAt
        : ttlSeconds && ttlSeconds > 0
          ? now + Math.floor(ttlSeconds) * 1000
          : null;
      if (!active && this.memory.size >= MAX_VOLATILE_ENTRIES && !this.memory.has(fullKey)) {
        this.purgeMemory(now);
        if (this.memory.size >= MAX_VOLATILE_ENTRIES) {
          const oldest = this.memory.keys().next().value;
          if (oldest !== undefined) this.memory.delete(oldest);
        }
      }
      this.memory.set(fullKey, { value: String(next), expiresAt });
      return next;
    }
    const rows = this.sql
      .exec('SELECT "value", "expiresAt" FROM "Ephemeral" WHERE "key" = ?', fullKey)
      .toArray();
    const row = rows[0];
    const active =
      row && (row.expiresAt === null || row.expiresAt === undefined || Number(row.expiresAt) > now);
    const next = active ? (Number(row.value) || 0) + 1 : 1;
    const expiresAt = active
      ? row.expiresAt
      : ttlSeconds && ttlSeconds > 0
        ? now + Math.floor(ttlSeconds) * 1000
        : null;
    this.sql.exec(
      'INSERT INTO "Ephemeral" ("key", "value", "expiresAt") VALUES (?, ?, ?) ON CONFLICT("key") DO UPDATE SET "value" = excluded."value", "expiresAt" = excluded."expiresAt"',
      fullKey,
      String(next),
      expiresAt,
    );
    return next;
  }

  async ttl(key: string): Promise<number> {
    const fullKey = this.buildKey(key);
    const now = Date.now();
    if (this.isVolatileKey(key)) {
      const entry = this.memory.get(fullKey);
      if (!entry) return -2;
      if (entry.expiresAt === null) return -1;
      if (entry.expiresAt <= now) {
        this.memory.delete(fullKey);
        return -2;
      }
      return Math.max(0, Math.ceil((entry.expiresAt - now) / 1000));
    }
    const rows = this.sql
      .exec('SELECT "expiresAt" FROM "Ephemeral" WHERE "key" = ?', fullKey)
      .toArray();
    const row = rows[0];
    if (!row) return -2;
    if (row.expiresAt === null || row.expiresAt === undefined) return -1;
    const exp = Number(row.expiresAt);
    if (exp <= now) {
      this.sql.exec('DELETE FROM "Ephemeral" WHERE "key" = ?', fullKey);
      return -2;
    }
    return Math.max(0, Math.ceil((exp - now) / 1000));
  }

  async scanKeys(pattern: string): Promise<string[]> {
    const now = Date.now();
    this.purgeMemory(now);
    this.purgeExpired(now);
    const fullPattern = this.buildKey(pattern);
    const prefixWithColon = `${this.prefix}:`;
    const escaped = fullPattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const regex = new RegExp(`^${escaped}$`);
    const matched = new Set<string>();
    for (const k of this.memory.keys()) {
      if (regex.test(k)) {
        matched.add(k.startsWith(prefixWithColon) ? k.slice(prefixWithColon.length) : k);
      }
    }
    const rows = this.sql
      .exec('SELECT "key", "expiresAt" FROM "Ephemeral" WHERE "key" LIKE ?', `${prefixWithColon}%`)
      .toArray();
    for (const r of rows) {
      if (r.expiresAt !== null && r.expiresAt !== undefined && Number(r.expiresAt) <= now) continue;
      const k = String(r.key);
      if (regex.test(k)) {
        matched.add(k.startsWith(prefixWithColon) ? k.slice(prefixWithColon.length) : k);
      }
    }
    return [...matched];
  }
}
