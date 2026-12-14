// server/journal/onFoot.js
//
// On-foot work (1.66.0). Two things, both built from what the game already writes down:
//
//   - THE PICKUP LIST: what the upgrade the commander is working toward still needs. The needs are the recipes in
//     onFootData.js; what is held is the game's own ShipLocker.json and Backpack.json (always current), with a
//     BackpackChange applied the moment it is written so a pickup ticks the list down at once.
//   - THE LOG: every time on the ground, from Disembark to Embark: where, who holds the place, the mission, the
//     kills, what was picked up, downloaded, used and spent. Rebuilt from every journal at start, then kept live.
//
// What the journal cannot say, and so this never claims: a true count of kills. A kill that pays no bounty leaves
// no event. Two figures are exact: bounty kills (with the enemy's type), and a massacre mission's own target when
// the game reports it met. Together they give a floor, never a total.
//
// The walked track is surfaceMining's (it already records on foot); this module only reads it, through `track`.

import fs from 'node:fs';
import path from 'node:path';
import { ITEMS, TARGETS, WHERE, SOURCE } from './onFootData.js';

const PREFS_FILE = 'onfoot.json';
const MATCH_MS = 3000;          // a BackpackChange within this of a pickup, a use or a drop is that same act
const APPROACH_FRESH_MS = 45 * 60_000; // an ApproachSettlement this old or older no longer names where a landing is
const VISITS_SHOWN = 80;

// Where the overlay lines go: left edge, under the dock banner's top slots (see processors.js for the other stacks).
const X_LEFT = 40;
const Y_LIST = 240;
const LINE = 26;
const Y_PICK = 404;
const Y_MISSION = 214;
const LIST_MAX = 6;
const AMBER = '#fbbf24'; const GREEN = '#4ade80'; const SKY = '#38bdf8';

const SUIT_LABEL = { utilitysuit: 'Maverick Suit', tacticalsuit: 'Dominator Suit', explorationsuit: 'Artemis Suit', flightsuit: 'Flight Suit' };
const MAKER_LABEL = { karma: 'Kinematic Armaments', tk: 'Takada', manticore: 'Manticore' };

/**
 * Where a target sits in the chooser (1.89.0): a suit or weapon grade names its row (the suit, or the weapon's maker)
 * and the step it is, so the page lays the grid out without reading labels; a modification or an engineer step names
 * who applies it.
 */
export function targetPlace(t) {
  if (t.group === 'suit') return { row: t.suit, rowLabel: SUIT_LABEL[t.suit] || t.suit, from: t.from, to: t.to };
  if (t.group === 'weapon') return { row: t.maker, rowLabel: MAKER_LABEL[t.maker] || t.maker, from: t.from, to: t.to };
  return { engineers: t.engineers || [] };
}
const GROUPS = [
  { id: 'suit', label: 'Suit grades' }, { id: 'weapon', label: 'Weapon grades' }, { id: 'suitMod', label: 'Suit modifications' },
  { id: 'weaponMod', label: 'Weapon modifications' }, { id: 'engineer', label: 'Engineers' },
];
const WHERE_WORDS = {
  CRASHED: 'crash sites', SKIMMER: 'skimmers', SRV: 'abandoned SRVs', LARGE_SAT: 'large satellites', SMALL_SAT: 'small satellites',
  MISSION_OBJECTIVE: 'a mission objective', MISSION_REWARD: 'a mission reward',
};

const lower = (v) => String(v || '').toLowerCase();
const ms = (iso) => Date.parse(iso);
const itemLabel = (name, given) => (ITEMS[name] ? ITEMS[name].name : given || name);

// ---------------------------------------------------------------------------------------------------------------
// The pickup list: pure functions over the recipes and what is held
// ---------------------------------------------------------------------------------------------------------------

export function targetById(id) { return TARGETS.find((t) => t.id === id) || null; }

/** Where an item turns up, as short words for one line: "lockers CMD HAB MED", "data ports CMD IND LAB". */
export function whereShort(name) {
  const w = WHERE[name];
  if (!w) return '';
  const parts = [];
  if (w.lockers && w.lockers.length) parts.push(`lockers ${w.lockers.join(' ')}`);
  if (w.ports && w.ports.length) parts.push(`data ports ${w.ports.join(' ')}`);
  if (w.devices && w.devices.length) parts.push(`devices ${w.devices.join(' ')}`);
  if (!parts.length) for (const k of [...(w.planet || []), ...(w.other || [])]) parts.push(WHERE_WORDS[k] || k.toLowerCase());
  return parts.join(' · ');
}

/**
 * What a target still needs. `holdings` is { locker: {name: count}, backpack: {name: count} }; `found` maps an item
 * to the places the commander has picked it up before.
 */
