/**
 * Named calibration constants & ranking weights for HK.ETA Planner Phase 1.
 * Kept in one file so ranking behavior can be tuned independently of planner logic.
 */
export const PLANNER_CONFIG = {
    // ── Candidate stop / station discovery radii (km) ─────────────────────────
    /** Primary walking radius for KMB / Citybus boarding & alighting stops. */
    BUS_CANDIDATE_RADIUS_KM: 0.65,
    /** Fallback radius if zero bus stops fall inside BUS_CANDIDATE_RADIUS_KM. */
    BUS_FALLBACK_RADIUS_KM: 1.0,
    /** Maximum walking radius to consider an MTR station near origin/destination. */
    MTR_CANDIDATE_RADIUS_KM: 1.0,
    /** Cap candidate bus stops per endpoint to keep matching deterministic and fast. */
    MAX_CANDIDATE_BUS_STOPS: 24,
    /** Cap candidate MTR stations per endpoint. */
    MAX_CANDIDATE_MTR_STATIONS: 3,

    // ── Direct walk & same-point thresholds ───────────────────────────────────
    /** Show a direct walking card alongside transit when haversine distance <= 2.5 km. */
    MAX_DIRECT_WALK_KM: 2.5,
    /** Treat origin and destination as the same place when <= 50 m apart. */
    SAME_POINT_THRESHOLD_KM: 0.05,

    // ── Walking estimate model (haversine -> street/footbridge estimate) ──────
    /** Multiplier converting straight-line haversine distance into estimated HK walking distance. */
    WALK_ROUTE_FACTOR: 1.28,
    /** Brisk walking pace (km/h) for the lower bound of estimated walk time. */
    WALK_SPEED_KMH_FAST: 4.8,
    /** Unhurried / crossing / hilly pace (km/h) for the upper bound of estimated walk time. */
    WALK_SPEED_KMH_SLOW: 3.6,
    /** Midpoint walking pace (km/h) for single-leg walk summaries. */
    WALK_DISPLAY_SPEED_KMH: 4.2,

    // ── Bus ride-time range model (no stop-to-stop timetables in catalog) ──────
    /** Upper speed bound (km/h) for light traffic / highway & tunnel hops. */
    BUS_SPEED_KMH_FAST: 24,
    /** Lower speed bound (km/h) for dense urban corridors. */
    BUS_SPEED_KMH_SLOW: 14,
    /** Minimum dwell time (min) per intermediate stop. */
    BUS_DWELL_MIN_FAST: 0.45,
    /** Maximum dwell time (min) per intermediate stop. */
    BUS_DWELL_MIN_SLOW: 0.85,
    /** Fallback wait range (min) when live ETA is unavailable / offline. */
    BUS_FALLBACK_WAIT_MIN_LOW: 3,
    BUS_FALLBACK_WAIT_MIN_HIGH: 12,
    /** Perceived wait penalty (min) when live API succeeds with 0 upcoming departures. */
    BUS_NO_DEPARTURE_WAIT_PENALTY_MIN: 25,

    // ── MTR ride-time range model ─────────────────────────────────────────────
    /** Fast per-stop running time on MTR (min). */
    MTR_MIN_PER_STOP_FAST: 2.0,
    /** Slow per-stop running time on MTR (min). */
    MTR_MIN_PER_STOP_SLOW: 2.6,
    /** Same-station interchange time range (min). */
    MTR_INTERCHANGE_MIN_FAST: 3.5,
    MTR_INTERCHANGE_MIN_SLOW: 6.0,
    /** Linked-station walking interchange time range (min, e.g. CEN<->HOK, TST<->ETS). */
    MTR_LINK_TRANSFER_MIN_FAST: 5.5,
    MTR_LINK_TRANSFER_MIN_SLOW: 8.5,
    /** Typical MTR headway wait fallback range (min) when live ETA is unavailable. */
    MTR_WAIT_MIN_FAST: 2,
    MTR_WAIT_MIN_SLOW: 5,
    /** Station concourse / escalator / gate buffer (min, combined entry + exit). */
    MTR_GATE_BUFFER_MIN_FAST: 1.5,
    MTR_GATE_BUFFER_MIN_SLOW: 3.0,

    // ── Ranking weights (perceived minutes for "Fastest" default sort) ────────
    /** Walking feels heavier than riding in-vehicle. */
    WEIGHT_WALKING: 1.8,
    /** Waiting at a stop feels heavier than riding in-vehicle. */
    WEIGHT_WAITING: 1.35,
    /** Baseline weight for in-vehicle riding time. */
    WEIGHT_RIDING: 1.0,
    /** Extra perceived penalty (min) per MTR line interchange. */
    WEIGHT_INTERCHANGE_MIN: 4.0,
    /** Extra ranking penalty (min) pushing off-hours / no-live-ETA bus routes below active ones. */
    WEIGHT_NO_LIVE_ETA_PENALTY_MIN: 18.0,

    // ── Result & live-fetch caps ──────────────────────────────────────────────
    /** Maximum top direct bus routes to query for live ETAs in parallel. */
    MAX_LIVE_ETA_BUS_CANDIDATES: 10,
    /** Maximum direct bus result cards kept in the planner list. */
    MAX_BUS_RESULTS: 12,
} as const;
