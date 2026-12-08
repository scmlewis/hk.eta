#!/usr/bin/env node
/**
 * Syncs Hong Kong Green Minibus (GMB) route catalog with origin/destination termini
 * from data.etagmb.gov.hk into compact JSON under public/data/gmb/.
 *
 * Output tuple in routes.json:
 *   [region, routeCode, origEn, origTc, destEn, destTc]
 *
 * Usage: npm run sync:gmb
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../public/data/gmb');
const BASE_URL = 'https://data.etagmb.gov.hk';
const HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'HK.ETA/1.0 (+https://github.com/scmlewis/hk.eta)',
};

const REGIONS = ['HKI', 'KLN', 'NT'];

async function fetchTermini(region, routeCode) {
  try {
    const res = await fetch(`${BASE_URL}/route/${encodeURIComponent(region)}/${encodeURIComponent(routeCode)}`, {
      headers: HEADERS,
    });
    if (!res.ok) return ['', '', '', ''];
    const payload = await res.json();
    const firstVariant = Array.isArray(payload?.data) ? payload.data[0] : null;
    const firstDir = Array.isArray(firstVariant?.directions) ? firstVariant.directions[0] : null;
    if (!firstDir) return ['', '', '', ''];
    return [
      String(firstDir.orig_en ?? '').trim(),
      String(firstDir.orig_tc ?? '').trim(),
      String(firstDir.dest_en ?? '').trim(),
      String(firstDir.dest_tc ?? '').trim(),
    ];
  } catch {
    return ['', '', '', ''];
  }
}

async function main() {
  console.log('Fetching Green Minibus (GMB) route index from data.etagmb.gov.hk...');
  const res = await fetch(`${BASE_URL}/route`, { headers: HEADERS });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching GMB routes`);
  }
  const payload = await res.json();
  const routesByRegion = payload?.data?.routes;
  if (!routesByRegion || typeof routesByRegion !== 'object') {
    throw new Error('Unexpected response shape from GMB route API');
  }

  const baseList = [];
  for (const region of REGIONS) {
    const list = Array.isArray(routesByRegion[region]) ? routesByRegion[region] : [];
    const sorted = [...list]
      .map((code) => String(code).trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    for (const code of sorted) {
      baseList.push([region, code]);
    }
  }

  console.log(`Fetching origin/destination termini for ${baseList.length} GMB routes...`);
  const routes = new Array(baseList.length);
  const CONCURRENCY = 20;
  for (let i = 0; i < baseList.length; i += CONCURRENCY) {
    const batch = baseList.slice(i, i + CONCURRENCY);
    const resolved = await Promise.all(
      batch.map(async ([region, code]) => {
        const [origEn, origTc, destEn, destTc] = await fetchTermini(region, code);
        return [region, code, origEn, origTc, destEn, destTc];
      })
    );
    for (let j = 0; j < resolved.length; j++) {
      routes[i + j] = resolved[j];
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

  console.log(`Synced GMB data with termini: ${meta.routeCount} regional routes -> public/data/gmb/`);
}

main().catch((err) => {
  console.error('Failed to sync GMB data:', err);
  process.exit(1);
});
