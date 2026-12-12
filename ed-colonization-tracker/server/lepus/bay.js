// server/lepus/bay.js
//
// Bay 42a itself: buying it, its one action per dock, its eight tracks of levels, and its exposure. Exposure is how
// close the bay is to being found: failed jobs, arrests, talk and flashy hulls raise it, each daily tick lowers it a
// little, and going dark trades two days of work for a large cut. At 100 the bay is lost, with everyone in it.

import * as R from './rules.js';
import { ACTS_KEY, CLOSED, actionOpen, atBay, clamp, coinWord, count, lc, lvl, pay, rankOf, roll, salvageWord, say, spend } from './core.js';
import { afterAction, appease, envy, grow, healByDocks, nudge } from './people.js';
import { hostSensitivity } from './regard.js';
import { huntStep } from './hunt.js';

export const zeroLevels = () => Object.fromEntries(R.TRACK_IDS.map((k) => [k, 0]));
export const exposureBand = (v) => R.EXPOSURE.bands.find(([, from]) => v >= from)[0];

export function gateReason(s) {
  if (s.bay.closed) return CLOSED;
  if (s.bay.shut) return s.bay.shut;
  if (s.bay.dark) return 'Bay 42a is dark: no work starts here until it reopens.';
  if (s.bay.lastActionAt != null && s.dock && s.bay.lastActionAt >= s.dock.at) return "The bay's action is used for this dock.";
  const since = s.dock ? Math.floor((s.dock.at - s.bay.lastActionAt) / 60) : 0;
  return `You docked ${since} min of play time after the last action. The gate is ${R.GATE_SECONDS / 60} min, checked when you dock.`;
}

export function buyBay(s) {
  if (s.bay) return 'You already have Bay 42a.';
  if (!s.dock || s.dock.away || !s.dock.leadControlled) return 'Dock at a station your aligned faction controls.';
  if (s.dock.viable === false) return 'Bay 42a needs a port or outpost, somewhere with a concourse: not a settlement, a carrier or a megaship.';
  if (!s.dock.allied) return 'You need to be Allied with your aligned faction.';
  if (s.coins < R.COINS.bay) return `Bay 42a costs ${coinWord(R.COINS.bay)}.`;
  pay(s, -R.COINS.bay, `Bay 42a at ${s.dock.station}`);
  s.bay = {
    station: s.dock.station, marketId: s.dock.marketId, boughtAt: s.clock.playSeconds, boughtDay: s.clock.day,
    lastActionAt: null, actionsLeft: 1, docksCounted: 0, lastCountedAt: null,
    sending: null,   // the dock teams last went from, until the commander leaves it (1.83.0)
    // Where it is (1.80.0): its system, as the dock named it; the aligned faction's last reading there; and why it is
    // dark, when the rules that let it be here no longer hold.
    systemAddress: s.dock.systemAddress || (s.mode === 'sim' ? 'sim' : null), system: s.dock.system || null, host: null, shut: null,
    levels: zeroLevels(), exposure: 0, dark: null, lodging: 0,   // lodging: the den's shared rooms, bunks to start with
    master: { name: 'The keeper', keeper: true, lift: false },   // the keeper holds the master's role first, and lends no lift
  };
  s.dock.isBay = true;
  s.stats.bayBoughtAtDock = s.stats.docks;
  say(s, 'bay', `Bay 42a is yours, at ${s.dock.station}.`);
  return null;
}

/**
 * The commander has docked at the bay: count the dock, and open this dock's actions if the gate has passed.
 * Returns whether the dock counted (a quick relaunch does not).
 */
export function openDock(s) {
  const b = s.bay;
  const now = s.clock.playSeconds;
  s.stats.bayDocks += 1;
  const counted = b.lastCountedAt == null || now - b.lastCountedAt >= R.GATE_SECONDS;
  if (counted) {
    b.lastCountedAt = now;
    b.docksCounted += 1;
    healByDocks(s);
  }
  const gateOpen = b.lastActionAt == null || now - b.lastActionAt >= R.GATE_SECONDS;
  b.actionsLeft = gateOpen && !b.dark && !b.shut && !b.closed ? R.INTEL.actionsPerDock[lvl(s, 'intel')] : 0;
  return counted;
}

