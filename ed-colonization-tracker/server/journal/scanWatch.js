/**
 * Cargo scans and spicy cargo (1.94.0).
 *
 * What the journal can and cannot say, which shapes everything below:
 *   - The `Scanned` event is written at the END of a successful scan. Frontier's Journal Manual (v32, §13.40):
 *     "the 'Scan Detected' indication is at the start of the scan, this is written at the end of a successful
 *     scan". So `Scanned` itself is always too late to react to.
 *   - Status.json has no documented "being scanned" flag. Law & Disorder (4.5) may have added one; nobody has
 *     published it. The probe at the bottom logs every undocumented Flags2 bit that changes, and lists the ones that
 *     changed in the minute before each `Scanned`, so the commander's own terminal can settle it.
 *   - What CAN warn in time: the moments a scan tends to start. Docking requests and entering a station's no-fire
 *     zone (where 4.5's manifest scans have been reported), and NPC lines that announce a scan (`..._OnStartScanCargo`
 *     and other `$...Scan...` identifiers). These fire only while the hold carries something spicy.
 *
 * "Spicy" is only what the journal shows, never a guess about local law:
 *   - stolen: the cargo file's `Stolen` count on an item;
 *   - smuggling mission cargo: an item carrying the MissionID of a mission whose name says Smuggle;
 *   - sold as illegal before: a `MarketSell` with `IllegalGoods: true` for the same commodity. In the system where that
 *     happened it is a strong sign; elsewhere it is only a hint, because legality depends on the system's faction.
 *
 * Live scans are appended to scan-log.jsonl beside the app with the hold as it was. Past scans are rebuilt from the
 * journals at every start, with the place but without the hold (the journal does not keep the hold at that moment).
 */

import fs from 'node:fs';
import path from 'node:path';

const X_LEFT = 40;
// Shares the slot of the mining prospect line (Y_PROSPECT 320): a mining run and a station approach do not overlap,
// and every slot nearer the top is taken by the dock welcome and the NPC threat line, which fire at the same moments.
const Y_SCAN_RISK = 320;
const RED = '#f87171';
const AMBER = '#fbbf24';
const TRIGGER_HOLD_MS = 90_000; // one approach warning per kind of trigger per 90s
const SCAN_TEXT_HOLD_MS = 20_000; // an NPC announcing a scan is worth repeating sooner
const LOG_CAP = 200;
const LOG_FILE = 'scan-log.jsonl';
const PROBE_WINDOW_MS = 60_000;
const PROBE_LOG_PER_BIT = 3;
// Flags2 bits 0-19 are documented; 20 and 21 were found by this app (Supercruise Overcharge / Assist, copilotStatus.js).
const KNOWN_FLAGS2 = (1 << 22) - 1;

// ===== Pure helpers =====

/** The game's bare commodity symbol: "$Gold_Name;" / "gold" → "gold". */
export function itemSymbol(name) {
  return String(name || '').toLowerCase().replace(/^\$/, '').replace(/_name;?$/, '').replace(/;$/, '');
}

/** Items of a Cargo event or Cargo.json (ship only), or null when it holds no inventory. */
export function cargoFromEvent(data) {
  if (!data || (data.Vessel && data.Vessel !== 'Ship') || !Array.isArray(data.Inventory)) return null;
  return data.Inventory.map((it) => ({
    symbol: itemSymbol(it.Name),
    name: it.Name_Localised || prettyName(it.Name),
    count: Number(it.Count) || 0,
    stolen: Number(it.Stolen) || 0,
    missionId: it.MissionID != null ? Number(it.MissionID) : null,
  })).filter((it) => it.count > 0);
}

function prettyName(name) {
  const s = itemSymbol(name);
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Unknown';
}

/** An NPC line that announces a scan: "$Pirate_OnStartScanCargo07;", a police "$...Scan...;" identifier. */
export function isScanText(ev) {
  if (!ev || ev.Channel !== 'npc') return false;
  const msg = String(ev.Message || '');
  return /^\$/.test(msg) && /scan/i.test(msg);
}

/** Entering a station's no-fire zone: "$STATION_NoFireZone_entered;". */
export function isNoFireZoneEntry(ev) {
  return !!ev && ev.Channel === 'npc' && /NoFireZone_entered/i.test(String(ev.Message || ''));
}

