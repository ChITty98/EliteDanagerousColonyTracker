// server/journal/daylight.js
//
// Light or dark at a place on a body (1.95.0): what is kept, and what is read.
//
// The commander taps Light or Dark on the 2nd Screen. The tap keeps the time, the body and the position the game
// gives in its status file, and nothing else: no typing, no screenshot, no call to anything outside the app. From
// those marks and from the journal's own scans the arithmetic in daylightModel.js says whether a place on that body
// is light or dark now, and when that may change: only what every way the light could move there agrees on.
//
// Kept on disk: the marks, in daylight-marks.json beside the app. A file there that cannot be read is copied aside
// once and never written over.
// Not kept: how each body turns and travels (Scan, ScanBaryCentre), where each surface place is
// (ApproachSettlement) and the system the commander is in (Location, FSDJump, CarrierJump). Those are read from
// every journal at each start and from live events after it. The app's large state file is never read here: the
// card asks again every half minute.

import fs from 'node:fs';
import path from 'node:path';
import { figuresFromScan, figuresFromBary, hypothesesFor, fitMarks, judge, sunOf, degreesApart, SAME_PLACE_DEG } from './daylightModel.js';

export const MARKS_FILE = 'daylight-marks.json';
const VERSION = 1;
const MARKS_KEPT = 5000;
/** A mark is taken from this height above the ground or lower, in metres. A starting figure. */
export const MARK_MAX_ALT_M = 5000;
/**
 * The other button, at the same place, this soon after the last tap there: a slip of the finger, and the new tap
 * takes the old one's place. (Left as two marks they would read as the light changing between them.) A starting figure.
 */
export const SLIP_MS = 120000;
const PLACES_SHOWN = 40;

let FILE = null;
let writable = true;
let marks = [];
let systems = new Map(); // SystemAddress -> { name, bodies: Map(BodyID -> figures), names: Map(body name, lower case -> BodyID) }
let places = new Map();  // MarketID -> { marketId, name, systemAddress, body, lat, lon, at }
let current = null;      // the system the commander is in: { name, address }
let deps = {};
let stamp = 0;           // moves whenever a mark or a scan changes what an estimate rests on
let cache = new Map();   // body key -> { stamp, model, fitted }

const lc = (x) => String(x || '').trim().toLowerCase();
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const bodyKey = (address, body) => `${address}|${lc(body)}`;
const isMark = (m) => !!m && typeof m === 'object' && (m.kind === 'light' || m.kind === 'dark') && num(m.lat) != null && num(m.lon) != null
  && typeof m.at === 'string' && Number.isFinite(Date.parse(m.at)) && m.systemAddress != null && typeof m.body === 'string' && !!m.body;

/**
 * Read the marks on file. `given` = { broadcastEvent, position, changed }:
 *   position()      where the game puts the commander on a body: { lat, lon, body, radius, altitude } or null
 *   changed()       called after a mark is kept or taken back
 * Returns how many marks there are, and whether the file could be read.
 */
export function initDaylight(appDir, given = {}) {
  FILE = appDir ? path.join(appDir, MARKS_FILE) : null;
  deps = given || {};
  marks = []; writable = true; systems = new Map(); places = new Map(); cache = new Map(); current = null; stamp += 1;
  if (!FILE) return { marks: 0, readable: true };
  let text;
  try { text = fs.readFileSync(FILE, 'utf8'); } catch { return { marks: 0, readable: true }; } // no file yet
  try {
    const j = JSON.parse(text);
    if (j && typeof j === 'object' && Array.isArray(j.marks)) {
      marks = j.marks.filter(isMark);
      return { marks: marks.length, readable: true };
    }
  } catch { /* not JSON: kept below */ }
  // Not something this build can read: keep it as it is, beside itself, and leave it alone.
  writable = false;
  try { const aside = FILE.replace(/\.json$/, '.unreadable-backup.json'); if (!fs.existsSync(aside)) fs.copyFileSync(FILE, aside); } catch { /* it stays where it is either way */ }
  return { marks: 0, readable: false };
}

function save() {
  if (!FILE || !writable) return false;
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: VERSION, marks }));
  fs.renameSync(tmp, FILE);
  return true;
}

