// server/journal/terminals.js
//
// Key codes read off settlement terminals (1.91.0). The game writes nothing about a terminal to its journal: the
// rooms, the lockers and their key codes exist only on the screen. When the commander presses F10 on a terminal's
// Facilities screen, the co-pilot's screenshot reader (server/ai/copilotShots.js) reads the lockers of the room
// that is selected and the key code printed under each, and this keeps them for that settlement, each with when it
// was read. Whether a code is the same on a later visit is not known: the date is shown with it.
//
// Kept in settlement-terminals.json beside the app. A file there that cannot be read is copied aside once and never
// written over.
//
// Since 1.94.0 the same file keeps what the commander adds on the ground, all of it extra fields on what was there:
//   - a locker ticked off as done (`doneAt`), until it is unticked or the settlement's marks are cleared;
//   - where the commander stood when they ticked it (`pin`): the journal names neither the container an item came
//     from nor the room, so one tick is how a locker gets a place on the map. The latest tick made on foot there
//     wins, so a pin set from across the room is put right the next time the locker is ticked at its door;
//   - where each terminal shot was taken (`terminals` on the settlement): one terminal lists every room of the
//     settlement, so a shot places the terminal and not the room it shows.

import fs from 'node:fs';
import path from 'node:path';

export const TERMINALS_FILE = 'settlement-terminals.json';
const VERSION = 1;
const ROOMS_KEPT = 40;       // rooms kept for one settlement, the latest read first
const SETTLEMENTS_KEPT = 300;
const TERMINALS_KEPT = 20;   // terminal spots kept for one settlement
/** Two shots this near each other, in metres, were taken at the same terminal. */
export const SAME_TERMINAL_M = 10;

const RAD = Math.PI / 180;
const isSpot = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon);
/** Metres between two spots on a body of the given radius. */
function metresApart(a, b, radius) {
  const dLat = (b.lat - a.lat) * RAD; const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)));
}

let FILE = null;
let data = { version: VERSION, settlements: {} };
let writable = true;

const lc = (x) => String(x || '').trim().toLowerCase();
const keyOf = (name, system) => `${lc(system)}|${lc(name)}`;
const roomKey = (building, room) => `${lc(building)}|${lc(room)}`;

/** Read what is on file. Returns how much there is, and whether the file could be read. */
export function initTerminals(appDir) {
  FILE = appDir ? path.join(appDir, TERMINALS_FILE) : null;
  data = { version: VERSION, settlements: {} };
  writable = true;
  if (!FILE) return { settlements: 0, readable: true };
  let text;
  try { text = fs.readFileSync(FILE, 'utf8'); } catch { return { settlements: 0, readable: true }; } // no file yet
  try {
    const j = JSON.parse(text);
    if (j && typeof j === 'object' && j.settlements && typeof j.settlements === 'object') {
      data = { version: VERSION, settlements: j.settlements };
      return { settlements: Object.keys(data.settlements).length, readable: true };
    }
  } catch { /* not JSON: kept below */ }
  // Not something this build can read: keep it as it is, beside itself, and leave it alone.
  writable = false;
  try { const aside = FILE.replace(/\.json$/, '.unreadable-backup.json'); if (!fs.existsSync(aside)) fs.copyFileSync(FILE, aside); } catch { /* it stays where it is either way */ }
  return { settlements: 0, readable: false };
}

function save() {
  if (!FILE || !writable) return false;
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, FILE);
  return true;
}

/**
 * Keep one reading: the lockers of one room of one settlement. A locker read with its key code replaces what was
 * kept for it; one read with no code printed keeps the code it had, with the date that code was read. A tick and a
 * pin already on a locker stay. With `t.pos` ({ lat, lon, radius }: where the commander stood when the shot was
 * taken) the terminal's own spot is kept too. Returns the room as it now stands, or null when the reading had
 * nothing to keep.
 */
export function noteTerminal(t) {
  if (!t || !t.settlement || !Array.isArray(t.lockers) || !t.lockers.length) return null;
  const at = t.seenAt || new Date().toISOString();
  const key = keyOf(t.settlement, t.system);
  const place = data.settlements[key] || (data.settlements[key] = { name: String(t.settlement), system: t.system || null, body: t.body || null, rooms: [] });
  if (t.body && !place.body) place.body = t.body;
  const rk = roomKey(t.building, t.room);
  let room = place.rooms.find((r) => roomKey(r.building, r.room) === rk);
  if (!room) { room = { building: t.building || null, room: t.room || null, at, lockers: [] }; place.rooms.push(room); }
  room.at = at;
  for (const l of t.lockers) {
    if (!l || !l.name) continue;
    const had = room.lockers.find((x) => lc(x.name) === lc(l.name));
    if (!had) room.lockers.push({ name: String(l.name), code: l.code || null, at: l.code ? at : null });
    else if (l.code) Object.assign(had, { code: l.code, at });
  }
  if (isSpot(t.pos)) {
    const spots = Array.isArray(place.terminals) ? place.terminals : (place.terminals = []);
    const same = spots.find((s) => (t.pos.radius ? metresApart(s, t.pos, t.pos.radius) <= SAME_TERMINAL_M : s.lat === t.pos.lat && s.lon === t.pos.lon));
    if (same) same.at = at; // read there again: the spot it was first given stays
    else spots.push({ lat: t.pos.lat, lon: t.pos.lon, at });
    if (spots.length > TERMINALS_KEPT) spots.splice(0, spots.length - TERMINALS_KEPT);
  }
  place.at = at;
  place.rooms.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (place.rooms.length > ROOMS_KEPT) place.rooms.length = ROOMS_KEPT;
  const keys = Object.keys(data.settlements);
  if (keys.length > SETTLEMENTS_KEPT) {
    keys.sort((a, b) => String(data.settlements[b].at || '').localeCompare(String(data.settlements[a].at || '')));
    for (const k of keys.slice(SETTLEMENTS_KEPT)) delete data.settlements[k];
  }
  try { save(); } catch (e) { console.error('[Terminals] save failed:', e && e.message); }
  return { settlement: place.name, building: room.building, room: room.room, at: room.at, lockers: room.lockers.map((l) => ({ ...l })) };
}

