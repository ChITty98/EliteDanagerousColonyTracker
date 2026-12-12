// server/lepus/journalFeed.js
//
// The game's journal, read for a real run (1.69.0). The host hands over raw journal lines as it reads them, live and
// when it catches up on what was written while it was closed; this turns them into the inputs the engine already
// takes from the simulation panel (a dock, play time, a daily tick, an on-foot mission) and the few only a real run
// has (leaving the station, getting out there, an on-foot mission taken or fallen through, something bought on foot).
//
// What it reads, and from which lines (field shapes checked against the commander's own journals, 2026-11-17):
//   play time      the gap between one line's timestamp and the next, while a game is loaded (LoadGame to Shutdown or
//                  the main menu). A quiet stretch counts for two minutes at most.
//   docks          Docked, and Location with Docked true when it is a station the journal did not already have the
//                  commander at. A fleet carrier's "faction" is not one.
//   leaving        Undocked. A jump, or a Location that is not docked and not on foot, means the same.
//   on foot        Disembark with no SRV while docked (a planetary port's concourse says only "on a planet", so the
//                  station is the dock's); Embark ends it.
//   standing       MyReputation in the faction list of Location, FSDJump and CarrierJump: the game's own rating.
//   on-foot work   MissionAccepted, MissionCompleted, MissionFailed and MissionAbandoned whose Name starts
//                  Mission_OnFoot. A completion names its faction; one that does not is read from its FactionEffects.
//   errands        BuyMicroResources (Pioneer Supplies), SellMicroResources and TradeMicroResources (the bar), each
//                  with the station's MarketID. The two bar lines are from the journal manual: unseen so far.
//
// The commander's name is read (1.73.0, the commander's call), to say whose run it is. A fingerprint of the account
// id still tells one commander's sessions from another's: another commander's sessions are read past, and their name
// is never kept. What it never reads: the credit balance, anyone the game shows on screen.

import { createHash } from 'node:crypto';
import * as R from './rules.js';
import { lc, say } from './core.js';
import { applyInput } from './engine.js';

const ON_FOOT = /^Mission_OnFoot/i;
const HOUR = 3600 * 1000;
// Lines the game only writes with a commander in the game: seeing one means a game is loaded, whatever was missed.
const IN_GAME = new Set(['Docked', 'Undocked', 'Location', 'FSDJump', 'CarrierJump', 'SupercruiseEntry', 'SupercruiseExit', 'Touchdown', 'Liftoff', 'Disembark', 'Embark']);

const ms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };
const fingerprint = (fid) => (fid ? createHash('sha256').update(String(fid)).digest('hex').slice(0, 12) : null);

/** A commander's name as the journal gives it, trimmed, or null. */
const nameOf = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : null);

/** The game's own word for a reputation figure. */
export const standingOf = (rep) => (rep >= R.JOURNAL.alliedAt ? 'Allied' : rep >= 35 ? 'Friendly' : rep >= 4 ? 'Cordial' : rep > -4 ? 'Neutral' : rep > -35 ? 'Unfriendly' : 'Hostile');

/** Where the journal has a commander: the last line read, whether a game is loaded, where they are docked, their standings. */
export function newTrack(at = null) {
  return { at, inGame: false, who: null, name: null, docked: null, onFoot: false, rep: {}, systems: {}, ports: {} };
}

const sameDock = (docked, ev) => !!docked && (docked.marketId != null && ev.MarketID != null
  ? String(docked.marketId) === String(ev.MarketID)
  : lc(docked.station) === lc(ev.StationName_Localised || ev.StationName));

function noteFactions(t, ev) {
  if (!Array.isArray(ev.Factions)) return;
  for (const f of ev.Factions) {
    if (!f || !f.Name || typeof f.MyReputation !== 'number') continue;
    t.rep[lc(f.Name)] = { name: String(f.Name), rep: f.MyReputation, at: ev.timestamp };
  }
  const keys = Object.keys(t.rep);
  if (keys.length > R.JOURNAL.factionsKept) {
    keys.sort((a, b) => (ms(t.rep[b].at) || 0) - (ms(t.rep[a].at) || 0));
    for (const k of keys.slice(R.JOURNAL.factionsKept)) delete t.rep[k];
  }
}

