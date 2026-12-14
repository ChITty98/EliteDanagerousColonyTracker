#!/usr/bin/env node
/**
 * Standalone server for ED Colony Architect.
 * Serves the built static files and proxies API requests to external services.
 *
 * Usage:  node server.mjs
 *         (then open http://localhost:5173 in your browser)
 */

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { exec, execFile, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  resolveJournalDir,
  journalDirExists,
  listJournalFiles,
} from './server/journal/paths.js';
import { createCaptureStore } from './server/ai/copilotCapture.js';
import { initCopilotMemory, recordAnswer, recordQuiz, getQuizHistory } from './server/ai/copilotMemory.js';
import { initCopilotApi, apiStatus } from './server/ai/copilotApi.js';
import { spanshNearestTraders, knownNearestTraders } from './server/journal/materialTraders.js';
import { colonyMaterialBodies } from './server/journal/colonyMaterials.js';
import { createLepusApi } from './server/lepus/api.js';
import { initCopilotOpinions, backfillDockDenials, onOpinionRated } from './server/ai/copilotOpinions.js';
import { startTickPoll, getTickInfo, getGalaxyTick, initTickLog, getTickHistory } from './server/journal/tick.js';
import { runOnDemand, runNews, copilotCanSpeak, noteExternalLine } from './server/ai/copilot.js';
import { offerLepusLine, cancelLepusLine } from './server/ai/copilotLepus.js';
import { readScreenshot, readTerminalShot, shotReadFor, footSettlementOf, noteShotTaken, isDepositShot } from './server/ai/copilotShots.js';
import { mergeGalleryMeta, removeGalleryEntry } from './server/journal/galleryMerge.js';
import {
  shotBaseName, f10RollKey, parseGalleryKey, isGameShot, entryShotTime, findShot, fileIsThisShot,
  removedShotRecord, wasRemoved, pictureKeyForShot, fileShotsForRoll,
} from './server/journal/shotFiling.js';
import { buildArrivalBriefing } from './server/journal/arrivalBriefing.js';
import { initArrival, currentBriefing, flushArrival, refreshArrivalSoon } from './server/journal/arrival.js';
import { rebuildTradeLedger, feedFor, pendingFor, provenRoutes, dockedPadNeeds } from './server/journal/tradeLedger.js';
import { initLiveMarkets, getLiveMarkets, getLiveDocks, flushLiveMarkets } from './server/radar/liveMarkets.js';
import { startNewsRefresh } from './server/ai/copilotNews.js';
import { buildTriviaRound } from './server/ai/copilotTrivia.js';
import { registerLine, lookupLine, synthesize, voiceAvailable, PROFILES, DEFAULT_PERSONA } from './server/ai/copilotVoice.js';
import {
  fetchLatestPositionFromJournal,
  extractLatestCargoCapacity,
  extractKnowledgeBase,
  extractDockHistory,
  extractStationTravelTimes,
  extractSquadronAndShips,
  extractExplorationData,
  scanForVisitedMarkets,
  scanJournalFiles,
  readMarketJson,
  readShipCargo,
  readNavRouteJson,
  readMarketSnapshot,
  marketSnapshotFromRead,
} from './server/journal/extractor.js';
import { friendlyShip, padSizeFor } from './server/journal/extractor.js';
import { initMarketMeans, bestSellFromSnapshots } from './server/journal/marketMeans.js';
import { initCommunityGoals } from './server/journal/communityGoals.js';
import { initMarketHistory, backfillSales, sampleKeys, needsSample, recordArdentSample, historyStats } from './server/journal/marketHistory.js';
import { buildSellPlan, buildSellAt, sellPlanKey, MAX_REACH_LY, SELL_FRESH_DAYS } from './server/journal/sellPlan.js';
import { initPopulatedStore, getPopulatedSystems, flushPopulatedStore } from './server/radar/populatedStore.js';
import { readJournalEvents, buildCommanderLog, buildJourney, searchCommanderLog } from './server/journal/commanderLog.js';
import { initCarrierLedger, ensureCarrierLedger, reconcileCarrierMarket, carrierCargoRecord, setCarrierBaseline, setCarrierBaselines } from './server/journal/carrierLedger.js';
import {
  findCommodityByJournalName,
  findCommodityByDisplayName,
  commoditySymbol,
  bareCommoditySymbol,
} from './server/journal/commodities.js';
import { isEphemeralStation, healDepotProject } from './server/journal/util.js';
import { extractMaterialInventory, applyMaterialDeltaEvent } from './server/journal/materials.js';
import {
  startServerWatcher,
  stopServerWatcher,
  getServerWatcherStatus,
} from './server/journal/watcher.js';
import zlib from 'node:zlib';
import { pollCompanionFiles } from './server/journal/processors.js';
import { extractMinedSales, surfaceYieldsFor } from './server/journal/factionGuide.js';
import { extractShipInventory, extractShipLifetime } from './server/journal/ships.js';
import { readSurfaceRecords, flushNow as flushSurfaceLog } from './server/journal/surfaceMining.js';
import {
  initMiningLog, readRocks, getRateHistory, measuredRateFor, flushNow as flushMiningLog,
  backfillFromJournals, getLocationTotals, getCatchStats, markHotspot, getAnnotations,
} from './server/journal/miningLog.js';
import {
  initRingIndex, buildRingIndex, findRingsForTargets, ringIndexStats, getMaterialCatalog, rankRings,
  getRingInfo, getUnmappedRings, getRingsInSystems,
} from './server/journal/miningIndex.js';
import {
  scanMiningMissions, getLiveMiningMissions, commodityKey, missionRateFor,
} from './server/journal/miningMissions.js';
import {
  initSurfaceMining, getSurfaceSummary, backfillFromJournals as backfillSurfaceMining, markDeposit,
  recordSighting, finalizeSurfaceMining, getSurfaceSnapshot, setCurrentSite, recordSiteCount, bodyNameFromLedger,
  isRecordedScreenshotFile, retractSighting, recordRating, setHullSize, hullSizeFor, setNavTarget, clearNavTarget,
  addPin, removePin, depotShotFiles as surfaceDepotShotFiles, isInSrvNow,
} from './server/journal/surfaceMining.js';
import { initApproach, getApproachTargets, getApproachRuns, getLiveApproach } from './server/journal/approach.js';
// Cargo scans and spicy cargo (1.97.0).
import { initScanWatch, rebuildScanWatch, scanWatchSnapshot } from './server/journal/scanWatch.js';
// On-foot work (1.66.0): the pickup list and the log of every time on the ground. The walked track is the surface tracker's.
import { initOnFoot, rebuildOnFoot, onFootSnapshot, onFootVisit, onFootLive, touchOnFoot, setOnFootTarget, backpackCount } from './server/journal/onFoot.js';
import { initFootHealth, setFootHealthSettings, runFootHealthTest, stopFootHealth } from './server/journal/footHealth.js';
import { trackBetween, liveBodyRadius, livePosition, liveBodyFix } from './server/journal/surfaceMining.js';
import { initDaylight, rebuildDaylight, daylightSnapshot, markDaylight, removeDaylightMark, daylightAt, daylightDiagnostics } from './server/journal/daylight.js';
import { initTerminals, noteTerminal, terminalsAt, overlayMessagesFor, markLocker, clearLockerMarks } from './server/journal/terminals.js';
// The nav lock names a body by BodyID only; this turns "Body": 14 into "1 a" for the hero band.
import { resolveBodyNameById } from './server/journal/processors.js';
import { getMiningSnapshot, commodityValueNow, rockValueNow, colonySystemsOf, setInHotspot, seedRingContext } from './server/journal/mining.js';
import { initTrophies, computeAggregates, evaluateBadges, badgeStates, getStreak } from './server/journal/miningTrophies.js';
import { refreshLivePrices, getLivePrice, ardentJson } from './server/journal/livePrices.js';
import { startEddnListener, stopEddnListener, recenterRadar } from './server/radar/eddnListener.js';
import { snapshot as radarSnapshot, setCenterTraffic } from './server/radar/radarState.js';
import { getEdsmTraffic } from './server/radar/traffic.js';
import { getJournalStats, refreshJournalStats } from './server/journal/history.js';
import { initChainWatch, seedChainWatch, snapshotChains, defaultRegions, resolvePendingRegions } from './server/chains/chainWatch.js';
import { assessThreats } from './server/chains/threatWatch.js';
import { buildDomainTasks } from './server/journal/domainTasks.js';
import { refreshLookback } from './server/radar/lookback.js';
import { searchRingsBySignals } from './server/journal/spansh.js';
import { extractSystemFactions } from './server/journal/factions.js';
import { raiseColonyFloors } from './server/journal/populationFloors.js';
import { APPEND_ONLY_KEYS, mergeStatePatch } from './server/journal/statePatch.js';
import { initUpdater, getUpdateStatus, checkForUpdate } from './server/update/updater.js';
import { checklistSnapshot, checklistSetSkipped } from './server/journal/checklist.js';

// SEA detection: when bundled via build-exe.mjs and injected as a single executable,
// the node:sea API reports isSea() === true. In that case, runtime state (colony-data.json,
// colony-token.txt, gallery, backups) lives in the folder containing the .exe.
// In dev (node server.mjs) or .bat (node server-bundled.cjs), use the source/bundle folder.
const _require = createRequire(import.meta.url);
let IS_SEA = false;
try { IS_SEA = _require('node:sea').isSea(); } catch {}
const SOURCE_DIR = path.dirname(fileURLToPath(import.meta.url));
// Data lives beside the .exe. A v1.33.0 build moved it to %LOCALAPPDATA% so the exe
// could be swapped in place; that migration was withdrawn after review found it could
// silently orphan an install (an empty folder containing only the auto-generated token
// read as "already migrated") and could not distinguish an interrupted copy from a
// finished one. Updating stays manual: replace the exe in this folder. See CHANGELOG
// 1.34.0. Any future attempt needs an atomic copy with a completion sentinel and
// payload-based install detection — not a file-presence check.
const APP_DIR = IS_SEA ? path.dirname(process.execPath) : SOURCE_DIR;

const __dirname = SOURCE_DIR; // preserved for any downstream references
const PORT = parseInt(process.env.PORT || '5173', 10);
const DIST = path.join(SOURCE_DIR, 'dist');
// Bundled exe: __APP_VERSION__ injected by build-exe.mjs (from package.json).
// Dev (node server.mjs): read package.json next to this file.
const APP_VERSION = /** @type {any} */ (globalThis).__APP_VERSION__ || (() => {
  try { return 'v' + JSON.parse(fs.readFileSync(path.join(SOURCE_DIR, 'package.json'), 'utf8')).version + '-dev'; }
  catch { return 'v?-dev'; }
})();

// --- Token security ---
const TOKEN_FILE = path.join(APP_DIR, 'colony-token.txt');
let APP_TOKEN;
try {
  APP_TOKEN = fs.readFileSync(TOKEN_FILE, 'utf-8').trim();
} catch {
  APP_TOKEN = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(TOKEN_FILE, APP_TOKEN);
}

function isLocalhost(req) {
  const addr = req.socket.remoteAddress;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function validateToken(req) {
  if (isLocalhost(req)) return true;
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const tokenParam = url.searchParams.get('token');
  if (tokenParam === APP_TOKEN) return true;
  const tokenHeader = req.headers['x-app-token'];
  if (tokenHeader === APP_TOKEN) return true;
  return false;
}

// --- Server-side JSON state storage ---
const STATE_FILE = path.join(APP_DIR, 'colony-data.json');
const JOURNAL_STATS_FILE = path.join(APP_DIR, 'journal-stats.json');
const CHAIN_WATCH_FILE = path.join(APP_DIR, 'chain-watch.json');
let journalStatsScanInFlight = false;
const GALLERY_DIR = path.join(APP_DIR, 'colony-images');
const sellRefreshes = new Map(); // sell-plan key -> in-flight background build (fast first paint, then fill)
const GALLERY_META = path.join(APP_DIR, 'colony-gallery.json');

// Ensure gallery directory exists
try { fs.mkdirSync(GALLERY_DIR, { recursive: true }); } catch {}
const COPILOT_DIR = path.join(APP_DIR, 'copilot-characters');
try { fs.mkdirSync(COPILOT_DIR, { recursive: true }); } catch {}
// Corpus flywheel: append-only log of every shown line + ratings (copilotCapture.js).
const CAPTURE_FILE = path.join(APP_DIR, 'copilot-captures.jsonl');
const captureStore = createCaptureStore(CAPTURE_FILE);
// Co-pilot persistent memory (crew roster / session tenure / docking grudges) — its own
// server-owned file, kept OUT of the synced client state. See copilotMemory.js.
const MEMORY_FILE = path.join(APP_DIR, 'copilot-memory.json');
initCopilotMemory(MEMORY_FILE);
// Anthropic API backend (optional — the commander's own credits): the key is ONE LINE in anthropic-key.txt
// beside the exe, read server-side only; every call is priced into copilot-spend.json against the monthly cap.
initCopilotApi({ keyFile: path.join(APP_DIR, 'anthropic-key.txt'), spendFile: path.join(APP_DIR, 'copilot-spend.json') });
initCopilotOpinions({ captureFile: CAPTURE_FILE }); // station opinions read the persona's rated lines as voice examples
startNewsRefresh(); // keep the GalNet cache warm for TARS's news beat (real feed; best-effort)

// --- Automatic backup on startup ---
const BACKUP_DIR = path.join(APP_DIR, 'backups');
try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); } catch {}
try {
  const stateSize = fs.statSync(STATE_FILE).size;
  if (stateSize > 100) { // only backup if file has real data
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const backupPath = path.join(BACKUP_DIR, `colony-data.${ts}.json`);
    fs.copyFileSync(STATE_FILE, backupPath);
    console.log(`[Backup] Created ${backupPath} (${(stateSize / 1024).toFixed(0)}KB)`);
    // Keep only last 5 backups
    const backups = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith('colony-data.')).sort();
    while (backups.length > 5) {
      const old = backups.shift();
      try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch {}
    }
  }
} catch (e) { console.warn('[Backup] Failed:', e.message); }

function readGalleryMeta() {
  try { return JSON.parse(fs.readFileSync(GALLERY_META, 'utf-8')); } catch { return {}; }
}
function writeGalleryMeta(data) {
  try { fs.writeFileSync(GALLERY_META, JSON.stringify(data)); } catch (e) { console.error('[Gallery] Write error:', e.message); }
}

// What the gallery remembers about game shots beside its own entries (1.63.2): the shots deleted on purpose,
// so no start-up sweep or journal catch-up files them again, and whether the one-time move of old unclaimed
// F10s to the rolls has run. Its own small file — the gallery map itself is pools of photos and nothing else.
const GALLERY_SHOTS_FILE = path.join(APP_DIR, 'colony-gallery-shots.json');
function readShotLedger() {
  let text;
  try { text = fs.readFileSync(GALLERY_SHOTS_FILE, 'utf-8'); }
  catch (e) { return { removed: [], unreadable: !!e && e.code !== 'ENOENT' }; }
  try {
    const j = JSON.parse(text);
    return { ...j, removed: Array.isArray(j.removed) ? j.removed : [] };
  } catch { return { removed: [], unreadable: true }; }
}
function writeShotLedger(ledger) {
  // A file that is there but could not be read is never written over: it holds what was deleted on purpose.
  if (ledger.unreadable) { console.error('[Gallery] colony-gallery-shots.json could not be read — left as it is'); return false; }
  try { fs.writeFileSync(GALLERY_SHOTS_FILE, JSON.stringify(ledger)); return true; }
  catch (e) { console.error('[Gallery] Shot ledger write error:', e.message); return false; }
}
/** A game shot deleted from the gallery is remembered by name and time, so it is never filed again. */
function noteShotRemoved(entry) {
  const rec = removedShotRecord(entry, new Date().toISOString());
  if (!rec) return;
  const ledger = readShotLedger();
  ledger.removed.push(rec);
  writeShotLedger(ledger);
}

// --- Sightings (the postcard ledger) + F10 screenshot capture ---
// Gallery keys follow the EXISTING scheme ("system:x" / "system:x:body:y"), so photos
// recorded here show up on System Detail pages automatically — colonized or not.
// Tight on purpose: the real flow is tap-Record ↔ press-F10 within seconds of each
// other. A long window let unrelated same-system shots glom onto a sighting.
const SIGHTING_ATTACH_WINDOW_MS = 3 * 60 * 1000;
// F10 shots land here by default. The journal Filename is a token like
// "\ED_Pictures\Screenshot_0001.bmp", not an absolute path.
const ED_PICTURES_DIR = path.join(os.homedir(), 'Pictures', 'Frontier Developments', 'Elite Dangerous');
// Recent F10 shots, so Record→F10 and F10→Record both attach (same system, ±10 min).
const recentGameShots = []; // { ts, system, key, imageId, url, caption }

function galleryKeyFor(systemName, bodyName) {
  const sys = `system:${String(systemName).toLowerCase()}`;
  return bodyName ? `${sys}:body:${String(bodyName).toLowerCase()}` : sys;
}

function addImageToGalleryKey(key, entry) {
  const meta = readGalleryMeta();
  if (!Array.isArray(meta[key])) meta[key] = [];
  meta[key].push(entry);
  writeGalleryMeta(meta);
}

/** Every Screenshot event in the journals, oldest journal first. One pass; about a second for several hundred files. */
function readScreenshotEvents(journalDir) {
  const out = [];
  for (const file of listJournalFiles(journalDir)) {
    const p = file.fullPath || file;
    let text = '';
    try { text = fs.readFileSync(p, 'utf8'); } catch { continue; }
    if (!text.includes('"Screenshot"')) continue;
    for (const line of text.split('\n')) {
      if (line.indexOf('"event":"Screenshot"') < 0) continue;
      try { out.push(JSON.parse(line)); } catch { /* a torn line */ }
    }
  }
  return out;
}

/**
 * Pull in F10 surface shots the gallery never saw. recordGameScreenshot only runs while the exe is
 * live, so a marker taken with it closed has coordinates (the journal keeps those) but no picture —
 * and the picture is the point, since the HUD panel in frame is the only record of a deposit's
 * commodity, mineral amount and density. Originals stay in ED_Pictures, so they are recoverable.
 *
 * Runs at boot as well as on demand: nobody should have to press a button to see their own history.
 *
 * A shot is its file name AND its time (1.63.2). Until then this went by the name alone, and the game
 * reuses names: with no gallery entry carrying "Screenshot_0027.bmp", a 3 Sep marker on body 1 a was
 * paired with the file of that name in Pictures — a 4 Sep picture of a deposit on 2 f — and filed under
 * 1 a (14 Nov). Now a marker's shot is adopted only when it is not in the gallery already, was not
 * deleted from it on purpose, and the file in Pictures was written at the marker's own time.
 */
function adoptOrphanSurfaceShots(journalDir, events = null) {
  let adopted = 0;
  try {
    const meta = readGalleryMeta();
    const removed = readShotLedger().removed;
    for (const ev of events || readScreenshotEvents(journalDir)) {
      // Same test the marker list uses: Altitude is written only on/near a surface, so a docked
      // or in-space shot has none and is not a deposit photo.
      if (ev.Latitude == null || ev.Altitude == null || ev.Altitude >= 200) continue;
      const base = shotBaseName(ev.Filename);
      if (!base) continue;
      if (findShot(meta, base, ev.timestamp) || wasRemoved(removed, base, ev.timestamp)) continue;
      let written = NaN;
      try { written = fs.statSync(path.join(ED_PICTURES_DIR, base)).mtimeMs; } catch { continue; } // the picture is gone
      if (!fileIsThisShot(written, ev.timestamp)) continue; // the name belongs to a later picture now
      if (recordGameScreenshot(ev, { replay: true })) adopted += 1;
    }
  } catch (e) { console.error('[SurfaceMining] shot adoption:', e && e.message); }
  return adopted;
}

/**
 * One time, at the first start of 1.63.2: stamp every game shot already in the gallery with the shot it
 * is, and move the ones no Record-this-spot claimed out of the body and system pictures into their
 * system's F10 roll (fileShotsForRoll decides; it is pure and tested). A copy of colony-gallery.json goes
 * to backups/ first, nothing is deleted, and nothing is marked done unless the gallery was read and
 * written whole.
 */
function fileOldShotsOnce(events) {
  const ledger = readShotLedger();
  if (ledger.unreadable || ledger.rollMove) return null;
  let before = null;
  try { before = JSON.parse(fs.readFileSync(GALLERY_META, 'utf-8')); }
  catch (e) {
    if (!e || e.code !== 'ENOENT') { console.error('[Gallery] colony-gallery.json could not be read — old F10 shots left where they are:', e && e.message); return null; }
    before = {}; // no gallery yet: nothing to move, and nothing to move later either
  }
  const sightings = Object.values(liveState().sightings || {}).filter(Boolean);
  const { meta, report } = fileShotsForRoll(before, { screenshotEvents: events, sightings });
  const changed = report.stamped > 0 || report.moved > 0;
  if (changed) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const backup = path.join(BACKUP_DIR, `colony-gallery.before-f10-roll.${stamp}.json`);
    try {
      fs.copyFileSync(GALLERY_META, backup);
      fs.writeFileSync(GALLERY_META, JSON.stringify(meta));
    } catch (e) {
      console.error('[Gallery] F10 roll: could not back up or write colony-gallery.json — old F10 shots left where they are:', e && e.message);
      return null;
    }
    console.log(`[Gallery] F10 roll: ${report.moved} unclaimed F10 shot(s) moved out of body and system pictures into their system's roll; ${report.stamped} shot(s) stamped with their own time. Before: ${backup}`);
  }
  ledger.rollMove = { at: new Date().toISOString(), moved: report.moved, stamped: report.stamped, unstamped: report.unstamped, misfiled: report.misfiled };
  writeShotLedger(ledger);
  if (changed) broadcastEvent({ type: 'gallery_updated', timestamp: new Date().toISOString(), quiet: true });
  return report;
}

/**
 * Mark a gallery image as a UTILITY shot — taken to document something (a mining deposit's HUD
 * panel), not as a picture of the place. Representative thumbnails pick the first non-utility
 * image, so a photo of a rock face never becomes a system's hero shot. Set as soon as an F10 shot
 * is attached to a marker: a shot of a deposit panel is documentation whether or not the deposit
 * was ever worked, and a scanned-and-abandoned signal leaves the same HUD picture behind.
 * Re-encoding happens here for a WORKED deposit's shot; since 2026-09-06 every other gallery BMP
 * is converted too (on arrival, and at startup for what is already on disk).
 */
function flagGalleryUtility(imageId, { convert = true } = {}) {
  if (!imageId) return false;
  const meta = readGalleryMeta();
  let hit = false;
  for (const key of Object.keys(meta)) {
    const arr = meta[key];
    if (!Array.isArray(arr)) continue;
    for (const e of arr) {
      if (!e || e.id !== imageId) continue;
      if (!e.utility) { e.utility = true; hit = true; }
      // A worked deposit's photo is documentation for good: re-encode the 32MB F10 BMP as JPEG.
      // Runs for entries flagged earlier but still on .bmp too, so nothing stays huge by accident.
      if (convert && convertGalleryImageToJpeg(e)) hit = true;
    }
  }
  if (hit) writeGalleryMeta(meta);
  return hit;
}

/**
 * Re-encode a gallery BMP as JPEG (quality 90) in place. F10 always writes BMP — 31.6 MB per shot
 * at 3440x1440. Every gallery copy is converted: deposit shots when promoted (flagGalleryUtility),
 * postcards on arrival (recordGameScreenshot) and anything still on disk at startup
 * (convertAllGalleryBmps) — the commander's call of 2026-09-06, reversing the earlier 'postcards
 * stay BMP' (33 of them had grown to a gigabyte). The original in ED_Pictures is never touched;
 * only the gallery's copy changes. Uses the same PowerShell/System.Drawing path the voice code
 * already spawns, so it needs no new dependency inside the SEA exe. Measured on this machine:
 * 31.6 MB → 1.2 MB in 0.7 s.
 */
