// Fleet carrier max cargo capacity is fixed by Frontier at 25,000t.
// (Squadron carriers have a different capacity — revisit if we add support.)
export const FC_MAX_CAPACITY = 25000;

export interface ProjectCommodity {
  commodityId: string;
  name: string;
  requiredQuantity: number;
  providedQuantity: number;
}

export type ProjectStatus = 'active' | 'completed' | 'abandoned';

// --- System & Station Knowledge Base ---

export interface KnownSystem {
  systemName: string;
  systemAddress: number;
  population: number;
  economy: string;
  economyLocalised: string;
  secondEconomy?: string;
  secondEconomyLocalised?: string;
  coordinates?: { x: number; y: number; z: number };
  bodyCount?: number;
  visitCount?: number; // how many times commander has jumped into this system
  lastSeen: string; // ISO timestamp
}

export interface StationEconomy {
  name: string;           // e.g. "$economy_Refinery;"
  nameLocalised: string;  // e.g. "Refinery"
  proportion: number;
}

/** The station's representative, read off the station services screen in one of your F10 screenshots (1.62.0). */
export interface StationRepresentative {
  title: string | null;            // e.g. "Vice President"
  name: string | null;             // e.g. "Virgil Hall"
  greeting: string | null;         // their welcome line, word for word
  faction: string | null;          // the owner as the screen named it
  factionState: string | null;
  influencePct: number | null;
  operationalStatus: string | null;
  architectIsYou: boolean;         // the screen's System Architect is the commander
  seenAt: string;                  // ISO time of the screenshot
}

export interface KnownStation {
  stationName: string;
  stationType: string;       // raw journal type: "Coriolis", "CraterOutpost", etc.
  marketId: number;
  systemName: string;
  systemAddress: number;
  body?: string;             // e.g. "HIP 47126 A 1" — which body the station orbits
  bodyType?: string;         // e.g. "Planet", "Star", "Station"
  distFromStarLS: number | null;
  landingPads: { small: number; medium: number; large: number } | null;
  economies: StationEconomy[];
  services: string[];
  faction?: string;
  visitCount?: number; // how many times commander has docked at this station
  lastSeen: string; // ISO timestamp

  // --- Visit dossier (populated only on Docked events) ---
  firstDocked?: string;    // ISO timestamp of first Docked event here
  lastDocked?: string;     // ISO timestamp of most recent Docked event (distinct from lastSeen, which may be a flyby)
  dockedCount?: number;    // count of Docked events specifically (visitCount is any sighting)
  factionState?: string;   // most-recent FactionState seen for the controlling faction at this station
  factionHistory?: { name: string; changedAt: string }[]; // recent controlling-faction changes (cap 5)
  stateHistory?: { state: string; changedAt: string }[]; // recent FactionState changes (cap 10)
  influenceHistory?: { ts: string; influence: number }[]; // influence snapshots at dock time (cap 10)
  // Names this market id has shed. A station keeps its id through a rename, so anything that names
  // the station by a dead name (an FSS signal, an old record) resolves here instead of standing up
  // as a second entity: Sassoon Vision → Rao Refinery → Kalian Port is one station, not three.
  nameHistory?: { name: string; changedAt: string }[]; // former names, oldest first (cap 10)
  lastVisitPopulation?: { population: number; at: string } | null; // the system's population as you last docked here (dock banner trend line, 1.60.23)
  representative?: StationRepresentative; // who greets you here — from your screenshot of the station screen (1.62.0)
}

export interface MarketItem {
  name: string;
  nameLocalised?: string;
  buyPrice: number;
  sellPrice: number;
  stock: number;
  demand: number;
  category: string;
}

export interface MarketSnapshot {
  marketId: number;
  stationName: string;
  systemName?: string;
  items: MarketItem[];
  timestamp: string;
}

export type FleetCarrierOwnership = 'mine' | 'squadron' | 'other';

export interface FleetCarrierInfo {
  callsign: string;
  marketId: number;
  ownership: FleetCarrierOwnership;
}

// --- Existing project/session/source types ---