const keepLatest = (map, cap) => {
  const keys = Object.keys(map);
  if (keys.length <= cap) return;
  keys.sort((a, b) => (ms(map[b].at) || 0) - (ms(map[a].at) || 0));
  for (const k of keys.slice(cap)) delete map[k];
};

/**
 * The factions a system's line names (1.80.0), kept by system, the latest reading of each, so a completed job can be
 * told to be a rival's: it raised another faction where the aligned faction is. A run keeps only the systems where its
 * aligned faction is; the start's list keeps them all. Returns the reading, for a run's engine, where the aligned
 * faction is.
 */
function noteSystem(t, ev, lead) {
  if (ev.SystemAddress == null || !Array.isArray(ev.Factions)) return null;
  const addr = String(ev.SystemAddress);
  const named = ev.Factions.filter((f) => f && f.Name);
  const names = named.map((f) => String(f.Name));
  if (lead && !names.some((n) => lc(n) === lc(lead))) return null;
  if (!t.systems) t.systems = {};
  t.systems[addr] = { name: String(ev.StarSystem || ''), factions: names, at: ev.timestamp };
  keepLatest(t.systems, R.JOURNAL.systemsKept);
  if (!lead) return null;
  return {
    type: 'reading', systemAddress: addr, system: String(ev.StarSystem || ''),
    factions: named.map((f) => ({ name: String(f.Name), influence: typeof f.Influence === 'number' ? f.Influence : null })),
    conflicts: (Array.isArray(ev.Conflicts) ? ev.Conflicts : []).map((c) => ({
      a: c && c.Faction1 ? String(c.Faction1.Name || '') : '', b: c && c.Faction2 ? String(c.Faction2.Name || '') : '', status: String((c && c.Status) || ''),
    })),
  };
}

/** A port docked at, and who ran it then (1.80.0): for the start's list of where Bay 42a could be. */
function notePort(t, d) {
  if (!t.ports) t.ports = {};
  t.ports[d.marketId != null ? String(d.marketId) : lc(d.station)] = { station: d.station, type: d.type, system: d.system, faction: d.faction, concourse: d.concourse, at: d.at };
  keepLatest(t.ports, R.JOURNAL.portsKept);
}

/**
 * Whom a completed on-foot job raised (1.80.0): another faction than the aligned one, in a system where the journal last
 * saw the aligned faction. That makes it a rival's job.
 */
function rivalOf(t, ev, lead) {
  if (!lead || !t.systems) return null;
  for (const fe of Array.isArray(ev.FactionEffects) ? ev.FactionEffects : []) {
    if (!fe || !fe.Faction || lc(fe.Faction) === lc(lead)) continue;
    for (const inf of Array.isArray(fe.Influence) ? fe.Influence : []) {
      const up = !!inf && (/^\++$/.test(String(inf.Influence || '')) || /^Up/.test(String(inf.Trend || '')));
      if (!up || inf.SystemAddress == null) continue;
      const sys = t.systems[String(inf.SystemAddress)];
      if (sys && sys.factions.some((n) => lc(n) === lc(lead))) return String(fe.Faction);
    }
  }
  return null;
}

/** A completed on-foot job as the engine takes it: for the aligned faction, a rival of it, or anyone else; and who it was against, when the journal says. */
function onFootInput(t, ev, lead) {
  const base = { type: 'onfoot', missionId: String(ev.MissionID) };
  const against = ev.TargetFaction ? String(ev.TargetFaction) : null;
  if (forLead(ev, lead)) return { ...base, forLead: true, side: 'aligned', faction: lead || null, against };
  const rival = rivalOf(t, ev, lead);
  return { ...base, forLead: false, side: rival ? 'rival' : 'other', faction: rival || String(ev.Faction || '').trim() || null, against };
}

