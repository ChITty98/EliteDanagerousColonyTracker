// server/lepus/core.js
//
// What every part of the engine shares: small helpers for words and figures, the dice, the two currencies' ledger,
// names, and the handful of questions about a run that everything asks (is the commander at the bay, what level is a
// track at, what rank does an agent hold).

import * as R from './rules.js';
import { nextFloat } from './rng.js';

export const LOG_CAP = 400;
export const FEED_CAP = 120;
export const LEDGER_CAP = 240;
export const KEPT_DEBRIEFS = 30;
export const MAX_STEP_SECONDS = 24 * 3600;

// ---- words and figures ----
export const lc = (s) => String(s || '').trim().toLowerCase();
export const r3 = (n) => Math.round(n * 1000) / 1000;
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const chanceOf = (raw) => clamp(raw, R.ODDS.floor, R.ODDS.ceiling);
export const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const coinWord = (n) => `${n} coin${n === 1 ? '' : 's'}`;
export const salvageWord = (n) => `${fmt(n)} salvage`;
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const pts = (v) => Math.round(Math.abs(v) * 100);
/** "an Adder", "a Sidewinder". */
export const an = (word) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;
export const An = (word) => `${/^[aeiou]/i.test(word) ? 'An' : 'A'} ${word}`;
/** A mission's name as it reads in a sentence: "a heist mission", "an on-foot assassination mission". */
export const aJob = (name) => `${an(name.toLowerCase())} mission`;
export const listNames = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// ---- ranks ----
export const rankOf = (points) => clamp(Math.floor((Number(points) || 0) / R.RANK_POINTS), 0, R.BOUGHT_RANK);
export const rankName = (skill, points) => R.SKILLS[skill].ranks[rankOf(points)];
export const ownSkill = (a) => R.SPECS[a.spec].skill;
/**
 * The most points an agent can ever hold in a skill: the top of their ceiling's rank, Elite II itself at the very
 * top, and Elite III in the one skill a coin has bought it for.
 */
export const skillCap = (a, skill) => {
  if (a && a.elite3 === skill) return R.BOUGHT_RANK * R.RANK_POINTS;
  const c = a && a.potential ? Math.min(R.TOP_RANK, a.potential[skill]) : R.TOP_RANK;
  return c >= R.TOP_RANK ? R.TOP_RANK * R.RANK_POINTS : c * R.RANK_POINTS + (R.RANK_POINTS - 1);
};

// ---- the bay ----
// A real run knows when the commander has left: `away` is set by the journal's undocking. A simulation never leaves.
export const atBay = (s) => !!(s.bay && s.dock && s.dock.isBay && !s.dock.away);
/** Dark Lepus has gone to ground (1.85.0): the bay is closed for the rest of the run, and nothing starts there. */
export const closed = (s) => !!(s.bay && s.bay.closed);
export const CLOSED = 'Dark Lepus has gone to ground: Bay 42a is closed.';
export const actionOpen = (s) => atBay(s) && s.bay.actionsLeft > 0;
/** A team has gone from this dock and more can follow it on the rest of the board while the commander is here (1.83.0). */
export const sendingOpen = (s) => atBay(s) && !!s.bay.sending && s.bay.sending.dock === s.dock.seq && !!s.board;
/** A bay track's level, 0 to 3 (0 with no bay). */
export const lvl = (s, track) => (s.bay && s.bay.levels ? s.bay.levels[track] || 0 : 0);
/**
 * The ranks the bay's master lends an agent in one skill: the master's best, and only to someone ranked under the
 * master in it. The keeper, who holds the role first, lends none.
 */
export const liftIn = (s, skill, a = null) => {
  const m = s.bay ? s.bay.master : null;
  if (!m || !m.lift || m.skill !== skill) return 0;
  if (a && m.rank != null && rankOf(a.skills[skill]) >= m.rank) return 0;
  return R.MASTER.lift;
};
/** The rank an agent works at in a skill: their own, plus the master's lift. */
export const effRank = (s, a, skill) => Math.min(R.BOUGHT_RANK, rankOf(a.skills[skill]) + liftIn(s, skill, a));
/** The roster proper: the 07, kept in reserve, is not on it. */
export const roster = (s) => s.agents.filter((a) => !a.reserve);
export const rosterCap = (s) => R.INTEL.roster[lvl(s, 'intel')];