export interface SystemInfo {
  economy: string;
  secondEconomy?: string;
  population: number;
  coordinates?: { x: number; y: number; z: number };
  distanceFromHome?: number;
  lastFetched: string;
}

export interface ColonizationProject {
  id: string;
  name: string;
  systemName: string;
  systemAddress: number | null;
  stationType: string;
  stationName: string;
  marketId: number | null;
  commodities: ProjectCommodity[];
  status: ProjectStatus;
  notes: string;
  createdAt: string;
  lastUpdatedAt: string;
  lastJournalSync: string | null;
  completedAt: string | null;
  systemInfo: SystemInfo | null;
  // What was actually built (filled on completion — colonisation ships leave, the real station stays)
  completedStationName: string | null;
  completedStationType: string | null;
}

export interface CustomSource {
  id: string;
  systemName: string;
  stationName: string;
  isPlanetary: boolean;
  hasLargePads: boolean;
  commodities: string[];
  priority: number;
  notes: string;
}

export interface SessionSnapshot {
  [commodityId: string]: number;
}

export interface PlaySession {
  id: string;
  projectId: string;
  startTime: string;
  endTime: string | null;
  startSnapshot: SessionSnapshot;
  endSnapshot: SessionSnapshot | null;
  notes: string;
}

export interface AppSettings {
  commanderName: string;
  cargoCapacity: number;
  cargoCapacityManual: boolean; // true = user manually set this, don't auto-update from journal
  homeSystem: string;
  theme: 'dark';
  myFleetCarrier: string;
  myFleetCarrierMarketId: number | null;
  squadronCarrierCallsigns: string[];
  fcModulesCapacity: number; // Tons of capacity consumed by installed services/modules (user-entered from Carrier Management)
  overlayEnabled: boolean;
  /** "Worth mapping" DSS callouts on scan (credits, not colony value). Default on. */
  overlayMapAlerts?: boolean;
  /** On-foot health warnings in the overlay (1.86.0). Default on. */
  footHealthWarnings?: boolean;
  /** The key the commander uses a medkit with, as they type it (1.86.0). Default H. The game's bindings are never read. */
  medkitKey?: string;
  targetPopupEnabled?: boolean; // Show the global target-info pop-up (corner card) on any tab — default on
  copilotPopupEnabled?: boolean;
  radarThreshold?: number; // high-score radar layer threshold (composite rating) — default 70
  radarRange?: number; // radar zoom range in ly (25/50/100/200) — default 200
  radarView?: string; // radar projection: '2d' (top-down) or '3d' (oblique orbit) — default 2d
  chainWatchRegions?: string[]; // Chain Watch region whitelist (galactic region names) — default Bubble + Colonia regions // Co-pilot portrait+line pop-up on any tab (for when the Cockpit page isn't visible) — default on

  // AI co-pilot — companion cockpit comms. Requires the local `claude` CLI +
  // Max subscription on the PC running the exe; silent otherwise. Opt-in.
  copilotEnabled?: boolean;
  /** Proximity radar + chain watch: the always-on EDDN firehose (~1.8 GB/day inbound). Default on; off saves the bandwidth. */
  radarEnabled?: boolean;
  /**
   * Live generation via the local `claude` CLI. Default ON. Turn it OFF to run on the canned +
   * promoted pools alone — instant, free, and the way back when the CLI is wedged (a blocked
   * credential read makes it hang rather than error, so every line waits out the 60s timeout).
   */
  copilotLiveEnabled?: boolean;
  /** Speak lines aloud (server-rendered SAPI voice). Windows-only, opt-in, silent elsewhere. */
  copilotVoiceEnabled?: boolean;
  copilotPersonality?: 'wash' | 'tars' | 'k2';
  copilotModel?: 'haiku' | 'sonnet' | 'opus'; // optional global override; per-beat default otherwise
  copilotThrottleSec?: number; // min seconds between non-urgent lines (default 30)
  copilotIdleGapSec?: number; // min seconds of quiet before ambient chatter (default 240)
  copilotCharacter?: string; // active character pack id ('placeholder' or a folder under copilot-characters/)
  copilotSound?: boolean; // play a chime on each new co-pilot line
  copilotTarsHumor?: number; // TARS humour dial 0-100 (default 60) — injected into TARS live gen
  copilotTarsHonesty?: number; // TARS honesty dial 0-100 (default 80)
  copilotBackend?: 'cli' | 'api'; // live generation: the local `claude` CLI (Max login, default) or the Anthropic API (your credits; anthropic-key.txt beside the exe)
  copilotApiModel?: 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5'; // API model (default Opus 5.5)
  copilotApiCapUsd?: number; // monthly API spend cap in USD (default 100) — canned lines only once reached
  copilotOpinions?: boolean; // station opinions on docking clearance (API only; default on)
  copilotScreenshots?: boolean; // the co-pilot reads your F10 screenshots — describes, stores, sometimes remarks (API only; default on)
  /** Read settlement terminals from F10 shots (1.92.0): lockers and key codes, with the co-pilot off too (API only; default on). Off = no terminal is kept or shown. */
  terminalShots?: boolean;

