#!/usr/bin/env node
/**
 * Syncs Citybus (CTB) route catalog from HK Gov Open Data
 * into compact JSON under public/data/ctb/.
 *
 * Route-stop lists and stop metadata are fetched on demand from rt.data.gov.hk
 * and cached in memory + Workbox so the static repo stays small and always fresh.
 *
 * Usage: npm run sync:ctb
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../public/data/ctb');
const BASE_URL = 'https://rt.data.gov.hk/v2/transport/citybus';

async function main() {
  console.log('Fetching Citybus (CTB) routes from rt.data.gov.hk...');
  const res = await fetch(`${BASE_URL}/route/CTB`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Train.ETA/1.0 (+https://github.com/scmlewis/train.eta)',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching Citybus routes`);
  }
  const payload = await res.json();
  if (!payload || !Array.isArray(payload.data)) {
    throw new Error('Unexpected response shape from Citybus route API');
  }

  // Compact tuple: [route, origEn, origTc, destEn, destTc]
  const routes = payload.data
    .map((r) => [
      String(r.route ?? '').trim(),
      String(r.orig_en ?? '').trim(),
      String(r.orig_tc ?? '').trim(),
      String(r.dest_en ?? '').trim(),
      String(r.dest_tc ?? '').trim(),
    ])
    .filter((r) => r[0])
    .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: 'base' }));

  const meta = {
    generatedAt: new Date().toISOString(),
    routeCount: routes.length,
    source: `${BASE_URL}/route/CTB`,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await Promise.all([
    writeFile(resolve(OUT_DIR, 'routes.json'), JSON.stringify(routes)),
    writeFile(resolve(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n'),
  ]);

  console.log(`Synced Citybus data: ${meta.routeCount} routes -> public/data/ctb/`);
}

main().catch((err) => {
  console.error('Failed to sync Citybus data:', err);
  process.exit(1);
});