// ---- the dice: every draw is logged with what it was for ----
export function logRoll(s, e) {
  s.log.push({ n: s.rng.rolls, at: s.clock.playSeconds, day: s.clock.day, ...e });
  if (s.log.length > LOG_CAP) s.log.splice(0, s.log.length - LOG_CAP);
}
export function roll(s, chance, what) {
  const v = nextFloat(s.rng);
  const hit = v < chance;
  logRoll(s, { what, chance: r3(chance), value: r3(v), result: hit ? 'yes' : 'no' });
  return hit;
}
export function rollInt(s, lo, hi, what) {
  const v = nextFloat(s.rng);
  const n = lo + Math.floor(v * (hi - lo + 1));
  logRoll(s, { what, chance: null, value: r3(v), result: String(n) });
  return n;
}
export function rollPick(s, items, weights, what, label = (x) => String(x)) {
  const total = weights.reduce((a, b) => a + b, 0);
  const v = nextFloat(s.rng);
  let acc = 0;
  let idx = items.length - 1;
  for (let i = 0; i < items.length; i++) {
    acc += weights[i] / total;
    if (v < acc) { idx = i; break; }
  }
  logRoll(s, { what, chance: r3(weights[idx] / total), value: r3(v), result: label(items[idx]) });
  return items[idx];
}

// ---- what happened, and the ledger of both currencies ----
export function say(s, kind, text) {
  s.feed.push({ at: s.clock.playSeconds, day: s.clock.day, kind, text });
  if (s.feed.length > FEED_CAP) s.feed.splice(0, s.feed.length - FEED_CAP);
}
function entry(s, cur, delta, why, balance) {
  s.ledger.push({ at: s.clock.playSeconds, day: s.clock.day, cur, delta, why, balance });
  if (s.ledger.length > LEDGER_CAP) s.ledger.splice(0, s.ledger.length - LEDGER_CAP);
}
/** Coins in (positive) or out (negative). */
export function pay(s, delta, why) {
  s.coins += delta;
  entry(s, 'coins', delta, why, s.coins);
  if (delta < 0) s.stats.coinsSpent += -delta;
}
/** Salvage in (positive) or out (negative). */
export function salv(s, delta, why) {
  s.salvage += delta;
  entry(s, 'salvage', delta, why, s.salvage);
  if (delta < 0) s.stats.salvageSpent += -delta; else s.stats.salvageIn += delta;
}

/**
 * Pay a price that is set in salvage: in salvage, or with a coin in its place when asked. There is no rate between
 * the two currencies: one coin covers any one salvage price, whatever its size. Returns what stops it, or null once
 * it is paid. `short` is what to say when the salvage is not there.
 */
export function spend(s, price, why, withCoin, short) {
  if (withCoin) {
    if (s.coins < R.COINS.inPlaceOfSalvage) return `That takes ${coinWord(R.COINS.inPlaceOfSalvage)}.`;
    pay(s, -R.COINS.inPlaceOfSalvage, why);
    return null;
  }
  if (s.salvage < price) return short;
  salv(s, -price, why);
  return null;
}

// ---- names: drawn from the same dice, one log line each ----
/**
 * A name for someone new (1.84.0). Each part, the first name and the surname, is drawn on its own: never one that
 * anyone on the books is wearing (the agents, and a candidate who is waiting), and of the rest, one of those drawn
 * least so far in the run, counted from the names the run has already given. So no first name and no surname comes
 * round a second time until all of its list have been used once. One draw of the dice a part: two a name, always.
 */
export function agentName(s) {
  const onBooks = [...(s.agents || []), s.candidate].filter((p) => p && p.name).map((p) => String(p.name).split(' '));
  const given = (s.used.agentNames || []).map((n) => String(n).split(' '));
  const part = (list, at) => {
    const worn = new Set(onBooks.map((p) => p[at]));
    const drawn = new Map();
    for (const p of given) drawn.set(p[at], (drawn.get(p[at]) || 0) + 1);
    const free = list.filter((n) => !worn.has(n));
    const pool = free.length ? free : list;          // more people on the books than there are names: share the least drawn
    const least = Math.min(...pool.map((n) => drawn.get(n) || 0));
    const pick = pool.filter((n) => (drawn.get(n) || 0) === least);
    return pick[Math.floor(nextFloat(s.rng) * pick.length)];
  };
  let name = `${part(R.FIRST_NAMES, 0)} ${part(R.LAST_NAMES, 1)}`;
  if (s.used.agentNames.includes(name)) name = `${name} ${s.used.agentNames.length + 1}`;
  s.used.agentNames.push(name);
  logRoll(s, { what: 'candidate: name', chance: null, value: null, result: name });
  return name;
}
export function shipName(s, hull) {
  const free = R.SHIP_NAMES.filter((n) => !s.used.shipNames.includes(n));
  const name = free.length ? free[Math.floor(nextFloat(s.rng) * free.length)] : `${R.HULLS[hull].name} ${s.ids.ship + 1}`;
  s.used.shipNames.push(name);
  logRoll(s, { what: 'ship: name', chance: null, value: null, result: name });
  return name;
}
export const cleanName = (raw) => String(raw || '').replace(/\s+/g, ' ').trim().slice(0, R.SHIP_NAME_MAX);