function systemOf(address, name) {
  const key = String(address);
  let s = systems.get(key);
  if (!s) { s = { name: name || null, bodies: new Map(), names: new Map() }; systems.set(key, s); }
  if (name && !s.name) s.name = name;
  return s;
}

/** One journal line: a scan, a pair's shared centre, an approach to a surface place, or an arrival in a system. True when it was one of those. */
function note(ev) {
  if (!ev || !ev.event) return false;
  if (ev.event === 'Location' || ev.event === 'FSDJump' || ev.event === 'CarrierJump') {
    if (ev.SystemAddress == null) return false;
    current = { name: ev.StarSystem || null, address: ev.SystemAddress };
    return true;
  }
  if (ev.event === 'Scan') {
    if (ev.SystemAddress == null || ev.BodyID == null) return false;
    const s = systemOf(ev.SystemAddress, ev.StarSystem);
    const f = figuresFromScan(ev, s.bodies.get(ev.BodyID) || null);
    s.bodies.set(ev.BodyID, f);
    if (f.name) s.names.set(lc(f.name), ev.BodyID);
    return true;
  }
  if (ev.event === 'ScanBaryCentre') {
    if (ev.SystemAddress == null || ev.BodyID == null) return false;
    const f = figuresFromBary(ev);
    if (f) systemOf(ev.SystemAddress, ev.StarSystem).bodies.set(ev.BodyID, f);
    return !!f;
  }
  if (ev.event === 'ApproachSettlement') {
    if (ev.MarketID == null || ev.SystemAddress == null || !ev.BodyName || num(ev.Latitude) == null || num(ev.Longitude) == null) return false;
    places.set(String(ev.MarketID), {
      marketId: ev.MarketID, name: ev.Name_Localised || ev.Name || null, systemAddress: ev.SystemAddress, body: ev.BodyName,
      lat: ev.Latitude, lon: ev.Longitude, at: ev.timestamp || null,
    });
    return true;
  }
  return false;
}

const WANTED = /"event":"(?:Scan|ScanBaryCentre|ApproachSettlement)"/;
// An arrival line is long (every faction of the system): the two things wanted from it are picked out, not parsed.
const ARRIVAL = /"event":"(?:Location|FSDJump|CarrierJump)"/;
const ADDRESS = /"SystemAddress":(\d+)/;
const SYSTEM = /"StarSystem":"([^"]*)"/;

/** Read every journal, oldest first, for how bodies turn and where surface places are. `files` is listJournalFiles() order. */
export function rebuildDaylight(files, readFile = (p) => fs.readFileSync(p, 'utf8')) {
  systems = new Map(); places = new Map(); cache = new Map(); current = null; stamp += 1;
  let n = 0;
  for (const f of files || []) {
    let text = '';
    try { text = readFile(f.fullPath || f); } catch { continue; }
    n += 1;
    for (const line of text.split('\n')) {
      if (ARRIVAL.test(line)) {
        const a = ADDRESS.exec(line); const s = SYSTEM.exec(line);
        if (a) current = { name: s ? s[1] : null, address: Number(a[1]) };
        continue;
      }
      if (!WANTED.test(line)) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      note(ev);
    }
  }
  let bodies = 0; for (const s of systems.values()) bodies += s.bodies.size;
  return { files: n, systems: systems.size, bodies, places: places.size };
}

/** Live journal lines, a catch-up batch included: a scan made with the app closed was still made. */
export function ingestDaylightBatch(parsed) {
  let any = false;
  for (const ev of (parsed && parsed.allEvents) || []) if (note(ev)) any = true;
  if (any) stamp += 1;
}

/** "Fixture System 2 f" in Fixture System reads "2 f". */
function shortBody(body, systemName) {
  const b = String(body || ''); const s = String(systemName || '');
  return s && b.toLowerCase().startsWith(`${s.toLowerCase()} `) ? b.slice(s.length + 1) : b;
}

function marksOn(address, body) {
  const key = bodyKey(address, body);
  return marks.filter((m) => bodyKey(m.systemAddress, m.body) === key);
}

