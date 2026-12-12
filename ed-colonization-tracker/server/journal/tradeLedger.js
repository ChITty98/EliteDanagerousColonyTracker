// server/journal/tradeLedger.js
//
// Who the commander's trade has fed, and the routes they have really flown (1.64.0).
//
// Every MarketBuy and MarketSell in the journal happens at a dock, and the Docked line before it names the
// faction that ran the station THAT DAY. Read in order, the journal therefore says, for every tonne bought
// and every credit of profit sold, which faction it was credited to — owner as it stood at that dock, not as
// it stands now (Deshpande Plant changed hands). From that one pass:
//
//   feed      per system and faction: tonnes bought, credits spent, tonnes sold, profit sold — ever, the last
//             30 days, since the last tick.
//   pending   the same since the last tick, and each closed tick-to-tick day against what the faction's
//             influence read before and after it.
//   routes    goods bought at one station and sold at another within ROUTE_MAX_H hours, at the prices the
//             journal recorded: tonnes, profit, how often, when last.
//   docked    the largest pad need among the hulls that have docked at each station — proof that a ship
//             of that size fits when the pads are not on file.
//
// Rebuilt from the journals at every start (nothing is kept on disk) and kept current by the watcher.
// Fleet carriers, construction sites and colonisation ships are not markets a faction is fed through.
import fs from 'node:fs';
import { padNeedFor } from './extractor.js';
import { commodityKey, commodityName } from './commodityKey.js';

export const ROUTE_MAX_H = 6;
export const RECENT_DAYS = 15;
const DAY = 86400e3;
const lc = (s) => String(s || '').toLowerCase();
const NOT_A_MARKET = /Construction Site|ColonisationShip|\$EXT_PANEL_ColonisationShip/i;

let days = new Map();        // sysKey -> Map(day -> Map(faction -> { boughtT, spent, soldT, profit }))
let recent = [];             // { at, sysKey, systemAddress, faction, kind: 'buy'|'sell'|'mission', t, cr, profit, plus }
let routes = new Map();      // "from|to|key" -> route
let lots = new Map();        // commodity key -> [{ t, price, marketId, station, system, at }]
let dockedNeed = new Map();  // marketId -> largest pad need (1..3) among hulls that docked there
let seen = new Map();        // event key -> at (ms), for the events of the last few days
let dock = null;             // { marketId, station, system, sysKey, systemAddress, owner, market: bool }
let hull = null;             // the ship type in use, lowercased
let stats = { buys: 0, sells: 0, files: 0, builtAt: null };

export function resetTradeLedger() {
  days = new Map(); recent = []; routes = new Map(); lots = new Map(); dockedNeed = new Map(); seen = new Map();
  dock = null; hull = null; stats = { buys: 0, sells: 0, files: 0, builtAt: null };
}

function bucket(sysKey, day, faction) {
  if (!days.has(sysKey)) days.set(sysKey, new Map());
  const byDay = days.get(sysKey);
  if (!byDay.has(day)) byDay.set(day, new Map());
  const byFaction = byDay.get(day);
  if (!byFaction.has(faction)) byFaction.set(faction, { boughtT: 0, spent: 0, soldT: 0, profit: 0 });
  return byFaction.get(faction);
}

function setDock(ev) {
  const type = String(ev.StationType || '');
  const name = String(ev.StationName || '');
  const market = !/FleetCarrier/i.test(type) && !NOT_A_MARKET.test(`${name} ${type}`);
  dock = {
    marketId: ev.MarketID ?? null, station: name, system: ev.StarSystem || null, sysKey: lc(ev.StarSystem),
    systemAddress: ev.SystemAddress ?? null, owner: (ev.StationFaction && ev.StationFaction.Name) || null, market,
  };
  if (market && dock.marketId != null && hull) {
    const need = padNeedFor(hull);
    if (need > (dockedNeed.get(dock.marketId) || 0)) dockedNeed.set(dock.marketId, need);
  }
}

