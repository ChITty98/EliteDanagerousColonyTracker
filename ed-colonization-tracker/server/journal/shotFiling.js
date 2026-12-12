// server/journal/shotFiling.js
//
// Where an in-game F10 screenshot is filed, and which gallery photo is which shot (1.63.2).
//
// Two rules were wrong, and both let a screenshot land in a body's pictures that had no business there:
//
//   1. FILING. An F10 that no "Record this spot" claimed was filed under the nearest body the journal named
//      (v1.36.0, when an F10 was only ever a postcard). Since 1.62.0 F10 is also how the co-pilot is shown
//      things, so a cockpit shot of the carrier became a picture of body 2 b — and a shot taken docked was
//      filed under a "body" named after the station. Now only a claimed shot goes into a body's or system's
//      pictures; every other one goes to that system's F10 roll, carrying where the journal said it was taken.
//
//   2. IDENTITY. A shot was known by its file name alone, and the game reuses file names: 31 of the 60 names
//      in one commander's journals were written more than once (Screenshot_0027.bmp was a deposit on body 1 a
//      on 3 Sep and a deposit on 2 f on 4 Sep). The start-up sweep paired a September journal event with
//      whatever file carried that name today, and filed a picture of 2 f under 1 a. A shot is now its file
//      name AND its time — on the gallery entry (shotFile / shotAt), in the sweep, and at the deposit lookup.
//
// Pure: no file access, no clock. server.mjs supplies the journal events, the gallery and the state.

export const SHOT_PAIR_WINDOW_MS = 2 * 60 * 1000;
export const SIGHTING_CLAIM_WINDOW_MS = 3 * 60 * 1000;

const lower = (v) => String(v ?? '').toLowerCase();
const ms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };

/** "\\ED_Pictures\\Screenshot_0027.bmp" → "Screenshot_0027.bmp". */
export function shotBaseName(filename) {
  return String(filename || '').replace(/\\/g, '/').split('/').pop() || '';
}

// ---- gallery keys ----
export const systemPoolKey = (system) => `system:${lower(system)}`;
export const bodyPoolKey = (system, body) => `${systemPoolKey(system)}:body:${lower(body)}`;
export const stationPoolKey = (system, station) => `${systemPoolKey(system)}:station:${lower(station)}`;
/** The system's F10 roll: every in-game screenshot taken there that no Record-this-spot claimed. */
export const f10RollKey = (system) => `${systemPoolKey(system)}:f10`;
export function isF10RollKey(key) {
  const k = String(key || '');
  return /^system:.+:f10$/.test(k) && !/:(body|station):/.test(k);
}
/** { system (lowercased), kind: 'system' | 'body' | 'station' | 'roll', name } for a gallery key, or null. */
export function parseGalleryKey(key) {
  const k = String(key || '');
  if (!k.startsWith('system:')) return null;
  if (isF10RollKey(k)) return { system: k.slice(7, -4), kind: 'roll', name: null };
  const m = /^system:(.+?):(body|station):(.+)$/.exec(k);
  if (m) return { system: m[1], kind: m[2], name: m[3] };
  return { system: k.slice(7), kind: 'system', name: null };
}

// ---- which photo is which shot ----
/** A gallery entry the server filed from a journal Screenshot event (not a picture the commander uploaded). */
export function isGameShot(e) {
  if (!e) return false;
  if (e.shotFile) return true;
  // Before 1.63.2 the only mark was the caption: the game's own file name, extension included. An upload's
  // caption is its file name WITHOUT the extension, so "Screenshot_0019" is the commander's own upload.
  return /^(screenshot_\d+|highresscreenshot_[\w-]+)\.(bmp|jpe?g|png)$/i.test(String(e.caption || ''));
}

/** The file name a shot's entry came from, lowercased ('' when it is not a game shot). */
export function entryShotFile(e) {
  if (!isGameShot(e)) return '';
  return lower(shotBaseName(e.shotFile || e.caption));
}

