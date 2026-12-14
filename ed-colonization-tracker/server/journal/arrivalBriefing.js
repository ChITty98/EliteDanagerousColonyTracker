// server/journal/arrivalBriefing.js
//
// The arrival briefing (1.64.0): what matters at the station the commander is coming in to, in the ship
// they are flying, right now. The commander's request: "what I should know about where I'm landing —
// war states, if buying improves the faction I care about, what I should buy for the hauling project, if
// there are any very good deals", then, line by line, what did NOT belong on it.
//
// The one rule every line passes: it can be acted on here, now, in this ship.
//   SHIP     the hold is the flown ship's (journal Loadout), the fill uses the free space in it, and a
//            seller or buyer the ship cannot dock at never appears (pads on file → pads of the same
//            installation type → a hull this size has docked there before).
//   NEAR     a trade line needs its other end in this system or within NEAR_LY — "the Deals thing only
//            matters if I have somewhere to sell it at nearby".
//   REAL     a load is capped by the seller's stock and the buyer's demand; placeholder demand, fleet
//            carriers, construction docks and goal markets are not ends of a trade.
//   FRESH    every price carries its age and its source (your own read, or another pilot's upload);
//            nothing older than FRESH_MS.
//   FACTION  each end carries who runs it, starred where the commander starred it: that is who the
//            purchase and the sale are credited to.
// Facts, no verdicts. Left off on purpose (the commander's cuts): past turn-aways, explanations of what a
// war does to influence, anything about what the station does not stock, the war scoreboard.
//
// Pure: the state, the live markets, the trade ledger's answers and a coordinate lookup are handed in.
import { padNeedFor, friendlyShip } from './extractor.js';
import { influenceTrend, reputationBand, factionStatesLabel } from './factions.js';
import { isCommunityGoalMarket } from './communityGoals.js';
import { isNonBuyerMarket, isFleetCarrierCallsign, isFleetCarrier, isConstructionStationName, isColonisationShip, padOfListing } from './util.js';
import { commodityKey, commodityName } from './commodityKey.js';

export const NEAR_LY = 50;                 // the Sell page's default local range
export const FRESH_MS = 30 * 86400e3;      // a price older than this is not one to plan a load around
export const DEAL_MIN_PER_T = 5000;        // "very good": on the five busiest home markets this lets through 0 to 5 commodities
export const WANTED_MIN_PER_T = 1000;      // the Sell page's bar for a trade pair
export const PLACEHOLDER_DEMAND = 999999;  // the game's stand-in figure, not a quantity anyone will buy
export const PROVEN_DAYS = 60;
export const MIN_LOAD_SHARE = 0.25;         // of the hold; MIN_LOAD_T when the hold is not known
export const MIN_LOAD_T = 50;
const LINES = 3;

const lc = (s) => String(s || '').toLowerCase();
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const ms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };

/** 3 large, 2 medium, 1 small, null when the pads are not on file. */
export function largestPad(pads) {
  if (!pads || typeof pads !== 'object') return null;
  if (num(pads.large ?? pads.Large) > 0) return 3;
  if (num(pads.medium ?? pads.Medium) > 0) return 2;
  if (num(pads.small ?? pads.Small) > 0) return 1;
  return null;
}
/** How many pads a ship needing `need` can use: its own size and every larger one. */
export function usablePads(pads, need) {
  if (!pads || typeof pads !== 'object' || !need) return null;
  const s = num(pads.small ?? pads.Small), m = num(pads.medium ?? pads.Medium), l = num(pads.large ?? pads.Large);
  return (need <= 1 ? s : 0) + (need <= 2 ? m : 0) + l;
}

/**
 * The ship being flown: its own hold from the journal, what is aboard, the pad it needs.
 *
 * The hold is asked of three places in turn. The current-ship record carries it after a Loadout. A ShipyardSwap
 * leaves that record with the ship's id and hull only (the journal writes the swap, then the Loadout a second
 * later), so the ship's own Loadout record in the ship stable is asked next. The Settings planning figure is last.
 * A hold of 0 is a reading (a ship with no racks), not a missing one.
 *
 * `cargo` = the ship's cargo as Cargo.json has it ([{ name, commodityId, count }]); the state does not hold it.
 */
