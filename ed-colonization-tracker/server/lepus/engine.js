// server/lepus/engine.js
//
// The add-on game's rules as plain state changes (the full build, 1.67.0). A run is one JSON object; every change
// goes through step(state, input), which never touches the state it was given. The engine knows nothing of the app
// or of the game's files: a dock, play time passing, a daily tick and an on-foot mission completed reach it as
// inputs, from the simulation panel today and from the journal later.
//
// A real run (1.69.0) is the same engine fed by the game's journal: journalFeed.js turns its lines into the inputs
// below, and station.js holds what only a real run has (the station's people, errands, the contact's work).
//
// This file is the one way in. The rules themselves live beside it:
//   rules.js     every table and number
//   core.js      helpers, the dice, the ledger of coins and salvage
//   people.js    candidates and agents: skills and their ceilings, mood, heat, gear, tenure, ribbons
//   ships.js     the hangar: tiers, berths, title cleaning, condition, repairs
//   bay.js       Bay 42a: its action per dock, its eight tracks, its exposure, going dark
//   missions.js  the board, the odds, the three phases and their questions, the debrief
//   hunt.js      Orion's hunt, the keeper's false trails, the reckoning (1.85.0)
//   score.js     Dark Lepus's legend, and the run's score (1.85.0)
//   view.js      what the page is shown
// Every random draw comes from the save's own generator and is logged.

import * as R from './rules.js';
import { newRng } from './rng.js';
import { CLOSED, MAX_STEP_SECONDS, actionOpen, closed, coinWord, lc, lvl, pay, roll, say, zeroStats } from './core.js';
import { buyShip, fitShip, renameShip, repairShip, rushClean, scrapShip, shipsTick, unfitShip } from './ships.js';
import { bail, buyGear, buyRank, check, closeSending, dismiss, doctor, house, makeCandidate, makeMaster, masterFace, passRecruit, peopleTick, repairGear, veteran } from './people.js';
import { takeOn } from './recruit.js';
import { answerEvent, eventCheck, eventTick } from './events.js';
import { suggestCheck } from './advice.js';
import { bayReading, bayRules, bayTick, buyBay, buyLevel, fitOut, goDark, openDock, train } from './bay.js';
import { collect, decide, offerBoard, offerSpecials, passMission, refreshSpecials, salute, sendTeam, settleMissions } from './missions.js';
import { coolScores } from './memorial.js';
import { regardForJob, regardTick } from './regard.js';
import { nameLeader } from './leaders.js';
import { bayPeopleProblem, contactAccepted, contactCompleted, contactEnded, errandProof, namePerson, newReal, passContact, passErrand, stationDock, stationKey, stationTick } from './station.js';
import { falseTrail, newHunt, reckon } from './hunt.js';
import { newLegend } from './score.js';

export { rankOf, rankName, skillCap, effRank } from './core.js';
export { leadIn, missionOdds, teamOdds, transitOdds, teamCheck, preview, rosterLevel, skillLevel } from './missions.js';
export { view } from './view.js';

/**
 * A fresh run. `mode` is 'sim' for the simulation's own save, 'real' for the run the game's journal feeds;
 * `startedAt` is when a real run begins, and nothing the journal wrote before it counts.
 */
export function newRun({ seed, mode = 'sim', leadFaction = '', station = '', startedAt = null } = {}) {
  return {
    version: R.SAVE_VERSION,
    mode,
    rng: newRng(seed),
    clock: { playSeconds: 0, day: 0 },
    leadFaction: String(leadFaction || '').trim(),
    sim: mode === 'sim' ? { leadStation: String(station || '').trim() || 'Aligned-faction station', sinceTick: 0 } : null,
    real: mode === 'real' ? newReal(startedAt) : null,
    coins: 0,
    salvage: 0,
    ledger: [],
    minted: [],              // on-foot mission ids already paid for
    bay: null,
    dock: null,
    dockSeq: 0,
    recruit: { counted: 0, lastCountedAt: null },
    candidate: null,
    board: null,
    event: null,             // something that has come up at the bay and waits on an answer
    eventDay: null,          // the day the last one came up: one a day at most
    feud: null,              // two who fell out and are to be sent out together next
    agents: [],
    ships: [],
    missions: [],
    wall: [],
    scores: [],   // deaths with a crew to answer for (1.76.0)
    bonds: {},               // who has worked with whom: jobs together, won and failed, for every pair
    regard: {},              // what each faction makes of the organization, from the work it has done (1.80.0)
    local: null,             // the factions of the bay's system, as the journal last read them: the board's people
    orion: { calls: [] },    // the factions that have called in Orion, and when (1.80.0)
    hunt: newHunt(),         // Orion's hunt: the run's hidden clock (1.85.0)
    legend: newLegend(),     // Dark Lepus's legend, from what its agents win (1.85.0)
    final: null,             // the run's end and its score, once the reckoning has come (1.85.0)
    leaders: {},             // each faction's leader, as the commander named them (1.81.0)
    faces: {},               // how often each agent picture has been worn, by specialization (1.82.0)
    ids: { agent: 0, ship: 0, mission: 0, back: 0 },   // `back`: how many teams have come home, in order (1.84.0)
    used: { agentNames: [], shipNames: [] },
    stats: zeroStats(),
    log: [],
    feed: [],
  };
}

