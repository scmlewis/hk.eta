#!/usr/bin/env node
/**
 * Syncs Hong Kong Green Minibus (GMB) route index from data.etagmb.gov.hk
 * into compact JSON under public/data/gmb/.
 *
 * Individual route variants, stops, and live ETAs are fetched on demand from
 * data.etagmb.gov.hk and cached in memory + Workbox.
 *
 * Usage: npm run sync:gmb
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../public/data/gmb');
const BASE_URL = 'https://data.etagmb.gov.hk';

const REGIONS = ['HKI', 'KLN', 'NT'];

async function main() {
  console.log('Fetching Green Minibus (GMB) route index from data.etagmb.gov.hk...');
  const res = await fetch(`${BASE_URL}/route`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Train.ETA/1.0 (+https://github.com/scmlewis/train.eta)',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching GMB routes`);
  }
  const payload = await res.json();
  const routesByRegion = payload?.data?.routes;
  if (!routesByRegion || typeof routesByRegion !== 'object') {
    throw new Error('Unexpected response shape from GMB route API');
  }

  // Compact tuple: [region, routeCode]
  const routes = [];
  for (const region of REGIONS) {
    const list = Array.isArray(routesByRegion[region]) ? routesByRegion[region] : [];
    const sorted = [...list]
      .map((code) => String(code).trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    for (const code of sorted) {
      routes.push([region, code]);
    }
  }

  const meta = {
    generatedAt: new Date().toISOString(),
    routeCount: routes.length,
    source: `${BASE_URL}/route`,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await Promise.all([
    writeFile(resolve(OUT_DIR, 'routes.json'), JSON.stringify(routes)),
    writeFile(resolve(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n'),
  ]);

  console.log(`Synced GMB data: ${meta.routeCount} regional routes -> public/data/gmb/`);
}

main().catch((err) => {
  console.error('Failed to sync GMB data:', err);
  process.exit(1);
});
