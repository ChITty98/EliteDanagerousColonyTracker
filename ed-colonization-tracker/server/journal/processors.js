/**
 * Server-side event processors.
 *
 * Takes already-parsed journal events and applies domain logic:
 *   - Position tracking (FSDJump / Location / CarrierJump / SupercruiseExit / Docked)
 *   - Current ship tracking (Loadout / ShipyardSwap)
 *   - Cargo capacity auto-detect (Loadout)
 *   - Knowledge-base upserts (known systems / stations / fleet carriers / FSS signals)
 *   - Active construction project progression (ColonisationConstructionDepot)
 *   - Companion-file reads: Cargo.json, Market.json
 *   - Station dossier tracking (recordStationDock equivalent)
 *   - NPC threat detection (pirate/interdictor regex on ReceiveText)
 *   - Dock welcome overlay on DockingGranted (personalised multi-line banner)
 *   - Companion SSE feed: fsd_jump / carrier_jump / docked / contribution /
 *     fc_jump_scheduled / fc_jump_cancelled / fc_space_update / sc_drop /
 *     supercruise_exit / scan_highlight / first_footfall / fss_complete /
 *     nav_route_cleared
 *   - currentBody tracking (SupercruiseExit→set, Entry/Undock/Jump→clear)
 *   - Carrier jump countdown (Request→set, Cancelled/Jump→clear)
 *   - FC space usage (CarrierStats)
 *
 * State writes go through deps.applyStatePatch (merges via mergeStatePatch,
 * writes debounced, broadcasts state_updated). Overlay messages go through
 * deps.sendOverlay (TCP to EDMCModernOverlay). SSE events through
 * deps.broadcastEvent.
 *
 * NOT yet ported (next turn):
 *   - handleFSDJump overlay (scoring, needs summary, missing images)
 *   - handleDocked overlay (FC load list, buy-here suggestions)
 *   - handleScanEvent overlay (ringed/atmospheric highlights)
 *   - handleFSSAllBodiesFound auto-scoring (Spansh-dependent)
 *   - FSDTarget companion alert (Spansh-dependent)
 *   - NavRoute plotted-route summary (Spansh-dependent)
 *   - !colony chat commands (project + cargo context)
 */

import { randomUUID } from 'node:crypto';
import { notePopulatedSystem } from '../radar/populatedStore.js';
import { noteCommunityGoalEvent } from './communityGoals.js';
import { shipRecordFromLoadout, storedShipsFromEvent, craftFromLaunch, recordCraft, currentShipFromBatch } from './ships.js';
import {
  extractKnowledgeBaseFromEvents,
  readMarketJson,
  readShipCargo,
  resourceToCommodity,
  marketSnapshotFromRead,
  PLANETARY_STATION_TYPES,
  inferHasLargePads,
} from './extractor.js';
import { noteMarketMeans } from './marketMeans.js';
import { recordMarketRead } from './marketHistory.js';
import { ensureCarrierLedger, noteCarrierEvent, reconcileCarrierMarket, carrierCargoRecord } from './carrierLedger.js';
import { ingestApproachEvents } from './approach.js';
import { ingestTradeBatch } from './tradeLedger.js';
import { ingestArrivalEvents } from './arrival.js';
import { ingestOnFootBatch } from './onFoot.js';
import { ingestDaylightBatch } from './daylight.js';
import { ingestScanWatchBatch } from './scanWatch.js';
import {
  isFleetCarrier,
  isFleetCarrierCallsign,
  isEphemeralStation,
  isPermanentlyEphemeral,
  isColonisationShip,
  isConstructionStationName,
  registerFcMarketId,
  depotIdentity,
  depotProjectName,
  depotRename,
  resolveDockFactionState,
  healDepotProject,
  finishedNameFromSite,
  mergeKnownSystem,
  lastVisitLabel,
} from './util.js';
import { findCommodityByJournalName, findCommodityByDisplayName, canonicaliseCommodityKeys, bareCommoditySymbol } from './commodities.js';
import { applyMaterialDeltaEvent } from './materials.js';
import { applyEngineerEvents } from './engineers.js';
import {
  handleFSDJumpOverlay,
  handleDockedOverlay,
  handleScanEventOverlay,
  handleFSSBodySignalsOverlay,
  handleTouchdownVisit,
  handleScanOrganicLive,
  noteBodyName,
  handleFSSAllBodiesFoundOverlay,
  handleTargetSelectedOverlay,
  handleNavRoutePlottedOverlay,
  resetScanState,
  resetScanStateIfElsewhere,
  renderDockPopulationLine,
  renderDockPopulationTrendLine,
  renderDockFactionLine,
} from './overlay.js';
import { effectiveSystemPopulation } from './populationEstimate.js';
import { factionSnapshotFromEvent, mergeSystemFactions } from './factions.js';
import { raiseColonyFloors } from './populationFloors.js';
import { processChatCommands } from './chat.js';
import { runCopilot } from '../ai/copilot.js';
import { processMiningEvents } from './mining.js';
import { ingestSurfaceMining, getNavTarget } from './surfaceMining.js';
import { noteOwnEvents as radarNoteOwnEvents } from '../radar/radarState.js';
import { getEdsmTraffic } from '../radar/traffic.js';
import { checklistProcess, checklistSnapshot } from './checklist.js';

// ===== Overlay layout (must match src/services/overlayService.ts) =====
const X_LEFT = 40;
const Y_DOCK = 240;
// Slot 9 of the dock stack (LINE_HEIGHT 26, see renderDockInfoBanner): the estimated population line (1.60.22).
const Y_DOCK_POP = Y_DOCK + 9 * 26;
const Y_DOCK_TREND = Y_DOCK + 10 * 26; // slot 10: the system's movement since the last dock here (1.60.23)
const Y_DOCK_FACTION = Y_DOCK + 11 * 26; // slot 11: who runs this place, influence, trend, standing (1.60.24)
const DOCK_POP_TTL = 12;
const Y_THREAT = 280;

// ===== Dock dossier constants (must match src/store/index.ts) =====
const DOCK_MILESTONES = [1, 10, 25, 50, 100, 250, 500, 1000];
const DOCK_HISTORY_CAP = 10;
const DOCK_GRANT_SUPPRESSION_MS = 60_000;
/** Per-marketId timestamps to suppress DockingGranted re-fires (game re-requests on pad change). */
const lastDockGrantAt = new Map();

const STATE_STYLES = {
  Boom: { emoji: '📈', color: '#4ade80', label: 'Booming' },
  Bust: { emoji: '📉', color: '#f87171', label: 'In Bust' },
  War: { emoji: '⚔️', color: '#f87171', label: 'At War' },
  CivilWar: { emoji: '⚔️', color: '#f87171', label: 'Civil War' },
  Election: { emoji: '🗳️', color: '#60a5fa', label: 'Election' },
  Expansion: { emoji: '🚀', color: '#fcd34d', label: 'Expanding' },
  Lockdown: { emoji: '🔒', color: '#f87171', label: 'Lockdown' },
  Famine: { emoji: '🍚', color: '#fbbf24', label: 'Famine' },
  Outbreak: { emoji: '🦠', color: '#fbbf24', label: 'Outbreak' },
  Investment: { emoji: '💰', color: '#fcd34d', label: 'Investment' },
  Retreat: { emoji: '🏳️', color: '#f87171', label: 'In Retreat' },
};

// ===== Top-level dispatch =====

/**
 * Apply any new events from a poll tick. Deps:
 *   - readState()            : () => current colony-data.json
 *   - applyStatePatch(patch) : merges + writes + broadcasts state_updated
 *   - broadcastEvent(event)  : pushes SSE
 *   - sendOverlay(msg)       : pushes to EDMC TCP overlay (optional; skipped if null)
 */
