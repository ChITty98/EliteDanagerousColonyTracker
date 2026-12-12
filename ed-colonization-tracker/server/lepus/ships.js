// server/lepus/ships.js
//
// The hangar: the commander's twelve hulls in four tiers, the berths that hold them, the wait while a bought hull's
// title is cleaned, and each ship's condition. A ship wears with every mission and is damaged when a way out goes
// wrong, more so after a failed job; it can still be sent damaged, at worse odds. Repairs cost salvage.

import * as R from './rules.js';
import { An, an, atBay, cleanName, coinWord, count, lc, lvl, pay, salv, salvageWord, say, shipName, spend } from './core.js';

export const tierOf = (ship) => R.HULLS[ship.hull].tier;
export const isFlashy = (ship) => tierOf(ship) >= R.SHIPS.flashyTier;
/** A condition's band: sound, worn, damaged or failing. */
export const bandOf = (condition) => R.SHIPS.bands.find(([, from]) => (condition ?? 100) >= from)[0];
/** The worst band among some ships, as points of odds (0 when there are none). */
export const worstBandOdds = (ships) => Math.min(0, ...ships.map((x) => R.SHIPS.bandOdds[bandOf(x.condition)]));
/** Points of odds per hull tier, at the ships track's level. */
export const tierBonus = (s) => R.SHIPS.tierBonus[lvl(s, 'ships')];

/** The hangar's room: the bay's own pad takes entry hulls only; each Runner adds berths for a hull of any tier. */
export function berths(s) {
  const runners = R.RUNNERS[lvl(s, 'ships')];
  const runner = runners * R.SHIPS.runnerBerths;
  const higher = s.ships.filter((x) => tierOf(x) > 0).length;
  return { runners, total: R.SHIPS.bayBerths + runner, used: s.ships.length, runner, higher };
}
/** Why one more hull of this tier cannot be held, or null when it can. */
export function berthProblem(s, tier) {
  const b = berths(s);
  if (tier > 0 && !b.runners) return 'A hull above the entry tier needs an Operation Runner: the first level of the ships track.';
  if (b.used >= b.total) return `The hangar holds ${b.total}.`;
  if (tier > 0 && b.higher >= b.runner) return `${b.runners > 1 ? 'The Runners hold' : 'The Runner holds'} ${b.runner} hulls above the entry tier.`;
  return null;
}

/** Daily ticks before a bought hull's title is clean. The entry tier needs none. */
export const cleanTicksFor = (s, tier) => (tier === 0 ? 0 : Math.max(1, R.SHIPS.cleanTicks[tier] - (tier === 3 ? R.CLEAN_FASTER[lvl(s, 'maintenance')] : 0)));

export function newShip(s, hullId, name, { status = 'ready', readyAt = null, broughtBy = null, cleanTicks = 0 } = {}) {
  s.ids.ship += 1;
  // story: its own record; owner: the agent whose ship it is, once they have piloted it often enough; piloted: how
  // often each agent has flown it as its pilot (1.77.0).
  // fit: its fittings, levels of heat sinks and thrusters (speed) and of shields and weapons (arms) (1.78.0).
  // plaudits, its counts toward them (runs) and a specialist hull's nickname (1.79.0).
  const ship = {
    id: `s${s.ids.ship}`, name, hull: hullId, status, readyAt, cleanTicks, broughtBy, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {},
    story: [], owner: null, piloted: {}, fit: { speed: 0, arms: 0 }, plaudits: [], runs: { hot: 0, clean: 0, quiet: 0, loud: 0 }, nickname: null,
  };
  s.ships.push(ship);
  return ship;
}

export function buyShip(s, input) {
  if (!atBay(s)) return 'Ships are bought while docked at Bay 42a.';
  const hullId = String((input && input.hull) || '');
  const hull = R.HULLS[hullId];
  if (!hull) return 'That hull is not on the list.';
  const problem = berthProblem(s, hull.tier);
  if (problem) return problem;
  const price = R.COINS.hull[hull.tier];
  if (s.coins < price) return `${An(hull.name)} costs ${coinWord(price)}.`;
  const given = cleanName(input && input.name);
  if (given && s.ships.some((x) => lc(x.name) === lc(given))) return 'Another ship has that name.';
  pay(s, -price, `Bought ${an(hull.name)}`);
  const name = given || shipName(s, hullId);
  if (given) s.used.shipNames.push(given);
  const ticks = cleanTicksFor(s, hull.tier);
  newShip(s, hullId, name, ticks ? { status: 'cleaning', cleanTicks: ticks } : {});
  s.stats.shipsBought += 1;
  say(s, 'ship', ticks
    ? `The ${hull.name} ${name} is bought. Its title is clean in ${count(ticks, 'daily tick')}.`
    : `The ${hull.name} ${name} joined the hangar.`);
  return null;
}

