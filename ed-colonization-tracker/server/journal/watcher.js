/**
 * Server-side live journal watcher.
 *
 * Phase B entry point. Poll the game's journal folder on two cadences:
 *   - Every 2s: new bytes in the active Journal.*.log, + file rotation detection
 *   - Every 5s: Cargo.json and Market.json mtime checks (companion files)
 *
 * New events go through processors.js → state patches applied via the injected
 * applyStatePatch dep → SSE broadcast. No browser-side polling required.
 *
 * On startup we backward-scan the active journal for the most recent Loadout
 * / ShipyardSwap (seeds currentShip) and the most recent position event
 * (seeds commanderPosition). byteOffset is set to EOF so historical events
 * aren't re-processed; they came in via Sync All if relevant.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseJournalLines } from './parser.js';
import {
  listJournalFiles,
  resolveJournalDir,
  journalDirExists,
} from './paths.js';
import { processNewEvents, pollCompanionFiles, backfillSnapshotIdsAtStart } from './processors.js';
import { checklistSeed, checklistSnapshot } from './checklist.js';
import { pollStatus } from '../ai/copilotStatus.js';
import { getNavLock } from './navLock.js';
import { arrivalOnNavLock, refreshArrivalSoon } from './arrival.js';
import { noteMiningLock, tickCompass } from './surfaceMining.js';
import { tickOnFoot } from './onFoot.js';
import { setInGame } from '../ai/copilot.js';
import { checkMiningStall } from './mining.js';
import { fetchLatestPositionFromJournal } from './extractor.js';
import { seedFcRegistryFromKnownStations, latestDockFromLines } from './util.js';

const POLL_INTERVAL_MS = 2000;
const COMPANION_INTERVAL_MS = 5000;

/**
 * Singleton watcher state. Kept at module scope because the server instantiates
 * exactly one watcher and there's no reason to support multiple journal dirs
 * simultaneously.
 */
let wstate = null;

/**
 * Start the live watcher. Idempotent — calling while already running is a no-op.
 *
 * @param {{
 *   readState: () => object,
 *   applyStatePatch: (patch: object) => void,
 *   broadcastEvent: (event: object) => void,
 * }} deps
 */
export function startServerWatcher(deps) {
  if (wstate && wstate.running) return;

  const existing = deps.readState();
  const override = existing && existing.settings && existing.settings.journalDirOverride;
  const journalDir = resolveJournalDir(override);
  if (!journalDirExists(journalDir)) {
    console.log(`[Watcher] Journal dir not found: ${journalDir} — watcher not started`);
    return;
  }

  // Surface the journal directory to processors so handlers like
  // handleNavRoutePlottedOverlay can read NavRoute.json without re-resolving it.
  const extendedDeps = Object.assign({}, deps, { journalDir });

  // Seed the exploration checklist from the last known position — the server often
  // boots MID-SESSION (build-and-relaunch), when the FSDJump that put the commander
  // here predates the watcher and an already-FSS'd system emits no new Scans.
  try {
    const pos = existing.commanderPosition;
    if (pos && pos.systemAddress != null) {
      const cached = (existing.journalExplorationCache || {})[String(pos.systemAddress)];
      const scouted = (existing.scoutedSystems || {})[String(pos.systemAddress)];
      if (checklistSeed(pos.systemAddress, pos.systemName, cached, scouted && scouted.score ? scouted.score.epicView : null, existing.organicScans) && deps.broadcastEvent) {
        deps.broadcastEvent(Object.assign({ type: 'checklist_update' }, checklistSnapshot()));
        console.log(`[Checklist] Seeded from position: ${pos.systemName}${cached ? ' (+cached scans)' : ''}`);
      }
    }
  } catch (e) { console.error('[Checklist] boot seed failed:', e && e.message); }

  wstate = {
    running: true,
    journalDir,
    deps: extendedDeps,
    activeFile: null, // { name, fullPath, mtimeMs, size }
    knownFileNames: [],
    byteOffset: 0,
    cargoMtimeMs: 0,
    marketMtimeMs: 0,
    journalTimer: null,
    companionTimer: null,
    lastEventAt: null,
  };

  // Seed the FC registry from the persisted dossier so isFleetCarrier() can
  // identify Fleet Carriers by MarketID without the broken 3.7B threshold.
  try {
    seedFcRegistryFromKnownStations(existing && existing.knownStations);
    const seedCount = Object.keys(existing && existing.knownStations || {}).filter((k) => {
      const s = (existing.knownStations || {})[k];
      return s && s.stationType === 'FleetCarrier';
    }).length;
    console.log(`[Watcher] Seeded FC registry: ${seedCount} known fleet carrier(s)`);
  } catch (e) { console.error('[Watcher] FC seed failed:', e && e.message); }

  try { initWatcher(); } catch (e) { console.error('[Watcher] init failed:', e && e.message); }

  wstate.journalTimer = setInterval(() => {
    try { pollJournal(); } catch (e) { console.error('[Watcher] poll error:', e && e.message); }
  }, POLL_INTERVAL_MS);
  wstate.companionTimer = setInterval(() => {
    try { pollCompanionTick(); } catch (e) { console.error('[Watcher] companion error:', e && e.message); }
  }, COMPANION_INTERVAL_MS);

  console.log(`[Watcher] Started — watching ${journalDir}`);
  if (wstate.activeFile) {
    console.log(`[Watcher] Active file: ${wstate.activeFile.name} (offset ${wstate.byteOffset})`);
  }
}