export function processNewEvents(parsed, deps) {
  if (!parsed) return;

  // Single state read at top — accumulate a patch, single write at the end
  const existing = deps.readState();
  const settings = existing.settings || {};

  const patch = {};
  const extraEvents = [];

  processPositionEvents(parsed, existing, patch, extraEvents);
  processFactionEvents(parsed, existing, patch);
  processShipEvents(parsed, existing, patch);
  processKBEvents(parsed, existing, settings, patch);
  processDepotEvents(parsed, existing, patch);
  processSystemClaims(parsed, existing, patch);
  processCompanionFeedEvents(parsed, existing, settings, patch, extraEvents, deps);
  processDockEvents(parsed, existing, patch, extraEvents, deps);
  // after the docks, so a rename seen on approach is merged into whatever this batch already wrote (1.60.39)
  processSettlementApproaches(parsed, existing, patch);
  processNpcThreat(parsed, extraEvents, deps);
  processMaterialEvents(parsed, existing, patch, extraEvents);
  processEngineerEvents(parsed, existing, patch);
  processStatisticsEvents(parsed, existing, patch);
  processCodexEvents(parsed, existing, patch);
  processSurfaceEvents(parsed, existing, deps);
  // Exploration checklist — ungated (works with the overlay off); epic targets are
  // added separately by the overlay's scoring path via checklistAddEpic.
  try {
    if (checklistProcess(parsed, existing) && deps.broadcastEvent) {
      deps.broadcastEvent({ type: 'checklist_update', ...checklistSnapshot() });
    }
  } catch (e) { console.error('[Checklist] error:', e && e.message); }

  // Overlay message builders (run AFTER other processors so they see a
  // consistent view of the state — e.g. handleDockedOverlay checks
  // existing.marketSnapshots which may have been updated this tick)
  if (deps.sendOverlay) {
    // StartJump — warm the EDSM traffic cache during the FSD charge so the arrival
    // overlay can read it synchronously when the jump completes. One call per jump.
    for (const ev of parsed.startJumpEvents || []) {
      if (ev.JumpType === 'Hyperspace' && ev.StarSystem) void getEdsmTraffic(ev.StarSystem);
    }
    // FSDJump — show score + distance + active-project market needs
    for (const ev of parsed.fsdJumpEvents) {
      try { handleFSDJumpOverlay(ev, existing, deps); } catch (e) { console.error('[Overlay] FSDJump error:', e && e.message); }
    }
    // CarrierJump resets the scan-state buffer the same way
    for (const ev of parsed.carrierJumpEvents) {
      try { resetScanState(ev.SystemAddress, ev.StarSystem); } catch { /* ignore */ }
    }
    // Location — a relog, or the first fix after the exe restarts — arms it too. FSDJump alone left
    // every scan after a relog on the floor (YI-V c17-36, 1.60.13); the same system keeps its buffer.
    for (const ev of parsed.locationEvents) {
      try { resetScanStateIfElsewhere(ev.SystemAddress, ev.StarSystem); } catch { /* ignore */ }
    }
    // Docked — FC load / buy-here suggestions for active project
    for (const ev of parsed.dockedEvents) {
      try { handleDockedOverlay(ev, existing, deps); } catch (e) { console.error('[Overlay] Docked error:', e && e.message); }
    }
    // Scan — ringed landable / oxygen / nitrogen / first-footfall pops
    for (const ev of parsed.scanEvents) {
      try { handleScanEventOverlay(ev, existing, deps); } catch (e) { console.error('[Overlay] Scan error:', e && e.message); }
    }
    // FSSBodySignals — bio/geo counts onto the live scan buffer (after Scans so
    // same-batch signals find their bodies)
    for (const ev of parsed.fssBodySignalsEvents) {
      try { handleFSSBodySignalsOverlay(ev); } catch (e) { console.error('[Overlay] FSSBodySignals error:', e && e.message); }
    }
    // FSSAllBodiesFound — async Spansh/journal scoring
    for (const ev of parsed.fssAllBodiesFoundEvents) {
      handleFSSAllBodiesFoundOverlay(ev, existing, deps).catch((e) => {
        console.error('[Overlay] FSSAllBodiesFound error:', e && e.message);
      });
    }
  }

  // Radar own-presence fingerprints — the commander's own EDMC feeds EDDN; these keep the radar
  // from counting its own pilot as nearby activity.
  try { radarNoteOwnEvents(parsed); } catch { /* observer only */ }

  // Mining assist — prospect verdict + target alerts (stall/cargo checks run on the periodic tick).
  // Deliberately OUTSIDE the overlay block: this call also ingests mission lifecycle events, ring
  // hotspot scans and the rock log, all of which must stay current whether or not EDMC is connected.
  try { processMiningEvents(parsed, existing, deps); } catch (e) { console.error('[Mining] event error:', e && e.message); }

  // Surface (Rhino / SRV) mining — a separate ledger from the rock log. Shares MiningRefined with
  // ring mining and nothing else, so it discriminates on the live Status "in SRV" flag rather than
  // on the event. Also the only consumer of the PlanetaryMiningLocation signal (FSS and DSS).
  // A boot catch-up (1.62.4) leaves the surface ledger alone — its own backfill reads the gap.
  if (!parsed.catchUp) try {
    const pos = existing.commanderPosition || {};
    const rawHeld = (existing.materialInventory || {}).raw || {};
    ingestSurfaceMining(parsed, {
      system: pos.systemName || pos.name || pos.system || existing.currentSystem || null,
      systemAddress: pos.systemAddress ?? null,
      // Live stock, so the pickup overlay can say 37/150 rather than just naming the grade.
      materialCount: (id) => (typeof rawHeld[id] === 'number' ? rawHeld[id] : null),
    }, deps);
  } catch (e) { console.error('[SurfaceMining] event error:', e && e.message); }

  // Approach recorder — every descent from orbital cruise to a pad or a surface site, measured against
  // the commander's shortest run there. The surface nav lock names a site; ApproachSettlement names a port.
  try {
    const pos = existing.commanderPosition || {};
    ingestApproachEvents(parsed, { system: pos.systemName || null, systemAddress: pos.systemAddress ?? null, navTarget: getNavTarget(), ship: existing.currentShip || null }, deps);
  } catch (e) { console.error('[Approach] event error:', e && e.message); }

  // The trade ledger (1.64.0) takes every batch, a catch-up included: what was bought with the exe closed was
  // still bought, and the faction that ran the station that day was still credited.
  try { ingestTradeBatch(parsed); } catch (e) { console.error('[TradeLedger] event error:', e && e.message); }
  // The arrival briefing follows live events only — a docking replayed at start-up is not an arrival.
  if (!parsed.catchUp) try { ingestArrivalEvents(parsed); } catch (e) { console.error('[Arrival] event error:', e && e.message); }
  // On-foot work (1.66.0) takes every batch too: a visit made with the exe closed still happened. It is the module
  // that keeps a catch-up batch off the overlay and out of the backpack count.
  try { ingestOnFootBatch(parsed); } catch (e) { console.error('[OnFoot] event error:', e && e.message); }
  // Light or dark (1.95.0) takes every batch too: a body scanned or a place approached with the exe closed still was.
  try { ingestDaylightBatch(parsed); } catch (e) { console.error('[Daylight] event error:', e && e.message); }
  // Cargo scans and spicy cargo (1.97.0): a catch-up batch updates what is known (missions, illegal-goods sales, scans)
  // and warns of nothing; a live one warns on approach while the hold carries something spicy, and after a cargo scan.
  try { ingestScanWatchBatch(parsed); } catch (e) { console.error('[ScanWatch] event error:', e && e.message); }
  // The add-on game's real run (1.69.0) is handed every raw line too, a catch-up batch included: a dock made or a
  // mission completed with the exe closed still happened. It keeps its own save and reads nothing of the state above.
  try { if (deps.lepusFeed) deps.lepusFeed(parsed.allEvents || []); } catch (e) { console.error('[Lepus] journal error:', e && e.message); }

  // FSDTarget (galaxy-map target alert) — async Spansh name check if uncached.
  // Always fires regardless of overlay enable (this is a Companion-only event).
  if (parsed.fsdTargetEvents.length > 0) {
    const latest = parsed.fsdTargetEvents[parsed.fsdTargetEvents.length - 1];
    handleTargetSelectedOverlay(latest, existing, deps).catch((e) => {
      console.error('[Overlay] FSDTarget error:', e && e.message);
    });
  }

  // NavRoute plotted — read NavRoute.json for route stops, broadcast summary
  if (parsed.navRouteEvents.length > 0 && deps.journalDir) {
    try {
      handleNavRoutePlottedOverlay(deps.journalDir, existing, deps);
    } catch (e) {
      console.error('[Overlay] NavRoute error:', e && e.message);
    }
  }

  // !colony chat commands (SendText with `!colony` prefix). Works even when
  // sendOverlay is null — the response may also be broadcast as a Companion
  // SSE event for iPad.
  try {
    processChatCommands(parsed, {
      readState: () => existing,
      sendOverlay: deps.sendOverlay,
      broadcastEvent: deps.broadcastEvent,
    });
  } catch (e) {
    console.error('[Chat] processChatCommands error:', e && e.message);
  }

  // Carrier cargo — the transactional ledger (carrierLedger.js). Every event this tick goes through
  // it; it keeps the ones that move cargo at YOUR carrier (transfers while docked there, your own
  // buys and sells against its market, tritium to the tank, CarrierStats) and re-publishes the
  // carrier record when a balance moved. This replaced the transfer-delta estimate that only lived
  // between two market reads, each of which wiped everything without a sell order.
  try {
    const fcCallsign = (existing.settings || {}).myFleetCarrier;
    if (fcCallsign && Array.isArray(parsed.allEvents) && parsed.allEvents.length) {
      let moved = false;
      for (const ev of parsed.allEvents) if (noteCarrierEvent(ev)) moved = true;
      if (moved) patch.carrierCargo = { __upsert: { [fcCallsign]: carrierCargoRecord() } };
    }
  } catch (e) { console.error('[CarrierLedger] event tick:', e && e.message); }

  if (Object.keys(patch).length > 0) {
    deps.applyStatePatch(patch);
  }

  // AI co-pilot — reacts to this tick's live events in character. Companion-only,
  // gated by settings.copilotEnabled, and silent without the local claude CLI.
  //
  // MUST RUN AFTER applyStatePatch. It reads state for place / ship / needs context, so
  // running it above (before the patch was committed) handed every beat the PREVIOUS
  // tick's location. On the tick you undock, `patch.currentDock = null` had not landed
  // yet, buildSnapshot still reported "Docked at <station>", and the co-pilot talked
  // about the station just left as though sitting on its pad. Nothing here diffs against
  // a previous state — the beats that need history (fuel level, dock, haul pace) keep
  // their own module-level memory — so reading committed state is strictly correct.
  runCopilot(parsed, deps.readState(), deps).catch((e) => console.error('[Copilot]', e && e.message));

  for (const evt of extraEvents) deps.broadcastEvent(evt);
}

// ===== Statistics (game lifetime totals → persisted journalStats) =====

// The game writes a `Statistics` event (the in-game Stats panel: trade tonnage,
// jumps, bodies scanned, carrier hauling, time played, …) on load and
// periodically. Persist the latest snapshot so the carrier-dock fun-fact
// overlay (and any future UI) has it without a manual journal scan. Replace
// strategy — a plain-object patch value is a wholesale replace server-side.
function processStatisticsEvents(parsed, existing, patch) {
  const evs = parsed.statisticsEvents;
  if (!evs || evs.length === 0) return;
  const ev = evs[evs.length - 1]; // latest snapshot in this batch
  const { event, timestamp, ...groups } = ev;
  void event;
  if (Object.keys(groups).length === 0) return;
  // Skip the write/broadcast when the snapshot is byte-identical to what's stored.
  const prev = existing.journalStats && existing.journalStats.statistics;
  try {
    if (prev && JSON.stringify(prev) === JSON.stringify(groups)) return;
  } catch { /* fall through and write */ }
  patch.journalStats = { capturedAt: timestamp || null, statistics: groups };
}

// ===== Codex entries (brain trees → per-body flag) =====

// Resolve a CodexEntry's BodyID to a body name via cached body data. The
// per-body flag is keyed "systemName|bodyName" (matching the client), so we need
// the name, not the numeric id.
export function resolveBodyNameById(existing, systemAddress, bodyId) {
  if (typeof bodyId !== 'number') return null;
  const key = String(systemAddress);
  const sc = existing.scoutedSystems && existing.scoutedSystems[key];
  if (sc && Array.isArray(sc.cachedBodies)) {
    const b = sc.cachedBodies.find((x) => x && x.bodyId === bodyId);
    if (b && b.name) return b.name;
  }
  const jc = existing.journalExplorationCache && existing.journalExplorationCache[key];
  if (jc && Array.isArray(jc.scannedBodies)) {
    const b = jc.scannedBodies.find((x) => x && x.bodyId === bodyId);
    if (b && b.bodyName) return b.bodyName;
  }
  return null;
}

// A scanned brain-tree CodexEntry auto-confirms the brain-tree flag on that body.
// All colour variants localise to "<Colour> Brain Tree" (raw Name is the genus
// $Codex_Ent_Seed_Name;). If we can't pin the body (no cached bodies for the
// system), skip rather than flag the whole system. Never downgrades an existing
// flag (manual confirmation stays manual).
/**
 * Surface activity — landings and exobiology. Deliberately OUTSIDE the overlay
 * block: these ledgers must stay current whether or not EDMC/the overlay is
 * connected (the same mistake that left bodyVisits Sync-All-only for months).
 */
function processSurfaceEvents(parsed, existing, deps) {
  if (!deps || !deps.applyStatePatch) return;
  // Learn BodyID → name first; ScanOrganic reports only a numeric body id.
  for (const ev of parsed.approachBodyEvents || []) {
    noteBodyName(ev.SystemAddress, ev.BodyID, ev.Body, ev.StarSystem);
  }
  for (const ev of parsed.scanEvents || []) {
    noteBodyName(ev.SystemAddress, ev.BodyID, ev.BodyName, ev.StarSystem);
  }
  for (const ev of parsed.touchdownEvents || []) {
    try { handleTouchdownVisit(ev, existing, deps); } catch (e) { console.error('[Surface] Touchdown error:', e && e.message); }
  }
  for (const ev of parsed.scanOrganicEvents || []) {
    try { handleScanOrganicLive(ev, existing, deps); } catch (e) { console.error('[Surface] ScanOrganic error:', e && e.message); }
  }
  // F10 screenshots → gallery + sighting auto-attach. Implemented in server.mjs
  // (needs the gallery dir + meta helpers); optional dep so tests/dev don't break.
  for (const ev of parsed.screenshotEvents || []) {
    // `replay`: a catch-up batch is read long after it was written, and the game reuses screenshot file names —
    // the filing step then checks that the file in Pictures dates from this event (1.63.2).
    try { deps.recordGameScreenshot && deps.recordGameScreenshot(ev, { replay: !!parsed.catchUp }); } catch (e) { console.error('[Surface] Screenshot error:', e && e.message); }
  }
}

function processCodexEvents(parsed, existing, patch) {
  const evs = parsed.codexEntryEvents;
  if (!evs || evs.length === 0) return;
  const existingFlags = existing.bodyFlags || {};
  const upserts = {};
  for (const ev of evs) {
    if (!ev || !/brain tree/i.test(ev.Name_Localised || '')) continue;
    const sysName = ev.System;
    if (!sysName) continue;
    const bodyName = resolveBodyNameById(existing, ev.SystemAddress, ev.BodyID);
    if (!bodyName) continue;
    const flagKey = `${sysName}|${bodyName}`;
    const prior = existingFlags[flagKey] || upserts[flagKey] || {};
    if (prior.brainTrees) continue; // already confirmed — leave source as-is
    upserts[flagKey] = { ...prior, brainTrees: { source: 'scanned' } };
  }
  if (Object.keys(upserts).length === 0) return;
  patch.bodyFlags = { __upsert: upserts };
  console.log(`[Codex] Auto-flagged brain trees on ${Object.keys(upserts).length} body(ies)`);
}

// ===== Position =====

function resolveCoords(ev, existing) {
  if (ev.StarPos) return { x: ev.StarPos[0], y: ev.StarPos[1], z: ev.StarPos[2] };
  const sysName = ev.StarSystem || '';
  const known = existing.knownSystems && existing.knownSystems[sysName.toLowerCase()];
  if (known && known.coordinates) return known.coordinates;
  return null;
}