/** True the first time an event is seen; the watcher and the start-up pass can both reach the same line. */
function firstSight(ev, extra) {
  const at = Date.parse(ev.timestamp);
  if (!Number.isFinite(at)) return false;
  const key = `${ev.timestamp}|${ev.event}|${extra}`;
  if (seen.has(key)) return false;
  seen.set(key, at);
  if (seen.size > 4000) { const cut = at - 3 * DAY; for (const [k, t] of seen) if (t < cut) seen.delete(k); }
  return true;
}

/** One journal event into the ledger. Order matters: the dock an event belongs to is the last one seen. */
export function ingestTradeEvent(ev) {
  if (!ev || !ev.event) return;
  switch (ev.event) {
    case 'Loadout': if (ev.Ship) hull = lc(ev.Ship); return;
    case 'ShipyardSwap': if (ev.ShipType) hull = lc(ev.ShipType); return;
    case 'Docked': setDock(ev); return;
    case 'Location': if (ev.Docked && ev.StationName) setDock(ev); else dock = null; return;
    case 'Undocked': case 'FSDJump': case 'CarrierJump': dock = null; return;
    case 'Died': dock = null; lots = new Map(); return;
    default: break;
  }
  const at = Date.parse(ev.timestamp);
  if (!Number.isFinite(at)) return;

  if (ev.event === 'MissionCompleted') {
    if (!firstSight(ev, `${ev.MissionID}`)) return;
    for (const fe of Array.isArray(ev.FactionEffects) ? ev.FactionEffects : []) {
      for (const inf of Array.isArray(fe && fe.Influence) ? fe.Influence : []) {
        if (!fe.Faction || inf.SystemAddress == null) continue;
        const up = !/down/i.test(String(inf.Trend || ''));
        recent.push({ at, sysKey: null, systemAddress: inf.SystemAddress, faction: fe.Faction, kind: 'mission', t: 0, cr: 0, profit: 0, plus: (up ? 1 : -1) * String(inf.Influence || '').length });
      }
    }
    return;
  }
  if (ev.event !== 'MarketBuy' && ev.event !== 'MarketSell') return;
  if (!dock || !dock.market || (ev.MarketID != null && dock.marketId != null && ev.MarketID !== dock.marketId)) return;
  const count = Number(ev.Count) || 0;
  if (count <= 0) return;
  if (!firstSight(ev, `${ev.MarketID}|${ev.Type}|${count}|${ev.TotalCost ?? ev.TotalSale}`)) return;
  const owner = dock.owner || '(owner not in the journal)';
  const day = String(ev.timestamp).slice(0, 10);
  const key = commodityKey({ symbol: ev.Type, name: ev.Type_Localised });
  const b = bucket(dock.sysKey, day, owner);
  if (ev.event === 'MarketBuy') {
    const cost = Number(ev.TotalCost) || 0;
    b.boughtT += count; b.spent += cost; stats.buys += 1;
    recent.push({ at, sysKey: dock.sysKey, systemAddress: dock.systemAddress, faction: owner, kind: 'buy', t: count, cr: cost, profit: 0, plus: 0 });
    if (!lots.has(key)) lots.set(key, []);
    lots.get(key).push({ t: count, price: Number(ev.BuyPrice) || 0, marketId: dock.marketId, station: dock.station, system: dock.system, at });
  } else {
    const profit = ((Number(ev.SellPrice) || 0) - (Number(ev.AvgPricePaid) || 0)) * count;
    b.soldT += count; b.profit += profit; stats.sells += 1;
    recent.push({ at, sysKey: dock.sysKey, systemAddress: dock.systemAddress, faction: owner, kind: 'sell', t: count, cr: Number(ev.TotalSale) || 0, profit, plus: 0 });
    // A route flown: what was bought elsewhere, oldest first, against this sale.
    let left = count;
    const q = lots.get(key) || [];
    while (left > 0 && q.length) {
      const lot = q[0];
      const take = Math.min(left, lot.t);
      if (lot.marketId !== dock.marketId && at - lot.at <= ROUTE_MAX_H * 3600e3 && at >= lot.at) {
        const rk = `${lot.marketId}|${dock.marketId}|${key}`;
        if (!routes.has(rk)) {
          routes.set(rk, { fromMarketId: lot.marketId, fromStation: lot.station, fromSystem: lot.system, toMarketId: dock.marketId, toStation: dock.station, toSystem: dock.system,
            key, name: commodityName({ symbol: ev.Type, name: ev.Type_Localised }), tonnes: 0, profit: 0, sales: 0, days: new Set(), lastAt: 0, lastPerT: 0 });
        }
        const r = routes.get(rk);
        const perT = (Number(ev.SellPrice) || 0) - lot.price;
        r.tonnes += take; r.profit += perT * take; r.days.add(day);
        if (at >= r.lastAt) { r.lastAt = at; r.lastPerT = perT; r.fromStation = lot.station; r.toStation = dock.station; }
      }
      lot.t -= take; left -= take;
      if (lot.t <= 0) q.shift();
    }
  }
  if (recent.length > 6000) { const cut = at - RECENT_DAYS * DAY; recent = recent.filter((r) => r.at >= cut); }
}

