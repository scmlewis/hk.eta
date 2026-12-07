#!/usr/bin/env node
/**
 * Syncs KMB / Long Win Bus (LWB) static route & stop catalogs from HK Gov Open Data
 * into compact, lazy-loaded JSON files under public/data/kmb/.
 *
 * Usage: npm run sync:kmb
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../public/data/kmb');
const BASE_URL = 'https://data.etabus.gov.hk/v1/transport/kmb';

async function fetchJson(path) {
  const url = `${BASE_URL}${path}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Train.ETA/1.0 (+https://github.com/scmlewis/train.eta)',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const payload = await res.json();
  if (!payload || !Array.isArray(payload.data)) {
    throw new Error(`Unexpected response shape from ${url}`);
  }
  return payload.data;
}

function roundCoord(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1e5) / 1e5;
}

async function main() {
  console.log('Fetching KMB/LWB catalogs from data.etabus.gov.hk...');
  const rawRoutes = await fetchJson('/route/');
  const rawStops = await fetchJson('/stop');
  const rawRouteStops = await fetchJson('/route-stop/');

  // 1. Compact routes: [route, bound, serviceType, origEn, origTc, destEn, destTc]
  const routes = rawRoutes
    .map((r) => [
      String(r.route ?? '').trim(),
      String(r.bound ?? '').trim().toUpperCase(),
      String(r.service_type ?? '1').trim(),
      String(r.orig_en ?? '').trim(),
      String(r.orig_tc ?? '').trim(),
      String(r.dest_en ?? '').trim(),
      String(r.dest_tc ?? '').trim(),
    ])
    .filter((r) => r[0] && (r[1] === 'O' || r[1] === 'I'))
    .sort((a, b) => {
      const cmp = a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: 'base' });
      if (cmp !== 0) return cmp;
      if (a[1] !== b[1]) return a[1] === 'O' ? -1 : 1;
      return a[2].localeCompare(b[2], undefined, { numeric: true });
    });

  // 2. Compact stops: { [stopId]: [nameEn, nameTc, lat, lng] }
  const stops = {};
  for (const s of rawStops) {
    const id = String(s.stop ?? '').trim();
    if (!id) continue;
    stops[id] = [
      String(s.name_en ?? '').trim(),
      String(s.name_tc ?? '').trim(),
      roundCoord(s.lat),
      roundCoord(s.long),
    ];
  }

  // 3. Compact route-stops: { "${route}_${bound}_${serviceType}": [stopId, ...] }
  const grouped = new Map();
  for (const rs of rawRouteStops) {
    const route = String(rs.route ?? '').trim();
    const bound = String(rs.bound ?? '').trim().toUpperCase();
    const serviceType = String(rs.service_type ?? '1').trim();
    const stopId = String(rs.stop ?? '').trim();
    const seq = Number(rs.seq) || 0;
    if (!route || !bound || !stopId) continue;
    const key = `${route}_${bound}_${serviceType}`;
    let list = grouped.get(key);
    if (!list) {
      list = [];
      grouped.set(key, list);
    }
    list.push({ seq, stopId });
  }

  const routeStops = {};
  for (const [key, list] of grouped.entries()) {
    list.sort((a, b) => a.seq - b.seq);
    routeStops[key] = list.map((item) => item.stopId);
  }

  const meta = {
    generatedAt: new Date().toISOString(),
    routeCount: routes.length,
    stopCount: Object.keys(stops).length,
    routeStopGroupCount: Object.keys(routeStops).length,
    source: `${BASE_URL}/`,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await Promise.all([
    writeFile(resolve(OUT_DIR, 'routes.json'), JSON.stringify(routes)),
    writeFile(resolve(OUT_DIR, 'stops.json'), JSON.stringify(stops)),
    writeFile(resolve(OUT_DIR, 'route-stops.json'), JSON.stringify(routeStops)),
    writeFile(resolve(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n'),
  ]);

  console.log(
    `Synced KMB data: ${meta.routeCount} route-directions, ${meta.stopCount} stops, ${meta.routeStopGroupCount} stop lists -> public/data/kmb/`
  );
}

main().catch((err) => {
  console.error('Failed to sync KMB data:', err);
  process.exit(1);
});