/**
 * What is on file for a settlement, the latest room first: { name, rooms: [{ building, room, at, lockers }] }, or
 * null. With no system given, the settlement of that name read most recently.
 */
export function terminalsAt(name, system = null) {
  const place = placeFor(name, system);
  if (!place || !place.rooms.length) return null;
  return {
    name: place.name, system: place.system || null,
    rooms: place.rooms.map((r) => ({ building: r.building, room: r.room, at: r.at, lockers: r.lockers.map((l) => ({ ...l, ...(l.pin ? { pin: { ...l.pin } } : {}) })) })),
    terminals: (Array.isArray(place.terminals) ? place.terminals : []).filter(isSpot).map((s) => ({ lat: s.lat, lon: s.lon, at: s.at || null })),
  };
}

/** The settlement's own record: by name and system, or with no system the one of that name read most recently. */
function placeFor(name, system = null) {
  if (!name) return null;
  const exact = system ? data.settlements[keyOf(name, system)] : null;
  if (exact) return exact;
  return Object.values(data.settlements).filter((p) => lc(p.name) === lc(name)).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0] || null;
}

/**
 * Tick one locker off as done, or untick it (1.94.0). `pos` ({ lat, lon }) is where the commander stands, given only
 * when they are on foot at this settlement: a tick made there pins the locker to that spot, and a later one moves the
 * pin. Unticking leaves the pin where it is. Returns the settlement as terminalsAt() gives it, or null when there is
 * no such locker on file.
 */
export function markLocker({ settlement, system = null, building = null, room = null, name, done = true, at = null, pos = null } = {}) {
  const place = placeFor(settlement, system);
  if (!place || !name) return null;
  const rk = roomKey(building, room);
  const r = place.rooms.find((x) => roomKey(x.building, x.room) === rk);
  const locker = r ? r.lockers.find((x) => lc(x.name) === lc(name)) : null;
  if (!locker) return null;
  const when = at || new Date().toISOString();
  if (done) {
    locker.doneAt = when;
    if (isSpot(pos)) locker.pin = { lat: pos.lat, lon: pos.lon, at: when };
  } else {
    delete locker.doneAt;
  }
  try { save(); } catch (e) { console.error('[Terminals] save failed:', e && e.message); }
  return terminalsAt(place.name, place.system);
}

/** Untick every locker of one settlement. The pins stay: where a locker stands has not changed. Returns how many were ticked. */
export function clearLockerMarks(settlement, system = null) {
  const place = placeFor(settlement, system);
  if (!place) return 0;
  let n = 0;
  for (const r of place.rooms) for (const l of r.lockers) { if (l.doneAt) { delete l.doneAt; n += 1; } }
  if (n) { try { save(); } catch (e) { console.error('[Terminals] save failed:', e && e.message); } }
  return n;
}

/** A locker's name as short as it can be said: "INDUSTRIAL LOCKER 3" is "LOCKER 3" beside its room's name. */
export const shortLocker = (name) => String(name || '').replace(/^.*\b(LOCKER\s+\S+)\s*$/i, '$1').toUpperCase();

/** One room's key codes as lines for the in-game overlay: a heading, then the lockers that have a code, four to a line. */
export function overlayLinesFor(room) {
  if (!room) return [];
  const coded = room.lockers.filter((l) => l.code);
  const head = `KEY CODES${room.room ? ` · ${String(room.room).toUpperCase()}` : ''}`;
  if (!coded.length) return [`${head}: none printed on that screen`];
  const lines = [head];
  for (let i = 0; i < coded.length; i += 4) lines.push(coded.slice(i, i + 4).map((l) => `${shortLocker(l.name)} ${l.code}`).join('   '));
  return lines;
}

/** Where the key codes show on the overlay's 1280 by 960 canvas: down the left, under the on-foot pickup lines. */
export const CODES_PLACE = { x: 40, y: 470, line: 26, lines: 4, seconds: 20 };

/**
 * The overlay messages for one room: always the same four ids, so a later reading replaces an earlier one line for
 * line, and a line the new reading does not use is cleared (empty text clears a message).
 */
export function overlayMessagesFor(room) {
  const lines = overlayLinesFor(room).slice(0, CODES_PLACE.lines);
  if (!lines.length) return [];
  const out = [];
  for (let i = 0; i < CODES_PLACE.lines; i += 1) {
    out.push({
      id: `edcolony_terminal_${i}`, text: lines[i] || '', color: i === 0 ? '#38bdf8' : '#ffffff',
      x: CODES_PLACE.x, y: CODES_PLACE.y + i * CODES_PLACE.line, ttl: lines[i] ? CODES_PLACE.seconds : 1,
    });
  }
  return out;
}