/** A parsed watcher batch (live or catch-up — both are real history). */
export function ingestTradeBatch(parsed) {
  for (const ev of (parsed && parsed.allEvents) || []) ingestTradeEvent(ev);
}

const WANTED = /"event":"(Loadout|ShipyardSwap|Docked|Location|Undocked|FSDJump|CarrierJump|Died|MarketBuy|MarketSell|MissionCompleted)"/;

/**
 * Rebuild from the journals, oldest first. `files` = listJournalFiles() (objects with fullPath, or paths).
 * Returns { files, buys, sells, routes }.
 */
export function rebuildTradeLedger(files, readFile = (p) => fs.readFileSync(p, 'utf8')) {
  resetTradeLedger();
  let n = 0;
  for (const f of files || []) {
    let text = '';
    try { text = readFile(f.fullPath || f); } catch { continue; }
    n += 1;
    dock = null; // a new file is a new game session: its own Location line says where it starts
    for (const line of text.split('\n')) {
      if (!WANTED.test(line)) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      ingestTradeEvent(ev);
    }
  }
  stats.files = n; stats.builtAt = new Date().toISOString();
  return { files: n, buys: stats.buys, sells: stats.sells, routes: routes.size };
}

function sumRows(map, into) {
  for (const [faction, v] of map) {
    if (!into.has(faction)) into.set(faction, { faction, boughtT: 0, spent: 0, soldT: 0, profit: 0 });
    const r = into.get(faction);
    r.boughtT += v.boughtT; r.spent += v.spent; r.soldT += v.soldT; r.profit += v.profit;
  }
}
const withShares = (rows) => {
  const totB = rows.reduce((n, r) => n + r.boughtT, 0);
  const totP = rows.reduce((n, r) => n + Math.max(0, r.profit), 0);
  return rows.map((r) => ({ ...r, boughtShare: totB > 0 ? r.boughtT / totB : 0, profitShare: totP > 0 ? Math.max(0, r.profit) / totP : 0 }))
    .sort((a, b) => b.boughtT - a.boughtT || b.profit - a.profit);
};

/** Who was fed in one system: ever and over the last 30 days. Each row carries its share of the tonnage and of the profit. */
export function feedFor(systemName, now = Date.now()) {
  const byDay = days.get(lc(systemName));
  const life = new Map(); const d30 = new Map();
  const cut = new Date(now - 30 * DAY).toISOString().slice(0, 10);
  if (byDay) for (const [day, m] of byDay) { sumRows(m, life); if (day >= cut) sumRows(m, d30); }
  return { life: withShares([...life.values()]), d30: withShares([...d30.values()]) };
}

