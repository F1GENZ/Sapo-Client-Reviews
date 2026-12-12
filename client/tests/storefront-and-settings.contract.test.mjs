import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const storefrontJsPath = path.join(repoRoot, 'storefront/snippets/f1genz-storefront.js');
const settingsJsxPath = path.join(repoRoot, 'client/src/pages/settings/index.jsx');

function loadStorefrontInSandbox(search = '') {
  const code = fs.readFileSync(storefrontJsPath, 'utf8');
  const registry = new Map();
  const fetchCalls = [];

  class FakeHTMLElement {
    constructor() {
      this._attrs = new Map();
      this.innerHTML = '';
      this.style = { setProperty() {} };
    }
    setAttribute(k, v) {
      this._attrs.set(k, String(v));
    }
    getAttribute(k) {
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    addEventListener() {}
    querySelector() {
      return null;
    }
    querySelectorAll() {
      return [];
    }
    closest() {
      return null;
    }
  }

  const fakeWindow = {
    location: {
      origin: 'https://demo.mysapo.net',
      hostname: 'demo.mysapo.net',
      pathname: '/san-pham-test',
      search,
      href: `https://demo.mysapo.net/san-pham-test${search}`,
    },
    innerWidth: 1280,
    __F1GENZ_STOREFRONT_CONFIG: {
      apiUrl: 'https://api-sapo-reviews.f1genz.dev',
      storeDomain: 'demo.mysapo.net',
    },
    addEventListener() {},
    removeEventListener() {},
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
    setInterval() {
      return 1;
    },
    clearInterval() {},
    requestAnimationFrame(fn) {
      return fn();
    },
    cancelAnimationFrame() {},
    sessionStorage: {
      getItem() {
        return null;
      },
      setItem() {},
    },
    fetch: async (url, init = {}) => {
      fetchCalls.push({ url: String(url), init });
      if (String(url).includes('/config/widget')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              requireLogin: true,
              requirePurchaseToReview: true,
              formTitleMode: 'optional',
              formContentMode: 'optional',
              formEmailMode: 'optional',
              formPhoneMode: 'optional',
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { id: 'rev_1' } }),
      };
    },
  };

  const sandbox = {
    window: fakeWindow,
    self: fakeWindow,
    globalThis: fakeWindow,
    document: {
      readyState: 'complete',
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById() {
        return null;
      },
      querySelector() {
        return null;
      },
      querySelectorAll() {
        return [];
      },
      createElement() {
        return new FakeHTMLElement();
      },
      addEventListener() {},
    },
    Element: FakeHTMLElement,
    HTMLElement: FakeHTMLElement,
    HTMLInputElement: class {},
    HTMLTextAreaElement: class {},
    HTMLSelectElement: class {},
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      observe() {}
      disconnect() {}
    },
    customElements: {
      get(name) {
        return registry.get(name);
      },
      define(name, ctor) {
        registry.set(name, ctor);
      },
    },
    URL,
    URLSearchParams,
    Headers,
    FormData,
    fetch: fakeWindow.fetch,
    sessionStorage: fakeWindow.sessionStorage,
    requestAnimationFrame: fakeWindow.requestAnimationFrame,
    cancelAnimationFrame: fakeWindow.cancelAnimationFrame,
    setTimeout: fakeWindow.setTimeout,
    clearTimeout: fakeWindow.clearTimeout,
    setInterval: fakeWindow.setInterval,
    clearInterval: fakeWindow.clearInterval,
    console,
  };

  vm.runInNewContext(code, sandbox, { filename: 'f1genz-storefront.js' });
  return { registry, fetchCalls, window: fakeWindow };
}

test('P1-2: storefront with ?f1genz_review_token= renders open-form and submits review_token even when requireLogin & requirePurchaseToReview are enabled', async () => {
  const token = 'rr1.77001.' + 'a'.repeat(64);
  const { registry, fetchCalls } = loadStorefrontInSandbox(`?f1genz_review_token=${encodeURIComponent(token)}&f1genz_write=1`);
  const ReviewsCtor = registry.get('f1genz-reviews-panel');
  assert.ok(ReviewsCtor, 'f1genz-reviews-panel custom element should be registered');

  const el = new ReviewsCtor();
  el.setAttribute('product-id', '95252031');
  el.setAttribute('storeDomain', 'demo.mysapo.net');
  el.config = {
    ...el.config,
    requireLogin: true,
    requirePurchaseToReview: true,
    formTitleMode: 'optional',
    formContentMode: 'optional',
    formEmailMode: 'optional',
    formPhoneMode: 'optional',
  };

  assert.equal(el.canOpenReviewForm(), true, 'canOpenReviewForm must allow opening with review token');
  const writeMarkup = el.renderWriteAction();
  assert.match(writeMarkup, /data-action="open-form"/, 'must render open-form trigger instead of login/purchase wall');

  await el.openForm();
  assert.equal(el.state.formOpen, true, 'openForm must open modal without login redirect or purchase wall');

  el.state.formRating = 5;
  el.state.formDraft.author = 'Nguyen Van A';
  el.state.formDraft.content = 'San pham rat tot';
  el.reloadData = async () => {};
  await el.submitForm();

  const postCall = fetchCalls.find((c) => c.init?.method === 'POST' && c.url.includes('/api/public/reviews/95252031'));
  assert.ok(postCall, 'submitForm must send POST /api/public/reviews/:productId');
  const submitted = JSON.parse(String(postCall.init.body));
  assert.equal(submitted.review_token, token, 'submitted payload must carry review_token from URL');
});

