import { describe, expect, it, vi } from 'vitest';
import {
  HIGHLIGHTS_COOLDOWN_MS,
  HIGHLIGHTS_SHOP_DAILY_CAP,
  HighlightsService,
  hashHighlightInput,
  parseHighlights,
} from '../src/core/ai/highlights.service';

const makeReviews = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    reviewId: `r${index}`,
    rating: 5,
    title: null,
    content: `Sản phẩm tốt số ${index}`,
    updatedAt: 1000 + index,
  }));

const GOOD_JSON = '{"summary":"Khách hài lòng về chất lượng","pros":["Chất lượng tốt"],"cons":[]}';

type Overrides = {
  reviews?: ReturnType<typeof makeReviews>;
  existing?: Record<string, unknown> | null;
  generatedToday?: number;
  completion?: () => Promise<{ text: string; model: string }>;
  configured?: boolean;
  widgetEnabled?: boolean;
};

const build = (overrides: Overrides = {}) => {
  const aiHighlight = {
    findUnique: vi.fn().mockResolvedValue(overrides.existing ?? null),
    update: vi.fn().mockResolvedValue({}),
    count: vi.fn().mockResolvedValue(overrides.generatedToday ?? 0),
    upsert: vi.fn().mockImplementation(async ({ create }: { create: Record<string, unknown> }) => create),
  };
  const prisma = {
    reviewProduct: { findMany: vi.fn().mockResolvedValue(overrides.reviews ?? makeReviews(6)) },
    aiHighlight,
    appInstall: { findUnique: vi.fn().mockResolvedValue({ shopId: 'shop1' }) },
  };
  const completeText = vi.fn(overrides.completion ?? (async () => ({ text: GOOD_JSON, model: 'm' })));
  const ai = { configured: overrides.configured ?? true, completeText };
  const redis = { get: vi.fn().mockResolvedValue(null), set: vi.fn().mockResolvedValue(undefined) };
  const reviewService = {
    getPublicWidgetConfig: vi.fn().mockResolvedValue({ aiHighlightsEnabled: overrides.widgetEnabled ?? false }),
  };
  const waitUntil = vi.fn();
  const service = new HighlightsService(
    prisma as never,
    ai as never,
    redis as never,
    reviewService as never,
    waitUntil,
  );
  return { service, aiHighlight, completeText, waitUntil, redis };
};

describe('parseHighlights', () => {
  it('parses fenced JSON and strips markup and URL points', () => {
    const parsed = parseHighlights(
      '```json\n{"summary":"<b>Tốt</b> lắm","pros":["Bền","http://spam.vn","<i>Đẹp</i>"],"cons":[1,"Giá cao"]}\n```',
    );
    expect(parsed).toEqual({ summary: 'Tốt lắm', pros: ['Bền', 'Đẹp'], cons: ['Giá cao'] });
  });

  it('rejects non-JSON, empty summary and non-string input', () => {
    expect(parseHighlights('xin chào')).toBeNull();
    expect(parseHighlights('{"summary":"  ","pros":[]}')).toBeNull();
    expect(parseHighlights(null)).toBeNull();
  });

  it('caps pros at 4 and cons at 3', () => {
    const parsed = parseHighlights(
      JSON.stringify({ summary: 's', pros: ['1', '2', '3', '4', '5'], cons: ['a', 'b', 'c', 'd'] }),
    );
    expect(parsed?.pros).toHaveLength(4);
    expect(parsed?.cons).toHaveLength(3);
  });
});

describe('hashHighlightInput', () => {
  it('is order independent and changes when a review is edited', () => {
    const reviews = makeReviews(3);
    expect(hashHighlightInput(reviews)).toBe(hashHighlightInput([...reviews].reverse()));
    const edited = reviews.map((review, index) => (index === 1 ? { ...review, updatedAt: 9999 } : review));
    expect(hashHighlightInput(edited)).not.toBe(hashHighlightInput(reviews));
  });
});

