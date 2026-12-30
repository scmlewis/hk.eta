#!/usr/bin/env node
/**
 * Syncs Hong Kong public transit Adult Octopus fare tables from official open data:
 * - MTR lines, Light Rail & MTR Bus fares: opendata.mtr.com.hk (CSV)
 * - KMB/LWB, CTB, NLB & GMB full + sectional fares: static.data.gov.hk/td/routes-fares-xml (XML)
 *
 * Aligns TD ROUTE_SEQ ('1'/'2') and ON_SEQ stop indices against each operator's
 * actual Outbound ('O') / Inbound ('I') stop lists (public/data/{ctb,kmb}/) so
 * reversed cross-harbour routes, split circular routes, and branch-merged CTB
 * stop lists all display accurate boarding fares.
 *
 * Outputs compact, lazy-loaded JSON under public/data/fares/:
 *   - bus.json  (route-level & stop-sequence boarding fare segments)
 *   - mtr.json  (station-code matrix of Adult Octopus fares)
 *   - lrt.json  (stop-id matrix of Adult Octopus fares)
 *   - meta.json (sync metadata & counts)
 *
 * Usage: npm run sync:fares
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, '../public/data');
const OUT_DIR = resolve(DATA_DIR, 'fares');

const URLS = {
  MTR_STATIONS: 'https://opendata.mtr.com.hk/data/mtr_lines_and_stations.csv',
  MTR_FARES: 'https://opendata.mtr.com.hk/data/mtr_lines_fares.csv',
  LRT_FARES: 'https://opendata.mtr.com.hk/data/light_rail_fares.csv',
  MTR_BUS_FARES: 'https://opendata.mtr.com.hk/data/mtr_bus_fares.csv',
  ROUTE_BUS_XML: 'https://static.data.gov.hk/td/routes-fares-xml/ROUTE_BUS.xml',
  ROUTE_GMB_XML: 'https://static.data.gov.hk/td/routes-fares-xml/ROUTE_GMB.xml',
  RSTOP_BUS_XML: 'https://static.data.gov.hk/td/routes-fares-xml/RSTOP_BUS.xml',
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

async function readOptionalJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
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

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? decodeXmlEntities(m[1].trim()) : '';
}

function normalizeName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(road|rd|street|st|avenue|ave|estate|est|station|sta|bus terminus|terminus|public transport interchange|interchange|pti|bbi|bus-bus interchange)\b/g, ' ')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim();
}

function normalizeTc(s) {
  return String(s || '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[^\u4e00-\u9fff0-9a-zA-Z]+/g, '')
    .trim();
}

function tokenSimilarity(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const sa = new Set(na.split(/\s+/).filter(Boolean));
  const sb = new Set(nb.split(/\s+/).filter(Boolean));
  if (sa.size === 0 || sb.size === 0) return 0;
  let hit = 0;
  for (const t of sa) if (sb.has(t)) hit++;
  return hit / Math.max(sa.size, sb.size);
}

function tcSimilarity(a, b) {
  const na = normalizeTc(a);
  const nb = normalizeTc(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) {
    return Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
  }
  const ca = new Set(na);
  const cb = new Set(nb);
  let hit = 0;
  for (const ch of ca) if (cb.has(ch)) hit++;
  return hit / Math.max(ca.size, cb.size);
}

function stopNameSimilarity(tdStop, opStop) {
  if (!tdStop || !opStop) return 0;
  const tcScore = tcSimilarity(tdStop.nameTc, opStop.nameTc);
  const enScore = tokenSimilarity(tdStop.nameEn, opStop.nameEn);
  // Compare primary stop part before comma as well (e.g. "Macao Ferry, Connaught Road Central")
  const tdMainTc = String(tdStop.nameTc || '').split(/[,，]/)[0];
  const opMainTc = String(opStop.nameTc || '').split(/[,，]/)[0];
  const mainTcScore = tcSimilarity(tdMainTc, opMainTc);
  return Math.max(tcScore, enScore, mainTcScore * 0.95);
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

/**
 * Streams TD RSTOP_BUS.xml for selected ROUTE_IDs and returns
 * Map<routeId, Map<routeSeq, Map<stopSeq, { nameEn, nameTc }>>>.
 */