/**
 * Which items in the hold are spicy, and why. `know` = { illegal: {symbol: [{system, station}]}, smuggle: Set },
 * `here` = { system }. Returns { risky, strong, items: [{name, count, stolen, reasons, strong}], summary }.
 */
export function assessCargo(items, know, here) {
  const out = [];
  for (const it of items || []) {
    const reasons = [];
    let strong = false;
    if (it.stolen > 0) { reasons.push(it.stolen >= it.count ? 'stolen' : `${it.stolen} t stolen`); strong = true; }
    if (it.missionId != null && know.smuggle && know.smuggle.has(it.missionId)) { reasons.push('smuggling mission'); strong = true; }
    const seen = (know.illegal && know.illegal[it.symbol]) || [];
    if (seen.length) {
      const sameSystem = here && here.system ? seen.find((s) => s.system && s.system.toLowerCase() === here.system.toLowerCase()) : null;
      if (sameSystem) { reasons.push('sold as illegal in this system before'); strong = true; }
      else {
        const last = seen[seen.length - 1];
        reasons.push(`sold as illegal at ${last.station || 'a station'}${last.system ? ` (${last.system})` : ''}`);
      }
    }
    if (reasons.length) out.push({ name: it.name, count: it.count, stolen: it.stolen, reasons, strong });
  }
  out.sort((a, b) => (b.strong - a.strong) || (b.count - a.count));
  return { risky: out.length > 0, strong: out.some((x) => x.strong), items: out, summary: summarise(out) };
}

/** "12 t Gold (stolen), 4 t Narcotics (smuggling mission) +1 more" */
export function summarise(items, max = 2) {
  if (!items || !items.length) return '';
  const parts = items.slice(0, max).map((x) => `${x.count} t ${x.name} (${x.reasons[0]})`);
  return parts.join(', ') + (items.length > max ? ` +${items.length - max} more` : '');
}

// ===== The log: a state machine fed one journal event at a time =====

