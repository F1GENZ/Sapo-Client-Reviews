import './shims/nestjs-common';
import {
  bumpStoreEdgeCache,
  evictSapoMediaEdgeCache,
  extractPublicStoreDomain,
  isCacheableStorefrontGet,
  peekSessionStoreDomain,
  serveSapoMediaWithEdgeCache,
  serveStorefrontWithEdgeCache,
} from './edge-cache';
import type { WorkerEnv } from './env';
import { StoreDO, type SapoQueueEvent } from './store-do';

export { StoreDO };

const STOREFRONT_ASSET_CACHE_CONTROL = 'public, max-age=14400, stale-while-revalidate=300';

const getStoreStub = (env: WorkerEnv): DurableObjectStub<StoreDO> => {
  const ns = env.STORE_DO ?? env.STORE;
  if (!ns) {
    throw new Error('STORE_DO DurableObjectNamespace binding is missing');
  }
  return ns.get(ns.idFromName('global'), { locationHint: 'apac' }) as DurableObjectStub<StoreDO>;
};

const clientIp = (request: Request): string =>
  request.headers.get('cf-connecting-ip') ||
  (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() ||
  '127.0.0.1';

const safeDecodeUri = (value: string): string | null => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

const extractSapoMediaKey = (pathname: string): string | null => {
  const lower = pathname.toLowerCase();
  if (lower.startsWith('/api/public/media/file/')) {
    return safeDecodeUri(pathname.slice('/api/public/media/file/'.length));
  }
  if (lower.startsWith('/api/media/file/')) {
    return safeDecodeUri(pathname.slice('/api/media/file/'.length));
  }
  if (lower.startsWith('/media/')) {
    return safeDecodeUri(pathname.slice('/media/'.length));
  }
  return null;
};

const recordSapoAnalytics = (
  env: WorkerEnv,
  request: Request,
  pathname: string,
  response: Response,
  startMs: number,
): Response => {
  if (env.ANALYTICS) {
    const latencyMs = Math.max(0, Date.now() - startMs);
    const cacheStatus = response.headers.get('X-Edge-Cache') || 'BYPASS';
    try {
      env.ANALYTICS.writeDataPoint({
        blobs: ['f1genz-sapo-reviews-api', request.method, pathname, cacheStatus],
        doubles: [response.status, latencyMs],
        indexes: ['f1genz-sapo-reviews-api'],
      });
    } catch {
      // Non-blocking Analytics Engine write.
    }
  }
  return response;
};

export const handleScheduledSweep = async (env: WorkerEnv): Promise<void> => {
  await getStoreStub(env).runDurabilitySweep();
};

export const handleSapoQueue = async (batch: MessageBatch<unknown>, env: WorkerEnv): Promise<void> => {
  const grouped = new Map<string, { messages: Message<unknown>[]; events: SapoQueueEvent[] }>();
  for (const msg of batch.messages) {
    const body = msg.body as Partial<SapoQueueEvent> | null;
    const storeDomain = typeof body?.storeDomain === 'string' ? body.storeDomain.trim().toLowerCase() : '';
    if (!storeDomain || !body?.kind) {
      msg.ack();
      continue;
    }
    const group = grouped.get(storeDomain) ?? { messages: [], events: [] };
    group.messages.push(msg);
    group.events.push({
      kind: body.kind,
      storeDomain,
      eventId: typeof body.eventId === 'string' ? body.eventId : undefined,
      deliveryId: typeof body.deliveryId === 'string' ? body.deliveryId : undefined,
      productId: typeof body.productId === 'string' ? body.productId : undefined,
      timestamp: typeof body.timestamp === 'number' ? body.timestamp : Date.now(),
    });
    grouped.set(storeDomain, group);
  }

  if (grouped.size === 0) return;

  const allEvents = [...grouped.values()].flatMap((g) => g.events);
  try {
    await getStoreStub(env).processQueuedBatch(allEvents);
    for (const [storeDomain, group] of grouped) {
      await bumpStoreEdgeCache(storeDomain);
      for (const msg of group.messages) msg.ack();
    }
  } catch (error) {
    console.error('sapo queue batch failed', error instanceof Error ? error.message : String(error));
    for (const group of grouped.values()) {
      for (const msg of group.messages) msg.retry();
    }
  }
};

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const startMs = Date.now();
    const url = new URL(request.url);
    // 1. Fast edge health probes
    if (
      request.method === 'GET' &&
      (url.pathname === '/livez' ||
        url.pathname === '/health' ||
        url.pathname === '/healthz' ||
        url.pathname === '/api/health' ||
        url.pathname === '/api/healthz')
    ) {
      return recordSapoAnalytics(
        env,
        request,
        url.pathname,
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
        startMs,
      );
    }
    // 1b. Block /api/internal/import/* at edge when MIGRATION_IMPORT_TOKEN is disabled
    if (url.pathname.startsWith('/api/internal/import/') && !String(env.MIGRATION_IMPORT_TOKEN ?? '').trim()) {
      return recordSapoAnalytics(
        env,
        request,
        url.pathname,
        new Response(
          JSON.stringify({
            message: `Cannot ${request.method} ${url.pathname}`,
            error: 'Not Found',
            statusCode: 404,
          }),
          {
            status: 404,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          },
        ),
        startMs,
      );
    }

    // 2. Storefront static widget JS/CSS
    if (
      request.method === 'GET' &&
      (url.pathname === '/storefront/f1genz-storefront.js' ||
        url.pathname === '/storefront/review-widget.js' ||
        url.pathname === '/storefront/f1genz-storefront.css' ||
        url.pathname === '/storefront/review-widget.css') &&
      env.ASSETS
    ) {
      const isJs = url.pathname.endsWith('.js');
      const canonicalPath = isJs ? '/storefront/f1genz-storefront.js' : '/storefront/f1genz-storefront.css';
      const assetUrl = new URL(request.url);
      assetUrl.pathname = canonicalPath;
      const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
      if (assetRes.status === 200) {
        return recordSapoAnalytics(
          env,
          request,
          url.pathname,
          new Response(assetRes.body, {
            status: 200,
            headers: {
              'Content-Type': isJs ? 'application/javascript; charset=utf-8' : 'text/css; charset=utf-8',
              'Cache-Control': STOREFRONT_ASSET_CACHE_CONTROL,
              'Access-Control-Allow-Origin': '*',
              'X-Content-Type-Options': 'nosniff',
              'X-Edge-Cache': 'HIT',
            },
          }),
          startMs,
        );
      }
    }

    // 2b. R2 Media Edge Cache route (GET/HEAD served at edge; DELETE goes through StoreDO so lifecycleGeneration and token revocation are enforced)
    const mediaKey = extractSapoMediaKey(url.pathname);
    if (mediaKey !== null && (request.method === 'GET' || request.method === 'HEAD')) {
      const mediaRes = await serveSapoMediaWithEdgeCache(request, env.MEDIA_BUCKET, mediaKey);
      return recordSapoAnalytics(env, request, url.pathname, mediaRes, startMs);
    }

    // 3. Edge rate limit on public storefront API
    if (url.pathname.startsWith('/api/public/') && env.PUBLIC_SAPO_RATE_LIMITER) {
      const { success } = await env.PUBLIC_SAPO_RATE_LIMITER.limit({
        key: `${url.pathname}:${clientIp(request)}`,
      });
      if (!success) {
        return recordSapoAnalytics(
          env,
          request,
          url.pathname,
          new Response(
            JSON.stringify({
              message: 'Too many requests, please try again later.',
              error: 'Too Many Requests',
              statusCode: 429,
            }),
            {
              status: 429,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Retry-After': '60',
                'X-Content-Type-Options': 'nosniff',
              },
            },
          ),
          startMs,
        );
      }
    }

    const forwardToStore = () => getStoreStub(env).fetch(request);

    // 4. Edge Cache for public storefront GET endpoints
    if (isCacheableStorefrontGet(request)) {
      const cachedRes = await serveStorefrontWithEdgeCache(request, forwardToStore);
      return recordSapoAnalytics(env, request, url.pathname, cachedRes, startMs);
    }

    let response = await forwardToStore();
    const evictedMediaHeader = response.headers.get('x-evict-media-keys');
    if (evictedMediaHeader) {
      const keys = evictedMediaHeader.split(',').map((k) => k.trim()).filter(Boolean);
      if (keys.length > 0) {
        await evictSapoMediaEdgeCache(keys);
      }
      const cleanedHeaders = new Headers(response.headers);
      cleanedHeaders.delete('x-evict-media-keys');
      response = new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: cleanedHeaders,
      });
    }
    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      request.method !== 'OPTIONS' &&
      response.status < 400
    ) {
      const targetStore =
        extractPublicStoreDomain(request) ||
        peekSessionStoreDomain(request) ||
        normalizeStoreHeader(request);
      if (targetStore) {
        await bumpStoreEdgeCache(targetStore);
      }
    }
    return recordSapoAnalytics(env, request, url.pathname, response, startMs);
  },
  async queue(batch: MessageBatch<unknown>, env: WorkerEnv): Promise<void> {
    await handleSapoQueue(batch, env);
  },
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      handleScheduledSweep(env).catch((error: unknown) => {
        console.error('sapo durability sweep failed', error instanceof Error ? error.message : String(error));
      }),
    );
  },
} satisfies ExportedHandler<WorkerEnv>;

const normalizeStoreHeader = (request: Request): string => {
  const raw = request.headers.get('x-sapo-shop-domain') || request.headers.get('x-shop-domain') || '';
  return raw.trim().toLowerCase();
};