export function shipFacts(state, cargo = null) {
  const s = state || {};
  const cs = s.currentShip && typeof s.currentShip === 'object' ? s.currentShip : null;
  const type = cs && cs.type ? lc(cs.type) : null;
  const reading = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const stable = cs && cs.shipId != null ? (s.shipInventory || {})[String(cs.shipId)] : null;
  const sameHull = !!stable && (!stable.type || !type || lc(stable.type) === type);
  const set = Number(s.settings && s.settings.cargoCapacity);
  const known = (cs ? reading(cs.cargoCapacity) : null) ?? (sameHull ? reading(stable.cargoCapacity) : null) ?? (Number.isFinite(set) && set > 0 ? set : null);
  const hold = known ?? 0;
  const list = Array.isArray(cargo) ? cargo : ((s.liveShipCargo && s.liveShipCargo.items) || []);
  const items = list.filter((i) => i && num(i.count) > 0);
  const aboard = items.reduce((n, i) => n + num(i.count), 0);
  const named = type ? friendlyShip(type) : null;
  return { type, label: named && named !== type ? named : null, hold, holdKnown: known != null, aboard, free: Math.max(0, hold - aboard), need: type ? padNeedFor(type) : null, items };
}

function rowsOfSnapshot(snap) {
  const rows = new Map();
  for (const c of (snap && snap.commodities) || []) {
    if (!c) continue;
    const key = commodityKey({ name: c.name, commodityId: c.commodityId });
    if (!key) continue;
    rows.set(key, { key, name: commodityName({ name: c.name, commodityId: c.commodityId }), buy: num(c.buyPrice), stock: num(c.stock), sell: num(c.sellPrice), demand: num(c.demand), mean: num(c.meanPrice) });
  }
  return rows;
}
function rowsOfLive(m) {
  const rows = new Map();
  for (const r of (m && m.rows) || []) {
    if (!Array.isArray(r) || !r[0]) continue;
    const key = commodityKey({ symbol: r[0] });
    if (!key) continue;
    rows.set(key, { key, name: commodityName({ symbol: r[0] }), buy: num(r[1]), sell: num(r[2]), stock: num(r[3]), demand: num(r[4]), mean: num(r[5]) });
  }
  return rows;
}

/**
 * @param {object} o
 * @param {object} o.state        colony-data state
 * @param {object} o.target       { marketId, stationName, systemName, systemAddress?, stationType?, stage, pad?, deniedReason?, liveOwner?: { name, at, via } }
 * @param {Array}  [o.liveMarkets] liveMarkets.getLiveMarkets()
 * @param {object} [o.liveDocks]   liveMarkets.getLiveDocks()
 * @param {object} [o.feed]        tradeLedger.feedFor(system)
 * @param {object} [o.pending]     tradeLedger.pendingFor(...)
 * @param {Array}  [o.routes]      tradeLedger.provenRoutes()
 * @param {object} [o.dockedNeed]  tradeLedger.dockedPadNeeds()
 * @param {Function} [o.coords]    (systemName) => [x, y, z] | null, for systems the commander has no coordinates for
 * @param {Array}  [o.cargo]       the ship's cargo from Cargo.json: [{ name, commodityId, count }]
 * @param {number} [o.now]
 */
