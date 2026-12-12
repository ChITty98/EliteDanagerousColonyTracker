// server/lepus/autoplay.js
//
// Fast-forward for simulation mode: plays many haul loops in one go with a plain, fixed way of playing, so the
// numbers in rules.js can be judged without clicking through every dock. It only ever runs on a simulation.
//
// One loop: play time passes, an on-foot mission and a daily tick land on their own schedules, then a dock at the
// aligned-faction station (the bay, once it is bought). At the dock it buys the bay as soon as it can, collects every
// debrief, keeps house (upkeep, below), takes every candidate it can pay for, buys a hull when ready agents
// outnumber the seats, and sends the team with the best chance to succeed on the best of the board's missions, or
// passes when that chance is under AUTOPLAY.passBelow. A team's question gets the plain answer (PLAIN_ANSWERS): it
// never spends coins on one. It buys no levels, no gear and no training: those are the commander's choices.

import * as R from './rules.js';
import { applyInput, leadIn, missionOdds } from './engine.js';
import { STAGE_WORDS, stageShown } from './hunt.js';

const int = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

/** Seat a set of agents in the ready ships, the hull the mission wants first. Null when they do not all fit. */
function seat(agents, ships, wanted) {
  const score = (x) => wanted.filter((role) => R.HULLS[x.hull].role === role).length;
  const order = [...ships].sort((a, b) => score(b) - score(a) || R.HULLS[b.hull].seats - R.HULLS[a.hull].seats);
  const assignments = [];
  const used = [];
  let i = 0;
  for (const ship of order) {
    if (i >= agents.length) break;
    used.push(ship);
    for (let n = 0; n < R.HULLS[ship.hull].seats && i < agents.length; n++, i++) assignments.push({ agentId: agents[i].id, shipId: ship.id });
  }
  return i < agents.length ? null : { assignments, ships: used };
}

/** The best chance to succeed across the board's missions: which one, and the team for it. Null when nobody can go. */
export function bestTeam(s) {
  if (!s.board) return null;
  const ready = s.agents.filter((x) => x.status === 'ready' && !x.reserve); // the 07 costs a coin a job: not plain play
  const ships = s.ships.filter((x) => x.status === 'ready');
  let best = null;
  s.board.offers.forEach((offer, index) => {
    const def = R.MISSIONS[offer.kind];
    const wanted = [def.hull, R.TRANSIT.hullRole[def.approach]].filter((r) => r && r !== 'any');
    for (let mask = 1; mask < 1 << ready.length; mask++) {
      const agents = ready.filter((_, i) => mask & (1 << i));
      if (agents.length > R.TEAM_CAP) continue;
      const seated = seat(agents, ships, wanted);
      if (!seated) continue;
      // The riskiest job is the job's main work: plain play puts the team's best in the main skill on it.
      const point = leadIn(s, agents, def.main);
      const { win, clean } = missionOdds(s, offer, agents, seated.ships, seated.assignments, point);
      if (!best || win > best.odds || (win === best.odds && clean > best.clean)) {
        best = { offer: index, odds: win, clean, size: agents.length, assignments: seated.assignments, riskiest: point.id };
      }
    }
  });
  return best;
}

/**
 * The simulation's "Next dock": one haul loop as the commander flies it. Play time passes, the day turns by itself
 * every so many docks, and the commander docks at the bay (the aligned-faction station until there is one). Nothing
 * is decided for them: the board, a candidate and any question wait as they would in the game.
 * @param {object} s  a simulation's state (changed in place)
 * @param {{ minutes?: number, tickEvery?: number }} opts  tickEvery 0: the day never turns by itself
 */
export function nextDock(s, opts = {}) {
  if (s.mode !== 'sim') throw new Error('The Next dock button is for simulations only.');
  const minutes = int(opts.minutes, 1, 240, R.SIM_LOOP.minutes);
  const tickEvery = int(opts.tickEvery, 0, 500, R.SIM_LOOP.docksPerDay);
  applyInput(s, { type: 'time', seconds: minutes * 60 });
  s.sim.sinceTick = (s.sim.sinceTick || 0) + 1;
  const ticked = tickEvery > 0 && s.sim.sinceTick >= tickEvery;
  if (ticked) { applyInput(s, { type: 'tick' }); s.sim.sinceTick = 0; }
  applyInput(s, { type: 'dock', station: s.bay ? s.bay.station : s.sim.leadStation, faction: s.leadFaction, allied: true });
  return { minutes, tickEvery, ticked, day: s.clock.day, docksToTick: tickEvery ? tickEvery - s.sim.sinceTick : null };
}

/**
 * Keeping house, plainly: a veteran who is standing down walks, anyone held is bailed when the coins are there, a
 * ship in poor condition is repaired when the salvage is there, and the bay goes dark when its exposure is critical.
 */
export function upkeep(s) {
  for (const a of s.agents.filter((x) => x.status === 'veteran')) applyInput(s, { type: 'veteran', agentId: a.id, choice: 'walk' });
  for (const a of s.agents.filter((x) => x.status === 'held')) applyInput(s, { type: 'bail', agentId: a.id });
  for (const x of s.ships.filter((y) => y.status === 'ready' && y.condition < R.AUTOPLAY.repairBelow)) applyInput(s, { type: 'repairShip', shipId: x.id });
  if (s.bay && !s.bay.dark && s.bay.exposure >= R.AUTOPLAY.darkAt) applyInput(s, { type: 'goDark' });
}

