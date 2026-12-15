export interface ETA {
    id: string; // Unique ID for React keys
    destination: string;
    time: string; // ISO String or valid transport time
    platform?: string;
    tti?: string; // Original raw time string (e.g. "3 mins")
    ttiMinutes?: number | null; // Parsed minutes as number when available (0,1,2...)
    status?: 'ARRIVING'|'DEPARTING'|'DEPARTED'|'IN_SERVICE'|'SCHEDULED'|'UNKNOWN';
    routeNo?: string;
    trainLength?: number;
    isScheduled?: boolean;
    remark?: string;
    operator?: TransportMode;
}

export type TransportMode = 'MTR' | 'LRT' | 'BUS' | 'KMB' | 'CTB' | 'GMB' | 'NLB';

export interface MTRServiceStatus {
    isDelayed: boolean;
    isSpecial: boolean;
    message?: string;
    alertUrl?: string;
}

export interface Station {
    id: string; // e.g. "TUC" for MTR, "1" for LRT, stopId for Bus/KMB/CTB/GMB/NLB
    name: string; // English display name
    nameTc?: string; // Traditional Chinese display name
    line?: string; // e.g. "TCL", "507", "1A", "101", "81M", "B6"
    mode: TransportMode;
    bound?: 'O' | 'I'; // KMB / CTB direction
    serviceType?: string; // KMB service_type (e.g. "1")
    gmbRegion?: 'HKI' | 'KLN' | 'NT'; // GMB region
    gmbRouteId?: number; // GMB route_id
    gmbRouteSeq?: number; // GMB direction sequence (1 or 2)
    gmbStopSeq?: number; // GMB stop sequence (1-based)
    nlbRouteId?: string; // NLB routeId
    destEn?: string; // Route destination (EN)
    destTc?: string; // Route destination (TC)
    isJointKmbCtb?: boolean;
    lat?: number;
    lng?: number;
    distanceKm?: number; // populated by geolocation nearby search
}
