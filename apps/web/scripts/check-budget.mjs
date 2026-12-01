// NFR-03 performance budget: the FIRST ROUTE must stay under 180 KB of gzipped JavaScript.
// Walks the Vite manifest from the entry through static imports only; a chunk reached
// solely by a dynamic import (Dexie, the non-Status screens) is loaded later and excluded.
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const BUDGET_KB = 180;
const dist = new URL('../dist/', import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8'));

const entry = Object.values(manifest).find((c) => c.isEntry);
if (!entry) throw new Error('no entry chunk in the Vite manifest');

// The Status screen is the first route, so its chunk counts even though it is lazy.
const firstRoute = Object.entries(manifest).find(([k]) => k.includes('StatusScreen'));

const seen = new Set();
const walk = (key) => {
  if (!key || seen.has(key)) return;
  seen.add(key);
  for (const imp of manifest[key]?.imports ?? []) walk(imp);
};
walk(Object.keys(manifest).find((k) => manifest[k].isEntry));
if (firstRoute) walk(firstRoute[0]);

const files = [...seen].map((k) => manifest[k].file).filter((f) => f.endsWith('.js'));
let total = 0;
const rows = files.map((f) => {
  const gz = gzipSync(readFileSync(join(dist, f))).length;
  total += gz;
  return [f, gz];
}).sort((a, b) => b[1] - a[1]);

const kb = (n) => (n / 1024).toFixed(1).padStart(6);
for (const [f, gz] of rows) console.log(`${kb(gz)} KB  ${f}`);
console.log(`${kb(total)} KB  TOTAL (budget ${BUDGET_KB} KB gzipped)`);

const lazy = Object.values(manifest).map((c) => c.file)
  .filter((f) => f.endsWith('.js') && !files.includes(f));
if (lazy.length) console.log(`\nLoaded later: ${lazy.join(', ')}`);

if (total > BUDGET_KB * 1024) {
  console.error(`\nFAIL: the first route is ${kb(total).trim()} KB gzipped, over the ${BUDGET_KB} KB budget.`);
  process.exit(1);
}
console.log('\nOK: the first route is inside its budget.');
