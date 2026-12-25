import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerRoot = path.resolve(__dirname, '..', '..');
const fixtureHtmlPath = path.join(__dirname, 'modal-portal.fixture.html');
const jsAssetPath = path.join(workerRoot, 'public', 'storefront', 'f1genz-storefront.js');
const cssAssetPath = path.join(workerRoot, 'public', 'storefront', 'f1genz-storefront.css');
const shotDir = process.env.F1GENZ_SHOT_DIR ? path.resolve(process.env.F1GENZ_SHOT_DIR) : '';
const metricsOut = process.env.F1GENZ_METRICS_OUT ? path.resolve(process.env.F1GENZ_METRICS_OUT) : '';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    'playwright',
    path.resolve(workerRoot, '..', 'client', 'node_modules', 'playwright'),
    'E:/Work/apps/F1GENZ_Review_Sapo/client/node_modules/playwright',
    'E:/Work/apps/F1GENZ_Review/client/node_modules/playwright',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      // Try next candidate
    }
  }
  throw new Error(`Playwright not found in candidates: ${candidates.join(', ')}`);
}

const { chromium } = loadPlaywright();

async function launchChromium() {
  const explicit = process.env.CHROME_PATH;
  if (explicit && fs.existsSync(explicit)) {
    return chromium.launch({ headless: true, executablePath: explicit });
  }
  const bundled = chromium.executablePath();
  if (bundled && fs.existsSync(bundled)) {
    return chromium.launch({ headless: true });
  }
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ headless: true, channel });
    } catch {
      // Try next channel
    }
  }
  const systemPaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of systemPaths) {
    if (fs.existsSync(p)) {
      return chromium.launch({ headless: true, executablePath: p });
    }
  }
  return chromium.launch({ headless: true });
}

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const SAMPLE_SVG = (label, bg) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240" viewBox="0 0 360 240"><rect width="360" height="240" fill="${bg}"/><text x="180" y="128" fill="#ffffff" font-family="sans-serif" font-size="24" font-weight="700" text-anchor="middle">${label}</text></svg>`,
    'utf8',
  );

const SHOP_CONFIG = {
  titleText: 'Đánh giá sản phẩm',
  accentColor: '#e11d48',
  starColor: '#f59e0b',
  starBgColor: '#cbd5e1',
  textColor: '#1f2937',
  mutedColor: '#4b5563',
  bgColor: '#fffbeb',
  bgAltColor: '#fef3c7',
  borderColor: '#fcd34d',
  verifiedColor: '#059669',
  radius: 16,
  showTitle: true,
  showDate: true,
  showFilter: true,
  showSort: true,
  allowQnA: true,
  allowImage: true,
  allowVideo: true,
  allowReply: true,
  curatedSliderEnabled: false,
  reviewLayout: 'grid',
  reviewQnaDisplayMode: 'stacked',
  qnaDisplayMode: 'list',
  formTitleMode: 'optional',
  formContentMode: 'optional',
  formEmailMode: 'optional',
  formPhoneMode: 'optional',
};