function sameStation(bay, d) {
  if (bay.marketId != null && d.marketId != null) return String(bay.marketId) === String(d.marketId);
  return lc(bay.station) === lc(d.station);
}

// ---- inputs from outside: a dock, play time, the daily tick, an on-foot mission ----

function doDock(s, d) {
  const station = String((d && d.station) || '').trim();
  if (!station) return 'A dock needs a station.';
  closeSending(s);   // the dock teams last went from is behind the commander now (1.83.0)
  settle(s);
  const now = s.clock.playSeconds;
  const faction = d.faction ? String(d.faction).trim() : null;
  const leadControlled = !!faction && !!s.leadFaction && lc(faction) === lc(s.leadFaction);
  const isBay = !!s.bay && sameStation(s.bay, { station, marketId: d.marketId ?? null });
  // A home for the bay (1.80.0): a port or outpost, somewhere with a concourse. A dock that says nothing of its
  // services (the simulation's) is given the benefit of the doubt.
  const viable = leadControlled && d.concourse !== false && !R.PORTS.notPorts.includes(d.stationType);
  s.dockSeq += 1;
  s.dock = {
    seq: s.dockSeq, at: now, station, marketId: d.marketId ?? null, faction, leadControlled, allied: !!d.allied, isBay, away: false, onFoot: false,
    viable, systemAddress: d.systemAddress != null ? String(d.systemAddress) : null, system: d.system || null,
  };
  s.stats.docks += 1;
  s.candidate = null;   // a candidate met at the last dock does not follow the commander
  if (s.bay) {
    s.bay.actionsLeft = 0;
    // Orion's hounds are through the door (1.85.0): the reckoning comes at this dock, before anything else does.
    if (isBay) reckon(s);
    if (isBay && !s.bay.closed) {
      bayRules(s, d);   // it learns its system, and goes dark while the rules that let it be here do not hold (1.80.0)
      const counted = openDock(s);
      // The board stays as it is until a team is sent or it is passed on: docking again does not draw new work. Only
      // its special work moves with the bay: a breakout while someone is held, a cover-up while there is cause.
      // New opportunities come up at a dock that counts, as often as the Intel and roster track's level says: at every
      // dock since 1.97.2 (by chance from 1.74.0); the bay's own work, a breakout or a cover-up it has cause for, is
      // offered whatever the dice say.
      if (actionOpen(s) && s.agents.length) {
        const chance = R.INTEL.newWork[lvl(s, 'intel')];
        // A board of nothing but the bay's own work (a breakout, a cover-up, a score to settle) does not stand in the
        // way of new opportunities (1.77.0): at a dock that counts, they come up beside it as they would without it.
        const onlySpecial = !!s.board && s.board.offers.every((o) => R.MISSIONS[o.kind].special);
        if (s.board && !onlySpecial) refreshSpecials(s);
        else if (counted && (chance >= 1 || roll(s, chance, 'new mission opportunities'))) offerBoard(s);
        else if (s.board) refreshSpecials(s);
        else offerSpecials(s);
      }
      // A real run's own work at the bay's station comes up at a dock that counted: an errand, the contact's work.
      if (s.real && counted) stationDock(s);
      // Now and then something comes up at the bay, in a simulation and a real run alike.
      if (counted) eventCheck(s);
      // And whoever is master speaks up, once, when the bay starts running into what one of its tracks can do (1.84.2).
      if (counted) suggestCheck(s);
    }
  }
  if (!closed(s)) recruitCheck(s);   // nobody approaches an organization that has gone to ground (1.85.0)
  return null;
}

/** A real run only: the commander has left the station. Whatever needs them docked there waits for the next dock. */
function doUndock(s) {
  if (s.dock) { s.dock.away = true; s.dock.onFoot = false; }
  closeSending(s);   // what was left on the board goes, and whoever stayed home is seen to (1.83.0)
  return null;
}

