// server/journal/arrival.js
//
// Which station the commander is coming in to, and how far along (1.64.0) — the trigger for the arrival
// briefing. "As I come in to land" starts well before the docking request, so the first signal is the
// nav lock: Status.json's Destination names the station the moment it is targeted in the system the
// commander is in. The journal then carries it along:
//
//   targeted   the nav lock names a station on file in this system
//   dropped    SupercruiseDestinationDrop (carries the MarketID)
//   approach   ApproachSettlement — a surface port, with who runs it today
//   requested  DockingRequested          granted  DockingGranted (the pad)        denied  DockingDenied (why)
//   docked     Docked — who runs it, live
//
// It ends at Undocked, a jump or death. Fleet carriers, construction sites and colonisation ships are not
// briefed. A journal catch-up never moves it: a docking replayed at start-up is not an arrival. Nor is a nav
// lock that still names the station just left: that one counts again only after the lock has moved on, or
// when the journal shows the ship dropping in or asking to dock there again.
//
// The briefing itself is built by the function handed to initArrival (server.mjs gathers the state, the
// live markets and the trade ledger for it) a moment after the events, so the state patch they caused has
// landed. It is pushed over SSE only when it differs from the one before.
import { isFleetCarrier, isFleetCarrierCallsign, isConstructionStationName, isColonisationShip } from './util.js';

const REFRESH_DELAY_MS = 400;
const STALE_MS = 60000; // rebuilt at least this often while a target stands, so ages and other pilots' uploads stay current
const RANK = { targeted: 1, dropped: 2, approach: 3, requested: 4, denied: 4, granted: 5, docked: 6 };
const lc = (s) => String(s || '').toLowerCase();

let deps = null;       // { readState, broadcastEvent, build(target) }
let current = null;    // { marketId, stationName, systemName, systemAddress, stationType, stage, pad, deniedReason, liveOwner, via }
let lastBriefing = null;
let lastSig = '';
let lastBuiltAt = 0;
let timer = null;
let leftMarketId = null; // the station just undocked from, while the nav lock still names it

export function initArrival(d) {
  deps = d || null; current = null; lastBriefing = null; lastSig = ''; lastBuiltAt = 0; leftMarketId = null;
  if (timer) { clearTimeout(timer); timer = null; }
}

export function currentArrival() { return current ? { ...current } : null; }
export function currentBriefing() { return lastBriefing; }

const briefable = (name, type, marketId) => !!name
  && !isFleetCarrier(type, marketId) && !isFleetCarrierCallsign(name)
  && !isConstructionStationName(name) && !isColonisationShip(name, type);

function stationOnFile(state, marketId) {
  const ks = (state && state.knownStations) || {};
  return marketId != null ? (ks[marketId] || null) : null;
}

/** The station a nav lock names, when it is one on file in the system the commander is in. */
export function stationFromNavLock(lock, state) {
  if (!lock || !lock.name) return null;
  const pos = (state && state.commanderPosition) || {};
  if (lock.system != null && pos.systemAddress != null && String(lock.system) !== String(pos.systemAddress)) return null;
  const want = lc(lock.name);
  const wantLoc = lc(lock.nameLocalised);
  for (const st of Object.values((state && state.knownStations) || {})) {
    if (!st || !st.stationName) continue;
    const sameSystem = (pos.systemAddress != null && st.systemAddress === pos.systemAddress) || (pos.systemName && lc(st.systemName) === lc(pos.systemName));
    if (!sameSystem) continue;
    const names = [st.stationName, ...((st.nameHistory || []).map((h) => h && h.name))].filter(Boolean).map(lc);
    if (!names.includes(want) && !(wantLoc && names.includes(wantLoc))) continue;
    if (!briefable(st.stationName, st.stationType, st.marketId)) return null;
    return { marketId: st.marketId, stationName: st.stationName, systemName: st.systemName, systemAddress: st.systemAddress ?? pos.systemAddress ?? null, stationType: st.stationType || null };
  }
  return null;
}

function setTarget(t, stage, extra = {}) {
  leftMarketId = null;
  const same = current && t.marketId != null && current.marketId === t.marketId;
  current = {
    marketId: t.marketId ?? null, stationName: t.stationName || (same ? current.stationName : ''), systemName: t.systemName || (same ? current.systemName : ''),
    systemAddress: t.systemAddress ?? (same ? current.systemAddress : null), stationType: t.stationType || (same ? current.stationType : null),
    stage, pad: same ? current.pad : null, deniedReason: null, liveOwner: same ? current.liveOwner : null,
    ...extra,
  };
}

/** Called on every Status poll with the current nav lock. */
export function arrivalOnNavLock(lock, now = Date.now()) {
  if (!deps) return;
  let state;
  try { state = deps.readState() || {}; } catch { return; }
  const st = stationFromNavLock(lock, state);
  // Leaving is not arriving: the lock usually still names the station just undocked from.
  if (leftMarketId != null && (!st || st.marketId !== leftMarketId)) leftMarketId = null;
  if (st && leftMarketId != null) return;
  if (st) {
    const mid = current && (current.stage === 'requested' || current.stage === 'granted'); // mid-docking: the lock is not a change of mind
    if ((!current || current.marketId !== st.marketId) && !mid) {
      // Already on the pad there — the app was started while docked, and the game keeps the lock on the station — is
      // docked, not targeted (1.64.2): the card said "Targeted" and counted the visit one too high.
      const dock = state.currentDock;
      setTarget(st, dock && dock.marketId === st.marketId ? 'docked' : 'targeted');
      scheduleRefresh(); return;
    }
  } else if (current && current.stage === 'targeted') {
    current = null; scheduleRefresh(); return; // the lock moved off it before anything else happened
  }
  if (current && now - lastBuiltAt > STALE_MS) scheduleRefresh();
}