/** The ways the light could move over a body and the marks set against them, worked out once until something changes. */
function worked(address, body) {
  const key = bodyKey(address, body);
  const had = cache.get(key);
  if (had && had.stamp === stamp) return had;
  const sys = systems.get(String(address)) || null;
  const id = sys ? sys.names.get(lc(body)) : null;
  const figures = sys && id != null ? sys.bodies.get(id) : null;
  const model = hypothesesFor(figures || null, sys ? sys.bodies : new Map());
  const own = marksOn(address, body);
  const now = { stamp, model, marks: own, fitted: model.hyps.length ? fitMarks(model.hyps, own) : null };
  cache.set(key, now);
  return now;
}

/**
 * Light or dark at a place on a body at a moment, with what it rests on:
 *   { state, why, missing, change, sure, still, dayHours, marksOnBody, marksLeftOut, last }
 * `why` is the model's reason when the scans cannot carry an estimate ('no-scan', 'no-rotation', 'no-parents',
 * 'no-star', 'missing-scan' with `missing`), 'no-marks', 'pole', or null. `last` is the newest mark at that place:
 * { id, kind, at, replaced } (`replaced`: the kind of the tap it took the place of, or null).
 */
function estimateFor(address, body, lat, lon, atMs) {
  const w = worked(address, body);
  const here = { lat, lon };
  let last = null;
  for (const m of w.marks) if (degreesApart(m, here) <= SAME_PLACE_DEG && (!last || m.at > last.at)) last = m;
  const out = {
    state: 'unknown', why: null, missing: [], change: null, sure: null, still: false, dayHours: null,
    marksOnBody: w.marks.length, marksLeftOut: 0, last: last ? { id: last.id, kind: last.kind, at: last.at, replaced: last.replaced || null } : null,
  };
  if (!w.model.hyps.length) { out.why = w.model.why; out.missing = w.model.missing; return out; }
  const r = judge(w.fitted, lat, lon, atMs);
  return { ...out, state: r.state, why: r.why, change: r.change, sure: r.sure, still: r.still, dayHours: r.dayHours, marksLeftOut: r.marksLeftOut };
}

const tell = () => {
  if (typeof deps.broadcastEvent === 'function') { try { deps.broadcastEvent({ type: 'daylight_update' }); } catch { /* best-effort */ } }
  if (typeof deps.changed === 'function') { try { deps.changed(); } catch { /* best-effort */ } }
};

/**
 * Keep a mark. With nothing but `kind` it is made where the game puts the commander at this moment. With `marketId`
 * it is made at a surface place the journal has given a position for, at `at` (an ISO time, not in the future) or now:
 * for a landing the commander tells of afterwards.
 * Returns { mark, replaced } or { error }. `replaced` is the tap this one took the place of (see SLIP_MS), or null.
 */
export function markDaylight({ kind, marketId = null, at = null } = {}, nowMs = Date.now()) {
  if (kind !== 'light' && kind !== 'dark') return { error: 'A mark is light or dark.' };
  if (!writable) return { error: `${MARKS_FILE} could not be read, so it is left alone and no mark is kept.` };
  let when = nowMs;
  if (at != null) {
    when = Date.parse(at);
    if (!Number.isFinite(when) || when > nowMs + 60000) return { error: 'That time cannot be used.' };
  }
  let m;
  if (marketId != null) {
    const p = places.get(String(marketId));
    if (!p) return { error: 'The journal gives no position for that place.' };
    const sys = systems.get(String(p.systemAddress));
    m = { systemAddress: p.systemAddress, system: sys ? sys.name : null, body: p.body, lat: p.lat, lon: p.lon, altitude: null, radius: null, marketId: p.marketId, how: 'place' };
  } else {
    if (at != null) return { error: 'A mark for an earlier time needs the place it was made at.' };
    const sys = current;
    const pos = deps.position ? deps.position() : null;
    if (!pos || num(pos.lat) == null || num(pos.lon) == null || !pos.body) return { error: 'The game gives no position on a body right now.' };
    if (!sys || sys.address == null) return { error: 'The system the commander is in is not known yet.' };
    if (num(pos.altitude) != null && pos.altitude > MARK_MAX_ALT_M) return { error: `Too high to mark: come below ${MARK_MAX_ALT_M / 1000} km.` };
    m = { systemAddress: sys.address, system: sys.name || null, body: pos.body, lat: pos.lat, lon: pos.lon, altitude: num(pos.altitude), radius: num(pos.radius), marketId: null, how: 'here' };
  }
  const mark = { id: `m${when.toString(36)}${Math.random().toString(36).slice(2, 7)}`, at: new Date(when).toISOString(), kind, ...m };
  // A slip of the finger: only a tap made now can be one, and only against the last tap at that place.
  let replaced = null;
  if (at == null) {
    const key = bodyKey(mark.systemAddress, mark.body);
    for (let i = marks.length - 1; i >= 0; i--) { // kept in time order: the newest are last
      const o = marks[i];
      const since = when - Date.parse(o.at);
      if (since > SLIP_MS) break;
      if (since < 0 || bodyKey(o.systemAddress, o.body) !== key || degreesApart(o, mark) > SAME_PLACE_DEG) continue;
      if (o.kind !== kind) { replaced = { id: o.id, kind: o.kind, at: o.at }; marks.splice(i, 1); mark.replaced = o.kind; }
      break;
    }
  }
  marks.push(mark);
  marks.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  if (marks.length > MARKS_KEPT) marks.splice(0, marks.length - MARKS_KEPT);
  stamp += 1;
  save();
  tell();
  return { mark, replaced };
}