function jpegConvertArgs(src, dst) {
  const psq = (v) => `'${String(v).replace(/'/g, "''")}'`;
  const script = [
    'Add-Type -AssemblyName System.Drawing;',
    `$img=[System.Drawing.Image]::FromFile(${psq(src)});`,
    "$enc=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' };",
    '$p=New-Object System.Drawing.Imaging.EncoderParameters(1);',
    '$p.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality,[long]90);',
    `$img.Save(${psq(dst)},$enc,$p); $img.Dispose();`,
  ].join(' ');
  return ['-NoProfile', '-NonInteractive', '-Command', script];
}

/** The gallery file pair for an entry still on .bmp, or null. */
function bmpPairFor(entry) {
  if (!entry || !entry.url || !/\.bmp$/i.test(entry.url)) return null;
  const base = path.basename(entry.url);
  const src = path.join(GALLERY_DIR, base);
  if (!fs.existsSync(src)) return null;
  const dstName = base.replace(/\.bmp$/i, '.jpg');
  return { base, src, dstName, dst: path.join(GALLERY_DIR, dstName) };
}

/** After the encoder ran: verify the JPEG, point the entry at it, drop the BMP. */
function finishJpegConversion(entry, pair, ok, stderr) {
  const { base, src, dstName, dst } = pair;
  if (!ok || !fs.existsSync(dst) || fs.statSync(dst).size < 1024) {
    console.warn(`[Gallery] JPEG conversion failed for ${base}${stderr ? `: ${String(stderr).slice(0, 200)}` : ''}`);
    try { if (fs.existsSync(dst)) fs.unlinkSync(dst); } catch { /* ignore */ }
    return false;
  }
  const before = fs.statSync(src).size;
  entry.url = `/gallery-images/${dstName}`;
  try { fs.unlinkSync(src); } catch { /* keep both if the delete fails; the meta already points at the jpg */ }
  console.log(`[Gallery] ${base} → ${dstName} (${(before / 1048576).toFixed(1)}MB → ${(fs.statSync(dst).size / 1024).toFixed(0)}KB)`);
  return true;
}

function convertGalleryImageToJpeg(entry) {
  const pair = bmpPairFor(entry);
  if (!pair) return false;
  let r;
  try {
    r = spawnSync('powershell.exe', jpegConvertArgs(pair.src, pair.dst), { timeout: 30000, windowsHide: true });
  } catch (e) {
    console.warn('[Gallery] JPEG conversion failed to start:', e && e.message);
    return false;
  }
  return finishJpegConversion(entry, pair, r.status === 0, r.stderr);
}

/** Same conversion without blocking the server — the backfill and the on-arrival path use this. */
function convertGalleryImageToJpegAsync(entry) {
  const pair = bmpPairFor(entry);
  if (!pair) return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile('powershell.exe', jpegConvertArgs(pair.src, pair.dst), { timeout: 60000, windowsHide: true }, (err, _stdout, stderr) => {
      resolve(finishJpegConversion(entry, pair, !err, stderr || (err && err.message)));
    });
  });
}

/** Convert one gallery entry by id, re-reading the meta around the encode so no other write is lost. */
async function convertGalleryEntryById(imageId) {
  const meta = readGalleryMeta();
  for (const arr of Object.values(meta)) {
    if (!Array.isArray(arr)) continue;
    const e = arr.find((x) => x && x.id === imageId);
    if (!e) continue;
    if (!/\.bmp$/i.test(e.url || '')) return false;
    const ok = await convertGalleryImageToJpegAsync(e);
    if (ok) {
      // The meta may have been rewritten while the encoder ran; apply the one change to a fresh copy.
      const fresh = readGalleryMeta();
      for (const fa of Object.values(fresh)) {
        if (!Array.isArray(fa)) continue;
        const fe = fa.find((x) => x && x.id === imageId);
        if (fe) fe.url = e.url;
      }
      writeGalleryMeta(fresh);
    }
    return ok;
  }
  return false;
}

/**
 * Every gallery entry still on .bmp, converted one at a time in the background. Runs once after
 * boot and on POST /api/gallery/convert. A second call while one is running just reports it.
 */
let galleryBmpBackfill = null; // { startedAt, converted, failed, total }
async function convertAllGalleryBmps() {
  if (galleryBmpBackfill && !galleryBmpBackfill.done) return { ...galleryBmpBackfill, running: true };
  const ids = [];
  for (const arr of Object.values(readGalleryMeta())) {
    if (!Array.isArray(arr)) continue;
    for (const e of arr) if (e && e.id && /\.bmp$/i.test(e.url || '')) ids.push(e.id);
  }
  galleryBmpBackfill = { startedAt: new Date().toISOString(), converted: 0, failed: 0, total: ids.length, done: ids.length === 0 };
  if (!ids.length) return { ...galleryBmpBackfill };
  console.log(`[Gallery] ${ids.length} BMP${ids.length === 1 ? '' : 's'} in the gallery — converting to JPEG in the background`);
  for (const id of ids) {
    try { (await convertGalleryEntryById(id)) ? galleryBmpBackfill.converted++ : galleryBmpBackfill.failed++; }
    catch (e) { galleryBmpBackfill.failed++; console.warn('[Gallery] convert error:', e && e.message); }
  }
  galleryBmpBackfill.done = true;
  console.log(`[Gallery] BMP backfill done — ${galleryBmpBackfill.converted} converted, ${galleryBmpBackfill.failed} failed`);
  return { ...galleryBmpBackfill };
}

/** Move an image's meta entry between gallery keys (used when a buffered F10 shot
 *  gets adopted by a sighting recorded moments later). The file itself never moves. */
function moveGalleryImage(imageId, fromKey, toKey) {
  if (fromKey === toKey) return false;
  const meta = readGalleryMeta();
  const src = Array.isArray(meta[fromKey]) ? meta[fromKey] : [];
  const idx = src.findIndex((e) => e && e.id === imageId);
  if (idx === -1) return false;
  const [entry] = src.splice(idx, 1);
  if (!Array.isArray(meta[toKey])) meta[toKey] = [];
  meta[toKey].push(entry);
  writeGalleryMeta(meta);
  return true;
}

/**
 * In-game F10 Screenshot journal event → copy the BMP into the gallery and file it.
 *
 * WHERE (1.63.2): a shot a "Record this spot" press claims — same system, within the window, either
 * order — goes into that spot's pictures. Every other F10 goes to the system's F10 roll, carrying where
 * the journal says it was taken. Until 1.63.2 an unclaimed shot went straight into the pictures of the
 * nearest body the journal named (the v1.36.0 rule, from when an F10 was only ever a postcard): a cockpit
 * shot of the carrier became a picture of body 2 b, and a shot taken docked was filed under a "body"
 * named after the station.
 *
 * WHICH SHOT: the file name AND the time, stamped on the entry (shotFile / shotAt). The game reuses file
 * names, so an event read late (`replay`: a journal catch-up, the start-up sweep) is filed only when the
 * file in Pictures was written at the event's own time. A shot already in the gallery, or deleted from it
 * on purpose, is never filed again.
 *
 * The copy is re-encoded to JPEG right after it lands (31.6 MB → ~1.2 MB); the .bmp URL announced first
 * keeps resolving because the image route falls back to the .jpg sibling. Returns true when it was filed.
 */
function recordGameScreenshot(ev, { replay = false } = {}) {
  const basename = shotBaseName(ev && ev.Filename);
  if (!basename) return false;
  const src = path.join(ED_PICTURES_DIR, basename);
  let srcStat = null;
  try { srcStat = fs.statSync(src); } catch { srcStat = null; }
  if (!srcStat) {
    console.warn(`[Sightings] F10 shot not found at ${src} — non-default screenshot folder?`);
    return false;
  }
  if (replay && !fileIsThisShot(srcStat.mtimeMs, ev.timestamp)) {
    console.warn(`[Sightings] ${basename}: the file in Pictures was written ${new Date(srcStat.mtimeMs).toISOString()}, not at this shot (${ev.timestamp}) — not filed`);
    return false;
  }
  if (findShot(readGalleryMeta(), basename, ev.timestamp)) return false;
  if (wasRemoved(readShotLedger().removed, basename, ev.timestamp)) return false;
  const st = readStateFile();
  const system = ev.System || (st.commanderPosition && st.commanderPosition.systemName) || null;
  if (!system) {
    console.warn(`[Sightings] ${basename}: the journal names no system for this shot — not filed`);
    return false;
  }
  // ALT+F10 hi-res captures run ~500 MB each ("I had no idea it was going to be
  // half a gig!") — don't silently balloon the gallery. Skip with a visible note;
  // the original stays in Pictures for manual attach if genuinely wanted.
  const MAX_ATTACH_BYTES = 100 * 1024 * 1024;
  const srcSize = srcStat.size;
  if (srcSize > MAX_ATTACH_BYTES) {
    const sizeMB = Math.round(srcSize / 1048576);
    console.warn(`[Sightings] Skipped ${basename} (${sizeMB} MB hi-res) — left in Pictures; attach manually if wanted.`);
    broadcastEvent({ type: 'screenshot_saved', skipped: true, sizeMB, system, body: ev.Body || null, timestamp: ev.timestamp });
    return false;
  }
  const ext = (path.extname(basename) || '.bmp').slice(1).toLowerCase();
  const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const filename = `${id}.${ext}`;
  try {
    fs.copyFileSync(src, path.join(GALLERY_DIR, filename));
  } catch (e) {
    console.error('[Sightings] F10 copy failed:', e.message);
    return false;
  }
  const url = `/gallery-images/${filename}`;
  const ts = Date.parse(ev.timestamp) || Date.now();

  // Newest sighting from the same system inside the window claims the shot; nothing else puts an F10
  // among a place's pictures.
  const match = Object.values(st.sightings || {})
    .filter((s) => s && s.systemName === system && Math.abs(ts - Date.parse(s.recordedAt)) <= SIGHTING_ATTACH_WINDOW_MS)
    .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1))[0];
  const key = match ? match.galleryKey : f10RollKey(system);
  addImageToGalleryKey(key, {
    id, url, caption: basename, addedAt: new Date().toISOString(),
    shotFile: basename, ...(ev.timestamp ? { shotAt: ev.timestamp } : {}), ...(ev.Body ? { shotBody: ev.Body } : {}),
  });
  if (match) {
    applyStatePatch({ sightings: { __upsert: { [match.id]: { ...match, autoShots: (match.autoShots || 0) + 1 } } } });
  }
  // `live`: taken just now with the exe watching, not an old shot read at a catch-up. The add-on game asks for the
  // newest such shot when the commander wants their next F10 as a leader's picture (1.93.0, latestLiveShot).
  const filedAt = Date.now();
  recentGameShots.push({ ts, system, key, imageId: id, url, caption: basename, filedAt, live: !replay && filedAt - ts <= 120000 });
  while (recentGameShots.length > 20) recentGameShots.shift();
  console.log(`[Sightings] F10 shot ${basename} → ${key}${match ? ' (attached to sighting)' : ''}`);
  broadcastEvent({ type: 'screenshot_saved', system, body: ev.Body || null, url, attached: !!match, roll: !match, timestamp: ev.timestamp });
  if (ext === 'bmp') convertGalleryEntryById(id).catch((e) => console.warn('[Gallery] on-arrival convert:', e && e.message));
  scheduleShotRead({ ev, src, basename, imageId: id });
  return true;
}

// --- The co-pilot looks at the shot (1.62.0, Anthropic API only) ---
// A few seconds after the F10, so the journal tick that carried it has finished with the gallery. Only fresh
// shots: the boot-time adoption of old surface shots goes through recordGameScreenshot too, and must
// never spend a call. The original in Pictures is only ever READ — a scaled copy (longest edge 1,568 px,
// the size the API reads at) goes to a temp file.
const SHOT_READ_DELAY_MS = 4000;

function visionResizeArgs(src, dst, maxEdge) {
  const psq = (v) => `'${String(v).replace(/'/g, "''")}'`;
  const script = [
    'Add-Type -AssemblyName System.Drawing;',
    `$img=[System.Drawing.Image]::FromFile(${psq(src)});`,
    `$s=[Math]::Min(1.0, ${Number(maxEdge)} / [Math]::Max($img.Width, $img.Height));`,
    '$w=[int][Math]::Round($img.Width*$s); $h=[int][Math]::Round($img.Height*$s);',
    '$bmp=New-Object System.Drawing.Bitmap($w,$h); $g=[System.Drawing.Graphics]::FromImage($bmp);',
    '$g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;',
    '$g.DrawImage($img,0,0,$w,$h); $g.Dispose(); $img.Dispose();',
    "$enc=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' };",
    '$p=New-Object System.Drawing.Imaging.EncoderParameters(1);',
    '$p.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality,[long]85);',
    `$bmp.Save(${psq(dst)},$enc,$p); $bmp.Dispose();`,
  ].join(' ');
  return ['-NoProfile', '-NonInteractive', '-Command', script];
}

function downscaleForVision(src) {
  return new Promise((resolve) => {
    const dst = path.join(os.tmpdir(), `edca-shot-${process.pid}-${Date.now()}.jpg`);
    execFile('powershell.exe', visionResizeArgs(src, dst, 1568), { timeout: 30000, windowsHide: true }, (err) => {
      if (err) { console.warn('[CopilotShots] resize failed:', err.message); resolve(null); return; }
      let buf = null;
      try { buf = fs.readFileSync(dst); } catch { buf = null; }
      try { fs.unlinkSync(dst); } catch { /* temp file */ }
      resolve(buf);
    });
  });
}

/** Merge fields into one gallery entry by id. */
function updateGalleryEntry(imageId, fields) {
  const meta = readGalleryMeta();
  let hit = false;
  for (const arr of Object.values(meta)) {
    for (const e of Array.isArray(arr) ? arr : []) {
      if (e && e.id === imageId) { Object.assign(e, fields); hit = true; }
    }
  }
  if (hit) writeGalleryMeta(meta);
  return hit;
}

// The state as applyStatePatch will merge into it — a patch still waiting to be flushed included.
// Reading the disk alone could hand back a station record older than the one about to be written.
const liveState = () => (pendingState ?? readStateFile()) || {};

// --- Arrival briefing (1.64.0) ---
// Coordinates for systems the commander has none for: the populated-systems store by name, re-indexed every ten minutes.
let populatedIndex = { at: 0, byName: new Map() };
function populatedCoords(name) {
  if (Date.now() - populatedIndex.at > 600000) {
    const byName = new Map();
    try { for (const r of getPopulatedSystems().systems || []) if (r && r.name) byName.set(String(r.name).toLowerCase(), [r.x, r.y, r.z]); } catch { /* the store is optional */ }
    populatedIndex = { at: Date.now(), byName };
  }
  const p = populatedIndex.byName.get(String(name || '').toLowerCase());
  return p && p.every((v) => typeof v === 'number' && Number.isFinite(v)) ? p : null;
}
function systemCoords(name) {
  const k = (liveState().knownSystems || {})[String(name || '').toLowerCase()];
  const c = k && k.coordinates;
  if (c && [c.x, c.y, c.z].every((v) => typeof v === 'number' && Number.isFinite(v))) return [c.x, c.y, c.z];
  return populatedCoords(name);
}
/** The briefing for the station the commander is coming in to, from everything on file at this moment. */
function buildBriefingFor(target) {
  const st = liveState();
  const entry = (st.systemFactions || {})[String(target.systemName || '').toLowerCase()] || null;
  const ticks = getTickHistory().map((t) => Date.parse(t)).filter(Number.isFinite);
  // What is aboard is in Cargo.json, not in the state (the browser keeps its own copy from the ship_cargo push).
  let cargo = null;
  try { const sc = readShipCargo(resolveJournalDir((st.settings || {}).journalDirOverride)); cargo = sc ? sc.items : null; } catch { cargo = null; }
  return buildArrivalBriefing({
    state: st, target, cargo, liveMarkets: getLiveMarkets(), liveDocks: getLiveDocks(),
    feed: feedFor(target.systemName),
    pending: pendingFor({ systemName: target.systemName, systemAddress: target.systemAddress ?? null, ticks, entry }),
    routes: provenRoutes(), dockedNeed: dockedPadNeeds(), coords: populatedCoords,
    daylight: (() => { try { return daylightAt(target.marketId); } catch { return null; } })(),
  });
}

/**
 * A settlement terminal that was read (1.91.0): its lockers and key codes are kept for the settlement, put on the
 * overlay for a few seconds, and the on-foot cards are told to ask again. With "Read settlement terminals from F10
 * shots" switched off (1.92.0) nothing is kept or shown, whichever read found it.
 */
function keepTerminal(terminal, settings, spot = null) {
  const s = settings || {};
  if (!terminal || s.terminalShots === false) return;
  const room = noteTerminal(spot ? { ...terminal, pos: spot } : terminal);
  if (!room) return;
  if (s.overlayEnabled !== false) { for (const m of overlayMessagesFor(room)) sendOverlayMessage(m); }
  touchOnFoot();
}

// Where the commander is on foot at a settlement right now, by the on-foot log. Null anywhere else.
const footSettlementNow = () => { try { return footSettlementOf(onFootSnapshot().now); } catch { return null; } };

/**
 * Where the commander stands on foot at this moment (1.94.0): { lat, lon, body, radius }, or null in the ship, in the
 * SRV or with no position. From the status file's position and flags, and nothing else of it.
 */
function footSpotNow() {
  try {
    const p = livePosition();
    if (!p || !p.onFoot || p.lat == null || p.lon == null) return null;
    return { lat: p.lat, lon: p.lon, body: p.body || null, radius: liveBodyRadius(p.body) };
  } catch { return null; }
}

/**
 * Where an F10 was pressed on foot: the shot's own position when the journal line carries one, else where the status
 * file has the commander as that line is read. A terminal is read standing at it, so this is the terminal's spot.
 */
function shotSpot(ev) {
  const here = footSpotNow();
  if (!here) return null;
  const own = ev && typeof ev.Latitude === 'number' && typeof ev.Longitude === 'number';
  return { lat: own ? ev.Latitude : here.lat, lon: own ? ev.Longitude : here.lon, radius: here.radius };
}

function scheduleShotRead({ ev, src, basename, imageId }) {
  const settings = liveState().settings || {};
  // 'full' = the co-pilot reads the shot; 'terminal' (1.92.0) = it does not, and a shot taken on foot at a
  // settlement is read for a terminal's lockers and key codes only. One shot is one call, never both.
  const foot = footSettlementNow(); // where the F10 was pressed; the read files the codes under it
  const read = shotReadFor(settings, { foot, inSrv: isInSrvNow() });
  if (!read) return;
  const spot = foot ? shotSpot(ev) : null; // taken now, before the wait and the read: the commander walks on
  const at = Date.parse(ev && ev.timestamp);
  if (!Number.isFinite(at) || Date.now() - at > 120000) return; // an old shot being adopted — never read
  if (read === 'terminal') {
    setTimeout(() => {
      downscaleForVision(src).then((buf) => {
        if (!buf) return null;
        const st = liveState();
        return readTerminalShot({ ev, image: { mediaType: 'image/jpeg', data: buf.toString('base64') }, settings: st.settings || {}, foot })
          .then((r) => { if (r && r.terminal) keepTerminal(r.terminal, st.settings, spot); });
      }).catch((e) => console.error('[CopilotShots] terminal read failed:', e && e.message));
    }, SHOT_READ_DELAY_MS);
    return;
  }
  // A deposit shot — on the ground while surface mining is under way — is a HUD record, not the place.
  // Decided from this shot's own event and the live mining state; never by file name (1.62.1).
  let mining = false;
  try { mining = !!getSurfaceSnapshot().active; } catch { mining = false; }
  if (isDepositShot(ev, mining)) { console.log(`[CopilotShots] ${basename}: taken while surface mining — a deposit record, not read`); return; }
  const seq = noteShotTaken();
  setTimeout(() => {
    downscaleForVision(src).then((buf) => {
      if (!buf) return null;
      const st = liveState();
      const dock = st.currentDock || null;
      return readScreenshot({
        ev, image: { mediaType: 'image/jpeg', data: buf.toString('base64') }, state: st, settings: st.settings || {}, seq, inSrv: isInSrvNow(),
        deps: {
          broadcastEvent, captureLine: captureStore.capture, canSpeak: copilotCanSpeak, noteLine: noteExternalLine,
          // Where the commander is on foot, by the app's own name for it: a terminal's key codes are filed under it.
          footPlace: () => { const n = onFootSnapshot().now; return n ? { place: n.place, system: n.system, body: n.body } : null; },
        },
      }).then((r) => {
        if (!r) return;
        const now = new Date().toISOString();
        keepTerminal(r.terminal, st.settings, spot);
        updateGalleryEntry(imageId, {
          vision: { kind: r.kind, description: r.description, tags: r.tags, at: now, model: r.model, ...(r.silent ? { silent: r.silent } : {}), ...(r.fixes && r.fixes.length ? { fixed: r.fixes } : {}) },
          ...(r.line ? { copilotLine: { line: r.line, persona: r.persona, at: now } } : {}),
        });
        // The representative goes on the station's own record in the app, shown on the station.
        if (r.station && dock && dock.marketId != null) {
          const key = String(dock.marketId);
          // Read and written in the same tick, from the same state applyStatePatch merges into: every
          // other field of the station record is carried over exactly as it stands.
          const current = (liveState().knownStations || {})[key];
          if (current) applyStatePatch({ knownStations: { __upsert: { [key]: { ...current, representative: r.station } } } });
        }
        broadcastEvent({ type: 'gallery_updated', imageId, timestamp: now, quiet: true });
      });
    }).catch((e) => console.error('[CopilotShots] failed:', e && e.message));
  }, SHOT_READ_DELAY_MS);
}

let stateWriteTimer = null;
let pendingState = null;

// --- SSE (Server-Sent Events) for Companion page ---
const sseClients = [];

function broadcastEvent(event) {
  // Radar recenter rides the existing position broadcast — one hook, no new plumbing.
  if (event && event.type === 'commander_position' && event.position) {
    try {
      const p = event.position;
      const moved = recenterRadar(p.systemName, p.coordinates);
      if (moved && p.coordinates) {
        void refreshLookback(readStateFile(), p.systemName, [p.coordinates.x, p.coordinates.y, p.coordinates.z]);
      }
      if (moved) {
        // one EDSM call per jump (10-min cache inside) — feeds the CENTER TRAFFIC readout
        getEdsmTraffic(p.systemName).then((t) => setCenterTraffic(p.systemName, t)).catch(() => {});
      }
    } catch (e) { console.error('[Radar] recenter failed:', e && e.message); }
  }
  // Speech rides the existing line broadcast, same trick as the radar hook above — one place
  // instead of the five emit sites in copilot.js. The client then asks for audio by ID, so the
  // server only ever speaks words it wrote itself.
  if (event && event.type === 'copilot_line' && event.id && event.line) {
    try { registerLine(event.id, event.line, event.mood); }
    catch (e) { console.error('[CopilotVoice] register failed:', e && e.message); }
  }
  // The add-on game's day turns with the galaxy tick (1.69.0). The tick poll announces a new tick here, so this is
  // the one line the add-on needs: it knows nothing else of the tick service.
  if (event && event.type === 'galaxy_tick' && event.lastGalaxyTick) {
    try { lepusApi.tick(event.lastGalaxyTick); } catch (e) { console.error('[Lepus] tick failed:', e && e.message); }
  }
  const data = `data: ${JSON.stringify(event)}\n\n`;
  let delivered = 0;
  let dropped = 0;
  for (let i = sseClients.length - 1; i >= 0; i--) {
    try {
      sseClients[i].write(data);
      delivered++;
    } catch {
      sseClients.splice(i, 1);
      dropped++;
    }
  }
  // Skip noisy heartbeats; log everything else so we can prove broadcasts are firing.
  if (event && event.type !== 'heartbeat' && event.type !== 'approach_sample' && !event.quiet) {
    const src = event.source ? ` source=${event.source}` : '';
    console.log(`[SSE] broadcast ${event.type}${src} → ${delivered} client(s)${dropped ? ` (dropped ${dropped} dead)` : ''}`);
  }
}