/** Is the commander Allied with this faction, by the last standing the journal showed. */
export const alliedWith = (t, faction) => {
  const f = faction ? t.rep[lc(faction)] : null;
  return !!f && f.rep >= R.JOURNAL.alliedAt;
};

/** The engine's dock input for where a tracker has the commander docked. */
export const dockInput = (t, lead) => ({
  type: 'dock', station: t.docked.station, marketId: t.docked.marketId, faction: t.docked.faction, allied: alliedWith(t, lead),
  stationType: t.docked.type || null, concourse: t.docked.concourse ?? null, systemAddress: t.docked.systemAddress ?? null, system: t.docked.system ?? null,
});

/** Whether a completed on-foot mission was for the aligned faction. */
function forLead(ev, lead) {
  if (!lead) return false;
  const named = String(ev.Faction || '').trim();
  if (named) return lc(named) === lc(lead);
  // Some illegal on-foot work names no faction when it is taken. No completion of one had been seen when this was
  // written, so this reads who the job raised the commander's standing with, as the journal manual lays it out.
  return (Array.isArray(ev.FactionEffects) ? ev.FactionEffects : []).some((fe) => fe && lc(fe.Faction) === lc(lead)
    && (fe.ReputationTrend === 'UpGood' || /^\++$/.test(String(fe.Reputation || ''))));
}

/**
 * Advance a tracker by one journal line. Returns the play time the line adds, in seconds, and what it means for a
 * run, as engine inputs in order. `lead` is the run's aligned faction: without it the inputs that turn on it (Allied,
 * a mission being for the aligned faction) are not to be used, and a tracker kept only for where things stand ignores them.
 */
export function track(t, ev, { lead = '' } = {}) {
  const out = { seconds: 0, inputs: [] };
  const at = ms(ev && ev.timestamp);
  if (!ev || at == null) return out;
  const last = ms(t.at);
  if (last != null && at < last) return out;                    // older than what has been read: never twice
  if (t.inGame && last != null) out.seconds = Math.min(Math.round((at - last) / 1000), R.JOURNAL.quietGapSeconds);
  t.at = ev.timestamp;
  if (IN_GAME.has(ev.event)) t.inGame = true;

  const leave = () => {
    if (!t.docked) return;
    t.docked = null;
    t.onFoot = false;
    out.inputs.push({ type: 'undock' });
  };
  const arrive = () => {
    const station = String(ev.StationName_Localised || ev.StationName || '').trim();
    if (!station) return;
    const carrier = ev.StationType === 'FleetCarrier' || (ev.StationFaction && ev.StationFaction.Name === 'FleetCarrier');
    const faction = !carrier && ev.StationFaction && ev.StationFaction.Name ? String(ev.StationFaction.Name) : null;
    const services = Array.isArray(ev.StationServices) ? ev.StationServices : null;
    t.docked = {
      station, marketId: ev.MarketID ?? null, faction, type: ev.StationType || null, at: ev.timestamp,
      // 1.80.0: the system, and whether the port has a concourse (null when the line does not list its services).
      system: ev.StarSystem ? String(ev.StarSystem) : null, systemAddress: ev.SystemAddress != null ? String(ev.SystemAddress) : null,
      concourse: services ? services.includes(R.PORTS.concourse) : null,
    };
    if (!lead && faction) notePort(t, t.docked);
    t.onFoot = false;
    out.inputs.push(dockInput(t, lead));
  };
  const foot = (on) => {
    if (t.onFoot === on) return;
    t.onFoot = on;
    out.inputs.push({ type: 'foot', on });
  };
  const reading = () => {
    const r = noteSystem(t, ev, lead);
    if (r) out.inputs.push(r);
  };

  switch (ev.event) {
    case 'Fileheader': t.inGame = false; break;
    case 'Commander': if (ev.FID) Object.assign(t, { who: fingerprint(ev.FID), name: nameOf(ev.Name) }); break;
    case 'LoadGame': t.inGame = true; if (ev.FID) Object.assign(t, { who: fingerprint(ev.FID), name: nameOf(ev.Commander) }); break;
    case 'Shutdown': t.inGame = false; break;
    case 'Music': if (ev.MusicTrack === 'MainMenu') t.inGame = false; break;
    case 'Docked':
      // The same dock read twice (the host replays its last batch after a crash) is one dock.
      if (!(t.docked && t.docked.at === ev.timestamp && sameDock(t.docked, ev))) arrive();
      break;
    case 'Undocked': leave(); break;
    case 'Location':
      noteFactions(t, ev);
      reading();
      if (ev.Docked === true) { if (!sameDock(t.docked, ev)) arrive(); } // loaded where the journal already had them: the same dock
      else if (ev.OnFoot === true) { if (t.docked) foot(true); }         // loaded on foot: the line names no station, so the dock stands
      else leave();
      break;
    case 'FSDJump': noteFactions(t, ev); leave(); reading(); break;
    case 'CarrierJump': noteFactions(t, ev); reading(); break;            // riding a carrier: still docked on it
    case 'Disembark': if (ev.SRV !== true && t.docked) foot(true); break;
    case 'Embark': foot(false); break;
    case 'Died': foot(false); break;
    case 'MissionAccepted':
      if (ON_FOOT.test(String(ev.Name || '')) && ev.MissionID != null) out.inputs.push({ type: 'accepted', missionId: String(ev.MissionID), faction: String(ev.Faction || '').trim() });
      break;
    case 'MissionCompleted':
      if (ON_FOOT.test(String(ev.Name || '')) && ev.MissionID != null) out.inputs.push(onFootInput(t, ev, lead));
      break;
    case 'MissionFailed':
    case 'MissionAbandoned':
      if (ON_FOOT.test(String(ev.Name || '')) && ev.MissionID != null) out.inputs.push({ type: 'ended', missionId: String(ev.MissionID) });
      break;
    case 'BuyMicroResources': out.inputs.push({ type: 'bought', marketId: ev.MarketID ?? null }); break;
    case 'SellMicroResources':
    case 'TradeMicroResources': out.inputs.push({ type: 'bartered', marketId: ev.MarketID ?? null }); break;
    default: break;
  }
  return out;
}