/**
 * One of this dock's actions is used: teams sent, the board passed on, or a training session taken as the action.
 * @param {{ sent?: string[], trained?: string|null, all?: boolean, feel?: (agent: object) => void, sending?: boolean }} how
 *   `all` uses whatever the dock had left; `feel` is what being sent does to each agent's mood; `sending` is the first
 *   team from this dock, which more can follow while the commander is here (1.83.0)
 */
export function useAction(s, { sent = [], trained = null, all = false, feel = null, sending = false } = {}) {
  const b = s.bay;
  b.lastActionAt = s.clock.playSeconds;
  b.actionsLeft = all ? 0 : Math.max(0, b.actionsLeft - 1);
  s.stats.bayActions += 1;
  // How exposed the bay was when it acted (1.85.0): counted for the score's secrecy, and it sets how far Orion's
  // hunt moves for this action.
  const band = exposureBand(b.exposure);
  s.stats[ACTS_KEY[band]] = (s.stats[ACTS_KEY[band]] || 0) + 1;
  huntStep(s, band);
  afterAction(s, new Set(sent), trained, feel, { sending });
}

// ---- levels ----

export function buyLevel(s, input) {
  if (!atBay(s)) return 'Bay 42a is levelled up while docked there.';
  const id = String((input && input.track) || '');
  const def = R.TRACKS[id];
  if (!def) return "That is not one of the bay's tracks.";
  const cur = lvl(s, id);
  if (cur >= R.COINS.level.length) return `${def.name} is at its top level.`;
  if (def.needs && !lvl(s, def.needs)) return "Maintenance is the Runner's crew: it needs an Operation Runner first, from the ships track.";
  const price = R.COINS.level[cur];
  if (s.coins < price) return `Level ${cur + 1} of ${def.name} costs ${coinWord(price)}.`;
  pay(s, -price, `${def.name} to level ${cur + 1}`);
  raiseLevel(s, id);
  s.stats.levelsBought += 1;
  return null;
}

/** Whether a track can still go up a level: not at its top, and not waiting on a track it needs. */
export const canRaise = (s, id) => !!s.bay && lvl(s, id) < R.COINS.level.length && !(R.TRACKS[id].needs && !lvl(s, R.TRACKS[id].needs));

/** A track goes up a level, however it was come by, and what that brings is said. */
export function raiseLevel(s, id) {
  const def = R.TRACKS[id];
  const cur = lvl(s, id);
  s.bay.levels[id] = cur + 1;
  say(s, 'bay', id === 'ships' && cur < 2
    ? `${cur ? 'A second' : 'An'} Operation Runner is yours: ${R.SHIPS.runnerBerths} more berths, for a hull of any tier.`
    : `${def.name} is now level ${cur + 1}.`);
}

// ---- lodging: the den's shared rooms ----

/** Fit out the next level of the den's rooms, for everyone: cabins, then private quarters. Salvage, or a coin in its place. */
export function fitOut(s, input) {
  if (!atBay(s)) return "The bay's rooms are fitted out while docked there.";
  const level = s.bay.lodging || 0;
  const next = R.LODGING.rooms[level + 1];
  if (!next) return 'The rooms are as good as they get. Past this, an agent needs a residence of their own.';
  const stop = spend(s, next.price, `Fitted out ${next.name.toLowerCase()}`, !!input && input.with === 'coin', `${next.name} cost ${salvageWord(next.price)}.`);
  if (stop) return stop;
  s.bay.lodging = level + 1;
  s.stats.roomsFitted += 1;
  say(s, 'bay', `Bay 42a has ${next.name.toLowerCase()} for everyone now.`);
  return null;
}

// ---- training: a session for a coin, or as the dock's action ----