async function streamRouteStops(url, allowedRouteIds) {
  console.log(`Streaming RSTOP_BUS from ${url}...`);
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
    const stopSeq = Number(extractTag(block, 'STOP_SEQ'));
    if (!routeSeq || !Number.isInteger(stopSeq) || stopSeq <= 0) return;

    const nameEn = extractTag(block, 'STOP_NAMEE');
    const nameTc = extractTag(block, 'STOP_NAMEC');

    let seqMap = routeMap.get(routeId);
    if (!seqMap) {
      seqMap = new Map();
      routeMap.set(routeId, seqMap);
    }
    let stopMap = seqMap.get(routeSeq);
    if (!stopMap) {
      stopMap = new Map();
      seqMap.set(routeSeq, stopMap);
    }
    stopMap.set(stopSeq, { nameEn, nameTc });
    count++;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });

    let endIdx;
    while ((endIdx = buf.indexOf('</RSTOP>')) !== -1) {
      const startIdx = buf.lastIndexOf('<RSTOP>', endIdx);
      if (startIdx !== -1) {
        processBlock(buf.slice(startIdx, endIdx + 8));
      }
      buf = buf.slice(endIdx + 8);
    }
  }

  console.log(`  Parsed ${count.toLocaleString()} RSTOP_BUS rows across ${routeMap.size} routes.`);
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
 * Remaps TD fare segments [[tdSeq, fare], ...] onto an operator's actual stop list
 * using TD stop names from RSTOP_BUS.xml so stop-sequence offsets (e.g. CTB
 * branch-merged stop lists) don't shift sectional fare drops onto the wrong stops.
 */
function remapSegmentsToOperatorStops(segments, tdStopMap, opStops) {
  if (!segments || segments.length <= 1 || !tdStopMap || !opStops || opStops.length === 0) {
    return segments;
  }

  const out = [[1, segments[0][1]]];
  let cursor = 1; // 0-based index in opStops to keep matches monotonic

  for (let i = 1; i < segments.length; i++) {
    const [tdSeq, fare] = segments[i];
    const tdStop = tdStopMap.get(tdSeq);

    let bestIdx = -1;
    let bestScore = 0;

    if (tdStop) {
      for (let j = cursor; j < opStops.length; j++) {
        const score = stopNameSimilarity(tdStop, opStops[j]);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }
    }

    let mappedSeq;
    if (bestIdx !== -1 && bestScore >= 0.55) {
      mappedSeq = bestIdx + 1; // 1-based
      cursor = bestIdx + 1;
    } else {
      // Fallback: keep TD seq clamped to valid range and monotonic
      const prevSeq = out[out.length - 1][0];
      mappedSeq = Math.max(prevSeq + 1, Math.min(tdSeq, opStops.length));
      cursor = Math.max(cursor, mappedSeq);
    }

    if (mappedSeq > opStops.length) {
      mappedSeq = opStops.length;
    }

    if (mappedSeq <= out[out.length - 1][0]) {
      out[out.length - 1] = [out[out.length - 1][0], fare];
    } else if (fare !== out[out.length - 1][1]) {
      out.push([mappedSeq, fare]);
    }
  }

  return out;
}

/**
 * Splits a single TD circular direction's segments across an operator's separate
 * Outbound ('O') and Inbound ('I') stop lists (e.g. CTB 796X).
 */