/** Fold what one tracker learned into another: the later reading of each standing, and the later position. */
export function mergeTrack(into, from) {
  for (const [key, v] of Object.entries(from.rep)) {
    const cur = into.rep[key];
    if (!cur || (ms(v.at) || 0) >= (ms(cur.at) || 0)) into.rep[key] = v;
  }
  // The systems and ports it read (1.80.0): the later reading of each.
  for (const field of ['systems', 'ports']) {
    if (!from[field]) continue;
    if (!into[field]) into[field] = {};
    for (const [key, v] of Object.entries(from[field])) {
      const cur = into[field][key];
      if (!cur || (ms(v.at) || 0) >= (ms(cur.at) || 0)) into[field][key] = v;
    }
  }
  keepLatest(into.systems || {}, R.JOURNAL.systemsKept);
  keepLatest(into.ports || {}, R.JOURNAL.portsKept);
  if (from.at && (!into.at || ms(from.at) >= ms(into.at))) {
    Object.assign(into, { at: from.at, inGame: from.inGame, who: from.who, name: from.name ?? null, docked: from.docked, onFoot: from.onFoot });
  }
  return into;
}

/**
 * A real run begins, knowing where the journal has the commander now: docked or not, on foot or not, and their
 * standing with every faction it has shown. Nothing from before this moment counts: the story starts at zero.
 */
