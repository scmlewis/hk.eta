#!/usr/bin/env node
/**
 * Syncs Citybus (CTB) route, stop, and route-stop catalogs from HK Gov Open Data
 * into compact JSON under public/data/ctb/.
 *
 * Usage: npm run sync:ctb
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../public/data/ctb');
const BASE_URL = 'https://rt.data.gov.hk/v2/transport/citybus';
const HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'HK.ETA/1.0 (+https://github.com/scmlewis/hk.eta)',
};

async function fetchJson(url, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) {
        if (attempt < retries && res.status >= 500) continue;
        return null;
      }
      return await res.json();
    } catch {
      if (attempt === retries) return null;
    }
  }
  return null;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function runner() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

async function main() {
  console.log('Fetching Citybus (CTB) routes from rt.data.gov.hk...');
  const payload = await fetchJson(`${BASE_URL}/route/CTB`);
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

  // Fetch route-stops for both outbound (O) and inbound (I)
  const routeDirTasks = [];
  for (const [route] of routes) {
    routeDirTasks.push({ route, bound: 'O', slug: 'outbound' });
    routeDirTasks.push({ route, bound: 'I', slug: 'inbound' });
  }

  console.log(`Fetching route-stop sequences for ${routes.length} Citybus routes...`);
  const routeStops = {};
  const uniqueStopIds = new Set();

  await runPool(routeDirTasks, 24, async ({ route, bound, slug }) => {
    const data = await fetchJson(
      `${BASE_URL}/route-stop/CTB/${encodeURIComponent(route)}/${slug}`
    );
    const list = Array.isArray(data?.data) ? data.data : [];
    if (list.length === 0) return;
    const ordered = list
      .filter((item) => item?.stop)
      .sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0))
      .map((item) => String(item.stop).trim());
    if (ordered.length > 0) {
      routeStops[`${route}_${bound}`] = ordered;
      for (const id of ordered) uniqueStopIds.add(id);
    }
  });

  // Fetch stop coordinates & bilingual names for all unique stop IDs
  const stopIdList = Array.from(uniqueStopIds).sort();
  console.log(`Fetching metadata for ${stopIdList.length} unique Citybus stops...`);
  const stops = {};

  await runPool(stopIdList, 30, async (stopId) => {
    const data = await fetchJson(`${BASE_URL}/stop/${encodeURIComponent(stopId)}`);
    const d = data?.data;
    if (!d) return;
    const lat = Number(d.lat);
    const lng = Number(d.long);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    stops[stopId] = [
      String(d.name_en ?? '').trim() || stopId,
      String(d.name_tc ?? '').trim() || String(d.name_en ?? '').trim() || stopId,
      Number(lat.toFixed(5)),
      Number(lng.toFixed(5)),
    ];
  });

  const meta = {
    generatedAt: new Date().toISOString(),
    routeCount: routes.length,
    routeDirCount: Object.keys(routeStops).length,
    stopCount: Object.keys(stops).length,
    source: BASE_URL,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await Promise.all([
    writeFile(resolve(OUT_DIR, 'routes.json'), JSON.stringify(routes)),
    writeFile(resolve(OUT_DIR, 'stops.json'), JSON.stringify(stops)),
    writeFile(resolve(OUT_DIR, 'route-stops.json'), JSON.stringify(routeStops)),
    writeFile(resolve(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n'),
  ]);

  console.log(
    `Synced Citybus data: ${meta.routeCount} routes, ${meta.routeDirCount} route-dirs, ${meta.stopCount} stops -> public/data/ctb/`
  );
}

main().catch((err) => {
  console.error('Failed to sync Citybus data:', err);
  process.exit(1);
});