export function pickupList(targetId, holdings, found = null) {
  const t = targetById(targetId);
  if (!t) return null;
  const locker = (holdings && holdings.locker) || {}; const pack = (holdings && holdings.backpack) || {};
  const rows = Object.entries(t.needs).map(([name, need]) => {
    const inPack = pack[name] || 0;
    const have = (locker[name] || 0) + inPack;
    const w = WHERE[name] || {};
    return {
      name, label: itemLabel(name), kind: ITEMS[name] ? ITEMS[name].kind : null, need, have, inPack, missing: Math.max(0, need - have),
      where: { lockers: w.lockers || [], ports: w.ports || [], devices: w.devices || [], planet: (w.planet || []).map((k) => WHERE_WORDS[k] || k), other: (w.other || []).map((k) => WHERE_WORDS[k] || k) },
      whereShort: whereShort(name),
      foundAt: found && found[name] ? found[name] : [],
    };
  });
  const missing = rows.filter((r) => r.missing > 0);
  return { target: { id: t.id, label: t.label, group: t.group, engineers: t.engineers || [] }, rows, covered: missing.length === 0, missingKinds: missing.length };
}

/** Which maker's upgrade path a weapon is on, from its name in the journal. Null for anything not upgradable here. */
export function weaponMaker(moduleName, localised) {
  const first = String(localised || '').split(' ')[0].toLowerCase();
  if (first === 'karma') return 'karma';
  if (first === 'tk') return 'tk';
  if (first === 'manticore') return 'manticore';
  const m = lower(moduleName);
  if (/_kinetic_|launcher_rocket/.test(m)) return 'karma';
  if (/_laser_/.test(m)) return 'tk';
  if (/_plasma_/.test(m)) return 'manticore';
  return null;
}

/** The suit and weapons out of a SuitLoadout / SwitchSuitLoadout event. */
export function wornFrom(ev) {
  const k = lower(ev.SuitName).match(/^([a-z]+)_class(\d)$/);
  const suit = k ? { key: k[1], grade: Number(k[2]), label: SUIT_LABEL[k[1]] || k[1] } : { key: lower(ev.SuitName), grade: null, label: lower(ev.SuitName) };
  const weapons = (ev.Modules || []).map((m) => ({
    slot: m.SlotName || null, name: lower(m.ModuleName), label: m.ModuleName_Localised || m.ModuleName || '', grade: typeof m.Class === 'number' ? m.Class : null,
    maker: weaponMaker(m.ModuleName, m.ModuleName_Localised),
  }));
  return { suit, weapons, at: ev.timestamp || null };
}

/** The next grade of what is worn, as targets the picker offers first. */
export function suggestTargets(worn) {
  if (!worn) return [];
  const out = [];
  if (worn.suit && worn.suit.grade != null) {
    const t = TARGETS.find((x) => x.group === 'suit' && x.suit === worn.suit.key && x.from === worn.suit.grade);
    if (t) out.push({ id: t.id, label: t.label, why: `the ${worn.suit.label} you are wearing` });
  }
  for (const w of worn.weapons || []) {
    if (!w.maker || w.grade == null) continue;
    const t = TARGETS.find((x) => x.group === 'weapon' && x.maker === w.maker && x.from === w.grade);
    if (t && !out.some((o) => o.id === t.id)) out.push({ id: t.id, label: t.label, why: `your ${w.label}` });
  }
  return out;
}

