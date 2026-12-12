// server/radar/liveMarkets.js
//
// Nearby market prices from the feed the exe already receives (1.64.0).
//
// The EDDN listener inflates and parses every message other pilots' tools upload — about 23 a second —
// and until now kept none of the prices: a commodity message only counted as "someone is here". This
// keeps the ones from stations within KEEP_LY of the commander, so a price the briefing quotes for a
// nearby buyer is as old as the last pilot's upload instead of the commander's last visit.
//
// What is kept: per market, the latest price list (symbol, buy, sell, stock, demand, mean) and when;
// per station, what a Docked message says about it — type, pads, who runs it, where the system is.
// A commodity message carries no position, so it is kept only when its market was seen in a Docked
// message nearby or its system's coordinates are on file: positions are never guessed. Uploader ids
// are never read. Fleet carriers are left out. Its own small file beside the exe, written at most
// every two minutes; entries older than a week are dropped.
import fs from 'node:fs';
import path from 'node:path';
import { getCenter } from './radarState.js';
import { isFleetCarrierCallsign, isFleetCarrierMarketId } from '../journal/util.js';

export const KEEP_LY = 100;
export const LIVE_TTL_MS = 7 * 86400e3;
export const MAX_LIVE_MARKETS = 250;
const SAVE_MS = 120000;

let FILE = null;
let markets = new Map(); // marketId -> { marketId, stationName, systemName, at, rows: [[symbol, buy, sell, stock, demand, mean], ...] }
let docks = new Map();   // marketId -> { marketId, stationName, systemName, stationType, pads, faction, pos, distLs, at }
let coordsOf = null;     // (systemName) => [x, y, z] | null, injected: the commander's own systems and the populated store
let dirty = false;
let timer = null;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const posOk = (p) => Array.isArray(p) && p.length === 3 && p.every((v) => typeof v === 'number' && Number.isFinite(v));

function load() {
  markets = new Map(); docks = new Map();
  if (!FILE) return;
  try {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const m of Array.isArray(j.markets) ? j.markets : []) if (m && m.marketId != null) markets.set(m.marketId, m);
    for (const d of Array.isArray(j.docks) ? j.docks : []) if (d && d.marketId != null) docks.set(d.marketId, d);
  } catch { /* no file yet, or unreadable: start empty */ }
}

function prune(now) {
  for (const [id, m] of markets) if (!(now - Date.parse(m.at) <= LIVE_TTL_MS)) { markets.delete(id); dirty = true; }
  for (const [id, d] of docks) if (!(now - Date.parse(d.at) <= LIVE_TTL_MS) && !markets.has(id)) { docks.delete(id); dirty = true; }
  if (markets.size > MAX_LIVE_MARKETS) {
    const oldest = [...markets.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    for (const m of oldest.slice(0, markets.size - MAX_LIVE_MARKETS)) markets.delete(m.marketId);
    dirty = true;
  }
}

function scheduleSave() {
  dirty = true;
  if (timer || !FILE) return;
  timer = setTimeout(() => { timer = null; flushLiveMarkets(); }, SAVE_MS);
  if (timer.unref) timer.unref();
}

export function flushLiveMarkets() {
  if (!dirty || !FILE) return false;
  try {
    prune(Date.now());
    fs.writeFileSync(FILE, JSON.stringify({ savedAt: new Date().toISOString(), markets: [...markets.values()], docks: [...docks.values()] }));
    dirty = false;
    return true;
  } catch (e) { console.error('[LiveMarkets] write error:', e && e.message); return false; }
}

/** @param opts { coordsOf?: (systemName) => [x,y,z] | null } */
export function initLiveMarkets(appDir, opts = {}) {
  FILE = appDir ? path.join(appDir, 'eddn-markets.json') : null;
  coordsOf = typeof opts.coordsOf === 'function' ? opts.coordsOf : null;
  load();
  prune(Date.now());
  return { markets: markets.size, stations: docks.size };
}

function near(pos) {
  const c = getCenter();
  if (!c || !posOk(c.pos) || !posOk(pos)) return false;
  return Math.hypot(pos[0] - c.pos[0], pos[1] - c.pos[1], pos[2] - c.pos[2]) <= KEEP_LY;
}

const carrier = (name, type, marketId) => /FleetCarrier/i.test(String(type || '')) || isFleetCarrierCallsign(name) || isFleetCarrierMarketId(marketId);

/** An EDDN journal Docked message: what the station is, when it is near. */
export function noteEddnDocked(m, now = Date.now()) {
  if (!m || m.MarketID == null || !m.StationName || !posOk(m.StarPos) || !near(m.StarPos)) return false;
  if (carrier(m.StationName, m.StationType, m.MarketID)) return false;
  const lp = m.LandingPads;
  docks.set(m.MarketID, {
    marketId: m.MarketID, stationName: m.StationName, systemName: m.StarSystem || null, stationType: m.StationType || null,
    pads: lp && typeof lp === 'object' ? { small: num(lp.Small), medium: num(lp.Medium), large: num(lp.Large) } : null,
    faction: (m.StationFaction && m.StationFaction.Name) || null, pos: m.StarPos, distLs: num(m.DistFromStarLS) || null,
    at: m.timestamp || new Date(now).toISOString(),
  });
  scheduleSave();
  return true;
}

/** An EDDN commodity message: the market's price list, when its station or system is known to be near. */
export function noteEddnCommodity(m, now = Date.now()) {
  if (!m || m.marketId == null || !m.stationName || !Array.isArray(m.commodities) || !m.commodities.length) return false;
  if (carrier(m.stationName, m.stationType, m.marketId)) return false;
  const known = docks.get(m.marketId);
  let pos = known && posOk(known.pos) ? known.pos : null;
  if (!pos && coordsOf && m.systemName) { try { pos = coordsOf(m.systemName); } catch { pos = null; } }
  if (!near(pos)) return false;
  const at = m.timestamp || new Date(now).toISOString();
  const have = markets.get(m.marketId);
  if (have && String(have.at) >= String(at)) return false; // an older upload arriving late
  const rows = [];
  for (const c of m.commodities) {
    if (!c || !c.name) continue;
    rows.push([String(c.name).toLowerCase(), num(c.buyPrice), num(c.sellPrice), num(c.stock), num(c.demand), num(c.meanPrice)]);
  }
  if (!rows.length) return false;
  markets.set(m.marketId, { marketId: m.marketId, stationName: m.stationName, systemName: m.systemName || (known && known.systemName) || null, at, rows });
  if (markets.size > MAX_LIVE_MARKETS + 20) prune(now);
  scheduleSave();
  return true;
}

/** Every market heard within the week, newest reading each. */
export function getLiveMarkets(now = Date.now()) {
  return [...markets.values()].filter((m) => now - Date.parse(m.at) <= LIVE_TTL_MS);
}

/** marketId → what Docked messages said about the station. */
export function getLiveDocks() {
  return Object.fromEntries(docks);
}

export function liveMarketStats() {
  return { markets: markets.size, stations: docks.size };
}

/** Test hook. */
export function _resetLiveMarkets() { FILE = null; markets = new Map(); docks = new Map(); coordsOf = null; dirty = false; if (timer) { clearTimeout(timer); timer = null; } }