export function train(s, input) {
  if (!atBay(s)) return 'Training happens at Bay 42a.';
  if (s.bay.dark || s.bay.shut) return 'Bay 42a is dark: no training until it reopens.';
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a) return 'That agent is not on the roster.';
  if (a.reserve) return `${a.name} is past training: the 07 keeps their edge by working.`;
  if (a.status !== 'ready') return `${a.name} is not ready.`;
  const skill = String((input && input.skill) || '');
  if (!R.SKILLS[skill]) return 'Pick a skill.';
  const name = R.SKILLS[skill].name;
  const level = lvl(s, 'training');
  const reach = R.TRAINING.rankCap[level];
  if (a.peaked[skill]) return `${a.name} has gone as far as they will in ${name}.`;
  if (rankOf(a.skills[skill]) >= reach) return `Training reaches ${R.SKILLS[skill].ranks[reach]} at this level of the training track. Past that, ${a.name} learns ${name} on the job.`;
  const byAction = input.pay !== 'coin';
  if (byAction && !actionOpen(s)) return gateReason(s);
  if (!byAction && s.coins < R.COINS.training) return `A session costs ${coinWord(R.COINS.training)}, or this dock's action.`;
  const lines = [];
  // A session never lifts a skill past the rank training reaches.
  const room = reach * R.RANK_POINTS - a.skills[skill];
  grow(s, a, skill, Math.min(R.TRAINING.points[level], room), lines);
  nudge(a, R.MOOD.trained, 'trained');
  // Attention (1.77.0): a jealous agent who has had fewer sessions minds this one; the one trained lets it go.
  a.trainings = (a.trainings || 0) + 1;
  appease(a, 'trainedOthers');
  envy(s, a, (o) => (o.trainings || 0) < a.trainings, 'trainedOthers', R.MOOD.jealousTraining);
  if (byAction) useAction(s, { trained: a.id });
  else pay(s, -R.COINS.training, `Trained ${a.name} in ${name}`);
  s.stats.trainings += 1;
  say(s, 'agent', `${a.name} trained in ${name}${byAction ? ": that was this dock's action" : ''}.`);
  for (const text of lines) say(s, 'agent', text);
  return null;
}

// ---- where the bay is, and the rules that let it be there (1.80.0) ----

/**
 * The commander has docked at the bay: it learns its system from the dock, and it goes dark while its aligned faction
 * does not run the station or the commander is not Allied with it, reopening when both hold again. Agents already out
 * still come home. A dock that does not say (the simulation's) changes nothing.
 */
export function bayRules(s, d) {
  const b = s.bay;
  if (s.dock.systemAddress) {
    b.systemAddress = s.dock.systemAddress;
    if (s.dock.system) b.system = s.dock.system;
  }
  const lead = s.leadFaction || 'Your aligned faction';
  const reason = d.faction && !s.dock.leadControlled ? `${lead} no longer runs ${b.station}: Bay 42a is dark until it does again.`
    : d.allied === false ? `You are no longer Allied with ${lead}: Bay 42a is dark until you are again.` : null;
  if (reason && !b.shut) say(s, 'bay', reason);
  else if (!reason && b.shut) say(s, 'bay', 'Bay 42a is open again: the rules that let it be here hold once more.');
  b.shut = reason;
}

/**
 * The factions of a system, as the journal read them on arriving or loading there (1.80.0). In the bay's own system
 * they become the board's people, and the aligned faction's fall since the last reading, the part of it below the
 * line, adds to the bay's exposure: its people look harder at their own station when things go badly for them. The
 * first reading, and a war's first, only set where things stand: the game sets both sides of a war equal.
 */
export function bayReading(s, r) {
  const b = s.bay;
  if (!b || !r || !Array.isArray(r.factions) || b.systemAddress == null || String(r.systemAddress) !== String(b.systemAddress)) return null;
  s.local = {
    systemAddress: b.systemAddress, system: r.system || b.system || null, day: s.clock.day,
    factions: r.factions.filter((f) => f && f.name).map((f) => ({ name: String(f.name), influence: typeof f.influence === 'number' ? f.influence : null })),
  };
  const host = s.local.factions.find((f) => lc(f.name) === lc(s.leadFaction));
  if (!host || host.influence == null) return null;
  const points = Math.round(host.influence * 1000) / 10;
  const war = (Array.isArray(r.conflicts) ? r.conflicts : []).some((c) => c && (lc(c.a) === lc(s.leadFaction) || lc(c.b) === lc(s.leadFaction)));
  const prev = b.host;
  b.host = { points, war, day: s.clock.day };
  if (!prev || (war && !prev.war)) return null;
  const L = R.EXPOSURE.hostLoss;
  const counted = Math.round((Math.min(prev.points, L.line) - points) * 10) / 10;
  if (counted <= L.ignore) return null;
  const n = Math.round(counted * L.perPoint * hostSensitivity(s));
  if (n <= 0) return null;
  s.stats.hostLosses = (s.stats.hostLosses || 0) + 1;
  say(s, 'bay', `${s.leadFaction || 'Your aligned faction'} has lost ground in ${s.local.system || "the bay's system"} since the last reading. Its people are looking harder at their own station.`);
  addExposure(s, n);
  return null;
}

