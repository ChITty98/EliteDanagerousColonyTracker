// server/journal/footHealth.js
//
// On-foot health warning (1.86.0). The game's own HUD says too little, too late, about health on foot. This reads the
// status file four times a second while the commander is on foot outside the social areas, and puts three warnings
// in the in-game overlay, large and mid-screen, each saying to hit the medkit key when a medkit is held:
//
//   the first loss of health   amber   TAKING DAMAGE 90%            (the cue before critical: the shield has gone)
//   60% or less                red     HEALTH 55%: HIT H
//   35% or less, or the game's own low-health flag
//                              a red block, held until healed       CRITICAL: HIT H NOW
//
// The three levels are PLACEHOLDERS until a fight has been logged (the commander's go, 2026-11-30). To settle them,
// and to learn whether any flag follows the suit's shield, every change of health and of either flag field during a
// fight is printed to the exe's window with its time, with the half minute before the first hit ahead of it.
//
// What is read from the status file: its timestamp, Flags, Flags2, Health and Oxygen. NOTHING ELSE: the file also
// carries the credit balance, which this never reads, keeps, prints or shows. The medkit key is a setting the
// commander types; the game's bindings are never read.
//
// The overlay is EDMCModernOverlay on its legacy port. From its source: text takes "size" (large), a filled
// rectangle is a "rect" shape, the canvas is 1280 by 960, a message with the id of an earlier one replaces it, and
// empty text clears it.

import fs from 'node:fs';
import path from 'node:path';

export const TICK_MS = 250;        // four looks a second while on foot
const IDLE_EVERY = 4;              // and one a second otherwise: a single small file's modified time
/** Health, 0 to 1, at or under which each warning shows. Any loss at all shows the first. PLACEHOLDERS. */
export const LEVELS = { low: 0.6, critical: 0.35 };
/** Seconds each warning stays up. The critical one is sent again every second while it holds. */
export const SHOW_SECONDS = { damage: 4, low: 6, critical: 3 };
const RENEW_MS = 1000;
const FELL = 0.0005;               // a fall in health smaller than this is the figure's own noise
const FIGHT_QUIET_MS = 30 * 1000;  // a fight is over this long after health last changed
const PRE_ROLL_MS = 30 * 1000;     // how far back the log goes when a fight opens
const PRE_ROLL_MAX = 40;
export const TEST_STEP_MS = 4000;

/** Where it shows on the overlay's 1280 by 960 canvas: mid-screen, above the crosshair. */
export const PLACE = { x: 440, y: 330, line: 44, box: { x: 418, y: 314, w: 500, h: 104 } };
const AMBER = '#ffb000';
const RED = '#ff2a2a';
const WHITE = '#ffffff';
const BOX_FILL = '#66b00000';      // #aarrggbb: a red the game still shows through
export const IDS = { main: 'edcolony_foothealth_1', hint: 'edcolony_foothealth_2', box: 'edcolony_foothealth_box' };

// The two flag fields, bit by bit, as the journal manual names them. A bit it does not name prints as its number.
const FLAG_NAMES = ['Docked', 'Landed', 'LandingGearDown', 'ShieldsUp', 'Supercruise', 'FlightAssistOff', 'HardpointsDeployed', 'InWing', 'LightsOn',
  'CargoScoopDeployed', 'SilentRunning', 'ScoopingFuel', 'SrvHandbrake', 'SrvTurret', 'SrvUnderShip', 'SrvDriveAssist', 'FsdMassLocked', 'FsdCharging',
  'FsdCooldown', 'LowFuel', 'OverHeating', 'HasLatLong', 'IsInDanger', 'BeingInterdicted', 'InMainShip', 'InFighter', 'InSRV', 'HudInAnalysisMode',
  'NightVision', 'AltitudeFromAverageRadius', 'FsdJump', 'SrvHighBeam'];
const FLAG2_NAMES = ['OnFoot', 'InTaxi', 'InMulticrew', 'OnFootInStation', 'OnFootOnPlanet', 'AimDownSight', 'LowOxygen', 'LowHealth', 'Cold', 'Hot',
  'VeryCold', 'VeryHot', 'GlideMode', 'OnFootInHangar', 'OnFootSocialSpace', 'OnFootExterior', 'BreathableAtmosphere', 'TelepresenceMulticrew',
  'PhysicalMulticrew', 'FsdHyperdriveCharging', 'FsdScoActive', 'FsdScaActive'];