function processPositionEvents(parsed, existing, patch, extraEvents) {
  // The goal list, live: opening the goal panel or docking at a goal market writes CommunityGoal.
  for (const ev of parsed.allEvents || []) if (ev && ev.event === 'CommunityGoal') { try { noteCommunityGoalEvent(ev); } catch { /* best-effort */ } }
  // Populated-systems upkeep from the commander's own journal — the same facts EDDN would relay,
  // available even with the radar off. StarPos rides on FSDJump, Location and CarrierJump.
  for (const ev of [...parsed.fsdJumpEvents, ...parsed.locationEvents, ...parsed.carrierJumpEvents]) {
    if (!ev || !ev.StarSystem || !Array.isArray(ev.StarPos) || !(Number(ev.Population) > 0)) continue;
    try { notePopulatedSystem({ name: ev.StarSystem, id64: ev.SystemAddress, pos: ev.StarPos, population: ev.Population, economy: ev.SystemEconomy_Localised || null, at: ev.timestamp }); } catch { /* best-effort */ }
  }
  const updates = [];
  for (const ev of parsed.fsdJumpEvents) {
    updates.push({ source: 'FSDJump', systemName: ev.StarSystem, systemAddress: ev.SystemAddress, coordinates: resolveCoords(ev, existing), timestamp: ev.timestamp });
  }
  for (const ev of parsed.locationEvents) {
    if (!ev.StarSystem || !ev.SystemAddress) continue;
    updates.push({ source: 'Location', systemName: ev.StarSystem, systemAddress: ev.SystemAddress, coordinates: resolveCoords(ev, existing), timestamp: ev.timestamp });
  }
  for (const ev of parsed.carrierJumpEvents) {
    if (!ev.StarSystem || !ev.SystemAddress) continue;
    updates.push({ source: 'CarrierJump', systemName: ev.StarSystem, systemAddress: ev.SystemAddress, coordinates: resolveCoords(ev, existing), timestamp: ev.timestamp });
  }
  for (const ev of parsed.supercruiseExitEvents) {
    if (!ev.StarSystem || !ev.SystemAddress) continue;
    updates.push({ source: 'SupercruiseExit', systemName: ev.StarSystem, systemAddress: ev.SystemAddress, coordinates: resolveCoords(ev, existing), timestamp: ev.timestamp });
  }
  for (const ev of parsed.dockedEvents) {
    if (!ev.StarSystem || !ev.SystemAddress) continue;
    updates.push({ source: 'Docked', systemName: ev.StarSystem, systemAddress: ev.SystemAddress, coordinates: resolveCoords({ StarSystem: ev.StarSystem }, existing), timestamp: ev.timestamp });
  }
  // FSSDiscoveryScan (honk) — you must be in-system to trigger it, so it's a reliable position signal.
  // The event uses SystemName (vs StarSystem on other events).
  for (const ev of parsed.fssDiscoveryScanEvents || []) {
    if (!ev.SystemName || !ev.SystemAddress) continue;
    updates.push({ source: 'FSSDiscoveryScan', systemName: ev.SystemName, systemAddress: ev.SystemAddress, coordinates: resolveCoords({ StarSystem: ev.SystemName }, existing), timestamp: ev.timestamp });
  }

  if (updates.length === 0) return;
  updates.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const latest = updates[updates.length - 1];
  const current = existing.commanderPosition || {};
  if (current.systemAddress === latest.systemAddress && current.source === latest.source && current.updatedAt === latest.timestamp) return;
  const positionRecord = {
    systemName: latest.systemName,
    systemAddress: latest.systemAddress,
    coordinates: latest.coordinates,
    source: latest.source,
    updatedAt: latest.timestamp,
  };
  patch.commanderPosition = positionRecord;
  extraEvents.push({ type: 'commander_position', position: positionRecord, timestamp: new Date().toISOString() });
}

// ===== Ship + cargo capacity =====

/**
 * ApproachSettlement names a settlement or planetary port by MarketID on the way in — the one journal line that
 * shows an in-game rename without a dock. A known station whose name changed takes the new name, keeps the old one
 * in its history, and its completed project follows (1.60.39). Construction-site names never replace a finished name.
 */
export function processSettlementApproaches(parsed, existing, patch) {
  const events = (parsed && parsed.approachSettlementEvents) || [];
  if (!events.length) return;
  const isPlaceholder = (n) => /\$EXT_PANEL_ColonisationShip|Construction Site/i.test(n || '');
  const stations = (existing && existing.knownStations) || {};
  for (const ev of events) {
    if (ev.MarketID == null || !ev.Name) continue;
    const key = String(ev.MarketID);
    const current = (patch.knownStations && patch.knownStations.__upsert && patch.knownStations.__upsert[key]) || stations[key];
    if (!current) continue;
    const prevName = current.stationName || null;
    const nextName = ev.Name;
    if (!prevName || prevName === nextName || (isPlaceholder(nextName) && !isPlaceholder(prevName))) continue;
    const history = [...(current.nameHistory || [])];
    if (!history.some((h) => h && h.name === prevName)) history.push({ name: prevName, changedAt: ev.timestamp || new Date().toISOString() });
    const upsert = (patch.knownStations && patch.knownStations.__upsert) || {};
    upsert[key] = Object.assign({}, current, { stationName: nextName, nameHistory: history.slice(-10) });
    patch.knownStations = { __upsert: upsert };
    const projects = Array.isArray(existing && existing.projects) ? existing.projects : [];
    const match = projects.find((p) => p && p.status === 'completed' && p.marketId === ev.MarketID && p.completedStationName === prevName);
    if (match && !isPlaceholder(nextName)) {
      const projUpsert = (patch.projects && patch.projects.__upsert) || {};
      projUpsert[match.id] = Object.assign({}, projUpsert[match.id] || match, { completedStationName: nextName, lastUpdatedAt: ev.timestamp || new Date().toISOString() });
      patch.projects = { __idKey: 'id', __upsert: projUpsert };
    }
    console.log(`[Stations] Renamed on approach: ${prevName} → ${nextName} (marketId=${ev.MarketID})`);
  }
}

export function processShipEvents(parsed, existing, patch) {
  const settings = existing.settings || {};
  // Which ship is being flown (1.64.2): the Loadout that follows a swap stands, and a swap seen on its own takes the
  // hold from that ship's own record in the stable. The swap used to be applied last whatever the order, which left
  // the record without a hold until the next Loadout — see currentShipFromBatch.
  const flown = currentShipFromBatch(parsed.loadoutEvents, parsed.shipyardSwapEvents, existing.shipInventory);
  if (flown) patch.currentShip = flown;
  if (parsed.loadoutEvents.length > 0) {
    const latest = parsed.loadoutEvents[parsed.loadoutEvents.length - 1];
    if (latest.CargoCapacity && latest.CargoCapacity > 0 && !settings.cargoCapacityManual) {
      if (latest.CargoCapacity !== settings.cargoCapacity) {
        patch.settings = Object.assign({}, settings, { cargoCapacity: latest.CargoCapacity });
      }
    }
  }

  // Ship stable (1.60.33): every Loadout becomes the ship's record, the fleet list is kept as read, and a
  // launch is remembered against the ship flying at the time — the only way the journal says what a bay holds.
  const inventory = {};
  for (const ev of parsed.loadoutEvents) { const rec = shipRecordFromLoadout(ev); if (rec) inventory[String(rec.shipId)] = rec; }
  if (Object.keys(inventory).length > 0) patch.shipInventory = { __upsert: inventory };
  if (Array.isArray(parsed.storedShipsEvents) && parsed.storedShipsEvents.length > 0) {
    const s = storedShipsFromEvent(parsed.storedShipsEvents[parsed.storedShipsEvents.length - 1]);
    if (s) patch.storedShips = s;
  }
  const launches = [...(parsed.launchSrvEvents || []), ...(parsed.launchFighterEvents || []), ...(parsed.launchVesselEvents || [])]
    .sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
  if (launches.length > 0) {
    const swaps = [...parsed.loadoutEvents, ...parsed.shipyardSwapEvents].filter((e) => e.ShipID != null).sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
    let craft = existing.shipCraft && typeof existing.shipCraft === 'object' && !Array.isArray(existing.shipCraft) ? existing.shipCraft : {};
    const touched = new Set();
    for (const ev of launches) {
      let shipId = existing.currentShip ? existing.currentShip.shipId : null;
      for (const sw of swaps) if (String(sw.timestamp || '') <= String(ev.timestamp || '')) shipId = sw.ShipID;
      if (shipId == null) continue;
      craft = recordCraft(craft, shipId, craftFromLaunch(ev));
      touched.add(String(shipId));
    }
    if (touched.size > 0) { const up = {}; for (const k of touched) up[k] = craft[k]; patch.shipCraft = { __upsert: up }; }
  }
}

// ===== Knowledge base =====

function processKBEvents(parsed, existing, settings, patch) {
  const hasKB =
    parsed.dockedEvents.length > 0 ||
    parsed.locationEvents.length > 0 ||
    parsed.fsdJumpEvents.length > 0 ||
    parsed.fssSignalEvents.length > 0 ||
    parsed.touchdownEvents.length > 0 ||
    parsed.supercruiseEntryEvents.length > 0;
  if (!hasKB) return;

  const kb = extractKnowledgeBaseFromEvents(parsed, {
    myFleetCarrier: settings.myFleetCarrier || '',
    myFleetCarrierMarketId: settings.myFleetCarrierMarketId || null,
    squadronCarrierCallsigns: Array.isArray(settings.squadronCarriers)
      ? settings.squadronCarriers.map((c) => c.callsign).filter(Boolean)
      : [],
  });

  if (kb.systems.length > 0) {
    // Merge with the stored record (1.60.30): a live batch's visit count ADDS to the total, and the fields a
    // jump event does not carry survive — before this every jump reset HIP 47126 to visit 1 until the next Sync All.
    patch.knownSystems = { __upsert: Object.fromEntries(kb.systems.map((s) => { const key = s.systemName.toLowerCase(); return [key, mergeKnownSystem((existing.knownSystems || {})[key], s)]; })) };
    // A manual population is only a figure the commander typed that is newer than the game's own
    // reading. A fresher jump/login reading deletes it (1.60.25) — d9-52 wore a September 155M through
    // three weeks of jumping in and out. The watcher's patch path is trusted to remove.
    const overrides = existing.populationOverrides || {};
    const overtaken = kb.systems
      .filter((sys) => sys.population > 0 && sys.lastSeen)
      .map((sys) => sys.systemName.toLowerCase())
      .filter((key) => overrides[key] && (!overrides[key].updatedAt || kb.systems.find((sys) => sys.systemName.toLowerCase() === key).lastSeen >= overrides[key].updatedAt));
    if (overtaken.length > 0) {
      patch.populationOverrides = { __remove: overtaken };
      console.log(`[Population] Cleared manual population for ${overtaken.join(', ')} — the journal is newer`);
    }
    // "A facility's population never goes down" (1.60.26): every colony reading raises the floors.
    const floorUpserts = {};
    for (const sys of kb.systems) {
      if (!(sys.population > 0)) continue;
      try { const up = raiseColonyFloors(existing, sys.systemName, sys.population); if (up) Object.assign(floorUpserts, up.__upsert); } catch (e) { console.error('[Population] floor error:', e && e.message); }
    }
    if (Object.keys(floorUpserts).length) patch.facilityPopulationFloor = { __upsert: Object.assign({}, (patch.facilityPopulationFloor || {}).__upsert || {}, floorUpserts) };
  }
  if (kb.stations.length > 0) {
    // CRITICAL: the KB extractor doesn't populate dossier fields (firstDocked,
    // lastDocked, dockedCount, factionHistory, stateHistory, influenceHistory).
    // A bare __upsert here replaces the existing entry and WIPES that history.
    // Merge each kb.station onto the existing entry so dossier fields survive.
    // Any kb fields (name/type/faction/etc.) overwrite existing — only dossier
    // fields are preserved.
    const existingStations = (patch.knownStations && patch.knownStations.__upsert) || {};
    const prior = existing.knownStations || {};
    const upsert = Object.assign({}, existingStations);
    for (const s of kb.stations) {
      const key = String(s.marketId);
      const priorEntry = prior[key];
      if (priorEntry) {
        upsert[key] = Object.assign({}, priorEntry, s, {
          // Preserve dossier explicitly (they'd be undefined on kb entry, but
          // Object.assign would keep priorEntry's values anyway — belt + braces)
          firstDocked: priorEntry.firstDocked,
          lastDocked: priorEntry.lastDocked,
          dockedCount: priorEntry.dockedCount,
          factionHistory: priorEntry.factionHistory,
          stateHistory: priorEntry.stateHistory,
          influenceHistory: priorEntry.influenceHistory,
          // Preserve prior name if the incoming one is a construction placeholder
          stationName: (s.stationName && !/\$EXT_PANEL_ColonisationShip|Construction Site/i.test(s.stationName))
            ? s.stationName
            : (priorEntry.stationName || s.stationName),
          // Preserve user-set body / bodyType / stationType across live journal
          // events. Same rationale as the v1.4.4 sync-all fix: Object.assign with
          // undefined-valued props from the kb extractor would overwrite the
          // user's manual setting otherwise. User edits always win.
          // (Without this, a single Docked event after the user sets a body
          // wipes the body silently because journal Body fields can be missing
          // or differ from the body the user actually wants tracked.)
          body: (priorEntry.body) || s.body,
          bodyType: (priorEntry.bodyType) || s.bodyType,
          // …except that a construction-depot type yields to a live non-depot type: the depot became
          // the station (Core Boson Complex docked as CraterPort and stayed a depot, 1.60.29).
          stationType: (priorEntry.stationType && !(/ConstructionDepot/i.test(priorEntry.stationType) && s.stationType && !/ConstructionDepot/i.test(s.stationType)))
            ? priorEntry.stationType
            : (s.stationType || priorEntry.stationType),
        });
      } else {
        upsert[key] = s;
      }
    }
    patch.knownStations = { __upsert: upsert };
  }
  if (Object.keys(kb.systemAddressMap).length > 0) {
    patch.systemAddressMap = { __upsert: kb.systemAddressMap };
  }
  if (kb.fleetCarriers.length > 0) {
    patch.fleetCarriers = {
      __idKey: 'callsign',
      __upsert: Object.fromEntries(kb.fleetCarriers.map((fc) => [fc.callsign, fc])),
    };
  }
  if (kb.bodyVisits.length > 0) {
    patch.bodyVisits = { __upsert: Object.fromEntries(kb.bodyVisits.map((b) => [`${b.systemAddress}|${b.bodyName}`, b])) };
  }
  // fssSignals intentionally skipped here — Sync All rebuilds the authoritative
  // set; incremental appending without a canonical id explodes the array.
}