function workBetween(sysKey, systemAddress, from, to) {
  const out = new Map();
  for (const r of recent) {
    if (!(r.at > from && r.at <= to)) continue;
    const here = r.kind === 'mission' ? (systemAddress != null && r.systemAddress === systemAddress) : r.sysKey === sysKey;
    if (!here) continue;
    if (!out.has(r.faction)) out.set(r.faction, { faction: r.faction, boughtT: 0, spent: 0, soldT: 0, profit: 0, missions: 0, influencePlus: 0 });
    const o = out.get(r.faction);
    if (r.kind === 'buy') { o.boughtT += r.t; o.spent += r.cr; }
    else if (r.kind === 'sell') { o.soldT += r.t; o.profit += r.profit; }
    else { o.missions += 1; o.influencePlus += r.plus; }
  }
  return [...out.values()].sort((a, b) => b.boughtT + b.profit / 1000 - (a.boughtT + a.profit / 1000));
}

/** A faction's influence in a system's stored readings: the last one at or before a time, and the first one after it. */
export function influenceAround(entry, faction, atMs) {
  if (!entry) return { before: null, after: null, afterAt: null };
  const pts = [...(Array.isArray(entry.history) ? entry.history : []).map((h) => ({ at: Date.parse(h.at), v: h.influence ? h.influence[faction] : undefined }))];
  const cur = (entry.factions || []).find((f) => f && f.name === faction);
  pts.push({ at: Date.parse(entry.updatedAt), v: cur ? cur.influence : undefined });
  const ok = pts.filter((p) => Number.isFinite(p.at) && typeof p.v === 'number').sort((a, b) => a.at - b.at);
  let before = null, after = null, afterAt = null;
  for (const p of ok) { if (p.at <= atMs) before = p.v; else if (after == null) { after = p.v; afterAt = p.at; } }
  // History keeps a reading only when something moved, so "no reading after" can also mean "read again, nothing moved":
  // the entry's own time settles it.
  if (after == null && before != null && Date.parse(entry.updatedAt) > atMs && cur) { after = cur.influence; afterAt = Date.parse(entry.updatedAt); }
  return { before, after, afterAt };
}

/**
 * Work since the last tick (not scored yet) and the closed days before it, each with the faction's influence
 * before and after the tick that scored it. `ticks` = tick times in ms, oldest first; `entry` = the system's
 * stored faction readings (state.systemFactions[...]).
 */
export function pendingFor({ systemName, systemAddress = null, ticks = [], entry = null, now = Date.now(), maxClosed = 2 } = {}) {
  const sysKey = lc(systemName);
  const ts = [...new Set((ticks || []).filter((t) => Number.isFinite(t) && t <= now))].sort((a, b) => a - b);
  if (!ts.length) return { tickAt: null, rows: [], closed: [] };
  const last = ts[ts.length - 1];
  const closed = [];
  for (let i = ts.length - 1; i >= 1 && closed.length < maxClosed; i--) {
    if (now - ts[i] > RECENT_DAYS * DAY) break;
    const rows = workBetween(sysKey, systemAddress, ts[i - 1], ts[i]).map((r) => {
      const inf = influenceAround(entry, r.faction, ts[i]);
      return { ...r, before: inf.before, after: inf.after, delta: inf.before != null && inf.after != null ? inf.after - inf.before : null };
    });
    if (rows.length) closed.push({ from: new Date(ts[i - 1]).toISOString(), to: new Date(ts[i]).toISOString(), rows });
  }
  return { tickAt: new Date(last).toISOString(), rows: workBetween(sysKey, systemAddress, last, now), closed };
}

/** Every route flown, as plain objects (days → a count). */
export function provenRoutes() {
  return [...routes.values()].map((r) => ({ ...r, days: r.days.size, perT: r.tonnes > 0 ? r.profit / r.tonnes : 0 }));
}

/** marketId → the largest pad need (1 small, 2 medium, 3 large) among the hulls that have docked there. */
export function dockedPadNeeds() {
  return Object.fromEntries(dockedNeed);
}

export function tradeLedgerStats() {
  return { ...stats, routes: routes.size, systems: days.size, recent: recent.length };
}
