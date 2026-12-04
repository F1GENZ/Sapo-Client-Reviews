import { readFileSync } from 'fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

let failed = 0;
for (const file of ['public/storefront/f1genz-storefront.js', 'public/storefront/f1genz-storefront.css']) {
  if (!read(file).trim()) {
    console.error(`${file} is empty; the Script Tag loader served to merchants would 404 or no-op`);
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
