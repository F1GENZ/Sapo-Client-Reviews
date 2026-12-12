import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const workerRoot = resolve(__dirname, '..');
const repoRoot = resolve(workerRoot, '..');
const srcJsPath = resolve(repoRoot, 'storefront', 'snippets', 'f1genz-storefront.js');
const srcCssPath = resolve(repoRoot, 'storefront', 'snippets', 'f1genz-storefront.css');
const outJsPath = resolve(workerRoot, 'public', 'storefront', 'f1genz-storefront.js');
const outCssPath = resolve(workerRoot, 'public', 'storefront', 'f1genz-storefront.css');
const manifestPath = resolve(workerRoot, 'public', 'storefront', 'asset-manifest.json');

const require = createRequire(import.meta.url);
const esbuildCandidates = [
  resolve(repoRoot, 'client', 'node_modules', 'esbuild'),
  'esbuild',
];

let esbuild = null;
for (const candidate of esbuildCandidates) {
  try {
    esbuild = require(candidate);
    break;
  } catch {
    // Try next candidate
  }
}

if (!esbuild) {
  console.error('esbuild not found in ../../client/node_modules/esbuild or local node_modules.');
  process.exit(1);
}

if (!existsSync(srcJsPath) || !existsSync(srcCssPath)) {
  console.error(`Storefront snippet source missing: ${srcJsPath} / ${srcCssPath}`);
  process.exit(1);
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

const sourceJs = readFileSync(srcJsPath, 'utf8');
const sourceCss = readFileSync(srcCssPath, 'utf8');

const { code } = esbuild.transformSync(sourceJs, {
  minify: true,
  target: 'es2020',
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'warning',
});

// Verify syntax before writing output
new Function(code);

mkdirSync(dirname(outJsPath), { recursive: true });
writeFileSync(outJsPath, code, 'utf8');
writeFileSync(outCssPath, sourceCss, 'utf8');

const sourceJsBuf = Buffer.from(sourceJs, 'utf8');
const outJsBuf = Buffer.from(code, 'utf8');
const outCssBuf = Buffer.from(sourceCss, 'utf8');

const manifest = {
  version: sha256(Buffer.concat([outJsBuf, outCssBuf])).slice(0, 12),
  js: {
    sourceSha256: sha256(sourceJsBuf),
    bundleSha256: sha256(outJsBuf),
    sourceBytes: sourceJsBuf.byteLength,
    bundleBytes: outJsBuf.byteLength,
    bundleGzipBytes: gzipSync(outJsBuf).byteLength,
  },
  css: {
    sha256: sha256(outCssBuf),
    bytes: outCssBuf.byteLength,
    gzipBytes: gzipSync(outCssBuf).byteLength,
  },
};

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(
  `Built Sapo storefront JS: ${manifest.js.sourceBytes} B -> ${manifest.js.bundleBytes} B raw (${manifest.js.bundleGzipBytes} B gzip), version=${manifest.version}`,
);