// Heartbeat to keep SSE connections alive
setInterval(() => {
  broadcastEvent({ type: 'heartbeat', timestamp: new Date().toISOString() });
}, 30000);

// The log is a full journal replay (~1 s for 585 files); cached until a journal file changes,
// and never more often than once a minute while one is being written.
let logCache = null;
function commanderLogCached(journalDir, state) {
  let stamp = '';
  try {
    const files = fs.readdirSync(journalDir).filter((f) => /^Journal.*\.log$/i.test(f));
    let newest = 0;
    for (const f of files) { try { newest = Math.max(newest, fs.statSync(path.join(journalDir, f)).mtimeMs); } catch { /* skip */ } }
    stamp = `${files.length}|${Math.floor(newest / 60_000)}`;
  } catch { stamp = 'none'; }
  if (logCache && logCache.stamp === stamp && Date.now() - logCache.builtMs < 10 * 60_000) return logCache;
  let gallery = {};
  try { gallery = readGalleryMeta(); } catch { gallery = {}; }
  // The Rhino's work is in the app's own surface ledger, not the journal — without it a night of
  // mining reads as an empty sitting.
  let surfaceVisits = [];
  try { surfaceVisits = getSurfaceSummary(() => 0, null, null).visits || []; } catch { surfaceVisits = []; }
  // Ring mining is the same: the journal says what was refined, the rock log says in which ring.
  let rocks = [];
  try { rocks = readRocks() || []; } catch { rocks = []; }
  // Every F10 shot the mining log claims is a picture of a deposit panel, not of the place. The
  // utility flag says the same thing, but only for markers that have been read back at least once —
  // the filenames are the durable answer, and they keep HUD shots off the log's photo strips.
  let depotShots = new Set();
  try { depotShots = surfaceDepotShotFiles(); } catch { depotShots = new Set(); }
  const events = readJournalEvents(journalDir);
  const log = buildCommanderLog({ events, state, gallery, surfaceVisits, rocks, depotShots });
  logCache = { stamp, builtMs: Date.now(), at: new Date().toISOString(), events, log };
  return logCache;
}

function readStateFile() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const txt = fs.readFileSync(STATE_FILE, 'utf8');
      return JSON.parse(txt);
    }
  } catch (e) {
    console.error('[State] Read error:', e.message);
  }
  return {};
}


/**
 * Rebuild every station's former-name list from the journals, at boot, without being asked.
 * A station keeps its market id through a rename, but an FSS signal records only a name — so
 * without this the same station lists once per name it has ever had (Sassoon Vision, Rao Refinery
 * and Kalian Port are one market id). Sync All does the same rebuild, but nobody should have to run
 * one to stop seeing a station three times. Idempotent: re-running only ever adds names.
 */
function backfillStationNameHistory(journalDir) {
  try {
    const dh = extractDockHistory(journalDir);
    const existing = (pendingState ?? readStateFile()).knownStations || {};
    const upsert = {};
    let renamed = 0;
    for (const [mid, d] of dh) {
      const prior = existing[String(mid)];
      if (!prior) continue;
      const merged = mergeNameHistory(prior.nameHistory, d.nameHistory);
      const before = (prior.nameHistory || []).map((h) => h.name).join('|');
      if (merged.map((h) => h.name).join('|') === before) continue;
      // The dossier's name is whatever the last non-placeholder dock called it; the rest are history.
      upsert[String(mid)] = Object.assign({}, prior, { nameHistory: merged, stationName: d.stationName || prior.stationName });
      if (merged.length) renamed += 1;
    }
    const n = Object.keys(upsert).length;
    if (n === 0) { console.log('[NameHistory] up to date'); return; }
    applyStatePatch({ knownStations: { __upsert: upsert } });
    console.log(`[NameHistory] rebuilt from journals — ${renamed} station(s) carry a former name (${n} record(s) updated)`);
  } catch (e) {
    console.error('[NameHistory] backfill failed:', e.message);
  }
}

/**
 * Union of two former-name lists, oldest first, deduped by name. The dossier's own record and the
 * journal replay can each know a name the other missed — the client writes one on every dock, the
 * extractor rebuilds the whole chain — and losing either would let a dead name resurface.
 */
function mergeNameHistory(prior, fresh) {
  const out = [];
  for (const h of [...(Array.isArray(prior) ? prior : []), ...(Array.isArray(fresh) ? fresh : [])]) {
    if (!h || !h.name || out.some((x) => x.name === h.name)) continue;
    out.push({ name: h.name, changedAt: h.changedAt || null });
  }
  return out.sort((a, b) => String(a.changedAt || '').localeCompare(String(b.changedAt || ''))).slice(-10);
}

/**
 * Apply a sparse state patch: read existing, merge, write debounced, broadcast SSE.
 * Used by the live watcher + processors so state updates flow through one path.
 * The state_updated broadcast triggers persist rehydrate on every connected client.
 */
function applyStatePatch(patch, opts = {}) {
  if (!patch || typeof patch !== 'object' || Object.keys(patch).length === 0) return;
  // Critical: read pendingState first, fall back to disk. Otherwise patches
  // landing within the 500ms debounce window stomp each other — the second
  // patch reads stale disk data and overwrites the first patch's pendingState.
  // Same fix as GET /api/state. This was the Cavallo Nero "lost market" bug.
  const existing = pendingState ?? readStateFile();
  const merged = mergeStatePatch(existing, patch, opts);
  writeStateDebounced(merged);
  // The on-foot health warning goes by the settings as they stand (1.86.0): it cannot re-read a file this size four times a second.
  if (patch.settings) { try { setFootHealthSettings(merged.settings || {}); } catch { /* best-effort */ } }
  broadcastEvent({
    type: 'state_updated',
    source: 'watcher',
    timestamp: new Date().toISOString(),
  });
}

function writeStateDebounced(data) {
  pendingState = data;
  if (stateWriteTimer) clearTimeout(stateWriteTimer);
  stateWriteTimer = setTimeout(() => {
    if (pendingState !== null) {
      try {
        const newJson = JSON.stringify(pendingState);
        // Size-check protection: refuse to overwrite with much smaller data
        try {
          const existingSize = fs.statSync(STATE_FILE).size;
          if (existingSize > 1000 && newJson.length < existingSize * 0.3) {
            console.error(`[State] BLOCKED write — new data (${(newJson.length/1024).toFixed(0)}KB) is <30% of existing (${(existingSize/1024).toFixed(0)}KB). Possible empty state overwrite.`);
            pendingState = null;
            return;
          }
        } catch { /* file doesn't exist yet, ok to write */ }
        fs.writeFileSync(STATE_FILE, newJson);
        console.log(`[State] Saved colony-data.json (${(newJson.length / 1024).toFixed(0)}KB)`);
      } catch (e) {
        console.error('[State] Write error:', e.message);
      }
      pendingState = null;
    }
  }, 500);
}


// MIME types for static file serving
const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

// Proxy targets (same as vite.config.ts)
const PROXIES = {
  '/edsm-api': { host: 'www.edsm.net', prefix: '/edsm-api' },
  '/ardent-api': { host: 'api.ardent-insight.com', prefix: '/ardent-api' },
  '/spansh-api': { host: 'spansh.co.uk', prefix: '/spansh-api' },
};

// War & Peace cache — keyed by JSON.stringify({referenceSystem,radius,states,allegiances,size}).
// TTL = until next BGS tick (Thursday 07:00 UTC), since faction states only update weekly.
const warPeaceCache = new Map();

function nextBgsTick(now) {
  // Returns timestamp (ms) of the next Thursday 07:00 UTC after `now`.
  // Day-of-week: Sun=0 ... Thu=4. If today is Thursday before 07:00 UTC, return today's 07:00.
  // Otherwise advance to the next Thursday.
  const d = new Date(now);
  d.setUTCHours(7, 0, 0, 0);
  const dayUTC = d.getUTCDay();
  const targetDay = 4; // Thursday
  let daysUntil = (targetDay - dayUTC + 7) % 7;
  if (daysUntil === 0 && d.getTime() <= now) daysUntil = 7;
  d.setUTCDate(d.getUTCDate() + daysUntil);
  return d.getTime();
}

// Synthesize a ScoutReport from Spansh + EDSM data. Either source may be missing.
function buildScoutReport(systemName, spanshSys, edsmData) {
  const conflictStateSet = new Set(['War', 'Civil War', 'Election']);
  const sources = { spansh: !!spanshSys, edsm: !!edsmData };

  // Prefer Spansh's id64 → that's the authoritative systemAddress
  const systemAddress = (spanshSys && spanshSys.id64) || (edsmData && edsmData.id64) || 0;
  const population = spanshSys ? spanshSys.population : (edsmData && edsmData.population) || 0;
  const controllingFaction = spanshSys ? spanshSys.controlling_minor_faction
    : (edsmData && edsmData.controllingFaction && edsmData.controllingFaction.name) || undefined;
  const controllingFactionState = spanshSys ? spanshSys.controlling_minor_faction_state : undefined;
  const systemAllegiance = spanshSys ? spanshSys.allegiance : undefined;
  const power = spanshSys ? spanshSys.power : undefined;
  const powerState = spanshSys ? spanshSys.power_state : undefined;

  // Build merged faction list. Prefer EDSM (more current), fall back to Spansh.
  const factions = [];
  const seen = new Set();
  if (edsmData && Array.isArray(edsmData.factions)) {
    for (const f of edsmData.factions) {
      if (!f || !f.name || seen.has(f.name)) continue;
      seen.add(f.name);
      factions.push({
        name: f.name,
        allegiance: f.allegiance || '',
        government: f.government || '',
        influence: f.influence || 0,
        state: f.state || 'None',
        activeStates: (f.activeStates || []).map((s) => typeof s === 'string' ? s : s.state),
        pendingStates: (f.pendingStates || []).map((s) => typeof s === 'string' ? s : s.state),
        recoveringStates: (f.recoveringStates || []).map((s) => typeof s === 'string' ? s : s.state),
      });
    }
  }
  if (spanshSys && Array.isArray(spanshSys.minor_faction_presences)) {
    for (const f of spanshSys.minor_faction_presences) {
      if (!f || !f.name || seen.has(f.name)) continue;
      seen.add(f.name);
      factions.push({
        name: f.name,
        allegiance: f.allegiance || '',
        government: f.government || '',
        influence: f.influence || 0,
        state: f.state || 'None',
        activeStates: (f.active_states || []).map((s) => typeof s === 'string' ? s : s.state),
        pendingStates: (f.pending_states || []).map((s) => typeof s === 'string' ? s : s.state),
        recoveringStates: (f.recovering_states || []).map((s) => typeof s === 'string' ? s : s.state),
      });
    }
  }

  // Group conflict-state factions and infer pairs.
  // ED conflicts are 1-vs-1, so when 2 factions share the same state in a system,
  // they're almost always paired against each other. >2 same-state means multiple
  // simultaneous conflicts — flag as unpaired and let the user verify in-system.
  const byState = new Map();
  for (const f of factions) {
    if (!conflictStateSet.has(f.state)) continue;
    if (!byState.has(f.state)) byState.set(f.state, []);
    byState.get(f.state).push(f);
  }
  const conflictPairs = [];
  for (const [state, list] of byState) {
    if (list.length === 2) {
      conflictPairs.push({ state, factions: list, paired: true });
    } else if (list.length > 0) {
      // Multiple — emit one entry per faction so UI can list them, paired:false
      conflictPairs.push({ state, factions: list, paired: false });
    }
  }

  // Combat anchors: Spansh stations array, filtered to those owned by conflict factions.
  // Drop fleet carriers (transient).
  const NON_ANCHORS = new Set(['Drake-Class Carrier', 'FleetCarrier']);
  const conflictFactionNames = new Set(factions.filter((f) => conflictStateSet.has(f.state)).map((f) => f.name));
  const combatAnchors = [];
  const serviceStations = [];
  if (spanshSys && Array.isArray(spanshSys.stations)) {
    for (const st of spanshSys.stations) {
      if (!st || !st.name) continue;
      if (st.type && NON_ANCHORS.has(st.type)) continue;
      const services = Array.isArray(st.services) ? st.services.map((s) => s.toLowerCase()) : [];
      const hasRefuel = services.includes('refuel');
      const hasRepair = services.includes('repair');
      const hasRearm = services.includes('rearm') || services.includes('restock');
      const anchor = {
        name: st.name,
        type: st.type || '',
        distanceLs: st.distance_to_arrival,
        controllingFaction: st.controlling_minor_faction || '',
        hasRefuel,
        hasRepair,
        hasRearm,
      };
      if (st.controlling_minor_faction && conflictFactionNames.has(st.controlling_minor_faction)) {
        combatAnchors.push(anchor);
      }
      if (hasRefuel && hasRepair && hasRearm) {
        serviceStations.push(anchor);
      }
    }
  }
  combatAnchors.sort((a, b) => (a.distanceLs ?? Infinity) - (b.distanceLs ?? Infinity));
  serviceStations.sort((a, b) => (a.distanceLs ?? Infinity) - (b.distanceLs ?? Infinity));

  const notes = [];
  if (!sources.spansh) notes.push('Spansh data unavailable for this system — installations/services may be incomplete.');
  if (!sources.edsm) notes.push('EDSM data unavailable — using Spansh-only state info.');
  if (conflictPairs.some((p) => !p.paired)) {
    notes.push('Multiple simultaneous conflicts detected. In-game CZ list shows the actual pairings — verify before dropping in.');
  }

  const now = new Date();
  const expiresAt = new Date(nextBgsTick(now.getTime())).toISOString();

  return {
    systemName,
    systemAddress,
    scoutedAt: now.toISOString(),
    expiresAt,
    population,
    controllingFaction,
    controllingFactionState,
    systemAllegiance,
    power,
    powerState,
    conflictPairs,
    combatAnchors,
    serviceStations,
    notes,
    sources,
  };
}

// Resolve a system name to its canonical case via Spansh's name search (which IS case-insensitive
// unlike reference_system). Cached for the lifetime of the process — system names don't change.
const systemNameCache = new Map(); // lowercaseInput → canonicalName | null

async function resolveSystemName(name) {
  const key = (name || '').trim().toLowerCase();
  if (!key) return null;
  if (systemNameCache.has(key)) return systemNameCache.get(key);
  try {
    const r = await fetch('https://spansh.co.uk/api/systems/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'ed-colony-tracker/resolve' },
      body: JSON.stringify({ filters: { name: { value: key } }, size: 1 }),
    });
    if (!r.ok) { systemNameCache.set(key, null); return null; }
    const j = await r.json();
    const first = (j.results || [])[0];
    const canonical = first && first.name && first.name.toLowerCase() === key ? first.name : null;
    systemNameCache.set(key, canonical);
    return canonical;
  } catch {
    systemNameCache.set(key, null);
    return null;
  }
}

function filterWarPeaceResults(results, opts) {
  const out = [];
  const conflictStates = new Set(['War', 'Civil War', 'Election']);
  for (const s of results) {
    if (opts.minPopulation && (s.population || 0) < opts.minPopulation) continue;
    if (opts.combatantAllegiances) {
      const presences = Array.isArray(s.minor_faction_presences) ? s.minor_faction_presences : [];
      const hasMatch = presences.some((f) =>
        f && conflictStates.has(f.state) && opts.combatantAllegiances.has(f.allegiance));
      if (!hasMatch) continue;
    }
    out.push(s);
  }
  return out;
}

// --- EDMCModernOverlay TCP client ---
let overlaySocket = null;
let overlayConnected = false;
let overlayReconnectTimer = null;

function connectOverlay() {
  if (overlaySocket) {
    try { overlaySocket.destroy(); } catch {}
    overlaySocket = null;
  }
  overlayConnected = false;
  const sock = net.createConnection({ host: '127.0.0.1', port: 5010 }, () => {
    overlayConnected = true;
    overlayDropNoticed = false;
    console.log('[Overlay] Connected to EDMCModernOverlay');
  });
  sock.on('error', (err) => {
    console.log(`[Overlay] Connection error: ${err.message}`);
  });
  sock.on('close', () => {
    console.log('[Overlay] Connection closed, will reconnect in 60s');
    overlayConnected = false;
    overlaySocket = null;
    // Reconnect after 60 seconds
    if (overlayReconnectTimer) clearTimeout(overlayReconnectTimer);
    overlayReconnectTimer = setTimeout(connectOverlay, 60_000);
  });
  overlaySocket = sock;
}

let overlayDropNoticed = false;
function sendOverlayMessage(msg) {
  if (!overlayConnected || !overlaySocket) {
    // One line per outage, not one per dropped banner line (1.60.36).
    if (!overlayDropNoticed) { console.log('[Overlay] Not connected — overlay lines are dropped until it reconnects (retry every 60s); first dropped:', msg.id || '(no id)'); overlayDropNoticed = true; }
    return;
  }
  try {
    const payload = JSON.stringify(msg) + '\n';
    overlaySocket.write(payload);
    if (!msg.quiet) console.log('[Overlay] Sent:', msg.id, msg.text?.substring(0, 60) || '');
  } catch (err) {
    console.log(`[Overlay] Send error: ${err.message}`);
  }
}

// Initial connection attempt
connectOverlay();

/**
 * Proxy a request to an HTTPS backend.
 */
function proxyRequest(req, res, target, targetPath) {
  const options = {
    hostname: target.host,
    port: 443,
    path: targetPath,
    method: req.method,
    headers: {
      ...req.headers,
      host: target.host,
      // Remove browser origin headers that confuse APIs
      origin: undefined,
      referer: undefined,
    },
  };
  // Clean undefined headers
  Object.keys(options.headers).forEach((k) => {
    if (options.headers[k] === undefined) delete options.headers[k];
  });

  const proxyReq = https.request(options, (proxyRes) => {
    // Pass through status and headers (strip CORS — we're same-origin now)
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.on('error', (err) => {
    console.error(`Proxy error -> ${target.host}${targetPath}:`, err.message);
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Bad Gateway');
  });

  req.pipe(proxyReq, { end: true });
}

/**
 * Look up a dist file. In bundled mode (SEA / esbuild output), files are embedded
 * as base64 strings in `globalThis.__DIST_FILES__` (injected by build-exe.mjs via
 * esbuild's `define` option). In dev, reads from disk at `dist/`.
 *
 * Returns a Buffer or null.
 */
function getDistFile(relPath) {
  const bundled = /** @type {any} */ (globalThis).__DIST_FILES__;
  if (bundled && typeof bundled === 'object') {
    const entry = bundled[relPath];
    if (entry) return Buffer.from(entry, 'base64');
    return null;
  }
  try {
    return fs.readFileSync(path.join(DIST, relPath));
  } catch {
    return null;
  }
}

/**
 * Serve a static file from dist/ (or the embedded file map in bundled mode).
 * `reqPath` is the URL pathname (starts with '/').
 */
function serveStatic(res, reqPath) {
  let relPath = reqPath === '/' ? '/index.html' : reqPath;
  let buf = getDistFile(relPath);
  if (!buf) {
    // SPA fallback — serve index.html for client-side routes
    buf = getDistFile('/index.html');
    if (!buf) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    relPath = '/index.html';
  }
  const ext = path.extname(relPath).toLowerCase();
  const mime = MIME[ext] || 'application/octet-stream';
  // Cache assets (hashed filenames) for 1 year, everything else no-cache
  const cacheControl = relPath.includes('/assets/')
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
  });
  res.end(buf);
}

// The add-on game (Bay 42a, 1.65.0). It keeps to server/lepus/ and its own save files: all the server hands it is a
// folder and a way to say "something changed", and all the server knows of it is the one handler line below.
// Since 1.69.0 a real run is fed by the game: the watcher hands it every raw journal line (lepusFeed, in the
// watcher's deps), broadcastEvent hands it the galaxy tick, and the newest journals are read back once at start.
// And since 1.93.0 it may ask for the commander's newest F10, for a leader's picture (latestLiveShot).

/**
 * The newest F10 taken while the exe was watching, for the add-on game's "Use my next F10" (1.93.0): the gallery's
 * own copy of it, the JPEG once that copy has been re-encoded. A BMP still waiting on its JPEG is held back for a few
 * seconds (the older shot stands until then), so a page is handed about a megabyte, not thirty.
 */
const SHOT_JPEG_WAIT_MS = 8000;
function latestLiveShot() {
  for (let i = recentGameShots.length - 1; i >= 0; i--) {
    const s = recentGameShots[i];
    if (!s.live) continue;
    const base = path.basename(s.url);
    const jpg = /\.bmp$/i.test(base) ? path.join(GALLERY_DIR, base.replace(/\.bmp$/i, '.jpg')) : null;
    if (jpg && fs.existsSync(jpg)) return { id: s.imageId, at: s.ts, filedAt: s.filedAt, file: jpg };
    const own = path.join(GALLERY_DIR, base);
    if (!fs.existsSync(own)) continue;                                  // taken out of the gallery since
    if (jpg && Date.now() - s.filedAt < SHOT_JPEG_WAIT_MS) continue;    // its JPEG is on the way
    return { id: s.imageId, at: s.ts, filedAt: s.filedAt, file: own };
  }
  return null;
}

const lepusApi = createLepusApi({
  dir: APP_DIR,
  notify: () => broadcastEvent({ type: 'lepus_changed', quiet: true, timestamp: new Date().toISOString() }),
  latestShot: latestLiveShot,
});

// A word from the add-on game when the commander lands (1.96.0). Once the journal's Docked has been fed to the run it
// is asked for its sentence, and the co-pilot is handed that to say in its turn (copilotLepus.js): a few seconds after
// the dock, never in a fight. The run counts its things as said only when the co-pilot has really spoken. A dock read
// back in a catch-up is not a landing: only one the game wrote in the last two minutes is.
const LANDING_RECENT_MS = 120000;
function lepusLanding(events) {
  if (!Array.isArray(events) || !events.length) return;
  let docked = false;
  for (const ev of events) {
    if (!ev) continue;
    if (ev.event === 'Undocked') { docked = false; cancelLepusLine(); }
    else if (ev.event === 'Docked') { const at = Date.parse(ev.timestamp); docked = Number.isFinite(at) && Math.abs(Date.now() - at) < LANDING_RECENT_MS; }
  }
  if (!docked) return;
  const word = lepusApi.landing();
  if (word) offerLepusLine(word.line, { onSpoken: word.spoken });
}