/** A real run only: the commander has got out at the station they are docked at, or got back in. */
function doFoot(s, input) {
  if (!s.dock || s.dock.away) return null;
  s.dock.onFoot = !!(input && input.on);
  if (s.dock.onFoot && s.real) s.real.walked[stationKey(s.dock)] = true;
  return null;
}

function doTime(s, seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return 'Play time moves forward.';
  s.clock.playSeconds += Math.min(Math.round(n), MAX_STEP_SECONDS);
  settle(s);
  return null;
}

/** The day turns: injuries heal, heat cools, titles come clean, the bay's exposure eases, and the held may talk. */
function doTick(s) {
  s.clock.day += 1;
  // Gone to ground (1.85.0): the bay is closed, and the day turning changes nothing in it.
  if (closed(s)) return null;
  // Opportunities nobody took up lapse when the day turns; the bay's own work comes back at the next dock while there is cause.
  if (s.board) {
    s.board = null;
    if (s.bay && s.agents.length) say(s, 'board', 'The day has turned: the mission opportunities nobody took up have gone.');
  }
  closeSending(s);   // no more teams from that dock (1.83.0)
  peopleTick(s);
  coolScores(s);
  shipsTick(s);
  bayTick(s);
  regardTick(s);
  if (s.real) stationTick(s);
  eventTick(s);
  return null;
}

/**
 * An on-foot mission completed (1.80.0): one for the aligned faction pays its coins, one for a rival of it (where the
 * aligned faction is present) pays more, and one for anyone else pays nothing. Who it was for and against moves regard.
 */
function doOnFoot(s, input) {
  const id = input && input.missionId != null ? String(input.missionId) : null;
  const side = input && ['aligned', 'rival', 'other'].includes(input.side) ? input.side : input && input.forLead ? 'aligned' : 'other';
  if (side === 'other') {
    if (s.real) contactCompleted(s, id, false);
    say(s, 'coins', 'An on-foot mission for another faction: no coins.');
    return null;
  }
  if (id && s.minted.includes(id)) return null; // read twice, paid once
  if (id) s.minted.push(id);
  const lead = s.leadFaction || 'the aligned faction';
  const against = input.against ? String(input.against) : null;
  if (side === 'rival') {
    const rival = String(input.faction || '').trim();
    s.stats.rivalMissions += 1;
    s.stats.coinsFromOnFoot += R.COINS.onFootRival;
    pay(s, R.COINS.onFootRival, `On-foot mission for ${rival || 'a rival faction'}, a rival of ${lead}`);
    say(s, 'coins', `An on-foot mission for ${rival || 'a rival faction'}, a rival of ${lead}: ${coinWord(R.COINS.onFootRival)}.`);
    regardForJob(s, { giver: rival || null, against });
    if (s.real) contactCompleted(s, id, false); // the contact's prize wants work for the aligned faction
    return null;
  }
  s.stats.onFootMissions += 1;
  s.stats.coinsFromOnFoot += R.COINS.onFootMission;
  pay(s, R.COINS.onFootMission, 'On-foot mission for the aligned faction');
  say(s, 'coins', `An on-foot mission for ${lead}: ${coinWord(R.COINS.onFootMission)}.`);
  regardForJob(s, { giver: s.leadFaction || null, against });
  if (s.real) contactCompleted(s, id, true); // and the prize, when it was the contact's work
  return null;
}

/** Play time has moved: recruits report in, and each team out runs the phases whose time is up. */
function settle(s) {
  const now = s.clock.playSeconds;
  for (const a of s.agents) {
    if (a.status === 'reporting' && a.readyAt <= now) {
      a.status = 'ready';
      say(s, 'recruit', a.backFrom ? `${a.name} is back from ${a.backFrom}.` : `${a.name} has reported to Bay 42a.`);
      delete a.backFrom;
    }
  }
  for (const x of s.ships) if (x.status === 'reporting' && x.readyAt <= now) x.status = 'ready';
  settleMissions(s);
}

// ---- recruiting: by chance, on every other dock that counts ----

function recruitCheck(s) {
  // Only once there is a bay, and never at a dock with no faction. A full roster does not stop anyone approaching
  // (1.70.0): taking them on then means making room for them.
  if (!s.bay || !s.dock.faction) return;
  const now = s.clock.playSeconds;
  if (s.recruit.lastCountedAt != null && now - s.recruit.lastCountedAt < R.GATE_SECONDS) return; // a quick relaunch is not another dock
  s.recruit.lastCountedAt = now;
  s.recruit.counted += 1;
  if (s.recruit.counted % R.RECRUIT.everyNthDock !== 0) return;
  if (!roll(s, R.RECRUIT.chance, `recruit check at ${s.dock.station}`)) return;
  s.candidate = makeCandidate(s);
  s.stats.candidates += 1;
  say(s, 'recruit', `${s.candidate.name}, ${R.SPECS[s.candidate.spec].name.toLowerCase()}, approached you at ${s.dock.station}.`);
}

