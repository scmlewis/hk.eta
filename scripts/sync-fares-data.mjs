#!/usr/bin/env node
/**
 * Syncs Hong Kong public transit Adult Octopus fare tables from official open data:
 * - MTR lines, Light Rail & MTR Bus fares: opendata.mtr.com.hk (CSV)
 * - KMB/LWB, CTB, NLB & GMB full + sectional fares: static.data.gov.hk/td/routes-fares-xml (XML)
 *
 * Outputs compact, lazy-loaded JSON under public/data/fares/:
 *   - bus.json  (route-level & stop-sequence boarding fare segments)
 *   - mtr.json  (station-code matrix of Adult Octopus fares)
 *   - lrt.json  (stop-id matrix of Adult Octopus fares)
 *   - meta.json (sync metadata & counts)
 *
 * Usage: npm run sync:fares
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../public/data/fares');

const URLS = {
  MTR_STATIONS: 'https://opendata.mtr.com.hk/data/mtr_lines_and_stations.csv',
  MTR_FARES: 'https://opendata.mtr.com.hk/data/mtr_lines_fares.csv',
  LRT_FARES: 'https://opendata.mtr.com.hk/data/light_rail_fares.csv',
  MTR_BUS_FARES: 'https://opendata.mtr.com.hk/data/mtr_bus_fares.csv',
  ROUTE_BUS_XML: 'https://static.data.gov.hk/td/routes-fares-xml/ROUTE_BUS.xml',
  ROUTE_GMB_XML: 'https://static.data.gov.hk/td/routes-fares-xml/ROUTE_GMB.xml',
  FARE_BUS_XML: 'https://static.data.gov.hk/td/routes-fares-xml/FARE_BUS.xml',
  FARE_GMB_XML: 'https://static.data.gov.hk/td/routes-fares-xml/FARE_GMB.xml',
};

const HEADERS = {
  'User-Agent': 'HK.ETA/1.0 (+https://github.com/scmlewis/hk.eta)',
};

async function fetchText(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.text();
}

/** Simple CSV parser supporting double-quoted fields and CRLF/LF line endings. */
function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const splitLine = (line) => {
    const cells = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };

  const headers = splitLine(lines[0]);
  return lines.slice(1).map((line) => {
    const values = splitLine(line);
    const row = {};
    for (let i = 0; i < headers.length; i++) {
      row[headers[i]] = values[i] ?? '';
    }
    return row;
  });
}

function roundFare(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10) / 10;
}

function extractTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? m[1].trim() : '';
}

/**
 * Streams a large TD FARE_*.xml file and records the boarding fare (max price
 * from each ON_SEQ) for every allowed ROUTE_ID and ROUTE_SEQ.
 *
 * Returns Map<routeId, Map<routeSeq, Map<onSeq, maxFare>>>.
 */
async function streamFareSegments(url, allowedRouteIds, label) {
  console.log(`Streaming ${label} from ${url}...`);
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');

  const routeMap = new Map();
  let buf = '';
  let count = 0;

  const processBlock = (block) => {
    const routeId = extractTag(block, 'ROUTE_ID');
    if (!routeId || !allowedRouteIds.has(routeId)) return;

    const routeSeq = extractTag(block, 'ROUTE_SEQ');
    const onSeq = Number(extractTag(block, 'ON_SEQ'));
    const price = roundFare(extractTag(block, 'PRICE'));
    if (!routeSeq || !Number.isInteger(onSeq) || onSeq <= 0 || price === null || price <= 0) return;

    let seqMap = routeMap.get(routeId);
    if (!seqMap) {
      seqMap = new Map();
      routeMap.set(routeId, seqMap);
    }
    let onMap = seqMap.get(routeSeq);
    if (!onMap) {
      onMap = new Map();
      seqMap.set(routeSeq, onMap);
    }
    const prev = onMap.get(onSeq);
    if (prev === undefined || price > prev) {
      onMap.set(onSeq, price);
    }
    count++;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });

    let endIdx;
    while ((endIdx = buf.indexOf('</FARE>')) !== -1) {
      const startIdx = buf.lastIndexOf('<FARE>', endIdx);
      if (startIdx !== -1) {
        processBlock(buf.slice(startIdx, endIdx + 7));
      }
      buf = buf.slice(endIdx + 7);
    }
  }

  console.log(`  Parsed ${count.toLocaleString()} ${label} fare rows across ${routeMap.size} routes.`);
  return routeMap;
}