export function createScanWatch() {
  const s = {
    cargo: null, // items, or null until the hold is known
    illegal: {}, // symbol → [{marketId, station, system, at}]
    missions: new Map(), // MissionID → name
    smuggle: new Set(),
    place: { system: null, station: null, marketId: null, body: null },
    stations: new Map(), // MarketID → {station, system}
    approach: null, // { station, at } from the last DockingRequested
    scans: [],
  };
  let effects = [];
  const held = new Map(); // trigger kind → last fired ms

  const know = () => ({ illegal: s.illegal, smuggle: s.smuggle });
  const assess = () => (s.cargo ? assessCargo(s.cargo, know(), s.place) : { risky: false, strong: false, items: [], summary: '' });

  function warn(kind, extra, live, nowMs) {
    if (!live || !s.cargo) return;
    const a = assess();
    if (!a.risky) return;
    const hold = kind === 'scan_text' ? SCAN_TEXT_HOLD_MS : TRIGGER_HOLD_MS;
    if (held.has(kind) && nowMs - held.get(kind) < hold) return;
    held.set(kind, nowMs);
    effects.push({ warn: { kind, ...extra, assessment: a, system: s.place.system } });
  }

  function feed(ev, live = true, nowMs = Date.now()) {
    if (!ev || !ev.event) return;
    switch (ev.event) {
      case 'Location':
      case 'FSDJump':
      case 'CarrierJump':
        if (ev.event !== 'Location' || ev.StarSystem) s.place.system = ev.StarSystem || s.place.system;
        s.place.body = ev.Body || null;
        if (ev.event === 'Location' && ev.Docked) {
          s.place.station = ev.StationName || null; s.place.marketId = ev.MarketID ?? null;
        } else if (ev.event !== 'CarrierJump') { s.place.station = null; s.place.marketId = null; }
        s.approach = null;
        break;
      case 'SupercruiseExit':
        s.place.body = ev.Body || null;
        if (ev.StarSystem) s.place.system = ev.StarSystem;
        break;
      case 'Docked':
        s.place.station = ev.StationName || null;
        s.place.marketId = ev.MarketID ?? null;
        if (ev.StarSystem) s.place.system = ev.StarSystem;
        if (ev.MarketID != null) s.stations.set(Number(ev.MarketID), { station: ev.StationName || null, system: ev.StarSystem || s.place.system });
        s.approach = null;
        break;
      case 'Undocked':
        s.place.station = null; s.place.marketId = null;
        break;
      case 'DockingRequested':
        s.approach = { station: ev.StationName || null, at: ev.timestamp };
        warn('approach', { station: ev.StationName || null }, live, nowMs);
        break;
      case 'ReceiveText':
        if (isNoFireZoneEntry(ev)) warn('nfz', { station: s.approach && s.approach.station }, live, nowMs);
        else if (isScanText(ev)) warn('scan_text', { from: ev.From_Localised || ev.From || null, message: ev.Message_Localised || ev.Message }, live, nowMs);
        break;
      case 'Cargo': {
        const items = cargoFromEvent(ev);
        if (items) { s.cargo = items; if (live) effects.push({ cargoChanged: true }); }
        else if (ev.Vessel !== 'SRV' && live) effects.push({ readCargoFile: true });
        break;
      }
      case 'MarketSell':
        if (ev.IllegalGoods) {
          const sym = itemSymbol(ev.Type);
          const st = (ev.MarketID != null && s.stations.get(Number(ev.MarketID))) || { station: s.place.station, system: s.place.system };
          const list = (s.illegal[sym] = (s.illegal[sym] || []).filter((x) => x.marketId !== ev.MarketID));
          list.push({ marketId: ev.MarketID ?? null, station: st.station || null, system: st.system || null, at: ev.timestamp });
          if (list.length > 5) list.shift();
        }
        break;
      case 'Missions':
        if (Array.isArray(ev.Active)) {
          s.missions = new Map(); s.smuggle = new Set();
          for (const m of ev.Active) addMission(m.MissionID, m.Name);
        }
        break;
      case 'MissionAccepted':
        addMission(ev.MissionID, ev.Name);
        break;
      case 'MissionCompleted':
      case 'MissionFailed':
      case 'MissionAbandoned':
        s.missions.delete(Number(ev.MissionID)); s.smuggle.delete(Number(ev.MissionID));
        break;
      case 'Scanned': {
        const rec = {
          at: ev.timestamp,
          scanType: ev.ScanType || 'Unknown',
          system: s.place.system,
          station: s.place.station || (s.approach && s.approach.station) || null,
          body: s.place.body,
          approaching: !s.place.station && !!s.approach,
          cargoKnown: live && !!s.cargo,
        };
        if (rec.cargoKnown) {
          const a = assess();
          rec.risky = a.risky; rec.strong = a.strong; rec.items = a.items; rec.summary = a.summary;
          rec.tonnes = s.cargo.reduce((n, it) => n + it.count, 0);
        }
        addScan(rec);
        if (live) effects.push({ scanned: rec });
        break;
      }
      default: break;
    }
  }

  function addMission(id, name) {
    if (id == null) return;
    s.missions.set(Number(id), String(name || ''));
    if (/smuggl/i.test(String(name || ''))) s.smuggle.add(Number(id));
  }

  function addScan(rec) {
    const key = `${rec.at}|${rec.scanType}`;
    const i = s.scans.findIndex((x) => `${x.at}|${x.scanType}` === key);
    if (i >= 0) { if (rec.cargoKnown || !s.scans[i].cargoKnown) s.scans[i] = { ...s.scans[i], ...rec }; }
    else s.scans.push(rec);
    s.scans.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    if (s.scans.length > LOG_CAP) s.scans.splice(0, s.scans.length - LOG_CAP);
  }

  return {
    state: s,
    feed,
    setCargo(items) { s.cargo = items; },
    addScan,
    assess,
    takeEffects() { const e = effects; effects = []; return e; },
  };
}

// ===== Module state: the journal folder, the log file and the hooks =====

let APP_DIR = null;
let JOURNAL_DIR = null;
let hooks = { broadcastEvent: null, sendOverlay: null };
let log = createScanWatch();
let lastStateKey = null;
const probe = { last2: null, changes: [], logged: new Map() };