export function renameShip(s, input) {
  const ship = s.ships.find((x) => x.id === (input && input.shipId));
  if (!ship) return 'That ship is not in the hangar.';
  const name = cleanName(input.name);
  if (!name) return 'A ship needs a name.';
  if (s.ships.some((x) => x !== ship && lc(x.name) === lc(name))) return 'Another ship has that name.';
  ship.name = name;
  s.used.shipNames.push(name);
  return null;
}

/** Take a daily tick off a hull's title cleaning, for salvage or for a coin in its place. */
export function rushClean(s, input) {
  if (!atBay(s)) return 'Title cleaning is hurried along at Bay 42a.';
  const ship = s.ships.find((x) => x.id === (input && input.shipId));
  if (!ship || ship.status !== 'cleaning') return 'That ship is not waiting on its title.';
  const stop = spend(s, R.SALVAGE.rushClean, `Hurried ${ship.name}'s title`, input.with === 'coin', `That costs ${salvageWord(R.SALVAGE.rushClean)}.`);
  if (stop) return stop;
  cleanStep(s, ship);
  return null;
}
function cleanStep(s, ship) {
  ship.cleanTicks -= 1;
  if (ship.cleanTicks > 0) return;
  ship.cleanTicks = 0;
  ship.status = 'ready';
  say(s, 'ship', `${ship.name}'s title is clean. The ${R.HULLS[ship.hull].name} is ready.`);
}

/** What putting a ship back to full condition costs, in salvage: more for a higher tier and for each earlier repair. */
export function repairCost(s, ship) {
  const missing = 100 - Math.round(ship.condition);
  if (missing <= 0) return 0;
  const raw = missing * R.SALVAGE.repairPerPoint[tierOf(ship)] * (1 + R.SALVAGE.repairRepeat * ship.repairs) * (1 - R.SALVAGE.repairCut * lvl(s, 'maintenance'));
  return Math.max(10, Math.round(raw / 10) * 10);
}
export const scrapValue = (ship) => R.SALVAGE.scrap * (tierOf(ship) + 1);

export function repairShip(s, input) {
  if (!atBay(s)) return 'Repairs are done at Bay 42a.';
  const ship = s.ships.find((x) => x.id === (input && input.shipId));
  if (!ship) return 'That ship is not in the hangar.';
  if (ship.status !== 'ready') return `${ship.name} is not in the hangar to be worked on.`;
  const price = repairCost(s, ship);
  if (!price) return `${ship.name} needs no repair.`;
  const stop = spend(s, price, `Repaired ${ship.name}`, input.with === 'coin', `Repairing ${ship.name} costs ${salvageWord(price)}.`);
  if (stop) return stop;
  ship.condition = 100;
  ship.repairs += 1;
  s.stats.shipsRepaired += 1;
  shipNote(s, ship, 'Repaired, as good as new.');
  say(s, 'ship', `${ship.name} is repaired.`);
  return null;
}

// ---- fittings, and what a ship lifts (1.78.0) ----

/** A ship's fittings: levels of heat sinks and thrusters (`speed`) and of shields and weapons (`arms`). */
export const fitOf = (x) => (x && x.fit) || { speed: 0, arms: 0 };
/** Shields and weapons as a factor: on what a bad way out does to the ship and its crew, and on its wear. */
export const protectOf = (x) => R.FITTINGS.protect[Math.min(R.FITTINGS.max, fitOf(x).arms || 0)];
/** How much harder a hull is to destroy, by its tier. */
export const sturdyOf = (x) => R.SHIPS.sturdy[tierOf(x)];
/**
 * How far a ship lifts the 90% ceiling on what it takes part in: by its tier, and a point a level of the fitting that
 * applies (`line`); the whole of it while sound, half while worn, none once damaged.
 */