/** When the shot on an entry was taken (ms): its stamp, else the time it was filed — which is the same moment for a shot filed live. */
export function entryShotTime(e) {
  return ms(e && e.shotAt) ?? ms(e && e.addedAt);
}

/** Is gallery entry `e` the shot the journal wrote as `file` at `at`? The name AND the time — never the name alone. */
export function isSameShot(e, file, at, windowMs = SHOT_PAIR_WINDOW_MS) {
  const name = lower(shotBaseName(file));
  const t = ms(at);
  if (!name || t == null || entryShotFile(e) !== name) return false;
  const own = entryShotTime(e);
  return own != null && Math.abs(own - t) <= windowMs;
}

/** The entry for one shot, wherever it is filed: { key, entry } or null. `keys` narrows the search. */
export function findShot(meta, file, at, { keys = null, windowMs = SHOT_PAIR_WINDOW_MS } = {}) {
  for (const key of keys || Object.keys(meta || {})) {
    const arr = meta && meta[key];
    if (!Array.isArray(arr)) continue;
    const entry = arr.find((e) => isSameShot(e, file, at, windowMs));
    if (entry) return { key, entry };
  }
  return null;
}

/** Does the file that carries a shot's name today date from that shot? Its modified time against the journal's. */
export function fileIsThisShot(mtimeMs, at, windowMs = SHOT_PAIR_WINDOW_MS) {
  const t = ms(at);
  return t != null && Number.isFinite(mtimeMs) && Math.abs(mtimeMs - t) <= windowMs;
}

// ---- a photo deleted on purpose stays deleted ----
/** What is kept when a game shot is deleted from the gallery, so no later sweep or replay files it again. null for anything else. */
export function removedShotRecord(entry, removedAt) {
  const file = entryShotFile(entry);
  if (!file) return null;
  const t = entryShotTime(entry);
  if (t == null) return null;
  return { file, at: new Date(t).toISOString(), removedAt: removedAt || null };
}

export function wasRemoved(removed, file, at, windowMs = SHOT_PAIR_WINDOW_MS) {
  const name = lower(shotBaseName(file));
  const t = ms(at);
  if (!name || t == null) return false;
  return (Array.isArray(removed) ? removed : []).some((r) => {
    const rt = ms(r && r.at);
    return !!r && r.file === name && rt != null && Math.abs(rt - t) <= windowMs;
  });
}

// ---- claimed by Record this spot ----
/**
 * Does this entry, filed under `key`, belong to a Record-this-spot press at that same pool? Either the shot
 * was taken within the window of the press (the press claimed it), or it was ADDED within the window — the
 * commander attaching a picture by hand with "Add photo" right after pressing, which keeps the game's file
 * name as its caption and so looks like a filed shot (Screenshot_0048, 2 Nov: taken 4 min before the press,
 * attached 20 s after it).
 */
export function isClaimedBySighting(entry, key, sightings, windowMs = SIGHTING_CLAIM_WINDOW_MS) {
  const times = [ms(entry && entry.shotAt), ms(entry && entry.addedAt)].filter((t) => t != null);
  if (!times.length) return false;
  return (sightings || []).some((s) => {
    const rt = ms(s && s.recordedAt);
    return !!s && s.galleryKey === key && rt != null && times.some((t) => Math.abs(t - rt) <= windowMs);
  });
}

// ---- "make it a picture of …" ----
/**
 * The pool a shot goes to when the commander picks it out of the roll: the body it was taken at, the
 * station when the journal's "body" is really a station's name (it is, docked), or the system's own
 * pictures when the journal named no body.
 * @param stationNames  lowercased names of the stations known in that system
 */
export function pictureKeyForShot(system, shotBody, stationNames) {
  if (!shotBody) return systemPoolKey(system);
  const isStation = !!stationNames && typeof stationNames.has === 'function' && stationNames.has(lower(shotBody));
  return isStation ? stationPoolKey(system, shotBody) : bodyPoolKey(system, shotBody);
}

