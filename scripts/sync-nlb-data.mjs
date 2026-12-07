#!/usr/bin/env node
/**
 * Syncs New Lantao Bus (NLB) route catalog from rt.data.gov.hk
 * into compact JSON under public/data/nlb/.
 *
 * Route stops and live ETAs are fetched on demand from rt.data.gov.hk/v2/transport/nlb/.
 *
 * Usage: npm run sync:nlb
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../public/data/nlb');
const BASE_URL = 'https://rt.data.gov.hk/v2/transport/nlb';

async function main() {
  console.log('Fetching New Lantao Bus (NLB) routes from rt.data.gov.hk...');
  const res = await fetch(`${BASE_URL}/route.php?action=list`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Train.ETA/1.0 (+https://github.com/scmlewis/train.eta)',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching NLB routes`);
  }
  const payload = await res.json();
  if (!payload || !Array.isArray(payload.routes)) {
    throw new Error('Unexpected response shape from NLB route API');
  }

  // Compact tuple: [routeId, routeNo, nameEn, nameTc, overnight, special]
  const routes = payload.routes
    .map((r) => [
      String(r.routeId ?? '').trim(),
      String(r.routeNo ?? '').trim(),
      String(r.routeName_e ?? '').trim(),
      String(r.routeName_c ?? '').trim(),
      Number(r.overnightRoute) === 1 ? 1 : 0,
      Number(r.specialRoute) === 1 ? 1 : 0,
    ])
    .filter((r) => r[0] && r[1])
    .sort((a, b) => {
      const cmp = String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true, sensitivity: 'base' });
      if (cmp !== 0) return cmp;
      return String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true });
    });

  const meta = {
    generatedAt: new Date().toISOString(),
    routeCount: routes.length,
    source: `${BASE_URL}/route.php?action=list`,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await Promise.all([
    writeFile(resolve(OUT_DIR, 'routes.json'), JSON.stringify(routes)),
    writeFile(resolve(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n'),
  ]);

  console.log(`Synced NLB data: ${meta.routeCount} route-directions -> public/data/nlb/`);
}

main().catch((err) => {
  console.error('Failed to sync NLB data:', err);
  process.exit(1);
});