export const liftOf = (x, line = null) => (x
  ? (R.SHIPS.lift.tier[tierOf(x)] + (line ? fitOf(x)[line] * R.FITTINGS.lift : 0)) * R.SHIPS.lift.byBand[bandOf(x.condition)]
  : 0);
/** Whether a ship lifts anything, and how much of it while in the state it is in: null when it has nothing to lift. */
export const liftState = (x) => {
  const f = fitOf(x);
  if (!R.SHIPS.lift.tier[tierOf(x)] && !f.speed && !f.arms) return null;
  const share = R.SHIPS.lift.byBand[bandOf(x.condition)];
  return share >= 1 ? 'full' : share > 0 ? 'half' : 'none';
};

/** What the next level of a fitting costs on a ship, in salvage, or why it cannot be had. */
export function fitPrice(ship, line) {
  const f = fitOf(ship);
  if (f[line] >= R.FITTINGS.max) return { price: null, blocked: 'At its top level.' };
  if (f.speed + f.arms >= R.FITTINGS.capacity) return { price: null, blocked: `No room: ${R.FITTINGS.capacity} levels in all.` };
  return { price: R.FITTINGS.price[f[line]], blocked: null };
}

export function fitShip(s, input) {
  if (!atBay(s)) return 'Ships are fitted while docked at Bay 42a.';
  const ship = s.ships.find((x) => x.id === (input && input.shipId));
  if (!ship) return 'That ship is not in the hangar.';
  const line = String((input && input.line) || '');
  const def = R.FITTINGS.lines[line];
  if (!def) return 'That is not a fitting.';
  if (ship.status !== 'ready') return `${ship.name} is not in the hangar to be worked on.`;
  const { price, blocked } = fitPrice(ship, line);
  if (blocked) return blocked;
  const level = fitOf(ship)[line] + 1;
  const stop = spend(s, price, `Fitted ${ship.name}: ${def.name.toLowerCase()}, level ${level}`, input.with === 'coin', `That fitting costs ${salvageWord(price)}.`);
  if (stop) return stop;
  ship.fit = { ...fitOf(ship), [line]: level };
  shipNote(s, ship, `Fitted with ${def.name.toLowerCase()}, level ${level}.`);
  say(s, 'ship', `${ship.name} is fitted with ${def.name.toLowerCase()}, level ${level}.`);
  return null;
}

/** A level of a fitting taken out, to make room for another. Nothing comes back for it. */
export function unfitShip(s, input) {
  if (!atBay(s)) return 'Ships are refitted while docked at Bay 42a.';
  const ship = s.ships.find((x) => x.id === (input && input.shipId));
  if (!ship) return 'That ship is not in the hangar.';
  const line = String((input && input.line) || '');
  const def = R.FITTINGS.lines[line];
  if (!def) return 'That is not a fitting.';
  if (ship.status !== 'ready') return `${ship.name} is not in the hangar to be worked on.`;
  const level = fitOf(ship)[line];
  if (!level) return `${ship.name} has no ${def.name.toLowerCase()} to take out.`;
  ship.fit = { ...fitOf(ship), [line]: level - 1 };
  shipNote(s, ship, `A level of ${def.name.toLowerCase()} taken out.`);
  say(s, 'ship', `A level of ${def.name.toLowerCase()} is taken out of ${ship.name}. Nothing comes back for it.`);
  return null;
}

// ---- plaudits, and a specialist hull's nickname (1.79.0) ----

/** A ship's counts toward its plaudits: ways out gone wrong it came home from, clean ones in a row, wins by kind. */
const runsOf = (ship) => {
  if (!ship.runs || typeof ship.runs !== 'object') ship.runs = { hot: 0, clean: 0, quiet: 0, loud: 0 };
  return ship.runs;
};