/** A number from -1 to 1 from the dice, logged like every other draw. */
export function rollUnit(s, what) {
  const v = nextFloat(s.rng);
  const u = Math.round((2 * v - 1) * 1000) / 1000;
  logRoll(s, { what, chance: null, value: r3(v), result: `${u > 0 ? '+' : ''}${Math.round(u * 100)}% of the margin` });
  return u;
}

// ---- the master's read ----
/** How far off the master's read of a team's chances can be, either way: closer with a veteran as master, and with the bay's intel. */
export const readMargin = (s) => Math.max(R.READ.floor, r3(R.READ.margin - R.READ.veteranMaster * masterRead(s.bay ? s.bay.master : null) - R.READ.perIntelLevel * lvl(s, 'intel')));
/** How much of a veteran's closer read a master has earned, 0 to 1, by the missions they flew before taking the role. */
export const masterRead = (m) => {
  if (!m || m.keeper) return 0;
  if (m.missions == null) return 1;
  const mark = R.READ.masterRecord.find(([missions]) => m.missions >= missions);
  return mark ? mark[1] : 0;
};
/** Whose read it is: the keeper's until a veteran is made master. */
export const readBy = (s) => (s.bay && s.bay.master && !s.bay.master.keeper ? s.bay.master.name : 'The keeper');
/** A chance as the master reads it: the true figure, off by the mission's own error. Never under 1% or over 99%. */
export const readOf = (s, truth, unit) => clamp(Math.round((truth + (unit || 0) * readMargin(s)) * 100) / 100, 0.01, 0.99);

/** The master's word on a chance the job is won: no way, not sure, maybe, probably, or too easy. Never the figure. */
export const verdictOf = (read) => R.READ.verdict.find(([, under]) => read < under)[0];
/** The master's word on the way out: rough, could go either way, or clean. */
export const wayOf = (read) => R.READ.way.find(([, under]) => read < under)[0];
/** How good the master's read is, in a word. */
export const readQuality = (s) => R.READ.quality.find(([, from]) => readMargin(s) >= from)[0];
/** A stored read, as the page may see it: the two words and whose they were. */
export const readWords = (read) => ({ verdict: verdictOf(read.win), way: wayOf(read.clean), by: read.by ?? null });

// ---- the run's counters ----
export const zeroStats = () => ({
  docks: 0, bayDocks: 0, bayActions: 0, bayBoughtAtDock: null, onFootMissions: 0,
  coinsFromOnFoot: 0, coinsFromAgents: 0, coinsSpent: 0, salvageIn: 0, salvageFromJobs: 0, salvageSpent: 0,
  candidates: 0, candidatesPassed: 0, recruits: 0, dismissed: 0, left: 0, retired: 0, reserved: 0, masters: 0,
  missionsSent: 0, missionsPassed: 0, successes: 0, failures: 0, pulledOut: 0, questions: 0,
  injuries: 0, deaths: 0, arrests: 0, bails: 0, breakouts: 0, coverups: 0, talks: 0, peaks: 0,
  shipsLost: 0, shipsBought: 0, shipsDamaged: 0, shipsRepaired: 0, shipsScrapped: 0,
  gearBought: 0, gearDamaged: 0, gearRepaired: 0, trainings: 0, checks: 0, levelsBought: 0, wentDark: 0, baysLost: 0,
  roomsFitted: 0, residences: 0,
  rivalMissions: 0, hostLosses: 0, orionCalls: 0,   // 1.80.0
  // 1.85.0: false trails laid, and how exposed the bay was at each of its actions, for the score's secrecy.
  falseTrails: 0, actsLow: 0, actsRising: 0, actsHigh: 0, actsCritical: 0,
});
/** The counter a bay action goes under, by the bay's exposure band when it was used (1.85.0). */
export const ACTS_KEY = { low: 'actsLow', rising: 'actsRising', high: 'actsHigh', critical: 'actsCritical' };