export function initScanWatch(appDir, journalDir, given = {}) {
  APP_DIR = appDir; JOURNAL_DIR = journalDir;
  hooks = { broadcastEvent: given.broadcastEvent || null, sendOverlay: given.sendOverlay || null };
  log = createScanWatch();
  lastStateKey = null;
  refreshCargo();
  for (const rec of readLogFile()) log.addScan(rec);
  return { cargoKnown: !!log.state.cargo, scans: log.state.scans.length };
}

function readLogFile() {
  if (!APP_DIR) return [];
  let text = '';
  try { text = fs.readFileSync(path.join(APP_DIR, LOG_FILE), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r && r.at) out.push(r); } catch { /* skip a torn line */ }
  }
  return out;
}

function appendLogFile(rec) {
  if (!APP_DIR) return;
  try { fs.appendFileSync(path.join(APP_DIR, LOG_FILE), JSON.stringify(rec) + '\n'); } catch (e) { console.error('[ScanWatch] could not write the scan log:', e && e.message); }
}

/** Re-read Cargo.json (ship only). Leaves the hold as it was when the file cannot be read. */
export function refreshCargo() {
  if (!JOURNAL_DIR) return false;
  let data;
  try { data = JSON.parse(fs.readFileSync(path.join(JOURNAL_DIR, 'Cargo.json'), 'utf8')); } catch { return false; }
  const items = cargoFromEvent(data);
  if (!items) return false;
  log.setCargo(items);
  return true;
}

// Only these lines are parsed on the pass over every journal.
const WANTED = /"event":"(?:Location|FSDJump|CarrierJump|SupercruiseExit|Docked|Undocked|DockingRequested|MarketSell|Missions|MissionAccepted|MissionCompleted|MissionFailed|MissionAbandoned|Scanned)"/;