  // Squadron-season comparison (manual — other members' contributions aren't journaled)
  squadronMateName?: string;
  squadronMateContribution?: number;

  // Domain Highlights — configurable lists of which types show as showpieces on the Architect's Domain page
  domainHighlightStars: string[];
  domainHighlightAtmos: string[];
  domainHighlightStations: string[];
}

// --- Scouting data (persisted scoring results) ---

export interface ScoutedSystemData {
  id64: number;
  name: string;
  score: import('@/lib/scoutingScorer').ScoreBreakdown;
  bodyString: string;
  coordinates?: { x: number; y: number; z: number }; // galactic coordinates for distance calculations
  isColonised?: boolean; // true if system was colonised at time of scouting
  region?: string; // official galactic region (Codex) from Spansh, e.g. 'Inner Orion Spur'
  isFavorite?: boolean; // user-flagged as interesting
  notes?: string; // user notes about the system
  fromJournal?: boolean; // true if scored from journal data (not in Spansh)
  journalBodyCount?: number; // total bodies from FSSDiscoveryScan (honk)
  journalScannedCount?: number; // how many bodies have detailed scan data
  fssAllBodiesFound?: boolean; // true if FSSAllBodiesFound confirmed all bodies detected — journal data is complete
  spanshUpdatedAt?: string; // when Spansh data was last submitted (from dump updateTime)
  spanshBodyCount?: number; // how many bodies Spansh returned (0 = empty response, undefined = never queried)
  totalBodyCount?: number; // true FSS total (Spansh dump bodyCount, or journal honk) — for scan-completeness checks
  cachedBodies?: import('@/services/spanshApi').SpanshDumpBody[]; // full body data cached locally (for colony detail pages)
  scoreVersion?: number; // SCORE_FORMULA_VERSION the score was computed with (undefined = v1 era)
  scoutedAt: string; // ISO timestamp
}

// --- Persisted market commodity data (from Market.json reads) ---

export interface PersistedMarketCommodity {
  commodityId: string; // matches CommodityDefinition.id, or raw slugified name if not in dictionary
  name: string;
  buyPrice: number;
  stock: number | null; // null = journal-derived (no live stock figure available)
  sellPrice?: number;  // price station pays commander (commander-sell side)
  demand?: number;     // station's demand for the commodity
  category?: string;   // Spansh category (e.g. "Chemicals", "Weapons"); blank when unknown
}

export interface PersistedMarketSnapshot {
  marketId: number;
  stationName: string;
  systemName: string;
  stationType: string;
  isPlanetary: boolean;
  hasLargePads: boolean;
  commodities: PersistedMarketCommodity[];
  updatedAt: string; // ISO timestamp of Market.json read
}

// --- Persisted fleet carrier cargo ---