export function stopServerWatcher() {
  if (!wstate) return;
  wstate.running = false;
  if (wstate.journalTimer) clearInterval(wstate.journalTimer);
  if (wstate.companionTimer) clearInterval(wstate.companionTimer);
  wstate = null;
  console.log('[Watcher] Stopped');
}

export function isServerWatcherRunning() {
  return !!(wstate && wstate.running);
}

/** Snapshot of current watcher state for /api/watcher-status. */
export function getServerWatcherStatus() {
  if (!wstate) return { running: false };
  return {
    running: wstate.running,
    journalDir: wstate.journalDir,
    activeFile: wstate.activeFile ? wstate.activeFile.name : null,
    byteOffset: wstate.byteOffset,
    knownFileCount: wstate.knownFileNames.length,
    lastEventAt: wstate.lastEventAt,
  };
}

// ===== Initialization =====

// ===== Where the reader stopped (1.62.4) =====
//
// The tail used to start at the END of the current journal on every boot, so anything the game
// wrote while the exe was closed was never processed live — the 2 Nov dock at Atmo Sky Cairn Asc,
// made in the minutes between closing one build and starting the next, left the station owned by
// the faction that had just lost it. Only a Sync All re-read the gap. Now the reader writes where it
// stopped after every tick (journal-position.json beside the exe), and the next boot carries on
// from there: the rest of that file, then every newer journal, through the normal pipeline with the
// overlay and SSE pushes muted. The co-pilot and the screenshot reader already ignore events older
// than two minutes, docks de-duplicate by timestamp, and the surface ledger is skipped (its own boot
// backfill reads the gap). With no saved position — the first boot after the update — the tail
// starts at the end of the file, as before.

/** The saved position, or null when there is none or it is unreadable. */
export function readJournalPosition(file) {
  if (!file) return null;
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    return j && typeof j.file === 'string' && Number.isFinite(j.offset) && j.offset >= 0 ? { file: j.file, offset: j.offset, at: j.at || null } : null;
  } catch { return null; }
}

/** Write the position the reader has processed up to. Best effort — a failed write only costs the next catch-up. */
export function writeJournalPosition(file, pos) {
  if (!file || !pos || !pos.file) return;
  try { fs.writeFileSync(file, JSON.stringify({ file: pos.file, offset: pos.offset, at: new Date().toISOString() })); }
  catch (e) { console.warn('[Watcher] position write failed:', e && e.message); }
}