// ===== System claims (live) =====
// ColonisationSystemClaim was parsed and then DROPPED live — claimed systems only reached the
// colonized list via the browser's Sync All pass (same gap as depot auto-create). A claim is the
// FIRST moment of a colonization effort; the app must see it the moment it happens.
function processSystemClaims(parsed, existing, patch) {
  const claims = (parsed && parsed.systemClaimEvents) || [];
  if (!claims.length) return;
  const have = new Set((Array.isArray(existing.manualColonizedSystems) ? existing.manualColonizedSystems : []).map((s) => String(s).toLowerCase()));
  const projSys = new Set((Array.isArray(existing.projects) ? existing.projects : []).map((p) => p && String(p.systemName || '').toLowerCase()).filter(Boolean));
  const add = [];
  for (const ev of claims) {
    const nm = ev && ev.StarSystem;
    if (!nm) continue;
    const low = String(nm).toLowerCase();
    if (have.has(low) || projSys.has(low)) continue; // already colonized-listed or has a project
    have.add(low);
    add.push(nm);
  }
  if (add.length) {
    patch.manualColonizedSystems = { __add: add };
    console.log(`[Claim] AUTO-ADDED claimed system(s) to the colonized list: ${add.join(', ')}`);
  }
}

// ===== Depot progression (active project commodities + auto-complete) =====

export function processDepotEvents(parsed, existing, patch) {
  if (parsed.depotEvents.length === 0) return;
  const projects = Array.isArray(existing.projects) ? existing.projects : [];

  const touched = [];
  const skipped = [];
  const createdIds = new Set(); // marketIds auto-created THIS tick (depot events repeat every ~15s while docked)
  for (const depot of parsed.depotEvents) {
    const project = projects.find((p) => p.marketId === depot.MarketID)
      || touched.find((p) => p.marketId === depot.MarketID); // just created this tick — treat later events as updates
    if (!project) {
      // LIVE AUTO-CREATE — a depot event for a marketId we don't know is a construction site the
      // commander just placed/docked at. Historically projects were only created by the browser's
      // Sync All pass, so brand-new sites were invisible until the next manual sync ("I docked at
      // one of them and the app doesn't see it"). Mirror the client's creation shape; respect
      // dismissed depots; never create already-finished/failed ones.
      const dismissed = Array.isArray(existing.dismissedMarketIds) ? existing.dismissedMarketIds : [];
      if (dismissed.includes(depot.MarketID)) { skipped.push(`marketId=${depot.MarketID} (dismissed)`); continue; }
      if (depot.ConstructionComplete || depot.ConstructionFailed) { skipped.push(`marketId=${depot.MarketID} (already ${depot.ConstructionFailed ? 'failed' : 'complete'})`); continue; }
      if (createdIds.has(depot.MarketID)) continue;
      // Station identity: the Docked event in this batch, the persisted current dock, or the station
      // dossier. The watcher skips history on boot, so any one of the three may be all we have.
      const ident = depotIdentity(depot.MarketID, { dockedEvents: parsed.dockedEvents, currentDock: existing.currentDock, knownStations: existing.knownStations });
      const { stationName, systemName, systemAddress, stationType } = ident;
      const nowIso = new Date().toISOString();
      const fresh = {
        id: randomUUID(),
        name: depotProjectName(ident, depot.MarketID),
        systemName, systemAddress, stationType, stationName,
        marketId: depot.MarketID,
        commodities: (depot.ResourcesRequired || []).map(resourceToCommodity),
        status: 'active', notes: '',
        createdAt: nowIso, lastUpdatedAt: nowIso,
      };
      createdIds.add(depot.MarketID);
      touched.push(fresh);
      console.log(`[Depot] AUTO-CREATED project for new construction site: ${fresh.name} (marketId=${depot.MarketID}, ${fresh.commodities.length} commodities)`);
      continue;
    }
    if (project.status !== 'active') {
      skipped.push(`marketId=${depot.MarketID} project=${project.id} status=${project.status}`);
      continue;
    }

    const commodities = (depot.ResourcesRequired || []).map(resourceToCommodity);
    const next = Object.assign({}, project, { commodities, lastUpdatedAt: new Date().toISOString() });

    // Heal a project created without its identity ("Depot 4389829123 ()", Kewell Range 2026-09-14), or
    // still wearing the placeholder name after another path filled the identity in ("Depot 3964283138",
    // Plait Reach 2026-10-07): field-level, from whatever has seen the depot since.
    {
      const ident = depotIdentity(depot.MarketID, { dockedEvents: parsed.dockedEvents, currentDock: existing.currentDock, knownStations: existing.knownStations });
      const heal = healDepotProject(project, ident, depot.MarketID);
      if (heal) {
        Object.assign(next, heal);
        console.log(`[Depot] Healed project identity: ${next.name} (marketId=${depot.MarketID})`);
      }
    }

    // Follow a rename while the site is still under construction (Espinoza Obligation → Core Boson
    // Complex Cbc, 2026-09-22, same market id): the station name, and the display name only while it
    // is still the auto-built one — a typed name stays. Sync All's project pass mirrors this.
    if (project.systemName && project.stationName) {
      const ident = depotIdentity(depot.MarketID, { dockedEvents: parsed.dockedEvents, currentDock: existing.currentDock, knownStations: existing.knownStations });
      const rename = depotRename(project, ident, depot.MarketID);
      if (rename) {
        Object.assign(next, rename);
        console.log(`[Depot] Followed rename: ${project.stationName} → ${rename.stationName} (marketId=${depot.MarketID})`);
      }
    }

    if (depot.ConstructionComplete) {
      next.status = 'completed';
      next.completedAt = depot.timestamp || new Date().toISOString();
      const resolved = existing.knownStations && existing.knownStations[depot.MarketID];
      if (resolved && !isConstructionStationName(resolved.stationName)
          && !isColonisationShip(resolved.stationName, resolved.stationType)) {
        next.completedStationName = resolved.stationName;
        next.completedStationType = resolved.stationType || project.stationType || 'Outpost';
      } else if (!next.completedStationName) {
        // Nothing has docked at the finished site — an installation never takes a dock — so the name is
        // the construction site's own, prefix shed: "Orbital Construction Site: Plait Reach" → "Plait Reach" (1.60.30).
        const fromSite = finishedNameFromSite(next.stationName || project.stationName);
        if (fromSite) next.completedStationName = fromSite;
      }
      // Mirror of the client's manual-complete: if the project already carries a real completed
      // name (user typed it) but the knownStations record is still the construction-era identity,
      // update name+type FIELD-LEVEL (spread preserves dock history / faction histories).
      const ks = existing.knownStations && existing.knownStations[depot.MarketID];
      if (ks && next.completedStationName
          && (isConstructionStationName(ks.stationName) || /ConstructionDepot/i.test(ks.stationType || ''))) {
        if (!patch.knownStations) patch.knownStations = { __upsert: {} };
        patch.knownStations.__upsert[depot.MarketID] = {
          ...ks,
          stationName: next.completedStationName,
          stationType: next.completedStationType || ks.stationType,
        };
      }
    }
    touched.push(next);
  }

  if (touched.length > 0) {
    console.log(`[Depot] Updated ${touched.length} project(s) from journal: ${touched.map((p) => `${p.id}(${p.commodities.length}commodities)`).join(', ')}`);
  }
  if (skipped.length > 0) {
    console.log(`[Depot] Skipped ${skipped.length}: ${skipped.join('; ')}`);
  }

  if (touched.length === 0) return;
  patch.projects = {
    __idKey: 'id',
    __upsert: Object.fromEntries(touched.map((p) => [p.id, p])),
  };
}

// ===== Carrier-cargo backfill — fix broken $xxx_name; commodity IDs =====
//
// Server-side commodity dictionary was missing 27 entries until 2026-04-27, which
// meant any FC items captured during that window stored the raw journal name
// ($emergencypowercells_name;) as the commodityId instead of the canonical id
// (emergencypowercells). Project tracker matches by canonical id so those items
// appeared as "need to buy" even though the FC had stock.
//
// This walks every carrierCargo entry on each pollCompanionFiles tick (cheap —
// ~10 carriers × ~30 items each) and rewrites broken IDs using the now-complete
// dictionary. Idempotent: items already on canonical IDs pass through unchanged.

// The game's raw token for a commodity, e.g. '$emergencypowercells_name;'. Never a stored id since 1.64.1.
const RAW_COMMODITY_TOKEN = /^\$[a-z0-9_]+_name;$/i;

export function backfillCarrierCargoIds(carrierCargo) {
  const upserts = {};
  let itemsFixed = 0;
  for (const callsign of Object.keys(carrierCargo || {})) {
    const entry = carrierCargo[callsign];
    if (!entry || !Array.isArray(entry.items)) continue;
    let changed = false;
    const items = entry.items.map((it) => {
      const id = String((it && it.commodityId) || '');
      if (!RAW_COMMODITY_TOKEN.test(id)) return it;
      const def = findCommodityByJournalName(id);
      changed = true;
      itemsFixed++;
      // The dictionary's id and name when it carries the commodity; the bare symbol otherwise (1.64.1) — the id
      // a project line for an unlisted commodity is stored under.
      return def ? { ...it, commodityId: def.id, name: def.name } : { ...it, commodityId: bareCommoditySymbol(id) };
    });
    if (changed) {
      upserts[callsign] = { ...entry, items };
    }
  }
  return { changed: Object.keys(upserts).length > 0, upserts, itemsFixed };
}

// ===== Session-snapshot backfill — raw game symbols → dictionary ids =====
//
// Hauling session snapshots taken before 1.60.15 keyed four goods by the game's raw symbol
// (heliostaticfurnaces, hazardousenvironmentsuits, terrainenrichmentsystems, mutomimager) because
// the dictionary carried made-up journal names for them, so a session's delta for those never
// matched a project need. Idempotent: a snapshot already on dictionary ids is untouched.

function backfillSessionSnapshotKeys(sessions) {
  const upserts = {};
  for (const s of sessions) {
    if (!s || !s.id) continue;
    const start = canonicaliseCommodityKeys(s.startSnapshot);
    const end = canonicaliseCommodityKeys(s.endSnapshot);
    if (start === s.startSnapshot && end === s.endSnapshot) continue;
    upserts[s.id] = { ...s, startSnapshot: start, endSnapshot: end };
  }
  return { changed: Object.keys(upserts).length > 0, upserts };
}

// ===== Market-snapshot backfill — one id per commodity =====
//
// Until 1.64.1 a market read stored a commodity the dictionary lacks under the game's raw token
// ("$beer_name;") while a construction depot stored the same commodity as "beer", so a project line never
// met the markets that sell it: no source on the project page, nothing on the Sources page, never offered by
// Buy Here. Every reader now stores the bare symbol; this moves the rows already on file — to the
// dictionary's id when the dictionary carries the commodity, to the bare symbol otherwise. The row itself
// (name, prices, stock, demand) is untouched. Idempotent: a snapshot with no raw token is not rewritten.

export function backfillSnapshotCommodityIds(snapshots) {
  const upserts = {};
  let rows = 0;
  for (const [key, s] of Object.entries(snapshots || {})) {
    if (!s || !Array.isArray(s.commodities)) continue;
    let changed = false;
    const commodities = s.commodities.map((c) => {
      const id = String((c && c.commodityId) || '');
      if (!RAW_COMMODITY_TOKEN.test(id)) return c;
      const def = findCommodityByJournalName(id) || findCommodityByDisplayName(c.name);
      changed = true;
      rows += 1;
      return { ...c, commodityId: def ? def.id : bareCommoditySymbol(id) };
    });
    if (changed) upserts[key] = { ...s, commodities };
  }
  return { changed: rows > 0, upserts, rows };
}

/**
 * The same move, once at start-up. The companion pass only runs when the game rewrites its cargo or market
 * file, and the project page is often opened before either changes: without this the rows on file would keep
 * their raw ids, and a build its missing sources, until then. Returns the number of rows moved.
 */
export function backfillSnapshotIdsAtStart(deps) {
  const existing = (deps && deps.readState && deps.readState()) || {};
  const fix = backfillSnapshotCommodityIds(existing.marketSnapshots || {});
  if (!fix.changed) return 0;
  deps.applyStatePatch({ marketSnapshots: { __upsert: fix.upserts } });
  console.log(`[Snapshots] Backfill moved ${fix.rows} commodity row(s) in ${Object.keys(fix.upserts).length} snapshot(s) off the raw "$..._name;" id`);
  return fix.rows;
}

// ===== Market-snapshot backfill — pad size and planetary from the stored station type =====
//
// Live snapshots written before 1.60.18 carry hasLargePads:false and isPlanetary:false hard-coded
// while storing the station type that says otherwise. Idempotent: a snapshot that already agrees
// with its type is untouched; one with no type on file is left alone.