export function buildArrivalBriefing({ state, target, liveMarkets = [], liveDocks = {}, feed = null, pending = null, routes = [], dockedNeed = {}, coords = null, cargo = null, daylight = null, now = Date.now() } = {}) {
  const s = state || {};
  if (!target || (!target.stationName && target.marketId == null)) return null;
  const ks = s.knownStations || {};
  const snaps = s.marketSnapshots || {};
  const ship = shipFacts(s, cargo);
  const rec = target.marketId != null ? (ks[target.marketId] || null) : null;
  const stationName = target.stationName || (rec && rec.stationName) || '';
  const systemName = target.systemName || (rec && rec.systemName) || '';
  const sysKey = lc(systemName);

  // ---- who is starred: a faction the commander starred anywhere is one they care about everywhere ----
  const starred = new Set();
  for (const v of Object.values(s.factionPriorities || {})) for (const f of (v && v.factions) || []) starred.add(lc(f));
  const isStar = (f) => !!f && starred.has(lc(f));

  // ---- where systems are ----
  const posOf = (name) => {
    const k = (s.knownSystems || {})[lc(name)];
    const c = k && k.coordinates;
    if (c && [c.x, c.y, c.z].every((v) => typeof v === 'number' && Number.isFinite(v))) return [c.x, c.y, c.z];
    try { return coords ? coords(name) : null; } catch { return null; }
  };
  const here = posOf(systemName);
  const lyTo = (name) => {
    if (lc(name) === sysKey) return 0;
    const p = posOf(name);
    return here && p ? Math.hypot(here[0] - p[0], here[1] - p[1], here[2] - p[2]) : null;
  };

  // ---- what is known about a station: the commander's own record, and what other pilots' Docked messages say ----
  const padByType = new Map(); // installation type → the smallest "largest pad" seen on file for it
  for (const st of Object.values(ks)) {
    const p = st && largestPad(st.landingPads);
    if (!p || !st.stationType) continue;
    const cur = padByType.get(st.stationType);
    padByType.set(st.stationType, cur ? Math.min(cur, p) : p);
  }
  const metaOf = (marketId, fb = {}) => {
    const r = marketId != null ? ks[marketId] : null;
    const live = marketId != null ? liveDocks[marketId] : null;
    const rAt = r ? ms(r.lastDocked || r.lastSeen) : null;
    const lAt = live ? ms(live.at) : null;
    const liveNewer = !!(live && live.faction && (lAt || 0) > (rAt || 0));
    return {
      marketId, name: (r && r.stationName) || (live && live.stationName) || fb.stationName || '',
      system: (r && r.systemName) || (live && live.systemName) || fb.systemName || '',
      typeId: (r && r.stationType) || null, journalType: (live && live.stationType) || fb.stationType || null,
      pads: (r && r.landingPads) || (live && live.pads) || null,
      owner: liveNewer ? live.faction : ((r && r.faction) || (live && live.faction) || null),
    };
  };
  const padClass = (m) => {
    const p = largestPad(m.pads);
    if (p) return p;
    const byType = m.typeId ? padByType.get(m.typeId) : null;
    if (byType) return byType;
    const docked = m.marketId != null ? num(dockedNeed[m.marketId]) : 0;
    if (docked) return docked; // a hull that size has landed there: at least that
    return padOfListing({ stationType: m.journalType }) || padOfListing({ stationType: m.typeId });
  };
  // Unknown pads fail only when a large pad is needed — "a haul cannot be planned on a guess".
  const fits = (m) => { if (!ship.need) return true; const c = padClass(m); return c == null ? ship.need < 3 : c >= ship.need; };

  // ---- market views: the commander's read or another pilot's upload, whichever is newer ----
  const liveById = new Map((liveMarkets || []).filter((m) => m && m.marketId != null).map((m) => [m.marketId, m]));
  const viewOf = (marketId) => {
    const own = snaps[marketId] || snaps[String(marketId)] || null;
    const live = liveById.get(marketId) || null;
    const oAt = own ? ms(own.updatedAt) : null, lAt = live ? ms(live.at) : null;
    if (!own && !live) return null;
    if (live && (lAt || 0) > (oAt || 0)) return { marketId, stationName: live.stationName, systemName: live.systemName, stationType: own ? own.stationType : null, at: live.at, source: 'eddn', rows: rowsOfLive(live) };
    return { marketId, stationName: own.stationName, systemName: own.systemName, stationType: own.stationType, at: own.updatedAt, source: 'you', rows: rowsOfSnapshot(own) };
  };
  const hereView = target.marketId != null ? viewOf(target.marketId) : null;

  // ---- the other ends of a trade: near, fresh, a real market, and one this ship can dock at ----
  const ids = new Set([...Object.values(snaps).filter(Boolean).map((x) => x.marketId), ...liveById.keys()]);
  const nearby = [];
  for (const id of ids) {
    if (id == null || id === target.marketId) continue;
    const own = snaps[id] || snaps[String(id)];
    const live = liveById.get(id);
    const at = Math.max(own ? ms(own.updatedAt) || 0 : 0, live ? ms(live.at) || 0 : 0);
    if (!(now - at <= FRESH_MS)) continue;
    const m = metaOf(id, { stationName: (own && own.stationName) || (live && live.stationName), systemName: (own && own.systemName) || (live && live.systemName), stationType: own && own.stationType });
    const type = `${m.journalType || ''} ${m.typeId || ''} ${(own && own.stationType) || ''}`;
    if (isFleetCarrier(m.journalType || (own && own.stationType), id) || isFleetCarrierCallsign(m.name)) continue;
    if (isConstructionStationName(m.name) || isColonisationShip(m.name, type) || /Construction|ColonisationShip/i.test(type)) continue;
    const ly = lyTo(m.system);
    if (ly == null || ly > NEAR_LY) continue;
    if (!fits(m)) continue;
    const view = viewOf(id);
    if (!view) continue;
    const buyer = !isNonBuyerMarket(m.journalType) && !isNonBuyerMarket(own && own.stationType) && !isCommunityGoalMarket(m.name, m.system);
    nearby.push({ ...m, ly, view, buyer, starred: isStar(m.owner) });
  }
  const endOf = (n, row, extra = {}) => ({ marketId: n.marketId, station: n.name, system: n.system, ly: Math.round(n.ly * 10) / 10, at: n.view.at, source: n.view.source, owner: n.owner, starred: n.starred, ...extra });
  // A hold the journal never reported caps nothing; a hold of 0 (no racks) carries nothing.
  const cap = ship.holdKnown ? ship.hold : Infinity;
  // A real load: at least MIN_LOAD_SHARE of the hold (a buyer wanting one tonne is not a trade).
  const minLoad = ship.holdKnown ? Math.max(1, Math.round(ship.hold * MIN_LOAD_SHARE)) : MIN_LOAD_T;
  const routeBy = new Map((routes || []).map((r) => [`${r.fromMarketId}|${r.toMarketId}|${r.key}`, r]));
  const flown = (from, to, key) => {
    const r = routeBy.get(`${from}|${to}|${key}`);
    return r ? { perT: Math.round(r.lastPerT), tonnes: r.tonnes, days: r.days, lastAt: new Date(r.lastAt).toISOString() } : null;
  };

  // ---- who runs it: the live event, else the stake a conflict names, else the last dock ----
  const fx = (s.systemFactions || {})[sysKey] || null;
  const stakeSide = (() => {
    for (const c of (fx && fx.conflicts) || []) for (const f of c.factions || []) if (f && f.stake && lc(stationName) && lc(stationName).includes(lc(f.stake))) return f.name;
    return null;
  })();
  const ownerName = (target.liveOwner && target.liveOwner.name) || stakeSide || (rec && rec.faction) || null;
  const ownerVia = target.liveOwner && target.liveOwner.name ? target.liveOwner.via || 'live' : stakeSide ? 'stake' : rec && rec.faction ? 'dossier' : null;
  const of = fx && ownerName ? (fx.factions || []).find((f) => f && f.name === ownerName) : null;
  const trend = of ? influenceTrend(fx, ownerName) : null;
  const owner = ownerName ? {
    name: ownerName, starred: isStar(ownerName), via: ownerVia, asOf: ownerVia === 'dossier' ? (rec && rec.lastDocked) || null : null,
    influence: of ? of.influence : null, delta: trend && trend.delta != null ? trend.delta : null,
    standing: of ? reputationBand(of.reputation) : null, states: of ? factionStatesLabel(of) : '', readingAt: fx ? fx.updatedAt : null,
  } : null;

  // ---- the war, one line ----
  let war = null;
  for (const c of (fx && fx.conflicts) || []) {
    const side = (c.factions || []).find((f) => f && f.name === ownerName);
    const other = (c.factions || []).find((f) => f && f.name !== ownerName);
    if (!side || !other || !c.status || /^none$/i.test(c.status)) continue;
    war = {
      kind: /^civilwar$/i.test(c.warType) ? 'civil war' : /^election$/i.test(c.warType) ? 'election' : 'war', status: c.status,
      against: other.name, againstStarred: isStar(other.name), score: [num(side.wonDays), num(other.wonDays)],
      stakeHere: !!(side.stake && lc(stationName).includes(lc(side.stake))),
    };
    break;
  }

  // ---- who the trade here is credited to; and, when that is not a starred faction, the starred stations in this system ----
  const starredHere = [];
  if (owner && !owner.starred && starred.size) {
    const by = new Map();
    const add = (f, name) => { if (!isStar(f) || !name) return; if (!by.has(f)) by.set(f, new Set()); by.get(f).add(name); };
    for (const st of Object.values(ks)) if (st && lc(st.systemName) === sysKey && !isConstructionStationName(st.stationName) && !isFleetCarrierCallsign(st.stationName)) add(metaOf(st.marketId).owner, st.stationName);
    for (const [f, set] of by) starredHere.push({ faction: f, stations: [...set].sort() });
  }
  const credit = owner ? { faction: owner.name, starred: owner.starred, starredHere } : null;

  // ---- the feed meter and what is pending, as the ledger answered ----
  const tag = (r) => ({ ...r, starred: isStar(r.faction), here: !!ownerName && lc(r.faction) === lc(ownerName) });
  const feedOut = feed ? { d30: (feed.d30 || []).map(tag), life: (feed.life || []).map(tag) } : null;
  const pendingOut = pending && pending.tickAt ? {
    tickAt: pending.tickAt, rows: (pending.rows || []).map(tag),
    closed: (pending.closed || []).map((c) => ({ ...c, rows: (c.rows || []).map(tag) })),
  } : null;

  // ---- landing ----
  const tMeta = metaOf(target.marketId, { stationName, systemName, stationType: target.stationType });
  const cls = padClass(tMeta);
  const usable = usablePads(tMeta.pads, ship.need);
  const fitsHere = !ship.need || cls == null ? null : cls >= ship.need;
  const bodies = (((s.scoutedSystems || {})[String((rec && rec.systemAddress) || target.systemAddress || '')] || {}).cachedBodies) || [];
  const body = rec && rec.body ? bodies.find((b) => b && lc(b.name) === lc(rec.body)) : null;
  const surface = !!(rec && rec.surface) || /Crater|Surface|OnFoot|planetary|settlement/i.test(`${tMeta.journalType || ''} ${tMeta.typeId || ''}`);
  const landing = {
    pads: tMeta.pads ? { small: num(tMeta.pads.small), medium: num(tMeta.pads.medium), large: num(tMeta.pads.large) } : null,
    need: ship.need, fits: fitsHere, usable,
    matters: fitsHere === false || usable === 1,
    gravity: surface && body && Number.isFinite(Number(body.gravity)) ? Math.round(Number(body.gravity) * 100) / 100 : null,
    body: rec && rec.body ? rec.body : null,
  };

  // ---- the hauling session: what this station stocks that still has to be bought, and one fill of the free hold ----
  let haul = null;
  const session = s.activeSessionId ? (s.sessions || []).find((x) => x && x.id === s.activeSessionId) : null;
  const project = session ? (s.projects || []).find((p) => p && p.id === session.projectId && p.status === 'active') : null;
  const owed = new Set();
  if (project) {
    const fcItems = ((s.carrierCargo || {})[(s.settings || {}).myFleetCarrier] || {}).items || [];
    const held = (items, key) => items.reduce((n, i) => n + (commodityKey({ name: i.name, commodityId: i.commodityId }) === key ? num(i.count) : 0), 0);
    const lines = [];
    for (const pc of project.commodities || []) {
      const remaining = num(pc.requiredQuantity) - num(pc.providedQuantity);
      if (remaining <= 0) continue;
      const key = commodityKey({ name: pc.name, commodityId: pc.commodityId });
      owed.add(key);
      const onCarrier = held(fcItems, key), inHold = held(ship.items, key);
      const toBuy = Math.max(0, remaining - onCarrier - inHold);
      const row = hereView ? hereView.rows.get(key) : null;
      if (toBuy <= 0 || !row || !(row.stock > 0) || !(row.buy > 0)) continue;
      // The same thing at a starred station nearby — only worth saying when this one is not starred.
      let starredAlso = null;
      if (owner && !owner.starred) {
        for (const n of nearby) {
          if (!n.starred) continue;
          const r = n.view.rows.get(key);
          if (r && r.stock > 0 && r.buy > 0 && (!starredAlso || r.stock > starredAlso.stock)) starredAlso = endOf(n, r, { stock: r.stock, price: r.buy });
        }
      }
      lines.push({ key, name: commodityName({ name: pc.name, commodityId: pc.commodityId }), toBuy, onCarrier, stock: row.stock, price: row.buy, starredAlso });
    }
    lines.sort((a, b) => a.toBuy - b.toBuy); // closest to done first
    const fill = [];
    let room = ship.hold > 0 ? ship.free : 0;
    for (const l of lines) { if (room <= 0) break; const t = Math.min(l.toBuy, l.stock, room); if (t > 0) { fill.push({ name: l.name, tonnes: t }); room -= t; } }
    haul = { projectId: project.id, project: String(project.name || '').replace(/^.*?(Construction Site: )/, ''), lines, fill, free: ship.free, hold: ship.hold };
  }

  // ---- deals: bought here, sold nearby ----
  const deals = [];
  const wanted = [];
  // A station this ship cannot dock at has nothing to act on: the landing line is the briefing.
  const canDock = fitsHere !== false;
  if (!canDock) haul = null;
  if (hereView && canDock) {
    for (const row of hereView.rows.values()) {
      if (row.stock > 0 && row.buy > 0) {
        let best = null;
        for (const n of nearby) {
          if (!n.buyer) continue;
          const r = n.view.rows.get(row.key);
          if (!r || !(r.sell > row.buy) || !(r.demand > 0) || r.demand >= PLACEHOLDER_DEMAND) continue;
          const load = Math.min(cap, row.stock, r.demand);
          if (load < minLoad) continue;
          const total = (r.sell - row.buy) * load;
          if (!best || total > best.total) best = { n, r, load, total };
        }
        if (best && best.r.sell - row.buy >= DEAL_MIN_PER_T) {
          deals.push({ key: row.key, name: row.name, price: row.buy, stock: row.stock, mean: row.mean || null,
            to: endOf(best.n, best.r, { price: best.r.sell, demand: best.r.demand }),
            perT: best.r.sell - row.buy, load: Number.isFinite(best.load) ? best.load : null, perLoad: Number.isFinite(best.total) ? best.total : null,
            flown: flown(target.marketId, best.n.marketId, row.key) });
        }
      }
      if (row.demand > 0 && row.demand < PLACEHOLDER_DEMAND && row.sell > 0) {
        let best = null;
        for (const n of nearby) {
          const r = n.view.rows.get(row.key);
          if (!r || !(r.stock > 0) || !(r.buy > 0) || !(row.sell > r.buy)) continue;
          const load = Math.min(cap, r.stock, row.demand);
          if (load < minLoad) continue;
          const total = (row.sell - r.buy) * load;
          if (!best || total > best.total) best = { n, r, load, total };
        }
        if (best && row.sell - best.r.buy >= WANTED_MIN_PER_T) {
          wanted.push({ key: row.key, name: row.name, pays: row.sell, demand: row.demand,
            from: endOf(best.n, best.r, { price: best.r.buy, stock: best.r.stock }),
            perT: row.sell - best.r.buy, load: Number.isFinite(best.load) ? best.load : null, perLoad: Number.isFinite(best.total) ? best.total : null,
            flown: flown(best.n.marketId, target.marketId, row.key) });
        }
      }
    }
  }
  const byLoad = (a, b) => (b.perLoad ?? b.perT) - (a.perLoad ?? a.perT);
  deals.sort(byLoad); wanted.sort(byLoad);

  // ---- in the hold: what is aboard that this station buys, against the best nearby buyer (the build's cargo left out) ----
  const hold = [];
  for (const it of canDock ? ship.items : []) {
    const key = commodityKey({ name: it.name, commodityId: it.commodityId });
    if (!key || key === 'drones' || key === 'limpet' || owed.has(key)) continue;
    const row = hereView ? hereView.rows.get(key) : null;
    const priceHere = row && row.sell > 0 && row.demand > 0 ? row.sell : null;
    let best = null;
    for (const n of nearby) {
      if (!n.buyer) continue;
      const r = n.view.rows.get(key);
      if (!r || !(r.sell > 0) || !(r.demand > 0) || r.demand >= PLACEHOLDER_DEMAND) continue;
      if (!best || r.sell > best.r.sell) best = { n, r };
    }
    if (priceHere == null && !best) continue;
    hold.push({ key, name: commodityName({ name: it.name, commodityId: it.commodityId }), tonnes: num(it.count), priceHere, demandHere: priceHere != null ? row.demand : null,
      bestNearby: best ? endOf(best.n, best.r, { price: best.r.sell, demand: best.r.demand }) : null });
  }
  hold.sort((a, b) => b.tonnes - a.tonnes);

  // ---- proven from here: routes the journal shows were flown from this station, not already listed ----
  const listed = new Set(deals.slice(0, LINES).map((d) => `${d.to.marketId}|${d.key}`));
  const nearIds = new Map(nearby.map((n) => [n.marketId, n]));
  const canCarry = !ship.holdKnown || ship.hold > 0;
  const proven = (canDock && canCarry ? routes || [] : [])
    .filter((r) => r.fromMarketId === target.marketId && nearIds.has(r.toMarketId) && now - r.lastAt <= PROVEN_DAYS * 86400e3 && r.lastPerT > 0 && !listed.has(`${r.toMarketId}|${r.key}`))
    .sort((a, b) => b.lastPerT - a.lastPerT).slice(0, 2)
    .map((r) => { const n = nearIds.get(r.toMarketId); return { key: r.key, name: r.name, to: { marketId: n.marketId, station: n.name, system: n.system, ly: Math.round(n.ly * 10) / 10, owner: n.owner, starred: n.starred }, perT: Math.round(r.lastPerT), tonnes: r.tonnes, days: r.days, lastAt: new Date(r.lastAt).toISOString() }; });

  return {
    builtAt: new Date(now).toISOString(),
    stage: target.stage || 'targeted', pad: target.pad ?? null, deniedReason: target.deniedReason || null,
    station: {
      marketId: target.marketId ?? null, name: stationName, system: systemName,
      visits: rec ? num(rec.dockedCount) : 0, lastDocked: (rec && rec.lastDocked) || null, firstVisit: !rec || !num(rec.dockedCount),
    },
    ship: { type: ship.type, label: ship.label, hold: ship.hold, holdKnown: ship.holdKnown, aboard: ship.aboard, free: ship.free, need: ship.need },
    landing, owner, war, credit, feed: feedOut, pending: pendingOut,
    hold, haul, deals: deals.slice(0, LINES), wanted: wanted.slice(0, LINES), proven,
    market: hereView ? { at: hereView.at, source: hereView.source } : null,
    // Light or dark at a surface place (1.95.0), as server/journal/daylight.js worked it out; null for anywhere else.
    daylight: daylight || null,
  };
}