export function beginFeed(s, facts) {
  const r = s.real;
  r.who = facts.who || null;
  r.name = facts.name || null;
  r.journal = {
    ...newTrack(r.startedAt), inGame: !!facts.inGame, who: facts.who || null, name: facts.name || null,
    docked: facts.docked ? { ...facts.docked } : null, onFoot: !!facts.onFoot, rep: structuredClone(facts.rep || {}),
    // The systems where the aligned faction was last seen (1.80.0), so a rival's job is known from the first one.
    systems: structuredClone(Object.fromEntries(Object.entries(facts.systems || {}).filter(([, v]) => v.factions.some((n) => lc(n) === lc(s.leadFaction))))),
  };
  if (r.journal.docked) {
    applyInput(s, dockInput(r.journal, s.leadFaction));
    if (r.journal.onFoot) applyInput(s, { type: 'foot', on: true });
  }
  return s;
}

function turnDay(s, at) {
  s.real.day.turnedAt = at;
  applyInput(s, { type: 'tick' });
  say(s, 'day', 'The day has turned.');   // nobody presses a button for it in a real run, so it is said
}

/**
 * The galaxy's daily tick, as the host reports it. It turns the run's day when it is a tick the run has not seen
 * and the day did not already turn within the last twelve hours. Returns whether it turned.
 */
export function galaxyTick(s, iso) {
  const r = s && s.real;
  const t = ms(iso);
  if (!r || t == null) return false;
  if (r.day.tick && t <= ms(r.day.tick)) return false;
  r.day.tick = iso;
  const turned = ms(r.day.turnedAt);
  if (turned == null) { r.day.turnedAt = iso; return false; }             // a run with no start on record: count from here
  if (t - turned < R.JOURNAL.minDayHours * HOUR) return false;            // from before the run began, or too soon after the last turn
  turnDay(s, iso);
  return true;
}

/**
 * Feed a batch of raw journal lines to a real run, in place. Play time is passed on before anything else a line
 * means, so a team's phases settle in the order the commander lived them. Returns `notable` (something other than
 * the clock changed, so the run is worth saving and showing at once) and the play seconds passed.
 */
export function feed(s, events) {
  const r = s.real;
  const j = r.journal;
  let pending = 0;
  let seconds = 0;
  let notable = false;
  const pass = () => {
    if (pending <= 0) return;
    applyInput(s, { type: 'time', seconds: pending });
    seconds += pending;
    pending = 0;
  };
  for (const ev of Array.isArray(events) ? events : []) {
    const at = ms(ev && ev.timestamp);
    if (at == null) continue;
    // One run, one commander. Another commander's session on the same machine is not this run's play: it is read
    // past, and where this run's commander was left is not touched.
    if ((ev.event === 'LoadGame' || ev.event === 'Commander') && ev.FID) {
      j.who = fingerprint(ev.FID);
      if (!r.who) r.who = j.who;
      // This run's commander by name, as the game gives it; another commander's name is never kept.
      if (j.who === r.who) {
        const name = nameOf(ev.event === 'LoadGame' ? ev.Commander : ev.Name);
        if (name) r.name = name;
        j.name = r.name || null;
      } else j.name = null;
      j.other = j.who !== r.who;
    }
    if (r.who && j.who && j.who !== r.who) {
      if (ms(j.at) == null || at >= ms(j.at)) j.at = ev.timestamp;
      j.inGame = false;
      // Whether that other commander is still in the game: a session's end says they are not.
      if (ev.event === 'Shutdown' || ev.event === 'Fileheader' || (ev.event === 'Music' && ev.MusicTrack === 'MainMenu')) j.other = false;
      else if (ev.event === 'LoadGame') j.other = true;
      continue;
    }
    const step = track(j, ev, { lead: s.leadFaction });
    pending += step.seconds;
    // With no galaxy tick seen in time, the day turns by itself a day after it last turned.
    const turned = ms(r.day.turnedAt);
    if (turned == null) r.day.turnedAt = ev.timestamp;
    else if (at - turned >= R.JOURNAL.dayHours * HOUR) {
      pass();
      turnDay(s, ev.timestamp);
      notable = true;
    }
    for (const input of step.inputs) {
      pass();
      try { applyInput(s, input); } catch (e) { console.error('[Lepus] journal input failed:', input.type, e && e.message); }
      notable = true;
    }
  }
  pass();
  return { notable, seconds };
}