// ---- exposure ----

/** Raise or lower the bay's exposure. Crossing into critical is said aloud; reaching the top loses the bay. */
export function addExposure(s, n) {
  // A bay that has closed (1.85.0) has nothing left to find: a late debrief cannot lose it.
  if (!s.bay || !n || s.bay.closed) return;
  const b = s.bay;
  const before = b.exposure;
  b.exposure = clamp(Math.round(before + n), 0, R.EXPOSURE.max);
  if (n <= 0) return;
  if (b.exposure >= R.EXPOSURE.max) { loseBay(s); return; }
  const critical = R.EXPOSURE.bands[0][1];
  if (before < critical && b.exposure >= critical) say(s, 'bay', 'Bay 42a is close to being found. Go dark, or get a cover-up done, before it is.');
}

function loseBay(s) {
  const b = s.bay;
  s.wall.push({
    kind: 'bay', name: `Bay 42a at ${b.station}`, detail: 'Found', day: s.clock.day,
    text: `Found and shut down. ${count(s.agents.length, 'agent')} scattered, ${count(s.ships.length, 'ship')} seized.`,
  });
  s.agents = [];
  s.ships = [];
  s.missions = s.missions.filter((m) => m.status === 'collected');
  s.board = null;
  s.candidate = null;
  s.bay = null;
  if (s.dock) s.dock.isBay = false;
  // A real run's errands and the contact's work belong to the bay's station: they go with it.
  if (s.real) Object.assign(s.real, { errand: null, contact: null });
  s.event = null;
  s.feud = null;
  s.stats.baysLost += 1;
  say(s, 'bay', 'Bay 42a has been found. The roster has scattered and the hangar is seized. Your coins and your salvage are still yours.');
}

export function goDark(s) {
  if (!atBay(s)) return 'Going dark is ordered at Bay 42a.';
  if (s.bay.dark) return 'Bay 42a is already dark.';
  s.bay.dark = { untilDay: s.clock.day + R.EXPOSURE.dark.ticks };
  s.bay.exposure = Math.round(s.bay.exposure * (1 - R.EXPOSURE.dark.cut));
  s.bay.actionsLeft = 0;
  s.board = null;
  s.stats.wentDark += 1;
  say(s, 'bay', `Bay 42a has gone dark for ${count(R.EXPOSURE.dark.ticks, 'daily tick')}. No work starts here until it reopens; teams already out still come home.`);
  return null;
}

/** The day has turned: the bay's exposure eases, a dark bay may reopen, and anyone being held may talk. */
export function bayTick(s) {
  if (!s.bay) return;
  s.bay.exposure = Math.max(0, s.bay.exposure - R.EXPOSURE.decay[lvl(s, 'cover')]);
  if (s.bay.dark && s.clock.day >= s.bay.dark.untilDay) {
    s.bay.dark = null;
    say(s, 'bay', 'Bay 42a is open again.');
  }
  // Heat comes home: an agent still running hot after the night, asleep in the den's own rooms, draws eyes to it.
  // A quiet address keeps theirs away from the bay; a fine address draws eyes of its own.
  const hot = s.agents.filter((a) => a.status !== 'out' && a.status !== 'held' && !a.reserve && a.home !== 'quiet' && a.heat >= R.LODGING.hotAtHome.heat).length;
  const fine = s.agents.filter((a) => a.home === 'fine').length;
  const drawn = hot * R.LODGING.hotAtHome.exposure + fine * R.LODGING.fine.exposurePerNight;
  if (drawn) {
    addExposure(s, drawn);
    if (!s.bay) return;
  }
  for (const a of s.agents.filter((x) => x.status === 'held')) {
    const chance = R.EXPOSURE.talkChance + (a.mood <= R.MOOD.sour ? R.EXPOSURE.talkSour : 0);
    if (!roll(s, chance, `${a.name}, held: talks`)) continue;
    s.stats.talks += 1;
    say(s, 'bay', `${a.name} has been talking to the people holding them.`);
    addExposure(s, R.EXPOSURE.talk);
    if (!s.bay) return;
  }
}