function startTestServer() {
  const recorded = {
    reviewPosts: [],
    qnaPosts: [],
    uploadTickets: [],
    uploads: [],
    reviewPostDelayMs: 0,
  };

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    const sendJson = (status, body) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-store-domain',
      });
      res.end();
      return;
    }

    if (pathname === '/' || pathname === '/fixture.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(fixtureHtmlPath));
      return;
    }
    if (pathname === '/storefront/f1genz-storefront.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(fs.readFileSync(jsAssetPath));
      return;
    }
    if (pathname === '/storefront/f1genz-storefront.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end(fs.readFileSync(cssAssetPath));
      return;
    }
    if (pathname === '/media/sample-1.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
      res.end(SAMPLE_SVG('Sapo Photo 1', '#2563eb'));
      return;
    }
    if (pathname === '/media/sample-2.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
      res.end(SAMPLE_SVG('Sapo Photo 2', '#059669'));
      return;
    }
    if (pathname === '/media/uploaded.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(TINY_PNG);
      return;
    }

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks);
    let jsonBody = null;
    if ((req.headers['content-type'] || '').includes('application/json') && rawBody.length) {
      try {
        jsonBody = JSON.parse(rawBody.toString('utf8'));
      } catch {
        jsonBody = null;
      }
    }

    const origin = `http://127.0.0.1:${server.address().port}`;
    const longText = Array.from({ length: 14 }, (_, i) => `Dòng nhận xét Sapo chi tiết số ${i + 1} rất hài lòng với chất lượng sản phẩm.`).join(' ');

    if (pathname === '/api/public/reviews/config/widget') {
      return sendJson(200, { data: SHOP_CONFIG });
    }
    if (pathname === '/api/public/reviews/popup-feed') {
      return sendJson(200, { data: { enabled: false, items: [] } });
    }
    if (pathname.endsWith('/slider') && pathname.includes('/api/public/reviews/')) {
      return sendJson(200, { data: { v: 1, items: [] } });
    }
    if (pathname.endsWith('/summary') && pathname.includes('/api/public/reviews/')) {
      return sendJson(200, {
        data: { avg: 5, count: 1, distribution: { 5: 1, 4: 0, 3: 0, 2: 0, 1: 0 } },
      });
    }
    if (pathname === '/api/public/reviews/1074668505' && req.method === 'GET') {
      return sendJson(200, {
        data: [
          {
            id: 'rev-1',
            author: 'Nguyễn Minh Anh',
            rating: 5,
            title: 'Đóng gói chắc chắn',
            content: longText,
            verified: true,
            created_at: Date.now() - 3600_000,
            media: [
              { url: `${origin}/media/sample-1.svg`, type: 'image' },
              { url: `${origin}/media/sample-2.svg`, type: 'image' },
            ],
          },
        ],
      });
    }
    if (pathname === '/api/public/reviews/1074668505' && req.method === 'POST') {
      if (recorded.reviewPostDelayMs > 0) {
        await new Promise((r) => setTimeout(r, recorded.reviewPostDelayMs));
      }
      recorded.reviewPosts.push(jsonBody);
      return sendJson(201, { data: { id: 'rev-new', status: 'pending' } });
    }
    if (pathname === '/api/public/qna/1074668505' && req.method === 'GET') {
      return sendJson(200, {
        data: [
          {
            id: 'qna-1',
            author: 'Trần Gia Bảo',
            question: 'Sản phẩm có bảo hành chính hãng không?',
            answer: 'Có bảo hành 12 tháng toàn quốc ạ.',
            answered_by: 'Shop',
            created_at: Date.now() - 7200_000,
          },
        ],
      });
    }
    if (pathname === '/api/public/qna/1074668505' && req.method === 'POST') {
      recorded.qnaPosts.push(jsonBody);
      return sendJson(201, { data: { id: 'qna-new', status: 'pending' } });
    }
    if (pathname === '/api/public/media/ticket' && req.method === 'POST') {
      recorded.uploadTickets.push(jsonBody);
      return sendJson(200, { data: { ticket: 'mock-ticket-1' } });
    }
    if (pathname === '/api/public/media/upload' && req.method === 'POST') {
      recorded.uploads.push({ size: rawBody.length, query: reqUrl.search });
      return sendJson(200, { data: { url: `${origin}/media/uploaded.png`, type: 'image' } });
    }

    sendJson(404, { error: 'not_found', pathname });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, recorded });
    });
  });
}