function backfillSnapshotPads(snapshots) {
  const upserts = {};
  for (const [key, s] of Object.entries(snapshots || {})) {
    if (!s || !s.stationType) continue;
    const large = inferHasLargePads(s.stationType), planetary = PLANETARY_STATION_TYPES.has(s.stationType);
    if (s.hasLargePads === large && s.isPlanetary === planetary) continue;
    upserts[key] = { ...s, hasLargePads: large, isPlanetary: planetary };
  }
  return { changed: Object.keys(upserts).length > 0, upserts };
}

// ===== Project-commodity backfill — fix depot-vs-market commodity-ID drift =====
//
// Elite reports a few goods by a different internal symbol in the construction
// depot than in the commodity market (Land Enrichment Systems = terrainenrichment-
// systems in the depot vs landenrichmentsystems in the market; H.E. Suits =
// hazardousenvironmentsuits vs hesuits; Microbial Furnaces = heliostaticfurnaces
// vs microbialfurnaces). Project requirements parsed from the depot stored the
// depot symbol, which never matched carrier/ship stock — so the Projects tab's
// "need to buy" ignored a full hold. The resolver now falls back to the display
// name for NEW depot syncs; this backfill repairs already-stored projects by the
// same route (and cleans up old vowel-mangled slugs). Idempotent: a commodity
// already on its canonical ID passes through unchanged.
function backfillProjectCommodityIds(projects) {
  const upserts = {};
  let fixed = 0;
  for (const p of projects) {
    if (!p || !Array.isArray(p.commodities)) continue;
    let changed = false;
    const commodities = p.commodities.map((c) => {
      const def = findCommodityByDisplayName(c.name);
      if (!def || def.id === c.commodityId) return c; // unknown name or already canonical
      changed = true;
      fixed++;
      return { ...c, commodityId: def.id };
    });
    if (changed) upserts[p.id] = { ...p, commodities };
  }
  return { changed: Object.keys(upserts).length > 0, upserts, fixed };
}

// ===== Companion feed SSE + state writes (non-overlay) =====

