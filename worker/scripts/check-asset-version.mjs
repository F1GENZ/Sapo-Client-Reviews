import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const readBuf = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

let failed = 0;
for (const file of ['public/storefront/f1genz-storefront.js', 'public/storefront/f1genz-storefront.css']) {
  if (!read(file).trim()) {
    console.error(`${file} is empty; the Script Tag loader served to merchants would 404 or no-op`);
    failed = 1;
  }
}

try {
  new Function(read('public/storefront/f1genz-storefront.js'));
} catch (err) {
  console.error(`public/storefront/f1genz-storefront.js failed JS syntax check: ${err.message}`);
  failed = 1;
}

const manifestUrl = new URL('../public/storefront/asset-manifest.json', import.meta.url);
if (!existsSync(manifestUrl)) {
  console.error('public/storefront/asset-manifest.json is missing; run `npm run build:storefront`');
  failed = 1;
} else {
  try {
    const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8'));
    const pubJsBuf = readBuf('public/storefront/f1genz-storefront.js');
    const pubCssBuf = readBuf('public/storefront/f1genz-storefront.css');
    const srcJsUrl = new URL('../../storefront/snippets/f1genz-storefront.js', import.meta.url);
    const expectedVersion = sha256(Buffer.concat([pubJsBuf, pubCssBuf])).slice(0, 12);

    if (manifest.version !== expectedVersion) {
      console.error(
        `asset-manifest.json version drift: expected ${expectedVersion}, got ${manifest.version}; run npm run build:storefront`,
      );
      failed = 1;
    }
    if (manifest.js?.bundleSha256 !== sha256(pubJsBuf)) {
      console.error('public/storefront/f1genz-storefront.js hash mismatch with asset-manifest.json');
      failed = 1;
    }
    if (manifest.css?.sha256 !== sha256(pubCssBuf)) {
      console.error('public/storefront/f1genz-storefront.css hash mismatch with asset-manifest.json');
      failed = 1;
    }
    if (existsSync(srcJsUrl)) {
      const srcJsBuf = readFileSync(srcJsUrl);
      if (manifest.js?.sourceSha256 !== sha256(srcJsBuf)) {
        console.error(
          'storefront/snippets/f1genz-storefront.js changed without rebuilding public/storefront/f1genz-storefront.js; run npm run build:storefront',
        );
        failed = 1;
      }
      if (pubJsBuf.byteLength >= srcJsBuf.byteLength) {
        console.error(
          `public/storefront/f1genz-storefront.js (${pubJsBuf.byteLength} B) is not minified relative to source (${srcJsBuf.byteLength} B)`,
        );
        failed = 1;
      }
    }
  } catch (err) {
    console.error(`Failed to validate asset-manifest.json: ${err.message}`);
    failed = 1;
  }
}

const router = read('src/index.ts');
for (const path of ['/storefront/f1genz-storefront.js', '/storefront/f1genz-storefront.css']) {
  if (!router.includes(path)) {
    console.error(`src/index.ts no longer serves ${path}, which core/script-tag/script-tag.service.ts registers as the Script Tag src`);
    failed = 1;
  }
}

const scriptTag = read('src/core/script-tag/script-tag.service.ts');
if (!scriptTag.includes('/storefront/f1genz-storefront.js')) {
  console.error('core/script-tag/script-tag.service.ts no longer points the Script Tag at /storefront/f1genz-storefront.js');
  failed = 1;
}

process.exit(failed);