async function measureBoxInViewport(page, boxSelector, overlaySelector) {
  return page.evaluate(({ boxSel, overlaySel }) => {
    const overlay = document.querySelector(overlaySel);
    const box = document.querySelector(boxSel);
    const container = document.querySelector('#PageContainer');
    if (!overlay || !box) {
      return { found: false, overlayFound: !!overlay, boxFound: !!box };
    }
    const oRect = overlay.getBoundingClientRect();
    const bRect = box.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = Math.round(bRect.left + bRect.width / 2);
    const cy = Math.round(bRect.top + bRect.height / 2);
    const hitEl = cx >= 0 && cy >= 0 && cx < vw && cy < vh ? document.elementFromPoint(cx, cy) : null;
    const hitInside = Boolean(hitEl && (overlay.contains(hitEl) || box.contains(hitEl)));
    const insideTransformedAncestor = Boolean(container && container.contains(overlay));
    const computedBox = window.getComputedStyle(box);
    const submitBtn = overlay.querySelector('[data-action="submit-form"]');
    const computedSubmit = submitBtn ? window.getComputedStyle(submitBtn) : null;
    const portalHost = overlay.closest('[data-f1genz-sapo-review-portal]') || overlay.parentElement;
    return {
      found: true,
      viewport: { width: vw, height: vh },
      scrollY: Math.round(window.scrollY),
      insideTransformedAncestor,
      overlayRect: {
        top: Math.round(oRect.top),
        left: Math.round(oRect.left),
        right: Math.round(oRect.right),
        bottom: Math.round(oRect.bottom),
        width: Math.round(oRect.width),
        height: Math.round(oRect.height),
      },
      boxRect: {
        top: Math.round(bRect.top),
        left: Math.round(bRect.left),
        right: Math.round(bRect.right),
        bottom: Math.round(bRect.bottom),
        width: Math.round(bRect.width),
        height: Math.round(bRect.height),
      },
      centerDelta: {
        dx: Math.round(Math.abs(bRect.left + bRect.width / 2 - vw / 2)),
        dy: Math.round(Math.abs(bRect.top + bRect.height / 2 - vh / 2)),
      },
      inViewport:
        bRect.top >= 0 &&
        bRect.left >= 0 &&
        bRect.bottom <= vh &&
        bRect.right <= vw &&
        bRect.width > 40 &&
        bRect.height > 40,
      hitInside,
      hitTag: hitEl ? `${hitEl.tagName}.${hitEl.className}` : null,
      styles: {
        bgColor: computedBox.backgroundColor,
        borderRadius: computedBox.borderRadius,
        fontSize: computedBox.fontSize,
        boxSizing: computedBox.boxSizing,
        submitBg: computedSubmit ? computedSubmit.backgroundColor : null,
      },
      lang: portalHost ? portalHost.getAttribute('lang') : null,
      dir: portalHost ? portalHost.getAttribute('dir') : null,
    };
  }, { boxSel: boxSelector, overlaySel: overlaySelector });
}

async function openWidgetPage(browser, baseUrl, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(`${baseUrl}/fixture.html`, { waitUntil: 'networkidle' });
  await page.waitForSelector('f1genz-reviews-panel [data-action="open-form"]');
  await page.waitForSelector('f1genz-qna-panel [data-action="open-form"]');

  await page.evaluate(() => {
    const widget = document.querySelector('f1genz-reviews');
    widget.scrollIntoView({ behavior: 'instant', block: 'start' });
  });
  await page.waitForTimeout(150);
  return { context, page, pageErrors };
}

async function maybeShot(page, name) {
  if (!shotDir) return null;
  fs.mkdirSync(shotDir, { recursive: true });
  const filePath = path.join(shotDir, `${name}.png`);
  await page.screenshot({ path: filePath, fullPage: false });
  return filePath;
}

const collectedMetrics = {};