/** One live batch from the watcher. A catch-up batch must not be passed. */
export function ingestArrivalEvents(parsed) {
  if (!deps || !parsed || parsed.catchUp) return;
  let state = null;
  const st = () => { if (!state) { try { state = deps.readState() || {}; } catch { state = {}; } } return state; };
  let touched = false;
  for (const ev of parsed.allEvents || []) {
    if (!ev || !ev.event) continue;
    switch (ev.event) {
      case 'SupercruiseDestinationDrop': {
        if (ev.MarketID == null) break;
        const rec = stationOnFile(st(), ev.MarketID);
        const name = (rec && rec.stationName) || ev.Type_Localised || ev.Type;
        if (!briefable(name, rec && rec.stationType, ev.MarketID)) { if (current) { current = null; touched = true; } break; }
        const pos = st().commanderPosition || {};
        setTarget({ marketId: ev.MarketID, stationName: name, systemName: (rec && rec.systemName) || pos.systemName, systemAddress: (rec && rec.systemAddress) ?? pos.systemAddress, stationType: rec && rec.stationType }, 'dropped');
        touched = true; break;
      }
      case 'ApproachSettlement': {
        if (ev.MarketID == null || !briefable(ev.Name, null, ev.MarketID)) break;
        const rec = stationOnFile(st(), ev.MarketID);
        const pos = st().commanderPosition || {};
        const keep = current && current.marketId === ev.MarketID && RANK[current.stage] > RANK.approach ? current.stage : 'approach';
        setTarget({ marketId: ev.MarketID, stationName: (rec && rec.stationName) || ev.Name, systemName: (rec && rec.systemName) || pos.systemName, systemAddress: ev.SystemAddress ?? pos.systemAddress, stationType: rec && rec.stationType }, keep,
          ev.StationFaction && ev.StationFaction.Name ? { liveOwner: { name: ev.StationFaction.Name, at: ev.timestamp, via: 'approach' } } : {});
        touched = true; break;
      }
      case 'DockingRequested': case 'DockingGranted': case 'DockingDenied': {
        if (ev.MarketID == null || !briefable(ev.StationName, ev.StationType, ev.MarketID)) break;
        const rec = stationOnFile(st(), ev.MarketID);
        const pos = st().commanderPosition || {};
        const stage = ev.event === 'DockingGranted' ? 'granted' : ev.event === 'DockingDenied' ? 'denied' : 'requested';
        // A new request or a denial voids the pad of an earlier clearance.
        setTarget({ marketId: ev.MarketID, stationName: ev.StationName, systemName: (rec && rec.systemName) || pos.systemName, systemAddress: (rec && rec.systemAddress) ?? pos.systemAddress, stationType: (rec && rec.stationType) || ev.StationType }, stage,
          stage === 'granted' ? { pad: ev.LandingPad ?? null } : stage === 'denied' ? { pad: null, deniedReason: ev.Reason || null } : { pad: null });
        touched = true; break;
      }
      case 'DockingCancelled': case 'DockingTimeout':
        if (current && (ev.MarketID == null || ev.MarketID === current.marketId)) { current.stage = 'dropped'; current.pad = null; touched = true; }
        break;
      case 'Docked': {
        if (ev.MarketID == null || !briefable(ev.StationName, ev.StationType, ev.MarketID)) { if (current) { current = null; touched = true; } break; }
        const rec = stationOnFile(st(), ev.MarketID);
        setTarget({ marketId: ev.MarketID, stationName: ev.StationName, systemName: ev.StarSystem, systemAddress: ev.SystemAddress, stationType: (rec && rec.stationType) || ev.StationType }, 'docked',
          ev.StationFaction && ev.StationFaction.Name ? { liveOwner: { name: ev.StationFaction.Name, at: ev.timestamp, via: 'docked' } } : {});
        touched = true; break;
      }
      case 'Undocked':
        leftMarketId = (current && current.marketId) ?? ev.MarketID ?? null;
        if (current) { current = null; touched = true; }
        break;
      case 'FSDJump': case 'CarrierJump': case 'Died': case 'Shutdown':
        leftMarketId = null;
        if (current) { current = null; touched = true; }
        break;
      case 'StartJump':
        if (current && ev.JumpType === 'Hyperspace') { current = null; touched = true; }
        break;
      case 'Market': case 'MarketBuy': case 'MarketSell': case 'Cargo': case 'CargoTransfer': case 'ColonisationContribution': case 'Loadout': case 'ShipyardSwap':
        if (current) touched = true;
        break;
      default: break;
    }
  }
  if (touched) scheduleRefresh();
}

/** Something the briefing reads has changed (a market read, the hold): rebuild shortly. */
export function refreshArrivalSoon() { if (current || lastBriefing) scheduleRefresh(); }

function scheduleRefresh() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; flushArrival(); }, REFRESH_DELAY_MS);
  if (timer.unref) timer.unref();
}

/** Build now and push if it changed. Exported for tests; the timer calls it in the app. */
export function flushArrival(now = Date.now()) {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!deps) return null;
  let briefing = null;
  if (current) {
    try { briefing = deps.build({ ...current }) || null; } catch (e) { console.error('[Arrival] briefing failed:', e && e.message); briefing = null; }
  }
  lastBuiltAt = now;
  const { builtAt, ...rest } = briefing || {}; void builtAt;
  const sig = briefing ? JSON.stringify(rest) : '';
  if (sig === lastSig) return lastBriefing;
  lastSig = sig; lastBriefing = briefing;
  try { deps.broadcastEvent && deps.broadcastEvent({ type: 'arrival_briefing', briefing, timestamp: new Date(now).toISOString(), quiet: true }); } catch { /* SSE is best-effort */ }
  return briefing;
}
