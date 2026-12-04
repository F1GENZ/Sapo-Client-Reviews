import type { RedisService } from '../redis/redis.service';

export const DURABILITY_SWEEP_STATE_KEY = 'durability-sweep:last';
const DURABILITY_SWEEP_STATE_TTL_SECONDS = 7 * 24 * 60 * 60;
export const DURABILITY_SWEEP_PERSIST_INTERVAL_MS = 6 * 60 * 60_000;

export type DurabilitySweepState = {
  at: number;
  skipped: string | null;
  errors: string[];
};

type CachedSweepState = {
  state: DurabilitySweepState;
  persistedAt: number;
};

const latestSweepByRedis = new WeakMap<object, CachedSweepState>();

export const recordDurabilitySweep = async (
  redis: Pick<RedisService, 'set'> & Partial<Pick<RedisService, 'get'>>,
  state: DurabilitySweepState,
  options: { forcePersist?: boolean } = {},
): Promise<boolean> => {
  const cached = latestSweepByRedis.get(redis);
  let shouldPersist =
    options.forcePersist === true || state.errors.length > 0 || state.skipped !== null;
  let persistedAt = cached?.persistedAt ?? 0;

  if (!shouldPersist) {
    if (cached) {
      shouldPersist =
        cached.state.errors.length > 0 ||
        cached.state.skipped !== null ||
        state.at - cached.persistedAt >= DURABILITY_SWEEP_PERSIST_INTERVAL_MS;
    } else if (typeof redis.get === 'function') {
      const existing = await redis.get<DurabilitySweepState>(DURABILITY_SWEEP_STATE_KEY).catch(() => null);
      if (
        existing &&
        Array.isArray(existing.errors) &&
        existing.errors.length === 0 &&
        existing.skipped === null &&
        typeof existing.at === 'number' &&
        state.at - existing.at < DURABILITY_SWEEP_PERSIST_INTERVAL_MS
      ) {
        persistedAt = existing.at;
        shouldPersist = false;
      } else {
        shouldPersist = true;
      }
    } else {
      shouldPersist = true;
    }
  }

  if (shouldPersist) {
    await redis.set(DURABILITY_SWEEP_STATE_KEY, state, DURABILITY_SWEEP_STATE_TTL_SECONDS).catch(() => undefined);
    latestSweepByRedis.set(redis, { state, persistedAt: state.at });
    return true;
  }

  latestSweepByRedis.set(redis, { state, persistedAt });
  return false;
};

export const readDurabilitySweep = async (
  redis: Pick<RedisService, 'get'>,
): Promise<DurabilitySweepState | null> => {
  const cached = latestSweepByRedis.get(redis);
  if (cached) return cached.state;
  const stored = await redis.get<DurabilitySweepState>(DURABILITY_SWEEP_STATE_KEY).catch(() => null);
  if (stored) {
    latestSweepByRedis.set(redis, { state: stored, persistedAt: stored.at });
  }
  return stored;
};