test('P1-2: storefront without review token still enforces requireLogin and requirePurchaseToReview', () => {
  const { registry } = loadStorefrontInSandbox('');
  const ReviewsCtor = registry.get('f1genz-reviews-panel');
  const el = new ReviewsCtor();
  el.setAttribute('product-id', '95252031');
  el.setAttribute('storeDomain', 'demo.mysapo.net');
  el.config = { ...el.config, requireLogin: true, requirePurchaseToReview: true };

  assert.equal(el.canOpenReviewForm(), false);
  const writeMarkup = el.renderWriteAction();
  assert.doesNotMatch(writeMarkup, /data-action="open-form"/);
  assert.match(writeMarkup, /f1genz-sapo-review-btn--login/);
});

test('P1-3: Admin Settings renders from_email and from_name fields for resend/sendgrid backends', () => {
  const jsx = fs.readFileSync(settingsJsxPath, 'utf8');
  const blockStart = jsx.indexOf('rr.backend === "resend" || rr.backend === "sendgrid"');
  assert.ok(blockStart > 0, 'resend/sendgrid settings block should exist');
  const block = jsx.slice(blockStart, blockStart + 1800);
  assert.match(block, /urs\("from_email"/, 'from_email input must be bound for resend/sendgrid');
  assert.match(block, /urs\("from_name"/, 'from_name input must be bound for resend/sendgrid');
});

test('P2-1: storefront CSS copies contain zero decorative/focus outline declarations and stay byte-identical', () => {
  const srcCss = fs.readFileSync(path.join(repoRoot, 'storefront/snippets/f1genz-storefront.css'), 'utf8');
  const pubCss = fs.readFileSync(path.join(repoRoot, 'worker/public/storefront/f1genz-storefront.css'), 'utf8');
  assert.equal(srcCss, pubCss, 'storefront CSS copies must stay byte-identical');
  assert.doesNotMatch(srcCss, /(?:^|[{;\s])outline\s*:\s*(?!none\b|0\b)[^\s;{}][^;{}]*;/im, 'CSS must not set visible outline (only outline: none allowed)');
  assert.doesNotMatch(srcCss, /outline-offset\s*:/i, 'CSS must not use outline-offset');
});

test('P2-2 & P2-3: storefront JS loads page 1 only on PDP init, shares CONFIG_CACHE in bootPopup, and ships minified', async () => {
  const srcJs = fs.readFileSync(storefrontJsPath, 'utf8');
  const pubJs = fs.readFileSync(path.join(repoRoot, 'worker/public/storefront/f1genz-storefront.js'), 'utf8');
  assert.ok(pubJs.length > 0 && pubJs.length < srcJs.length, 'published storefront JS must be minified smaller than readable source');
  assert.doesNotThrow(() => new Function(pubJs), 'minified storefront JS must parse cleanly');
  assert.doesNotMatch(srcJs, /function fetchAllPublicPages/, 'must not eagerly fetch all pages on PDP load');
  assert.match(srcJs, /config = await getWidgetConfig\(api, storeDomain\)/, 'bootPopup must reuse getWidgetConfig cache');
  assert.match(srcJs, /const resolved = resolveRuntimeApiUrl\(\)/, 'popupApiBase must fallback to resolveRuntimeApiUrl');
  assert.match(srcJs, /window\.clearTimeout\(nextTimer\)/, 'popup scheduler must clear the next-show timer on dismiss/cap');
  assert.match(srcJs, /window\.clearTimeout\(hideTimer\)/, 'popup scheduler must clear the hide timer');
  assert.match(srcJs, /window\.clearTimeout\(removeTimer\)/, 'popup scheduler must clear the remove timer');
});

test('P2-4 & P2-5: Admin Dev snippet never uses product.title and Settings clears smtp.gmail.com when switching to custom SMTP', () => {
  const devJsx = fs.readFileSync(path.join(repoRoot, 'client/src/pages/dev/index.jsx'), 'utf8');
  assert.doesNotMatch(devJsx, /product\.title/);

  const settingsJsx = fs.readFileSync(settingsJsxPath, 'utf8');
  assert.match(settingsJsx, /currentHost === "smtp\.gmail\.com" \? ""/, 'switching from Gmail to SMTP khác must clear smtp.gmail.com host');
});