/** Take a mark back. True when it was there. */
export function removeDaylightMark(id) {
  if (!writable) return false;
  const i = marks.findIndex((m) => m.id === id);
  if (i < 0) return false;
  marks.splice(i, 1);
  stamp += 1;
  save();
  tell();
  return true;
}

/**
 * The surface place on file that a position on a body is at: the nearest one on that body within SAME_PLACE_DEG (the
 * same reach by which two marks count as made at one place). Its name, or null away from every place on file.
 */
function placeAt(address, body, lat, lon) {
  let best = null; let near = Infinity;
  for (const p of places.values()) {
    if (String(p.systemAddress) !== String(address) || lc(p.body) !== lc(body)) continue;
    const d = degreesApart(p, { lat, lon });
    if (d <= SAME_PLACE_DEG && d < near) { best = p; near = d; }
  }
  return best && best.name ? best.name : null;
}

/**
 * What the 2nd Screen's card shows: where the commander is on a body and what is known of the light there, and the
 * surface places of this system that are on a body with a mark.
 *
 * Light and dark belong to a place, never to a body: one side of a body is lit while the other is not. So `here`
 * carries `place`, the name of the place on file the commander is at (null away from all of them), and the card
 * heads its two buttons with that place. The body is named only as where the place is. (1.97.1)
 */
export function daylightSnapshot(nowMs = Date.now()) {
  const sys = current;
  const pos = deps.position ? deps.position() : null;
  const out = { system: sys ? sys.name || null : null, here: null, places: [], maxAltitude: MARK_MAX_ALT_M, readable: writable };
  if (!sys || sys.address == null) return out;
  if (pos && num(pos.lat) != null && num(pos.lon) != null && pos.body) {
    const alt = num(pos.altitude);
    out.here = {
      body: pos.body, short: shortBody(pos.body, sys.name), lat: pos.lat, lon: pos.lon, altitude: alt,
      place: placeAt(sys.address, pos.body, pos.lat, pos.lon),
      canMark: writable && (alt == null || alt <= MARK_MAX_ALT_M),
      ...estimateFor(sys.address, pos.body, pos.lat, pos.lon, nowMs),
    };
  }
  const marked = new Set(marks.filter((m) => String(m.systemAddress) === String(sys.address)).map((m) => lc(m.body)));
  for (const p of places.values()) {
    if (String(p.systemAddress) !== String(sys.address) || !marked.has(lc(p.body))) continue;
    const e = estimateFor(p.systemAddress, p.body, p.lat, p.lon, nowMs);
    out.places.push({ marketId: p.marketId, name: p.name, body: shortBody(p.body, sys.name), state: e.state, why: e.why, change: e.change, sure: e.sure, still: e.still, last: e.last });
  }
  out.places.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  if (out.places.length > PLACES_SHOWN) out.places.length = PLACES_SHOWN;
  return out;
}