// ---- one way in ----

/** The commander's own actions: what the page may ask for. The rest of applyInput's inputs come from the game. */
export const ACTIONS = [
  'buyBay', 'acceptRecruit', 'passRecruit', 'dismiss', 'sendTeam', 'passMission', 'decide', 'collect',
  'buyShip', 'renameShip', 'repairShip', 'scrapShip', 'rushClean', 'buyGear', 'repairGear',
  'train', 'doctor', 'check', 'buyRank', 'bail', 'veteran', 'buyLevel', 'goDark', 'fitOut', 'house',
  'namePerson', 'passErrand', 'passContact', 'makeMaster', 'answerEvent', 'salute', 'fitShip', 'unfitShip', 'nameLeader',
  'falseTrail', 'masterFace',
];
/**
 * What the commander can still do once Dark Lepus has gone to ground (1.85.0): answer a team that is still out and
 * holding for their word, read what teams bring home, and name things.
 */
const WHEN_CLOSED = new Set(['decide', 'collect', 'salute', 'renameShip', 'namePerson', 'nameLeader', 'masterFace']);

/** Apply one input to a state in place. Returns what stopped it, or null. Callers outside this folder use step(). */
export function applyInput(s, input) {
  const type = input && input.type;
  if (closed(s) && ACTIONS.includes(type) && !WHEN_CLOSED.has(type)) return CLOSED;
  switch (type) {
    case 'dock': return doDock(s, input);
    case 'time': return doTime(s, input.seconds);
    case 'tick': return doTick(s);
    case 'onfoot': return doOnFoot(s, input);
    // The factions of a system, as the journal read them (1.80.0). A closed bay no longer minds how its faction fares.
    case 'reading': return closed(s) ? null : bayReading(s, input);
    case 'falseTrail': return falseTrail(s);       // the keeper lays a false trail for Orion's hounds (1.85.0)
    // What only the journal reports, to a real run: leaving the station, getting out there, an on-foot mission taken
    // or fallen through, something bought at Pioneer Supplies, something sold or traded at the bar.
    case 'undock': return doUndock(s);
    case 'foot': return doFoot(s, input);
    case 'accepted': return contactAccepted(s, input);
    case 'ended': return contactEnded(s, input);
    case 'bought': return errandProof(s, 'pioneer', input);
    case 'bartered': return errandProof(s, 'bartender', input);
    case 'buyBay': return bayPeopleProblem(s) || buyBay(s);
    case 'namePerson': return namePerson(s, input);
    case 'nameLeader': return nameLeader(s, input);
    case 'passErrand': return passErrand(s);
    case 'passContact': return passContact(s);
    case 'acceptRecruit': return takeOn(s, input);
    case 'makeMaster': return makeMaster(s, input);
    case 'masterFace': return masterFace(s, input);   // which of the two faces the master is shown with (1.88.0)
    case 'answerEvent': return answerEvent(s, input);
    case 'passRecruit': return passRecruit(s);
    case 'dismiss': return dismiss(s, input);
    case 'sendTeam': return sendTeam(s, input);
    case 'passMission': return passMission(s);
    case 'decide': return decide(s, input);
    case 'collect': return collect(s, input.missionId);
    case 'salute': return salute(s, input);
    case 'buyShip': return buyShip(s, input);
    case 'renameShip': return renameShip(s, input);
    case 'repairShip': return repairShip(s, input);
    case 'scrapShip': return scrapShip(s, input);
    case 'rushClean': return rushClean(s, input);
    case 'fitShip': return fitShip(s, input);
    case 'unfitShip': return unfitShip(s, input);
    case 'buyGear': return buyGear(s, input);
    case 'repairGear': return repairGear(s, input);
    case 'train': return train(s, input);
    case 'doctor': return doctor(s, input);
    case 'check': return check(s, input);
    case 'buyRank': return buyRank(s, input);
    case 'bail': return bail(s, input);
    case 'veteran': return veteran(s, input);
    case 'buyLevel': return buyLevel(s, input);
    case 'goDark': return goDark(s);
    case 'fitOut': return fitOut(s, input);
    case 'house': return house(s, input);
    default: return 'Unknown input.';
  }
}

/** One input, one new state. The state passed in is never changed; a refused input returns it as it was. */
export function step(state, input) {
  const s = structuredClone(state);
  const error = applyInput(s, input);
  return error ? { state, error } : { state: s, error: null };
}