export interface PersistedCarrierCargo {
  callsign: string;
  items: { commodityId: string; name: string; count: number; basis?: 'ledger' | 'market' | 'you'; ordered?: 'buy' | 'sell' | null; atLeast?: boolean }[];
  isEstimate: boolean;
  updatedAt: string; // ISO timestamp
  /** Present for the commander's own carrier once the transactional ledger has run (carrierLedger.js). */
  ledger?: {
    statsTotal: number | null; statsAt: string | null; free: number | null; capacity: number | null;
    itemised: number; unaccounted: number | null; since: string | null; txCount: number;
    /** Ever on a sell order and never anchored by a market read — the journal cannot count these. */
    unknown: { commodityId: string; name: string; ordered: 'buy' | 'sell' | null }[];
    negatives: { commodityId: string; name: string; qty: number }[];
    recent: { at: string; kind: 'transfer' | 'buy' | 'sell' | 'fuel' | 'reconcile' | 'baseline'; c: string; n?: string | null; d: number }[];
  } | null;
}

// --- Persisted journal lifetime stats (the game's Statistics event) ---
//
// Latest Statistics snapshot, captured server-side and persisted so the
// carrier-dock fun-fact overlay (and any future UI) has lifetime totals
// without a manual journal scan. `statistics` holds the raw event groups
// (Bank_Account, Trading, Exploration, FLEETCARRIER, Exobiology, …); every
// leaf value is a number.
export interface JournalStatsSnapshot {
  capturedAt: string | null;
  statistics: Record<string, Record<string, number>>;
}

// --- Per-body notable-feature flags (brain trees, …) ---
//
// A flag's *presence* means "confirmed on this body"; `source` records how.
// "Candidate" status (a body that merely *could* host the feature — e.g.
// landable + volcanic + in temperature range for brain trees) is derived from
// body data at render time, never stored here.
export type BodyFlagSource = 'manual' | 'scanned'; // hand-marked vs auto-set from a CodexEntry scan

export interface BodyFlags {
  brainTrees?: { source: BodyFlagSource };
}

// --- Journal-scan-derived aggregates (squadron name/rank + ship usage) ---
//
// Populated by the server's Sync-All journal scan — data the single Statistics
// event doesn't carry. Replace-strategy, server-sole-writer.
export interface ShipUsageEntry { hours: number; sessions: number; friendly?: string; name?: string }
export interface JournalScan {
  squadron: { name: string; rank: number | null; at?: string } | null;
  shipUsage: { ships: Record<string, ShipUsageEntry>; top: ({ type: string } & ShipUsageEntry) | null } | null;
  scannedAt: string;
}

// --- War & Peace scout reports ---
//
// Per-system enriched conflict data fetched from EDSM + Spansh. Persisted
// keyed by systemAddress in scoutedConflicts; cache TTL = next BGS tick.

export interface ScoutFaction {
  name: string;
  allegiance: string;
  government?: string;
  influence: number;
  state: string;
  activeStates?: string[];
  pendingStates?: string[];
  recoveringStates?: string[];
}

export interface ScoutConflictPair {
  state: 'War' | 'Civil War' | 'Election' | string;
  factions: ScoutFaction[];        // 2 if confidently paired, more if multiple factions in same state
  paired: boolean;                  // true when there are exactly 2 same-state factions
  wonDays?: { faction: string; days: number }[]; // from journal Conflicts when available
  status?: 'active' | 'pending';
}

export interface ScoutAnchor {
  name: string;
  type?: string;
  distanceLs?: number;
  controllingFaction?: string;
  isUserRelevant?: boolean;
  hasRefuel?: boolean;
  hasRepair?: boolean;
  hasRearm?: boolean;
}

export interface ScoutReport {
  systemName: string;
  systemAddress: number;
  scoutedAt: string;
  expiresAt: string;
  population?: number;
  controllingFaction?: string;
  controllingFactionState?: string;
  systemAllegiance?: string;
  power?: string[];
  powerState?: string;
  conflictPairs: ScoutConflictPair[];
  combatAnchors: ScoutAnchor[];
  serviceStations: ScoutAnchor[]; // stations with refuel+repair+rearm sorted by distance
  notes?: string[];
  // sourceTags identifies what fed each piece of the report
  sources: { spansh?: boolean; edsm?: boolean; journal?: boolean };
}

// --- Phase 2 placeholder ---

export interface TravelLeg {
  fromStation: string;
  fromSystem: string;
  toStation: string;
  toSystem: string;
  departureTime: string;
  arrivalTime: string;
  durationSeconds: number;
}

