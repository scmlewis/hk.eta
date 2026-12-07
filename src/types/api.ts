// Minimal raw API payload types for MTR/LRT/Bus responses

export interface RawMTRTrain {
    time?: string;
    dest?: string;
    plat?: string;
    seq?: string;
    ttnt?: string;
    valid?: string;
    [k: string]: unknown;
}

export interface RawMTRStationData {
    UP?: RawMTRTrain[];
    DOWN?: RawMTRTrain[];
}

export interface RawMTRResponse {
    status?: number;
    message?: string;
    data?: Record<string, RawMTRStationData>;
    isdelay?: string;
    url?: string;
    [k: string]: unknown;
}

// Minimal LRT response shape (platform_list containing platform objects with route_list)
export interface RawLRTRoute {
    dest_en?: string;
    dest_ch?: string;
    time_en?: string;
    time_ch?: string;
    train_length?: string | number;
    route_no?: string;
    [k: string]: unknown;
}

export interface RawLRTPlatform {
    platform_id?: string | number;
    route_list?: RawLRTRoute[];
    [k: string]: unknown;
}

export interface RawLRTResponse {
    system_time?: string;
    platform_list?: RawLRTPlatform[];
    [k: string]: unknown;
}

// Minimal Bus response shape used by normalizeBus/fetchRouteStops
export interface RawBusEntry {
    busId?: string | number;
    arrivalTimeInSecond?: string | number;
    arrivalTimeText?: string;
    departureTimeInSecond?: string | number;
    departureTimeText?: string;
    destEn?: string;
    destCh?: string;
    isScheduled?: string;
    [k: string]: unknown;
}

export interface RawBusStop {
    busStopId?: string;
    bus?: RawBusEntry[];
    [k: string]: unknown;
}

export interface RawBusResponse {
    routeName?: string;
    busStop?: RawBusStop[];
    [k: string]: unknown;
}

// KMB / LWB ETA response shape (data.etabus.gov.hk)
export interface RawKmbEtaEntry {
    co?: string;
    route?: string;
    dir?: 'O' | 'I' | string;
    service_type?: number | string;
    seq?: number;
    dest_tc?: string;
    dest_sc?: string;
    dest_en?: string;
    eta_seq?: number;
    eta?: string | null;
    rmk_tc?: string;
    rmk_sc?: string;
    rmk_en?: string;
    data_timestamp?: string;
    [k: string]: unknown;
}

export interface RawKmbEtaResponse {
    type?: string;
    version?: string;
    generated_timestamp?: string;
    data?: RawKmbEtaEntry[];
    [k: string]: unknown;
}

// Citybus (CTB) response shapes (rt.data.gov.hk/v2/transport/citybus)
export interface RawCtbEtaEntry {
    co?: string;
    route?: string;
    dir?: 'O' | 'I' | string;
    seq?: number;
    stop?: string;
    dest_tc?: string;
    dest_en?: string;
    eta_seq?: number;
    eta?: string | null;
    rmk_tc?: string;
    rmk_en?: string;
    data_timestamp?: string;
    [k: string]: unknown;
}

export interface RawCtbEtaResponse {
    type?: string;
    version?: string;
    generated_timestamp?: string;
    data?: RawCtbEtaEntry[];
    [k: string]: unknown;
}

// Green Minibus (GMB) response shapes (data.etagmb.gov.hk)
export interface RawGmbEtaItem {
    eta_seq?: number;
    diff?: number;
    remarks_tc?: string | null;
    remarks_en?: string | null;
    timestamp?: string;
    [k: string]: unknown;
}

export interface RawGmbEtaResponse {
    type?: string;
    version?: string;
    generated_timestamp?: string;
    data?: {
        enabled?: boolean;
        stop_id?: number;
        description_tc?: string;
        description_en?: string;
        eta?: RawGmbEtaItem[];
    };
    [k: string]: unknown;
}

// New Lantao Bus (NLB) response shapes (rt.data.gov.hk/v2/transport/nlb)
export interface RawNlbEtaEntry {
    estimatedArrivalTime?: string;
    routeVariantName?: string;
    departed?: string | number;
    noGPS?: string | number;
    wheelChair?: number;
    generateTime?: string;
    [k: string]: unknown;
}

export interface RawNlbEtaResponse {
    estimatedArrivals?: RawNlbEtaEntry[];
    message?: string;
    [k: string]: unknown;
}