/**
 * What to replay for a saved position: the saved file from its offset to its end, then every later file
 * from the start. Nothing when there is no position, the file is gone, or the offset is past the file's
 * end (replaced or truncated — nothing safe to replay from it; later files still count).
 * @param files  listJournalFiles() order (oldest first)
 */
export function planCatchUp(files, saved) {
  if (!saved || !Array.isArray(files)) return [];
  const idx = files.findIndex((f) => f && f.name === saved.file);
  if (idx < 0) return [];
  const out = [];
  for (let i = idx; i < files.length; i++) {
    const f = files[i];
    const from = i === idx ? saved.offset : 0;
    if (from > f.size) continue;
    if (f.size > from) out.push({ file: f, from });
  }
  return out;
}

/** Read [from, to) of a file up to its last complete line. Returns the text and the bytes consumed (newline-aligned). */
export function readAligned(fullPath, from, to) {
  const len = to - from;
  if (len <= 0) return { text: '', consumed: 0 };
  const fd = fs.openSync(fullPath, 'r');
  try {
    const buf = Buffer.alloc(len);
    const read = fs.readSync(fd, buf, 0, len, from);
    const chunk = buf.subarray(0, read);
    const lastNL = chunk.lastIndexOf(0x0a);
    if (lastNL < 0) return { text: '', consumed: 0 };
    return { text: chunk.subarray(0, lastNL + 1).toString('utf-8'), consumed: lastNL + 1 };
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

/** The deps for a catch-up batch: state is written, nothing is shown — no overlay banners, no SSE pushes for old events. */
export function quietDeps(deps) {
  return Object.assign({}, deps, { broadcastEvent: () => {}, sendOverlay: () => {} });
}

/**
 * Replay what was written since `saved`. Returns the number of lines replayed and, when the latest file
 * was part of it, the offset the live tail should resume from (null otherwise).
 * @param process  the batch processor (processNewEvents; a test passes its own)
 */
export function catchUp(files, saved, deps, process = processNewEvents) {
  const plan = planCatchUp(files, saved);
  const latest = files.length ? files[files.length - 1] : null;
  let replayed = 0;
  let resumeAt = null;
  for (const step of plan) {
    let text = ''; let consumed = 0;
    try { ({ text, consumed } = readAligned(step.file.fullPath, step.from, step.file.size)); }
    catch (e) { console.error('[Watcher] catch-up read failed:', step.file.name, e && e.message); continue; }
    const lines = text.split('\n').filter((l) => l.trim());
    if (lines.length) {
      const parsed = parseJournalLines(lines);
      parsed.catchUp = true;
      try { process(parsed, quietDeps(deps)); replayed += lines.length; }
      catch (e) { console.error('[Watcher] catch-up error:', step.file.name, e && e.message); }
    }
    if (latest && step.file.name === latest.name) resumeAt = step.from + consumed;
  }
  return { replayed, resumeAt, steps: plan.length };
}

function initWatcher() {
  const files = listJournalFiles(wstate.journalDir);
  wstate.knownFileNames = files.map((f) => f.name);
  if (files.length === 0) return;

  const latest = files[files.length - 1];
  wstate.activeFile = latest;
  // Carry on from where the last run stopped (1.62.4); without a saved position, from the end of the file.
  wstate.byteOffset = latest.size;
  const saved = readJournalPosition(wstate.deps.positionFile);
  if (saved) {
    const r = catchUp(files, saved, wstate.deps);
    if (r.resumeAt != null) wstate.byteOffset = r.resumeAt;
    if (r.replayed) console.log(`[Watcher] Caught up on ${r.replayed} journal line(s) written while the exe was closed (since ${saved.file} @ ${saved.offset})`);
    else console.log(`[Watcher] Nothing written since the last run (${saved.file} @ ${saved.offset})`);
  }
  writeJournalPosition(wstate.deps.positionFile, { file: latest.name, offset: wstate.byteOffset });

  // Seed currentShip — find most recent Loadout or ShipyardSwap in the active file.
  // Also seeds co-pilot presence: the most recent of LoadGame vs Shutdown/MainMenu decides
  // whether a commander is actually in the game right now (idle chatter stays muted otherwise).
  try {
    const text = fs.readFileSync(latest.fullPath, 'utf-8');
    const lines = text.split('\n');
    let presenceSeeded = false;
    let shipSeeded = false;
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (!presenceSeeded) {
        if (ev.event === 'LoadGame') { setInGame(true, 'seed'); presenceSeeded = true; }
        else if (ev.event === 'Shutdown' || (ev.event === 'Music' && ev.MusicTrack === 'MainMenu')) { setInGame(false, 'seed'); presenceSeeded = true; }
      }
      // Loadout usually postdates LoadGame, so a plain `break` here would end the backward scan
      // before presence ever seeded — both seeds must finish before the loop may stop.
      if (!shipSeeded && ev.event === 'Loadout' && ev.ShipID != null) {
        wstate.deps.applyStatePatch({
          currentShip: {
            shipId: ev.ShipID,
            type: ev.Ship || '',
            name: ev.ShipName,
            ident: ev.ShipIdent,
            cargoCapacity: ev.CargoCapacity,
          },
        });
        if (presenceSeeded) break;
        shipSeeded = true;
      }
      if (!shipSeeded && ev.event === 'ShipyardSwap' && ev.ShipID != null) {
        wstate.deps.applyStatePatch({
          currentShip: { shipId: ev.ShipID, type: ev.ShipType || '' },
        });
        if (presenceSeeded) break;
        shipSeeded = true;
      }
      if (shipSeeded && presenceSeeded) break;
    }
    // Seed currentDock from the same file (1.60.30): the tail starts at EOF, so a dock made while the
    // exe was down is otherwise invisible, and the next depot event has no station to name its project after.
    const dock = latestDockFromLines(lines);
    if (dock) {
      wstate.deps.applyStatePatch({ currentDock: dock });
      console.log(`[Watcher] Seeded current dock: ${dock.stationName} (${dock.systemName})`);
    }
  } catch { /* best-effort */ }

  // Seed commanderPosition from the most recent position event across all journals
  try {
    const pos = fetchLatestPositionFromJournal(wstate.journalDir);
    if (pos) {
      const record = {
        systemName: pos.systemName,
        systemAddress: pos.systemAddress,
        coordinates: pos.coordinates,
        source: 'Server boot',
        updatedAt: new Date().toISOString(),
      };
      wstate.deps.applyStatePatch({ commanderPosition: record });
      wstate.deps.broadcastEvent({
        type: 'commander_position',
        position: record,
        timestamp: new Date().toISOString(),
      });
      console.log(`[Watcher] Backfilled position: ${pos.systemName}`);
    }
  } catch (e) {
    console.error('[Watcher] position backfill failed:', e && e.message);
  }

  // Initial companion-file mtimes so we don't fire a spurious event on first tick
  try {
    wstate.cargoMtimeMs = fs.statSync(path.join(wstate.journalDir, 'Cargo.json')).mtimeMs;
  } catch { /* no Cargo.json yet */ }
  try {
    wstate.marketMtimeMs = fs.statSync(path.join(wstate.journalDir, 'Market.json')).mtimeMs;
  } catch { /* no Market.json yet */ }

  // Stored market rows off the raw commodity token (1.64.1), now rather than at the first cargo or market change:
  // the companion pass that also does it waits for one of those two files to be rewritten.
  try { backfillSnapshotIdsAtStart(wstate.deps); } catch (e) { console.error('[Watcher] snapshot id backfill failed:', e && e.message); }
}

// ===== Journal polling =====

function pollJournal() {
  if (!wstate || !wstate.running) return;

  const files = listJournalFiles(wstate.journalDir);
  const fileNames = files.map((f) => f.name);

  // File rotation: ED starts a new Journal.*.log on each session
  const newFiles = fileNames.filter((n) => !wstate.knownFileNames.includes(n));
  if (newFiles.length > 0) {
    wstate.knownFileNames = fileNames;
    const latest = files[files.length - 1];
    if (!wstate.activeFile || latest.name !== wstate.activeFile.name) {
      console.log(`[Watcher] Rotating to new journal: ${latest.name}`);
      wstate.activeFile = latest;
      wstate.byteOffset = 0;
    }
  }

  if (!wstate.activeFile) return;

  // Refresh size — the mtime tracking via stat is cheaper than reading
  let size;
  try {
    size = fs.statSync(wstate.activeFile.fullPath).size;
  } catch {
    return;
  }
  if (size <= wstate.byteOffset) return;

  // Read only the new bytes
  let fd = null;
  try {
    fd = fs.openSync(wstate.activeFile.fullPath, 'r');
    const len = size - wstate.byteOffset;
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, wstate.byteOffset);
    wstate.byteOffset = size;
    const text = buf.toString('utf-8');
    const lines = text.split('\n').filter((l) => l.trim());
    if (lines.length === 0) return;

    const parsed = parseJournalLines(lines);
    wstate.lastEventAt = new Date().toISOString();

    processNewEvents(parsed, wstate.deps);
    // After the batch is applied, so a crash in between loses a tick rather than replaying one (1.62.4).
    writeJournalPosition(wstate.deps.positionFile, { file: wstate.activeFile.name, offset: wstate.byteOffset });
  } catch (e) {
    console.error('[Watcher] read error:', e && e.message);
  } finally {
    if (fd != null) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

// ===== Companion files (Cargo.json / Market.json) =====

function pollCompanionTick() {
  if (!wstate || !wstate.running) return;

  let anyChanged = false;

  try {
    const s = fs.statSync(path.join(wstate.journalDir, 'Cargo.json'));
    if (s.mtimeMs > wstate.cargoMtimeMs) {
      wstate.cargoMtimeMs = s.mtimeMs;
      anyChanged = true;
    }
  } catch { /* no Cargo.json */ }

  try {
    const s = fs.statSync(path.join(wstate.journalDir, 'Market.json'));
    if (s.mtimeMs > wstate.marketMtimeMs) {
      wstate.marketMtimeMs = s.mtimeMs;
      anyChanged = true;
    }
  } catch { /* no Market.json */ }

  if (anyChanged) {
    pollCompanionFiles(wstate.journalDir, wstate.deps);
    wstate.lastEventAt = new Date().toISOString();
    // A market read or a change in the hold changes what the arrival briefing says.
    try { refreshArrivalSoon(); } catch { /* best-effort */ }
  }

  // Status.json live flags (fuel / hardpoints / flight-assist / night-vision /
  // pips) — fires the co-pilot only on a rising edge; a cheap no-op otherwise.
  try { pollStatus(wstate.journalDir, wstate.deps); } catch (e) { console.error('[Watcher] status error:', e && e.message); }

  // Surface mining reads the same nav lock: a planetary mining site self-identifies in
  // Status.json's Destination ("$SAA_Unknown_Signal:#type=$PlanetaryMiningLocation_Name;:#index=2;")
  // the moment you select it in the left panel — from orbit, before any drop. This is what lets
  // the commander tag what a site holds without flying to it.
  try { noteMiningLock(getNavLock()); } catch (e) { console.error('[Watcher] surface lock error:', e && e.message); }
  // The arrival briefing reads the same nav lock: a station targeted in this system is where the commander is headed.
  try { arrivalOnNavLock(getNavLock()); } catch (e) { console.error('[Watcher] arrival error:', e && e.message); }
  // Breadcrumb track + steering to the surface-mining target, from the same Status.json read.
  try { tickCompass(); } catch (e) { console.error('[Watcher] surface compass error:', e && e.message); }
  // On-foot work: a rewritten ship locker or backpack changes what the pickup list still needs.
  try { tickOnFoot(); } catch (e) { console.error('[Watcher] on-foot error:', e && e.message); }

  // Mining assist — periodic collection-stall + low-limpet check (a stall is the ABSENCE of events,
  // so it can't live in the journal-event path). No-op unless a mining session is live.
  try { checkMiningStall(wstate.journalDir, wstate.deps); } catch (e) { console.error('[Watcher] mining error:', e && e.message); }
}