function processCompanionFeedEvents(parsed, existing, settings, patch, extraEvents, deps) {
  // FSD jump broadcast (separate from the `commander_position` event which has
  // different payload shape — the Companion feed listens for `fsd_jump` for the
  // "Jumped to X" list item).
  for (const ev of parsed.fsdJumpEvents) {
    extraEvents.push({
      type: 'fsd_jump',
      system: ev.StarSystem,
      systemAddress: ev.SystemAddress,
      population: ev.Population,
      starPos: ev.StarPos,
      timestamp: new Date().toISOString(),
    });
  }

  // Carrier jump (completed) — same event shape, plus clear any pending countdown
  for (const ev of parsed.carrierJumpEvents) {
    if (!ev.StarSystem) continue;
    extraEvents.push({
      type: 'fsd_jump',
      system: ev.StarSystem,
      systemAddress: ev.SystemAddress,
      population: 0,
      timestamp: new Date().toISOString(),
    });
    patch.carrierJumpCountdown = null;
  }

  // CarrierJumpRequest — start countdown
  for (const ev of parsed.carrierJumpRequestEvents) {
    patch.carrierJumpCountdown = {
      destination: ev.SystemName,
      departureTime: ev.DepartureTime,
      systemAddress: ev.SystemAddress,
    };
    extraEvents.push({
      type: 'fc_jump_scheduled',
      destination: ev.SystemName,
      departureTime: ev.DepartureTime,
      timestamp: new Date().toISOString(),
    });
  }

  // CarrierJumpCancelled — clear countdown
  if (parsed.carrierJumpCancelledEvents.length > 0) {
    patch.carrierJumpCountdown = null;
    extraEvents.push({ type: 'fc_jump_cancelled', timestamp: new Date().toISOString() });
  }

  // CarrierStats — FC space usage
  for (const ev of parsed.carrierStatsEvents) {
    if (!ev.Callsign) continue;
    const usage = ev.SpaceUsage;
    if (!usage || typeof usage.FreeSpace !== 'number') continue;
    // Anchor the cargo TRACKER's reading at snapshot time. Live free space is then
    // freeSpace − (trackerNow − trackerAtStats): only the DELTA since this snapshot matters, so
    // the tracker's absolute error (items it never saw) cancels instead of inflating free space.
    const ccEntry = (patch.carrierCargo && patch.carrierCargo.__upsert && patch.carrierCargo.__upsert[ev.Callsign])
      || ((existing.carrierCargo || {})[ev.Callsign]);
    const trackerCargoAtStats = ccEntry && Array.isArray(ccEntry.items)
      ? ccEntry.items.reduce((t, i) => t + (i && i.count > 0 ? i.count : 0), 0)
      : null;
    const entry = {
      totalCapacity: usage.TotalCapacity,
      cargo: usage.Cargo,
      freeSpace: usage.FreeSpace,
      trackerCargoAtStats,
      fuelLevel: typeof ev.FuelLevel === 'number' ? ev.FuelLevel : null,
      name: ev.Name || '',
      updatedAt: new Date().toISOString(),
    };
    // fleetCarrierSpaceUsage is a map keyed by callsign (merge strategy: 'map')
    if (!patch.fleetCarrierSpaceUsage) patch.fleetCarrierSpaceUsage = { __upsert: {} };
    patch.fleetCarrierSpaceUsage.__upsert[ev.Callsign] = entry;
    extraEvents.push({
      type: 'fc_space_update',
      callsign: ev.Callsign,
      totalCapacity: usage.TotalCapacity,
      cargo: usage.Cargo,
      freeSpace: usage.FreeSpace,
      timestamp: new Date().toISOString(),
    });
  }

  // ColonisationContribution — broadcast progress for Companion feed
  for (const ev of parsed.contributionEvents) {
    const contributions = ev.Contributions || [];
    const legacyItems = ev.Commodities || [];
    const items = contributions.length > 0
      ? contributions.map((c) => ({ name: c.Name_Localised || c.Name, count: c.Amount }))
      : legacyItems.map((c) => ({ name: c.Name_Localised || c.Name, count: c.Count }));
    const summary = items.map((c) => `${c.name} x${c.count}`).join(', ');
    const totalCount = items.reduce((sum, c) => sum + c.count, 0);
    extraEvents.push({
      type: 'contribution',
      commodity: summary || 'commodities',
      amount: totalCount || ev.Contribution || 0,
      system: ev.StarSystem,
      timestamp: new Date().toISOString(),
    });
  }

  // SupercruiseDestinationDrop — companion "arrived at X" note
  for (const ev of parsed.supercruiseDestDropEvents) {
    extraEvents.push({
      type: 'sc_drop',
      station: ev.Type_Localised || ev.Type,
      marketId: ev.MarketID,
      timestamp: new Date().toISOString(),
    });
  }

  // SupercruiseExit — set currentBody (for System View "you are here"), broadcast
  for (const ev of parsed.supercruiseExitEvents) {
    if (!ev.SystemAddress) continue;
    let bodyName = ev.Body;
    let bodyId = ev.BodyID;
    if (ev.BodyType === 'Station') {
      // Resolve station → its orbit body for System View marker positioning
      const stations = existing.knownStations || {};
      const match = Object.values(stations).find(
        (s) => s && s.stationName === ev.Body && s.systemAddress === ev.SystemAddress,
      );
      if (match && match.body) {
        bodyName = match.body;
        bodyId = -1;
      }
    }
    patch.currentBody = {
      systemAddress: ev.SystemAddress,
      bodyId,
      bodyName,
      bodyType: ev.BodyType,
      at: ev.timestamp,
    };
    extraEvents.push({
      type: 'supercruise_exit',
      system: ev.StarSystem,
      systemAddress: ev.SystemAddress,
      body: ev.Body,
      bodyResolved: bodyName,
      bodyId,
      bodyType: ev.BodyType,
      timestamp: new Date().toISOString(),
    });
  }

  // SupercruiseEntry / Undocked / FSDJump — clear currentBody
  if (parsed.supercruiseEntryEvents.length > 0 || parsed.undockedEvents.length > 0 || parsed.fsdJumpEvents.length > 0) {
    // Only emit the clear if we have one to clear. Avoid noisy writes.
    if (existing.currentBody && patch.currentBody === undefined) {
      patch.currentBody = null;
    } else if (patch.currentBody !== undefined && parsed.fsdJumpEvents.length > 0) {
      // FSDJump during the same tick — clear regardless of anything we just set
      patch.currentBody = null;
    }
  }

  // Undocked / FSDJump / CarrierJump — clear currentDock. SupercruiseEntry
  // alone does NOT clear it (you can supercruise away from a station you're
  // docked at? — actually you can't, but be conservative and only clear on
  // explicit undock or system change). Only emit the clear if currentDock
  // is currently set, to avoid noisy writes.
  if (parsed.undockedEvents.length > 0 || parsed.fsdJumpEvents.length > 0 || parsed.carrierJumpEvents.length > 0) {
    if (existing.currentDock && patch.currentDock === undefined) {
      patch.currentDock = null;
    }
  }

  // Scan events — Companion highlights (rings, atmosphere) + first-footfall ops
  for (const ev of parsed.scanEvents) {
    if (ev.Landable && (ev.Atmosphere || (ev.Rings && ev.Rings.length))) {
      extraEvents.push({
        type: 'scan_highlight',
        body: ev.BodyName,
        hasRings: !!(ev.Rings && ev.Rings.length),
        atmosphere: ev.Atmosphere || '',
        timestamp: new Date().toISOString(),
      });
    }
    if (ev.Landable && ev.WasDiscovered === true && ev.WasFootfalled === false && ev.DistanceFromArrivalLS != null && ev.DistanceFromArrivalLS < 60000) {
      const distLabel = ev.DistanceFromArrivalLS < 10
        ? `${ev.DistanceFromArrivalLS.toFixed(1)} Ls`
        : `${Math.round(ev.DistanceFromArrivalLS).toLocaleString()} Ls`;
      extraEvents.push({
        type: 'first_footfall',
        body: ev.BodyName,
        distance: distLabel,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // FSSAllBodiesFound — Companion "system complete" note
  for (const ev of parsed.fssAllBodiesFoundEvents) {
    extraEvents.push({
      type: 'fss_complete',
      system: ev.SystemName,
      bodyCount: ev.Count,
      timestamp: new Date().toISOString(),
    });
  }

  // NavRouteClear
  if (parsed.navRouteClearEvents.length > 0) {
    extraEvents.push({ type: 'nav_route_cleared', timestamp: new Date().toISOString() });
  }
}

// ===== System factions (1.60.24) — the panel every jump carries, kept with history =====
function processFactionEvents(parsed, existing, patch) {
  const events = [...(parsed.fsdJumpEvents || []), ...(parsed.locationEvents || []), ...(parsed.carrierJumpEvents || [])]
    .filter((ev) => ev && Array.isArray(ev.Factions) && ev.Factions.length > 0)
    .sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
  if (events.length === 0) return;
  const upsert = {};
  for (const ev of events) {
    const snap = factionSnapshotFromEvent(ev);
    if (!snap) continue;
    const key = snap.systemName.toLowerCase();
    const base = upsert[key] || (existing.systemFactions || {})[key] || null;
    const merged = mergeSystemFactions(base, snap);
    if (merged && merged !== base) upsert[key] = merged;
  }
  if (Object.keys(upsert).length === 0) return;
  const current = (patch.systemFactions && patch.systemFactions.__upsert) || {};
  patch.systemFactions = { __upsert: Object.assign({}, current, upsert) };
}

// ===== Dock events (Docked / DockingGranted) — dossier tracking + welcome overlay =====

function processDockEvents(parsed, existing, patch, extraEvents, deps) {
  // DockingGranted → welcome overlay BEFORE Docked (fires at approach)
  for (const ev of parsed.dockingGrantedEvents) {
    if (!ev.MarketID) continue;
    if (isEphemeralStation(ev.StationName, ev.StationType, ev.MarketID)) continue;
    handleDockingGranted(ev, existing, extraEvents, deps);
  }

  // Docked — update commanderPosition already handled in processPositionEvents.
  // Here we persist the dock to the dossier (recordStationDock equivalent),
  // broadcast a `docked` Companion event.
  for (const ev of parsed.dockedEvents) {
    // Register Fleet Carriers in the runtime FC registry so isFleetCarrier()
    // can identify them by MarketID without the broken 3.7B threshold guess.
    // StationType from Docked is authoritative.
    if (ev.StationType === 'FleetCarrier' && typeof ev.MarketID === 'number') {
      registerFcMarketId(ev.MarketID);
    }
    extraEvents.push({
      type: 'docked',
      station: ev.StationName,
      system: ev.StarSystem,
      stationType: ev.StationType,
      marketId: ev.MarketID,
      timestamp: new Date().toISOString(),
    });
    // Persist current dock state. Replaces the unreliable module-level
    // lastDocked* variables in overlayService that only fire when CompanionPage
    // is mounted. Now any consumer can read state.currentDock and it'll be
    // accurate regardless of which page is active.
    if (typeof ev.MarketID === 'number' && ev.StationName) {
      patch.currentDock = {
        marketId: ev.MarketID,
        stationName: ev.StationName,
        systemName: ev.StarSystem || '',
        dockedAt: ev.timestamp || new Date().toISOString(),
      };
    }
    // Count docks by MarketID across the full lifecycle — construction-site
    // and colonisation-ship phases accumulate against the eventual station's
    // MarketID. Only skip permanent ephemerals (FCs, Trailblazer NPCs).
    if (!isPermanentlyEphemeral(ev.StationName, ev.StationType, ev.MarketID)) {
      const dockSysKey = String(ev.StarSystem || '').toLowerCase();
      const systemPopulationNow = effectiveSystemPopulation((existing.knownSystems || {})[dockSysKey], (existing.populationOverrides || {})[dockSysKey]);
      applyDockToStationPatch(patch, existing, ev.MarketID, {
        stationName: ev.StationName,
        stationType: ev.StationType,
        systemPopulation: systemPopulationNow,
        systemName: ev.StarSystem,
        systemAddress: ev.SystemAddress,
        timestamp: ev.timestamp,
        faction: ev.StationFaction && ev.StationFaction.Name,
        factionState: ev.StationFaction && ev.StationFaction.FactionState,
        services: Array.isArray(ev.StationServices) ? ev.StationServices.slice() : null,
        economies: Array.isArray(ev.StationEconomies) ? ev.StationEconomies.map((e) => ({
          name: e.Name_Localised || e.Name || '',
          proportion: typeof e.Proportion === 'number' ? e.Proportion : 0,
        })) : null,
        primaryEconomy: ev.StationEconomy_Localised || null,
        government: ev.StationGovernment_Localised || null,
        allegiance: ev.StationAllegiance || null,
      });
      // Bottom-stack overlay banner (services / economy / established-by-you)
      // fires AFTER welcome (DockingGranted) so we have ev.StationServices etc.
      try { renderDockInfoBanner(ev, existing, deps); } catch (e) { console.error('[Overlay] DockInfoBanner error:', e && e.message); }
      // Slot 9 refreshed with the live Docked event (system and address on the event itself).
      renderDockPopulationLine(ev, existing, deps, { y: Y_DOCK_POP, ttl: DOCK_POP_TTL })
        .catch((e) => console.error('[Overlay] DockPopulation error:', e && e.message));
      // Slot 10 from the record as it stood before this dock; the patch below stores today's figure for next time.
      try { renderDockPopulationTrendLine((existing.knownStations || {})[ev.MarketID], existing, deps, { y: Y_DOCK_TREND, ttl: DOCK_POP_TTL }); } catch (e) { console.error('[Overlay] DockPopulationTrend error:', e && e.message); }
      try { renderDockFactionLine(ev.StationFaction && ev.StationFaction.Name, ev.StarSystem, existing, deps, { y: Y_DOCK_FACTION, ttl: DOCK_POP_TTL }); } catch (e) { console.error('[Overlay] DockFaction error:', e && e.message); }
    }
  }
}

// ===== Dock info banner (services / economy / established-by-you) =====
//
// Fires on Docked, BELOW the DockingGranted welcome stack. Welcome owns slots 0-5
// at Y_DOCK..Y_DOCK+5*LINE_HEIGHT; this banner uses slots 6/7/8.
// Three lines, all conditional:
//   slot 6: Economy — "🏭 High Tech / Tourism (mixed)"
//   slot 7: Services — "🗺 Cartographics · 💸 Factors · 🔧 Tech Broker · ⚫ Black Market"
//   slot 8: Established — "🛠 You established this on 2026-03-15 (42 days ago)"

const NOTEWORTHY_SERVICES = [
  // Order = display order. Values that are ubiquitous (dock, refuel, commodities,
  // contacts, repair, missions, outfitting, shipyard, engineer, registeringcolonisation,
  // stationoperations, flightcontroller, crewlounge, socialspace, etc.) are NOT here.
  // Search & Rescue dropped per user — not used. Colonisation contact dropped — too common.
  // Vista Genomics dropped — most major stations have it, not a useful guide.
  { key: 'exploration',      label: '🗺 Cartographics' },
  { key: 'facilitator',      label: '💸 Factors' },
  { key: 'techBroker',       label: '🔧 Tech Broker' },
  { key: 'materialtrader',   label: '🧪 Material Trader' }, // type filled in dynamically from economy
  { key: 'blackmarket',      label: '⚫ Black Market' },
];

// Heuristic: ED's Material Trader specialisation is keyed off the system's primary economy.
// Mapping per the community-documented ruleset (approximate — FDev occasionally tweaks).
function materialTraderType(primaryEconomy) {
  const e = (primaryEconomy || '').toLowerCase();
  if (e === 'industrial') return 'Manufactured';
  if (e === 'extraction' || e === 'refinery') return 'Raw';
  if (e === 'high tech' || e === 'military') return 'Encoded';
  return null; // unknown — fall back to generic label
}

const ECONOMY_EMOJI = {
  'Agriculture': '🌾',
  'Extraction':  '⛏',
  'Industrial':  '🏭',
  'High Tech':   '💻',
  'Refinery':    '🔥',
  'Service':     '🛠',
  'Tourism':     '🎢',
  'Military':    '⚔',
  'Colony':      '🏗',
  'Terraforming':'🌍',
  'Damaged':     '🛡',
  'Rescue':      '🆘',
  'Repair':      '🔧',
  'Prison':      '⛓',
  'Private Enterprise': '', // FC — skip below
};

/**
 * DockingGranted variant — uses cached dossier data (services/economies persisted
 * from previous Docked visit) since DockingGranted itself only carries name/type/marketId.
 * First-visit stations have nothing to show here; the Docked-time refresh fills it in.
 */
function renderDockInfoBannerFromDossier(station, ev, existing, deps) {
  if (!deps.sendOverlay) return;
  const settings = (existing && existing.settings) || {};
  if (settings.overlayEnabled === false) return;
  if (!station) return; // first visit — wait for Docked

  const LINE_HEIGHT = 26;
  const slotY = (i) => Y_DOCK + i * LINE_HEIGHT;
  const TTL = 12;

  // Reconstruct ev-shape data from dossier so existing format helpers work
  const cachedEcons = Array.isArray(station.economies)
    ? station.economies.map((e) => ({ Name_Localised: e.name, Proportion: e.proportion }))
    : [];
  const econLine = formatEconomyLine(station.primaryEconomy || (cachedEcons[0] && cachedEcons[0].Name_Localised) || null, cachedEcons);
  const services = Array.isArray(station.services) ? station.services : [];
  const serviceLine = formatServicesLine(services, station.primaryEconomy);
  const establishedLine = formatEstablishedLine({ MarketID: ev.MarketID, StationName: ev.StationName }, existing);

  if (econLine) {
    deps.sendOverlay({ id: 'edcolony_dock_econ', text: econLine, color: '#fbbf24', x: X_LEFT, y: slotY(6), ttl: TTL });
  } else {
    deps.sendOverlay({ id: 'edcolony_dock_econ', text: '', color: '#ffffff', x: X_LEFT, y: slotY(6), ttl: 1 });
  }
  if (serviceLine) {
    deps.sendOverlay({ id: 'edcolony_dock_svc', text: serviceLine, color: '#7fd7ff', x: X_LEFT, y: slotY(7), ttl: TTL });
  } else {
    deps.sendOverlay({ id: 'edcolony_dock_svc', text: '', color: '#ffffff', x: X_LEFT, y: slotY(7), ttl: 1 });
  }
  if (establishedLine) {
    deps.sendOverlay({ id: 'edcolony_dock_built', text: establishedLine, color: '#86efac', x: X_LEFT, y: slotY(8), ttl: TTL });
  } else {
    deps.sendOverlay({ id: 'edcolony_dock_built', text: '', color: '#ffffff', x: X_LEFT, y: slotY(8), ttl: 1 });
  }
}

function renderDockInfoBanner(ev, existing, deps) {
  if (!deps.sendOverlay) return;
  const settings = (existing && existing.settings) || {};
  if (settings.overlayEnabled === false) return;

  const LINE_HEIGHT = 26;
  const slotY = (i) => Y_DOCK + i * LINE_HEIGHT;
  const TTL = 12;

  // --- slot 6: Economy ---
  const econs = Array.isArray(ev.StationEconomies) ? ev.StationEconomies : [];
  const econLine = formatEconomyLine(ev.StationEconomy_Localised, econs);
  if (econLine) {
    deps.sendOverlay({ id: 'edcolony_dock_econ', text: econLine, color: '#fbbf24', x: X_LEFT, y: slotY(6), ttl: TTL });
  } else {
    deps.sendOverlay({ id: 'edcolony_dock_econ', text: '', color: '#ffffff', x: X_LEFT, y: slotY(6), ttl: 1 });
  }

  // --- slot 7: Noteworthy services ---
  const services = Array.isArray(ev.StationServices) ? ev.StationServices : [];
  const serviceLine = formatServicesLine(services, ev.StationEconomy_Localised);
  if (serviceLine) {
    deps.sendOverlay({ id: 'edcolony_dock_svc', text: serviceLine, color: '#7fd7ff', x: X_LEFT, y: slotY(7), ttl: TTL });
  } else {
    deps.sendOverlay({ id: 'edcolony_dock_svc', text: '', color: '#ffffff', x: X_LEFT, y: slotY(7), ttl: 1 });
  }

  // --- slot 8: Established by you (if a completed project matches this MarketID) ---
  const establishedLine = formatEstablishedLine(ev, existing);
  if (establishedLine) {
    deps.sendOverlay({ id: 'edcolony_dock_built', text: establishedLine, color: '#86efac', x: X_LEFT, y: slotY(8), ttl: TTL });
  } else {
    deps.sendOverlay({ id: 'edcolony_dock_built', text: '', color: '#ffffff', x: X_LEFT, y: slotY(8), ttl: 1 });
  }
}

function formatEconomyLine(primaryLocalised, economies) {
  if (!primaryLocalised) return '';
  // FC/Carrier — "Private Enterprise" — always the same, useless. Skip.
  if (primaryLocalised === 'Private Enterprise') return '';
  // Sort by proportion desc, take top 2 if both >= 0.3
  const sorted = (economies || []).slice().sort((a, b) => (b.Proportion || 0) - (a.Proportion || 0));
  const top = sorted[0];
  const second = sorted[1];
  const topName = (top && (top.Name_Localised || top.Name)) || primaryLocalised;
  const topEmoji = ECONOMY_EMOJI[topName] || '';
  if (second && (second.Proportion || 0) >= 0.3) {
    const secName = second.Name_Localised || second.Name || '';
    const secEmoji = ECONOMY_EMOJI[secName] || '';
    return `${topEmoji ? topEmoji + ' ' : ''}${topName} · ${secEmoji ? secEmoji + ' ' : ''}${secName} (mixed)`;
  }
  return `${topEmoji ? topEmoji + ' ' : ''}${topName}`;
}

function formatServicesLine(services, primaryEconomy) {
  if (!services || services.length === 0) return '';
  const present = NOTEWORTHY_SERVICES.filter((s) => services.includes(s.key));
  if (present.length === 0) return '';
  return present.map((s) => {
    if (s.key === 'materialtrader') {
      const type = materialTraderType(primaryEconomy);
      return type ? `🧪 ${type} Materials` : s.label;
    }
    return s.label;
  }).join(' · ');
}

function formatEstablishedLine(ev, existing) {
  const projects = Array.isArray(existing && existing.projects) ? existing.projects : [];
  // Match either by current MarketID (preserved across construction → finished station)
  // or by station name on completed-station fields.
  const match = projects.find((p) =>
    p && p.status === 'completed' && (
      p.marketId === ev.MarketID ||
      (p.completedStationName && ev.StationName && p.completedStationName === ev.StationName)
    ));
  if (!match || !match.completedAt) return '';
  const completedAt = new Date(match.completedAt);
  if (isNaN(completedAt.getTime())) return '';
  const days = Math.max(0, Math.floor((Date.now() - completedAt.getTime()) / 86400000));
  const dateStr = completedAt.toISOString().slice(0, 10);
  let ago;
  if (days === 0) ago = 'today';
  else if (days === 1) ago = 'yesterday';
  else if (days < 30) ago = `${days} days ago`;
  else if (days < 365) ago = `${Math.floor(days / 30)} months ago`;
  else ago = `${Math.floor(days / 365)}y ${Math.floor((days % 365) / 30)}mo ago`;
  return `🛠 You established this on ${dateStr} (${ago})`;
}

/**
 * Server-side port of src/store/index.ts recordStationDock. Mutates `patch`
 * in-place to include a knownStations upsert for the dock. No summary returned
 * — DockingGranted handles the welcome overlay separately (and fires earlier).
 */
export function applyDockToStationPatch(patch, existing, marketId, payload) {
  const knownStations = existing.knownStations || {};
  const existingSt = knownStations[marketId];
  const now = payload.timestamp;

  // De-dupe guard: same exact timestamp already recorded = same event re-processed.
  if (existingSt && existingSt.lastDocked === now && (existingSt.dockedCount || 0) > 0) return;

  const prevDockedCount = (existingSt && existingSt.dockedCount) || 0;
  const newDockedCount = prevDockedCount + 1;

  const prevFaction = (existingSt && existingSt.faction) || null;
  const currentFaction = payload.faction != null ? payload.faction : prevFaction;
  const factionChanged = !!(prevFaction && payload.faction && prevFaction !== payload.faction);

  const prevState = (existingSt && existingSt.factionState) || null;
  // A named faction with no state means the state cleared — see resolveDockFactionState (1.60.23).
  const { state: currentState, changed: stateChanged } = resolveDockFactionState(prevState, payload);

  const newFactionHistory = [...((existingSt && existingSt.factionHistory) || [])];
  if (factionChanged && prevFaction) {
    newFactionHistory.push({ name: prevFaction, changedAt: now });
    if (newFactionHistory.length > 5) newFactionHistory.shift();
  }
  const newStateHistory = [...((existingSt && existingSt.stateHistory) || [])];
  if (stateChanged) {
    newStateHistory.push({ state: currentState || 'None', changedAt: now });
    if (newStateHistory.length > DOCK_HISTORY_CAP) newStateHistory.shift();
  }

  // A station can be renamed, and the market id is what stays the same. Keep the names it used to
  // carry — the same way faction changes are kept — so a signal or a record naming the old station
  // resolves to this one instead of standing up as a second entity. Construction-site names are
  // the station's own earlier names too (Bawa Station → Atmo Sky Cairn Asc, same id), and a site
  // can be renamed while still under construction (Espinoza Obligation → Core Boson Complex Cbc):
  // a construction-site name replaces a construction-site name, never a finished station's name.
  const nextName = payload.stationName || null;
  const prevName = (existingSt && existingSt.stationName) || null;
  const isPlaceholder = (n) => /\$EXT_PANEL_ColonisationShip|Construction Site/i.test(n || '');
  const nameChanged = !!(prevName && nextName && prevName !== nextName
    && (!isPlaceholder(nextName) || isPlaceholder(prevName)));
  const newNameHistory = [...((existingSt && existingSt.nameHistory) || [])];
  if (nameChanged && !newNameHistory.some((h) => h && h.name === prevName)) {
    newNameHistory.push({ name: prevName, changedAt: now });
    if (newNameHistory.length > DOCK_HISTORY_CAP) newNameHistory.shift();
  }

  const base = existingSt || {
    stationName: payload.stationName,
    stationType: '',
    marketId,
    systemName: payload.systemName,
    systemAddress: payload.systemAddress,
    distFromStarLS: null,
    landingPads: null,
    economies: [],
    services: [],
    lastSeen: now,
  };
  const updated = Object.assign({}, base, {
    stationName: (payload.stationName && (!isPlaceholder(payload.stationName) || !base.stationName || isPlaceholder(base.stationName)))
      ? payload.stationName
      : base.stationName,
    // The live dock's type replaces a construction-depot type — the depot became the station (1.60.29).
    // Any other prior type (the journal's, or one the commander set on the system page) stands.
    stationType: (payload.stationType && (!base.stationType || /ConstructionDepot/i.test(base.stationType)))
      ? payload.stationType
      : base.stationType,
    systemName: payload.systemName || base.systemName,
    systemAddress: payload.systemAddress || base.systemAddress,
    firstDocked: base.firstDocked || now,
    lastDocked: now,
    dockedCount: newDockedCount,
    faction: currentFaction,
    factionState: currentState,
    factionHistory: newFactionHistory,
    stateHistory: newStateHistory,
    nameHistory: newNameHistory,
    // Always overwrite services/economies with the latest dock — game state wins
    // over any stale cached value. Only overwrite when payload supplied them
    // (Docked has them, FSS-only KB events do not).
    services: Array.isArray(payload.services) ? payload.services : base.services,
    economies: Array.isArray(payload.economies) ? payload.economies : base.economies,
    primaryEconomy: payload.primaryEconomy != null ? payload.primaryEconomy : (base.primaryEconomy || null),
    government: payload.government != null ? payload.government : (base.government || null),
    allegiance: payload.allegiance != null ? payload.allegiance : (base.allegiance || null),
    // The system's population as you docked (1.60.23) — the banner's trend line compares the next visit with it.
    lastVisitPopulation: payload.systemPopulation > 0 ? { population: payload.systemPopulation, at: now } : (base.lastVisitPopulation || null),
    lastSeen: now,
  });

  // Merge into any knownStations upsert already in patch (processKBEvents may have
  // created one earlier this tick)
  const currentUpsert = (patch.knownStations && patch.knownStations.__upsert) || {};
  patch.knownStations = {
    __upsert: Object.assign({}, currentUpsert, { [String(marketId)]: updated }),
  };

  // Auto-resolve completedStationName on a matching completed project.
  // Mirrors the client-side recordStationDock logic in src/store/index.ts.
  // Fires when the user docks at a finalized station whose construction
  // project completed without a resolved name — clears the "Dock to Register"
  // dashboard banner without requiring manual edits.
  const isConstructionName = /\$EXT_PANEL_ColonisationShip|Construction Site/i.test(payload.stationName || '');
  if (!isConstructionName) {
    const projects = Array.isArray(existing && existing.projects) ? existing.projects : [];
    // …or one whose finished station has since been renamed in the game: the project still carries the old name
    // (Ngidi Biological Enterprise → Hibberd Astrophysics Laboratory, 1.60.39). A name the commander typed that the
    // game never used is left alone — only a project carrying the station's previous name follows it.
    const match = projects.find(
      (p) => p && p.status === 'completed'
        && p.marketId === marketId
        && (!p.completedStationName || (nameChanged && p.completedStationName === prevName)),
    );
    if (match) {
      const resolvedType = match.completedStationType || updated.stationType || match.stationType || 'Outpost';
      const projUpsert = (patch.projects && patch.projects.__upsert) || {};
      projUpsert[match.id] = Object.assign({}, match, {
        completedStationName: payload.stationName,
        completedStationType: resolvedType,
        lastUpdatedAt: now,
      });
      patch.projects = { __idKey: 'id', __upsert: projUpsert };
    }
  }

  // A dock at an ACTIVE project's market id as a finished station completes the project (1.60.29).
  // The journal's own ConstructionComplete flag reaches only whoever is docked at the depot as it
  // crosses 100%: Core Boson Complex crossed it between the last depot reading (99.5%) and the next
  // dock, at the port itself, typed CraterPort — and stayed "active".
  if (!isConstructionName && payload.stationType && !/ConstructionDepot|ColonisationShip/i.test(payload.stationType)) {
    const projects = Array.isArray(existing && existing.projects) ? existing.projects : [];
    const active = projects.find((p) => p && p.status === 'active' && p.marketId === marketId);
    if (active) {
      const projUpsert = (patch.projects && patch.projects.__upsert) || {};
      projUpsert[active.id] = Object.assign({}, active, {
        status: 'completed',
        completedAt: now,
        completedStationName: payload.stationName,
        completedStationType: payload.stationType,
        lastUpdatedAt: now,
      });
      patch.projects = { __idKey: 'id', __upsert: projUpsert };
      console.log(`[Depot] Completed by dock: ${payload.stationName} (${payload.stationType}, marketId=${marketId})`);
    }
  }
}

/**
 * DockingGranted welcome: compute the pre-increment summary (dockedCount+1)
 * and render it as a stacked overlay + companion SSE banner.
 */
function handleDockingGranted(ev, existing, extraEvents, deps) {
  const now = Date.now();
  const last = lastDockGrantAt.get(ev.MarketID);
  if (last && now - last < DOCK_GRANT_SUPPRESSION_MS) return;
  lastDockGrantAt.set(ev.MarketID, now);

  const station = (existing.knownStations || {})[ev.MarketID];
  if (!station) return; // No dossier yet — Docked will create one; Welcome skipped

  const aboutToBe = (station.dockedCount || 0) + 1;
  const counts = Object.values(existing.knownStations || {})
    .map((s) => (s && s.dockedCount) || 0)
    .filter((c) => c > 0);
  const higherOrEqual = counts.filter((c) => c >= aboutToBe).length;
  const rankRaw = higherOrEqual + 1;
  const rank = rankRaw <= 20 ? rankRaw : null;
  const milestone = DOCK_MILESTONES.includes(aboutToBe) ? aboutToBe : null;

  const summary = {
    marketId: ev.MarketID,
    stationName: ev.StationName || station.stationName,
    systemName: station.systemName,
    isFirstVisit: !station.firstDocked,
    dockedCount: aboutToBe,
    milestone,
    anniversary: null,
    factionChanged: false,
    previousFaction: null,
    currentFaction: station.faction || null,
    stateChanged: false,
    previousState: null,
    currentState: station.factionState || null,
    influenceDelta: null,
    currentInfluence: null,
    rank,
  };

  renderDockWelcomeOverlay(summary, station, deps);
  // Bottom-stack info banner from CACHED dossier — fires on DockingGranted so
  // the player sees economy/services/established info before they've actually
  // landed. Refreshed on Docked with live ev data in case anything changed.
  try {
    renderDockInfoBannerFromDossier(station, ev, existing, deps);
  } catch (e) {
    console.error('[Overlay] DockInfoBanner (DockingGranted) error:', e && e.message);
  }
  // Slot 9: this station's estimated population — DockingGranted carries no system, the dossier does.
  renderDockPopulationLine(ev, existing, deps, { systemName: station.systemName, systemAddress: station.systemAddress, y: Y_DOCK_POP, ttl: DOCK_POP_TTL })
    .catch((e) => console.error('[Overlay] DockPopulation (DockingGranted) error:', e && e.message));
  try { renderDockPopulationTrendLine(station, existing, deps, { y: Y_DOCK_TREND, ttl: DOCK_POP_TTL }); } catch (e) { console.error('[Overlay] DockPopulationTrend (DockingGranted) error:', e && e.message); }
  try { renderDockFactionLine(station.faction, station.systemName, existing, deps, { y: Y_DOCK_FACTION, ttl: DOCK_POP_TTL }); } catch (e) { console.error('[Overlay] DockFaction (DockingGranted) error:', e && e.message); }
  extraEvents.push({
    type: 'station_dock_summary',
    marketId: summary.marketId,
    station: summary.stationName,
    system: summary.systemName,
    dockedCount: summary.dockedCount,
    isFirstVisit: summary.isFirstVisit,
    milestone,
    anniversary: null,
    factionChanged: false,
    previousFaction: null,
    currentFaction: summary.currentFaction,
    stateChanged: false,
    previousState: null,
    currentState: summary.currentState,
    landingPad: ev.LandingPad,
    trigger: 'docking_granted',
    rank,
    timestamp: new Date().toISOString(),
  });
}

function ord(n) {
  if (n >= 11 && n <= 13) return `${n}th`;
  const s = n % 10;
  return s === 1 ? `${n}st` : s === 2 ? `${n}nd` : s === 3 ? `${n}rd` : `${n}th`;
}

/** Port of handleStationDockSummary from overlayService.ts — line-stacked welcome. */
function renderDockWelcomeOverlay(summary, station, deps) {
  if (!deps.sendOverlay) return;
  const firstDocked = station && station.firstDocked;

  let historyLabel = '';
  if (firstDocked) {
    const days = Math.floor((Date.now() - new Date(firstDocked).getTime()) / 86400000);
    if (days >= 365) historyLabel = `${Math.floor(days / 365)}y of history`;
    else if (days >= 60) historyLabel = `${Math.floor(days / 30)} months of history`;
    else if (days >= 14) historyLabel = `${Math.floor(days / 7)} weeks of history`;
    else if (days >= 1) historyLabel = `${days}d of history`;
  }

  const lines = [];
  if (summary.isFirstVisit) {
    lines.push({ text: `✨ First time at ${summary.stationName} — welcome!`, color: '#fcd34d' });
  } else if (summary.milestone && summary.milestone >= 10) {
    lines.push({ text: `🏆 ${summary.milestone}-VISIT MILESTONE — ${summary.stationName}`, color: '#fcd34d' });
  } else {
    const rankBadge = summary.rank ? ` · #${summary.rank} most-visited` : '';
    lines.push({
      text: `🏛 Welcome back to ${summary.stationName} — ${ord(summary.dockedCount)} visit${rankBadge}`,
      color: summary.rank && summary.rank <= 3 ? '#fcd34d' : '#93c5fd',
    });
  }

  if (!summary.isFirstVisit) {
    // When you were last docked here (1.60.30) — the dossier before this dock is counted — and how long the history runs.
    const lastHere = station && station.lastDocked ? lastVisitLabel(station.lastDocked) : null;
    const bits = [lastHere ? `last docked ${lastHere}` : '', historyLabel].filter(Boolean);
    if (bits.length) lines.push({ text: `📅 ${bits.join(' · ')}`, color: '#94a3b8' });
  }

  if (summary.factionChanged && summary.previousFaction && summary.currentFaction) {
    lines.push({ text: `⚠ Power shift: ${summary.currentFaction} has taken control`, color: '#f87171' });
    lines.push({ text: `   (${summary.previousFaction} ran this place during your last visit)`, color: '#94a3b8' });
  }

  // Faction STATE (War/Boom/…) intentionally NOT shown here. This welcome banner fires on
  // DockingGranted from the CACHED dossier (your LAST visit), and BGS state churns between
  // visits — so it would assert a stale "At War" exactly like the one reported. The co-pilot
  // surfaces the LIVE state (hedged) from the actual Docked event instead.

  const LINE_HEIGHT = 26;
  const MAX_LINES = 6;
  for (let i = 0; i < MAX_LINES; i++) {
    const id = `edcolony_dock_welcome_${i}`;
    if (i < lines.length) {
      deps.sendOverlay({ id, text: lines[i].text, color: lines[i].color, x: X_LEFT, y: Y_DOCK + i * LINE_HEIGHT, ttl: 12 });
    } else {
      // Clear stale slots from a previous dock that had more lines
      deps.sendOverlay({ id, text: '', color: '#ffffff', x: X_LEFT, y: Y_DOCK + i * LINE_HEIGHT, ttl: 1 });
    }
  }
}

// ===== NPC threat =====

function processNpcThreat(parsed, extraEvents, deps) {
  for (const ev of parsed.receiveTextEvents) {
    if (ev.Channel !== 'npc') continue;
    const msg = ev.Message || '';
    const isPirate = /^\$Pirate_/i.test(msg);
    const isInterdictor = /^\$InterdictorNPC_/i.test(msg) || /^\$NPC_.*Interdict/i.test(msg);
    const isDemand = /^\$.*_OnStartScanCargo|^\$.*_Stop_|^\$.*_Attack_/i.test(msg);
    if (!isPirate && !isInterdictor && !isDemand) continue;

    const fromName = ev.From_Localised || ev.From;
    const messageText = ev.Message_Localised || ev.Message;

    if (deps.sendOverlay) {
      deps.sendOverlay({
        id: 'edcolony_npc_threat',
        text: `🚨 ${fromName}: "${messageText}"`,
        color: '#f87171',
        x: X_LEFT,
        y: Y_THREAT,
        ttl: 10,
      });
    }
    extraEvents.push({
      type: 'npc_threat',
      from: fromName,
      message: messageText,
      channel: ev.Channel,
      threatClass: isPirate ? 'pirate' : isInterdictor ? 'interdictor' : 'demand',
      timestamp: new Date().toISOString(),
    });
  }
}

// ===== Material inventory deltas =====
// Apply ship-engineering material events to existing materialInventory in
// memory, then patch the new snapshot back. Replace strategy — entire
// inventory is rewritten each tick (cheap, server is sole writer).

// Engineer unlock states. Read off allEvents rather than a dedicated parser array —
// EngineerProgress fires a handful of times per session, so it isn't worth its own bucket.
function processEngineerEvents(parsed, existing, patch) {
  const next = applyEngineerEvents(parsed.allEvents || [], existing.engineers);
  if (next) patch.engineers = next;
}

function processMaterialEvents(parsed, existing, patch, extraEvents) {
  const matEvents = [
    ...(parsed.materialsEvents || []),
    ...(parsed.materialCollectedEvents || []),
    ...(parsed.materialDiscardedEvents || []),
    ...(parsed.engineerCraftEvents || []),
    ...(parsed.synthesisEvents || []),
    ...(parsed.technologyBrokerEvents || []),
    ...(parsed.materialTradeEvents || []),
    ...(parsed.scientificResearchEvents || []),
    ...(parsed.engineerContributionEvents || []),
  ];
  if (matEvents.length === 0) return;

  // Sort by timestamp so deltas apply in order. Without this, a Materials
  // snapshot embedded mid-batch could clobber a later collected event.
  matEvents.sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));

  // Clone existing inventory so we don't mutate the readState() result in place.
  const prior = existing.materialInventory || {};
  const inv = {
    raw: { ...(prior.raw || {}) },
    manufactured: { ...(prior.manufactured || {}) },
    encoded: { ...(prior.encoded || {}) },
  };

  let changed = false;
  for (const ev of matEvents) {
    if (applyMaterialDeltaEvent(ev, inv)) changed = true;
  }
  if (!changed) return;

  patch.materialInventory = {
    raw: inv.raw,
    manufactured: inv.manufactured,
    encoded: inv.encoded,
    updatedAt: new Date().toISOString(),
    baselineFrom: prior.baselineFrom || null,
  };
  extraEvents.push({
    type: 'materials_updated',
    rawCount: Object.keys(inv.raw).length,
    manufacturedCount: Object.keys(inv.manufactured).length,
    encodedCount: Object.keys(inv.encoded).length,
    timestamp: new Date().toISOString(),
  });
}

// ===== Companion files (Cargo.json / Market.json) =====
// (Unchanged — runs on the watcher's 5s companion cadence.)

export function pollCompanionFiles(journalDir, deps) {
  const { readState, applyStatePatch, broadcastEvent } = deps;
  const patch = {};
  const extra = [];

  const existing = readState();
  const settings = existing.settings || {};

  // Backfill: walk all existing carrierCargo entries and rewrite any broken
  // commodityIds in raw journal format ($xxx_name;) to canonical IDs. Required
  // because the server-side commodities dictionary was missing 27 entries until
  // now — items captured during that window stored the raw name as the ID.
  const carrierCargoFix = backfillCarrierCargoIds(existing.carrierCargo || {});
  if (carrierCargoFix.changed) {
    patch.carrierCargo = { __upsert: carrierCargoFix.upserts };
    console.log(`[CarrierCargo] Backfill normalised IDs for ${Object.keys(carrierCargoFix.upserts).length} carrier(s) (${carrierCargoFix.itemsFixed} items)`);
  }

  // Backfill: repair project commodity IDs that were stored under the depot's
  // internal symbol (or an old mangled slug) so carrier/ship stock registers.
  const projectFix = backfillProjectCommodityIds(Array.isArray(existing.projects) ? existing.projects : []);
  if (projectFix.changed) {
    patch.projects = { __idKey: 'id', __upsert: projectFix.upserts };
    console.log(`[Projects] Backfill normalised commodity IDs for ${Object.keys(projectFix.upserts).length} project(s) (${projectFix.fixed} items)`);
  }

  // Backfill: hauling session snapshots keyed by the raw game symbols of the four renamed goods.
  const sessionFix = backfillSessionSnapshotKeys(Array.isArray(existing.sessions) ? existing.sessions : []);
  if (sessionFix.changed) {
    patch.sessions = { __idKey: 'id', __upsert: sessionFix.upserts };
    console.log(`[Sessions] Backfill normalised snapshot keys for ${Object.keys(sessionFix.upserts).length} session(s)`);
  }

  // Backfill: stored market snapshots. Commodity ids first (one id per commodity, 1.64.1), then pad size and the
  // planetary flag from the station type, computed over the id-corrected copies so one upsert carries both.
  const snapshotsNow = existing.marketSnapshots || {};
  const idFix = backfillSnapshotCommodityIds(snapshotsNow);
  const padFix = backfillSnapshotPads(idFix.changed ? { ...snapshotsNow, ...idFix.upserts } : snapshotsNow);
  if (idFix.changed || padFix.changed) {
    patch.marketSnapshots = { __upsert: { ...idFix.upserts, ...padFix.upserts } };
    if (idFix.changed) console.log(`[Snapshots] Backfill moved ${idFix.rows} commodity row(s) in ${Object.keys(idFix.upserts).length} snapshot(s) off the raw "$..._name;" id`);
    if (padFix.changed) console.log(`[Snapshots] Backfill pad size / planetary from station type for ${Object.keys(padFix.upserts).length} snapshot(s)`);
  }

  const shipCargo = readShipCargo(journalDir);
  if (shipCargo) {
    extra.push({ type: 'ship_cargo', cargo: shipCargo, timestamp: new Date().toISOString() });
  }

  // The commander's own carrier: replay the journals once (then only new files) so the ledger is
  // current before any market read reconciles against it. No-op after the first pass.
  if (settings.myFleetCarrier) {
    try {
      const r = ensureCarrierLedger({ journalDir, carrierId: settings.myFleetCarrierMarketId || null, callsign: settings.myFleetCarrier });
      if (r && r.files) {
        console.log(`[CarrierLedger] ${settings.myFleetCarrier}: ${r.txs} transactions after reading ${r.files} journal file(s)`);
        patch.carrierCargo = { __upsert: { [settings.myFleetCarrier]: carrierCargoRecord() } };
      }
    } catch (e) { console.error('[CarrierLedger] replay:', e && e.message); }
  }

  const market = readMarketJson(journalDir);
  if (market && market.marketId) {
    const myCallsign = settings.myFleetCarrier || '';
    const myFcMid = settings.myFleetCarrierMarketId || null;
    const squadronCallsigns = Array.isArray(settings.squadronCarriers)
      ? settings.squadronCarriers.map((c) => c.callsign).filter(Boolean)
      : [];

    let ownerCallsign = null;
    if (myFcMid && market.marketId === myFcMid) ownerCallsign = myCallsign;
    else if (myCallsign && market.stationName === myCallsign) ownerCallsign = myCallsign;
    else if (squadronCallsigns.includes(market.stationName)) ownerCallsign = market.stationName;

    if (ownerCallsign) {
      let record;
      if (ownerCallsign === myCallsign) {
        // Own carrier: the market read is the truth for what is on a sell order; everything else
        // the ledger already knows. The record carries the game's total and what is not itemised.
        reconcileCarrierMarket(market.items, market.timestamp || new Date().toISOString());
        record = carrierCargoRecord();
      } else {
        // A squadron carrier: only its sell orders are visible, as before.
        const items = market.items
          .filter((it) => it.stock > 0)
          .map((it) => {
            const def = findCommodityByDisplayName(it.nameLocalised || it.name)
              || findCommodityByDisplayName(it.name)
              || findCommodityByJournalName(`$${String(it.name || '').replace(/\s+/g, '').toLowerCase()}_name;`);
            return {
              commodityId: (def && def.id) || bareCommoditySymbol(it.name),
              name: it.nameLocalised || (def && def.name) || it.name,
              count: it.stock,
            };
          });
        record = {
          items,
          earliestTransfer: market.timestamp,
          latestTransfer: market.timestamp,
          updatedAt: market.timestamp || new Date().toISOString(),
          isEstimate: false,
          carrierCallsign: ownerCallsign,
        };
      }
      const items = record.items;
      patch.carrierCargo = { __upsert: { [ownerCallsign]: record } };
      outcome = {
        kind: 'fc_cargo',
        callsign: ownerCallsign,
        marketId: market.marketId,
        savedCount: items.length,
        rawItemCount: market.items.length,
      };
      extra.push({
        type: 'carrier_cargo_updated',
        callsign: ownerCallsign,
        marketId: market.marketId,
        itemCount: items.length,
        timestamp: new Date().toISOString(),
      });
      if (deps.sendOverlay) {
        deps.sendOverlay({
          id: 'edcolony_carrier_update',
          text: `FC cargo updated: ${ownerCallsign} — ${items.length} items`,
          color: '#7fd7ff',
          x: 40,
          y: 280,
          ttl: 6,
        });
      }
    } else if (!isEphemeralStation(market.stationName, market.stationType, market.marketId)) {
      // Galactic averages ride every market read — the game's MeanPrice, not a typed number.
      try { noteMarketMeans(market.items, market); } catch (e) { console.error('[Market] means:', e && e.message); }
      // Price history: movers and first-of-day rows only, so a station opened all evening costs one line.
      try { recordMarketRead(market); } catch (e) { console.error('[Market] history:', e && e.message); }
      // Every item Market.json lists, sell side and buy side, and the flags its station type implies: the one
      // builder every path that saves a market read uses (marketSnapshotFromRead, 1.64.2). Always saved — even a
      // read with no rows preserves the station's metadata.
      const snapshot = marketSnapshotFromRead(market);
      const allCommodities = snapshot.commodities;
      // Beside any snapshot a backfill rewrote on this same tick, never instead of it. This line used to replace
      // the whole upsert, so a backfill only landed on a tick whose Market.json was a carrier's (1.64.1).
      patch.marketSnapshots = { __upsert: { ...((patch.marketSnapshots && patch.marketSnapshots.__upsert) || {}), [String(market.marketId)]: snapshot } };
      extra.push({
        type: 'market_snapshot_updated',
        marketId: market.marketId,
        stationName: market.stationName,
        systemName: market.systemName,
        itemCount: allCommodities.length,
        timestamp: new Date().toISOString(),
      });
      if (deps.sendOverlay) {
        deps.sendOverlay({
          id: 'edcolony_market_update',
          text: `Market captured: ${market.stationName} — ${allCommodities.length} items`,
          color: '#7fff7f',
          x: 40,
          y: 280,
          ttl: 6,
        });
      }
    }
  }

  if (Object.keys(patch).length > 0) applyStatePatch(patch);
  for (const evt of extra) broadcastEvent(evt);
}
