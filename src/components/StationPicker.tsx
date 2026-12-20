import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Pin, RotateCw, Search, Star } from 'lucide-react';
import { MTR_LINE_GROUPS, LRT_GROUPS, BUS_GROUPS } from '../constants/transportData';
import { getLineColor } from '../constants/mtrData';
import { BUS_STOP_NAMES } from '../constants/busStopNames';
import type { StationOption, TransportGroup } from '../constants/transportData';
import { useAppStore, getStationFavoriteKey, type FavGroup } from '../store/useAppStore';
import { useMTRLineStatus, type LineStatus } from '../hooks/useMTRLineStatus';
import EtaDisplay from './EtaDisplay';
import FavoriteEtaCard from './FavoriteEtaCard';
import UnifiedBusBrowser from './UnifiedBusBrowser';
import KmbBrowser from './KmbBrowser';
import CtbBrowser from './CtbBrowser';
import GmbBrowser from './GmbBrowser';
import NlbBrowser from './NlbBrowser';
import SEO from './SEO';
import RecentStrip from './RecentStrip';
import { LrtRouteBadge, MtrLineBadge, TransitModeIcon } from './icons/TransitIcons';
import { fetchRouteStops, getStopName, collapseConsecutiveSameName, isCircularRoute } from '../services/busStops';
import { scrollToElement, scrollToTop, setHeaderHeightVar } from '../utils/scroll';
import { findInterchangeLines } from '../utils/interchange';
import { getAutoCommuteGroup } from '../utils/etaFormat';
import { OPERATOR_ORDER, OPERATORS } from '../constants/operators';
import type { Station, TransportMode } from '../types/eta';

// Official Light Rail stations that interchange directly with MTR Tuen Ma Line
const LRT_MTR_INTERCHANGE_IDS = new Set(['290', '100', '430', '550']);

type BusDisplayGroup = TransportGroup & {
    routeCode?: string;
    directionCode?: string;
    isCircularRoute?: boolean;
};

interface DirectionInfo {
    dir: string;
    endpointEn: string;
    endpointTc: string;
}

function buildBusDirectionGroups(baseGroups: TransportGroup[]): BusDisplayGroup[] {
    const sortedBase = [...baseGroups].sort((a, b) => {
        const aa = String(a.groupName);
        const bb = String(b.groupName);
        return aa.localeCompare(bb, undefined, { numeric: true, sensitivity: 'base' });
    });

    const output: BusDisplayGroup[] = [];

    for (const group of sortedBase) {
        const routeCode = String(group.groupName);
        const prefix = `${routeCode}-`;
        const byDir: Record<string, StationOption[]> = {};

        for (const [id, name] of Object.entries(BUS_STOP_NAMES)) {
            if (!id.startsWith(prefix)) continue;
            const dirMatch = id.match(/-(?:n)?([A-Z])\d/i);
            if (!dirMatch) continue;
            const dir = dirMatch[1].toUpperCase();
            if (!byDir[dir]) byDir[dir] = [];
            byDir[dir].push({ id, name } as StationOption);
        }

        Object.values(byDir).forEach(stops =>
            stops.sort((a, b) => String(a.id).localeCompare(String(b.id)))
        );

        const isCircular = isCircularRoute(routeCode, group.desc);

        const dirs = Object.keys(byDir).sort();
        if (dirs.length === 0) {
            output.push({ ...group, routeCode, isCircularRoute: isCircular });
            continue;
        }

        if (isCircular) {
            // For circular routes, show complete cycle with U direction first when available.
            const primaryDir = Object.keys(byDir).includes('U') ? 'U' : (Object.keys(byDir).includes('D') ? 'D' : Object.keys(byDir)[0]);
            const secondaryDir = Object.keys(byDir).find(d => d !== primaryDir) || primaryDir;
            
            const mergedStopsRaw: StationOption[] = [];
            
            // Add all stops from primary direction
            if (byDir[primaryDir]) {
                mergedStopsRaw.push(...byDir[primaryDir]);
            }
            
            // Add all stops from secondary direction (no deduplication to show full cycle)
            if (byDir[secondaryDir] && secondaryDir !== primaryDir) {
                mergedStopsRaw.push(...byDir[secondaryDir]);
            }

            let mergedStops = collapseConsecutiveSameName(mergedStopsRaw);
            
            // Build unique circular route: collect stops with unique names,  close the loop at end
            const uniqueStops: StationOption[] = [];
            const seenNames = new Set<string>();
            for (const stop of mergedStops) {
                const name = getStopName(stop);
                if (!seenNames.has(name)) {
                    uniqueStops.push(stop);
                    seenNames.add(name);
                }
            }
            
            // Close the loop by adding the first stop again (for circular visualization)
            if (uniqueStops.length > 0) {
                uniqueStops.push(uniqueStops[0]);
            }
            
            mergedStops = uniqueStops;
            
            output.push({
                ...group,
                routeCode,
                directionCode: undefined,
                isCircularRoute: true,
                groupName: { en: `${routeCode} · Circular Route`, tc: `${routeCode} · 循環線` },
                desc: undefined,
                stations: mergedStops
            });
            continue;
        }

        for (const dir of dirs) {
            const stops = byDir[dir];
            const nameObj = stops[stops.length - 1]?.name;
            const endpoint = typeof nameObj === 'string' ? { en: nameObj, tc: nameObj } : (nameObj || { en: `Direction ${dir}`, tc: `方向 ${dir}` });
            output.push({
                ...group,
                routeCode,
                directionCode: dir,
                isCircularRoute: false,
                groupName: {
                    en: `${routeCode} · To ${endpoint.en || `Direction ${dir}`}`,
                    tc: `${routeCode} · 往 ${endpoint.tc || `方向 ${dir}`}`
                },
                desc: undefined,
                stations: stops
            });
        }
    }

    return output;
}