/** The nickname a specialist hull is given: from the run's seed and its name, never the dice, and one no other ship has. */
export function nicknameFor(s, ship) {
  const pool = R.SHIP_NICKNAMES[R.HULLS[ship.hull].role];
  if (!pool) return null;
  const taken = new Set(s.ships.filter((x) => x !== ship).map((x) => x.nickname).filter(Boolean));
  let h = 2166136261;
  for (const ch of `${s.rng.seed}:${ship.name}:nickname`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  for (let k = 0; k < pool.length; k++) { const name = pool[(h + k) % pool.length]; if (!taken.has(name)) return name; }
  return pool[h % pool.length];
}

/**
 * A ship home from a mission: its counts move on, and any plaudit it has now earned is given. A specialist hull's
 * first plaudit of its own kind gives it a nickname; a general hull never has one. Returns the debrief's lines.
 */
export function shipPlaudits(s, ship, { won, approach, way }) {
  const runs = runsOf(ship);
  if (!Array.isArray(ship.plaudits)) ship.plaudits = [];
  if (way === 'clean') runs.clean += 1;
  else { runs.clean = 0; if (way && way !== 'bought') runs.hot += 1; }
  if (won) runs[approach === 'loud' ? 'loud' : 'quiet'] += 1;
  const role = R.HULLS[ship.hull].role;
  const P = R.SHIP_PLAUDITS;
  const due = [
    ['hardToKill', ship.condition < P.hardToKill.under],
    ['throughFire', runs.hot >= P.throughFire.needs],
    ['cleanTen', runs.clean >= P.cleanTen.needs],
    ['quietRuns', role === P.quietRuns.role && runs.quiet >= P.quietRuns.needs],
    ['tenFights', role === P.tenFights.role && runs.loud >= P.tenFights.needs],
  ];
  const lines = [];
  for (const [id, earned] of due) {
    if (!earned || ship.plaudits.some((p) => p.id === id)) continue;
    ship.plaudits.push({ id, day: s.clock.day });
    shipNote(s, ship, `Earned "${P[id].name}". ${P[id].text}`);
    lines.push(`${ship.name} earned "${P[id].name}".`);
    if (P[id].role && !ship.nickname) {
      ship.nickname = nicknameFor(s, ship);
      if (ship.nickname) {
        shipNote(s, ship, `The bay calls it "${ship.nickname}" now.`);
        lines.push(`The bay calls ${ship.name} "${ship.nickname}" now.`);
        say(s, 'ship', `The bay calls ${ship.name} "${ship.nickname}" now.`);
      }
    }
  }
  return lines;
}

/** One line in a ship's own record (1.77.0): what it did and what happened to it, on which day. */
export function shipNote(s, ship, text) {
  if (!Array.isArray(ship.story)) ship.story = [];
  ship.story.push({ day: s.clock.day, text });
  if (ship.story.length > R.SHIPS.storyCap) ship.story.splice(0, ship.story.length - R.SHIPS.storyCap);
}

export function scrapShip(s, input) {
  if (!atBay(s)) return 'A ship is scrapped at Bay 42a.';
  const ship = s.ships.find((x) => x.id === (input && input.shipId));
  if (!ship) return 'That ship is not in the hangar.';
  if (ship.status !== 'ready' && ship.status !== 'cleaning') return `${ship.name} is not in the hangar.`;
  const value = scrapValue(ship);
  salv(s, value, `Scrapped ${ship.name}`);
  s.ships = s.ships.filter((x) => x !== ship);
  s.stats.shipsScrapped += 1;
  say(s, 'ship', `The ${R.HULLS[ship.hull].name} ${ship.name} was scrapped for ${salvageWord(value)}.`);
  return null;
}

/** The day has turned: every hull waiting on its title is a tick closer. */
export function shipsTick(s) {
  for (const ship of s.ships.filter((x) => x.status === 'cleaning')) cleanStep(s, ship);
}

/**
 * A mission's toll on a ship that came home: wear from the flying, three times over when the job failed, and
 * whatever was sealed as damage. Returns the lines for the debrief.
 */
export function tollOn(s, ship, { failed, loss }) {
  const lines = [];
  const before = bandOf(ship.condition);
  // Shields take the same share off a mission's wear as they take off a bad way out (1.78.0).
  const wear = R.SHIPS.wear[lvl(s, 'maintenance')] * (failed ? R.SHIPS.wearFailed : 1) * protectOf(ship);
  ship.condition = Math.max(0, Math.round((ship.condition - wear - (loss || 0)) * 10) / 10);
  const after = bandOf(ship.condition);
  if (loss) {
    s.stats.shipsDamaged += 1;
    lines.push(`${ship.name} took damage on the way out. Its condition is ${Math.round(ship.condition)}%: ${after}.`);
  } else if (after !== before) {
    lines.push(`${ship.name} is showing its use. Its condition is ${Math.round(ship.condition)}%: ${after}.`);
  }
  return lines;
}