// Create server
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  // Token validation — only for API/data routes, not static files.
  // Co-pilot ACTION endpoints (compute-triggering or state-writing) require the token like /api/ —
  // they were previously open to any LAN device. The static-like /copilot-art/ and /copilot-characters
  // (images + pack picker) stay open, same as gallery images.
  const isCopilotAction = pathname === '/copilot-ask' || pathname === '/copilot-news'
    || pathname === '/copilot-rate' || pathname === '/copilot-answer'
    || pathname === '/copilot-trivia' || pathname === '/copilot-trivia-result'
    || pathname === '/copilot-voice' || pathname === '/copilot-api-status'
    || pathname === '/copilot-lines';
  const needsToken = pathname.startsWith('/api/') || pathname.startsWith('/overlay') || isCopilotAction;
  if (needsToken && !validateToken(req)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid or missing token' }));
    return;
  }

  // The add-on game answers its own requests (1.65.0).
  if (pathname.startsWith('/api/lepus/') && lepusApi.handle(req, res, url)) return;

  // Cargo scans (1.97.0): spicy cargo aboard now, and the scans on record with the hold at the time.
  if (pathname === '/api/scan-watch' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(scanWatchSnapshot()));
    return;
  }
  // On-foot work (1.66.0): the pickup list, the log of every time on the ground, and the target the commander picked.
  if (pathname === '/api/onfoot' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(onFootSnapshot()));
    return;
  }
  // The walk in progress (1.90.0): the track so far, where the commander stands, and earlier visits to the same place.
  if (pathname === '/api/onfoot/live' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(onFootLive() || { visit: null }));
    return;
  }
  // One visit with its walked track and a mark for each kill, pickup and download.
  if (pathname === '/api/onfoot/visit' && req.method === 'GET') {
    const one = onFootVisit(url.searchParams.get('id') || '');
    res.writeHead(one ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(one || { error: 'No such visit' }));
    return;
  }
  // Tick a locker off as done, or untick it (1.94.0). A tick made on foot at that settlement also pins the locker to
  // where the commander stands. `clear: true` unticks the whole settlement instead; the pins stay.
  if (pathname === '/api/onfoot/locker' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      try {
        const b = JSON.parse(body || '{}');
        const settlement = typeof b.settlement === 'string' ? b.settlement : '';
        const system = typeof b.system === 'string' ? b.system : null;
        if (!settlement) throw new Error('No settlement given');
        if (b.clear === true) {
          clearLockerMarks(settlement, system);
        } else {
          if (typeof b.name !== 'string' || !b.name) throw new Error('No locker given');
          const now = onFootSnapshot().now;
          const there = !!now && String(now.place || '').toLowerCase() === settlement.toLowerCase();
          const here = there ? footSpotNow() : null;
          const pos = here && (!here.body || !now.body || here.body === now.body) ? { lat: here.lat, lon: here.lon } : null;
          const kept = markLocker({
            settlement, system, building: typeof b.building === 'string' ? b.building : null, room: typeof b.room === 'string' ? b.room : null,
            name: b.name, done: b.done !== false, at: new Date().toISOString(), pos,
          });
          if (!kept) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'No such locker on file' })); return; }
        }
        touchOnFoot();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(onFootSnapshot()));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  // Light or dark (1.95.0): the card's picture, what an estimate rests on, a mark, and a mark taken back.
  if (pathname === '/api/daylight' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(daylightSnapshot()));
    return;
  }
  if (pathname === '/api/daylight/body' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(daylightDiagnostics(url.searchParams.get('body') || null)));
    return;
  }
  if ((pathname === '/api/daylight/mark' || pathname === '/api/daylight/undo') && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 2048) req.destroy(); });
    req.on('end', () => {
      try {
        const b = JSON.parse(body || '{}');
        if (pathname === '/api/daylight/undo') {
          if (typeof b.id !== 'string' || !removeDaylightMark(b.id)) throw new Error('No such mark on file');
        } else {
          const r = markDaylight({ kind: b.kind, marketId: b.marketId ?? null, at: typeof b.at === 'string' ? b.at : null });
          if (r.error) throw new Error(r.error);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(daylightSnapshot()));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  if (pathname === '/api/onfoot/target' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const { id } = JSON.parse(body || '{}');
        setOnFootTarget(id ?? null);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(onFootSnapshot()));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // State API: GET /api/state
  // Return in-memory pendingState when available so clients that fetch after an
  // SSE broadcast don't race against the 500ms debounced disk write.
  if (pathname === '/api/state' && req.method === 'GET') {
    const data = pendingState ?? readStateFile();
    const body = JSON.stringify(data);
    // 30 MB of JSON per fetch, on every change, to every device: gzip it when the browser accepts it (1.60.36).
    // Async so the compression runs off the event loop; a failure falls back to the plain body.
    if (/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) {
      zlib.gzip(body, (err, gz) => {
        if (err) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(body); return; }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding' });
        res.end(gz);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(body);
    return;
  }

  // Token API: GET /api/network-url — returns network URL with token (localhost only)
  if (pathname === '/api/network-url' && req.method === 'GET') {
    if (!isLocalhost(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Localhost only' }));
      return;
    }
    const hostname = os.hostname();
    const networkUrl = `http://${hostname}:${PORT}?token=${APP_TOKEN}`;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ url: networkUrl, token: APP_TOKEN, hostname, port: PORT }));
    return;
  }

  // Galaxy BGS tick (runtime-only, from the tick.infomancer.uk poll) — lastGalaxyTick null until first fetch
  // The arrival briefing as it stands (1.64.0) — for a page opened after the event that built it.
  if (pathname === '/api/arrival-briefing' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ briefing: currentBriefing() }));
    return;
  }

  if (pathname === '/api/tick' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getTickInfo()));
    return;
  }

  // Exploration refresh: POST /api/exploration/refresh[?address=N] — re-read the journals on the
  // server and upsert the exploration cache. The server holds the journal folder; in the exe flow the
  // browser never does, so the page's own read threw and every Rescore silently became Spansh-only
  // (1.60.13). With an address only the files that mention it are parsed and only that system is
  // returned; without one this is the Sync All exploration pass.
  if (pathname === '/api/exploration/refresh' && req.method === 'POST') {
    try {
      const existing = readStateFile();
      const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
      if (!journalDirExists(journalDir)) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ systems: {}, count: 0, journalDir, error: 'Journal directory not found' }));
        return;
      }
      const url = new URL(req.url, 'http://x');
      const address = url.searchParams.get('address');
      const map = extractExplorationData(journalDir, address ? { address } : undefined);
      const systems = {};
      for (const [addr, sys] of map.entries()) {
        if (address && String(addr) !== String(address)) continue;
        systems[String(addr)] = sys;
      }
      const count = Object.keys(systems).length;
      if (count > 0) applyStatePatch({ journalExplorationCache: { __upsert: systems } });
      console.log(`[Exploration] Refreshed ${count} system(s) from the journals${address ? ` for ${address}` : ''}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ systems, count, journalDir }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Exploration API: GET /api/exploration/:addr — single system's body data
  const exploMatch = pathname.match(/^\/api\/exploration\/(\d+)$/);
  if (exploMatch && req.method === 'GET') {
    const addr = exploMatch[1];
    const data = readStateFile();
    const cache = data.journalExplorationCache || {};
    const system = cache[addr] || null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(system));
    return;
  }

  // Chain Watch — colonization frontier chains, region-filtered. GET renders the ledger;
  // POST /seed (re)runs the bounded Spansh is_being_colonised seed.
  // --- Update notice (read-only: reports what's published, never touches a file) ---
  if (pathname === '/api/version' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getUpdateStatus()));
    return;
  }
  if (pathname === '/api/update/check' && req.method === 'POST') {
    checkForUpdate()
      .then((s) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(s)); })
      .catch((e) => { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (pathname === '/api/chains' && req.method === 'GET') {
    const st = readStateFile();
    const url = new URL(req.url, 'http://x');
    const qRegions = (url.searchParams.get('regions') || '').split('|').map((s) => s.trim()).filter(Boolean);
    const p = st.commanderPosition;
    const center = p && p.coordinates ? [p.coordinates.x, p.coordinates.y, p.coordinates.z] : null;
    const holdings = [];
    for (const pr of st.projects || []) {
      const kb = (st.knownSystems || {})[(pr.systemName || '').toLowerCase()];
      if (kb && kb.coordinates) holdings.push([kb.coordinates.x, kb.coordinates.y, kb.coordinates.z]);
    }
    const finish = (regions) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(Object.assign(snapshotChains({ regions, center, holdings }), { regionsUsed: regions })));
    };
    if (qRegions.length) finish(qRegions);
    else if (Array.isArray(st.settings && st.settings.chainWatchRegions) && st.settings.chainWatchRegions.length) finish(st.settings.chainWatchRegions);
    else defaultRegions().then(finish).catch(() => finish(['Inner Orion Spur']));
    return;
  }
  if (pathname === '/api/chains/seed' && req.method === 'POST') {
    const st = readStateFile();
    const regionsP = Array.isArray(st.settings && st.settings.chainWatchRegions) && st.settings.chainWatchRegions.length
      ? Promise.resolve(st.settings.chainWatchRegions)
      : defaultRegions();
    regionsP.then((regions) => seedChainWatch(regions)
      .then((r) => console.log('[ChainWatch] seed:', JSON.stringify(r)))
      .catch((e) => console.error('[ChainWatch] seed failed:', e && e.message)));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ started: true }));
    return;
  }

  // Journal lifetime stats — cached + incremental (no more full rescans per visit).
  // GET returns instantly from journal-stats.json; POST /refresh catches up on new
  // files in the background with progress over SSE.
  if (pathname === '/api/journal-stats' && req.method === 'GET') {
    const st = readStateFile();
    const dir = resolveJournalDir(st.settings && st.settings.journalDirOverride);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getJournalStats(dir, JOURNAL_STATS_FILE)));
    return;
  }
  if (pathname === '/api/journal-stats/refresh' && req.method === 'POST') {
    const st = readStateFile();
    const dir = resolveJournalDir(st.settings && st.settings.journalDirOverride);
    const kicked = !journalStatsScanInFlight;
    if (kicked) {
      journalStatsScanInFlight = true;
      refreshJournalStats(dir, JOURNAL_STATS_FILE, (pct, phase) => {
        broadcastEvent({ type: 'journal_stats_progress', pct, phase, timestamp: new Date().toISOString() });
      }).then((r) => {
        if (r && r.started) console.log(`[JournalStats] refresh done — ${r.processed} file(s) caught up`);
      }).catch((e) => console.error('[JournalStats] refresh failed:', e && e.message))
        .finally(() => { journalStatsScanInFlight = false; });
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ started: kicked }));
    return;
  }

  // State API: PATCH /api/state — sparse diff merge (per-key strategy)
  if (pathname === '/api/state' && req.method === 'PATCH') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const incoming = JSON.parse(body);
        // Read pendingState first, exactly as applyStatePatch does. A client PATCH landing inside
        // the 500ms write debounce would otherwise merge onto stale DISK state and then replace
        // pendingState wholesale — discarding whatever the watcher wrote in that window. Same
        // class as the "lost market" bug the watcher path was already fixed for.
        const sourceIp = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString();
        const merged = mergeStatePatch(pendingState ?? readStateFile(), incoming, { source: sourceIp });
        writeStateDebounced(merged);
        // A change on the Settings page reaches the on-foot health warning at once (1.86.0): on or off, and the medkit key.
        if (incoming && incoming.settings) { try { setFootHealthSettings(merged.settings || {}); } catch { /* best-effort */ } }
        // Broadcast state_updated to all other devices so they re-fetch
        broadcastEvent({ type: 'state_updated', source: sourceIp, timestamp: new Date().toISOString() });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // Sync-All API: POST /api/sync-all — runs extractors against all journal files,
  // merges results into colony-data.json, broadcasts `state_updated` to all clients.
  // This is what the Dashboard "Sync All" button hits so any device (including
  // iPad) can trigger a full journal rescan without the PC needing a Chrome tab.
  if (pathname === '/api/sync-all' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      (async () => {
        try {
          const existing = readStateFile();
          const settings = existing.settings || {};
          const journalDir = resolveJournalDir(settings.journalDirOverride);
          if (!journalDirExists(journalDir)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Journal directory not found', journalDir }));
            return;
          }
          const files = listJournalFiles(journalDir);
          console.log(`[SyncAll] Scanning ${files.length} journal files at ${journalDir}`);

          const t0 = Date.now();
          const kb = extractKnowledgeBase(journalDir, {
            myFleetCarrier: settings.myFleetCarrier || '',
            myFleetCarrierMarketId: settings.myFleetCarrierMarketId || null,
            squadronCarrierCallsigns: Array.isArray(settings.squadronCarriers)
              ? settings.squadronCarriers.map((c) => c.callsign).filter(Boolean)
              : [],
          });
          const dockHistory = extractDockHistory(journalDir); // Map<marketId, entry>
          const { stats: travelStats, latestShip } = extractStationTravelTimes(journalDir);
          const latestCargo = extractLatestCargoCapacity(journalDir);
          const exploration = extractExplorationData(journalDir); // Map<addr, system>
          const visitedMarkets = scanForVisitedMarkets(journalDir);
          const depots = scanJournalFiles(journalDir); // DiscoveredDepot[]
          const currentMarket = readMarketJson(journalDir);
          const currentCargo = readShipCargo(journalDir);
          const latestPosition = fetchLatestPositionFromJournal(journalDir);
          const materialInventory = extractMaterialInventory(journalDir);
          const journalScan = extractSquadronAndShips(journalDir); // squadron name/rank + ship usage
          const systemFactions = extractSystemFactions(journalDir); // the System Factions panel per system, with history (1.60.24)
          const ms = Date.now() - t0;
          const matCounts = materialInventory
            ? `R${Object.keys(materialInventory.raw).length}/M${Object.keys(materialInventory.manufactured).length}/E${Object.keys(materialInventory.encoded).length}`
            : 'none';
          console.log(`[SyncAll] Extracted ${kb.systems.length} systems / ${kb.stations.length} stations / ${Object.keys(travelStats).length} travel-time pairs / ${exploration.size} explored systems / ${depots.length} depots / mats:${matCounts} in ${ms}ms`);

          // Merge knownStations with dock history. Three-way merge:
          //   1. Start with existing.knownStations[marketId] (keeps dossier if
          //      SyncAll was run before and we just had our dossier wiped by
          //      a stray KB event since)
          //   2. Spread kb.station on top (updates type/faction/services)
          //   3. Spread dh on top if present (authoritative dockedCount etc.)
          // Preserve station name if incoming is a construction placeholder.
          const existingStations = existing.knownStations || {};
          const stationMap = {};
          for (const st of kb.stations) {
            const key = String(st.marketId);
            const dh = dockHistory.get(st.marketId);
            const prior = existingStations[key];
            const merged = Object.assign({}, prior || {}, st);
            // Preserve user-set body / bodyType across journal sync. The journal's
            // Docked event may not include Body for some stations, and Object.assign
            // with an undefined-valued property still overwrites the prior value —
            // wiping the user's manual setting (set via Set Body in System Detail).
            // User edits always win for these fields; if the user wants journal data,
            // they can clear their setting first.
            if (prior && prior.body) merged.body = prior.body;
            if (prior && prior.bodyType) merged.bodyType = prior.bodyType;
            if (prior && prior.stationType) merged.stationType = prior.stationType;
            if (dh) {
              merged.firstDocked = dh.firstDocked;
              merged.lastDocked = dh.lastDocked;
              merged.dockedCount = dh.dockedCount;
              merged.currentFaction = dh.currentFaction;
              merged.currentFactionState = dh.currentFactionState;
              merged.factionHistory = dh.factionHistory;
              merged.stateHistory = dh.stateHistory;
              // Latest non-ephemeral name from dock history
              merged.stationName = dh.stationName;
              // ...and every name this market id has shed, so nothing that still says
              // "Sassoon Vision" or "Boyle Mines" gets listed as a station of its own.
              merged.nameHistory = mergeNameHistory(prior && prior.nameHistory, dh.nameHistory);
            } else if (prior) {
              // No dock history entry (rare — e.g. this station's only docks
              // were permanent ephemerals). Keep prior dossier fields.
              merged.firstDocked = prior.firstDocked;
              merged.lastDocked = prior.lastDocked;
              merged.dockedCount = prior.dockedCount;
              merged.factionHistory = prior.factionHistory;
              merged.stateHistory = prior.stateHistory;
              merged.influenceHistory = prior.influenceHistory;
              merged.nameHistory = prior.nameHistory;
            }
            // Protect against a KB-sourced construction placeholder clobbering a
            // resolved name
            if (prior && prior.stationName && st.stationName
                && /\$EXT_PANEL_ColonisationShip|Construction Site/i.test(st.stationName)
                && !/\$EXT_PANEL_ColonisationShip|Construction Site/i.test(prior.stationName)) {
              merged.stationName = prior.stationName;
            }
            stationMap[key] = merged;
          }

          // Build sparse PATCH — shapes per MERGE_STRATEGIES in src/store/index.ts:
          //   knownSystems/knownStations/systemAddressMap/bodyVisits/organicScans/stationTravelTimes/journalExplorationCache = map
          //   fleetCarriers = arrayById (idKey: callsign)
          //   visitedMarkets = arrayById (idKey: marketId)
          //   fssSignals = replace (bare array — no canonical id)
          // claimedSystems is NOT a stored state key; Dashboard consumes it directly from sync-all result.
          const patch = {
            knownSystems: { __upsert: Object.fromEntries(kb.systems.map((s) => [s.systemName.toLowerCase(), s])) },
            knownStations: { __upsert: stationMap },
            systemAddressMap: { __upsert: kb.systemAddressMap },
            fssSignals: kb.fssSignals,
            fleetCarriers: {
              __idKey: 'callsign',
              __upsert: Object.fromEntries(kb.fleetCarriers.map((fc) => [fc.callsign, fc])),
            },
            bodyVisits: { __upsert: Object.fromEntries(kb.bodyVisits.map((b) => [`${b.systemAddress}|${b.bodyName}`, b])) },
            organicScans: { __upsert: Object.fromEntries((kb.organicScans || []).map((o) => [`${o.systemAddress}|${o.bodyId}`, o])) },
            stationTravelTimes: { __upsert: travelStats },
            journalExplorationCache: { __upsert: Object.fromEntries(Array.from(exploration.entries()).map(([addr, sys]) => [String(addr), sys])) },
            systemFactions: { __upsert: systemFactions },
            visitedMarkets: {
              __idKey: 'marketId',
              __upsert: Object.fromEntries(visitedMarkets.map((m) => [String(m.marketId), m])),
            },
            journalScan: { squadron: journalScan.squadron, shipUsage: journalScan.shipUsage, scannedAt: new Date().toISOString() },
          };

          // Auto-update populationOverrides when journal has fresher Population
          // than the existing user-edited override. Mirrors the client-side
          // upsertKnownSystems logic that only fires from legacy paths. Without
          // this, the override stays stale forever and the Dashboard shows old
          // population (since populationOverrides takes priority over
          // knownSystems.population in the UI).
          // "A facility's population never goes down" (1.60.26): Sync All raises every colony's floors from
          // the journal's readings (floors only rise, so the lower of journal and a newer manual figure is harmless).
          const floorUpserts = {};
          for (const s of kb.systems) {
            if (!(s.population > 0)) continue;
            try { const up = raiseColonyFloors(existing, s.systemName, s.population); if (up) Object.assign(floorUpserts, up.__upsert); } catch (e) { console.error('[SyncAll] population floor error:', e && e.message); }
          }
          if (Object.keys(floorUpserts).length) {
            patch.facilityPopulationFloor = { __upsert: floorUpserts };
            console.log(`[SyncAll] Raised ${Object.keys(floorUpserts).length} facility population floor(s)`);
          }

          // Manual populations (1.60.25): an override is a figure the commander typed that is NEWER than
          // anything the journal has reported. Any override at or behind the journal's reading is
          // deleted here — including the 549 copies an earlier Sync All manufactured from the journal
          // itself — and none is ever created. The watcher does the same live on every jump.
          const existingPopOverrides = existing.populationOverrides || {};
          const staleOverrides = [];
          for (const s of kb.systems) {
            if (!s.population || s.population <= 0 || !s.lastSeen) continue;
            const key = s.systemName.toLowerCase();
            const ov = existingPopOverrides[key];
            if (ov && (!ov.updatedAt || s.lastSeen >= ov.updatedAt)) staleOverrides.push(key);
          }
          if (staleOverrides.length > 0) {
            patch.populationOverrides = { __remove: staleOverrides };
            console.log(`[SyncAll] Cleared ${staleOverrides.length} manual population(s) overtaken by the journal`);
          }

          // Material inventory (replace strategy — server is sole writer, every
          // sync-all produces a complete snapshot).
          if (materialInventory) {
            patch.materialInventory = {
              raw: materialInventory.raw,
              manufactured: materialInventory.manufactured,
              encoded: materialInventory.encoded,
              updatedAt: materialInventory.updatedAt,
              baselineFrom: materialInventory.baselineFrom,
            };
          }

          // === Migration: visitedMarkets → marketSnapshots ===
          // Single source of truth at render time. For every visitedMarkets entry
          // without a live snapshot, fabricate a snapshot from the journal data
          // (buy prices known from MarketBuy events, stock unknown so set to null).
          // Live snapshots from the watcher will overwrite these later.
          {
            const existingSnapshots = (existing && existing.marketSnapshots) || {};
            const fabricated = {};
            let fabricatedCount = 0;
            for (const v of visitedMarkets) {
              const key = String(v.marketId);
              if (existingSnapshots[key]) continue; // live data wins
              if (isEphemeralStation(v.stationName, v.stationType, v.marketId)) continue;
              const commodities = (Array.isArray(v.commodities) ? v.commodities : []).map((id) => {
                const priceEntry = (v.commodityPrices && v.commodityPrices[id]) || null;
                return {
                  commodityId: id,
                  name: id, // best effort — UI looks up display name from COMMODITY_BY_ID
                  buyPrice: priceEntry ? priceEntry.buyPrice : 0,
                  stock: null, // journal has no stock figures, only what was bought
                };
              });
              if (commodities.length === 0) continue;
              fabricated[key] = {
                marketId: v.marketId,
                stationName: v.stationName,
                systemName: v.systemName,
                stationType: v.stationType || '',
                isPlanetary: !!v.isPlanetary,
                hasLargePads: !!v.hasLargePads,
                commodities,
                updatedAt: v.lastVisited || new Date().toISOString(),
              };
              fabricatedCount++;
            }
            if (fabricatedCount > 0) {
              patch.marketSnapshots = patch.marketSnapshots || { __upsert: {} };
              patch.marketSnapshots.__upsert = Object.assign({}, fabricated, patch.marketSnapshots.__upsert);
              console.log(`[SyncAll] Fabricated ${fabricatedCount} marketSnapshot(s) from visitedMarkets (no live snapshot existed)`);
            }
          }
          if (latestShip) patch.currentShip = latestShip;
          // Ship stable (1.60.33): the latest Loadout per ship, the latest fleet list, the last craft per ship.
          try {
            const stable = extractShipInventory(journalDir);
            if (Object.keys(stable.inventory).length > 0) patch.shipInventory = { __upsert: stable.inventory };
            if (stable.storedShips) patch.storedShips = stable.storedShips;
            if (Object.keys(stable.craft).length > 0) patch.shipCraft = { __upsert: stable.craft };
            console.log(`[SyncAll] Ship stable: ${Object.keys(stable.inventory).length} ship record(s), fleet list ${stable.storedShips ? stable.storedShips.at : 'none'}, craft for ${Object.keys(stable.craft).length} ship(s)`);
          } catch (e) { console.error('[SyncAll] ship stable:', e && e.message); }
          if (latestCargo && !settings.cargoCapacityManual) {
            // Write into settings; preserve other settings keys via patch.settings = {...existing, ...}
            const mergedSettings = Object.assign({}, settings, { cargoCapacity: latestCargo.cargoCapacity });
            patch.settings = mergedSettings;
          }

          // Commander position — latest FSDJump/Location/CarrierJump from journals.
          // Without this the UI stays stuck on whatever the browser watcher last wrote.
          let positionRecord = null;
          if (latestPosition) {
            positionRecord = {
              systemName: latestPosition.systemName,
              systemAddress: latestPosition.systemAddress,
              coordinates: latestPosition.coordinates,
              source: 'Sync All',
              updatedAt: new Date().toISOString(),
            };
            patch.commanderPosition = positionRecord;
          }

          // Current Market.json handling — delegate to pollCompanionFiles so we use the
          // SAME logic as the 5s watcher and Sync Market button. Previously this path
          // had its own (more restrictive) filter that overwrote comprehensive snapshots
          // with reduced ones — Cavallo Nero went from 141 items to 2.
          //
          // pollCompanionFiles handles:
          //   - FC carrierCargo upsert (when station is user's FC or squadron carrier)
          //   - station marketSnapshots upsert with full sell+buy capture and raw-name fallback
          //   - applyStatePatch + broadcast
          //
          // We have to first merge the SyncAll patch (kb / visitedMarkets / etc.) so that
          // pollCompanionFiles can read a consistent state when it computes its own diff.
          const merged = mergeStatePatch(existing, patch, { trusted: true });
          writeStateDebounced(merged);

          // SERVER-SIDE depot auto-create — project creation must never depend on a browser
          // handler. The Dashboard's response loop was the ONLY creator; when it doesn't run
          // (any error, any other page), new construction sites stayed invisible no matter how
          // many times Sync All was pressed. The server now writes them itself; the client loop
          // then simply finds them as existing (no duplicates).
          try {
            const stNow = pendingState ?? readStateFile();
            const haveIds = new Set((Array.isArray(stNow.projects) ? stNow.projects : []).map((p) => p && p.marketId).filter(Boolean));
            const byMarket = new Map((Array.isArray(stNow.projects) ? stNow.projects : []).filter((p) => p && p.marketId).map((p) => [p.marketId, p]));
            const dismissedIds = new Set(Array.isArray(stNow.dismissedMarketIds) ? stNow.dismissedMarketIds : []);
            const freshProjects = {};
            for (const depot of depots) {
              if (!depot || depot.isComplete || depot.isFailed) continue;
              if (dismissedIds.has(depot.marketId)) continue;
              if (haveIds.has(depot.marketId)) {
                // Heal an existing project created without its identity (the watcher skips history on
                // boot): the journal scan knows the station now, so fill the blanks field-level.
                const p = byMarket.get(depot.marketId);
                // Fill blanks and rebuild a placeholder name (1.60.30) — the same rule as the live depot tick.
                const heal = p ? healDepotProject(p, { systemName: depot.systemName, stationName: depot.stationName, systemAddress: depot.systemAddress, stationType: depot.stationType }, depot.marketId) : null;
                if (heal) freshProjects[p.id] = { ...p, ...heal };
                continue;
              }
              const id = crypto.randomUUID();
              const nowIso = new Date().toISOString();
              const stationName = depot.stationName || '';
              freshProjects[id] = {
                id,
                name: depot.systemName ? `${depot.systemName}${stationName ? ` - ${stationName}` : ''}` : `Depot ${depot.marketId}`,
                systemName: depot.systemName || '',
                systemAddress: depot.systemAddress ?? null,
                stationType: depot.stationType || '',
                stationName,
                marketId: depot.marketId,
                commodities: depot.commodities || [],
                status: 'active',
                notes: '',
                createdAt: nowIso,
                lastUpdatedAt: nowIso,
              };
            }
            if (Object.keys(freshProjects).length) {
              applyStatePatch({ projects: { __idKey: 'id', __upsert: freshProjects } });
              console.log(`[SyncAll] AUTO-CREATED or healed ${Object.keys(freshProjects).length} project(s) server-side: ${Object.values(freshProjects).map((p) => p.name).join('; ')}`);
            }
          } catch (e) {
            console.error('[SyncAll] server-side depot create failed:', e && e.message);
          }

          if (currentMarket && currentMarket.marketId) {
            try {
              pollCompanionFiles(journalDir, {
                readState: readStateFile,
                applyStatePatch,
                broadcastEvent,
                sendOverlay: sendOverlayMessage,
              });
            } catch (e) {
              console.error('[SyncAll] pollCompanionFiles error:', e && e.message);
            }
          }
          broadcastEvent({ type: 'state_updated', source: 'sync-all', timestamp: new Date().toISOString() });
          if (positionRecord) {
            // Dedicated SSE so the Companion banner re-renders with via-source tag
            // without waiting for the state_updated rehydrate round-trip.
            broadcastEvent({
              type: 'commander_position',
              position: positionRecord,
              timestamp: new Date().toISOString(),
            });
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            ok: true,
            elapsedMs: ms,
            journalDir,
            filesScanned: files.length,
            counts: {
              systems: kb.systems.length,
              stations: kb.stations.length,
              fleetCarriers: kb.fleetCarriers.length,
              bodyVisits: kb.bodyVisits.length,
              organicScans: (kb.organicScans || []).length,
              travelTimes: Object.keys(travelStats).length,
              exploration: exploration.size,
              visitedMarkets: visitedMarkets.length,
            },
            // claimedSystems isn't a stored state key — Dashboard consumes it from this
            // response to auto-add systems to its project list.
            claimedSystems: kb.claimedSystems,
            currentShip: latestShip,
            cargoCapacity: latestCargo ? latestCargo.cargoCapacity : null,
            // Non-state payloads — the browser uses these to drive project CRUD
            // (auto-create / update / auto-complete depots) and UI state that
            // isn't part of the persisted merge (latestMarket, liveShipCargo).
            depots,
            latestMarket: currentMarket,
            shipCargo: currentCargo,
          }));
        } catch (e) {
          console.error('[SyncAll] Failed:', e);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: e.message || String(e) }));
        }
      })();
    });
    return;
  }

  // Companion-file refresh: POST /api/refresh-companion-files
  // Manual trigger for re-reading Cargo.json and Market.json. The live watcher
  // polls these on a 5s cadence when mtimes change — this endpoint forces a read
  // regardless. Needed for iPad "refresh FC cargo" where no FSA access exists.
  if (pathname === '/api/refresh-companion-files' && req.method === 'POST') {
    try {
      const existing = readStateFile();
      const settings = existing.settings || {};
      const journalDir = resolveJournalDir(settings.journalDirOverride);
      if (!journalDirExists(journalDir)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Journal directory not found', journalDir }));
        return;
      }

      const market = readMarketJson(journalDir);
      const shipCargo = readShipCargo(journalDir);
      const patch = {};
      let marketOutcome = { type: 'none' };

      if (market && market.marketId) {
        const myCallsign = settings.myFleetCarrier || '';
        const myFcMid = settings.myFleetCarrierMarketId || null;
        const squadronCallsigns = Array.isArray(settings.squadronCarriers)
          ? settings.squadronCarriers.map((c) => c.callsign).filter(Boolean)
          : [];
        let ownerCallsign = null;
        if (myFcMid && market.marketId === myFcMid) ownerCallsign = myCallsign;
        else if (myCallsign && market.stationName === myCallsign) ownerCallsign = myCallsign;
        else if (squadronCallsigns.includes(market.stationName)) ownerCallsign = market.stationName;

        if (ownerCallsign) {
          let record;
          if (ownerCallsign === myCallsign) {
            // Own carrier: through the ledger — the market read reconciles the sell orders, the
            // ledger keeps everything else (see carrierLedger.js).
            try { ensureCarrierLedger({ journalDir, carrierId: myFcMid, callsign: myCallsign }); } catch { /* best-effort */ }
            reconcileCarrierMarket(market.items || [], market.timestamp || new Date().toISOString());
            record = carrierCargoRecord();
          } else {
            const items = (market.items || [])
              .filter((it) => it.stock > 0)
              .map((it) => {
                const def = findCommodityByDisplayName(it.nameLocalised || it.name)
                  || findCommodityByDisplayName(it.name)
                  || findCommodityByJournalName(`$${String(it.name || '').replace(/\s+/g, '').toLowerCase()}_name;`);
                return {
                  commodityId: (def && def.id) || bareCommoditySymbol(it.name),
                  name: it.nameLocalised || (def && def.name) || it.name,
                  count: it.stock,
                };
              });
            record = {
              items,
              earliestTransfer: market.timestamp,
              latestTransfer: market.timestamp,
              updatedAt: market.timestamp || new Date().toISOString(),
              isEstimate: false,
              carrierCallsign: ownerCallsign,
            };
          }
          patch.carrierCargo = { __upsert: { [ownerCallsign]: record } };
          marketOutcome = { type: 'fc_cargo', callsign: ownerCallsign, itemCount: record.items.length };
        } else if (!isEphemeralStation(market.stationName, market.stationType, market.marketId)) {
          // The same stored read the watcher writes (1.64.2). This path had a thinner builder of its own — listed
          // goods in stock only, no demand side, a blank station type — and Refresh replaced the full read of the
          // station with it, so the station dropped off the Sell page and the briefing's "Wanted here" until its
          // market was opened again.
          const snapshot = marketSnapshotFromRead(market);
          patch.marketSnapshots = { __upsert: { [String(market.marketId)]: snapshot } };
          marketOutcome = { type: 'snapshot', marketId: market.marketId, stationName: market.stationName, commodityCount: snapshot.commodities.length };
        }
      }

      if (Object.keys(patch).length > 0) {
        const merged = mergeStatePatch(existing, patch);
        writeStateDebounced(merged);
        broadcastEvent({ type: 'state_updated', source: 'refresh-companion-files', timestamp: new Date().toISOString() });
      }
      if (shipCargo) {
        // Ship cargo is runtime-only in zustand (not partialized) — broadcast
        // as a targeted SSE so every connected tab can update its local state.
        broadcastEvent({ type: 'ship_cargo', cargo: shipCargo, timestamp: new Date().toISOString() });
      }

      console.log(`[Refresh] market=${marketOutcome.type} ship=${shipCargo ? shipCargo.items.length + ' items' : 'null'}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        journalDir,
        market: market ? { marketId: market.marketId, stationName: market.stationName, systemName: market.systemName, timestamp: market.timestamp, itemCount: (market.items || []).length } : null,
        marketOutcome,
        shipCargo,
      }));
    } catch (e) {
      console.error('[Refresh] Failed:', e);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Sync Market: POST /api/sync-market
  // Explicit user-triggered read of Market.json. Routes through the same
  // pollCompanionFiles used by the 5s watcher so the storage behavior is
  // identical and overlay/SSE events fire the same way.
  if (pathname === '/api/sync-market' && req.method === 'POST') {
    try {
      const existing = readStateFile();
      const settings = existing.settings || {};
      const journalDir = resolveJournalDir(settings.journalDirOverride);
      if (!journalDirExists(journalDir)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Journal directory not found', journalDir }));
        return;
      }
      const market = readMarketJson(journalDir);
      if (!market || !market.marketId) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, reason: 'no-market-json' }));
        return;
      }
      pollCompanionFiles(journalDir, {
        readState: readStateFile,
        applyStatePatch,
        broadcastEvent,
        sendOverlay: sendOverlayMessage,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        stationName: market.stationName,
        systemName: market.systemName,
        itemCount: (market.items || []).length,
      }));
    } catch (e) {
      console.error('[SyncMarket] Failed:', e);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Position API: GET /api/position — latest FSDJump/Location/CarrierJump
  // from the newest journal file. Used by System View "Check journal" button.
  if (pathname === '/api/position' && req.method === 'GET') {
    try {
      const existing = readStateFile();
      const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
      if (!journalDirExists(journalDir)) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ position: null, journalDir, error: 'Journal directory not found' }));
        return;
      }
      const pos = fetchLatestPositionFromJournal(journalDir);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ position: pos, journalDir }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Watcher status — reports whether the live server watcher is running
  if (pathname === '/api/watcher-status' && req.method === 'GET') {
    const status = getServerWatcherStatus();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status));
    return;
  }

  // Mining summary — live missions (with their Cr/t, which overrides market pricing), the rock
  // currently under the lasers, measured extraction rate by ring over time, and index coverage.
  if (pathname === '/api/mining/summary' && req.method === 'GET') {
    try {
      const existing = readStateFile();
      const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
      scanMiningMissions(journalDir);
      buildRingIndex(journalDir); // cheap when fresh (10-min gate); needed for the DSS-gap list
      const mineSet = colonySystemsOf(existing);
      const unmappedMine = getUnmappedRings(mineSet);
      const unmappedTotal = getUnmappedRings().length;
      const missions = getLiveMiningMissions();

      // Completion estimate is deliberately worst-case: CargoDepot does not fire for Mission_Mining,
      // so wing-mate contributions are invisible. Reporting this as a forecast would be a number
      // built on tonnage the journal cannot see.
      const pacing = Object.entries(missions.byCommodity).map(([key, m]) => {
        const rate = measuredRateFor(key);
        const hoursSolo = rate && rate.tonnesPerHour > 0 ? m.tonnes / rate.tonnesPerHour : null;
        return {
          key, label: m.label, tonnes: m.tonnes, crPerTonne: m.crPerTonne, expiry: m.expiry,
          wing: m.wing, measuredTonnesPerHour: rate ? rate.tonnesPerHour : null,
          hoursSoloWorstCase: hoursSolo,
          basis: rate
            ? `median of ${rate.sessions} session(s) — ${rate.tonnes}t over ${rate.hours.toFixed(1)}h actually mining`
            : 'no measured rate yet',
        };
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        missions: missions.byCommodity,
        pacing,
        wingCaveat: 'Estimates assume you mine every tonne yourself — wing contributions are not reported for mining missions.',
        snapshot: getMiningSnapshot(),
        rateHistory: getRateHistory((k) => commodityValueNow(k, existing)).slice(0, 60),
        locations: getLocationTotals((k) => commodityValueNow(k, existing), (rec) => rockValueNow(rec, existing)),
        unmapped: { mine: unmappedMine, counts: { mine: unmappedMine.length, total: unmappedTotal } },
        // Distribution board data — same stats the catch card ranks against, served standing.
        // Filtered to the current ring's CLASS when known: icy asteroids measure ~2x metallic
        // content in this log, so a pooled backdrop made every icy prospect look far-right.
        catchStats: (() => {
          const curClass = (getMiningSnapshot().ring || {}).ringClass || null;
          const st = getCatchStats((rec) => rockValueNow(rec, existing), curClass);
          return {
            value: { hist: st.value.hist, best: st.value.best }, count: st.count,
            classApplied: st.classApplied || 'all', classRequested: st.classRequested || null,
          };
        })(),
        trophies: (() => {
          // Records price REFINED TONNAGE at today's rates — what actually came out of the rock.
          // The prospect-estimate basis (rockValueNow) belongs to the distribution board, not the
          // trophy shelf: it let a 2t-mined rock claim its full 3.9M estimate and inflated the
          // best-session record past the known all-time day.
          const gotValue = (rec) => Object.entries(rec.got || {})
            .reduce((a, [k, t]) => a + commodityValueNow(k, existing) * t, 0);
          const agg = computeAggregates(readRocks(), gotValue);
          evaluateBadges(agg); // first pass marks history as legacy; steady-state is a cheap no-op
          return { records: agg, badges: badgeStates(), streak: getStreak() };
        })(),
        // Each material carries its current Cr/t so the picker can answer "what would this even
        // pay?" — mission rate while one is live, else the commander's own market average.
        materials: (() => {
          const cat = getMaterialCatalog();
          // Keep the live cache warm for everything the picker prices (hourly TTL inside).
          try { refreshLivePrices(cat.map((m) => m.key), existing.commanderPosition && existing.commanderPosition.systemName); } catch { /* best-effort */ }
          return cat.map((m) => {
            const live = getLivePrice(m.key);
            const mission = !!missionRateFor(m.key);
            return {
              ...m,
              crPerTonne: commodityValueNow(m.key, existing) || null,
              mission,
              basis: mission ? 'mission' : (live ? 'live' : 'market'),
              liveStation: !mission && live ? `${live.station} (${live.system})` : null,
            };
          });
        })(),
        index: ringIndexStats(),
      }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Proximity radar snapshot — every layer, aged and radius-filtered server-side.
  if (pathname === '/api/radar/state' && req.method === 'GET') {
    try {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(radarSnapshot()));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Hotspot ground truth — the journal records no in-ring position, so the commander supplies it.
  // {live:bool} toggles stamping for rocks logged from now on; {ring, day?, hotspot, material?}
  // marks a ring/session bucket retroactively via the annotations sidecar.
  if (pathname === '/api/mining/hotspot' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        let live = null;
        if (typeof input.live === 'boolean') live = setInHotspot(input.live);
        if (input.ring) markHotspot(String(input.ring), input.day ? String(input.day) : null, input.hotspot !== false, input.material ? String(input.material) : null);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ inHotspot: live, marks: getAnnotations() }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // Rings seen in a body Scan but never DSS-mapped. Default scope is the commander's colony
  // systems; scope=all widens to everywhere they've scanned. Served separately from the summary
  // so the 15s summary poll doesn't ship ~500 rows nobody is looking at.
  if (pathname === '/api/mining/unmapped' && req.method === 'GET') {
    try {
      const existing = readStateFile();
      const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
      buildRingIndex(journalDir);
      const scope = url.searchParams.get('scope') === 'all' ? 'all' : 'mine';
      const rings = scope === 'all' ? getUnmappedRings() : getUnmappedRings(colonySystemsOf(existing));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ scope, count: rings.length, rings }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Prospected-rock log. Append-only and uncapped, so reads are explicitly paginated.
  // Carrier baseline — the commander's own count for one commodity, from the carrier's inventory
  // screen. Anchors what the journal cannot count; a dated transaction, never an overwrite.
  if (pathname === '/api/carrier/baseline' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        const existing = readStateFile();
        const settings = existing.settings || {};
        if (!settings.myFleetCarrier) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'no carrier set in Settings' })); return; }
        try { ensureCarrierLedger({ journalDir: resolveJournalDir(settings.journalDirOverride), carrierId: settings.myFleetCarrierMarketId || null, callsign: settings.myFleetCarrier }); } catch { /* best-effort */ }
        // A whole reconcile in one request, or a single commodity.
        if (input.counts && typeof input.counts === 'object') {
          const summary = setCarrierBaselines(input.counts, { zeroRest: !!input.zeroRest });
          const record = carrierCargoRecord();
          writeStateDebounced(mergeStatePatch(existing, { carrierCargo: { __upsert: { [settings.myFleetCarrier]: record } } }));
          broadcastEvent({ type: 'state_updated', source: 'carrier-baseline', timestamp: new Date().toISOString() });
          console.log(`[CarrierLedger] reconciled: ${summary.applied} set${summary.zeroed.length ? `, ${summary.zeroed.length} cleared` : ''}${summary.failed.length ? `, ${summary.failed.length} unrecognised` : ''}`);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, ...summary, ledger: record.ledger }));
          return;
        }
        const item = setCarrierBaseline(input.commodity, input.tonnes, new Date().toISOString(), input.name || null);
        if (!item) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'commodity and a whole number of tonnes (0–25000) required' })); return; }
        const record = carrierCargoRecord();
        const merged = mergeStatePatch(existing, { carrierCargo: { __upsert: { [settings.myFleetCarrier]: record } } });
        writeStateDebounced(merged);
        broadcastEvent({ type: 'state_updated', source: 'carrier-baseline', timestamp: new Date().toISOString() });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, item, ledger: record.ledger }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // Commander's Log — every sitting and every weighted event, from the journals, deterministic.
  // Windowed: the page asks for a span (the whole history is ~1.2 MB, too much for an iPad on
  // every load), and always gets the all-time milestones, which are small. The journey adds jump
  // positions and pins for the map. Rebuilt only when a journal file changes.
  // Material exposure across the colony bodies (1.63.0): which bodies in the colony systems carry a raw material and how
  // much of the surface mix it is. The commander's own scans from the surface ledger; Spansh's cached figure only where
  // there is no scan. Read-only, and no lookup is made.
  if (pathname === '/api/materials/colony-bodies' && req.method === 'GET') {
    try {
      const st = readStateFile() || {};
      flushSurfaceLog(); // a scan from the last few seconds is still waiting to be written
      const out = colonyMaterialBodies(st, readSurfaceRecords(), colonySystemsOf(st));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: (e && e.message) || 'colony bodies could not be read' }));
    }
    return;
  }

  // Where to trade engineering materials (1.61.2): the nearest stations with each kind of material trader
  // from where you are — Spansh (cached six hours), plus the stations you have docked at as the offline answer.
  if (pathname === '/api/material-traders' && req.method === 'GET') {
    const st = readStateFile() || {};
    const pos = st.commanderPosition || {};
    const ref = url.searchParams.get('system') || pos.systemName || pos.name || null;
    const out = { reference: ref, known: knownNearestTraders(st, pos.coordinates || null), traders: null, fetchedAt: null, cached: false, error: null };
    const send = () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)); };
    if (!ref) { send(); return; }
    spanshNearestTraders(ref)
      .then((r) => { Object.assign(out, r); send(); })
      .catch((e) => { out.error = (e && e.message) || 'lookup failed'; send(); });
    return;
  }

  if ((pathname === '/api/commander-log' || pathname === '/api/commander-log/journey') && req.method === 'GET') {
    try {
      const existing = readStateFile();
      const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
      const params = new URL(req.url, 'http://localhost').searchParams;
      const days = Math.max(0, Number(params.get('days')) || 0);
      const since = days > 0 ? Date.now() - days * 86400e3 : 0;
      const built = commanderLogCached(journalDir, existing);
      if (pathname === '/api/commander-log/journey') {
        const journey = buildJourney(built.events, built.log, { minWeight: params.get('min') || 'major', sinceMs: since });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ generatedAt: built.at, ...journey }));
        return;
      }
      // A search covers the whole history, not the window — the point of asking is usually "when
      // was the first time", and that is always outside the last thirty days.
      const q = params.get('q');
      if (q && q.trim()) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ generatedAt: built.at, home: built.log.home, search: searchCommanderLog(built.log, q) }));
        return;
      }
      const all = built.log.events;
      const inWindow = (t) => !since || Date.parse(t) >= since;
      const sittings = built.log.sittings.filter((s) => inWindow(s.startedAt));
      // Milestones are the spine of the past: every huge event, plus major ones outside the window
      // so the older chapters still have their called-out moments without shipping everything.
      const milestones = all.filter((e) => e.weight === 'huge' || (e.weight === 'major' && !inWindow(e.at)));
      const byKind = {}; const byWeight = {};
      for (const e of all) { byKind[e.kind] = (byKind[e.kind] || 0) + 1; byWeight[e.weight] = (byWeight[e.weight] || 0) + 1; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        generatedAt: built.at, days, home: built.log.home,
        fleet: built.log.fleet, fleetAt: built.log.fleetAt, rank: built.log.rank,
        sittings, milestones,
        totals: {
          sittings: built.log.sittings.length, events: all.length, byKind, byWeight,
          first: built.log.sittings.length ? built.log.sittings[built.log.sittings.length - 1].startedAt : null,
          last: built.log.sittings.length ? built.log.sittings[0].startedAt : null,
        },
      }));
    } catch (e) {
      console.error('[CommanderLog] failed:', e);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Sell Cargo — hold + carrier priced here / locally / across the galaxy, trade nearby, history.
  // Sell at ONE system: everything held, priced at the best station there — one cached Ardent call.
  if (pathname === '/api/sell/at' && req.method === 'GET') {
    (async () => {
      try {
        const existing = readStateFile();
        const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
        const system = new URL(req.url, 'http://localhost').searchParams.get('system') || '';
        const out = await buildSellAt({ state: existing, journalDir, system });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    })();
    return;
  }

  if (pathname === '/api/sell/plan' && req.method === 'GET') {
    (async () => {
      try {
        const existing = readStateFile();
        const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
        const params = new URL(req.url, 'http://localhost').searchParams;
        const range = Math.min(500, Math.max(5, Number(params.get('range')) || 50));
        const fast = params.get('fast') === '1';
        const refresh = params.get('refresh') === '1'; // the Refresh button: no cached plan, no cached Ardent answer
        let searched = [];
        try { searched = JSON.parse(params.get('searched') || '[]'); } catch { searched = []; }
        try { backfillSales(journalDir); } catch { /* best-effort */ }
        const opts = {
          state: existing, journalDir, rangeLy: range,
          searched: Array.isArray(searched) ? searched.slice(0, 20) : [],
        };
        const plan = await buildSellPlan({ ...opts, fast: fast && !refresh, fresh: refresh });
        // A partial fast plan: finish it in the background, once per distinct request, and tell every
        // page when the complete one is cached so it can refetch (the fast path then returns it whole).
        if (fast && plan.partial) {
          const key = sellPlanKey(opts);
          if (!sellRefreshes.has(key)) {
            const job = buildSellPlan(opts)
              .then(() => broadcastEvent({ type: 'sell_plan_updated', timestamp: new Date().toISOString() }))
              .catch((e) => console.warn('[Sell] background plan failed:', e && e.message))
              .finally(() => sellRefreshes.delete(key));
            sellRefreshes.set(key, job);
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(plan));
      } catch (e) {
        console.error('[Sell] plan failed:', e);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    })();
    return;
  }

  // Surface (Rhino) mining — opportunities per body + measured results per deposit.
  // Approach analysis — targets, the runs at one, and the run in progress.
  if (pathname === '/api/approach/targets' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getApproachTargets()));
    return;
  }
  if (pathname === '/api/approach/runs' && req.method === 'GET') {
    const key = url.searchParams.get('target') || '';
    const ship = url.searchParams.get('ship') || null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getApproachRuns(key, ship === 'all' ? null : ship)));
    return;
  }
  if (pathname === '/api/approach/live' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getLiveApproach()));
    return;
  }

  // Faction guide (1.60.32): the journal-side feeds for one system — mined-goods sales with the faction
  // that held the station at the time, and the surface ledger's per-body yields. Everything else the
  // guide shows is already in the state the client holds.
  // Ship Stable lifetime (1.60.38): every journal per ship, cached per file — read on demand, never stored in the state.
  if (pathname === '/api/ship-lifetime' && req.method === 'GET') {
    (async () => {
      try {
        const settings = ((pendingState ?? readStateFile()).settings) || {};
        const journalDir = resolveJournalDir(settings.journalDirOverride);
        if (!journalDirExists(journalDir)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Journal directory not found' }));
          return;
        }
        const t0 = Date.now();
        const out = await extractShipLifetime(journalDir);
        if (out.reread > 1) console.log(`[Ships] Lifetime: read ${out.reread} of ${out.files} journal file(s) in ${Date.now() - t0} ms`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ...out, generatedAt: new Date().toISOString() }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e && e.message }));
      }
    })();
    return;
  }

  if (pathname === '/api/faction-guide' && req.method === 'GET') {
    try {
      const system = (url.searchParams.get('system') || '').trim();
      if (!system) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'system required' }));
        return;
      }
      const existing = readStateFile();
      const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
      const minedSales = journalDirExists(journalDir) ? extractMinedSales(journalDir, { systemName: system }) : [];
      let yields = [];
      try { yields = surfaceYieldsFor(readSurfaceRecords(), system); } catch (e) { console.error('[FactionGuide] yields:', e && e.message); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ system, minedSales, yields, generatedAt: new Date().toISOString() }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e && e.message }));
    }
    return;
  }

  if (pathname === '/api/surface-mining/summary' && req.method === 'GET') {
    try {
      const existing = readStateFile();
      // Same pricing path the rock log uses: the commander's own market snapshots. The 2026-09-02
      // commodities (Helium, Olivine, Ruby, …) are not in any price source yet, so priceFn returns
      // 0 and the UI shows tonnes without a credits column rather than a fabricated value.
      const summary = getSurfaceSummary(
        (key) => {
          const v = commodityValueNow(key, existing);
          return v && v.cr > 0 ? v.cr : 0;
        },
        // Nav locks name bodies by BodyID; scans made before the ledger stored ids resolve here.
        (systemAddress, bodyId) => resolveBodyNameById(existing, systemAddress, bodyId),
        // Best sell among the commander's own visited markets — where a station pays 185% of mean.
        (name) => bestSellFromSnapshots(existing, name),
        // The galaxy's best real buyer from the live ladder (large pad, real demand, no depots/carriers).
        (name) => { const l = getLivePrice(commodityKey(name)); return l && l.cr > 0 ? { cr: l.cr, station: l.station || null, system: l.system || null, at: l.at ? new Date(l.at).toISOString() : null } : null; },
      );
      // Keep the ladder warm for every commodity the page prices (deduped, TTL-gated inside).
      try { refreshLivePrices(Object.keys(summary.prices || {}).map(commodityKey), existing.commanderPosition && existing.commanderPosition.systemName); } catch { /* best-effort */ }

      // Attach each F10 marker to the shot that produced it. recordGameScreenshot already copied
      // the image into the gallery, so the picture of the deposit panel — the one thing that
      // actually states commodity / mineral amount / density — is on disk and addressable. The
      // commander tags from the photo instead of remembering.
      const meta = readGalleryMeta();
      const attachImage = (m) => {
        if (!m.system) return m;
        // Where a marker's shot can be: the system's F10 roll (every unclaimed shot since 1.63.2) and the
        // body's own pictures (deposit records filed there before it).
        const keys = [f10RollKey(m.system), m.body ? galleryKeyFor(m.system, m.body) : null]
          .filter((k) => k && Array.isArray(meta[k]) && meta[k].length);
        if (!keys.length) return m;
        // The shot itself: its file name AND the time the marker was made (1.63.2). The name alone can be
        // another day's picture — the game reuses names: Screenshot_0033.bmp was a deposit on body 1 a on
        // 3 Sep and another on 6 Sep, and the September row showed the later photo. A deposit carries every
        // shot taken inside its cluster; a lone marker carries one.
        const stamp = m.at || m.firstAt;
        const shots = Array.isArray(m.shots) && m.shots.length ? m.shots
          : Array.isArray(m.files) && m.files.length ? m.files.map((f) => ({ file: f, at: stamp }))
            : m.file ? [{ file: m.file, at: stamp }] : [];
        let hit = null;
        for (const s of shots) {
          const found = findShot(meta, s.file, s.at, { keys });
          if (found) { hit = found.entry; break; }
        }
        // Only for a row that names no file at all: a game shot taken within two minutes of it. A row that
        // does name one gets that shot or nothing — the next deposit's panel is often seconds away.
        if (!hit && !shots.length) {
          const at = Date.parse(stamp);
          if (Number.isFinite(at)) {
            for (const k of keys) {
              hit = meta[k].find((e) => isGameShot(e) && Math.abs(entryShotTime(e) - at) <= 120000) || null;
              if (hit) break;
            }
          }
        }
        if (!hit) return m;
        // Any photo attached to a marker is deposit documentation by construction — the HUD panel
        // is why the key was pressed. Flag it so it stays out of the place galleries and the log.
        // A WORKED deposit's shot is also re-encoded; a scanned-and-left one keeps its BMP.
        const worked = (m.tonnes || 0) > 0;
        if (!hit.utility || (worked && /\.bmp$/i.test(hit.url || ''))) flagGalleryUtility(hit.id, { convert: worked });
        return { ...m, imageUrl: hit.url, imageId: hit.id };
      };
      summary.marks = (summary.marks || []).map(attachImage);
      summary.deposits = (summary.deposits || []).map(attachImage);

      // The hull you are flying, for the landing ratings: the journal's Loadout, named from the ship
      // table, pad size from the table or the commander's one-time answer. Never typed, never guessed.
      const cs = existing.currentShip || null;
      const csType = cs && cs.type ? String(cs.type).toLowerCase() : null;
      summary.ship = csType
        ? { type: csType, name: friendlyShip(csType), size: padSizeFor(csType) || hullSizeFor(csType) || null }
        : null;

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(summary));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e && e.message }));
    }
    return;
  }

  // Deposit tagging — MINERAL AMOUNT / DENSITY exist only on the in-game HUD, so the commander
  // supplies them. Same ground-truth pattern as the ring hotspot marks.
  if (pathname === '/api/surface-mining/annotate' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        if (!input.id) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'id required' }));
          return;
        }
        const marks = markDeposit(String(input.id), input);
        // Naming what a marker yields declares it a deposit photo, so it stops being a candidate
        // for the system's representative image.
        const flagged = input.commodity && input.imageId ? flagGalleryUtility(String(input.imageId)) : false;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, marks, imageFlagged: flagged }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // "I targeted it, read Uranium, decided not to drive to it." The panel names the commodity at
  // targeting range (amount and density only up close), so a sighting is real information — and
  // without it the ledger records only what was mined, implying a body carries whatever you
  // happened to work first.
  // Live state for the hero band and the target strip — polled every few seconds, so it stays
  // cheap: no ledger read, just module state plus one Status.json read. The nav lock's BodyID is
  // resolved to a name here because the page needs "Site 4 of 9 · 1 a", not "Body 14".
  if (pathname === '/api/surface-mining/snapshot' && req.method === 'GET') {
    try {
      const snap = getSurfaceSnapshot();
      if (snap.lock && snap.lock.bodyId != null) {
        const existing = readStateFile();
        // A copy — snap.lock IS the module's live lock object. Writing the name into it made it
        // "stick" only until the next site replaced the object, and the summary's own snapshot
        // never had it, so the page flipped between "1 a" and "Body 14".
        snap.lock = {
          ...snap.lock,
          body: bodyNameFromLedger(snap.lock.systemAddress, snap.lock.bodyId)
            || resolveBodyNameById(existing, snap.lock.systemAddress, snap.lock.bodyId) || null,
        };
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(snap));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // "I know where I am." Sets the current site by hand when the game did not say — a drop without
  // a nav lock, or made while the exe was closed. Writes a manual drop record, so tonnage already
  // pulled this visit re-files under the site as well as everything that follows.
  if (pathname === '/api/surface-mining/site' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        const rec = setCurrentSite(input);
        if (!rec) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'siteIndex (a number) and a body are required — the body comes from Status.json if you are on one' }));
          return;
        }
        broadcastEvent({ type: 'surface_drop', timestamp: rec.at, body: rec.body, bodyId: rec.bodyId, siteIndex: rec.siteIndex, label: rec.navLabel, lat: rec.lat, lon: rec.lon, manual: true });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, drop: rec }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  if (pathname === '/api/surface-mining/sight' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        const ok = recordSighting(input);
        res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
        // exists: already tagged or already pulled at that site — nothing written, and the page says so.
        res.end(JSON.stringify(ok ? { ok: true, exists: ok === 'exists' } : { error: 'body and commodity required' }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // Site count typed from the system map — the number the journal withholds until a DSS.
  if (pathname === '/api/surface-mining/site-count' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        const ok = recordSiteCount(input);
        res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(ok ? { ok: true } : { error: 'body and a site count required' }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // Remove a deposit photo once its information has been logged. The gallery copy always goes; the
  // original F10 screenshot in the game's folder only when asked, and only a file a marker record
  // named (the gallery caption is that filename) — never an arbitrary path. The ledger keeps the
  // position, site, commodity, amount, density and the marker's filename as provenance.
  if (pathname === '/api/surface-mining/photo/delete' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        const imageId = String(input.imageId || '');
        if (!imageId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'imageId required' }));
          return;
        }
        const meta = readGalleryMeta();
        let entry = null;
        for (const key of Object.keys(meta)) {
          const arr = meta[key];
          if (!Array.isArray(arr)) continue;
          const i = arr.findIndex((e) => e && e.id === imageId);
          if (i >= 0) { entry = arr[i]; arr.splice(i, 1); if (!arr.length) delete meta[key]; }
        }
        const removed = { gallery: false, original: false };
        if (entry) {
          writeGalleryMeta(meta);
          noteShotRemoved(entry); // deleted on purpose: no sweep or catch-up files this shot again (1.63.2)
          const file = entry.url ? path.basename(String(entry.url)) : null;
          if (file) { try { fs.unlinkSync(path.join(GALLERY_DIR, file)); removed.gallery = true; } catch { /* already gone */ } }
          if (input.original) {
            const named = entry.shotFile || entry.caption; // the stamp survives a re-caption (1.63.2)
            const base = named ? path.basename(String(named).replace(/\\/g, '/')) : '';
            // Only the very shot this photo came from: the game reuses names, so the Screenshot_0041.bmp in
            // Pictures can be a newer, different picture than the 3 Sep deposit photo of the same name.
            // Deleted only when a marker names the file at this photo's time and the file dates from that
            // marker; anything else is left alone (1.62.1).
            const original = path.join(ED_PICTURES_DIR, base);
            if (base && isRecordedScreenshotFile(original, entry.shotAt || entry.addedAt)) {
              try { fs.unlinkSync(original); removed.original = true; } catch { /* already gone */ }
            }
          }
        }
        res.writeHead(entry ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(entry ? { ok: true, removed } : { error: 'no such photo' }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // The compass target: a deposit, the ship, a recall spot — or clear it. Steering happens on the
  // watcher tick (tickCompass) and reaches the overlay, the page and the Companion.
  if (pathname === '/api/surface-mining/target' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        if (input.clear) {
          clearNavTarget();
          broadcastEvent({ type: 'surface_compass', timestamp: new Date().toISOString(), cleared: true });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, cleared: true }));
          return;
        }
        const t = setNavTarget(input);
        res.writeHead(t ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(t ? { ok: true, target: t } : { error: 'lat and lon (numbers) required' }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // A named point at the commander's own position (a brain-tree grove, a hazard, anything the game
  // never writes) — or remove one.
  if (pathname === '/api/surface-mining/pin' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        if (input.remove) {
          removePin(String(input.remove));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        const pin = addPin(input);
        res.writeHead(pin ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(pin ? { ok: true, pin } : { error: 'lat, lon and body required — stand on the surface first' }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // Pad size for a hull the ship table does not know — the commander's one-time answer.
  if (pathname === '/api/surface-mining/hull-size' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        const ok = setHullSize(input.shipType, input.size);
        res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(ok ? { ok: true } : { error: 'shipType and size S/M/L required' }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // Take a tag back (append-only retraction) / rate a signal (landing in a hull, driving).
  if ((pathname === '/api/surface-mining/unsight' || pathname === '/api/surface-mining/rate') && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const input = body ? JSON.parse(body) : {};
        if (pathname.endsWith('/rate')) {
          // The hull is the journal's, never typed: name from the ship table, pad size from the
          // table or the commander's one-time answer for hulls the table does not know.
          const shipType = input.shipType ? String(input.shipType).toLowerCase() : null;
          input.ship = shipType ? friendlyShip(shipType) : null;
          input.size = shipType ? (padSizeFor(shipType) || hullSizeFor(shipType) || null) : null;
        }
        const ok = pathname.endsWith('/rate') ? recordRating(input) : retractSighting(input);
        res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(ok ? { ok: true } : { error: pathname.endsWith('/rate') ? 'body, siteIndex and a landing or driving score 1-5 required' : 'body, siteIndex and commodity required' }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  if (pathname === '/api/surface-mining/backfill' && req.method === 'POST') {
    try {
      const st = readStateFile();
      const jd = resolveJournalDir((st.settings || {}).journalDirOverride);
      const out = backfillSurfaceMining(jd, listJournalFiles);
      const adopted = adoptOrphanSurfaceShots(jd);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...out, adopted }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e && e.message }));
    }
    return;
  }

  if (pathname === '/api/mining-log' && req.method === 'GET') {
    try {
      flushMiningLog();
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '200', 10) || 200, 2000);
      const ring = url.searchParams.get('ring');
      const existing = readStateFile();
      let rows = readRocks();
      if (ring) rows = rows.filter((r) => r.ring === ring);
      const total = rows.length;
      // Re-price both columns at today's market before serving. estValue and gotValue were written
      // at prospect/refine time, and rows logged before 2026-08-28 have a live MISSION rate baked
      // in (~136k/t Bromellite against ~36k at market) — so serving them raw puts two currencies in
      // one table and makes the history incomparable. Purely a currency conversion: the stored
      // tonnes are untouched, only the price applied to them changes. Copied, never mutated in
      // place, because readRocks() hands back its own cache.
      const priced = rows.slice(-limit).reverse().map((r) => ({
        ...r,
        estValue: (r.mats || []).reduce((a, m) => a + (m.est || 0) * commodityValueNow(m.k, existing), 0),
        gotValue: Object.entries(r.got || {}).reduce((a, [k, t]) => a + commodityValueNow(k, existing) * t, 0),
      }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ total, returned: priced.length, rocks: priced }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Ring finder. Two sources with different strengths, merged and labelled:
  //   journal — only rings this commander has DSS-mapped, but joinable to what they actually
  //             extracted there, which is the only non-speculative quality signal available.
  //   spansh  — galaxy-wide discovery for rings never visited.
  if (pathname === '/api/mining/rings' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      try {
        const input = body ? JSON.parse(body) : {};
        const targets = Array.isArray(input.targets) ? input.targets : [];
        if (!targets.length) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ rings: [], note: 'No targets set.' }));
          return;
        }
        const existing = readStateFile();
        const journalDir = resolveJournalDir((existing.settings || {}).journalDirOverride);
        const pos = existing.commanderPosition || {};
        const origin = pos.coordinates || null;

        buildRingIndex(journalDir);

        // Measured tonnes/hour per ring — outranks every inferred signal in the ranking.
        const measuredByRing = {};
        for (const h of getRateHistory()) {
          if (!h.tonnesPerHour) continue;
          const cur = measuredByRing[h.ring];
          if (!cur || h.tonnesPerHour > cur.tonnesPerHour) measuredByRing[h.ring] = h;
        }

        const journalRings = findRingsForTargets(targets, origin, { measuredByRing });

        let spanshRings = [];
        if (input.includeSpansh !== false && origin) {
          // Spansh uses full internal names; the journal abbreviates ("Low Temp. Diamonds").
          const spanshNames = targets.map((t) => (commodityKey(t) === 'lowtemperaturediamond' ? 'Low Temperature Diamonds' : t));
          const seen = new Set(journalRings.map((r) => r.ring));
          const wantKeys = new Set(targets.map(commodityKey));

          // ONE QUERY PER TARGET, merged. Spansh's ring_signals filter is AND across entries —
          // verified 2026-07-22: [Bromellite] returns 10,000 rings, [Bromellite, Osmium] returns 0,
          // because Osmium is not a ring-hotspot type at all. A combined query therefore silently
          // returned nothing whenever a target wasn't a hotspot commodity, while the journal side
          // (which ORs) still produced hits — so the finder looked like it worked and quietly hid
          // every Spansh result. Querying separately matches the journal's OR semantics.
          const raw = [];
          for (const name of spanshNames) {
            const hits = await searchRingsBySignals([name], origin, { size: 25 });
            raw.push(...hits);
          }
          for (const b of raw) {
            for (const ring of (b.rings || [])) {
              if (!ring.signals || seen.has(ring.name)) continue;
              const hits = ring.signals
                .filter((s) => wantKeys.has(commodityKey(s.name)))
                .map((s) => ({ key: commodityKey(s.name), label: s.name, count: s.count }));
              if (!hits.length) continue;
              seen.add(ring.name);
              spanshRings.push({
                source: 'spansh',
                ring: ring.name,
                system: b.system_name || '',
                ringClass: ring.type || '',
                reserve: b.reserve_level || '',
                depthLs: b.distance_to_arrival != null ? Math.round(b.distance_to_arrival) : null,
                distanceLy: b.distance != null ? b.distance : null,
                hits,
                hitCount: hits.reduce((a, h) => a + h.count, 0),
                other: ring.signals.filter((s) => !wantKeys.has(commodityKey(s.name))).map((s) => s.name),
              });
            }
          }
        }

        // Rank the COMBINED list — journal and Spansh rows must compete on one scale, otherwise a
        // distant journal ring would always outrank a closer Spansh one purely by source order.
        const ranked = rankRings(journalRings.concat(spanshRings), { measuredByRing });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          rings: ranked,
          origin: pos.systemName || null,
          counts: { journal: journalRings.length, spansh: spanshRings.length },
        }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    });
    return;
  }

  // War & Peace API: POST /api/war-peace/search
  // Proxy a Spansh systems-search query for systems in conflict (War / Civil War / Election)
  // near a reference system. Caches per filter-hash until the next BGS tick (Thursday 07:00 UTC)
  // since faction states only change weekly. Optional minor-faction-allegiance post-filter for
  // catching conflicts where the controlling faction isn't aligned with the desired power.
  if (pathname === '/api/war-peace/search' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const params = JSON.parse(body || '{}');
        const referenceSystem = String(params.referenceSystem || '').trim();
        const radius = Number(params.radius) || 100;
        const states = Array.isArray(params.states) && params.states.length > 0
          ? params.states
          : ['War', 'Civil War'];
        const allegiances = Array.isArray(params.allegiances) && params.allegiances.length > 0
          ? params.allegiances
          : null;
        // Optional post-filter: keep only systems where ≥1 conflict-state faction has matching allegiance
        const combatantAllegiances = Array.isArray(params.combatantAllegiances) && params.combatantAllegiances.length > 0
          ? new Set(params.combatantAllegiances)
          : null;
        const minPopulation = Number(params.minPopulation) || 0;
        const size = Math.min(Number(params.size) || 100, 200);
        if (!referenceSystem) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'referenceSystem required' }));
          return;
        }

        // Spansh's reference_system field is case-sensitive — "aleumoxii" returns 400 but
        // "Aleumoxii" works. Resolve to canonical case via a name-search first (which IS
        // case-insensitive). Cached server-side so repeat lookups are cheap.
        const canonicalRef = await resolveSystemName(referenceSystem);
        if (!canonicalRef) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Reference system "${referenceSystem}" not found in Spansh` }));
          return;
        }

        const cacheKey = JSON.stringify({ referenceSystem: canonicalRef, radius, states, allegiances, size });
        const cached = warPeaceCache.get(cacheKey);
        const now = Date.now();
        // Tick-based validity: an entry is fresh while the galaxy tick hasn't moved since it was
        // fetched — faction states only change on the tick. Falls back to the time-based expiry
        // when the tick service is unavailable (or for entries cached before it answered).
        const nowTick = getGalaxyTick();
        const cacheValid = cached && ((nowTick && cached.tick) ? cached.tick === nowTick : cached.expiresAt > now);
        if (cacheValid) {
          // Even on cache hit, post-filter (combatantAllegiances/minPopulation) at request time
          // — these don't affect the upstream query, just trim the cached response.
          const filtered = filterWarPeaceResults(cached.results, { combatantAllegiances, minPopulation });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            count: filtered.length,
            cached: true,
            cachedAt: cached.cachedAt,
            expiresAt: cached.expiresAt,
            results: filtered,
          }));
          return;
        }

        const spanshFilters = {
          controlling_minor_faction_state: { value: states },
          distance: { min: '0', max: String(radius) },
        };
        if (allegiances) spanshFilters.allegiance = { value: allegiances };

        const spanshBody = {
          filters: spanshFilters,
          sort: [{ distance: { direction: 'asc' } }],
          size,
          page: 0,
          reference_system: canonicalRef,
        };

        const spanshRes = await fetch('https://spansh.co.uk/api/systems/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'ed-colony-tracker/war-peace' },
          body: JSON.stringify(spanshBody),
        });

        if (!spanshRes.ok) {
          const text = await spanshRes.text().catch(() => '');
          res.writeHead(spanshRes.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `spansh ${spanshRes.status}: ${text.slice(0, 200)}` }));
          return;
        }

        const spanshJson = await spanshRes.json();
        const allResults = Array.isArray(spanshJson.results) ? spanshJson.results : [];
        // Cache the full result set (without combatant/population post-filter — those vary per request)
        const expiresAt = nextBgsTick(now);
        warPeaceCache.set(cacheKey, { results: allResults, cachedAt: now, expiresAt, tick: getGalaxyTick() });
        const filtered = filterWarPeaceResults(allResults, { combatantAllegiances, minPopulation });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          count: filtered.length,
          cached: false,
          cachedAt: now,
          expiresAt,
          totalUpstream: spanshJson.count,
          results: filtered,
        }));
      } catch (e) {
        console.error('[WarPeace] error:', e && e.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e && e.message }));
      }
    });
    return;
  }

  // War & Peace scout: POST /api/war-peace/scout
  // Per-system enriched conflict report. Fetches Spansh dump (full station/body detail)
  // and EDSM factions (live state), synthesizes into a ScoutReport, persists into
  // state.scoutedConflicts (keyed by systemAddress). Cache TTL = next BGS tick.
  if (pathname === '/api/war-peace/scout' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const params = JSON.parse(body || '{}');
        const systemName = String(params.systemName || '').trim();
        if (!systemName) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'systemName required' }));
          return;
        }

        // Fetch in parallel: Spansh search (1 system) + EDSM factions
        const [spanshRes, edsmRes] = await Promise.allSettled([
          fetch('https://spansh.co.uk/api/systems/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': 'ed-colony-tracker/scout' },
            body: JSON.stringify({
              filters: { name: { value: systemName } },
              size: 1,
              page: 0,
            }),
          }).then((r) => r.json()),
          fetch(`https://www.edsm.net/api-system-v1/factions?systemName=${encodeURIComponent(systemName)}&showHistory=0`, {
            headers: { 'User-Agent': 'ed-colony-tracker/scout' },
          }).then((r) => r.json()),
        ]);

        const spanshSys = spanshRes.status === 'fulfilled' && spanshRes.value && Array.isArray(spanshRes.value.results) && spanshRes.value.results[0]
          ? spanshRes.value.results[0]
          : null;
        const edsmData = edsmRes.status === 'fulfilled' && edsmRes.value && edsmRes.value.factions
          ? edsmRes.value
          : null;

        if (!spanshSys && !edsmData) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'system not found in Spansh or EDSM' }));
          return;
        }

        const report = buildScoutReport(systemName, spanshSys, edsmData);

        // Persist into state.scoutedConflicts (append-only keyed map)
        if (report.systemAddress) {
          const patch = {
            scoutedConflicts: { __upsert: { [String(report.systemAddress)]: report } },
          };
          applyStatePatch(patch);
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, report }));
      } catch (e) {
        console.error('[WarPeaceScout] error:', e && e.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e && e.message }));
      }
    });
    return;
  }

  // Log API: POST /api/log — print client log messages to the server terminal
  if (pathname === '/api/log' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const { tag, message } = JSON.parse(body);
        const t = new Date().toISOString().substring(11, 19);
        console.log(`[${t}] [${tag || 'Client'}] ${message}`);
      } catch { /* ignore bad payloads */ }
      res.writeHead(204);
      res.end();
    });
    return;
  }

  // Exploration checklist: current-system snapshot + manual skip toggle
  if (pathname === '/api/checklist' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(checklistSnapshot()));
    return;
  }
  if (pathname === '/api/checklist/skip' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const { bodyId, skipped } = JSON.parse(body || '{}');
        if (!checklistSetSkipped(bodyId, skipped)) throw new Error('No such target');
        broadcastEvent({ type: 'checklist_update', ...checklistSnapshot() });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // Worth doing HERE — scoped to the system the commander is standing in, ordered by distance from
  // the arrival star. Domain-wide this list is 60+ entries and unreadable on a second screen.
  if (pathname === '/api/domain/tasks' && req.method === 'GET') {
    try {
      const st = readStateFile();
      const system = url.searchParams.get('system') || st.commanderPosition?.systemName || '';
      const rings = getUnmappedRings(colonySystemsOf(st));
      const out = buildDomainTasks(st, rings, readGalleryMeta(), { system });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // Dismissal is PERMANENT and one-way. There is no un-dismiss endpoint by design: "I may never do
  // them" was the requirement, so a dismissed task must never resurface on a rescan or a rebuild.
  if (pathname === '/api/domain/tasks/dismiss' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const { id } = JSON.parse(body || '{}');
        const clean = String(id || '').trim();
        if (!clean) throw new Error('Task id required');
        applyStatePatch({ dismissedTasks: { __upsert: { [clean]: { at: new Date().toISOString() } } } });
        console.log(`[DomainTasks] Dismissed ${clean}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ dismissed: clean }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // What the ground you hold actually yields. Domain systems only — galaxy-wide ring hunting is
  // the mining page's ring finder, and a better ring elsewhere is not an answer to this question.
  if (pathname === '/api/domain/rings' && req.method === 'GET') {
    try {
      const st = readStateFile();
      const rings = getRingsInSystems(colonySystemsOf(st));
      const stats = ringIndexStats();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        rings,
        // Stated, not hidden: a thin sample is a fact about the survey, not about the ground.
        mappedInDomain: rings.length,
        mappedTotal: stats.rings,
        unmappedInDomain: getUnmappedRings(colonySystemsOf(st)).length,
      }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || String(e) }));
    }
    return;
  }

  // ---- Colonization Threats -------------------------------------------------------------
  // Systems the commander flagged as theirs to lose, and what is being colonised within 50 ly of
  // each. Flags are cheap to recreate (a name), so watchedSystems is deliberately NOT append-only:
  // unflagging has to actually work.

  if (pathname === '/api/threats' && req.method === 'GET') {
    const st = readStateFile();
    const watched = Object.values(st.watchedSystems || {})
      .filter(Boolean)
      // Worst first: taken, then closest threat, then everything quiet.
      .sort((a, b) => {
        const rank = (w) => (w.status === 'taken' ? 0 : w.status === 'threatened' ? 1 : 2);
        return rank(a) - rank(b) || (a.nearestLy ?? 1e9) - (b.nearestLy ?? 1e9);
      });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ watched, radiusLy: 50 }));
    return;
  }

  // Flag a system. Carries the commander's own score across from scoutedSystems when they have
  // one, so the list reads in their terms rather than as bare names.
  if (pathname === '/api/threats' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const { name, note } = JSON.parse(body || '{}');
        const clean = String(name || '').trim();
        if (!clean) throw new Error('System name required');
        const st = readStateFile();
        const already = Object.values(st.watchedSystems || {})
          .find((w) => w && String(w.name).toLowerCase() === clean.toLowerCase());
        if (already) throw new Error(`${clean} is already flagged`);

        const scouted = Object.values(st.scoutedSystems || {})
          .find((s) => s && String(s.name).toLowerCase() === clean.toLowerCase());
        const rec = {
          id: `watch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: scouted ? scouted.name : clean, // prefer the canonical casing on file
          score: scouted?.score?.total ?? null,
          coordinates: scouted?.coordinates ?? null,
          note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 300) : undefined,
          addedAt: new Date().toISOString(),
          status: 'unchecked',
          nearestLy: null,
          nearestName: null,
          threatCount: 0,
        };
        applyStatePatch({ watchedSystems: { __upsert: { [rec.id]: rec } } });
        console.log(`[Threats] Flagged ${rec.name}${rec.score != null ? ` (score ${rec.score})` : ''}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(rec));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (pathname === '/api/threats' && req.method === 'DELETE') {
    const id = url.searchParams.get('id');
    if (!id) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'id required' }));
      return;
    }
    applyStatePatch({ watchedSystems: { __remove: [id] } });
    console.log(`[Threats] Unflagged ${id}`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ removed: id }));
    return;
  }

  // Re-check every flag against Spansh. Alerts describe what CHANGED, so a quiet galaxy is silent.
  if (pathname === '/api/threats/refresh' && req.method === 'POST') {
    (async () => {
      try {
        const st = readStateFile();
        // Backfill coordinates from the scouted pool. A flag may predate scouting the system, or
        // have been typed in by hand — and coordinates are what let the check work at all for
        // systems Spansh's search index does not carry.
        const scoutedByName = new Map();
        for (const s of Object.values(st.scoutedSystems || {})) {
          if (s && s.name) scoutedByName.set(String(s.name).toLowerCase(), s);
        }
        const watched = Object.values(st.watchedSystems || {}).filter(Boolean).map((w) => {
          if (w.coordinates || !w.name) return w;
          const s = scoutedByName.get(String(w.name).toLowerCase());
          if (!s || !s.coordinates) return w;
          return { ...w, coordinates: s.coordinates, score: w.score ?? s.score?.total ?? null };
        });
        if (!watched.length) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ watched: [], alerts: [], checked: 0 }));
          return;
        }
        const { report, alerts } = await assessThreats(watched, colonySystemsOf(st));
        const upsert = {};
        for (const r of report) if (r && r.id) upsert[r.id] = r;
        if (Object.keys(upsert).length) applyStatePatch({ watchedSystems: { __upsert: upsert } });

        for (const a of alerts) {
          broadcastEvent({ type: 'colonization_threat', ...a, timestamp: new Date().toISOString() });
          const where = a.nearest ? ` — ${a.nearest} at ${a.distanceLy?.toFixed(1)} ly (~${a.hops} hop${a.hops === 1 ? '' : 's'})` : '';
          console.log(`[Threats] ${a.kind.toUpperCase()} ${a.system}${where}`);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ watched: report, alerts, checked: report.length }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || String(e) }));
      }
    })();
    return;
  }

  // Sightings: GET list (newest first)
  if (pathname === '/api/sightings' && req.method === 'GET') {
    const st = readStateFile();
    const list = Object.values(st.sightings || {})
      .filter(Boolean)
      .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ sightings: list }));
    return;
  }
  // Sightings: POST { tags, note? } — location is snapshotted SERVER-side, so the
  // 2nd-screen button needs to know nothing. Adopts recent F10 shots from the same
  // system (±10 min) recorded before the button press.
  if (pathname === '/api/sightings' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const { tags, note } = JSON.parse(body || '{}');
        if (!Array.isArray(tags) || tags.length === 0) throw new Error('Pick at least one tag');
        const st = readStateFile();
        const pos = st.commanderPosition;
        if (!pos || !pos.systemName) throw new Error('Commander position unknown — jump or relog first');
        // Trust currentBody only when it belongs to the system we're actually in.
        const cb = st.currentBody && st.currentBody.systemAddress === pos.systemAddress ? st.currentBody : null;
        const rec = {
          id: `sight_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          systemName: pos.systemName,
          systemAddress: pos.systemAddress ?? null,
          bodyName: cb ? cb.bodyName : null,
          coordinates: pos.coordinates || null,
          tags: tags.map(String).slice(0, 12),
          note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : undefined,
          galleryKey: galleryKeyFor(pos.systemName, cb ? cb.bodyName : null),
          recordedAt: new Date().toISOString(),
          autoShots: 0,
        };
        // Adopt F10 shots taken just before the button press (same system, in window).
        const now = Date.now();
        for (const shot of recentGameShots) {
          if (shot.system !== pos.systemName) continue;
          if (now - shot.ts > SIGHTING_ATTACH_WINDOW_MS) continue;
          if (moveGalleryImage(shot.imageId, shot.key, rec.galleryKey) || shot.key === rec.galleryKey) {
            shot.key = rec.galleryKey;
            rec.autoShots++;
          }
        }
        applyStatePatch({ sightings: { __upsert: { [rec.id]: rec } } });
        broadcastEvent({ type: 'sighting_recorded', id: rec.id, system: rec.systemName, body: rec.bodyName, tags: rec.tags, autoShots: rec.autoShots, timestamp: rec.recordedAt });
        // The shots it claimed just left the F10 roll for this spot's pictures: open tabs refetch the gallery.
        if (rec.autoShots) broadcastEvent({ type: 'gallery_updated', timestamp: rec.recordedAt, quiet: true });
        console.log(`[Sightings] Recorded ${rec.bodyName || rec.systemName} [${rec.tags.join(', ')}]${rec.autoShots ? ` +${rec.autoShots} F10 shot(s)` : ''}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(rec));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // Sightings: PATCH { id, tags?, note? } — edit a card from the wall. Tags replace
  // (the UI sends the full chip set), note replaces ('' clears it). Photos are not
  // touched — they belong to the location, not the sighting.
  if (pathname === '/api/sightings' && req.method === 'PATCH') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const { id, tags, note } = JSON.parse(body || '{}');
        const st = readStateFile();
        const existing = (st.sightings || {})[id];
        if (!existing) throw new Error('Sighting not found');
        const rec = { ...existing };
        if (tags !== undefined) {
          if (!Array.isArray(tags) || tags.length === 0) throw new Error('Pick at least one tag');
          rec.tags = tags.map(String).slice(0, 12);
        }
        if (note !== undefined) {
          const trimmed = String(note).trim();
          if (trimmed) rec.note = trimmed.slice(0, 500); else delete rec.note;
        }
        applyStatePatch({ sightings: { __upsert: { [id]: rec } } });
        broadcastEvent({ type: 'sighting_updated', id, tags: rec.tags, timestamp: new Date().toISOString() });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(rec));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  // Sightings: DELETE /api/sightings/:id — remove a card. sightings is append-only
  // for state PATCHes (stale-baseline protection), so deletion goes through this
  // dedicated endpoint with a direct mutation. Photos stay — they belong to the place.
  if (pathname.startsWith('/api/sightings/') && req.method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/sightings/'.length));
    // pendingState-aware read, same rule as applyStatePatch — otherwise a delete
    // racing a debounced write would resurrect from stale disk data.
    const st = pendingState ?? readStateFile();
    if (st.sightings && st.sightings[id]) {
      delete st.sightings[id];
      writeStateDebounced(st);
      broadcastEvent({ type: 'sighting_deleted', id, timestamp: new Date().toISOString() });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ deleted: id }));
    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Sighting not found' }));
    }
    return;
  }

  // Gallery API: GET /api/gallery — returns metadata
  // The Map's Populated layer — the seeded + live-updated set, its own file beside colony-data.json.
  if (pathname === '/api/populated-systems' && req.method === 'GET') {
    flushPopulatedStore();
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(getPopulatedSystems()));
    return;
  }

  if (pathname === '/api/gallery' && req.method === 'GET') {
    const meta = readGalleryMeta();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(meta));
    return;
  }

  // Gallery API: POST /api/gallery/convert — re-encode every BMP still in the gallery (background)
  if (pathname === '/api/gallery/convert' && req.method === 'POST') {
    convertAllGalleryBmps().catch((e) => console.warn('[Gallery] backfill:', e && e.message));
    res.writeHead(202, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(galleryBmpBackfill || { total: 0 }));
    return;
  }

  // Gallery API: PATCH /api/gallery — save metadata
  if (pathname === '/api/gallery' && req.method === 'PATCH') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        // MERGED, never replaced (1.62.3): the browser saves its whole copy on every edit, and that copy is
        // older than whatever the server added since the tab loaded — F10 shots, converted urls, the
        // co-pilot's reads. A save keeps all of that; removing a photo is the DELETE route's job.
        const incoming = JSON.parse(body);
        // A photo the browser lists that the server does not hold is that tab's own upload — its file is on
        // disk by now — or one deleted since the tab loaded, whose file went with it. Only the first is taken:
        // a stale tab's save must not bring a deleted photo's entry back (1.63.2).
        const fileOnDisk = (e) => {
          const f = path.basename(String((e && e.url) || ''));
          if (!f) return false;
          return fs.existsSync(path.join(GALLERY_DIR, f)) || (/\.bmp$/i.test(f) && fs.existsSync(path.join(GALLERY_DIR, f.replace(/\.bmp$/i, '.jpg'))));
        };
        writeGalleryMeta(mergeGalleryMeta(readGalleryMeta(), incoming, { acceptNew: fileOnDisk }));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // Gallery API: POST /api/gallery/move { imageId } — "Make it a picture of …" (1.63.2). A shot leaves its
  // system's F10 roll for the pictures of the place the journal says it was taken at: the body, the station
  // when the journal's "body" is a station's name (it is, docked), or the system when it named neither. The
  // target is worked out here from the entry itself — the browser names the photo, never a pool.
  if (pathname === '/api/gallery/move' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const { imageId } = JSON.parse(body || '{}');
        const meta = readGalleryMeta();
        let from = null;
        let entry = null;
        for (const [key, arr] of Object.entries(meta)) {
          const e = Array.isArray(arr) ? arr.find((x) => x && x.id === imageId) : null;
          if (e) { from = key; entry = e; break; }
        }
        if (!imageId || !entry) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'no such photo' }));
          return;
        }
        const at = parseGalleryKey(from);
        if (!at || at.kind !== 'roll') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'that photo is not in an F10 roll' }));
          return;
        }
        const stations = new Set(Object.values(liveState().knownStations || {})
          .filter((s) => s && String(s.systemName || '').toLowerCase() === at.system)
          .map((s) => String(s.stationName || '').toLowerCase()));
        const to = pictureKeyForShot(at.system, entry.shotBody, stations);
        meta[from] = meta[from].filter((x) => x !== entry);
        if (!meta[from].length) delete meta[from];
        if (!Array.isArray(meta[to])) meta[to] = [];
        // `picked`: the commander chose this one, so nothing ever files it back into the roll.
        meta[to].push({ ...entry, picked: true });
        writeGalleryMeta(meta);
        console.log(`[Gallery] ${entry.shotFile || entry.caption || imageId}: ${from} → ${to}`);
        broadcastEvent({ type: 'gallery_updated', imageId, timestamp: new Date().toISOString(), quiet: true });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, key: to }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // Gallery API: POST /api/gallery/upload — upload image (base64 body)
  if (pathname === '/api/gallery/upload' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const { dataUrl } = JSON.parse(body);
        // Extract base64 data from data URL
        const match = dataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
        if (!match) throw new Error('Invalid data URL');
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const buf = Buffer.from(match[2], 'base64');
        const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const filename = `${id}.${ext}`;
        fs.writeFileSync(path.join(GALLERY_DIR, filename), buf);
        console.log(`[Gallery] Saved ${filename} (${(buf.length / 1024).toFixed(0)}KB)`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id, filename, url: `/gallery-images/${filename}` }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // Gallery API: DELETE /api/gallery/:filename — delete image file
  if (pathname.startsWith('/api/gallery/') && req.method === 'DELETE') {
    const filename = path.basename(pathname.slice('/api/gallery/'.length));
    const filePath = path.join(GALLERY_DIR, filename);
    try { fs.unlinkSync(filePath); } catch {}
    // The explicit delete (1.62.3): a browser save can no longer remove a photo, so this is the one way
    // an entry goes — along with the JPEG a converted BMP left behind. The id is the filename sans extension.
    if (/\.bmp$/i.test(filename)) { try { fs.unlinkSync(path.join(GALLERY_DIR, filename.replace(/\.bmp$/i, '.jpg'))); } catch {} }
    const meta = readGalleryMeta();
    const gone = removeGalleryEntry(meta, filename.replace(/\.\w+$/, ''));
    if (gone) { writeGalleryMeta(meta); noteShotRemoved(gone); } // a game shot deleted here is never filed again (1.63.2)
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // Serve gallery images (no token needed — like static files)
  if (pathname.startsWith('/gallery-images/')) {
    const requested = path.basename(pathname.slice('/gallery-images/'.length));
    // A BMP converted since the page loaded is served as its JPEG — the URL a client holds stays good.
    const jpgSibling = /\.bmp$/i.test(requested) ? requested.replace(/\.bmp$/i, '.jpg') : null;
    const filename = !fs.existsSync(path.join(GALLERY_DIR, requested)) && jpgSibling && fs.existsSync(path.join(GALLERY_DIR, jpgSibling)) ? jpgSibling : requested;
    const filePath = path.join(GALLERY_DIR, filename);
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      const ext = path.extname(filename).toLowerCase();
      const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
        : ext === '.png' ? 'image/png'
        : ext === '.bmp' ? 'image/bmp' // F10 in-game screenshots are uncompressed BMPs
        : 'image/jpeg';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' });
      res.end(data);
    });
    return;
  }

  // Serve co-pilot character art (no token — like gallery images). Files live
  // under copilot-characters/<packId>/<mood>.png (+ cockpit.png, pack.json).
  if (pathname.startsWith('/copilot-art/')) {
    const rel = pathname.slice('/copilot-art/'.length).split('/').filter(Boolean).map((s) => path.basename(s));
    const filePath = path.join(COPILOT_DIR, ...rel);
    // Portraits get REPLACED in place (a new mood, a recast character), and a plain max-age meant
    // a device kept serving the old face for an hour — closing the browser does not help, which is
    // how a replaced Wren stayed male on the iPad. Revalidate instead: the ETag is mtime+size, so
    // an unchanged file still costs one 304 and no download, and a changed one appears at once.
    let st = null;
    try { st = fs.statSync(filePath); } catch { res.writeHead(404); res.end('Not found'); return; }
    const etag = `"${st.mtimeMs.toString(36)}-${st.size.toString(36)}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
      res.end();
      return;
    }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      const ext = path.extname(filePath).toLowerCase();
      const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
      // 'no-cache' means revalidate before reuse — NOT "do not store".
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache', ETag: etag });
      res.end(data);
    });
    return;
  }

  // List installed co-pilot character packs (no token — populates the picker).
  if (pathname === '/copilot-characters' && req.method === 'GET') {
    let packs = [];
    try {
      packs = fs.readdirSync(COPILOT_DIR, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => {
          let name = d.name;
          try {
            const mf = JSON.parse(fs.readFileSync(path.join(COPILOT_DIR, d.name, 'pack.json'), 'utf8'));
            if (mf && mf.name) name = String(mf.name);
          } catch { /* no manifest — use folder name */ }
          return { id: d.name, name };
        });
    } catch { /* dir missing — empty list */ }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(packs));
    return;
  }

  // The Cockpit's list (1.96.0): the last 50 lines from the co-pilot's own record, the newest first, each with the
  // rating it has now. The page used to know only the lines that arrived while it was open, so one spoken while
  // another page was up, or before a reload, could not be rated. Read-only; behind the token like the rating itself.
  if (pathname === '/copilot-lines' && req.method === 'GET') {
    let lines = [];
    try { lines = captureStore.recent(50); } catch (e) { console.error('[Copilot] recent lines:', e && e.message); }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ lines }));
    return;
  }

  // Rate a co-pilot line (👍 +1 / 👎 -1) — feeds the corpus promote/prune engine. No token.
  if (pathname === '/copilot-rate' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let ok = false;
      try {
        const { id, rating, reason, comment } = JSON.parse(body || '{}');
        ok = captureStore.rate(id, rating, reason, comment);
        if (ok) { try { onOpinionRated(id, rating); } catch { /* best-effort: a 👎 on a station opinion drops it */ } }
      } catch { /* bad body */ }
      res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok }));
    });
    return;
  }

  // Anthropic API status for Settings — whether the key file exists, the model, this month's spend
  // against the cap. Never the key itself.
  if (pathname === '/copilot-api-status' && req.method === 'GET') {
    let st = null;
    try { st = apiStatus((readStateFile() || {}).settings || {}); } catch (e) { console.error('[CopilotAPI] status:', e && e.message); }
    res.writeHead(st ? 200 : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(st || { error: 'status unavailable' }));
    return;
  }

  // Store a Q&A answer (durable/session/goal) — builds the co-pilot's model of the commander
  // for callbacks. "not now" sends nothing; "it's complicated" sends value 'complicated'. No token.
  if (pathname === '/copilot-answer' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let ok = false;
      try { const { layer, learnKey, value, label, question } = JSON.parse(body || '{}'); ok = recordAnswer(layer, learnKey, { value, label, question }); } catch { /* bad body */ }
      res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok }));
    });
    return;
  }

  // "What's on your mind?" — fire an on-demand live line; it returns via SSE. No token.
  if (pathname === '/copilot-ask' && req.method === 'POST') {
    runOnDemand(readStateFile(), { broadcastEvent, captureLine: captureStore.capture })
      .catch((e) => console.error('[Copilot] on-demand failed:', e && e.message));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // "What's the news?" — fetch a real GalNet headline + the co-pilot's take; returns via SSE.
  if (pathname === '/copilot-news' && req.method === 'POST') {
    runNews(readStateFile(), { broadcastEvent, captureLine: captureStore.capture })
      .catch((e) => console.error('[Copilot] news failed:', e && e.message));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // TARS trivia — a round of multiple-choice questions (personal-data + astronomy). No token.
  if (pathname === '/copilot-trivia' && req.method === 'GET') {
    let round = [];
    try { round = buildTriviaRound(readStateFile(), 6); } catch (e) { console.error('[Copilot] trivia:', e && e.message); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ questions: round, history: getQuizHistory() }));
    return;
  }

  // Speak a line the co-pilot already said. Addressed by ID — never by text — so a LAN device
  // cannot hand the synthesiser arbitrary words. 404 when the line has aged out of the register
  // or speech isn't available on this machine; the client just stays quiet either way.
  if (pathname === '/copilot-voice' && req.method === 'GET') {
    const id = url.searchParams.get('id');
    const asked = url.searchParams.get('persona');
    const persona = Object.prototype.hasOwnProperty.call(PROFILES, asked) ? asked : DEFAULT_PERSONA;
    const entry = id ? lookupLine(id) : null;
    if (!voiceAvailable() || !entry) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'no audio for that line' }));
      return;
    }
    synthesize(entry.line, persona, entry.mood).then((out) => {
      if (!out) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'synthesis unavailable' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'audio/wav',
        'Content-Length': out.wav.length,
        'Cache-Control': 'no-store',
        // How to play it: the tape-speed shift, and whether this persona is on a mic.
        'X-Voice-Playback-Rate': String(out.playbackRate),
        'X-Voice-Filter': out.filter ? '1' : '0',
      });
      res.end(out.wav);
    }).catch((e) => {
      console.error('[CopilotVoice] synthesis error:', e && e.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'synthesis failed' }));
    });
    return;
  }

  // Record a finished trivia round (score/total) into copilot-memory for the history. No token.
  if (pathname === '/copilot-trivia-result' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let ok = false;
      try { const { score, total } = JSON.parse(body || '{}'); ok = recordQuiz(score, total); } catch { /* bad body */ }
      res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok, history: getQuizHistory() }));
    });
    return;
  }

  // SSE: GET /api/events — live event stream for Companion page
  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);
    sseClients.push(res);
    const remoteAddr = req.socket.remoteAddress || 'unknown';
    console.log(`[SSE] client connected from ${remoteAddr} → ${sseClients.length} total`);
    req.on('close', () => {
      const idx = sseClients.indexOf(res);
      if (idx >= 0) sseClients.splice(idx, 1);
      console.log(`[SSE] client disconnected from ${remoteAddr} → ${sseClients.length} total`);
    });
    return;
  }

  // Events ingress: POST /api/events — journal watcher pushes events here
  if (pathname === '/api/events' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const event = JSON.parse(body);
        event.timestamp = event.timestamp || new Date().toISOString();
        broadcastEvent(event);
        // If event has overlay data, also send to in-game overlay
        if (event.overlay) {
          sendOverlayMessage(event.overlay);
        }
      } catch (e) {
        console.error('[Events] Parse error:', e.message);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }

  // Overlay endpoint
  if (pathname === '/overlay' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const msg = JSON.parse(body);
        const preview = msg.text ? msg.text.substring(0, 80) : JSON.stringify(msg).substring(0, 80);
        console.log(`[Overlay] Received: ${preview}`);
        sendOverlayMessage(msg);
        console.log(`[Overlay] Forwarded to EDMC (connected: ${overlayConnected})`);
      } catch (e) {
        console.log(`[Overlay] Parse error: ${e.message}`);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, connected: overlayConnected }));
    });
    return;
  }

  // Overlay status endpoint
  if (pathname === '/overlay/status' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ connected: overlayConnected }));
    return;
  }

  // The on-foot health warnings, shown one after another (1.86.0): the Settings page's test button, so their size and
  // place can be judged in the game while standing safe.
  if (pathname === '/overlay/foot-health-test' && req.method === 'POST') {
    let out = { steps: 0, seconds: 0 };
    try { out = runFootHealthTest(); } catch (e) { console.error('[FootHealth] test:', e && e.message); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, connected: overlayConnected, ...out }));
    return;
  }

  // Check proxy routes
  for (const [prefix, target] of Object.entries(PROXIES)) {
    if (pathname.startsWith(prefix)) {
      const targetPath = pathname.slice(prefix.length) + url.search;
      proxyRequest(req, res, target, targetPath || '/');
      return;
    }
  }

  // Static file serving — pathname is already normalized to begin with '/'
  // Prevent directory traversal attempts before lookup
  if (pathname.includes('..')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  serveStatic(res, pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  initTickLog(APP_DIR); // the ticks seen so far, so a closed BGS day has both its ends (1.64.0)
  startTickPoll(broadcastEvent); // galaxy BGS tick awareness (optional; fail-silent)
  // One background pass over the journals for past docking turn-aways (station opinions) — runs once, ever.
  try { backfillDockDenials(resolveJournalDir(((readStateFile() || {}).settings || {}).journalDirOverride)).catch(() => {}); } catch { /* best-effort */ }
  const hostname = os.hostname().toLowerCase();
  const localUrl = `http://localhost:${PORT}`;
  const networkUrl = `http://${hostname}:${PORT}`;
  const networkTokenUrl = `${networkUrl}?token=${APP_TOKEN}`;

  const C = '\x1b[1m\x1b[36m';
  const R = '\x1b[0m';
  const U = '\x1b[4m';
  const V = '║';
  const W = 42;
  const pad = (s) => s + ' '.repeat(Math.max(0, W - s.length));
  console.log('');
  console.log(`  ${C}╔${'═'.repeat(W)}╗${R}`);
  console.log(`  ${C}${V}${R}${pad(`   ED Colony Architect ${APP_VERSION}`)}${C}${V}${R}`);
  console.log(`  ${C}${V}${R}${' '.repeat(W)}${C}${V}${R}`);
  console.log(`  ${C}${V}${R}   Local:   ${U}${localUrl}${R}${' '.repeat(Math.max(0, W - 12 - localUrl.length))}${C}${V}${R}`);
  console.log(`  ${C}${V}${R}   Network: ${U}${networkUrl}${R}${' '.repeat(Math.max(0, W - 12 - networkUrl.length))}${C}${V}${R}`);
  console.log(`  ${C}${V}${R}${' '.repeat(W)}${C}${V}${R}`);
  console.log(`  ${C}${V}${R}${pad('   Press Ctrl+C to stop')}${C}${V}${R}`);
  console.log(`  ${C}╚${'═'.repeat(W)}╝${R}`);
  console.log('');
  console.log(`  Network URL (for other devices):`);
  console.log(`  ${U}${networkTokenUrl}${R}`);
  console.log('');
  // Where the data lives — replace the .exe in THIS folder when updating.
  console.log(`  Data folder: ${APP_DIR}`);
  console.log('');

  // Auto-open Chrome specifically (required for File System Access API — Firefox doesn't support it)
  const cmd = process.platform === 'win32' ? `start chrome "${localUrl}"`
    : process.platform === 'darwin' ? `open -a "Google Chrome" "${localUrl}"`
    : `google-chrome "${localUrl}"`;
  exec(cmd, (err) => {
    // Fallback to default browser if Chrome not found
    if (err) {
      const fallback = process.platform === 'win32' ? `start "" "${localUrl}"`
        : process.platform === 'darwin' ? `open "${localUrl}"`
        : `xdg-open "${localUrl}"`;
      exec(fallback, () => {});
    }
  });

  // Start the live journal watcher. Reads new Journal.*.log bytes every 2s
  // and Cargo.json / Market.json every 5s. Writes go through applyStatePatch
  // → state_updated SSE → all connected clients rehydrate. Overlay messages
  // go through sendOverlayMessage → EDMC TCP 127.0.0.1:5010.
  // Mining side-stores. The rock log lives outside colony-data.json on purpose — it is append-only
  // and uncapped, and colony-data.json is already ~21.5MB and hydrated to every connected device.
  try {
    initMiningLog(APP_DIR);
    initRingIndex(APP_DIR);
    initTrophies(APP_DIR);
    const st = readStateFile();
    const jd = resolveJournalDir((st.settings || {}).journalDirOverride);
    // Surface mining needs the journal dir too: lat/lon comes from Status.json, which is the only
    // place a surface position exists (never archived, so it must be sampled live).
    initSurfaceMining(APP_DIR, jd);
    // On-foot work (1.66.0): what is held comes from the game's own locker and backpack files, read here and on every
    // companion tick; the log of visits is rebuilt from the journals a few seconds after start, further down.
    // Key codes read off settlement terminals (1.91.0), kept beside the app.
    { const t = initTerminals(APP_DIR); console.log(t.readable ? `[Terminals] key codes on file for ${t.settlements} settlement(s)` : '[Terminals] settlement-terminals.json could not be read: it is left as it is, and nothing new is kept'); }
    // Light or dark marks (1.95.0), kept beside the app. A mark made or taken back refreshes the arrival briefing.
    { const d = initDaylight(APP_DIR, { broadcastEvent, position: liveBodyFix, changed: refreshArrivalSoon }); console.log(d.readable ? `[Daylight] ${d.marks} light/dark mark(s) on file` : '[Daylight] daylight-marks.json could not be read: it is left as it is, and no marks are kept'); }
    { const o = initOnFoot(APP_DIR, jd, { broadcastEvent, sendOverlay: sendOverlayMessage, track: trackBetween, liveRadius: liveBodyRadius, codes: terminalsAt, position: livePosition }); console.log(`[OnFoot] ${o.kinds} kind(s) of item held${o.target ? `, working toward ${o.target}` : ', no target picked'}`); }
    // Cargo scans (1.97.0): the hold from Cargo.json, and the live scans kept in scan-log.jsonl beside the app.
    { const sw = initScanWatch(APP_DIR, jd, { broadcastEvent, sendOverlay: sendOverlayMessage }); console.log(`[ScanWatch] ${sw.cargoKnown ? 'hold read' : 'hold not read yet'}, ${sw.scans} live scan(s) on file`); }
    // Approach recorder: samples Status.json once a second while a descent is open, nothing otherwise.
    { const a = initApproach(APP_DIR, jd, { broadcastEvent, sendOverlay: sendOverlayMessage, applyStatePatch, readState: readStateFile }); console.log(`[Approach] ${a.runs} run(s) on file at ${a.targets} target(s)`); }
    // On-foot health warning (1.86.0): reads the status file four times a second while on foot outside the social
    // areas, and once a second otherwise. It takes health and the two flag fields from it and nothing else.
    {
      const fh = initFootHealth(jd, { sendOverlay: sendOverlayMessage, medkits: () => backpackCount('healthpack') });
      const cfg = setFootHealthSettings(st.settings || {});
      console.log(`[FootHealth] ${fh.watching ? 'watching the status file' : 'not watching (no journal folder)'}; warnings ${cfg.enabled ? 'on' : 'off'}, medkit key ${cfg.key}`);
    }
    initMarketMeans(APP_DIR);
    // Goal markets from the journal — the Sell page tag, and every valuation that must NOT price at a goal.
    { const g = initCommunityGoals(jd); console.log(`[Goals] ${g.goals} community goal(s) on file${g.eventAt ? ` (as of ${g.eventAt.slice(0, 16)})` : ''}`); }
    // The Map's Populated layer: seeded from the Spansh regional dump, kept current from the stream.
    { const p = initPopulatedStore(APP_DIR); console.log(`[Populated] ${p.count} systems on file${p.count ? '' : ' — run scripts/gen-populated-systems.mjs to seed'}`); }
    // Nearby prices from other pilots' uploads, kept from the EDDN feed the radar already receives (1.64.0).
    { const lm = initLiveMarkets(APP_DIR, { coordsOf: systemCoords }); console.log(`[LiveMarkets] ${lm.markets} nearby market(s) heard this week, ${lm.stations} station(s)`); }
    backfillStationNameHistory(jd);
    // Gallery BMPs → JPEG, one at a time, once the boot work is out of the way.
    setTimeout(() => { convertAllGalleryBmps().catch((e) => console.warn('[Gallery] backfill:', e && e.message)); }, 20_000);
// Carrier cargo ledger beside the exe: balances rebuilt from the file now, journals replayed on the
// first companion-file tick (that is where the journal dir and the carrier's identity are known).
{
  const c = initCarrierLedger(APP_DIR);
  console.log(`[CarrierLedger] ${c.records} records on file`);
}
// Price history beside the exe: every market read, a daily Ardent sample, the commander's own
// sales. The journal backfill runs on the first Sell-page request (it needs the journal dir).
{
  const h = initMarketHistory(APP_DIR);
  console.log(`[MarketHistory] ${h.records} records on file${h.pruned ? `, ${h.pruned} older than a year pruned` : ''}`);
}
async function sampleMarketHistory() {
  // Colonia's boards are not the commander's galaxy: sample only within reach of where they are.
  let reach = null;
  try {
    const pos = (readStateFile() || {}).commanderPosition;
    if (pos && pos.coordinates) reach = { origin: pos.coordinates, maxLy: MAX_REACH_LY };
  } catch { reach = null; }
  for (const k of sampleKeys()) {
    if (!needsSample(k)) continue;
    // Ardent knows a commodity by the game's symbol: heliostaticfurnaces answers, microbialfurnaces is "not found".
    const rows = await ardentJson(`/commodity/name/${encodeURIComponent(commoditySymbol(k))}/imports?fleetCarriers=false&maxDaysAgo=${SELL_FRESH_DAYS}`, 6 * 3600e3);
    if (Array.isArray(rows)) recordArdentSample(k, rows, Date.now(), reach);
  }
  const s = historyStats();
  console.log(`[MarketHistory] sampled — ${s.a} Ardent samples, ${s.m} market rows, ${s.s} own sales across ${s.keys} commodities`);
}
setTimeout(() => { sampleMarketHistory().catch(() => {}); }, 90_000).unref();
setInterval(() => { sampleMarketHistory().catch(() => {}); }, 6 * 3600e3).unref(); // galactic averages from Market.json, kept beside the exe
    // Deferred: the first ring-index build sweeps every journal, so keep it off the boot path.
    setTimeout(() => {
      try {
        buildRingIndex(jd);
        scanMiningMissions(jd);
        const s = ringIndexStats();
        const gapMine = getUnmappedRings(colonySystemsOf(st)).length;
        console.log(`[Mining] Ring index ready: ${s.rings} mapped, ${s.ringsSeen - s.rings} seen-unmapped (${gapMine} in your systems)`);
        const bf = backfillFromJournals(jd, listJournalFiles, getRingInfo);
        if (bf.backfilled) console.log(`[Mining] Backfilled ${bf.backfilled} historical rock(s) — yield table seeded`);
        // Restarting the exe while parked in a ring used to orphan every subsequent rock (45 of
        // them historically). Runs after the index so the ring's class and reserve resolve.
        seedRingContext(jd);
      } catch (e) { console.error('[Mining] index build failed:', e && e.message); }

      // Surface mining rebuilds itself the same way ring mining does — the commander should never
      // have to press a button to see their own history. Idempotent (records dedupe by kind), and
      // ~1s for 221 journals, so it runs every boot and simply finds nothing new when there is
      // nothing new. The manual button stays for forcing a re-read after an import.
      try {
        const sm = backfillSurfaceMining(jd, listJournalFiles);
        if (sm.added) console.log(`[SurfaceMining] Backfilled ${sm.added} record(s) from ${sm.files} journal(s)`);
        // One pass over the journals for every Screenshot event, shared by the one-time filing change and the sweep.
        const shotEvents = readScreenshotEvents(jd);
        fileOldShotsOnce(shotEvents);
        const shots = adoptOrphanSurfaceShots(jd, shotEvents);
        if (shots) console.log(`[SurfaceMining] Adopted ${shots} F10 surface shot(s) the gallery had never seen`);
      } catch (e) { console.error('[SurfaceMining] boot rebuild failed:', e && e.message); }

      // The trade ledger (1.64.0): which faction every purchase and sale was credited to, and the routes flown —
      // one pass over the journals at every start, nothing kept on disk.
      try {
        const tl = rebuildTradeLedger(listJournalFiles(jd));
        console.log(`[TradeLedger] ${tl.buys} purchase(s) and ${tl.sells} sale(s) in ${tl.files} journal(s), ${tl.routes} route(s) flown`);
        flushArrival();
      } catch (e) { console.error('[TradeLedger] rebuild failed:', e && e.message); }

      // The on-foot log (1.66.0): every time on the ground, from every journal, at every start. Nothing is kept on disk
      // but the target the commander picked.
      try {
        const of = rebuildOnFoot(listJournalFiles(jd));
        console.log(`[OnFoot] ${of.visits} time(s) on the ground and ${of.missions} on-foot mission(s) in ${of.files} journal(s)${of.open ? ', on foot now' : ''}`);
      } catch (e) { console.error('[OnFoot] rebuild failed:', e && e.message); }

      // Light or dark (1.95.0): how every scanned body turns and where every surface place is, from every journal
      // at every start. Nothing is kept on disk but the commander's own marks.
      try {
        const dl = rebuildDaylight(listJournalFiles(jd));
        console.log(`[Daylight] ${dl.bodies} body record(s) in ${dl.systems} system(s) and ${dl.places} surface place(s) in ${dl.files} journal(s)`);
        flushArrival();
      } catch (e) { console.error('[Daylight] rebuild failed:', e && e.message); }
      // Cargo scans (1.97.0): illegal-goods sales, active missions and past scans, from every journal at every start.
      try {
        const sw = rebuildScanWatch(listJournalFiles(jd));
        console.log(`[ScanWatch] ${sw.scans} scan(s) on record, ${sw.illegal} commodit${sw.illegal === 1 ? 'y' : 'ies'} sold as illegal somewhere, ${sw.smuggle} smuggling mission(s) open`);
      } catch (e) { console.error('[ScanWatch] rebuild failed:', e && e.message); }
    }, 4000).unref?.();
  } catch (e) {
    console.error('[Mining] init failed:', e && e.message);
  }

  // Proximity radar — EDDN firehose listener (hand-rolled ZMTP; SEA-safe, zero deps).
  try {
    const st0 = readStateFile();
    const p0 = st0.commanderPosition;
    if (p0 && p0.coordinates) {
      recenterRadar(p0.systemName, p0.coordinates);
      getEdsmTraffic(p0.systemName).then((tr) => setCenterTraffic(p0.systemName, tr)).catch(() => {});
      void refreshLookback(st0, p0.systemName, [p0.coordinates.x, p0.coordinates.y, p0.coordinates.z]);
    }
    // The EDDN firehose is the exe's one greedy feed — measured 2026-09-04 at 23 msg/s, 21.6 KB/s,
    // about 1.8 GB a day inbound, whether or not the Radar page is ever opened. Settings →
    // radarEnabled (default on) gates it, and the setting is re-read every minute so a flip takes
    // effect without a restart. Chain Watch rides the same socket, so it follows the same switch.
    const radarOn = () => ((readStateFile() || {}).settings || {}).radarEnabled !== false;
    if (radarOn()) startEddnListener({ broadcastEvent });
    else console.log('[Radar] off in Settings — EDDN listener and chain watch not started');
    setInterval(() => {
      try { if (radarOn()) startEddnListener({ broadcastEvent }); else stopEddnListener(); } catch { /* best-effort */ }
    }, 60_000).unref?.();
    // Chain Watch — persistent frontier ledger; first run seeds from Spansh (bounded),
    // then EDDN keeps it live. Region drip-resolver runs quietly for live-found anchors.
    const cw = initChainWatch(CHAIN_WATCH_FILE);
    if (radarOn() && !Object.keys(cw.seedInfo || {}).filter((k) => k !== 'coloniaRegion').length) {
      defaultRegions().then((regions) => {
        console.log('[ChainWatch] first run — seeding regions:', regions.join(', '));
        return seedChainWatch(regions);
      }).catch((e) => console.error('[ChainWatch] seed failed:', e && e.message));
    }
    setInterval(() => { if (radarOn()) resolvePendingRegions().catch(() => {}); }, 60_000);
  } catch (e) { console.error('[Radar] start failed:', e && e.message); }

  // Self-update — checks GitHub Releases on boot and every 6h. Best-effort: a
  // failed check is silent and never affects anything else.
  try {
    initUpdater({ currentVersion: APP_VERSION, isSea: IS_SEA, broadcast: broadcastEvent });
  } catch (e) { console.error('[Update] init failed:', e && e.message); }

  // The arrival briefing: follows the nav lock and the docking events; built from the state, the live markets and
  // the trade ledger each time something it reads changes.
  try { initArrival({ readState: liveState, broadcastEvent, build: buildBriefingFor }); } catch (e) { console.error('[Arrival] init failed:', e && e.message); }

  // The add-on game (1.69.0) reads the newest journals back once, before the first line is fed, to know where the
  // commander is and how they stand with whom. Nothing in them counts toward a run.
  try {
    const jdLepus = resolveJournalDir(((readStateFile() || {}).settings || {}).journalDirOverride);
    const p = lepusApi.prime(listJournalFiles(jdLepus).map((f) => f.fullPath));
    console.log(`[Lepus] read ${p.lines} line(s) back from ${p.files} journal(s): ${p.factions} faction standing(s)${p.docked ? ', docked now' : ''}`);
  } catch (e) { console.error('[Lepus] reading the journals back failed:', e && e.message); }

  try {
    startServerWatcher({
      readState: readStateFile,
      applyStatePatch: (p) => applyStatePatch(p, { trusted: true }),
      broadcastEvent,
      sendOverlay: sendOverlayMessage,
      captureLine: captureStore.capture,
      recordGameScreenshot,
      // Is the commander out of the ship right now (1.93.1)? The on-foot log's answer, for the co-pilot: null
      // aboard, else what kind of walk it is and whether they are driving the SRV in the middle of it.
      footNow: () => { const n = onFootSnapshot().now; return n ? { kind: n.kind, place: n.place, inSrv: isInSrvNow() } : null; },
      // Where the reader stopped, so the next boot carries on from there instead of skipping the gap (1.62.4).
      positionFile: path.join(APP_DIR, 'journal-position.json'),
      // The add-on game's real run (1.69.0): every raw journal line, live and catching up.
      // And at a landing the co-pilot may be handed a sentence about it (1.96.0).
      lepusFeed: (events) => {
        lepusApi.journal(events);
        try { lepusLanding(events); } catch (e) { console.error('[Lepus] landing line failed:', e && e.message); }
      },
    });
  } catch (e) {
    console.error('[Watcher] Failed to start:', e && e.message);
  }
});

// Graceful shutdown on Ctrl+C so the watcher's intervals and file handles close cleanly
// A surface-mining collection commits 60s after its last refine, so a burst can still be open when
// the exe closes — without this, the tonnes from the last rig you emptied are simply lost.
function flushOnExit() {
  try { stopServerWatcher(); } catch { /* ignore */ }
  try { stopFootHealth(); } catch { /* ignore */ }
  try { finalizeSurfaceMining(); } catch { /* ignore */ }
  try { flushMiningLog(); } catch { /* ignore */ }
  try { flushLiveMarkets(); } catch { /* ignore */ }
  try { lepusApi.flush(); } catch { /* ignore */ }
}
process.on('SIGINT', () => {
  console.log('\nShutting down...');
  flushOnExit();
  process.exit(0);
});
process.on('SIGTERM', () => {
  flushOnExit();
  process.exit(0);
});
process.on('beforeExit', flushOnExit);