const F2 = { OnFoot: 1 << 0, LowHealth: 1 << 7, OnFootInHangar: 1 << 13, OnFootSocialSpace: 1 << 14 };

let JOURNAL_DIR = null;
let deps = { sendOverlay: null, medkits: null, log: null };
let cfg = { enabled: true, overlay: true, key: 'H' };
let statusReader = null;   // tests hand over a scripted status file
let clock = () => Date.now();
let timer = null;
let ticks = 0;
let lastMtime = 0;
let cur = null;            // the last reading
let shown = null;          // what is on the overlay: { level, sentAt, until }
let fight = null;          // { openedAt, lastChangeAt, lowest }
let recent = [];           // the last changes, kept for the half minute before a fight
let testing = null;        // the timers of a test that is running

// ---------- the reading ----------

/**
 * What this takes from a status file: when it was written, the two flag fields, health and oxygen. Nothing else is
 * touched, the credit balance least of all.
 */
export function normalizeFootStatus(d, mtime = null) {
  if (!d || typeof d !== 'object') return null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const health = num(d.Health);
  const flags2 = num(d.Flags2) ?? 0;
  return {
    at: typeof d.timestamp === 'string' ? d.timestamp : null, mtime,
    flags: num(d.Flags) ?? 0, flags2,
    health: health == null ? null : Math.max(0, Math.min(1, health)),
    oxygen: num(d.Oxygen),
    onFoot: (flags2 & F2.OnFoot) !== 0,
    // Watched: on foot, and not somewhere nobody shoots (a concourse, a hangar).
    watched: (flags2 & F2.OnFoot) !== 0 && (flags2 & (F2.OnFootSocialSpace | F2.OnFootInHangar)) === 0,
    lowHealth: (flags2 & F2.LowHealth) !== 0,
  };
}

function readStatus() {
  if (statusReader) return statusReader();
  if (!JOURNAL_DIR) return null;
  const file = path.join(JOURNAL_DIR, 'Status.json');
  let mt;
  try { mt = fs.statSync(file).mtimeMs; } catch { return null; }
  if (mt <= lastMtime) return null;
  let d;
  try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } // caught mid-write: the next look reads it
  lastMtime = mt;
  return normalizeFootStatus(d, mt);
}

/** Which warning a reading calls for: 'critical', 'low', 'damage', or null at full health. */
export function levelFor(s) {
  if (!s) return null;
  if (s.lowHealth) return 'critical';
  if (s.health == null) return null;
  if (s.health <= LEVELS.critical) return 'critical';
  if (s.health <= LEVELS.low) return 'low';
  return s.health < 1 ? 'damage' : null;
}

// ---------- the words ----------

/** The medkit key as the commander typed it: a few plain characters, in capitals. H when none is given. */
export function cleanKey(raw) {
  const k = String(raw == null ? '' : raw).replace(/[^\x21-\x7e ]/g, '').trim().slice(0, 12).toUpperCase();
  return k || 'H';
}

/**
 * The two lines of a warning. `medkits` is how many are held: 0 says so, and null (the backpack has not been read)
 * gives the key with no count.
 */
export function warningFor(level, health, medkits, key) {
  const pct = health == null ? null : Math.round(health * 100);
  const none = medkits === 0;
  const held = medkits == null || none ? null : `${medkits} MEDKIT${medkits === 1 ? '' : 'S'} HELD`;
  if (level === 'critical') {
    // The game's own low-health flag can say critical with no figure beside it: then no figure is shown.
    return {
      main: none ? 'CRITICAL' : `CRITICAL: HIT ${key} NOW`,
      hint: [pct == null ? null : `HEALTH ${pct}%`, none ? 'NO MEDKITS' : held].filter(Boolean).join(' - '),
      color: WHITE, box: true,
    };
  }
  if (level === 'low') {
    return { main: none ? `HEALTH ${pct}%` : `HEALTH ${pct}%: HIT ${key}`, hint: none ? 'NO MEDKITS' : held || '', color: RED, box: false };
  }
  return { main: `TAKING DAMAGE ${pct}%`, hint: none ? 'NO MEDKITS' : `${key}: MEDKIT${held ? ` - ${held}` : ''}`, color: AMBER, box: false };
}

// ---------- the overlay ----------

const send = (msg) => { if (typeof deps.sendOverlay === 'function') { try { deps.sendOverlay(msg); } catch { /* the overlay is optional */ } } };
const medkitsHeld = () => { try { return typeof deps.medkits === 'function' ? deps.medkits() : null; } catch { return null; } };