test('Sapo storefront modals & lightbox under transformed/will-change/filter/contain ancestor', async (t) => {
  let server = null;
  let browser = null;
  t.after(async () => {
    if (browser) {
      await browser.close().catch(() => {});
      browser = null;
    }
    if (server) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(() => r()));
      server = null;
    }
    if (metricsOut) {
      fs.mkdirSync(path.dirname(metricsOut), { recursive: true });
      fs.writeFileSync(metricsOut, JSON.stringify(collectedMetrics, null, 2));
    }
  });

  const started = await startTestServer();
  server = started.server;
  const { baseUrl, recorded } = started;
  browser = await launchChromium();

  for (const viewport of [
    { label: '1440', width: 1440, height: 900 },
    { label: '375', width: 375, height: 812 },
  ]) {
    await t.test(`D2-geom: all 3 dialog types + review detail fit viewport at ${viewport.label}px inside transformed ancestor`, async () => {
      const { context, page, pageErrors } = await openWidgetPage(browser, baseUrl, {
        width: viewport.width,
        height: viewport.height,
      });
      const vpMetrics = {};

      try {
        // 1. Write Review modal
        await page.click('f1genz-reviews-panel [data-action="open-form"]');
        await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"] .f1genz-sapo-review-modal-box');
        await page.waitForTimeout(80);
        const reviewMetrics = await measureBoxInViewport(
          page,
          '.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"] .f1genz-sapo-review-modal-box',
          '.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]',
        );
        vpMetrics.reviewForm = reviewMetrics;
        await maybeShot(page, `review-form-${viewport.label}`);

        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);

        // 2. Ask Question (QnA) modal
        await page.evaluate(() => {
          document.querySelector('f1genz-qna-panel').scrollIntoView({ behavior: 'instant', block: 'center' });
        });
        await page.waitForTimeout(80);
        await page.click('f1genz-qna-panel [data-action="open-form"]');
        await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-qna-form"] .f1genz-sapo-review-modal-box');
        await page.waitForTimeout(80);
        const qnaMetrics = await measureBoxInViewport(
          page,
          '.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-qna-form"] .f1genz-sapo-review-modal-box',
          '.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-qna-form"]',
        );
        vpMetrics.qnaForm = qnaMetrics;
        await maybeShot(page, `qna-form-${viewport.label}`);

        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);

        // 3. Lightbox (image zoom)
        await page.evaluate(() => {
          document.querySelector('f1genz-reviews-panel').scrollIntoView({ behavior: 'instant', block: 'center' });
        });
        await page.waitForTimeout(80);
        await page.click('f1genz-reviews-panel [data-action="open-media"]');
        await page.waitForSelector('.f1genz-sapo-review-lightbox[data-kind="f1genz-sapo-review-lightbox"] .f1genz-sapo-review-lightbox__inner');
        await page.waitForTimeout(80);
        const lightboxMetrics = await measureBoxInViewport(
          page,
          '.f1genz-sapo-review-lightbox[data-kind="f1genz-sapo-review-lightbox"] .f1genz-sapo-review-lightbox__inner',
          '.f1genz-sapo-review-lightbox[data-kind="f1genz-sapo-review-lightbox"]',
        );
        vpMetrics.lightbox = lightboxMetrics;
        await maybeShot(page, `lightbox-${viewport.label}`);

        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);

        // 4. Review detail modal
        const detailToggle = await page.$('f1genz-reviews-panel [data-action="open-review-detail"]:not([hidden])');
        if (detailToggle) {
          await detailToggle.click();
          await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-detail"] .f1genz-sapo-review-modal-box');
          await page.waitForTimeout(80);
          const detailMetrics = await measureBoxInViewport(
            page,
            '.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-detail"] .f1genz-sapo-review-modal-box',
            '.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-detail"]',
          );
          vpMetrics.reviewDetail = detailMetrics;
          await page.keyboard.press('Escape');
        }

        collectedMetrics[`vp_${viewport.label}`] = vpMetrics;

        for (const [label, m] of Object.entries(vpMetrics)) {
          assert.equal(m.found, true, `${label} @${viewport.label}px must render`);
          assert.equal(
            m.inViewport,
            true,
            `${label} @${viewport.label}px must fit inside viewport, got boxRect=${JSON.stringify(m.boxRect)} vs viewport=${JSON.stringify(m.viewport)}`,
          );
          assert.ok(
            m.centerDelta.dx <= 4 && m.centerDelta.dy <= 4,
            `${label} @${viewport.label}px must be centered in viewport, got centerDelta=${JSON.stringify(m.centerDelta)}`,
          );
          assert.equal(
            m.hitInside,
            true,
            `${label} @${viewport.label}px center must be interactive (not covered by header/ancestor), hit=${m.hitTag}`,
          );
          assert.equal(
            m.insideTransformedAncestor,
            false,
            `${label} @${viewport.label}px must render outside #PageContainer (portal/body)`,
          );
        }

        assert.equal(reviewMetrics.styles.bgColor, 'rgb(255, 251, 235)', 'review modal preserves shop bgColor');
        assert.equal(reviewMetrics.styles.submitBg, 'rgb(225, 29, 72)', 'review modal preserves shop accentColor');
        assert.equal(reviewMetrics.styles.borderRadius, '16px', 'review modal preserves shop radius');
        assert.equal(reviewMetrics.styles.boxSizing, 'border-box', 'review modal preserves widget box-sizing');
        assert.equal(reviewMetrics.styles.fontSize, '19.125px', 'review modal preserves widget scale 1.125 * 17px');
        assert.equal(reviewMetrics.lang, 'en', 'review modal portal inherits ancestor lang');

        assert.equal(qnaMetrics.styles.bgColor, 'rgb(255, 251, 235)', 'qna modal preserves shop bgColor');
        assert.equal(qnaMetrics.styles.submitBg, 'rgb(225, 29, 72)', 'qna modal preserves shop accentColor');
        assert.equal(qnaMetrics.lang, 'en', 'qna modal portal inherits ancestor lang');

        assert.deepEqual(pageErrors, [], `unexpected page errors: ${pageErrors.join('; ')}`);
      } finally {
        await context.close();
      }
    });
  }

  await t.test('Asset gzip budgets and portal contract hold', () => {
    const jsBuf = fs.readFileSync(jsAssetPath);
    const cssBuf = fs.readFileSync(cssAssetPath);
    const jsGzip = zlib.gzipSync(jsBuf).length;
    const cssGzip = zlib.gzipSync(cssBuf).length;
    assert.ok(jsGzip <= 36 * 1024, `Sapo storefront JS gzip ${jsGzip}B unexpectedly large`);
    assert.ok(cssGzip <= 10 * 1024, `Sapo storefront CSS gzip ${cssGzip}B unexpectedly large`);
    const jsText = jsBuf.toString('utf8');
    const cssText = cssBuf.toString('utf8');
    assert.ok(jsText.includes('f1genz-sapo-review-portal'), 'built Sapo JS contains portal runtime');
    assert.ok(cssText.includes('.f1genz-sapo-review-portal'), 'Sapo CSS scopes portal container');
    assert.equal(jsText.includes('id="f1genz-sapo-review-input-author"'), false, 'built Sapo JS has no hardcoded duplicate author ID');
    assert.equal(/(?:^|[;{]\s*)outline\s*:(?!\s*none\b)/im.test(cssText), false, 'Sapo CSS respects no-outline rule');
  });

  await t.test('D2-behavior: open/type/close (X, Esc, backdrop), scroll lock, focus return, upload & submit, no orphans or duplicate IDs', async () => {
    const { context, page, pageErrors } = await openWidgetPage(browser, baseUrl, { width: 1440, height: 900 });
    try {
      const checkDuplicateIds = () =>
        page.evaluate(() => {
          const seen = new Map();
          const dups = [];
          document.querySelectorAll('[id]').forEach((el) => {
            const count = (seen.get(el.id) || 0) + 1;
            seen.set(el.id, count);
            if (count === 2) dups.push(el.id);
          });
          return dups;
        });

      const readScrollLockState = () =>
        page.evaluate(() => ({
          scrollY: Math.round(window.scrollY),
          htmlOverflow: getComputedStyle(document.documentElement).overflowY,
          bodyOverflow: getComputedStyle(document.body).overflowY,
          lockAttr: document.documentElement.hasAttribute('data-f1genz-sapo-scroll-locked'),
        }));

      const beforeOpen = await readScrollLockState();
      assert.ok(beforeOpen.scrollY > 3000, `expected scrolled page, got scrollY=${beforeOpen.scrollY}`);

      // Review modal: open -> scroll lock -> type -> close X -> unlock & focus return
      await page.click('f1genz-reviews-panel [data-action="open-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]');
      assert.deepEqual(await checkDuplicateIds(), [], 'no duplicate IDs while review modal is open');

      const lockedState = await readScrollLockState();
      assert.equal(
        lockedState.htmlOverflow === 'hidden' || lockedState.bodyOverflow === 'hidden',
        true,
        `scroll must be locked when modal opens, got ${JSON.stringify(lockedState)}`,
      );
      await page.mouse.move(20, 20);
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(80);
      const duringLockY = await page.evaluate(() => Math.round(window.scrollY));
      assert.equal(duringLockY, lockedState.scrollY, 'page scrollY must remain frozen under wheel scroll while locked');

      await page.fill('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"] input[name="title"]', 'Rất tốt');
      await page.fill('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"] textarea[name="content"]', 'Đúng mô tả');
      await page.fill('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"] input[name="author"]', 'Lê Quốc Bảo');

      await page.click('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"] [data-action="close-form"]');
      await page.waitForTimeout(80);
      assert.equal(await page.locator('.f1genz-sapo-review-modal-overlay').count(), 0, 'no modal left after X close');
      const afterXUnlock = await readScrollLockState();
      assert.notEqual(afterXUnlock.htmlOverflow, 'hidden');
      assert.notEqual(afterXUnlock.bodyOverflow, 'hidden');
      const focusAfterX = await page.evaluate(() =>
        document.activeElement?.matches('f1genz-reviews-panel [data-action="open-form"]') ?? false,
      );
      assert.equal(focusAfterX, true, 'focus returns to open-form button after X close');

      // Open -> Close via Esc
      await page.click('f1genz-reviews-panel [data-action="open-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      assert.equal(await page.locator('.f1genz-sapo-review-modal-overlay').count(), 0, 'no modal left after Esc');
      const focusAfterEsc = await page.evaluate(() =>
        document.activeElement?.matches('f1genz-reviews-panel [data-action="open-form"]') ?? false,
      );
      assert.equal(focusAfterEsc, true, 'focus returns after Esc');

      // Open -> Close via Backdrop click
      await page.click('f1genz-reviews-panel [data-action="open-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]');
      await page.mouse.click(12, 12);
      await page.waitForTimeout(80);
      assert.equal(await page.locator('.f1genz-sapo-review-modal-overlay').count(), 0, 'no modal left after backdrop click');
      const focusAfterBackdrop = await page.evaluate(() =>
        document.activeElement?.matches('f1genz-reviews-panel [data-action="open-form"]') ?? false,
      );
      assert.equal(focusAfterBackdrop, true, 'focus returns after backdrop click');

      // Upload image + Submit review + Escape ignored while submitting
      recorded.reviewPostDelayMs = 350;
      await page.click('f1genz-reviews-panel [data-action="open-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]');
      await page.click('.f1genz-sapo-review-modal-star[data-rating="5"]');
      await page.fill('input[name="author"]', 'Lê Quốc Bảo');
      await page.fill('textarea[name="content"]', 'Ảnh thực tế rất đẹp');
      const fileInput = page.locator('.f1genz-sapo-review-modal-overlay input[type="file"]');
      await fileInput.setInputFiles({
        name: 'evidence.png',
        mimeType: 'image/png',
        buffer: TINY_PNG,
      });
      await page.waitForSelector('.f1genz-sapo-review-file-thumb');
      await page.click('[data-action="submit-form"]');
      await page.waitForTimeout(100);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      assert.equal(
        await page.locator('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]').count(),
        1,
        'Escape during in-flight submit must keep form open',
      );
      await page.waitForSelector('.f1genz-sapo-review-placeholder[role="status"]');
      assert.equal(recorded.uploadTickets.length, 1, 'upload ticket requested');
      assert.equal(recorded.uploads.length, 1, 'image uploaded');
      assert.equal(recorded.reviewPosts.length, 1, 'review submitted');
      assert.equal(recorded.reviewPosts[0].author, 'Lê Quốc Bảo');
      assert.equal(recorded.reviewPosts[0].media?.[0]?.type, 'image');
      recorded.reviewPostDelayMs = 0;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);

      // QnA form: open, type, submit, close & focus return
      await page.click('f1genz-qna-panel [data-action="open-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-qna-form"]');
      assert.deepEqual(await checkDuplicateIds(), [], 'no duplicate IDs while QnA modal is open');
      await page.fill('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-qna-form"] input[name="author"]', 'Phạm Thảo');
      await page.fill('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-qna-form"] textarea[name="question"]', 'Có size XL không shop?');
      await page.click('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-qna-form"] [data-action="submit-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-qna-form"] [role="status"]');
      assert.equal(recorded.qnaPosts.length, 1, 'QnA submitted');
      assert.equal(recorded.qnaPosts[0].author, 'Phạm Thảo');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      const qnaFocusReturned = await page.evaluate(() =>
        document.activeElement?.matches('f1genz-qna-panel [data-action="open-form"]') ?? false,
      );
      assert.equal(qnaFocusReturned, true, 'focus returns to QnA open button');

      // Nested detail + lightbox
      const detailBtn = await page.$('f1genz-reviews-panel [data-action="open-review-detail"]:not([hidden])');
      if (detailBtn) {
        await detailBtn.click();
        await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-detail"]');
        await page.click('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-detail"] [data-action="open-review-detail-media"]');
        await page.waitForSelector('.f1genz-sapo-review-lightbox');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);
        assert.equal(await page.locator('.f1genz-sapo-review-lightbox').count(), 0, 'first Esc closes lightbox');
        assert.equal(await page.locator('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-detail"]').count(), 1, 'detail stays open');
        const stillLocked = await readScrollLockState();
        assert.equal(stillLocked.htmlOverflow === 'hidden' || stillLocked.bodyOverflow === 'hidden', true, 'scroll stays locked while detail open');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);
        assert.equal(await page.locator('.f1genz-sapo-review-modal-overlay').count(), 0);
      }

      // Teardown / re-mount: 0 orphans & scroll unlocked
      await page.click('f1genz-reviews-panel [data-action="open-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]');
      await page.evaluate(() => {
        document.querySelector('f1genz-reviews').remove();
      });
      await page.waitForTimeout(80);
      assert.equal(await page.locator('.f1genz-sapo-review-modal-overlay, .f1genz-sapo-review-lightbox, [data-f1genz-sapo-review-portal]').count(), 0, '0 orphans after widget removal');
      const afterRemoveUnlock = await readScrollLockState();
      assert.notEqual(afterRemoveUnlock.htmlOverflow, 'hidden');
      assert.notEqual(afterRemoveUnlock.bodyOverflow, 'hidden');

      await page.evaluate(() => {
        const host = document.querySelector('#widget-host');
        host.innerHTML = '<f1genz-reviews product-id="1074668505" storeDomain="demo.mysapo.net" style="--f1genz-sapo-review-scale: 1.125;"></f1genz-reviews>';
      });
      await page.waitForSelector('f1genz-reviews-panel [data-action="open-form"]');
      await page.click('f1genz-reviews-panel [data-action="open-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]');
      assert.equal(await page.locator('.f1genz-sapo-review-modal-overlay').count(), 1, 'exactly 1 modal after remount');
      assert.deepEqual(await checkDuplicateIds(), [], 'no duplicate IDs after remount');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      assert.equal(await page.locator('.f1genz-sapo-review-modal-overlay, .f1genz-sapo-review-lightbox, [data-f1genz-sapo-review-portal]').count(), 0, '0 orphans after remount close');

      // Extreme edge case: document.body itself has transform + will-change
      await page.evaluate(() => {
        document.body.style.transform = 'translate3d(0, 0, 0)';
        document.body.style.willChange = 'transform';
      });
      await page.click('f1genz-reviews-panel [data-action="open-form"]');
      await page.waitForSelector('.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]');
      const bodyTransformedMetrics = await measureBoxInViewport(
        page,
        '.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"] .f1genz-sapo-review-modal-box',
        '.f1genz-sapo-review-modal-overlay[data-kind="f1genz-sapo-review-form"]',
      );
      const mountedOnHtml = await page.evaluate(() => {
        const portal = document.querySelector('[data-f1genz-sapo-review-portal="modal"]');
        return Boolean(portal && portal.parentElement === document.documentElement);
      });
      assert.equal(mountedOnHtml, true, 'portal escapes transformed body onto document.documentElement');
      assert.equal(bodyTransformedMetrics.inViewport, true, 'modal fits viewport when body is transformed');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      await page.evaluate(() => {
        document.body.style.removeProperty('transform');
        document.body.style.removeProperty('will-change');
      });

      assert.deepEqual(pageErrors, [], `unexpected page errors: ${pageErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
});
