// server/lepus/store.js
//
// Where a run is kept: one JSON file per run in the folder the host hands over. The simulation has its own file, so
// trying a rule there can never touch a real run.
//
// A save is never lost to a new version. An older file is copied aside as it was, carried forward (migrate.js) and
// written back in the new shape. A file this build cannot read at all is copied aside too, before a fresh run could
// be written over it.

import fs from 'node:fs';
import path from 'node:path';
import { SAVE_VERSION } from './rules.js';
import { migrate } from './migrate.js';

export const RUN_FILES = { sim: 'dark-lepus-sim.json', real: 'dark-lepus.json' };
/** Past runs' scores (1.85.0), in a file of their own beside the saves: a fresh run does not lose them. */
export const SCORES_FILE = 'dark-lepus-scores.json';
const SCORES_VERSION = 1;

/** A copy of a save as it stands, beside it. `once`: one copy under that name is enough. Returns false when it could not be made. */
function keepCopy(full, tag, once) {
  const base = full.replace(/\.json$/, `.${tag}-backup`);
  try {
    if (once && fs.existsSync(`${base}.json`)) return true;
    let name = `${base}.json`;
    for (let n = 2; fs.existsSync(name); n++) name = `${base}-${n}.json`;
    fs.copyFileSync(full, name);
    return true;
  } catch {
    return false;
  }
}

/** The saved run, carried forward if it is from an earlier version. Null when there is none this build can use. */
export function loadRun(dir, run) {
  const file = RUN_FILES[run];
  if (!dir || !file) return null;
  const full = path.join(dir, file);
  let text;
  try { text = fs.readFileSync(full, 'utf8'); } catch { return null; } // no file yet
  let j = null;
  try { j = JSON.parse(text); } catch { /* not JSON: kept below */ }
  if (j && j.version === SAVE_VERSION && j.mode === run) return j;
  const from = j && Number.isFinite(j.version) ? `v${j.version}` : 'unreadable';
  if (j && j.mode === run && j.version < SAVE_VERSION) {
    // An older save: keep it as it was, then carry it forward. No copy, no migration: the only file is never risked.
    if (!keepCopy(full, from, true)) return null;
    const next = migrate(j);
    if (next) {
      try { saveRun(dir, run, next); } catch { /* it is carried forward again on the next load */ }
      return next;
    }
  }
  keepCopy(full, from, false); // whatever it is, a fresh run must not be the end of it
  return null;
}

/**
 * Put a run's save aside for good: it is copied beside itself first, and only then removed. Returns false, and
 * leaves the file where it is, when the copy could not be made.
 */
export function shelveRun(dir, run) {
  const file = RUN_FILES[run];
  if (!dir || !file) return false;
  const full = path.join(dir, file);
  if (!fs.existsSync(full)) return true;
  if (!keepCopy(full, 'abandoned', false)) return false;
  try { fs.unlinkSync(full); } catch { return false; }
  return true;
}

/**
 * A copy of a run's save as it stands, beside it (1.85.0): made before a run that has ended is started over, so the
 * finished run stays to be looked at. Returns false when there is a save and it could not be copied.
 */
export function keepRun(dir, run, tag) {
  const file = RUN_FILES[run];
  if (!dir || !file) return false;
  const full = path.join(dir, file);
  if (!fs.existsSync(full)) return true;
  return keepCopy(full, tag, false);
}

/**
 * Past runs' scores, oldest first. None when there is no file yet. A file this build cannot read is copied aside as
 * it is and left alone: `ok` is false, and nothing is added to it.
 */
export function loadScores(dir) {
  if (!dir) return { ok: true, runs: [] };
  const full = path.join(dir, SCORES_FILE);
  let text;
  try { text = fs.readFileSync(full, 'utf8'); } catch { return { ok: true, runs: [] }; } // no file yet
  try {
    const j = JSON.parse(text);
    if (j && Array.isArray(j.runs)) return { ok: true, runs: j.runs.filter((r) => r && typeof r === 'object' && r.id != null) };
  } catch { /* not JSON: kept below */ }
  keepCopy(full, 'unreadable', true);
  return { ok: false, runs: [] };
}

/**
 * Add one run's end to the scores, once: a run already there (by its id) is left as it is. Written to a temporary
 * file first. Returns the list as it then stands, or null when the file there could not be read (it is never
 * written over).
 */
export function addScore(dir, entry) {
  if (!dir || !entry || entry.id == null) return null;
  const { ok, runs } = loadScores(dir);
  if (!ok) return null;
  if (runs.some((r) => r.id === entry.id)) return runs;
  const next = [...runs, entry];
  const full = path.join(dir, SCORES_FILE);
  const tmp = `${full}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: SCORES_VERSION, runs: next }));
  fs.renameSync(tmp, full);
  return next;
}

/** Write the run whole, to a temporary file first, so a crash mid-write cannot leave half a save. */
export function saveRun(dir, run, state) {
  const file = RUN_FILES[run];
  if (!dir || !file) throw new Error(`no save file for run "${run}"`);
  const full = path.join(dir, file);
  const tmp = `${full}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, full);
}