/** Sum a ShipLocker.json / Backpack.json into name to count. Mission items are someone else's and are left out. */
export function countsFrom(json) {
  const out = {};
  for (const section of ['Items', 'Components', 'Consumables', 'Data']) {
    for (const x of (json && json[section]) || []) {
      if (!x || !x.Name || x.MissionID) continue;
      const k = lower(x.Name);
      out[k] = (out[k] || 0) + (Number(x.Count) || 0);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The log: one reducer over journal events
// ---------------------------------------------------------------------------------------------------------------

const cleanName = (ev, key) => {
  const loc = ev[`${key}_Localised`];
  if (loc) return loc;
  const raw = ev[key];
  return raw && !String(raw).startsWith('$') ? raw : null;
};

/** A fresh log. `feed(ev, live)` takes journal events in order; `live` says the commander is doing it now. */
export function createOnFootLog() {
  const S = {
    visits: [], open: null, quiet: 0,
    system: null, docked: null, landed: null, approach: null, taxi: null,
    missions: new Map(),
    worn: null, radii: new Map(), lastAt: null,
    recent: { collect: [], use: [], drop: [] },
  };
  /** What a live event asks the outside to do: overlay lines and a change notice. Filled by feed, read by the caller. */
  let effects = [];

  const remember = (list, name, at) => { list.push({ name, at: ms(at) }); if (list.length > 12) list.shift(); };
  const matched = (list, name, at) => {
    const t = ms(at);
    const i = list.findIndex((x) => x.name === name && Math.abs(x.at - t) <= MATCH_MS);
    if (i < 0) return false;
    list.splice(i, 1); // one pickup accounts for one backpack line
    return true;
  };

  function openVisit(ev) {
    const at = ev.timestamp;
    const body = ev.Body || null;
    const approach = S.approach && S.approach.body === body && ms(at) - ms(S.approach.at) <= APPROACH_FRESH_MS ? S.approach : null;
    const v = {
      id: at, start: at, end: null, seconds: 0, system: ev.StarSystem || S.system, body,
      kind: 'landed', place: null, faction: null, government: null, economies: [], settlement: null, landing: null,
      taxi: !!ev.Taxi, usedSrv: ev.SRV === true, died: false, cut: false, onPad: false,
      suit: null, weapons: [], radius: S.radii.get(body) ?? null,
      kills: [], bonds: [], attacked: 0, pickups: [], received: [], used: [], spent: [], dropped: [], targetMet: [], missions: [],
    };
    if (S.docked) {
      // A settlement with a pad of its own is still a settlement: only a port or a station counts as "docked".
      const settlement = S.docked.type === 'OnFootSettlement';
      Object.assign(v, { kind: settlement ? 'landed' : 'docked', onPad: settlement, place: S.docked.station, faction: S.docked.faction, government: S.docked.government, economies: S.docked.economies || [] });
      if (settlement && approach && approach.name === S.docked.station && approach.lat != null) v.settlement = { lat: approach.lat, lon: approach.lon };
    } else {
      const near = S.landed && S.landed.body === body ? S.landed.near : null;
      v.place = near || (approach ? approach.name : null) || (S.taxi ? S.taxi.to : null);
      if (S.landed && S.landed.body === body && S.landed.lat != null) v.landing = { lat: S.landed.lat, lon: S.landed.lon };
      if (approach && (!v.place || approach.name === v.place)) {
        Object.assign(v, { place: v.place || approach.name, faction: approach.faction, government: approach.government, economies: approach.economies });
        if (approach.lat != null) v.settlement = { lat: approach.lat, lon: approach.lon };
      }
    }
    if (S.worn) { v.suit = S.worn.suit; v.weapons = S.worn.weapons; }
    S.open = v;
    return v;
  }

  function missionsFor(v) {
    const from = ms(v.start); const to = ms(v.end || S.lastAt || v.start);
    const out = [];
    for (const m of S.missions.values()) {
      const began = ms(m.acceptedAt); const ended = m.endedAt ? ms(m.endedAt) : Infinity;
      if (began > to || ended < from) continue;
      const here = v.targetMet.includes(m.id) || (m.targetFaction && m.targetFaction === v.faction) || (m.destination && m.destination === v.place);
      if (here) out.push(m.id);
    }
    return out;
  }

  function closeVisit(at, how = {}) {
    const v = S.open;
    if (!v) return null;
    v.end = at; v.seconds = Math.max(0, Math.round((ms(at) - ms(v.start)) / 1000));
    Object.assign(v, how);
    v.missions = missionsFor(v);
    S.open = null;
    const eventful = v.kills.length || v.bonds.length || v.pickups.length || v.received.length || v.used.length || v.spent.length || v.dropped.length || v.died || v.targetMet.length;
    if (v.kind === 'landed' || eventful) S.visits.push(v); else S.quiet += 1;
    return v;
  }

  function feed(ev, live = false) {
    if (!ev || !ev.event) return;
    const at = ev.timestamp || S.lastAt;
    const v = S.open;
    switch (ev.event) {
      case 'Fileheader': case 'LoadGame': case 'Shutdown':
        // A session ended (or a new one began) with the commander still on the ground: the visit stops where the log did.
        if (v && S.lastAt) { closeVisit(S.lastAt, { cut: true }); if (live) effects.push({ change: true }); }
        break;
      case 'Location':
        S.system = ev.StarSystem || S.system;
        S.docked = ev.Docked ? { station: ev.StationName || null, type: ev.StationType || null, faction: ev.StationFaction ? ev.StationFaction.Name : null, government: ev.StationGovernment_Localised || null, economies: (ev.StationEconomies || []).map((x) => x.Name_Localised || x.Name) } : null;
        if (ev.OnFoot === true && !S.open) { openVisit({ timestamp: at, StarSystem: ev.StarSystem, Body: ev.Body }); if (live) effects.push({ change: true }); }
        break;
      case 'FSDJump':
        S.system = ev.StarSystem || S.system; S.docked = null; S.landed = null; S.approach = null; S.taxi = null;
        break;
      case 'CarrierJump':
        S.system = ev.StarSystem || S.system; S.landed = null; S.approach = null;
        break;
      case 'Scan':
        if (ev.BodyName && typeof ev.Radius === 'number') S.radii.set(ev.BodyName, ev.Radius);
        break;
      case 'ApproachSettlement':
        S.approach = {
          name: cleanName(ev, 'Name') || ev.Name || null, body: ev.BodyName || null, at,
          faction: ev.StationFaction ? ev.StationFaction.Name : null, government: ev.StationGovernment_Localised || null,
          economies: (ev.StationEconomies || []).map((x) => x.Name_Localised || x.Name), lat: ev.Latitude ?? null, lon: ev.Longitude ?? null,
        };
        break;
      case 'Docked':
        S.docked = { station: ev.StationName || null, type: ev.StationType || null, faction: ev.StationFaction ? ev.StationFaction.Name : null, government: ev.StationGovernment_Localised || null, economies: (ev.StationEconomies || []).map((x) => x.Name_Localised || x.Name) };
        S.landed = null;
        break;
      case 'Undocked':
        S.docked = null;
        break;
      case 'Touchdown':
        S.landed = { lat: ev.Latitude ?? null, lon: ev.Longitude ?? null, near: cleanName(ev, 'NearestDestination'), body: ev.Body || null, at };
        break;
      case 'Liftoff':
        if (!S.open) S.landed = null; // the ship leaving while the commander walks does not move where they landed
        break;
      case 'BookTaxi': case 'BookDropship':
        S.taxi = { to: ev.DestinationLocation || null, at };
        break;
      case 'SuitLoadout': case 'SwitchSuitLoadout':
        S.worn = wornFrom(ev);
        if (v) { v.suit = S.worn.suit; v.weapons = S.worn.weapons; }
        if (live) effects.push({ change: true });
        break;
      case 'Disembark':
        if (v) { if (ev.SRV === true) v.usedSrv = true; break; }
        {
          const nv = openVisit(ev);
          if (live) effects.push({ change: true }, { steppedOut: nv });
        }
        break;
      case 'Embark':
        if (!v) break;
        if (ev.SRV === true) { v.usedSrv = true; break; } // into the SRV and back out is the same outing
        closeVisit(at);
        if (live) effects.push({ change: true });
        break;
      case 'Died':
        if (v) { closeVisit(at, { died: true }); if (live) effects.push({ change: true }); }
        break;
      case 'Bounty':
        if (!v) break;
        v.kills.push({ at, type: ev.Target_Localised || ev.Target || 'unknown', faction: ev.VictimFaction || null, paidBy: (ev.Rewards || []).map((r) => r.Faction).filter(Boolean) });
        if (live) effects.push({ change: true });
        break;
      case 'FactionKillBond':
        if (!v) break;
        v.bonds.push({ at, for: ev.AwardingFaction || null, against: ev.VictimFaction || null });
        if (live) effects.push({ change: true });
        break;
      case 'UnderAttack':
        if (v && ev.Target === 'You') v.attacked += 1;
        break;
      case 'CollectItems': {
        if (!v) break;
        const name = lower(ev.Name);
        v.pickups.push({ at, name, label: itemLabel(name, ev.Name_Localised), kind: lower(ev.Type), count: Number(ev.Count) || 1, stolen: !!ev.Stolen });
        remember(S.recent.collect, name, at);
        if (live) effects.push({ change: true });
        break;
      }
      case 'UseConsumable': {
        if (!v) break;
        const name = lower(ev.Name);
        v.used.push({ at, name, label: itemLabel(name, ev.Name_Localised) });
        remember(S.recent.use, name, at);
        if (live) effects.push({ change: true });
        break;
      }
      case 'DropItems': {
        if (!v) break;
        const name = lower(ev.Name);
        v.dropped.push({ at, name, label: itemLabel(name, ev.Name_Localised), count: Number(ev.Count) || 1 });
        remember(S.recent.drop, name, at);
        break;
      }
      case 'BackpackChange': {
        for (const x of ev.Added || []) {
          const name = lower(x.Name); const count = Number(x.Count) || 1;
          if (live) effects.push({ backpack: { name, delta: count } });
          if (!v) continue;
          // A pickup writes CollectItems first, then this. What arrives without one was downloaded or handed over.
          if (!matched(S.recent.collect, name, at)) v.received.push({ at, name, label: itemLabel(name, x.Name_Localised), kind: lower(x.Type), count });
        }
        for (const x of ev.Removed || []) {
          const name = lower(x.Name); const count = Number(x.Count) || 1;
          if (live) effects.push({ backpack: { name, delta: -count } });
          if (!v) continue;
          if (matched(S.recent.use, name, at) || matched(S.recent.drop, name, at)) continue;
          v.spent.push({ at, name, label: itemLabel(name, x.Name_Localised), kind: lower(x.Type), count });
        }
        if (live && v) effects.push({ change: true });
        break;
      }
      case 'MissionAccepted':
        if (!/^mission_onfoot/i.test(ev.Name || '')) break;
        S.missions.set(ev.MissionID, {
          id: ev.MissionID, name: ev.Name, title: ev.LocalisedName || ev.Name, faction: ev.Faction || null, targetFaction: ev.TargetFaction || null,
          killCount: typeof ev.KillCount === 'number' ? ev.KillCount : null, destination: ev.DestinationSettlement || ev.DestinationStation || null,
          acceptedAt: at, redirectedAt: null, returnTo: null, endedAt: null, status: 'active', materials: [],
        });
        if (live) effects.push({ change: true });
        break;
      case 'MissionRedirected': {
        const m = S.missions.get(ev.MissionID);
        if (!m) break;
        m.redirectedAt = at; m.returnTo = ev.NewDestinationStation || null;
        if (v) v.targetMet.push(m.id);
        if (live) effects.push({ change: true }, { missionMet: m });
        break;
      }
      case 'MissionCompleted': case 'MissionFailed': case 'MissionAbandoned': {
        const m = S.missions.get(ev.MissionID);
        if (!m) break;
        m.endedAt = at;
        m.status = ev.event === 'MissionCompleted' ? 'completed' : ev.event === 'MissionFailed' ? 'failed' : 'abandoned';
        if (ev.event === 'MissionCompleted') m.materials = (ev.MaterialsReward || []).map((x) => ({ name: lower(x.Name), label: itemLabel(lower(x.Name), x.Name_Localised), count: Number(x.Count) || 0 }));
        if (live) effects.push({ change: true });
        break;
      }
      default:
        break;
    }
    if (ev.timestamp) S.lastAt = ev.timestamp;
  }

  return {
    state: S,
    feed,
    /** Everything the last live events asked for, handed over once. */
    takeEffects() { const e = effects; effects = []; return e; },
  };
}

// ---- reading the log ----

const tally = (list, key = 'label', count = (x) => x.count || 1) => {
  const m = new Map();
  for (const x of list) m.set(x[key], (m.get(x[key]) || 0) + count(x));
  return [...m.entries()].map(([label, n]) => ({ label, count: n })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

/** A visit as the page shows it. */
export function visitSummary(v, missions) {
  const linked = (v.missions || []).map((id) => missions.get(id)).filter(Boolean).map((m) => {
    const met = m.redirectedAt && (!v.end || ms(m.redirectedAt) <= ms(v.end)) && ms(m.redirectedAt) >= ms(v.start);
    const after = met ? v.kills.filter((k) => ms(k.at) > ms(m.redirectedAt)).length : 0;
    return {
      id: m.id, title: m.title, faction: m.faction, targetFaction: m.targetFaction, killCount: m.killCount, status: m.status,
      targetMetHere: !!met, returnTo: m.returnTo, materials: m.materials,
      // The mission's own count up to the moment it was met, plus every bounty kill after it: a floor, not a total.
      atLeastKills: met && m.killCount != null ? m.killCount + after : null,
    };
  });
  const floor = linked.reduce((n, m) => Math.max(n, m.atLeastKills || 0), 0);
  return {
    id: v.id, start: v.start, end: v.end, seconds: v.end ? v.seconds : null, system: v.system, body: v.body, place: v.place, kind: v.kind,
    faction: v.faction, government: v.government, economies: v.economies, taxi: v.taxi, usedSrv: v.usedSrv, died: v.died, cut: v.cut, onPad: !!v.onPad,
    suit: v.suit, weapons: v.weapons,
    kills: { bounty: v.kills.length, byType: tally(v.kills, 'type', () => 1), bonds: v.bonds.length, atLeast: Math.max(floor, v.kills.length + v.bonds.length) },
    attacked: v.attacked,
    missions: linked,
    pickedUp: tally(v.pickups), stolen: v.pickups.filter((p) => p.stolen).reduce((n, p) => n + p.count, 0),
    received: tally(v.received), used: tally(v.used, 'label', () => 1), spent: tally(v.spent), dropped: tally(v.dropped),
    hasPosition: !!(v.landing || v.settlement),
  };
}

/** Lifetime figures over every listed visit. */
export function totalsOf(visits, missions) {
  const landed = visits.filter((v) => v.kind === 'landed');
  const all = (key) => visits.flatMap((v) => v[key]);
  const done = [...missions.values()];
  return {
    visits: visits.length, landings: landed.length, places: new Set(landed.map((v) => v.place).filter(Boolean)).size,
    seconds: visits.reduce((n, v) => n + (v.seconds || 0), 0),
    bountyKills: all('kills').length, killsByType: tally(all('kills'), 'type', () => 1), bonds: all('bonds').length,
    missions: { accepted: done.length, completed: done.filter((m) => m.status === 'completed').length, failed: done.filter((m) => m.status === 'failed' || m.status === 'abandoned').length },
    pickedUp: tally(all('pickups')), received: tally(all('received')), used: tally(all('used'), 'label', () => 1),
    deaths: visits.filter((v) => v.died).length,
  };
}

/** Item name to the places it was picked up or downloaded, most often first: "where you have found it before". */
export function foundIndex(visits) {
  const by = {};
  for (const v of visits) {
    if (!v.place) continue;
    for (const p of [...v.pickups, ...v.received]) {
      const m = (by[p.name] = by[p.name] || new Map());
      const e = m.get(v.place) || { place: v.place, count: 0, last: v.start, economies: v.economies };
      e.count += p.count || 1; if (v.start > e.last) e.last = v.start;
      m.set(v.place, e);
    }
  }
  return Object.fromEntries(Object.entries(by).map(([k, m]) => [k, [...m.values()].sort((a, b) => b.count - a.count).slice(0, 3)]));
}

/**
 * A point on the track for each kill and each download, placed by time. Pickups are not marked (1.94.0): 68 of them
 * on one walk sat on 24 track points, each up to four minutes from where the thing was taken, so they showed nothing
 * and hid the rest ("clutters the map adding no value"). What was picked up stays in the visit's lists.
 */
export function marksFor(v, points) {
  const marks = [];
  if (v.landing) marks.push({ kind: 'landing', label: 'Where you landed', lat: v.landing.lat, lon: v.landing.lon, at: v.start });
  if (v.settlement) marks.push({ kind: 'settlement', label: v.place || 'Settlement', lat: v.settlement.lat, lon: v.settlement.lon, at: v.start });
  const nearest = (at) => {
    const t = ms(at); let best = null; let gap = Infinity;
    for (const p of points) { const g = Math.abs(ms(p.at) - t); if (g < gap) { gap = g; best = p; } }
    return best ? { lat: best.lat, lon: best.lon, offBy: Math.round(gap / 1000) } : null;
  };
  const add = (kind, label, at) => { const p = nearest(at); if (p) marks.push({ kind, label, at, ...p }); };
  for (const k of v.kills) add('kill', k.type, k.at);
  for (const b of v.bonds) add('kill', 'Combat bond', b.at);
  for (const p of v.received) add('download', p.label, p.at);
  return marks;
}

// ---------------------------------------------------------------------------------------------------------------
// The running module: one log, the files, the overlay
// ---------------------------------------------------------------------------------------------------------------

let APP_DIR = null; let JOURNAL_DIR = null;
// codes(place, system): the key codes read off that settlement's terminals (1.91.0). position(): where the commander
// stands right now, from the status file (1.90.0). Both are handed in, as the track and the body's size are.
const takeHooks = (g = {}) => ({
  broadcastEvent: g.broadcastEvent || null, sendOverlay: g.sendOverlay || null, track: g.track || null, liveRadius: g.liveRadius || null,
  codes: g.codes || null, position: g.position || null,
});
let hooks = takeHooks();
let log = createOnFootLog();
let prefs = { target: null };
let holdings = { locker: {}, backpack: {}, lockerAt: null, backpackAt: null };
let mtimes = { locker: 0, backpack: 0 };
let noticeTimer = null;
let cache = null; // the snapshot, until something changes

function notify() {
  cache = null;
  if (!hooks.broadcastEvent || noticeTimer) return;
  noticeTimer = setTimeout(() => {
    noticeTimer = null;
    try { hooks.broadcastEvent({ type: 'onfoot_update', quiet: true, timestamp: new Date().toISOString() }); } catch { /* best-effort */ }
  }, 400);
  if (noticeTimer.unref) noticeTimer.unref();
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }

/** Re-read the game's two inventory files when either was rewritten. Returns true when what is held changed. */
export function refreshHoldings(force = false) {
  if (!JOURNAL_DIR) return false;
  let changed = false;
  for (const [key, file] of [['locker', 'ShipLocker.json'], ['backpack', 'Backpack.json']]) {
    const full = path.join(JOURNAL_DIR, file);
    let mt = 0; try { mt = fs.statSync(full).mtimeMs; } catch { continue; }
    if (!force && mt <= mtimes[key]) continue;
    const json = readJson(full);
    if (!json) continue; // caught mid-write: the next tick reads it
    mtimes[key] = mt;
    const next = countsFrom(json);
    if (JSON.stringify(next) !== JSON.stringify(holdings[key])) changed = true;
    holdings[key] = next; holdings[`${key}At`] = json.timestamp || null;
  }
  return changed;
}

function loadPrefs() {
  const j = APP_DIR ? readJson(path.join(APP_DIR, PREFS_FILE)) : null;
  prefs = { target: j && targetById(j.target) ? j.target : null };
}
function savePrefs() {
  if (!APP_DIR) return;
  const file = path.join(APP_DIR, PREFS_FILE); const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(prefs, null, 2));
  fs.renameSync(tmp, file);
}

/**
 * Start the module. `hooks`: broadcastEvent, sendOverlay, track(body, fromIso, toIso) for the walked breadcrumbs,
 * liveRadius() for the body radius while standing on it.
 */
export function initOnFoot(appDir, journalDir, given = {}) {
  APP_DIR = appDir; JOURNAL_DIR = journalDir;
  hooks = takeHooks(given);
  log = createOnFootLog(); cache = null; mtimes = { locker: 0, backpack: 0 }; holdings = { locker: {}, backpack: {}, lockerAt: null, backpackAt: null };
  loadPrefs();
  refreshHoldings(true);
  return { target: prefs.target, kinds: Object.keys(holdings.locker).length };
}

// Only these lines are parsed on the pass over every journal; a Scan only when the body can be landed on.
const WANTED = /"event":"(?:Fileheader|LoadGame|Shutdown|Location|FSDJump|CarrierJump|ApproachSettlement|Docked|Undocked|Touchdown|Liftoff|BookTaxi|BookDropship|SuitLoadout|SwitchSuitLoadout|Disembark|Embark|Died|Bounty|FactionKillBond|UnderAttack|CollectItems|UseConsumable|DropItems|BackpackChange|MissionAccepted|MissionRedirected|MissionCompleted|MissionFailed|MissionAbandoned)"/;
const LANDABLE_SCAN = /"event":"Scan".*"Landable":true/;

/** Rebuild the whole log from the journals, oldest first. `files` is listJournalFiles() order. */
export function rebuildOnFoot(files) {
  const fresh = createOnFootLog();
  let lines = 0;
  for (const f of files || []) {
    let text = '';
    try { text = fs.readFileSync(f.fullPath, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      if (!WANTED.test(line) && !LANDABLE_SCAN.test(line)) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      fresh.feed(ev, false); lines += 1;
    }
  }
  log = fresh;
  notify();
  const s = log.state;
  return { files: (files || []).length, lines, visits: s.visits.length, quiet: s.quiet, missions: s.missions.size, open: !!s.open };
}

function overlay(msg) { if (typeof hooks.sendOverlay === 'function') { try { hooks.sendOverlay(msg); } catch { /* best-effort */ } } }

/** The missing items, when the commander steps out after a landing. */
function showList() {
  const list = prefs.target ? pickupList(prefs.target, holdings) : null;
  if (!list || list.covered) return;
  const missing = list.rows.filter((r) => r.missing > 0);
  overlay({ id: 'edcolony_onfoot_head', text: `ON FOOT · ${list.target.label}`, color: SKY, x: X_LEFT, y: Y_LIST, ttl: 20 });
  missing.slice(0, LIST_MAX).forEach((r, i) => {
    overlay({ id: `edcolony_onfoot_${i}`, text: `${r.label} ${r.have}/${r.need}${r.whereShort ? ` · ${r.whereShort}` : ''}`, color: AMBER, x: X_LEFT, y: Y_LIST + (i + 1) * LINE, ttl: 20 });
  });
}

/** One line when something on the list goes into the backpack. */
function showPickup(name) {
  const list = prefs.target ? pickupList(prefs.target, holdings) : null;
  const row = list ? list.rows.find((r) => r.name === name) : null;
  if (!row) return;
  const done = row.have >= row.need;
  overlay({ id: 'edcolony_onfoot_pick', text: `${row.label} ${row.have}/${row.need}${done ? ' ✓' : ''}`, color: done ? GREEN : AMBER, x: X_LEFT, y: Y_PICK, ttl: 6 });
  if (list.covered) overlay({ id: 'edcolony_onfoot_done', text: `Everything for ${list.target.label} is in hand`, color: GREEN, x: X_LEFT, y: Y_PICK + LINE, ttl: 10 });
}

/** Every journal batch comes through here. A catch-up batch is recorded and shown nowhere. */
export function ingestOnFootBatch(parsed) {
  const events = parsed && Array.isArray(parsed.allEvents) ? parsed.allEvents : [];
  if (!events.length) return;
  const live = !parsed.catchUp;
  for (const ev of events) log.feed(ev, live);
  let changed = false;
  for (const e of log.takeEffects()) {
    if (e.change) changed = true;
    if (e.backpack) {
      // Ahead of Backpack.json, which the game rewrites a moment later and the next tick reads.
      const k = e.backpack.name;
      holdings.backpack[k] = Math.max(0, (holdings.backpack[k] || 0) + e.backpack.delta);
      changed = true;
      if (e.backpack.delta > 0) showPickup(k);
    }
    if (e.steppedOut && e.steppedOut.kind === 'landed' && !e.steppedOut.usedSrv) showList();
    if (e.missionMet) overlay({ id: 'edcolony_onfoot_mission', text: `Mission target met${e.missionMet.returnTo ? ` · return to ${e.missionMet.returnTo}` : ''}`, color: GREEN, x: X_LEFT, y: Y_MISSION, ttl: 12 });
  }
  if (!live) cache = null; else if (changed) notify();
}

/**
 * How many of one thing the backpack holds, by the game's own name for it ("healthpack" is a medkit). Null until the
 * backpack has been read, so that nothing is called empty before it is known (1.86.0, the on-foot health warning).
 */
export function backpackCount(name) {
  const known = mtimes.backpack > 0 || holdings.backpackAt != null || Object.keys(holdings.backpack).length > 0;
  return known ? holdings.backpack[String(name).toLowerCase()] || 0 : null;
}

/** The watcher's 5-second tick: pick up a rewritten locker or backpack, and the body's size while standing on it. */
export function tickOnFoot() {
  if (refreshHoldings()) notify();
  const v = log.state.open;
  if (v && v.radius == null && typeof hooks.liveRadius === 'function') {
    try { const r = hooks.liveRadius(v.body); if (r) { v.radius = r; log.state.radii.set(v.body, r); } } catch { /* best-effort */ }
  }
}

export function setOnFootTarget(id) {
  if (id != null && !targetById(id)) throw new Error('No such target');
  prefs.target = id || null;
  savePrefs();
  notify();
  return prefs.target;
}

/** Everything the page and the 2nd Screen card show. */
export function onFootSnapshot() {
  if (cache) return cache;
  const s = log.state;
  const found = foundIndex(s.visits);
  const list = prefs.target ? pickupList(prefs.target, holdings, found) : null;
  const groups = GROUPS.map((g) => ({
    id: g.id, label: g.label,
    targets: TARGETS.filter((t) => t.group === g.id).map((t) => { const l = pickupList(t.id, holdings); return { id: t.id, label: t.label, missingKinds: l.missingKinds, covered: l.covered, ...targetPlace(t) }; }),
  }));
  cache = {
    target: list ? list.target : null,
    list,
    suggestions: suggestTargets(s.worn),
    groups,
    worn: s.worn,
    holdings: { lockerAt: holdings.lockerAt, backpackAt: holdings.backpackAt, kinds: new Set([...Object.keys(holdings.locker), ...Object.keys(holdings.backpack)]).size, inBackpack: Object.values(holdings.backpack).reduce((n, c) => n + c, 0) },
    now: s.open ? visitSummary({ ...s.open, missions: [...s.missions.values()].filter((m) => s.open.targetMet.includes(m.id) || (m.status === 'active' && ((m.targetFaction && m.targetFaction === s.open.faction) || (m.destination && m.destination === s.open.place)))).map((m) => m.id) }, s.missions) : null,
    // The key codes read off this settlement's terminals, the latest room first (1.91.0). Null when none is on file.
    codes: s.open && s.open.place ? codesFor(s.open.place, s.open.system) : null,
    visits: s.visits.slice(-VISITS_SHOWN).reverse().map((v) => visitSummary(v, s.missions)),
    visitsOnFile: s.visits.length, quietWalks: s.quiet,
    totals: totalsOf(s.visits, s.missions),
    source: SOURCE,
  };
  return cache;
}

/** One visit with its walked track and a mark for each thing that happened. Null when there is no such visit. */
export function onFootVisit(id) {
  const s = log.state;
  const v = (s.open && s.open.id === id) ? s.open : s.visits.find((x) => x.id === id);
  if (!v) return null;
  let points = [];
  if (typeof hooks.track === 'function' && v.body) {
    try { points = hooks.track(v.body, v.start, v.end || new Date().toISOString()) || []; } catch { points = []; }
  }
  return {
    visit: visitSummary(v, s.missions),
    radius: v.radius ?? s.radii.get(v.body) ?? null,
    points: points.map((p) => ({ at: p.at, lat: p.lat, lon: p.lon })),
    marks: marksFor(v, points),
  };
}

function codesFor(place, system) {
  if (typeof hooks.codes !== 'function') return null;
  try { return hooks.codes(place, system) || null; } catch { return null; }
}

/** Something outside the journal changed what the picture shows (a terminal was read): build it again and say so. */
export function touchOnFoot() { notify(); }

const EARLIER_SHOWN = 6; // earlier visits to the same place drawn under the live walk

/**
 * The walk in progress, for the live map (1.90.0): the open visit with its track and marks, where the commander
 * stands right now with the heading, and the tracks and download spots of earlier visits to the same place. Null when
 * nobody is on the ground.
 */
export function onFootLive() {
  const s = log.state;
  const v = s.open;
  if (!v) return null;
  const one = onFootVisit(v.id);
  if (!one) return null;
  let here = null;
  if (typeof hooks.position === 'function') {
    try {
      const p = hooks.position();
      // Only a position on this body, on foot or in the SRV: the ship's own position in flight is not the walk.
      if (p && p.lat != null && p.lon != null && (p.onFoot || p.inSrv) && (!p.body || !v.body || p.body === v.body)) here = { lat: p.lat, lon: p.lon, heading: p.heading ?? null, inSrv: !!p.inSrv };
    } catch { here = null; }
  }
  const earlier = [];
  if (v.place && v.body && typeof hooks.track === 'function') {
    const before = s.visits.filter((x) => x.id !== v.id && x.kind === 'landed' && x.place === v.place && x.body === v.body && x.end).slice(-EARLIER_SHOWN);
    for (const x of before) {
      let points = [];
      try { points = hooks.track(x.body, x.start, x.end) || []; } catch { points = []; }
      if (!points.length) continue;
      earlier.push({
        id: x.id, start: x.start,
        points: points.map((p) => ({ at: p.at, lat: p.lat, lon: p.lon })),
        marks: marksFor(x, points).filter((m) => m.kind === 'download'),
      });
    }
  }
  return { ...one, here, earlier };
}

/** For tests: the module's own log, holdings and target, set directly. */
export function _setOnFootForTest({ logInstance, held, target, given } = {}) {
  if (logInstance) log = logInstance;
  if (held) holdings = { locker: held.locker || {}, backpack: held.backpack || {}, lockerAt: null, backpackAt: null };
  if (target !== undefined) prefs.target = target;
  if (given) hooks = takeHooks(given);
  cache = null;
}