describe('HighlightsService.generate', () => {
  it('refuses below five approved reviews without calling the model', async () => {
    const { service, completeText } = build({ reviews: makeReviews(4) });
    expect(await service.generate('s.mysapo.net', 'shop1', 'p1')).toEqual({ status: 'insufficient', reviewCount: 4 });
    expect(completeText).not.toHaveBeenCalled();
  });

  it('reports not_configured when AI is off', async () => {
    const { service, completeText } = build({ configured: false });
    expect((await service.generate('s.mysapo.net', 'shop1', 'p1')).status).toBe('not_configured');
    expect(completeText).not.toHaveBeenCalled();
  });

  it('stores a generated result', async () => {
    const { service, aiHighlight } = build();
    const outcome = await service.generate('s.mysapo.net', 'shop1', 'p1');
    expect(outcome.status).toBe('generated');
    expect(aiHighlight.upsert).toHaveBeenCalledTimes(1);
  });

  it('returns fresh without calling the model when the input is unchanged', async () => {
    const reviews = makeReviews(6);
    const row = {
      inputHash: hashHighlightInput(reviews),
      summary: 'cũ',
      pros: [],
      cons: [],
      reviewCount: 6,
      attemptedAt: new Date(Date.now() - 2 * HIGHLIGHTS_COOLDOWN_MS),
      generatedAt: new Date(Date.now() - 2 * HIGHLIGHTS_COOLDOWN_MS),
    };
    const { service, completeText } = build({ reviews, existing: row });
    expect((await service.generate('s.mysapo.net', 'shop1', 'p1')).status).toBe('fresh');
    expect(completeText).not.toHaveBeenCalled();
  });

  it('enforces the 24h cooldown after an input change, unless forced', async () => {
    const row = {
      inputHash: 'different',
      summary: 'cũ',
      pros: [],
      cons: [],
      reviewCount: 6,
      attemptedAt: new Date(Date.now() - 1000),
      generatedAt: new Date(Date.now() - 1000),
    };
    const blocked = build({ existing: row });
    expect((await blocked.service.generate('s.mysapo.net', 'shop1', 'p1')).status).toBe('cooldown');
    expect(blocked.completeText).not.toHaveBeenCalled();
    const forced = build({ existing: row });
    expect((await forced.service.generate('s.mysapo.net', 'shop1', 'p1', { force: true })).status).toBe('generated');
  });

  it('enforces the per-shop daily cap even when forced', async () => {
    const { service, completeText } = build({ generatedToday: HIGHLIGHTS_SHOP_DAILY_CAP });
    expect((await service.generate('s.mysapo.net', 'shop1', 'p1', { force: true })).status).toBe('daily_cap');
    expect(completeText).not.toHaveBeenCalled();
  });

  it('degrades to unavailable on model failure or unparseable output', async () => {
    const failing = build({
      completion: async () => {
        throw new Error('boom');
      },
    });
    expect((await failing.service.generate('s.mysapo.net', 'shop1', 'p1')).status).toBe('unavailable');
    const garbage = build({ completion: async () => ({ text: 'không phải JSON', model: 'm' }) });
    expect((await garbage.service.generate('s.mysapo.net', 'shop1', 'p1')).status).toBe('unavailable');
    expect(garbage.aiHighlight.upsert).not.toHaveBeenCalled();
  });
});

describe('HighlightsService.getPublic', () => {
  it('returns null and never triggers generation while the widget flag is off', async () => {
    const { service, waitUntil, completeText } = build({ widgetEnabled: false });
    expect(await service.getPublic('s.mysapo.net', 'p1')).toBeNull();
    expect(waitUntil).not.toHaveBeenCalled();
    expect(completeText).not.toHaveBeenCalled();
  });

  it('schedules a single background generation when enabled and stale', async () => {
    const { service, waitUntil, redis } = build({ widgetEnabled: true });
    expect(await service.getPublic('s.mysapo.net', 'p1')).toBeNull();
    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledTimes(1);
  });
});