/** Compresses Map<onSeq, fare> into sorted run-length segments [[fromSeq, fare], ...]. */
function compressSegments(onMap) {
  if (!onMap || onMap.size === 0) return undefined;
  const entries = Array.from(onMap.entries()).sort((a, b) => a[0] - b[0]);
  const segments = [];
  let lastFare = null;
  for (const [seq, fare] of entries) {
    if (fare !== lastFare) {
      segments.push([seq, fare]);
      lastFare = fare;
    }
  }
  return segments.length > 0 ? segments : undefined;
}

/**
 * Compacts direction segment tables into either:
 *   - a single number when every stop & direction has the same flat fare
 *   - { "1": [[1, full], [10, sec], ...], "2": [...] } when multi-segment fares exist
 */
function compactRouteFare(s1, s2, fallbackFare) {
  const segs1 = s1 && s1.length > 0 ? s1 : undefined;
  const segs2 = s2 && s2.length > 0 ? s2 : undefined;

  if (!segs1 && !segs2) {
    return fallbackFare !== undefined && fallbackFare > 0 ? fallbackFare : undefined;
  }

  const allFares = new Set();
  for (const [, f] of segs1 ?? []) allFares.add(f);
  for (const [, f] of segs2 ?? []) allFares.add(f);

  if (allFares.size === 1) {
    return allFares.values().next().value;
  }

  const obj = {};
  if (segs1) obj['1'] = segs1;
  if (segs2) obj['2'] = segs2;
  return obj;
}