export default function StationList({ currentTab }: { currentTab: string }) {
    const { language, activeModeFilter, setModeFilter, searchQuery, setSearchQuery, selectedStation, setSelectedStation, setSelectedBusRoute, returnAnchorGroupKey, setReturnAnchorGroupKey, favoriteStations, favoriteGroups, autoCommuteGroup, favGroupFilter: storedFavGroupFilter, setFavGroupFilter, toggleFavorite, pinnedStop, setPinnedStop } = useAppStore();
    const favGroupFilter: FavGroup = useMemo(() => {
        if (storedFavGroupFilter) return storedFavGroupFilter;
        if (!autoCommuteGroup) return 'ALL';
        const suggested = getAutoCommuteGroup();
        if (suggested === 'ALL') return 'ALL';
        const hasTagged = favoriteStations.some((s) => favoriteGroups?.[getStationFavoriteKey(s)] === suggested);
        return hasTagged ? suggested : 'ALL';
    }, [storedFavGroupFilter, autoCommuteGroup, favoriteStations, favoriteGroups]);
    const effectiveMode: 'ALL' | 'BUS_ALL' | TransportMode =
        currentTab === 'TRANSIT'
            ? activeModeFilter
            : (['MTR', 'LRT', 'BUS', 'KMB', 'CTB', 'GMB', 'NLB'].includes(currentTab) ? (currentTab as TransportMode) : activeModeFilter);
    const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
    const [stationLastUpdated, setStationLastUpdated] = useState<string | null>(null);
    const refetchersRef = useRef<Array<() => void>>([]);
    const [dynamicStops, setDynamicStops] = useState<Record<string, { byDir?: Record<string, StationOption[]>, directionInfo?: Record<string, DirectionInfo>, stations?: StationOption[] }>>({});
    // Tracks routes whose stops have already been seeded/fetched. Using a ref keeps
    // this out of the effect deps, otherwise the state update would re-run the effect
    // and cancel the in-flight live fetch.
    const loadedRoutesRef = useRef<Set<string>>(new Set());
    const [openDirections, setOpenDirections] = useState<Record<string, Set<string>>>({});
    const groupHeaderRefs = useRef<Record<string, HTMLElement | null>>({});
    const directionHeaderRefs = useRef<Record<string, HTMLElement | null>>({});
    const cardRefs = useRef<Record<string, HTMLElement | null>>({});

    // Poll line-wide MTR status when viewing MTR
    const { statusMap: mtrLineStatus } = useMTRLineStatus(currentTab !== 'FAV' && effectiveMode === 'MTR');

    useEffect(() => {
        // ensure CSS var for header height is set and kept in sync on resize
        setHeaderHeightVar();
        window.addEventListener('resize', setHeaderHeightVar);
        return () => { window.removeEventListener('resize', setHeaderHeightVar); };
    }, []);

    const forceScrollTop = useCallback(() => {
        scrollToTop('auto');
    }, []);

    // FEATURE 1: Language-independent key for group state
    // Ensures expanded groups persist when switching languages
    const getGroupKey = (groupName: string | { en: string; tc: string }): string => {
        if (typeof groupName === 'string') return groupName;
        return JSON.stringify(groupName);
    };

    const toggleDirection = (routeKey: string, dir: string) => {
        setOpenDirections(prev => {
            const dirs = prev[routeKey] || new Set();
            const updated = new Set(dirs);
            if (searchQuery.trim()) {
                if (updated.has(dir)) updated.delete(dir); else updated.add(dir);
                return { ...prev, [routeKey]: updated };
            } else {
                if (updated.has(dir)) return { ...prev, [routeKey]: new Set() };
                return { ...prev, [routeKey]: new Set([dir]) };
            }
        });
        // scroll to the newly toggled direction header (helper will retry if layout isn't ready)
        // wait for expand/collapse animation to complete (0.3s) then scroll
        setTimeout(() => {
            scrollToElement(directionHeaderRefs.current[`${routeKey}-${dir}`], { behavior: 'smooth' });
        }, 350);
    };

    const prevModeRef = useRef(`${currentTab}:${effectiveMode}`);
    useEffect(() => {
        const nextKey = `${currentTab}:${effectiveMode}`;
        if (prevModeRef.current === nextKey) return;
        const prevTab = prevModeRef.current.split(':')[0];
        prevModeRef.current = nextKey;
        if (prevTab !== currentTab) {
            setSelectedStation(null);
            setSearchQuery('');
        }
        setExpandedGroup(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentTab, effectiveMode]);

    const resolveName = useCallback((name: string | { en: string; tc: string } | undefined | null) => {
        if (!name) return '';
        if (typeof name === 'string') return name;
        return language === 'TC' ? name.tc : name.en;
    }, [language]);

    // Extract the MTR line code from a transport group (e.g. 'KTL' from the first station's line field)
    const getLineCode = (group: TransportGroup | BusDisplayGroup): string | null => {
        if (group.stations?.length > 0 && group.stations[0].line) return group.stations[0].line;
        return null;
    };

    const STATUS_COLORS: Record<LineStatus, string> = {
        normal: '#22c55e',
        delayed: '#f59e0b',
        special: '#ef4444',
        unknown: 'var(--text-muted)',
    };

    const STATUS_LABELS: Record<LineStatus, { en: string; tc: string }> = {
        normal: { en: 'OK', tc: '正常' },
        delayed: { en: 'Delay', tc: '延誤' },
        special: { en: 'Alert', tc: '特別' },
        unknown: { en: '—', tc: '—' },
    };

    const groups = useMemo(() => {
        if (effectiveMode === 'MTR') return MTR_LINE_GROUPS;
        if (effectiveMode === 'LRT') return LRT_GROUPS;
        if (effectiveMode === 'BUS') {
            return buildBusDirectionGroups(BUS_GROUPS);
        }
        return [];
    }, [effectiveMode]);

    // Unified cross-mode quick search results when `effectiveMode === 'ALL'` and a query is entered
    const unifiedRailResults = useMemo(() => {
        if (effectiveMode !== 'ALL') return [];
        const q = searchQuery.trim().toLowerCase();
        if (!q) return [];
        const results: Array<{ station: Station; sublabel: string; color: string }> = [];
        const seen = new Set<string>();

        const pushIfMatch = (station: Station, sublabel: string, color: string) => {
            const key = `${station.mode}:${station.id}`;
            if (seen.has(key)) return;
            const enMatch = station.name.toLowerCase().includes(q) || station.id.toLowerCase().includes(q) || (station.line?.toLowerCase().includes(q) ?? false);
            const tcMatch = station.nameTc ? station.nameTc.includes(searchQuery.trim()) : false;
            if (enMatch || tcMatch) {
                seen.add(key);
                results.push({ station, sublabel, color });
            }
        };

        for (const g of MTR_LINE_GROUPS) {
            const gLabel = typeof g.groupName === 'string' ? g.groupName : (language === 'TC' ? g.groupName.tc : g.groupName.en);
            for (const s of g.stations) {
                const nameEn = typeof s.name === 'string' ? s.name : s.name.en;
                const nameTc = typeof s.name === 'string' ? undefined : s.name.tc;
                pushIfMatch({ id: s.id, name: nameEn, nameTc, line: s.line, mode: 'MTR' }, gLabel, g.color);
            }
        }
        for (const g of LRT_GROUPS) {
            const routeNo = typeof g.groupName === 'string' ? g.groupName : g.groupName.en;
            for (const s of g.stations) {
                const nameEn = typeof s.name === 'string' ? s.name : s.name.en;
                const nameTc = typeof s.name === 'string' ? undefined : s.name.tc;
                pushIfMatch({ id: s.id, name: nameEn, nameTc, line: routeNo, mode: 'LRT' }, `LRT ${routeNo}`, g.color);
            }
        }
        for (const g of BUS_GROUPS) {
            const routeNo = typeof g.groupName === 'string' ? g.groupName : g.groupName.en;
            for (const s of g.stations) {
                const nameEn = typeof s.name === 'string' ? s.name : s.name.en;
                const nameTc = typeof s.name === 'string' ? undefined : s.name.tc;
                pushIfMatch({ id: s.id, name: nameEn, nameTc, line: routeNo, mode: 'BUS' }, `MTR Bus ${routeNo}`, g.color);
            }
        }

        return results.slice(0, 20);
    }, [effectiveMode, searchQuery, language]);

    const filteredGroups = useMemo(() => {
        const query = searchQuery.toLowerCase().trim();
        if (!query) return groups;

        return groups.map((g: TransportGroup) => {
            const gName = g.groupName;
            const matchesGroupName = typeof gName === 'string'
                ? gName.toLowerCase().includes(query)
                : (gName.en.toLowerCase().includes(query) || (gName.tc && gName.tc.includes(query)));

            if (matchesGroupName) {
                return g;
            }

            return {
                ...g,
                stations: g.stations.filter((s: StationOption) => {
                    const name = s.name;
                    const matchesName = typeof name === 'string'
                        ? name.toLowerCase().includes(query)
                        : (name.en.toLowerCase().includes(query) || (name.tc && name.tc.includes(query)));
                    return matchesName || s.id.toLowerCase().includes(query);
                })
            };
        }).filter((g: TransportGroup) => g.stations.length > 0);
    }, [groups, searchQuery]);

    useEffect(() => {
        if (!searchQuery.trim()) {
            setExpandedGroup(null);
        }
    }, [searchQuery, filteredGroups.length]);

    useEffect(() => {
        if (!expandedGroup) return;
        if (effectiveMode !== 'BUS') return;
        const grp = groups.find((g: TransportGroup) => getGroupKey(g.groupName) === expandedGroup) as BusDisplayGroup | undefined;
        if (!grp) return;
        const routeKey = grp.routeCode || (typeof grp.groupName === 'string' ? grp.groupName : (grp.groupName.en || grp.groupName.tc || resolveName(grp.groupName)));
        const directionCode = grp.directionCode as string | undefined;
        const isCircularFromGroup = !!grp.isCircularRoute;
        const isCircular = isCircularFromGroup || isCircularRoute(routeKey, grp.desc);
        const storageKey = `${routeKey}:${directionCode || 'ALL'}`;
        if (loadedRoutesRef.current.has(storageKey)) return;
        loadedRoutesRef.current.add(storageKey);

        const buildStaticStops = () => {
            const prefix = routeKey + '-';
            const allByDir: Record<string, StationOption[]> = {};
            const dirInfo: Record<string, DirectionInfo> = {};

            for (const [id, names] of Object.entries(BUS_STOP_NAMES)) {
                if (!id.startsWith(prefix)) continue;
                const dirMatch = id.match(/-(?:n)?([A-Z])\d/i);
                if (!dirMatch) continue;
                const dir = dirMatch[1].toUpperCase();
                if (!allByDir[dir]) allByDir[dir] = [];
                allByDir[dir].push({ id, name: names } as StationOption);
            }

            Object.values(allByDir).forEach(stops =>
                stops.sort((a, b) => String(a.id).localeCompare(String(b.id)))
            );

            // For circular routes, merge all stops preserving route sequence
            if (isCircular && !directionCode) {
                // Use U direction first for circular readability, then the other direction, then close loop.
                const primaryDir = allByDir.U ? 'U' : (allByDir.D ? 'D' : (Object.keys(allByDir)[0] || 'D'));
                const secondaryDir = Object.keys(allByDir).find(d => d !== primaryDir) || primaryDir;

                const mergedRaw: StationOption[] = [];
                if (allByDir[primaryDir]) mergedRaw.push(...allByDir[primaryDir]);
                if (secondaryDir !== primaryDir && allByDir[secondaryDir]) mergedRaw.push(...allByDir[secondaryDir]);

                const mergedStops: StationOption[] = [];
                for (const stop of mergedRaw) {
                    const prev = mergedStops[mergedStops.length - 1];
                    if (!prev || getStopName(prev) !== getStopName(stop)) {
                        mergedStops.push(stop);
                    }
                }

                if (mergedStops.length > 0) {
                    mergedStops.push(mergedStops[0]);
                }
                
                Object.keys(allByDir).forEach(k => delete allByDir[k]);
                allByDir['merged'] = mergedStops;
                dirInfo['merged'] = {
                    dir: 'merged',
                    endpointEn: '',
                    endpointTc: ''
                };
            } else {
                for (const [dir, stops] of Object.entries(allByDir)) {
                    const lastStop = stops[stops.length - 1];
                    const name = lastStop?.name;
                    dirInfo[dir] = {
                        dir,
                        endpointEn: typeof name === 'string' ? name : (name?.en ?? `Direction ${dir}`),
                        endpointTc: typeof name === 'string' ? name : (name?.tc ?? `方向 ${dir}`),
                    };
                }
            }

            if (directionCode && allByDir[directionCode]) {
                const keep = allByDir[directionCode];
                const keepInfo = dirInfo[directionCode];
                Object.keys(allByDir).forEach(k => delete allByDir[k]);
                Object.keys(dirInfo).forEach(k => delete dirInfo[k]);
                allByDir[directionCode] = keep;
                dirInfo[directionCode] = keepInfo;
            }

            return { byDir: allByDir, directionInfo: dirInfo };
        };

        const staticStops = buildStaticStops();
        
        // For circular routes, the merged stops are already in byDir['merged']
        let staticStations: StationOption[] | undefined = undefined;
        if (isCircular && staticStops.byDir['merged']) {
            staticStations = staticStops.byDir['merged'];
        }
        
        setDynamicStops(prev => ({ ...prev, [storageKey]: { byDir: staticStops.byDir, directionInfo: staticStops.directionInfo, stations: staticStations } }));

        let cancelled = false;
        (async () => {
            try {
                const live = await fetchRouteStops(routeKey, language);
                if (cancelled) return;

                const allByDir: Record<string, StationOption[]> = Object.fromEntries(
                    Object.entries(staticStops.byDir).map(([dir, stops]) => [dir, [...stops]])
                );
                const dirInfo: Record<string, DirectionInfo> = {};

                for (const [dir, payload] of Object.entries(live.byDir || {})) {
                    const mappedStops = (payload.stops || []).map((s) => {
                        const name = BUS_STOP_NAMES[s.id] || { en: s.id, tc: s.id };
                        return { id: s.id, name } as StationOption;
                    });
                    if (!mappedStops.length) continue;

                    if (!allByDir[dir]) allByDir[dir] = [];
                    const existingIds = new Set(allByDir[dir].map(s => s.id));
                    for (const stop of mappedStops) {
                        if (!existingIds.has(stop.id)) {
                            allByDir[dir].push(stop);
                            existingIds.add(stop.id);
                        }
                    }

                    allByDir[dir].sort((a, b) => String(a.id).localeCompare(String(b.id)));
                }

                const isCircularLive = isCircularFromGroup || isCircularRoute(routeKey, grp.desc);
                
                // For circular routes, merge all directions preserving route sequence
                if (isCircularLive && !directionCode) {
                    // Determine primary direction - prefer U first for circular route readability.
                    const allLiveByDir = live.byDir || {};
                    const allStaticByDir = staticStops.byDir || {};
                    const allDirs = new Set([...Object.keys(allLiveByDir), ...Object.keys(allStaticByDir)]);
                    const primaryDir = allDirs.has('U') ? 'U' : (allDirs.has('D') ? 'D' : (Array.from(allDirs)[0] || 'D'));
                    const secondaryDir = Array.from(allDirs).find(d => d !== primaryDir) || primaryDir;
                    
                    // Build merged list: show complete cycle (primary + secondary + loop back to start)
                    // For circular routes, no deduplication between directions - show the full path
                    const mergedStopsRaw: StationOption[] = [];
                    
                    // Add all stops from primary direction (live takes precedence over static)
                    const primaryLivePayload = allLiveByDir[primaryDir];
                    if (primaryLivePayload?.stops) {
                        for (const s of primaryLivePayload.stops) {
                            const name = BUS_STOP_NAMES[s.id] || { en: s.id, tc: s.id };
                            mergedStopsRaw.push({ id: s.id, name } as StationOption);
                        }
                    } else if (staticStops.byDir[primaryDir]) {
                        mergedStopsRaw.push(...staticStops.byDir[primaryDir]);
                    }
                    
                    // Add all stops from secondary direction (no deduplication to show full cycle)
                    const secondaryLivePayload = allLiveByDir[secondaryDir];
                    if (secondaryDir !== primaryDir) {
                        if (secondaryLivePayload?.stops) {
                            for (const s of secondaryLivePayload.stops) {
                                const name = BUS_STOP_NAMES[s.id] || { en: s.id, tc: s.id };
                                mergedStopsRaw.push({ id: s.id, name } as StationOption);
                            }
                        } else if (staticStops.byDir[secondaryDir]) {
                            mergedStopsRaw.push(...staticStops.byDir[secondaryDir]);
                        }
                    }

                    const mergedStops = collapseConsecutiveSameName(mergedStopsRaw);
                    
                    // Build unique circular route: collect stops with unique names, close the loop at end
                    const uniqueStops: StationOption[] = [];
                    const seenNames = new Set<string>();
                    for (const stop of mergedStops) {
                        const name = getStopName(stop);
                        if (!seenNames.has(name)) {
                            uniqueStops.push(stop);
                            seenNames.add(name);
                        }
                    }
                    
                    // Close the loop by adding the first stop again (for circular visualization)
                    let finalMergedStops = uniqueStops;
                    if (uniqueStops.length > 0) {
                        finalMergedStops = [...uniqueStops, uniqueStops[0]];
                    }
                    
                    // Store as single flat list without direction grouping
                    Object.keys(allByDir).forEach(k => delete allByDir[k]);
                    allByDir['merged'] = finalMergedStops;
                    Object.keys(dirInfo).forEach(k => delete dirInfo[k]);
                    dirInfo['merged'] = {
                        dir: 'merged',
                        endpointEn: '',
                        endpointTc: ''
                    };
                }

                if (directionCode && allByDir[directionCode]) {
                    const keep = allByDir[directionCode];
                    Object.keys(allByDir).forEach(k => delete allByDir[k]);
                    allByDir[directionCode] = keep;
                }

                for (const [dir, stops] of Object.entries(allByDir)) {
                    const lastStop = stops[stops.length - 1];
                    const name = lastStop?.name;
                    dirInfo[dir] = {
                        dir,
                        endpointEn: typeof name === 'string' ? name : (name?.en ?? `Direction ${dir}`),
                        endpointTc: typeof name === 'string' ? name : (name?.tc ?? `方向 ${dir}`),
                    };
                }

                setDynamicStops(prev => ({ ...prev, [storageKey]: { byDir: allByDir, directionInfo: dirInfo, stations: isCircularLive && allByDir['merged'] ? allByDir['merged'] : undefined } }));
            } catch {
                // keep static stops already shown, and allow a retry next time
                loadedRoutesRef.current.delete(storageKey);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [expandedGroup, effectiveMode, groups, language, resolveName]);

    useEffect(() => {
        setStationLastUpdated(null);
    }, [selectedStation]);

    useEffect(() => {
        if (!selectedStation) return;
        forceScrollTop();
    }, [selectedStation, forceScrollTop]);

    useEffect(() => {
        if (selectedStation) return;
        if (!returnAnchorGroupKey) return;

        setExpandedGroup(returnAnchorGroupKey);
        // allow expansion to render and complete animation, then scroll; helper will retry if needed
        setTimeout(() => {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            const cardEl = cardRefs.current[returnAnchorGroupKey];
            scrollToElement(cardEl, { behavior: 'smooth' }).then(() => {
                setReturnAnchorGroupKey(null);
            });
        }, 360);
    }, [selectedStation, returnAnchorGroupKey, setReturnAnchorGroupKey]);

    useEffect(() => {
        if (!expandedGroup) {
            setOpenDirections({});
        }
    }, [expandedGroup]);

    const registerRefetch = useCallback((fn: () => void) => {
        refetchersRef.current = [...refetchersRef.current, fn];
        return () => { refetchersRef.current = refetchersRef.current.filter(f => f !== fn); };
    }, []);

    // Build a bilingual Station object so language switches update headings and favourites
    const toStation = (station: StationOption, mode: Station['mode']): Station => {
        if (typeof station.name === 'string') {
            return { id: station.id, name: station.name, line: station.line, mode };
        }
        return {
            id: station.id,
            name: station.name.en,
            nameTc: station.name.tc,
            line: station.line,
            mode,
        };
    };

    // Resolve a station's display name respecting TC and the nameTc field (set by geolocation)
    const resolveStationName = (station: Station | StationOption) => {
        if (language === 'TC' && 'nameTc' in station && station.nameTc) return station.nameTc;
        return resolveName(station.name);
    };

    // Star toggle button component
    const StarToggle = ({ station }: { station: Station }) => {
        const targetKey = getStationFavoriteKey(station);
        const isFav = favoriteStations.some(s => getStationFavoriteKey(s) === targetKey);
        return (
            <button
                type="button"
                aria-label={isFav ? (language === 'TC' ? '取消收藏' : 'Remove from favorites') : (language === 'TC' ? '加入收藏' : 'Add to favorites')}
                onClick={(e) => {
                    e.stopPropagation();
                    toggleFavorite(station);
                }}
                style={{
                    background: 'none', border: 'none', cursor: 'pointer', padding: '4px',
                    color: isFav ? '#f59e0b' : 'var(--text-muted)', display: 'flex',
                    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    transition: 'color 0.15s, transform 0.15s',
                }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1.2)'; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)'; }}
            >
                <Star size={16} fill={isFav ? '#f59e0b' : 'none'} />
            </button>
        );
    };

    if (selectedStation) {
        const station = selectedStation;
        const interchangeLines = station.mode === 'MTR' ? findInterchangeLines(station.id) : [];
        const stationName = resolveStationName(station);
        const opMeta = OPERATORS[station.mode];
        const modeLabel = opMeta?.labelEn ?? 'Transit';
        const modeLabelTc = opMeta?.labelTc ?? '交通';
        const stationTitle = language === 'TC'
            ? `${modeLabelTc}到站時間 — ${stationName}`
            : `${modeLabel} Arrival Time — ${stationName}`;
        const stationDesc = language === 'TC'
            ? `實時查看${stationName}${modeLabelTc}到站時間。`
            : `Live ${modeLabel} arrival times for ${stationName}.`;
        const stationKey = getStationFavoriteKey(station);
        const isPinned = pinnedStop ? getStationFavoriteKey(pinnedStop) === stationKey : false;
        const stationAccent = station.mode === 'MTR' && station.line
            ? getLineColor(station.line)
            : station.mode === 'LRT' && station.line
                ? getLineColor(station.line)
                : (opMeta?.color ?? 'var(--primary-color)');
        return (
            <div className="spring-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <SEO title={stationTitle} description={stationDesc} />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.55rem', margin: '0.35rem 0 0.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0, flex: 1 }}>
                        {station.mode === 'MTR' && station.line ? (
                            <MtrLineBadge lineCode={station.line} color={stationAccent} />
                        ) : station.mode === 'LRT' && station.line ? (
                            <LrtRouteBadge routeNo={station.line} color={stationAccent} />
                        ) : (
                            <span
                                style={{
                                    width: '34px',
                                    height: '34px',
                                    borderRadius: '10px',
                                    background: 'var(--drawer-bg)',
                                    border: `1.5px solid ${stationAccent}`,
                                    color: stationAccent,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                }}
                            >
                                <TransitModeIcon mode={station.mode} size={18} color={stationAccent} />
                            </span>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <h2 style={{ fontSize: '1.28rem', fontWeight: 800, margin: 0, color: 'var(--text-color)', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{resolveStationName(station)}</h2>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.12rem' }}>
                                <span className="live-dot" aria-label={language === 'TC' ? '即時數據' : 'Live data'} title={language === 'TC' ? '即時數據' : 'Live data'} />
                                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                    {stationLastUpdated
                                        ? `${language === 'TC' ? '更新於 ' : 'Updated '}${stationLastUpdated}`
                                        : (language === 'TC' ? '即時到站' : 'Live arrivals')}
                                </span>
                            </div>
                        </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexShrink: 0 }}>
                        {setPinnedStop && (
                            <button
                                type="button"
                                aria-label={isPinned ? (language === 'TC' ? '取消置頂' : 'Unpin live ETA') : (language === 'TC' ? '置頂實時班次' : 'Pin live ETA')}
                                onClick={() => setPinnedStop(isPinned ? null : station)}
                                className="refresh-btn"
                                style={{
                                    width: '34px',
                                    height: '34px',
                                    borderRadius: '10px',
                                    color: isPinned ? 'var(--primary-color)' : 'var(--text-muted)',
                                    borderColor: isPinned ? 'var(--primary-color)' : undefined,
                                    background: isPinned ? 'rgba(59,130,246,0.14)' : undefined,
                                }}
                            >
                                <Pin size={15} />
                            </button>
                        )}
                        <StarToggle station={station} />
                        <button
                            type="button"
                            aria-label={language === 'TC' ? '重新整理到站時間' : 'Refresh arrival times'}
                            className="refresh-btn"
                            onClick={() => { refetchersRef.current.forEach(fn => { try { fn(); } catch (err) { console.error('Refetch failed:', err); } }); }}
                            style={{ width: '34px', height: '34px', borderRadius: '10px' }}
                        >
                            <RotateCw size={16} />
                        </button>
                    </div>
                </div>
                <EtaDisplay
                    key={`${station.mode || currentTab}-${station.id}-${station.line || ''}`}
                    stationId={station.id}
                    stationName={resolveStationName(station)}
                    line={station.line}
                    mode={station.mode}
                    interchangeLines={interchangeLines}
                    onUpdateTime={setStationLastUpdated}
                    onRegisterRefetch={registerRefetch}
                />
            </div>
        );
    }

    // FAV tab: show only favorited stations grouped by mode with commute group filter
    if (currentTab === 'FAV') {
        const filteredFavs = favGroupFilter === 'ALL'
            ? favoriteStations
            : favoriteStations.filter(s => favoriteGroups?.[getStationFavoriteKey(s)] === favGroupFilter);

        const grouped: Record<TransportMode, Station[]> = {
            MTR: filteredFavs.filter(s => s.mode === 'MTR'),
            LRT: filteredFavs.filter(s => s.mode === 'LRT'),
            BUS: filteredFavs.filter(s => s.mode === 'BUS'),
            KMB: filteredFavs.filter(s => s.mode === 'KMB'),
            CTB: filteredFavs.filter(s => s.mode === 'CTB'),
            GMB: filteredFavs.filter(s => s.mode === 'GMB'),
            NLB: filteredFavs.filter(s => s.mode === 'NLB'),
        };
        const hasAnyTotal = favoriteStations.length > 0;
        const hasAny = OPERATOR_ORDER.some(m => grouped[m].length > 0);

        return (
            <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {hasAnyTotal && (
                    <div className="filter-container" role="tablist" aria-label={language === 'TC' ? '收藏分組' : 'Favorite groups'} style={{ marginBottom: '0.2rem' }}>
                        {([
                            { id: 'ALL', en: 'All', tc: '全部' },
                            { id: 'MORNING', en: '☀️ Morning', tc: '☀️ 上班' },
                            { id: 'HOME', en: '🏠 Home', tc: '🏠 回家' },
                        ] as const).map((pill) => (
                            <button
                                key={pill.id}
                                type="button"
                                role="tab"
                                aria-selected={favGroupFilter === pill.id}
                                className={`filter-pill ${favGroupFilter === pill.id ? 'active' : ''}`}
                                style={{ padding: '0.42rem 0.85rem', fontSize: '0.8rem' }}
                                onClick={() => setFavGroupFilter(pill.id)}
                            >
                                {language === 'TC' ? pill.tc : pill.en}
                            </button>
                        ))}
                    </div>
                )}
                {!hasAny ? (
                    <div className="glass-card" style={{
                        textAlign: 'center', padding: '3rem 2rem',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem',
                    }}>
                        <div style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            width: '64px', height: '64px', borderRadius: '16px',
                            background: 'rgba(245,158,11,0.1)', color: 'rgba(245,158,11,0.6)',
                        }}>
                            <Star size={32} strokeWidth={1.5} />
                        </div>
                        <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-color)', margin: 0 }}>
                            {hasAnyTotal
                                ? (language === 'TC' ? '此分組尚未有收藏' : 'No Favorites in This Group')
                                : (language === 'TC' ? '尚未收藏車站' : 'No Favorites Yet')}
                        </h3>
                        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0, maxWidth: '280px', lineHeight: '1.5' }}>
                            {hasAnyTotal
                                ? (language === 'TC'
                                    ? '在「全部」頁點擊車站旁的 ☀ / 🏠 圖示即可加入上班或回家分組。'
                                    : 'Tap the ☀ / 🏠 icon on any favorite under All to tag it for Morning or Home.')
                                : (language === 'TC'
                                    ? '在車站列表中點擊星標即可收藏常用車站。'
                                    : 'Tap the star icon on any station to save it here for quick access.')}
                        </p>
                    </div>
                ) : (
                    OPERATOR_ORDER.map(mode => {
                        if (grouped[mode].length === 0) return null;
                        const op = OPERATORS[mode];
                        const modeLabel = language === 'TC' ? op.labelTc : op.labelEn;
                        const modeColor = op.color;
                        return (
                            <div key={mode} className="glass-card" style={{ padding: 0, overflow: 'hidden', marginBottom: '0.4rem' }}>
                                <div style={{
                                    display: 'flex', alignItems: 'center', gap: '0.5rem',
                                    padding: '0.6rem 1rem', borderBottom: '1px solid var(--border-subtle)',
                                    background: 'var(--drawer-bg)',
                                }}>
                                    <TransitModeIcon mode={mode} size={15} color={modeColor} />
                                    <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-color)' }}>{modeLabel}</span>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>({grouped[mode].length})</span>
                                </div>
                                <div>
                                    {grouped[mode].map(station => (
                                        <FavoriteEtaCard
                                            key={getStationFavoriteKey(station)}
                                            station={station}
                                            onSelect={(s) => {
                                                setReturnAnchorGroupKey(null);
                                                if (
                                                    (s.mode === 'KMB' || s.mode === 'CTB' || s.mode === 'NLB' || s.mode === 'GMB' || s.mode === 'BUS') &&
                                                    s.line
                                                ) {
                                                    setSelectedBusRoute({
                                                        mode: s.mode,
                                                        route: s.line,
                                                        bound: s.bound,
                                                        serviceType: s.serviceType,
                                                        gmbRegion: s.gmbRegion,
                                                        gmbRouteId: s.gmbRouteId,
                                                        gmbRouteSeq: s.gmbRouteSeq,
                                                        nlbRouteId: s.nlbRouteId,
                                                        destEn: s.destEn,
                                                        destTc: s.destTc,
                                                        initialStopId: s.id,
                                                    });
                                                } else {
                                                    setSelectedStation(s);
                                                }
                                            }}
                                            onToggleFavorite={toggleFavorite}
                                        />
                                    ))}
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        );
    }

    const isBusFamilyMode = effectiveMode === 'BUS_ALL' || effectiveMode === 'BUS' || effectiveMode === 'KMB' || effectiveMode === 'CTB' || effectiveMode === 'NLB';

    const modeFilterBar = currentTab === 'TRANSIT' ? (
        <>
            <div className="filter-container" role="tablist" aria-label={language === 'TC' ? '交通模式篩選' : 'Transport mode filter'} style={{ marginBottom: '0.25rem' }}>
                {([
                    { id: 'ALL', en: 'All', tc: '全部', active: effectiveMode === 'ALL' },
                    { id: 'MTR', en: 'MTR', tc: '港鐵', active: effectiveMode === 'MTR' },
                    { id: 'LRT', en: 'Light Rail', tc: '輕鐵', active: effectiveMode === 'LRT' },
                    { id: 'BUS_ALL', en: 'Bus', tc: '巴士', active: isBusFamilyMode },
                    { id: 'GMB', en: 'Minibus', tc: '小巴', active: effectiveMode === 'GMB' },
                ] as const).map((pill) => (
                    <button
                        key={pill.id}
                        type="button"
                        role="tab"
                        aria-selected={pill.active}
                        className={`filter-pill ${pill.active ? 'active' : ''}`}
                        style={{ padding: '0.46rem 0.8rem', fontSize: '0.82rem' }}
                        onClick={() => setModeFilter(pill.id)}
                    >
                        <TransitModeIcon mode={pill.id} size={15} />
                        <span>{language === 'TC' ? pill.tc : pill.en}</span>
                    </button>
                ))}
            </div>
            {!searchQuery.trim() && <RecentStrip />}
        </>
    ) : null;

    if (effectiveMode === 'BUS_ALL') {
        return (
            <div key="BUS_ALL" className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {modeFilterBar}
                <UnifiedBusBrowser searchQuery={searchQuery} onClearSearch={() => setSearchQuery('')} />
            </div>
        );
    }

    if (effectiveMode === 'KMB') {
        return (
            <div key="KMB" className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {modeFilterBar}
                <KmbBrowser searchQuery={searchQuery} onClearSearch={() => setSearchQuery('')} />
            </div>
        );
    }

    if (effectiveMode === 'CTB') {
        return (
            <div key="CTB" className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {modeFilterBar}
                <CtbBrowser searchQuery={searchQuery} onClearSearch={() => setSearchQuery('')} />
            </div>
        );
    }

    if (effectiveMode === 'GMB') {
        return (
            <div key="GMB" className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {modeFilterBar}
                <GmbBrowser searchQuery={searchQuery} onClearSearch={() => setSearchQuery('')} />
            </div>
        );
    }

    if (effectiveMode === 'NLB') {
        return (
            <div key="NLB" className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {modeFilterBar}
                <NlbBrowser searchQuery={searchQuery} onClearSearch={() => setSearchQuery('')} />
            </div>
        );
    }

    if (effectiveMode === 'ALL') {
        const hasQuery = searchQuery.trim().length > 0;
        return (
            <div key="ALL" className="tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {modeFilterBar}
                {!hasQuery ? (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                        {([
                            {
                                id: 'MTR',
                                labelEn: 'MTR',
                                labelTc: '港鐵',
                                subEn: '10 Heavy Rail Lines',
                                subTc: '10 條重鐵路線及狀態',
                                color: 'var(--mtr-color)',
                                tintBg: 'rgba(225, 29, 72, 0.12)',
                                swatches: ['#ef4444', '#3b82f6', '#10b981', '#0ea5e9', '#92400e', '#a855f7'],
                            },
                            {
                                id: 'LRT',
                                labelEn: 'Light Rail',
                                labelTc: '輕鐵',
                                subEn: 'Tuen Mun · Yuen Long',
                                subTc: '屯門 · 元朗 · 天水圍',
                                color: 'var(--lrt-color)',
                                tintBg: 'rgba(217, 119, 6, 0.13)',
                                swatches: ['#ee1d23', '#00a651', '#ffd400', '#006eb7', '#f38f18', '#6b3e91'],
                            },
                            {
                                id: 'BUS_ALL',
                                labelEn: 'Bus',
                                labelTc: '巴士',
                                subEn: 'KMB · CTB · NLB · MTR',
                                subTc: '九巴 · 城巴 · 嶼巴 · 港鐵',
                                color: 'var(--kmb-color)',
                                tintBg: 'rgba(239, 68, 68, 0.11)',
                                swatches: ['#ef4444', '#eab308', '#06b6d4', '#10b981'],
                            },
                            {
                                id: 'GMB',
                                labelEn: 'Minibus',
                                labelTc: '專線小巴',
                                subEn: 'HKI · Kowloon · NT',
                                subTc: '港島 · 九龍 · 新界',
                                color: 'var(--gmb-color)',
                                tintBg: 'rgba(22, 163, 74, 0.12)',
                                swatches: ['#16a34a', '#22c55e', '#10b981'],
                            },
                        ] as const).map((card) => (
                            <button
                                key={card.id}
                                type="button"
                                className="glass-card station-row"
                                onClick={() => setModeFilter(card.id)}
                                style={{
                                    padding: '0.95rem 0.9rem',
                                    textAlign: 'left',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.55rem',
                                    borderTop: `3px solid ${card.color}`,
                                    position: 'relative',
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                                    <span
                                        style={{
                                            width: '38px',
                                            height: '38px',
                                            borderRadius: '11px',
                                            background: card.tintBg,
                                            color: card.color,
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                        }}
                                    >
                                        <TransitModeIcon mode={card.id} size={22} color={card.color} />
                                    </span>
                                    <ChevronRight size={16} color="var(--text-muted)" style={{ opacity: 0.7 }} />
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.16rem' }}>
                                    <span style={{ fontSize: '1.02rem', fontWeight: 800, color: 'var(--text-color)', lineHeight: 1.2 }}>
                                        {language === 'TC' ? card.labelTc : card.labelEn}
                                    </span>
                                    <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', lineHeight: 1.3 }}>
                                        {language === 'TC' ? card.subTc : card.subEn}
                                    </span>
                                </div>
                                <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '0.1rem' }}>
                                    {card.swatches.map((hex, idx) => (
                                        <span
                                            key={idx}
                                            style={{
                                                width: card.swatches.length <= 4 ? '14px' : '10px',
                                                height: '4px',
                                                borderRadius: '999px',
                                                background: hex,
                                            }}
                                        />
                                    ))}
                                </div>
                            </button>
                        ))}
                    </div>
                ) : (
                    <>
                        {unifiedRailResults.length > 0 && (
                            <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
                                <div style={{ padding: '0.55rem 1rem', borderBottom: '1px solid var(--border-subtle)', background: 'var(--drawer-bg)', fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                    <TransitModeIcon mode="MTR" size={14} color="var(--mtr-color)" />
                                    <span>{language === 'TC' ? '港鐵 / 輕鐵 / 港鐵巴士' : 'MTR / Light Rail / MTR Bus'}</span>
                                </div>
                                {unifiedRailResults.map(({ station, sublabel, color }) => {
                                    const label = resolveStationName(station);
                                    return (
                                        <div key={`${station.mode}:${station.id}`} className="station-row" style={{ display: 'flex', alignItems: 'center', paddingRight: '0.75rem', borderBottom: '1px solid var(--border-subtle)' }}>
                                            <button
                                                type="button"
                                                onClick={() => setSelectedStation(station)}
                                                style={{ flex: 1, padding: '0.7rem 0.5rem 0.7rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem', textAlign: 'left', color: 'var(--text-color)' }}
                                            >
                                                {station.mode === 'MTR' && station.line ? (
                                                    <MtrLineBadge lineCode={station.line} color={color} size="sm" />
                                                ) : station.mode === 'LRT' && station.line ? (
                                                    <LrtRouteBadge routeNo={station.line} color={color} size="sm" />
                                                ) : (
                                                    <TransitModeIcon mode={station.mode} size={16} color={color} />
                                                )}
                                                <div style={{ flex: 1, minWidth: 0 }}>
                                                    <div style={{ fontSize: '0.94rem', fontWeight: 600, color: 'var(--text-color)' }}>{label}</div>
                                                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{sublabel}</div>
                                                </div>
                                            </button>
                                            <StarToggle station={station} />
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        <UnifiedBusBrowser searchQuery={searchQuery} compactLimit={10} />
                        <GmbBrowser searchQuery={searchQuery} compactLimit={10} />
                    </>
                )}
            </div>
        );
    }

    return (
        <div key={`${currentTab}-${effectiveMode}`} role="listbox" className="accordion-list tab-in" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {modeFilterBar}
            {/* FEATURE 3: Enhanced empty state with icon and helpful suggestions */}
            {filteredGroups.length === 0 && searchQuery && (
                <div className="glass-card" style={{ 
                    textAlign: 'center', 
                    padding: '3rem 2rem',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '1.5rem',
                    background: 'linear-gradient(135deg, rgba(255,255,255,0.03), rgba(99,102,241,0.05))',
                    border: '1px solid rgba(99,102,241,0.1)'
                }}>
                    <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '64px',
                        height: '64px',
                        borderRadius: '16px',
                        background: 'rgba(99,102,241,0.1)',
                        color: 'rgba(99,102,241,0.6)'
                    }}>
                        <Search size={32} strokeWidth={1.5} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                        <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-color)', margin: 0 }}>
                            {language === 'TC' ? '找不到相關車站或路線' : 'No Results Found'}
                        </h3>
                        <p style={{ 
                            fontSize: '0.9rem', 
                            color: 'var(--text-muted)', 
                            margin: 0,
                            lineHeight: '1.5',
                            maxWidth: '300px'
                        }}>
                            {language === 'TC' 
                                ? '未能找到符合「' + searchQuery + '」的車站或路線。請嘗試：'
                                : 'No stations or routes match "' + searchQuery + '". Try:'}
                        </p>
                        <ul style={{
                            fontSize: '0.85rem',
                            color: 'var(--text-muted)',
                            textAlign: 'left',
                            margin: '0.5rem 0 0 0',
                            paddingLeft: '1.2rem',
                            lineHeight: '1.6'
                        }}>
                            <li>{language === 'TC' ? '檢查拼寫' : 'Check spelling'}</li>
                            <li>{language === 'TC' ? '嘗試不同的關鍵詞' : 'Try different keywords'}</li>
                            <li>{language === 'TC' ? '搜尋英文或中文名稱' : 'Search in English or Chinese'}</li>
                        </ul>
                    </div>
                    <button
                        onClick={() => {
                            setSearchQuery('');
                            setExpandedGroup(null);
                        }}
                        style={{
                            padding: '0.65rem 1.5rem',
                            borderRadius: '8px',
                            border: '1px solid rgba(99,102,241,0.3)',
                            background: 'rgba(99,102,241,0.15)',
                            color: 'var(--text-color)',
                            cursor: 'pointer',
                            fontSize: '0.9rem',
                            fontWeight: 600,
                            transition: 'all 0.2s',
                            marginTop: '0.5rem'
                        }}
                        onMouseEnter={(e) => {
                            e.currentTarget.style.background = 'rgba(99,102,241,0.25)';
                            e.currentTarget.style.borderColor = 'rgba(99,102,241,0.5)';
                        }}
                        onMouseLeave={(e) => {
                            e.currentTarget.style.background = 'rgba(99,102,241,0.15)';
                            e.currentTarget.style.borderColor = 'rgba(99,102,241,0.3)';
                        }}
                    >
                        {language === 'TC' ? '清除搜尋' : 'Clear Search'}
                    </button>
                </div>
            )}

            {filteredGroups.map((group, groupIndex) => {
                const groupKey = getGroupKey(group.groupName);
                const isExpanded = searchQuery.trim() ? true : expandedGroup === groupKey;
                const mtrLineCode = effectiveMode === 'MTR' ? getLineCode(group) : null;
                const firstStationName = group.stations.length > 0 ? resolveName(group.stations[0].name) : '';
                const lastStationName = group.stations.length > 1 ? resolveName(group.stations[group.stations.length - 1].name) : '';
                const mtrTerminusSummary = effectiveMode === 'MTR' && firstStationName && lastStationName
                    ? `${firstStationName} ↔ ${lastStationName}`
                    : '';
                const groupTitle = resolveName(group.groupName);
                return (
                <div key={groupKey} className="glass-card stagger-item" ref={el => { if (el) cardRefs.current[groupKey] = el; }} style={{ padding: 0, overflow: 'hidden', marginBottom: '0.45rem', border: isExpanded ? `1px solid ${group.color}66` : '1px solid var(--border-color)', animationDelay: `${Math.min(groupIndex * 24, 300)}ms` }}>
                    <button
                        className="accordion-header"
                        ref={el => { if (el) groupHeaderRefs.current[groupKey] = el; }}
                        onClick={() => {
                            setExpandedGroup(expandedGroup === groupKey ? null : groupKey);
                            // allow DOM updates and accordion animation then scroll the header into view
                            setTimeout(() => {
                                // blur any focused element to avoid browser scrolling it into view later
                                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                                const cardEl = cardRefs.current[groupKey];
                                scrollToElement(cardEl, { behavior: 'smooth' });
                            }, 350);
                        }}
                        aria-expanded={isExpanded}
                        aria-controls={`group-${groupKey}`}
                        style={{ width: '100%', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', background: isExpanded ? 'var(--surface-elevated)' : 'transparent', border: 'none', color: 'var(--text-color)', cursor: 'pointer', transition: 'background 0.2s ease' }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                            {effectiveMode === 'MTR' && mtrLineCode ? (
                                <MtrLineBadge lineCode={mtrLineCode} color={group.color} />
                            ) : effectiveMode === 'LRT' ? (
                                <LrtRouteBadge routeNo={groupTitle} color={group.color} />
                            ) : (
                                <div className="line-indicator" style={{ width: '5px', height: '26px', borderRadius: '4px', background: group.color, flexShrink: 0 }}></div>
                            )}
                            <div style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', minWidth: 0, flex: 1, gap: '0.12rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                    {effectiveMode === 'LRT' ? (
                                        <span style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--text-color)', lineHeight: 1.25 }}>
                                            {group.desc ? resolveName(group.desc) : groupTitle}
                                        </span>
                                    ) : (
                                        <span style={{ fontSize: '1.02rem', fontWeight: 700, color: 'var(--text-color)', lineHeight: 1.25 }}>{groupTitle}</span>
                                    )}
                                    {effectiveMode === 'MTR' && (() => {
                                        if (!mtrLineCode) return null;
                                        const entry = mtrLineStatus.get(mtrLineCode);
                                        const st = entry?.status ?? 'unknown';
                                        if (st === 'normal' || st === 'unknown') return null;
                                        const label = STATUS_LABELS[st];
                                        return (
                                            <span className="line-status-badge" style={{ background: st === 'delayed' ? 'var(--warning-bg)' : 'var(--error-bg)', color: st === 'delayed' ? 'var(--warning-text)' : 'var(--error-text)', border: `1px solid ${STATUS_COLORS[st]}44`, fontSize: '0.66rem', fontWeight: 700, padding: '0.1rem 0.45rem', borderRadius: '6px', lineHeight: '1.4', whiteSpace: 'nowrap' }}>
                                                {language === 'TC' ? label.tc : label.en}
                                            </span>
                                        );
                                    })()}
                                </div>
                                {effectiveMode === 'MTR' && mtrTerminusSummary && (
                                    <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {mtrTerminusSummary}
                                    </span>
                                )}
                                {effectiveMode === 'LRT' && (
                                    <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                                        {language === 'TC' ? `輕鐵路線 · ${group.stations.length} 個車站` : `Light Rail · ${group.stations.length} stops`}
                                    </span>
                                )}
                                {group.desc && effectiveMode !== 'BUS' && effectiveMode !== 'LRT' && (
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{resolveName(group.desc)}</span>
                                )}
                            </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                            {effectiveMode === 'MTR' && (
                                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-muted)', background: 'var(--drawer-bg)', border: '1px solid var(--border-color)', borderRadius: '999px', padding: '0.12rem 0.45rem' }}>
                                    {group.stations.length}
                                </span>
                            )}
                            {isExpanded ? <ChevronUp size={18} color="var(--text-muted)" /> : <ChevronDown size={18} color="var(--text-muted)" />}
                        </div>
                    </button>
                    {/* FEATURE 2: Collapse animation with slideDown */}
                    {isExpanded && (
                        <div id={`group-${groupKey}`} className="accordion-content" style={{ padding: '0.25rem 0', borderTop: '1px solid var(--border-color)', background: 'var(--drawer-bg)', animation: 'slideDown 0.3s ease-out' }}>
                            {(() => {
                                const key = typeof group.groupName === 'string' ? group.groupName : (group.groupName.en || group.groupName.tc || resolveName(group.groupName));
                                const busGroup = 'routeCode' in group ? group as BusDisplayGroup : undefined;
                                const routeKey = busGroup?.routeCode || key;
                                const directionCode = busGroup?.directionCode;
                                const dynamicKey = effectiveMode === 'BUS' ? `${routeKey}:${directionCode || 'ALL'}` : key;
                                const dyn = dynamicStops[dynamicKey];
                                
                                if (effectiveMode === 'BUS') {
                                    // When searching, render the already-filtered static stops immediately
                                    // instead of blocking on `expandedGroup`-gated live fetches.
                                    if (searchQuery.trim()) {
                                        return (
                                            <div style={{ background: 'var(--drawer-bg)', padding: '0.2rem 0' }}>
                                                {group.stations.map((station, idx) => {
                                                    const nameStr = typeof station.name === 'string' ? station.name : (language === 'TC' ? station.name.tc : station.name.en);
                                                    const stationObj = toStation(station, 'BUS');
                                                    return (
                                                        <div
                                                            key={`${station.id}-${idx}`}
                                                            className="station-row"
                                                            style={{ width: '100%', padding: '0 0.75rem 0 0', minHeight: '40px', display: 'flex', alignItems: 'center' }}
                                                        >
                                                            <button
                                                                type="button"
                                                                role="option"
                                                                aria-selected={false}
                                                                aria-label={nameStr}
                                                                onClick={() => {
                                                                    setReturnAnchorGroupKey(groupKey);
                                                                    setSelectedStation(stationObj);
                                                                }}
                                                                style={{ flex: 1, padding: '0.6rem 0.5rem 0.6rem 2.45rem', minHeight: '40px', display: 'flex', alignItems: 'center', gap: '0.85rem', textAlign: 'left', transition: 'background 0.2s', border: 'none', background: 'transparent', color: 'var(--text-color)', cursor: 'pointer' }}
                                                            >
                                                                <div className="line-indicator" style={{ width: '6px', height: '6px', borderRadius: '50%', border: `2px solid ${group.color}`, background: 'var(--surface-card)', flexShrink: 0 }}></div>
                                                                <span style={{ fontSize: '0.9rem', fontWeight: 500, flex: 1, color: 'var(--text-color)' }}>{nameStr}</span>
                                                            </button>
                                                            <StarToggle station={stationObj} />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        );
                                    }

                                    if (!dyn) {
                                        return (
                                            <div style={{ padding: '1rem 2.45rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                                                {language === 'TC' ? '正在加載車站...' : 'Loading stops...'}
                                            </div>
                                        );
                                    }
                                    
                                    // For circular routes with merged flat list, render directly
                                    if (dyn.stations && dyn.stations.length > 0) {
                                        return (
                                            <div style={{ background: 'var(--drawer-bg)', padding: '0.2rem 0' }}>
                                                {dyn.stations.map((station, idx) => {
                                                    const nameStr = typeof station.name === 'string' ? station.name : (language === 'TC' ? station.name.tc : station.name.en);
                                                    const stationObj = toStation(station, 'BUS');
                                                    return (
                                                        <div
                                                            key={`${station.id}-${idx}`}
                                                            className="station-row"
                                                            style={{ width: '100%', padding: '0 0.75rem 0 0', minHeight: '40px', display: 'flex', alignItems: 'center' }}
                                                        >
                                                            <button
                                                                type="button"
                                                                role="option"
                                                                aria-selected={false}
                                                                aria-label={nameStr}
                                                                onClick={() => {
                                                                    setReturnAnchorGroupKey(groupKey);
                                                                    setSelectedStation(stationObj);
                                                                }}
                                                                style={{ flex: 1, padding: '0.6rem 0.5rem 0.6rem 2.45rem', minHeight: '40px', display: 'flex', alignItems: 'center', gap: '0.85rem', textAlign: 'left', transition: 'background 0.2s', border: 'none', background: 'transparent', color: 'var(--text-color)', cursor: 'pointer' }}
                                                            >
                                                                <div className="line-indicator" style={{ width: '6px', height: '6px', borderRadius: '50%', border: `2px solid ${group.color}`, background: 'var(--surface-card)', flexShrink: 0 }}></div>
                                                                <span style={{ fontSize: '0.9rem', fontWeight: 500, flex: 1, color: 'var(--text-color)' }}>{nameStr}</span>
                                                            </button>
                                                            <StarToggle station={stationObj} />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        );
                                    }
                                    
                                    if (Object.keys(dyn.byDir ?? {}).length === 0) {
                                        return (
                                            <div style={{ padding: '1rem 2.45rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                                                {language === 'TC' ? '暫無停靠站資訊' : 'No stop data available'}
                                            </div>
                                        );
                                    }
                                } else {
                                    if (!dyn) return group.stations.map((station, idx) => {
                                        const nameStr = typeof station.name === 'string' ? station.name : (language === 'TC' ? station.name.tc : station.name.en);
                                        const stationObj = toStation(station, effectiveMode as Station['mode']);
                                        const isFirst = idx === 0;
                                        const isLast = idx === group.stations.length - 1;
                                        const isTerminus = isFirst || isLast;
                                        const otherLines = effectiveMode === 'MTR'
                                            ? findInterchangeLines(station.id).filter((il) => il.lineCode !== station.line)
                                            : [];
                                        const isLrtMtrTransfer = effectiveMode === 'LRT' && LRT_MTR_INTERCHANGE_IDS.has(station.id);
                                        return (
                                            <div
                                                key={`${station.id}-${idx}`}
                                                className="station-row"
                                                style={{
                                                    width: '100%',
                                                    padding: '0 0.75rem 0 0',
                                                    minHeight: '44px',
                                                    display: 'flex',
                                                    alignItems: 'stretch',
                                                    borderBottom: isLast ? 'none' : '1px solid var(--border-subtle)',
                                                }}
                                            >
                                                <button
                                                    type="button"
                                                    role="option"
                                                    aria-selected={false}
                                                    aria-label={nameStr}
                                                    onClick={() => {
                                                        setReturnAnchorGroupKey(groupKey);
                                                        setSelectedStation(stationObj);
                                                    }}
                                                    style={{
                                                        flex: 1,
                                                        padding: '0.62rem 0.5rem 0.62rem 1.25rem',
                                                        minHeight: '44px',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '0.75rem',
                                                        textAlign: 'left',
                                                        transition: 'background 0.2s',
                                                        border: 'none',
                                                        background: 'transparent',
                                                        color: 'var(--text-color)',
                                                        cursor: 'pointer',
                                                        position: 'relative',
                                                    }}
                                                >
                                                    {/* Connected schematic vertical rail track */}
                                                    <span
                                                        aria-hidden="true"
                                                        style={{
                                                            position: 'relative',
                                                            width: '18px',
                                                            alignSelf: 'stretch',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            flexShrink: 0,
                                                            margin: '-0.62rem 0',
                                                        }}
                                                    >
                                                        {!isFirst && (
                                                            <span
                                                                style={{
                                                                    position: 'absolute',
                                                                    top: 0,
                                                                    bottom: '50%',
                                                                    width: '3px',
                                                                    background: group.color,
                                                                    opacity: 0.75,
                                                                }}
                                                            />
                                                        )}
                                                        {!isLast && (
                                                            <span
                                                                style={{
                                                                    position: 'absolute',
                                                                    top: '50%',
                                                                    bottom: 0,
                                                                    width: '3px',
                                                                    background: group.color,
                                                                    opacity: 0.75,
                                                                }}
                                                            />
                                                        )}
                                                        <span
                                                            className="line-indicator"
                                                            style={{
                                                                position: 'relative',
                                                                zIndex: 1,
                                                                width: isTerminus || otherLines.length > 0 ? '11px' : '9px',
                                                                height: isTerminus || otherLines.length > 0 ? '11px' : '9px',
                                                                borderRadius: '50%',
                                                                background: isTerminus ? group.color : 'var(--surface-card)',
                                                                border: `2.5px solid ${group.color}`,
                                                                boxShadow: isTerminus ? `0 0 0 2px var(--drawer-bg)` : 'none',
                                                            }}
                                                        />
                                                    </span>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flex: 1, minWidth: 0, flexWrap: 'wrap' }}>
                                                        <span style={{ fontSize: '0.94rem', fontWeight: isTerminus ? 700 : 600, color: 'var(--text-color)' }}>
                                                            {nameStr}
                                                        </span>
                                                        {otherLines.length > 0 && (
                                                            <span
                                                                title={otherLines.map((l) => language === 'TC' ? l.lineNameTc : l.lineNameEn).join(' · ')}
                                                                style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                                            >
                                                                {otherLines.map((il) => (
                                                                    <span
                                                                        key={il.lineCode}
                                                                        style={{
                                                                            width: '8px',
                                                                            height: '8px',
                                                                            borderRadius: '50%',
                                                                            background: il.lineColor,
                                                                            border: '1px solid var(--surface-card)',
                                                                            display: 'inline-block',
                                                                        }}
                                                                    />
                                                                ))}
                                                            </span>
                                                        )}
                                                        {isLrtMtrTransfer && (
                                                            <span
                                                                style={{
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: '3px',
                                                                    fontSize: '0.64rem',
                                                                    fontWeight: 700,
                                                                    padding: '1px 5px',
                                                                    borderRadius: '4px',
                                                                    background: 'rgba(146, 64, 14, 0.14)',
                                                                    color: 'var(--text-muted)',
                                                                    border: '1px solid rgba(146, 64, 14, 0.3)',
                                                                }}
                                                            >
                                                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#92400e' }} />
                                                                {language === 'TC' ? '屯馬綫' : 'MTR'}
                                                            </span>
                                                        )}
                                                    </div>
                                                </button>
                                                <div style={{ display: 'flex', alignItems: 'center' }}>
                                                    <StarToggle station={stationObj} />
                                                </div>
                                            </div>
                                        );
                                    });
                                }

                                const dirKeys = Object.keys(dyn.byDir ?? {});
                                if (effectiveMode === 'BUS' && dirKeys.length === 1) {
                                    const d = dirKeys[0];
                                    const dirStops = dyn.byDir![d];
                                    const isCircular = !!busGroup?.isCircularRoute || isCircularRoute(routeKey, group.desc);

                                    const firstName = (() => { const n = dirStops?.[0]?.name; return typeof n === 'string' ? n : n?.en; })();
                                    const lastName = (() => { const n = dirStops?.[dirStops.length - 1]?.name; return typeof n === 'string' ? n : n?.en; })();
                                    const isCircularDir = firstName === lastName;
                                    const terminalStopId = (isCircular || isCircularDir) ? null : dirStops[dirStops.length - 1]?.id;

                                    return (
                                        <div key={`${groupKey}-dir-${d}`} style={{ background: 'var(--drawer-bg)', padding: '0.2rem 0' }}>
                                            {dirStops?.map((station) => {
                                                const nameStr = typeof station.name === 'string' ? station.name : (language === 'TC' ? station.name.tc : station.name.en);
                                                const isTerminal = terminalStopId !== null && station.id === terminalStopId;
                                                if (isTerminal) {
                                                    return (
                                                        <div
                                                            key={station.id}
                                                            style={{ width: '100%', padding: '0.6rem 1.15rem 0.6rem 2.45rem', minHeight: '40px', display: 'flex', alignItems: 'center', gap: '0.85rem', opacity: 0.55, cursor: 'default', color: 'var(--text-color)' }}
                                                        >
                                                            <div className="line-indicator" style={{ width: '6px', height: '6px', borderRadius: '50%', border: `2px solid ${group.color}` }}></div>
                                                            <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>{nameStr}</span>
                                                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: '0.3rem' }}>
                                                                {language === 'TC' ? '（終點站）' : '(Last Stop)'}
                                                            </span>
                                                        </div>
                                                    );
                                                }
                                                const stationObj = toStation(station, 'BUS');
                                                return (
                                                    <div
                                                        key={station.id}
                                                        className="station-row"
                                                        style={{ width: '100%', padding: '0 0.75rem 0 0', minHeight: '40px', display: 'flex', alignItems: 'center' }}
                                                    >
                                                        <button
                                                            type="button"
                                                            role="option"
                                                            aria-selected={false}
                                                            aria-label={nameStr}
                                                            onClick={() => {
                                                                setReturnAnchorGroupKey(groupKey);
                                                                setSelectedStation(stationObj);
                                                            }}
                                                            style={{ flex: 1, padding: '0.6rem 0.5rem 0.6rem 2.45rem', minHeight: '40px', display: 'flex', alignItems: 'center', gap: '0.85rem', textAlign: 'left', transition: 'background 0.2s', border: 'none', background: 'transparent', color: 'var(--text-color)', cursor: 'pointer' }}
                                                        >
                                                            <div className="line-indicator" style={{ width: '6px', height: '6px', borderRadius: '50%', border: `2px solid ${group.color}`, background: 'var(--surface-card)' }}></div>
                                                            <span style={{ fontSize: '0.9rem', fontWeight: 500, flex: 1, color: 'var(--text-color)' }}>{nameStr}</span>
                                                        </button>
                                                        <StarToggle station={stationObj} />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    );
                                }

                                return Object.keys(dyn.byDir ?? {}).map((d) => {
                                    const dirInfo = dyn.directionInfo?.[d];
                                    const endpointLabel = language === 'TC' ? (dirInfo?.endpointTc || `Direction ${d}`) : (dirInfo?.endpointEn || `Direction ${d}`);
                                    const isOpen = searchQuery.trim() ? true : (openDirections[key]?.has(d) || false);

                                    const isCircular = isCircularRoute(key, group.desc);

                                    const dirStops = dyn.byDir![d];
                                    const firstName = (() => { const n = dirStops?.[0]?.name; return typeof n === 'string' ? n : n?.en; })();
                                    const lastName  = (() => { const n = dirStops?.[dirStops.length - 1]?.name; return typeof n === 'string' ? n : n?.en; })();
                                    const isCircularDir = firstName === lastName;
                                    const terminalStopId = (isCircular || isCircularDir) ? null : dirStops[dirStops.length - 1]?.id;

                                    return (
                                        <div key={`${groupKey}-dir-${d}`} style={{ margin: 0, overflow: 'hidden', borderTop: '1px solid var(--border-subtle)' }}>
                                            <button
                                                type="button"
                                                className="direction-header"
                                                ref={el => { if (el) directionHeaderRefs.current[`${key}-${d}`] = el; }}
                                                onClick={() => toggleDirection(key, d)}
                                                style={{ width: '100%', padding: '0.65rem 1.15rem 0.65rem 2.45rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: isOpen ? 'var(--surface-elevated)' : 'transparent', border: 'none', color: 'var(--text-color)', cursor: 'pointer', transition: 'background 0.2s' }}
                                                aria-expanded={isOpen}
                                                aria-controls={`stops-${key}-${d}`}
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: 1 }}>
                                                    <div className="line-indicator" style={{ width: '4px', height: '18px', borderRadius: '2px', background: group.color, opacity: 0.7 }}></div>
                                                    <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-color)' }}>{language === 'TC' ? '往 ' : 'To '}{endpointLabel}</span>
                                                </div>
                                                {isOpen ? <ChevronUp size={16} color="var(--text-muted)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
                                            </button>
                                            {isOpen && (
                                                <div id={`stops-${key}-${d}`} style={{ background: 'var(--drawer-bg)', padding: '0.2rem 0' }}>
                                                    {dirStops?.map((station) => {
                                                        const nameStr = typeof station.name === 'string' ? station.name : (language === 'TC' ? station.name.tc : station.name.en);
                                                        const isTerminal = terminalStopId !== null && station.id === terminalStopId;
                                                        if (isTerminal) {
                                                            return (
                                                                <div
                                                                    key={station.id}
                                                                    style={{ width: '100%', padding: '0.6rem 1.15rem 0.6rem 3.2rem', minHeight: '40px', display: 'flex', alignItems: 'center', gap: '0.85rem', opacity: 0.55, cursor: 'default', color: 'var(--text-color)' }}
                                                                >
                                                                    <div className="line-indicator" style={{ width: '6px', height: '6px', borderRadius: '50%', border: `2px solid ${group.color}` }}></div>
                                                                    <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>{nameStr}</span>
                                                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: '0.3rem' }}>
                                                                        {language === 'TC' ? '（終點站）' : '(Last Stop)'}
                                                                    </span>
                                                                </div>
                                                            );
                                                        }
                                                        const stationObj = toStation(station, 'BUS');
                                                        return (
                                                            <div
                                                                key={station.id}
                                                                className="station-row"
                                                                style={{ width: '100%', padding: '0 0.75rem 0 0', minHeight: '40px', display: 'flex', alignItems: 'center' }}
                                                            >
                                                                <button
                                                                    type="button"
                                                                    role="option"
                                                                    aria-selected={false}
                                                                    aria-label={nameStr}
                                                                    onClick={() => {
                                                                        setReturnAnchorGroupKey(groupKey);
                                                                        setSelectedStation(stationObj);
                                                                    }}
                                                                    style={{ flex: 1, padding: '0.6rem 0.5rem 0.6rem 3.2rem', minHeight: '40px', display: 'flex', alignItems: 'center', gap: '0.85rem', textAlign: 'left', transition: 'background 0.2s', border: 'none', background: 'transparent', color: 'var(--text-color)', cursor: 'pointer' }}
                                                                >
                                                                    <div className="line-indicator" style={{ width: '6px', height: '6px', borderRadius: '50%', border: `2px solid ${group.color}`, background: 'var(--surface-card)' }}></div>
                                                                    <span style={{ fontSize: '0.9rem', fontWeight: 500, flex: 1, color: 'var(--text-color)' }}>{nameStr}</span>
                                                                </button>
                                                                <StarToggle station={stationObj} />
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                });
                            })()}
                        </div>
                    )}
                </div>
                );
            })}
        </div>
    );
}