function splitCircularSegments(segments, tdStopMap, opOutStops, opInStops) {
  if (!segments || segments.length === 0 || !tdStopMap || !opOutStops?.length || !opInStops?.length) {
    return { s1: segments, s2: undefined };
  }

  const combined = [...opOutStops, ...opInStops];
  const remapped = remapSegmentsToOperatorStops(segments, tdStopMap, combined);
  const splitPoint = opOutStops.length;

  const s1 = [];
  const s2 = [];
  let fareAtSplit = remapped[0][1];

  for (const [seq, fare] of remapped) {
    if (seq <= splitPoint) {
      s1.push([seq, fare]);
      fareAtSplit = fare;
    } else {
      const inSeq = seq - splitPoint;
      if (s2.length === 0 && inSeq > 1) {
        s2.push([1, fareAtSplit]);
      }
      if (s2.length === 0 || s2[s2.length - 1][1] !== fare) {
        s2.push([inSeq, fare]);
      }
    }
  }

  if (s2.length === 0) {
    s2.push([1, fareAtSplit]);
  }

  return {
    s1: s1.length > 0 ? s1 : undefined,
    s2: s2.length > 0 ? s2 : undefined,
  };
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

async function loadOperatorCatalog(opDir, mode) {
  const [routes, routeStops, stops] = await Promise.all([
    readOptionalJson(resolve(DATA_DIR, opDir, 'routes.json')),
    readOptionalJson(resolve(DATA_DIR, opDir, 'route-stops.json')),
    readOptionalJson(resolve(DATA_DIR, opDir, 'stops.json')),
  ]);
  if (!routes || !routeStops || !stops) return null;

  // Map<route, { origEn, origTc, destEn, destTc, outStops, inStops }>
  const byRoute = new Map();
  const hydrateStops = (ids) =>
    (ids || [])
      .map((id) => {
        const st = stops[id];
        return st ? { id, nameEn: st[0] || '', nameTc: st[1] || '' } : null;
      })
      .filter(Boolean);

  if (mode === 'CTB') {
    for (const [route, origEn, origTc, destEn, destTc] of routes) {
      const r = String(route).toUpperCase();
      byRoute.set(r, {
        origEn,
        origTc,
        destEn,
        destTc,
        outStops: hydrateStops(routeStops[`${r}_O`]),
        inStops: hydrateStops(routeStops[`${r}_I`]),
      });
    }
  } else if (mode === 'KMB') {
    for (const [route, bound, svc, origEn, origTc, destEn, destTc] of routes) {
      if (bound !== 'O' || svc !== '1') continue;
      const r = String(route).toUpperCase();
      byRoute.set(r, {
        origEn,
        origTc,
        destEn,
        destTc,
        outStops: hydrateStops(routeStops[`${r}_O_1`]),
        inStops: hydrateStops(routeStops[`${r}_I_1`]),
      });
    }
  }

  return byRoute;
}

function directionMatchScore(tdEntry, opInfo) {
  if (!opInfo) return { same: 0, rev: 0 };
  const same =
    tokenSimilarity(opInfo.origEn, tdEntry.startEn) +
    tokenSimilarity(opInfo.destEn, tdEntry.endEn) +
    tcSimilarity(opInfo.origTc, tdEntry.startTc) +
    tcSimilarity(opInfo.destTc, tdEntry.endTc);
  const rev =
    tokenSimilarity(opInfo.origEn, tdEntry.endEn) +
    tokenSimilarity(opInfo.destEn, tdEntry.startEn) +
    tcSimilarity(opInfo.origTc, tdEntry.endTc) +
    tcSimilarity(opInfo.destTc, tdEntry.startTc);
  return { same, rev };
}

/** Picks the primary regular route entry when multiple ROUTE_IDs exist for one route number. */
function pickPrimaryRoute(existing, candidate, opInfo, preferSameDir = false) {
  if (!existing) return candidate;
  // Prefer regular service (SPECIAL_TYPE === '0') over special departures
  if (existing.special !== '0' && candidate.special === '0') return candidate;
  if (existing.special === '0' && candidate.special !== '0') return existing;
  // Prefer full-day regular mode ('R')
  if (existing.mode !== 'R' && candidate.mode === 'R') return candidate;
  if (existing.mode === 'R' && candidate.mode !== 'R') return existing;
  // Tie-breaker: prefer the TD entry whose endpoints best match the operator catalog
  if (opInfo) {
    const eScore = directionMatchScore(existing, opInfo);
    const cScore = directionMatchScore(candidate, opInfo);
    if (preferSameDir) {
      // Strongly prefer forward-aligned route when choosing Outbound (e.g. CTB 930: 8667 over 8360)
      if (cScore.same > eScore.same + 0.15) return candidate;
      if (eScore.same > cScore.same + 0.15) return existing;
    }
    const eBest = Math.max(eScore.same, eScore.rev);
    const cBest = Math.max(cScore.same, cScore.rev);
    if (cBest > eBest + 0.15) return candidate;
  }
  return existing;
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

async function buildBusFares() {
  const [mtrBusCsv, routeBusXml, routeGmbXml, ctbCatalog, kmbCatalog] = await Promise.all([
    fetchText(URLS.MTR_BUS_FARES),
    fetchText(URLS.ROUTE_BUS_XML),
    fetchText(URLS.ROUTE_GMB_XML),
    loadOperatorCatalog('ctb', 'CTB'),
    loadOperatorCatalog('kmb', 'KMB'),
  ]);

  const kmbMeta = new Map();
  const ctbMeta = new Map();
  const kmbInboundMeta = new Map();
  const ctbInboundMeta = new Map();
  const nlbMeta = new Map();
  const mtrBusMeta = new Map();
  const gmbMeta = new Map();

  const recordOperatorRoute = (primaryMap, inboundMap, route, entry, opInfo) => {
    primaryMap.set(route, pickPrimaryRoute(primaryMap.get(route), entry, opInfo, true));
    if (opInfo) {
      const { same, rev } = directionMatchScore(entry, opInfo);
      if (rev > same + 0.15) {
        // Candidate specifically matches the operator's Inbound direction (e.g. CTB 4 id=8580, CTB 930 id=8360)
        const reversedOp = {
          origEn: opInfo.destEn,
          origTc: opInfo.destTc,
          destEn: opInfo.origEn,
          destTc: opInfo.origTc,
        };
        inboundMap.set(route, pickPrimaryRoute(inboundMap.get(route), entry, reversedOp, true));
      }
    }
  };

  // Parse TD ROUTE_BUS.xml metadata
  for (const match of routeBusXml.matchAll(/<ROUTE>([\s\S]*?)<\/ROUTE>/g)) {
    const block = match[1];
    const routeId = extractTag(block, 'ROUTE_ID');
    const company = extractTag(block, 'COMPANY_CODE').toUpperCase();
    const route = extractTag(block, 'ROUTE_NAMEE').toUpperCase();
    const special = extractTag(block, 'SPECIAL_TYPE');
    const mode = extractTag(block, 'SERVICE_MODE').toUpperCase();
    const fullFare = roundFare(extractTag(block, 'FULL_FARE'));
    const startEn = extractTag(block, 'LOC_START_NAMEE');
    const endEn = extractTag(block, 'LOC_END_NAMEE');
    const startTc = extractTag(block, 'LOC_START_NAMEC');
    const endTc = extractTag(block, 'LOC_END_NAMEC');
    if (!routeId || !route || fullFare === null || fullFare <= 0) continue;

    const entry = { routeId, special, mode, fullFare, startEn, endEn, startTc, endTc };
    if (company === 'KMB' || company === 'LWB') {
      recordOperatorRoute(kmbMeta, kmbInboundMeta, route, entry, kmbCatalog?.get(route));
    } else if (company === 'CTB') {
      recordOperatorRoute(ctbMeta, ctbInboundMeta, route, entry, ctbCatalog?.get(route));
    } else if (company === 'KMB+CTB' || company === 'LWB+CTB') {
      recordOperatorRoute(kmbMeta, kmbInboundMeta, route, entry, kmbCatalog?.get(route));
      recordOperatorRoute(ctbMeta, ctbInboundMeta, route, entry, ctbCatalog?.get(route));
    } else if (company === 'NLB') {
      nlbMeta.set(route, pickPrimaryRoute(nlbMeta.get(route), entry));
    } else if (company === 'LRTFEEDER') {
      mtrBusMeta.set(route, pickPrimaryRoute(mtrBusMeta.get(route), entry));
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
  }

  // Keep only the selected primary (+ separate inbound) ROUTE_IDs for fast streaming
  const primaryBusIds = new Set();
  for (const m of [kmbMeta, ctbMeta, kmbInboundMeta, ctbInboundMeta, nlbMeta, mtrBusMeta]) {
    for (const v of m.values()) primaryBusIds.add(v.routeId);
  }
  const primaryGmbIds = new Set();
  for (const v of gmbMeta.values()) primaryGmbIds.add(v.routeId);

  const [busSegments, busStops, gmbSegments] = await Promise.all([
    streamFareSegments(URLS.FARE_BUS_XML, primaryBusIds, 'FARE_BUS'),
    streamRouteStops(URLS.RSTOP_BUS_XML, primaryBusIds),
    streamFareSegments(URLS.FARE_GMB_XML, primaryGmbIds, 'FARE_GMB'),
  ]);

  const buildOperator = (metaMap, inboundMetaMap, segSource, opCatalog, stopSource, opLabel) => {
    const out = new Map();
    let swappedCount = 0;
    let splitCircularCount = 0;
    let separateInboundCount = 0;

    for (const [route, meta] of metaMap.entries()) {
      const seqMap = segSource.get(meta.routeId);
      const tdStopsBySeq = stopSource?.get(meta.routeId);
      let s1 = compressSegments(seqMap?.get('1'));
      let s2 = compressSegments(seqMap?.get('2'));
      let tdStops1 = tdStopsBySeq?.get('1');
      let tdStops2 = tdStopsBySeq?.get('2');

      const opInfo = opCatalog?.get(route);
      if (opInfo) {
        if (s1 && s2) {
          const { same, rev } = directionMatchScore(meta, opInfo);
          if (rev > same + 0.25) {
            [s1, s2] = [s2, s1];
            [tdStops1, tdStops2] = [tdStops2, tdStops1];
            swappedCount++;
          }
          if (opInfo.outStops.length > 0) {
            s1 = remapSegmentsToOperatorStops(s1, tdStops1, opInfo.outStops);
          }
          if (opInfo.inStops.length > 0) {
            s2 = remapSegmentsToOperatorStops(s2, tdStops2, opInfo.inStops);
          }
        } else if (s1 && !s2) {
          const isTdCircular = /circular|循環/i.test(`${meta.endEn ?? ''} ${meta.endTc ?? ''}`);
          const separateIn = inboundMetaMap?.get(route);
          if (!isTdCircular && separateIn && separateIn.routeId !== meta.routeId && opInfo.inStops.length > 0) {
            // Separate one-way ROUTE_IDs for Outbound and Inbound (e.g. CTB 4: 1545 + 8580)
            const inSegsRaw = compressSegments(segSource.get(separateIn.routeId)?.get('1'));
            const inTdStops = stopSource?.get(separateIn.routeId)?.get('1');
            if (opInfo.outStops.length > 0) {
              s1 = remapSegmentsToOperatorStops(s1, tdStops1, opInfo.outStops);
            }
            if (inSegsRaw) {
              s2 = remapSegmentsToOperatorStops(inSegsRaw, inTdStops, opInfo.inStops);
              separateInboundCount++;
            }
          } else if (isTdCircular && opInfo.outStops.length > 0 && opInfo.inStops.length > 0) {
            // True circular route in TD XML, split into Outbound + Inbound in operator API (e.g. CTB 796X)
            const split = splitCircularSegments(s1, tdStops1, opInfo.outStops, opInfo.inStops);
            s1 = split.s1;
            s2 = split.s2;
            splitCircularCount++;
          } else if (opInfo.outStops.length > 0) {
            s1 = remapSegmentsToOperatorStops(s1, tdStops1, opInfo.outStops);
          }
        }
      }

      const val = compactRouteFare(s1, s2, meta.fullFare);
      if (val !== undefined) out.set(route, val);
    }

    if (opCatalog) {
      console.log(`  Aligned ${opLabel}: ${swappedCount} reversed swapped, ${separateInboundCount} separate inbound paired, ${splitCircularCount} circular split.`);
    }
    return out;
  };

  const kmb = buildOperator(kmbMeta, kmbInboundMeta, busSegments, kmbCatalog, busStops, 'KMB');
  const ctb = buildOperator(ctbMeta, ctbInboundMeta, busSegments, ctbCatalog, busStops, 'CTB');
  const nlb = buildOperator(nlbMeta, null, busSegments, null, null, 'NLB');
  const mtrBus = buildOperator(mtrBusMeta, null, busSegments, null, null, 'MTR Bus');
  const gmb = buildOperator(gmbMeta, null, gmbSegments, null, null, 'GMB');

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
  console.log('Syncing HK transit Adult Octopus fare tables (with aligned sectional fares)...');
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