function show(level, health, now, seconds = SHOW_SECONDS[level]) {
  const w = warningFor(level, health, medkitsHeld(), cfg.key);
  const ttl = seconds;
  if (w.box) send({ id: IDS.box, shape: 'rect', x: PLACE.box.x, y: PLACE.box.y, w: PLACE.box.w, h: PLACE.box.h, fill: BOX_FILL, color: RED, ttl, quiet: true });
  else if (shown && shown.box) send({ id: IDS.box });
  send({ id: IDS.main, text: w.main, color: w.color, size: 'large', x: PLACE.x, y: PLACE.y, ttl, quiet: true });
  send({ id: IDS.hint, text: w.hint, color: w.color, size: 'large', x: PLACE.x, y: PLACE.y + PLACE.line, ttl, quiet: true });
  shown = { level, box: w.box, sentAt: now, until: now + ttl * 1000 };
}

function clearAll() {
  send({ id: IDS.main, text: '', x: PLACE.x, y: PLACE.y, ttl: 1, quiet: true });
  send({ id: IDS.hint, text: '', x: PLACE.x, y: PLACE.y + PLACE.line, ttl: 1, quiet: true });
  send({ id: IDS.box });
  shown = null;
}

// ---------- the fight log ----------

const say = (line) => { try { (deps.log || ((l) => console.log(l)))(line); } catch { /* best-effort */ } };
const stamp = (ms) => new Date(ms).toISOString().slice(11, 23);
const hex = (n) => `0x${(n >>> 0).toString(16).padStart(8, '0')}`;
const pctOf = (h) => (h == null ? 'none' : `${Math.round(h * 100)}%`);

/** The bits that differ between two readings of a flag field, by name: +Name set, -Name cleared. */
export function bitChanges(before, after, names) {
  const out = [];
  for (let i = 0; i < 32; i++) {
    const bit = 2 ** i;
    const was = Math.floor((before >>> 0) / bit) % 2;
    const is = Math.floor((after >>> 0) / bit) % 2;
    if (was !== is) out.push(`${is ? '+' : '-'}${names[i] || `bit${i}`}`);
  }
  return out;
}

function lineOf(e) {
  const parts = [`[FootHealth] ${stamp(e.t)}`];
  parts.push(e.was !== e.health ? `health ${pctOf(e.health)} (was ${pctOf(e.was)})` : `health ${pctOf(e.health)}`);
  if (e.f2.length) parts.push(`flags2 ${e.f2.join(' ')}`);
  if (e.f1.length) parts.push(`flags ${e.f1.join(' ')}`);
  parts.push(`[flags ${hex(e.flags)} flags2 ${hex(e.flags2)}${e.oxygen == null ? '' : ` oxygen ${Math.round(e.oxygen * 100)}%`}]`);
  if (e.at) parts.push(`file ${e.at.slice(11, 19)}`);
  if (e.mtime) parts.push(`written ${stamp(e.mtime)}`);
  return parts.join('  ');
}

/** A new reading against the one before it: kept for a fight's lead-in, printed while a fight is on. */
function note(prev, s, now) {
  if (!prev || !(prev.onFoot || s.onFoot)) return;
  const healthMoved = prev.health !== s.health;
  const f1 = bitChanges(prev.flags, s.flags, FLAG_NAMES);
  const f2 = bitChanges(prev.flags2, s.flags2, FLAG2_NAMES);
  if (!healthMoved && !f1.length && !f2.length) return;
  const e = { t: now, health: s.health, was: prev.health, f1, f2, flags: s.flags, flags2: s.flags2, oxygen: s.oxygen, at: s.at, mtime: s.mtime };
  const fell = s.watched && prev.health != null && s.health != null && s.health < prev.health - FELL;
  if (!fight && fell) {
    fight = { openedAt: now, lastChangeAt: now, lowest: s.health };
    say(`[FootHealth] a fight has opened. What changed in the ${PRE_ROLL_MS / 1000} s before the first hit:`);
    for (const old of recent.filter((x) => now - x.t <= PRE_ROLL_MS)) say(lineOf(old));
    say('[FootHealth] from the first hit:');
  }
  recent.push(e);
  recent = recent.filter((x) => now - x.t <= PRE_ROLL_MS).slice(-PRE_ROLL_MAX);
  if (!fight) return;
  if (healthMoved) { fight.lastChangeAt = now; if (s.health != null) fight.lowest = Math.min(fight.lowest, s.health); }
  say(lineOf(e));
}