/** Give every team that is holding on a question the plain answer. */
export function answerPlainly(s) {
  for (const m of s.missions.filter((x) => x.status === 'out' && x.pending)) {
    applyInput(s, { type: 'decide', missionId: m.id, choice: R.PLAIN_ANSWERS[m.pending.key] });
  }
  // Something that has come up at the bay gets the answer that asks nothing: fast-forward never spends on one.
  if (s.event && R.BAY_EVENTS.kinds[s.event.key]) applyInput(s, { type: 'answerEvent', choice: R.BAY_EVENTS.kinds[s.event.key].plain });
}

/**
 * Play `docks` loops on a simulation, in place. Returns what happened over them.
 * @param {object} s  a simulation's state (changed in place)
 * @param {{ docks?: number, minutesPerLoop?: number, onFootEvery?: number, tickEvery?: number }} opts
 */
export function fastForward(s, opts = {}) {
  if (s.mode !== 'sim') throw new Error('Fast-forward is for simulations only.');
  const docks = int(opts.docks, 1, 500, 20);
  const minutesPerLoop = int(opts.minutesPerLoop, 1, 240, 12);
  const onFootEvery = int(opts.onFootEvery, 0, 500, 10);
  const tickEvery = int(opts.tickEvery, 0, 500, 20);
  const before = { ...s.stats };
  const startCoins = s.coins;
  const startMinutes = Math.round(s.clock.playSeconds / 60);
  const endedBefore = !!s.final;
  let reckoningAtDock = null;   // which of these docks the reckoning came at (1.85.0)

  for (let i = 1; i <= docks; i++) {
    applyInput(s, { type: 'time', seconds: minutesPerLoop * 60 });
    answerPlainly(s);
    if (onFootEvery && i % onFootEvery === 0) applyInput(s, { type: 'onfoot', forLead: true });
    if (tickEvery && i % tickEvery === 0) applyInput(s, { type: 'tick' });
    applyInput(s, { type: 'dock', station: s.bay ? s.bay.station : s.sim.leadStation, faction: s.leadFaction, allied: true });
    if (!endedBefore && s.final && reckoningAtDock == null) reckoningAtDock = i;
    answerPlainly(s);
    if (!s.bay) { applyInput(s, { type: 'buyBay' }); continue; }
    for (const m of s.missions.filter((x) => x.status === 'back')) applyInput(s, { type: 'collect', missionId: m.id });
    if (!s.bay) continue; // the bay was found: start again from the next dock
    if (s.bay.closed) continue; // gone to ground: nothing starts here again (1.85.0)
    upkeep(s);
    if (s.candidate) applyInput(s, { type: 'acceptRecruit' });
    const ready = s.agents.filter((a) => a.status === 'ready').length;
    const seats = s.ships.filter((x) => x.status === 'ready').reduce((n, x) => n + R.HULLS[x.hull].seats, 0);
    if (ready > seats) applyInput(s, { type: 'buyShip', hull: 'adder' });
    const team = bestTeam(s);
    if (team && team.odds >= R.AUTOPLAY.passBelow) applyInput(s, { type: 'sendTeam', offer: team.offer, assignments: team.assignments, riskiest: team.riskiest });
    else if (team) applyInput(s, { type: 'passMission' }); // somebody could go, but nobody who reads the odds would send them
  }

  const d = (k) => s.stats[k] - before[k];
  return {
    docks,
    minutesPerLoop,
    onFootEvery,
    tickEvery,
    playMinutes: Math.round(s.clock.playSeconds / 60) - startMinutes,
    bayBoughtAtDock: before.bayBoughtAtDock == null ? s.stats.bayBoughtAtDock : null,
    onFootMissions: d('onFootMissions'),
    coinsFromOnFoot: d('coinsFromOnFoot'),
    coinsFromAgents: d('coinsFromAgents'),
    coinsSpent: d('coinsSpent'),
    coinsNow: s.coins,
    coinsChange: s.coins - startCoins,
    salvageFromJobs: d('salvageFromJobs'),
    salvageSpent: d('salvageSpent'),
    salvageNow: s.salvage,
    arrests: d('arrests'),
    shipsDamaged: d('shipsDamaged'),
    gearDamaged: d('gearDamaged'),
    wentDark: d('wentDark'),
    baysLost: d('baysLost'),
    left: d('left'),
    retired: d('retired'),
    exposureNow: s.bay ? s.bay.exposure : null,
    candidates: d('candidates'),
    recruits: d('recruits'),
    missionsSent: d('missionsSent'),
    missionsPassed: d('missionsPassed'),
    questions: d('questions'),
    successes: d('successes'),
    failures: d('failures'),
    injuries: d('injuries'),
    deaths: d('deaths'),
    shipsLost: d('shipsLost'),
    shipsBought: d('shipsBought'),
    agentsNow: s.agents.length,
    shipsNow: s.ships.length,
    // Orion (1.85.0): the keeper's word as the run stands, and the reckoning when it came in these docks. Plain play
    // lays no false trail: it never spends coins on one.
    huntWord: STAGE_WORDS[stageShown(s)],
    reckoningAtDock,
    ending: s.final ? s.final.endingName : null,
    score: s.final ? s.final.score : null,
  };
}