/** Light or dark at a surface place by its market id, for the arrival briefing. Null when the journal gives it no position. */
export function daylightAt(marketId, nowMs = Date.now()) {
  if (marketId == null) return null;
  const p = places.get(String(marketId));
  if (!p) return null;
  const sys = systems.get(String(p.systemAddress));
  const e = estimateFor(p.systemAddress, p.body, p.lat, p.lon, nowMs);
  return { body: shortBody(p.body, sys ? sys.name : null), state: e.state, why: e.why, change: e.change, sure: e.sure, still: e.still, dayHours: e.dayHours, marksOnBody: e.marksOnBody, last: e.last };
}

/**
 * What an estimate for a body rests on, for checking it: the scan figures of the body and of what it circles, every
 * way the light could move there, and its marks. `body` is a body name, or null for the one the commander is on.
 */
export function daylightDiagnostics(body = null) {
  const sys = current;
  const pos = deps.position ? deps.position() : null;
  const name = body || (pos && pos.body) || null;
  const out = { system: sys ? sys.name || null : null, body: name, systems: systems.size, places: places.size, marks: marks.length };
  if (!sys || sys.address == null || !name) return out;
  const s = systems.get(String(sys.address)) || null;
  const id = s ? s.names.get(lc(name)) : null;
  const figures = s && id != null ? s.bodies.get(id) : null;
  const w = worked(sys.address, name);
  const hours = (h) => (h.rate ? Math.round((360 / Math.abs(h.rate) / 3600) * 1000) / 1000 : null);
  const to = (x, places) => (x == null ? null : Math.round(x * 10 ** places) / 10 ** places);
  // Where the sun can be under one kept way at the moment of the newest mark: how far north or south of the
  // equator, and the stretches of longitude it can be over (middle and half-width), in degrees.
  const sun = (f) => { const u = sunOf(f); return { latFrom: to(u.latFrom, 1), latTo: to(u.latTo, 1), lon: u.lon.map((r) => ({ mid: to(r.mid, 1), half: to(r.half, 1) })) }; };
  return {
    ...out,
    figures: figures || null,
    circles: figures && Array.isArray(figures.parents) ? figures.parents.map((n) => ({ ...n, figures: s.bodies.get(n.id) || null })) : [],
    stars: s ? [...s.bodies.values()].filter((f) => f.star).map((f) => ({ id: f.id, name: f.name, parents: f.parents, radius: f.radius })) : [],
    why: w.model.why, missing: w.model.missing,
    ways: w.model.hyps.map((h) => ({ level: h.level, sense: h.sense, still: h.still, dayHours: hours(h), towardHigherLongitudes: h.still ? null : h.rate > 0, tiltDeg: to(h.dmax, 2), extraDeg: to(h.extra, 3), leadDeg: to(h.lead, 3), creepDegPerDay: to(h.creep * 86400, 4), heightDegPerDay: to(h.drate * 86400, 4) })),
    onePlaceSeenBothWays: w.fitted ? w.fitted.flipped : false,
    kept: w.fitted ? w.fitted.kept.map((f) => ({ level: f.h.level, sense: f.h.sense, still: f.h.still, dayHours: hours(f.h), towardHigherLongitudes: f.h.still ? null : f.h.rate > 0, used: f.used, leftOut: f.skipped, sun: sun(f) })) : [],
    marksOnBody: w.marks.map((m) => ({ id: m.id, at: m.at, kind: m.kind, lat: m.lat, lon: m.lon, altitude: m.altitude, how: m.how, marketId: m.marketId, replaced: m.replaced || null })),
    placesOnBody: [...places.values()].filter((p) => String(p.systemAddress) === String(sys.address) && lc(p.body) === lc(name)).map((p) => ({ marketId: p.marketId, name: p.name, lat: p.lat, lon: p.lon })),
  };
}

/** For tests: what is held, without the disk. */
export function daylightHeld() {
  return { marks: marks.map((m) => ({ ...m })), systems: systems.size, places: places.size, system: current ? { ...current } : null, writable };
}