function finalizeMap(rawMap) {
  const out = {};
  const keys = Array.from(rawMap.keys()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
  for (const k of keys) {
    const val = rawMap.get(k);
    if (val !== undefined) out[k] = val;
  }
  return out;
}

async function buildMtrFares() {
  const [stationsCsv, faresCsv] = await Promise.all([
    fetchText(URLS.MTR_STATIONS),
    fetchText(URLS.MTR_FARES),
  ]);

  const idToCode = new Map();
  for (const row of parseCsv(stationsCsv)) {
    const id = String(row['Station ID'] ?? '').trim();
    const code = String(row['Station Code'] ?? '').trim().toUpperCase();
    if (id && code) idToCode.set(id, code);
  }

  const codeSet = new Set();
  const pairs = [];
  for (const row of parseCsv(faresCsv)) {
    const srcCode = idToCode.get(String(row.SRC_STATION_ID ?? '').trim());
    const destCode = idToCode.get(String(row.DEST_STATION_ID ?? '').trim());
    const fare = roundFare(row.OCT_ADT_FARE);
    if (!srcCode || !destCode || fare === null) continue;
    codeSet.add(srcCode);
    codeSet.add(destCode);
    pairs.push([srcCode, destCode, fare]);
  }

  const stations = Array.from(codeSet).sort();
  const idxMap = new Map(stations.map((s, i) => [s, i]));
  const fares = stations.map(() => new Array(stations.length).fill(null));

  for (const [src, dest, fare] of pairs) {
    const i = idxMap.get(src);
    const j = idxMap.get(dest);
    if (i !== undefined && j !== undefined) {
      fares[i][j] = fare;
    }
  }

  return { stations, fares };
}

async function buildLrtFares() {
  const faresCsv = await fetchText(URLS.LRT_FARES);
  const stopSet = new Set();
  const pairs = [];

  for (const row of parseCsv(faresCsv)) {
    const fromId = String(row.from_station_id ?? '').trim();
    const toId = String(row.to_station_id ?? '').trim();
    const fare = roundFare(row.fare_octo_adult);
    if (!fromId || !toId || fare === null) continue;
    stopSet.add(fromId);
    stopSet.add(toId);
    pairs.push([fromId, toId, fare]);
  }

  const stations = Array.from(stopSet).sort((a, b) => Number(a) - Number(b));
  const idxMap = new Map(stations.map((s, i) => [s, i]));
  const fares = stations.map(() => new Array(stations.length).fill(null));

  for (const [from, to, fare] of pairs) {
    const i = idxMap.get(from);
    const j = idxMap.get(to);
    if (i !== undefined && j !== undefined) {
      fares[i][j] = fare;
    }
  }

  return { stations, fares };
}

/** Picks the primary regular route entry when multiple ROUTE_IDs exist for one route number. */
function pickPrimaryRoute(existing, candidate) {
  if (!existing) return candidate;
  // Prefer regular service (SPECIAL_TYPE === '0') over special departures
  if (existing.special !== '0' && candidate.special === '0') return candidate;
  if (existing.special === '0' && candidate.special !== '0') return existing;
  // Prefer full-day regular mode ('R')
  if (existing.mode !== 'R' && candidate.mode === 'R') return candidate;
  return existing;
}

async function buildBusFares() {
  const [mtrBusCsv, routeBusXml, routeGmbXml] = await Promise.all([
    fetchText(URLS.MTR_BUS_FARES),
    fetchText(URLS.ROUTE_BUS_XML),
    fetchText(URLS.ROUTE_GMB_XML),
  ]);

  const kmbMeta = new Map();
  const ctbMeta = new Map();
  const nlbMeta = new Map();
  const mtrBusMeta = new Map();
  const gmbMeta = new Map();
  const busRouteIds = new Set();
  const gmbRouteIds = new Set();

  // Parse TD ROUTE_BUS.xml metadata
  for (const match of routeBusXml.matchAll(/<ROUTE>([\s\S]*?)<\/ROUTE>/g)) {
    const block = match[1];
    const routeId = extractTag(block, 'ROUTE_ID');
    const company = extractTag(block, 'COMPANY_CODE').toUpperCase();
    const route = extractTag(block, 'ROUTE_NAMEE').toUpperCase();
    const special = extractTag(block, 'SPECIAL_TYPE');
    const mode = extractTag(block, 'SERVICE_MODE').toUpperCase();
    const fullFare = roundFare(extractTag(block, 'FULL_FARE'));
    if (!routeId || !route || fullFare === null || fullFare <= 0) continue;

    const entry = { routeId, special, mode, fullFare };
    if (company === 'KMB' || company === 'LWB') {
      kmbMeta.set(route, pickPrimaryRoute(kmbMeta.get(route), entry));
      busRouteIds.add(routeId);
    } else if (company === 'CTB') {
      ctbMeta.set(route, pickPrimaryRoute(ctbMeta.get(route), entry));
      busRouteIds.add(routeId);
    } else if (company === 'KMB+CTB' || company === 'LWB+CTB') {
      kmbMeta.set(route, pickPrimaryRoute(kmbMeta.get(route), entry));
      ctbMeta.set(route, pickPrimaryRoute(ctbMeta.get(route), entry));
      busRouteIds.add(routeId);
    } else if (company === 'NLB') {
      nlbMeta.set(route, pickPrimaryRoute(nlbMeta.get(route), entry));
      busRouteIds.add(routeId);
    } else if (company === 'LRTFEEDER') {
      mtrBusMeta.set(route, pickPrimaryRoute(mtrBusMeta.get(route), entry));
      busRouteIds.add(routeId);
    }
  }

  // Parse TD ROUTE_GMB.xml metadata
  for (const match of routeGmbXml.matchAll(/<ROUTE>([\s\S]*?)<\/ROUTE>/g)) {
    const block = match[1];
    const routeId = extractTag(block, 'ROUTE_ID');
    const district = extractTag(block, 'DISTRICT').toUpperCase();
    const route = extractTag(block, 'ROUTE_NAMEE').toUpperCase();
    const special = extractTag(block, 'SPECIAL_TYPE');
    const mode = extractTag(block, 'SERVICE_MODE').toUpperCase();
    const fullFare = roundFare(extractTag(block, 'FULL_FARE'));
    if (!routeId || !district || !route || fullFare === null || fullFare <= 0) continue;

    const key = `${district}_${route}`;
    const entry = { routeId, special, mode, fullFare };
    gmbMeta.set(key, pickPrimaryRoute(gmbMeta.get(key), entry));
    gmbRouteIds.add(routeId);
  }

  // Keep only the selected primary ROUTE_IDs for fast minimal memory streaming
  const primaryBusIds = new Set();
  for (const m of [kmbMeta, ctbMeta, nlbMeta, mtrBusMeta]) {
    for (const v of m.values()) primaryBusIds.add(v.routeId);
  }
  const primaryGmbIds = new Set();
  for (const v of gmbMeta.values()) primaryGmbIds.add(v.routeId);

  const [busSegments, gmbSegments] = await Promise.all([
    streamFareSegments(URLS.FARE_BUS_XML, primaryBusIds, 'FARE_BUS'),
    streamFareSegments(URLS.FARE_GMB_XML, primaryGmbIds, 'FARE_GMB'),
  ]);

  const buildOperator = (metaMap, segSource) => {
    const out = new Map();
    for (const [route, meta] of metaMap.entries()) {
      const seqMap = segSource.get(meta.routeId);
      const s1 = compressSegments(seqMap?.get('1'));
      const s2 = compressSegments(seqMap?.get('2'));
      const val = compactRouteFare(s1, s2, meta.fullFare);
      if (val !== undefined) out.set(route, val);
    }
    return out;
  };

  const kmb = buildOperator(kmbMeta, busSegments);
  const ctb = buildOperator(ctbMeta, busSegments);
  const nlb = buildOperator(nlbMeta, busSegments);
  const mtrBus = buildOperator(mtrBusMeta, busSegments);
  const gmb = buildOperator(gmbMeta, gmbSegments);

  // Merge official MTR Bus CSV fares if any route was missing from TD XML
  for (const row of parseCsv(mtrBusCsv)) {
    const route = String(row.ROUTE_ID ?? '').trim().toUpperCase();
    const fare = roundFare(row.FARE_OCTO_ADULT);
    if (route && fare !== null && fare > 0 && !mtrBus.has(route)) {
      mtrBus.set(route, fare);
    }
  }

  return {
    kmb: finalizeMap(kmb),
    ctb: finalizeMap(ctb),
    nlb: finalizeMap(nlb),
    mtrBus: finalizeMap(mtrBus),
    gmb: finalizeMap(gmb),
  };
}

function countMultiSegment(map) {
  let n = 0;
  for (const v of Object.values(map)) {
    if (typeof v === 'object' && v !== null) n++;
  }
  return n;
}

async function main() {
  console.log('Syncing HK transit Adult Octopus fare tables (with sectional fares)...');
  const [mtr, lrt, bus] = await Promise.all([
    buildMtrFares(),
    buildLrtFares(),
    buildBusFares(),
  ]);

  const meta = {
    generatedAt: new Date().toISOString(),
    tier: 'adult_octopus',
    includesSectionalFares: true,
    counts: {
      mtrStations: mtr.stations.length,
      lrtStops: lrt.stations.length,
      kmbRoutes: Object.keys(bus.kmb).length,
      kmbSectional: countMultiSegment(bus.kmb),
      ctbRoutes: Object.keys(bus.ctb).length,
      ctbSectional: countMultiSegment(bus.ctb),
      nlbRoutes: Object.keys(bus.nlb).length,
      nlbSectional: countMultiSegment(bus.nlb),
      mtrBusRoutes: Object.keys(bus.mtrBus).length,
      gmbRoutes: Object.keys(bus.gmb).length,
      gmbSectional: countMultiSegment(bus.gmb),
    },
    sources: URLS,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await Promise.all([
    writeFile(resolve(OUT_DIR, 'mtr.json'), JSON.stringify(mtr)),
    writeFile(resolve(OUT_DIR, 'lrt.json'), JSON.stringify(lrt)),
    writeFile(resolve(OUT_DIR, 'bus.json'), JSON.stringify(bus)),
    writeFile(resolve(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n'),
  ]);

  console.log('Synced fare tables -> public/data/fares/', meta.counts);
}

main().catch((err) => {
  console.error('Failed to sync fare tables:', err);
  process.exit(1);
});