function closeFight(now) {
  if (!fight || now - fight.lastChangeAt < FIGHT_QUIET_MS) return;
  say(`[FootHealth] the fight is over: health went as low as ${pctOf(fight.lowest)}, and has not changed for ${FIGHT_QUIET_MS / 1000} s.`);
  fight = null;
}

// ---------- one look ----------

const active = (s) => cfg.enabled && cfg.overlay && !!s && s.watched;

function onReading(s, now) {
  const prev = cur;
  cur = s;
  note(prev, s, now);
  if (testing) return;
  if (!active(s)) { if (shown) clearAll(); return; }
  const level = levelFor(s);
  const fell = !!prev && prev.watched && prev.health != null && s.health != null && s.health < prev.health - FELL;
  if (level === 'critical') {
    if (!shown || shown.level !== 'critical' || fell) show('critical', s.health, now);
    return;
  }
  if (shown && shown.level === 'critical') clearAll();   // healed out of it
  if (fell && level) show(level, s.health, now);
  else if (!level && shown) clearAll();                  // back to full health
}

/** One look at the status file, and whatever is due on the overlay. Exported so tests can drive it. */
export function tickFootHealth() {
  ticks += 1;
  const now = clock();
  if ((cur && cur.onFoot) || ticks % IDLE_EVERY === 0) {
    const s = readStatus();
    if (s) onReading(s, now);
  }
  closeFight(now);
  if (testing) return;
  if (!active(cur)) { if (shown) clearAll(); return; }
  // The critical warning is held: it goes up whenever it is true, and is sent again each second for as long as it is.
  if (levelFor(cur) === 'critical') {
    if (!shown || shown.level !== 'critical' || now - shown.sentAt >= RENEW_MS) show('critical', cur.health, now);
    return;
  }
  if (shown && now >= shown.until) shown = null;   // the other two go by themselves
}

// ---------- the test, the settings, the start ----------

/**
 * Show the three warnings one after another, wherever the commander is, so their size and place can be judged while
 * standing safe. Returns how long it runs.
 */
export function runFootHealthTest() {
  stopTest();
  const steps = [['damage', 0.9], ['low', 0.55], ['critical', 0.3]];
  const timers = steps.map(([level, health], i) => setTimeout(() => show(level, health, clock(), TEST_STEP_MS / 1000), i * TEST_STEP_MS));
  timers.push(setTimeout(() => { testing = null; clearAll(); }, steps.length * TEST_STEP_MS));
  for (const t of timers) if (t.unref) t.unref();
  testing = { timers };
  return { steps: steps.length, seconds: (steps.length * TEST_STEP_MS) / 1000 };
}
function stopTest() {
  if (!testing) return;
  for (const t of testing.timers) clearTimeout(t);
  testing = null;
}

/** The app's settings, as they stand: whether the warnings are on, whether the overlay is, and the medkit key. */
export function setFootHealthSettings(settings) {
  const s = settings || {};
  cfg = { enabled: s.footHealthWarnings !== false, overlay: s.overlayEnabled !== false, key: cleanKey(s.medkitKey) };
  return { ...cfg };
}

/**
 * Start watching. `given`: sendOverlay(message); medkits(), how many the backpack holds or null when it is not
 * known; log(line), where the fight log goes (the exe's window when left out); timer false for no timer of its own.
 */
export function initFootHealth(journalDir, given = {}) {
  JOURNAL_DIR = journalDir || null;
  deps = { sendOverlay: given.sendOverlay || null, medkits: given.medkits || null, log: given.log || null };
  stopTest();
  ticks = 0; lastMtime = 0; cur = null; shown = null; fight = null; recent = [];
  if (timer) { clearInterval(timer); timer = null; }
  if (JOURNAL_DIR && given.timer !== false) {
    timer = setInterval(() => { try { tickFootHealth(); } catch (e) { console.error('[FootHealth] tick:', e && e.message); } }, TICK_MS);
    if (timer.unref) timer.unref();
  }
  return { watching: !!timer };
}

export function stopFootHealth() {
  stopTest();
  if (timer) { clearInterval(timer); timer = null; }
}

/** For tests: a scripted status file (a function returning the next reading, or null for none), and the clock. */
export function _setFootStatusReader(fn) { statusReader = fn; }
export function _setFootClock(fn) { clock = fn || (() => Date.now()); }
/** What is on the overlay now, and whether a fight is being logged. */
export function footHealthState() { return { shown: shown ? { ...shown } : null, fight: fight ? { ...fight } : null, settings: { ...cfg }, onFoot: !!(cur && cur.onFoot) }; }