// FSS signal data for constructions/installations in a system
export interface FSSSignal {
  signalName: string;
  signalType: string;
  isStation: boolean;
  systemAddress: number;
  timestamp: string;
}

// Per-body landing visit data (from Touchdown journal events)
export interface BodyVisit {
  bodyName: string;
  systemName: string;
  systemAddress: number;
  landingCount: number;
  lastLanded: string; // ISO timestamp
  lastCoords?: { lat: number; lon: number };
}

/** A recorded "this spot is worth remembering" — the in-app postcard ledger.
 *  Location is snapshotted SERVER-side from commanderPosition/currentBody at record
 *  time, so the 2nd-screen button only sends tags. Screenshots attach via the normal
 *  gallery under `galleryKey`, and in-game F10 Screenshot journal events from the
 *  same system within ±10 min auto-attach. */
export interface Sighting {
  id: string;
  systemName: string;
  systemAddress: number | null;
  bodyName: string | null;      // null = system-level sighting (body unknown/stale)
  coordinates: { x: number; y: number; z: number } | null;
  tags: string[];               // chip ids, e.g. 'rings', 'terrain', 'braintrees'
  note?: string;
  galleryKey: string;           // existing gallery key: "system:x" or "system:x:body:y"
  recordedAt: string;           // ISO timestamp
  autoShots?: number;           // count of F10 screenshots auto-attached
}

/** Exobiology catalogued on one body (ScanOrganic). Keyed "systemAddress|bodyId" —
 *  ScanOrganic reports only a numeric body id, so bodyName is resolved from
 *  ApproachBody/Scan and stays null when the id was never paired with a name. */
export interface OrganicScan {
  systemAddress: number;
  bodyId: number;
  bodyName: string | null;
  systemName: string | null;
  genera: string[];          // e.g. ["Brain Trees", "Bacterium"]
  species: string[];         // every species seen at any scan stage
  analysedSpecies: string[]; // species completed through the Analyse stage
  scanCount: number;         // raw ScanOrganic events (3 per completed organism)
  lastScan: string;          // ISO timestamp
}

// User-created installation from a construction signal or manual entry
export interface ManualInstallation {
  id: string;
  stationName: string;
  systemName: string;
  systemAddress: number;
  stationType: string;
  sourceSignalName: string | null;
  createdAt: string;
}

// Fleet carrier space usage — captured from journal CarrierStats events.
// Frontier already computes free space as (total capacity - installed services - cargo).
export interface FleetCarrierSpaceUsage {
  totalCapacity: number;
  cargo: number;
  freeSpace: number;
  name?: string; // carrier's user-given name (from CarrierStats.Name)
  updatedAt: string; // ISO timestamp
}

// Current dock state — server-managed via Docked/Undocked journal events.
// Persisted so the "Buy Here" overlay (and any other consumer that needs to
// know which station the commander is currently at) survives page refreshes
// AND works regardless of which page mounted at the time of the dock event.
// Replace strategy — server is sole writer, set to null when undocked.
export interface CurrentDock {
  marketId: number;
  stationName: string;
  systemName: string;
  dockedAt: string; // ISO timestamp of the Docked event
}

// Ship-engineering materials inventory — derived from journal events
// (`Materials` snapshot + delta events). No live snapshot file from ED.
// Server is the only writer; replace strategy in MERGE_STRATEGIES.
// Keys are canonical journal Names (lowercase, e.g. "iron", "improvisedcomponents").
/** Engineer unlock state, from the journal's EngineerProgress event. */
export interface EngineerState {
  progress: string;   // 'Known' | 'Invited' | 'Unlocked' | 'Barred'
  rank: number | null;
  rankProgress: number | null;
  updatedAt: string | null;
}
export type EngineerProgressMap = Record<string, EngineerState>;

export interface MaterialInventory {
  raw: Record<string, number>;
  manufactured: Record<string, number>;
  encoded: Record<string, number>;
  updatedAt: string;
  baselineFrom: string | null; // journal file the baseline came from
}

// The System Factions panel per system (server-written, 1.60.24) — shapes live beside the implementation.
export type { SystemFactionsEntry, SystemFactionReading, SystemFactionsHistoryPoint } from '../lib/factions';