/** Rebuild illegal-goods sightings, active missions and past scans from the journals, oldest first. */
export function rebuildScanWatch(files) {
  const fresh = createScanWatch();
  const cargo = log.state.cargo;
  let lines = 0;
  for (const f of files || []) {
    let text = '';
    try { text = fs.readFileSync(f.fullPath, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      if (!WANTED.test(line)) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      fresh.feed(ev, false); lines += 1;
    }
  }
  for (const rec of readLogFile()) fresh.addScan(rec);
  if (cargo) fresh.setCargo(cargo);
  fresh.takeEffects();
  log = fresh;
  publishState(true);
  const st = log.state;
  return { files: (files || []).length, lines, scans: st.scans.length, illegal: Object.keys(st.illegal).length, smuggle: st.smuggle.size };
}

/** One batch of parsed journal events (processNewEvents). A boot catch-up batch updates what is known and warns of nothing. */
export function ingestScanWatchBatch(parsed, nowMs = Date.now()) {
  const events = parsed && Array.isArray(parsed.allEvents) ? parsed.allEvents : [];
  if (!events.length) return;
  const live = !parsed.catchUp;
  for (const ev of events) {
    // The hold before a trigger is judged: a Cargo event without inventory means Cargo.json just changed.
    if (live && (ev.event === 'DockingRequested' || ev.event === 'ReceiveText' || ev.event === 'Scanned')) refreshCargo();
    log.feed(ev, live, nowMs);
    for (const e of log.takeEffects()) {
      if (e.readCargoFile) refreshCargo();
      if (e.warn) showWarning(e.warn);
      if (e.scanned) showScanned(e.scanned, nowMs);
    }
  }
  if (live) publishState(false);
}

function overlay(msg) { try { if (hooks.sendOverlay) hooks.sendOverlay(msg); } catch { /* overlay is optional */ } }
function broadcast(ev) { try { if (hooks.broadcastEvent) hooks.broadcastEvent({ timestamp: new Date().toISOString(), ...ev }); } catch { /* ignore */ } }

const TRIGGER_TEXT = {
  approach: 'docking request: scans can start on the approach',
  nfz: 'entering the no-fire zone: scans can start here',
  scan_text: 'an NPC is announcing a scan',
};

function showWarning(w) {
  const a = w.assessment;
  const head = w.kind === 'scan_text' ? '\u{1F6A8} SCAN STARTING?' : '⚠ SPICY CARGO ABOARD';
  overlay({ id: 'edcolony_scan_risk', text: `${head} ${a.summary}`, color: w.kind === 'scan_text' || a.strong ? RED : AMBER, x: X_LEFT, y: Y_SCAN_RISK, ttl: 15 });
  broadcast({
    type: 'scan_risk', phase: w.kind, strong: a.strong, items: a.items, summary: a.summary,
    trigger: TRIGGER_TEXT[w.kind], station: w.station || null, system: w.system || null,
    from: w.from || null, message: w.message || null,
  });
}

function showScanned(rec, nowMs) {
  rec.probe = probeWindow(Date.parse(rec.at) || nowMs);
  appendLogFile(rec);
  const where = rec.station || rec.body || rec.system || 'unknown place';
  console.log(`[ScanProbe] Scanned ${rec.scanType} at ${rec.at} (${where}); undocumented status bits changed in the minute before: ${rec.probe.length ? rec.probe.map((p) => `Flags2 bit ${p.bit} ${p.on ? 'on' : 'off'} at ${p.at}`).join(', ') : 'none'}`);
  if (rec.risky && rec.scanType === 'Cargo') {
    overlay({ id: 'edcolony_scan_risk', text: `\u{1F6A8} CARGO SCANNED with ${rec.summary}`, color: RED, x: X_LEFT, y: Y_SCAN_RISK, ttl: 15 });
    broadcast({ type: 'scan_risk', phase: 'scanned', strong: rec.strong, items: rec.items, summary: rec.summary, scanType: rec.scanType, station: rec.station, system: rec.system });
  } else {
    broadcast({ type: 'scan_logged', scanType: rec.scanType, station: rec.station, system: rec.system, risky: !!rec.risky, summary: rec.summary || '', cargoKnown: rec.cargoKnown });
  }
}

/** The persistent "spicy cargo aboard" state for the 2nd Screen. Broadcast only when it changes. */
function publishState(force) {
  const a = log.assess();
  const key = JSON.stringify([a.risky, a.strong, a.summary]);
  if (!force && key === lastStateKey) return;
  lastStateKey = key;
  broadcast({ type: 'scan_watch_state', risky: a.risky, strong: a.strong, items: a.items, summary: a.summary, cargoKnown: !!log.state.cargo });
}

export function scanWatchSnapshot() {
  const a = log.assess();
  return {
    cargoKnown: !!log.state.cargo,
    risky: a.risky, strong: a.strong, items: a.items, summary: a.summary,
    illegalKnown: Object.keys(log.state.illegal).length,
    scans: log.state.scans.slice(-30).reverse(),
    probe: probe.changes.slice(-20).reverse(),
  };
}

// ===== Status.json probe: is there a "being scanned" bit? =====

/** Called from the Status.json poll with the two flag fields. Records undocumented Flags2 bits as they change. */
export function noteStatusFlags(flags, flags2, nowMs = Date.now()) {
  const f2 = Number(flags2) || 0;
  if (probe.last2 === null) { probe.last2 = f2; return; }
  const changed = (f2 ^ probe.last2) & ~KNOWN_FLAGS2;
  probe.last2 = f2;
  if (!changed) return;
  for (let bit = 22; bit < 32; bit++) {
    if (!(changed & (1 << bit))) continue;
    const on = (f2 & (1 << bit)) !== 0;
    const at = new Date(nowMs).toISOString();
    probe.changes.push({ bit, on, at, ms: nowMs });
    if (probe.changes.length > 100) probe.changes.shift();
    const n = (probe.logged.get(bit) || 0) + 1;
    probe.logged.set(bit, n);
    if (n <= PROBE_LOG_PER_BIT) console.log(`[ScanProbe] undocumented Flags2 bit ${bit} ${on ? 'on' : 'off'} at ${at}${n === PROBE_LOG_PER_BIT ? ' (further changes of this bit are kept but not printed)' : ''}`);
  }
}

function probeWindow(atMs) {
  return probe.changes.filter((c) => c.ms <= atMs + 2000 && c.ms >= atMs - PROBE_WINDOW_MS).map(({ bit, on, at }) => ({ bit, on, at }));
}

/** Tests only. */
export function _resetScanWatchForTest() {
  APP_DIR = null; JOURNAL_DIR = null; hooks = { broadcastEvent: null, sendOverlay: null };
  log = createScanWatch(); lastStateKey = null;
  probe.last2 = null; probe.changes = []; probe.logged = new Map();
}
