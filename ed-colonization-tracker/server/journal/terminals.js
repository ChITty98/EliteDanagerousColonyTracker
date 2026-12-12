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

import fs from 'node:fs';
import path from 'node:path';

export const TERMINALS_FILE = 'settlement-terminals.json';
const VERSION = 1;
const ROOMS_KEPT = 40;       // rooms kept for one settlement, the latest read first
const SETTLEMENTS_KEPT = 300;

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
 * kept for it; one read with no code printed keeps the code it had, with the date that code was read. Returns the
 * room as it now stands, or null when the reading had nothing to keep.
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
  if (!name) return null;
  let place = system ? data.settlements[keyOf(name, system)] : null;
  if (!place) {
    place = Object.values(data.settlements).filter((p) => lc(p.name) === lc(name)).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0] || null;
  }
  if (!place || !place.rooms.length) return null;
  return { name: place.name, system: place.system || null, rooms: place.rooms.map((r) => ({ building: r.building, room: r.room, at: r.at, lockers: r.lockers.map((l) => ({ ...l })) })) };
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