// ---- the one-time change of the photos already on file ----
/**
 * Which journal Screenshot event a shot filed before 1.63.2 is. `events` are the events that wrote the
 * entry's file name. A copy is made the moment an entry is added, so the picture is whatever that name held
 * then: the latest event of that name written by the time the entry was added. For a shot filed live that
 * is its own event, a second or two earlier; for one adopted later it is the last shot that used the name
 * before the adoption — which is the event it was filed against only when the name had not been reused.
 */
export function eventForLegacyEntry(entry, events, windowMs = SHOT_PAIR_WINDOW_MS) {
  const added = ms(entry && entry.addedAt);
  if (added == null) return null;
  let best = null;
  let bestT = -Infinity;
  for (const ev of events || []) {
    const t = ms(ev && ev.timestamp);
    if (t == null || t > added + windowMs) continue;
    if (t > bestT) { best = ev; bestT = t; }
  }
  return best;
}

/**
 * The gallery as 1.63.2 wants it, from the gallery as it stands. Returns a new map and a report; touches
 * nothing. Safe to run again: stamped entries are skipped, and a shot the commander picked out of the roll
 * (`picked`) or a Record press claimed is never moved back.
 *
 *   1. Stamp: every game shot without one gets shotFile / shotAt / shotBody from its journal event.
 *   2. Move: every game shot in a body's or system's pictures that no Record press claimed goes to the
 *      system's roll — except one flagged as a deposit record that sits under the body it was taken at
 *      (it is hidden from the pictures already and the Surface Mining page finds it there).
 *
 * @param meta              colony-gallery.json
 * @param screenshotEvents  every journal Screenshot event (any order)
 * @param sightings         state.sightings as an array
 */
export function fileShotsForRoll(meta, { screenshotEvents = [], sightings = [] } = {}) {
  const byName = new Map(); // lowercased file name -> events
  for (const ev of screenshotEvents) {
    const name = lower(shotBaseName(ev && ev.Filename));
    if (!name) continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(ev);
  }
  const out = {};
  const report = { stamped: 0, unstamped: 0, moved: 0, misfiled: 0, movedFrom: {}, moves: [] };
  const push = (key, e) => { if (!Array.isArray(out[key])) out[key] = []; out[key].push(e); };

  for (const [key, arr] of Object.entries(meta || {})) {
    if (!Array.isArray(arr)) { out[key] = arr; continue; }
    const at = parseGalleryKey(key);
    for (const raw of arr) {
      if (!raw || !isGameShot(raw)) { push(key, raw); continue; }
      let e = raw;
      // 1. the stamp
      if (!e.shotAt) {
        const name = lower(shotBaseName(e.shotFile || e.caption));
        const ev = eventForLegacyEntry(e, byName.get(name));
        if (ev) {
          e = { ...e, shotFile: shotBaseName(ev.Filename), shotAt: ev.timestamp, ...(ev.Body ? { shotBody: ev.Body } : {}) };
          report.stamped += 1;
        } else {
          report.unstamped += 1;
        }
      }
      // 2. the move — only out of a body's or the system's own pictures
      if (!at || (at.kind !== 'body' && at.kind !== 'system') || e.picked || isClaimedBySighting(e, key, sightings)) { push(key, e); continue; }
      const takenHere = at.kind === 'body' && (!e.shotBody || lower(e.shotBody) === at.name);
      if (e.utility && takenHere) { push(key, e); continue; }
      const misfiled = at.kind === 'body' && !!e.shotBody && lower(e.shotBody) !== at.name;
      // A shot with no event on file keeps the one thing known about where it was taken: the pool it sat in.
      if (!e.shotBody && at.kind === 'body') e = { ...e, shotBody: at.name };
      push(f10RollKey(at.system), e);
      report.moved += 1;
      if (misfiled) report.misfiled += 1;
      report.movedFrom[key] = (report.movedFrom[key] || 0) + 1;
      report.moves.push({ id: e.id, from: key, file: e.shotFile || e.caption || null, at: e.shotAt || null, misfiled });
    }
  }
  for (const key of Object.keys(out)) if (Array.isArray(out[key]) && !out[key].length) delete out[key];
  return { meta: out, report };
}
