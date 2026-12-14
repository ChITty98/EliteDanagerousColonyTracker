// server/lepus/missions.js
//
// The work: the board of missions at Bay 42a, the odds a team is given, the three phases a mission runs in on play
// time, the questions a team holds on, and the debrief, where everything that was sealed when the team came home
// lands on the agents, the ships, the two ledgers and the bay.
//
// A failed job costs: more heat on everyone who was on it, a harder way out, ships run hard and likelier to be
// damaged, gear that may need repairing, and more exposure for the bay.

import * as R from './rules.js';
import {
  KEPT_DEBRIEFS, aJob, actionOpen, atBay, chanceOf, clamp, coinWord, effRank, listNames, lvl, pay, pts, r3, rankOf, readBy, readMargin, readOf,
  readQuality, readWords, sendingOpen, verdictOf,
  roll, rollInt, rollPick, rollUnit, roster, salv, salvageWord, say,
} from './core.js';
import { bandOf, fitOf, isFlashy, liftOf, protectOf, shipNote, shipPlaudits, sturdyOf, tierBonus, tierOf, tollOn, worstBandOdds } from './ships.js';
import { addHeat, alsoSent, award, bond, companyFit, formOf, free, grow, leave, note, nudge, restoreReserve, ribbonChecks, sentMood, speakUp, tenureCheck } from './people.js';
import { carriedIt, castOf, whatCounted } from './afterword.js';
import { hotHeaded, onDeath, onShipLost, openScores, settleScore } from './memorial.js';
import { feudAfterJob } from './events.js';
import { arrestFactor, disdainOdds, givesWork, isLead, localNames, regardForJob } from './regard.js';
import { withLeader } from './leaders.js';
import { addExposure, gateReason, useAction } from './bay.js';
import { addLegend } from './score.js';

/** A roll's chance, under the ceiling the ships sent set for that phase (1.78.0); a team sent before then has 90%. */
const capAt = (m, phase, raw) => clamp(raw, R.ODDS.floor, m.ceil && m.ceil[phase] != null ? m.ceil[phase] : R.ODDS.ceiling);

/** Loud work and high-risk work draw attention: heat for the team, exposure for the bay. */
export const isHighProfile = (kind, risk) => R.MISSIONS[kind].approach === 'loud' || risk === 'high';
/** What a won job brings in salvage before the hull's fit and any "go for more" are counted. Special work pays nothing. */
export const salvageFor = (kind, risk, level) => (R.MISSIONS[kind].special ? 0 : R.SALVAGE.unit * (R.SALVAGE.byRisk[risk] + Math.floor((level || 0) / R.SALVAGE.perLevels)));
export const coinChanceFor = (kind, level) => (R.MISSIONS[kind].special ? 0 : R.COINS.agentChance[clamp(level || 0, 0, R.COINS.agentChance.length - 1)]);

/** The agents and ships a mission took, as they stand now. */
function teamOf(s, m) {
  const agents = m.assignments.map((a) => s.agents.find((x) => x.id === a.agentId)).filter(Boolean);
  const ships = [...new Set(m.assignments.map((a) => a.shipId))].map((id) => s.ships.find((x) => x.id === id)).filter(Boolean);
  return { agents, ships };
}

// ---- the board: a few missions to choose between, drawn at the bay while an action is open ----

/** How far along the roster is: the best rank any ready agent holds in any skill (the whole roster when nobody is ready). */
export function rosterLevel(s) {
  const all = roster(s);
  const ready = all.filter((a) => a.status === 'ready');
  const pool = ready.length ? ready : all;
  return Math.max(0, ...pool.map((a) => Math.max(...R.SKILL_IDS.map((k) => Math.min(R.TOP_RANK, rankOf(a.skills[k]))))));
}

/** How far along the roster is in one skill (1.83.0): the best rank a ready agent holds in it (the whole roster's when nobody is ready). */
export function skillLevel(s, skill) {
  const all = roster(s);
  const ready = all.filter((a) => a.status === 'ready');
  const pool = ready.length ? ready : all;
  return Math.max(0, ...pool.map((a) => Math.min(R.TOP_RANK, rankOf(a.skills[skill]))));
}

/**
 * Draw the board: several different missions to choose between. The first is always work a ready agent specializes
 * in (the roster's, when nobody is ready), so a crew built for one trade is never offered only the others. A breakout
 * takes a place while someone is held, and a cover-up while an agent runs hot or the bay is exposed.
 */
/**
 * A cause the bay already has a team out on, or back and not yet collected (1.83.0): its work is not offered again
 * until that team is home and its debrief read. Before, a breakout, a cover-up or a score to settle was back on the
 * board at the next dock while the team sent for it was still out.
 */
const inHand = (s, kind, target) => s.missions.some((m) => m.kind === kind && (m.status === 'out' || m.status === 'back') && (target === undefined || m.target === target));
/** The scores the board can offer: open ones nobody is out settling. */
const toSettle = (s) => openScores(s).filter((x) => !inHand(s, 'revenge', x.id));
/** Whoever has been held longest, with no breakout already on its way for them: the one a breakout is for. */
const longestHeld = (s) => s.agents.filter((a) => a.status === 'held' && !inHand(s, 'breakout', a.id)).sort((a, b) => a.held.day - b.held.day)[0] || null;
const coverupDue = (s) => !inHand(s, 'coverup') && (s.bay.exposure >= R.EXPOSURE.coverupAt || s.agents.some((a) => a.heat >= R.HEAT.coverupAt));

/**
 * A young organization (1.96.0): one that has sent fewer teams than R.BOARD.youngUntil. The board offers it nothing
 * at high risk. A score to settle is high risk whoever it is offered to: that is its own rule (1.76.0).
 */
export const youngTeam = (s) => ((s.stats && s.stats.missionsSent) || 0) < R.BOARD.youngUntil;

/**
 * One offer of a kind: its risk, and its level around the roster's in the job's own skill. `first` marks the board's
 * first job, which is the aligned faction's while it gives the organization work (1.96.0).
 */
function drawOffer(s, kind, held, first = false) {
  const what = R.MISSIONS[kind].name.toLowerCase();
  // For a young organization the draw is between low and medium, in the proportion the two always had.
  const risks = youngTeam(s) ? R.RISKS.filter((k) => k !== 'high') : R.RISKS;
  const risk = rollPick(s, risks, risks.map((k) => R.RISK_WEIGHT[k]), `board: risk of the ${what}`);
  // The level follows the roster in the job's own skill (1.83.0), a few ranks either way: now and then work well
  // beneath the team, now and then well beyond it.
  const shift = rollPick(s, R.LEVEL.spread, R.LEVEL.weight, `board: level of the ${what} against the roster`, (d) => (d > 0 ? `+${d}` : String(d)));
  const offer = { kind, risk, seconds: R.MISSION_SECONDS[risk], level: clamp(skillLevel(s, R.MISSIONS[kind].main) + shift, 0, R.TOP_RANK) };
  // Who it is for, and who it is against (1.80.0): factions of the bay's system, as the journal last read them.
  if (!R.MISSIONS[kind].special) sidesFor(s, offer, what, first);
  if (kind === 'breakout') offer.target = held.id;
  // The crew that killed one of yours (1.76.0): always high risk, at the level of the job they did it on.
  if (kind === 'revenge') {
    const score = toSettle(s)[0];
    Object.assign(offer, { risk: 'high', seconds: R.MISSION_SECONDS.high, level: clamp(score ? score.level : offer.level, 0, R.TOP_RANK), target: score ? score.id : null });
  }
  // How far off the master's read of this mission is, as a share of the margin: one draw for the job, one for the way out.
  offer.noise = { win: rollUnit(s, `board: the master's read of the ${what}`), clean: rollUnit(s, `board: the master's read of the way out of the ${what}`) };
  return offer;
}

/**
 * The board's people (1.80.0): a faction of the bay's system that still gives the organization work, and, for every
 * kind but smuggling, another faction there that the work is against. Nothing, when the journal has not read the system.
 *
 * The aligned faction's work comes first (1.96.0). While it gives the organization work, the board's first job is its
 * own, with no draw; and every job after that is drawn with the aligned faction weighted to R.BOARD.leadShare of the
 * draws (a half: as often as every other faction there together). Before, every faction was as likely as the next.
 */
function sidesFor(s, offer, what, first = false) {
  const names = localNames(s);
  if (names.length < 2) return;
  const givers = names.filter((n) => givesWork(s, n));
  if (!givers.length) return;
  const lead = givers.find((n) => isLead(s, n)) || null;
  if (first && lead) offer.giver = lead;
  else {
    const others = givers.length - (lead ? 1 : 0);
    const share = R.BOARD.leadShare;
    const leadWeight = lead && others > 0 && share > 0 && share < 1 ? (share * others) / (1 - share) : 1;
    offer.giver = rollPick(s, givers, givers.map((n) => (n === lead ? leadWeight : 1)), `board: who the ${what} is for`);
  }
  if (offer.kind === 'smuggling') return;
  const targets = names.filter((n) => n !== offer.giver);
  offer.against = rollPick(s, targets, targets.map(() => 1), `board: who the ${what} is against`);
}

/**
 * Keep a board that is already up in step with the bay: a breakout joins it when someone is picked up, a cover-up
 * when there is cause, and a breakout comes off when its agent is home. Special work takes the place of the board's
 * last plain offer, never of the first, which is the roster's own trade.
 */
export function refreshSpecials(s) {
  if (!s.board || !s.bay) return;
  const held = longestHeld(s);
  s.board.offers = s.board.offers.filter((o) => (o.kind !== 'breakout' || s.agents.some((a) => a.id === o.target && a.status === 'held' && !inHand(s, 'breakout', a.id)))
    && (o.kind !== 'revenge' || toSettle(s).some((x) => x.id === o.target)));
  const offers = s.board.offers;
  const due = [];
  if (held && !offers.some((o) => o.kind === 'breakout')) due.push('breakout');
  if (coverupDue(s) && !offers.some((o) => o.kind === 'coverup')) due.push('coverup');
  if (toSettle(s).length && !offers.some((o) => o.kind === 'revenge')) due.push('revenge');
  const size = R.INTEL.offers[lvl(s, 'intel')];
  for (const kind of due) {
    if (offers.length >= size) {
      let last = -1;
      offers.forEach((o, i) => { if (i > 0 && !R.MISSIONS[o.kind].special) last = i; });
      if (last > 0) offers.splice(last, 1);
    }
    offers.push(drawOffer(s, kind, held));
  }
  if (!offers.length) s.board = null;
}

/**
 * No opportunities are up, but the bay has cause for its own work: a breakout for someone held, a cover-up. Those are
 * offered whatever the dice say, on a board of their own.
 */
export function offerSpecials(s) {
  const held = longestHeld(s);
  const kinds = [];
  if (held) kinds.push('breakout');
  if (coverupDue(s)) kinds.push('coverup');
  if (toSettle(s).length) kinds.push('revenge');
  if (!kinds.length) return;
  s.board = { drawnAtDock: s.dock.seq, offers: kinds.map((kind) => drawOffer(s, kind, held)) };
}

export function offerBoard(s) {
  const plain = Object.keys(R.MISSIONS).filter((k) => !R.MISSIONS[k].special);
  const name = (k) => R.MISSIONS[k].name;
  const size = R.INTEL.offers[lvl(s, 'intel')];
  const all = roster(s);
  const ready = all.filter((a) => a.status === 'ready');
  const held = longestHeld(s);
  const specials = [];
  if (held) specials.push('breakout');
  if (coverupDue(s)) specials.push('coverup');
  if (toSettle(s).length) specials.push('revenge');
  const trades = new Set((ready.length ? ready : all).map((a) => R.SPECS[a.spec].skill));
  const fitting = plain.filter((k) => trades.has(R.MISSIONS[k].main));
  const kinds = [];
  if (fitting.length) kinds.push(rollPick(s, fitting, fitting.map(() => 1), "board: a job in the roster's trade", name));
  while (kinds.length < size - specials.length) {
    const rest = plain.filter((k) => !kinds.includes(k));
    if (!rest.length) break;
    kinds.push(rollPick(s, rest, rest.map(() => 1), 'board: mission', name));
  }
  kinds.push(...specials);
  s.board = { drawnAtDock: s.dock.seq, offers: kinds.map((kind, i) => drawOffer(s, kind, held, i === 0)) };
}

/** The offer a team is being put together for: the one named, or the first on the board. */
const offerFor = (s, team) => (s.board ? s.board.offers[Number(team && team.offer) || 0] || null : null);

/** Is this team allowed? Returns what is wrong, the agents and ships it names, and what the 07 charges for it. */
export function teamCheck(s, team) {
  const problems = [];
  const offer = offerFor(s, team);
  if (!offer) problems.push(s.board ? 'That mission is not on the board.' : 'No mission is on the board.');
  const asg = Array.isArray(team && team.assignments) ? team.assignments : [];
  if (!asg.length) problems.push('Pick at least one agent.');
  if (asg.length > R.TEAM_CAP) problems.push(`A team is ${R.TEAM_CAP} agents at most.`);
  const seen = new Set();
  const aboard = new Map();
  const agents = [];
  const ships = [];
  for (const a of asg) {
    const agent = s.agents.find((x) => x.id === (a && a.agentId));
    if (!agent) { problems.push('That agent is not on the roster.'); continue; }
    if (seen.has(agent.id)) { problems.push(`${agent.name} is picked twice.`); continue; }
    seen.add(agent.id);
    agents.push(agent);
    if (agent.status !== 'ready') problems.push(`${agent.name} is not ready.`);
    const ship = s.ships.find((x) => x.id === a.shipId);
    if (!ship) { problems.push(`${agent.name} needs a ship.`); continue; }
    if (ship.status !== 'ready') problems.push(ship.status === 'cleaning' ? `${ship.name}'s title is still being cleaned.` : `${ship.name} is not ready.`);
    aboard.set(ship.id, (aboard.get(ship.id) || 0) + 1);
    if (!ships.includes(ship)) ships.push(ship);
  }
  for (const ship of ships) {
    const seats = R.HULLS[ship.hull].seats;
    if (aboard.get(ship.id) > seats) problems.push(`${ship.name} seats ${seats}.`);
  }
  const riskiest = agents.find((a) => a.id === (team && team.riskiest)) || null;
  if (agents.length && !riskiest) problems.push('Pick who takes the riskiest job.');
  const fee = agents.filter((a) => a.reserve).length * R.COINS.reserveJob;
  if (fee > s.coins) problems.push(`The 07 costs ${coinWord(R.COINS.reserveJob)} a mission.`);
  // Who flies each ship: as named, or the best pilot aboard (1.76.0).
  const seats = asg.filter((a) => a && a.agentId && a.shipId).map((a) => ({ agentId: a.agentId, shipId: a.shipId }));
  const flyers = offer && agents.length
    ? flyersFor(s, offer, agents, seats, riskiest || leadIn(s, agents, R.MISSIONS[offer.kind].main), team && team.pilots)
    : { pilots: {}, pilot: null, problems: [] };
  problems.push(...flyers.problems);
  return { problems, agents, ships, riskiest, offer, fee, flyers };
}

// ---- the odds ----

/**
 * The rank an agent brings to a mission in a skill: their own, the master's lift, and their form in a team of this
 * size (mood, rest, the company they like, how they stand with the master). It can come out in half ranks.
 */
// `form` is the form each agent was sent in, kept on the mission: once a team is out, what happens to it goes by
// how they were when they left, not by the weariness the job itself has put on them since.
const rankFor = (s, a, skill, size, form = null) => effRank(s, a, skill) + (form && form[a.id] != null ? form[a.id] : formOf(s, a, size));
const bestRank = (s, agents, skill, form = null) => Math.max(0, ...agents.map((a) => rankFor(s, a, skill, agents.length, form)));
const gapOf = (s, agents, skill, level, form = null) => clamp(bestRank(s, agents, skill, form) - level, -R.LEVEL.gapCap, R.LEVEL.gapCap);
const rounded = (parts) => { for (const k of Object.keys(parts)) parts[k] = r3(parts[k]) || 0; return parts; };
const total = (parts) => Object.values(parts).reduce((a, b) => a + b, 0);
/** The team's best in a skill: who the board takes to be on the riskiest job when nobody is named. */
export const leadIn = (s, agents, skill) => [...agents].sort((x, y) => rankFor(s, y, skill, agents.length) - rankFor(s, x, skill, agents.length) || y.skills[skill] - x.skills[skill])[0] || null;

/**
 * Who flies each ship (1.76.0): named in the team, or else the best pilot aboard. On ship work the riskiest job IS
 * flying the lead ship, so whoever takes it flies it. On work done on foot, whoever takes the riskiest job goes in on
 * foot, and someone else aboard their ship flies it, unless they are alone in it. Getting in and getting out are
 * measured on the pilot of the ship the riskiest job rides in (`pilot`). `asked` is { shipId: agentId } as named.
 */
export function flyersFor(s, offer, agents, assignments, lead, asked = null) {
  const def = R.MISSIONS[offer.kind];
  const shipWork = def.main === 'piloting';
  const size = agents.length;
  const aboard = new Map();
  for (const p of assignments || []) {
    const a = agents.find((x) => x.id === p.agentId);
    if (!a || !p.shipId) continue;
    if (!aboard.has(p.shipId)) aboard.set(p.shipId, []);
    aboard.get(p.shipId).push(a);
  }
  const leadSeat = lead ? (assignments || []).find((p) => p.agentId === lead.id) : null;
  const leadShip = leadSeat ? leadSeat.shipId : null;
  const shipName = (id) => { const x = s.ships.find((y) => y.id === id); return x ? x.name : 'that ship'; };
  const pilots = {};
  const problems = [];
  for (const [shipId, crew] of aboard) {
    const onFoot = !shipWork && shipId === leadShip && crew.length > 1 ? lead : null; // stays out of the pilot's seat
    const want = asked && asked[shipId] != null ? String(asked[shipId]) : null;
    const named = want ? crew.find((a) => a.id === want) || null : null;
    if (want && !named) problems.push(`Whoever flies ${shipName(shipId)} has to be aboard it.`);
    let who = null;
    if (shipWork && shipId === leadShip) {
      who = lead;
      if (named && named !== lead) problems.push(`On ${aJob(def.name)} the riskiest job is flying the lead ship, so ${lead.name} flies ${shipName(shipId)}.`);
    } else if (named && named === onFoot) {
      problems.push(`${lead.name} takes the riskiest job on foot, so someone else aboard ${shipName(shipId)} flies it.`);
    } else if (named) {
      who = named;
    }
    if (!who) {
      // The best pilot aboard, unless the ship is someone's own and they are aboard to fly it (1.77.0).
      const seat = crew.filter((a) => a !== onFoot);
      const vessel = s.ships ? s.ships.find((y) => y.id === shipId) : null;
      const owner = vessel && vessel.owner ? seat.find((a) => a.id === vessel.owner) : null;
      who = owner || seat.sort((x, y) => rankFor(s, y, 'piloting', size) - rankFor(s, x, 'piloting', size) || (y.skills.piloting || 0) - (x.skills.piloting || 0))[0] || crew[0];
    }
    pilots[shipId] = who.id;
  }
  for (const shipId of Object.keys(asked || {})) if (!aboard.has(shipId)) problems.push(`Whoever flies ${shipName(shipId)} has to be aboard it.`);
  const flying = leadShip && pilots[leadShip] ? pilots[leadShip] : Object.values(pilots)[0] || null;
  return { pilots, pilot: agents.find((a) => a.id === flying) || null, problems };
}

/**
 * The job itself: the chance it succeeds, with the parts it is made of. The riskiest job IS the job's main work, so
 * whoever takes it (`point`) is the one measured against the job's level in the main skill, a rank above adding and
 * a rank below costing; the second skill goes by the team's best. An agent adds to the team's size only when within
 * reach of the job in one of those skills, or in Piloting. On top of that: the weapon of whoever is on the riskiest
 * job (on-foot work), the tier of the hull the job wants (flown work) and the state that hull is in. Every rank here
 * is the rank the agent brings on the day: their own, shifted by their form. With nobody named, the team's best in
 * the main skill is taken to be on the riskiest job.
 */
export function teamOdds(s, offer, agents, ships, point = null) {
  const m = R.MISSIONS[offer.kind];
  const level = offer.level || 0;
  const useful = [...new Set([m.main, m.second, 'piloting'].filter(Boolean))];
  const inReach = agents.filter((a) => useful.some((k) => rankFor(s, a, k, agents.length) >= level - R.LEVEL.reach)).length;
  const wanted = m.hull === 'any' ? [] : ships.filter((x) => R.HULLS[x.hull].role === m.hull);
  // A general hull is never the wrong hull (1.79.0): only the opposite kind, on its own, is. Its tier counts too.
  const general = ships.filter((x) => R.HULLS[x.hull].role === 'general');
  const fit = m.hull === 'any' ? 'neutral' : wanted.length ? 'good' : general.length ? 'neutral' : 'poor';
  const tiered = wanted.length ? wanted : m.hull === 'any' ? [] : general;
  const lead = (point && agents.includes(point) ? point : null) || leadIn(s, agents, m.main);
  const parts = {
    base: R.ODDS.base[offer.risk],
    main: (lead ? clamp(rankFor(s, lead, m.main, agents.length) - level, -R.LEVEL.gapCap, R.LEVEL.gapCap) : gapOf(s, agents, m.main, level)) * R.ODDS.perRankMain,
    second: m.second ? gapOf(s, agents, m.second, level) * R.ODDS.perRankSecond : 0,
    team: Math.max(0, inReach - 1) * R.ODDS.perExtraAgent,
    edge: agents.some((a) => m.edge.includes(a.spec)) ? R.ODDS.edge : 0,
    fit: R.ODDS.fit[fit],
    gear: m.main !== 'piloting' && lead && lead.gear && !lead.gear.weapon.damaged ? (lead.gear.weapon.grade - R.GEAR.start) * R.GEAR.weaponPerGrade : 0,
    tier: tiered.length ? Math.max(...tiered.map(tierOf)) * tierBonus(s) : 0,
    // More guns in space: on a ship job each ship after the first adds a little, unless it is a cargo hull.
    wing: m.wing ? Math.max(0, ships.filter((x) => R.HULLS[x.hull].role !== 'smuggler').length - 1) * R.ODDS.perExtraShip : 0,
    condition: m.main === 'piloting' ? worstBandOdds(ships) : 0,
    // Shields and weapons on the two combat ship jobs: the best-armed ship sent (1.78.0).
    arms: m.wing && ships.length ? Math.max(...ships.map((x) => fitOf(x).arms)) * R.FITTINGS.points : 0,
    // On the score job, someone on the team wants the crew behind it (1.76.0).
    wants: m.special === 'revenge' && agents.some((a) => a.wants && a.wants.score === offer.target) ? R.PAYBACK.edge : 0,
  };
  // Work against a faction that is wary of the organization, or worse: its people watch for yours (1.80.0).
  const watched = disdainOdds(s, offer.against);
  if (watched) parts.regard = watched;
  const raw = total(parts);
  // On ship work the job's ceiling is lifted by the best of the ships sent (1.78.0); on foot it stays at 90%.
  const ceil = R.ODDS.ceiling + (m.main === 'piloting' && ships.length ? Math.max(...ships.map((x) => liftOf(x, m.wing ? 'arms' : null))) : 0);
  return { odds: r3(clamp(raw, R.ODDS.floor, ceil)), raw: r3(raw), parts: rounded(parts), fit, ceil: r3(ceil) };
}

/**
 * Getting in, and getting out: the pilot against the job's level, and the hull for the approach. A quiet approach
 * wants cargo room and an Evasion pilot, a loud one a fighter and a Combat pilot; a general hull is neutral, and a
 * team flying only the opposite kind pays for it. A better hull helps, a damaged one costs, an agent who is running
 * hot is watched for, and a pilot in a ship they know has an edge. The pilot is whoever flies the ship the riskiest
 * job rides in (1.76.0, `flyers`); with no seats given, the team's best pilot, as before.
 */
export function transitOdds(s, offer, agents, ships, assignments = [], flyers = null) {
  const m = R.MISSIONS[offer.kind];
  const level = offer.level || 0;
  const f = flyers || (assignments.length ? flyersFor(s, offer, agents, assignments, leadIn(s, agents, m.main)) : null);
  const pilot = f && f.pilot ? f.pilot : null;
  const want = R.TRANSIT.hullRole[m.approach];
  const other = want === 'battle' ? 'smuggler' : 'battle';
  const roles = ships.map((x) => R.HULLS[x.hull].role);
  const fit = roles.includes(want) ? 'good' : roles.includes(other) ? 'poor' : 'neutral';
  const suited = ships.filter((x) => R.HULLS[x.hull].role !== other);
  const hot = agents.reduce((n, a) => n + Math.min(R.HEAT.capMember, Math.max(0, (a.heat || 0) - R.HEAT.free) * R.HEAT.perDegree), 0);
  // Their own ship (1.77.0): a pilot flying it gets more than one who merely knows the ship.
  const theirs = !!f && Object.entries(f.pilots).some(([shipId, agentId]) => { const x = ships.find((y) => y.id === shipId); return !!x && x.owner === agentId; });
  // A pilot in a ship they know: whoever flies each ship, against that ship.
  const knows = (f ? Object.entries(f.pilots).map(([shipId, agentId]) => ({ agentId, shipId })) : assignments).some((p) => {
    const a = agents.find((x) => x.id === p.agentId);
    const flown = a && a.flown ? a.flown[p.shipId] : null;
    return !!flown && flown.n >= R.SHIPS.trusty.agentMissions;
  });
  const old = ships.some((x) => !!x.record && x.record.missions >= R.SHIPS.trusty.shipMissions);
  // The ship the riskiest job rides in, flown by the pilot measured here (1.78.0): its fittings and its ceiling count.
  const leadShip = (f && f.pilot ? ships.find((x) => f.pilots[x.id] === f.pilot.id) : null) || ships[0] || null;
  const parts = {
    base: R.TRANSIT.base[offer.risk],
    pilot: (pilot ? clamp(rankFor(s, pilot, 'piloting', agents.length) - level, -R.LEVEL.gapCap, R.LEVEL.gapCap) : gapOf(s, agents, 'piloting', level)) * R.TRANSIT.perRank,
    edge: (pilot ? pilot.spec === R.TRANSIT.edgeSpec[m.approach] : agents.some((a) => a.spec === R.TRANSIT.edgeSpec[m.approach])) ? R.TRANSIT.edge : 0,
    fit: R.TRANSIT.fit[fit],
    tier: suited.length ? Math.max(...suited.map(tierOf)) * tierBonus(s) : 0,
    condition: worstBandOdds(ships),
    heat: -Math.min(R.HEAT.capTeam, hot),
    trusty: (theirs ? R.SHIPS.theirs.edge : knows ? R.SHIPS.trusty.agent : 0) + (old ? R.SHIPS.trusty.ship : 0),
    speed: leadShip ? fitOf(leadShip).speed * R.FITTINGS.points : 0,   // heat sinks and thrusters (1.78.0)
  };
  const raw = total(parts);
  const ceil = R.ODDS.ceiling + liftOf(leadShip, 'speed');
  return { odds: r3(clamp(raw, R.ODDS.floor, ceil)), raw: r3(raw), parts: rounded(parts), fit, ceil: r3(ceil) };
}

/**
 * The whole mission for a team: each phase's chance, the chance the job succeeds and the chance everyone gets out
 * clean. The two headline figures assume the plain answers: press on when seen, cut losses, no going for more.
 */
export function missionOdds(s, offer, agents, ships, assignments = [], point = null, asked = null) {
  const lead = (point && agents.includes(point) ? point : null) || leadIn(s, agents, R.MISSIONS[offer.kind].main);
  const flyers = assignments.length ? flyersFor(s, offer, agents, assignments, lead, asked) : null;
  const job = teamOdds(s, offer, agents, ships, lead);
  const move = transitOdds(s, offer, agents, ships, assignments, flyers);
  const pIn = move.odds;
  const pJob = job.odds;
  const pJobSeen = clamp(job.raw + R.CASCADE.seenJob, R.ODDS.floor, job.ceil);
  const out = (seen, failed) => clamp(move.raw + (seen ? R.CASCADE.seenOut : 0) + (failed ? R.CASCADE.failedJobOut : 0), R.ODDS.floor, move.ceil);
  const win = pIn * pJob + (1 - pIn) * pJobSeen;
  const clean = pIn * (pJob * out(false, false) + (1 - pJob) * out(false, true))
    + (1 - pIn) * (pJobSeen * out(true, false) + (1 - pJobSeen) * out(true, true));
  return { win: r3(win), clean: r3(clean), in: move, job, out: move, flyers };
}

/** Seat a set of agents in the ready ships, the hull the mission wants first. Null when they do not all fit. */
function seatIn(agents, ships, wanted) {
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
/** The best chance the ready roster could give one mission, with its best agent on the riskiest job. Null when nobody can go. */
export function bestFor(s, offer) {
  const def = R.MISSIONS[offer.kind];
  const ready = s.agents.filter((x) => x.status === 'ready' && !x.reserve);
  const ships = s.ships.filter((x) => x.status === 'ready');
  const wanted = [def.hull, R.TRANSIT.hullRole[def.approach]].filter((r) => r && r !== 'any');
  let best = null;
  for (let mask = 1; mask < 1 << ready.length; mask++) {
    const agents = ready.filter((_, i) => mask & (1 << i));
    if (agents.length > R.TEAM_CAP) continue;
    const seated = seatIn(agents, ships, wanted);
    if (!seated) continue;
    const { win } = missionOdds(s, offer, agents, seated.ships, seated.assignments, leadIn(s, agents, def.main));
    if (best == null || win > best) best = win;
  }
  return best;
}
/**
 * Long odds: even the best team the ready roster could field on this mission gets "Could get lucky, I suppose"
 * ('unsure') or "NO WAY" ('no') from the master. Null otherwise, and for the special work that pays in what it fixes.
 */
export function longOddsOf(s, offer) {
  if (!offer || R.MISSIONS[offer.kind].special) return null;
  const best = bestFor(s, offer);
  if (best == null) return null;
  const read = readOf(s, best, offer.noise ? offer.noise.win : 0);
  return read < R.LONG_ODDS.under ? verdictOf(read) : null;
}

/** What is for a team and what is against it, without the figures: each part that moves the odds, which way, and roughly how much. */
const reasons = (parts) => Object.entries(parts).filter(([key, v]) => key !== 'base' && v !== 0).map(([key, v]) => ({
  key, side: v > 0 ? 'for' : 'against', size: Math.abs(v) >= R.READ.strong ? 'strong' : Math.abs(v) < R.READ.slight ? 'slight' : 'plain',
}));
/** The master's read of a team on a mission: the two headline figures, each off by the mission's own error. */
const readFor = (s, o, noise) => ({ win: readOf(s, o.win, noise && noise.win), clean: readOf(s, o.clean, noise && noise.clean), margin: readMargin(s), by: readBy(s) });

/**
 * What the commander is told about a team, before anyone is sent: the master's word on its chances (never a figure),
 * and what is for it and against it. The read behind the word, the true figures and what they are made of go out
 * only to a simulation's debug view.
 */
export function preview(s, team, { debug = false } = {}) {
  const c = teamCheck(s, team);
  if (!c.offer || !c.agents.length) return { ok: false, problems: c.problems, read: null, reasons: null, odds: null, clean: null, phases: null, fee: 0, flyers: null };
  const o = missionOdds(s, c.offer, c.agents, c.ships, team.assignments, c.riskiest, team.pilots);
  const figures = readFor(s, o, c.offer.noise);
  const out = {
    ok: c.problems.length === 0, problems: c.problems, fee: c.fee, flyers: c.flyers.pilots,
    read: { ...readWords(figures), grade: readQuality(s) }, reasons: { move: reasons(o.in.parts), job: reasons(o.job.parts) },
    odds: null, clean: null, phases: null,
  };
  if (debug && s.mode === 'sim') {
    const phase = (p) => ({ odds: p.odds, parts: p.parts, fit: p.fit });
    Object.assign(out.read, { win: figures.win, clean: figures.clean, margin: figures.margin });
    Object.assign(out, { odds: o.win, clean: o.clean, phases: { in: phase(o.in), job: phase(o.job), out: phase(o.out) } });
  }
  return out;
}

// ---- sending, and passing ----

const phaseSeconds = (m, phase) => Math.round(m.seconds * R.PHASE_SHARE[phase]);
function startPhase(m, phase, at) {
  m.phase = phase;
  m.phaseEndsAt = at + phaseSeconds(m, phase);
}

export function sendTeam(s, team) {
  if (!atBay(s)) return 'Teams are sent while docked at Bay 42a.';
  // Sending teams is one action, however many go (1.83.0): once one has gone, more can go on the rest of the board
  // while the commander is still at this dock.
  const more = sendingOpen(s);
  if (!more && !actionOpen(s)) return gateReason(s);
  const c = teamCheck(s, team);
  if (c.problems.length) return c.problems[0];
  const offer = c.offer;
  const def = R.MISSIONS[offer.kind];
  const assignments = team.assignments.map((a) => ({ agentId: a.agentId, shipId: a.shipId }));
  const o = missionOdds(s, offer, c.agents, c.ships, assignments, c.riskiest, team.pilots);
  const noise = offer.noise || { win: 0, clean: 0 };
  const form = Object.fromEntries(c.agents.map((a) => [a.id, formOf(s, a, c.agents.length)]));
  const longOdds = longOddsOf(s, offer);   // judged now, on everyone who is ready, the team included
  const now = s.clock.playSeconds;
  if (c.fee) pay(s, -c.fee, `The 07 on ${aJob(def.name)}`);
  s.ids.mission += 1;
  const m = {
    id: `m${s.ids.mission}`, seq: s.ids.mission, kind: offer.kind, risk: offer.risk, level: offer.level || 0, approach: def.approach,
    profile: isHighProfile(offer.kind, offer.risk) ? 'high' : 'quiet', target: offer.target || null,
    giver: offer.giver || null, against: offer.against || null,   // who it is for and against (1.80.0)
    seconds: offer.seconds, sentAt: now, sentDay: s.clock.day,
    assignments,
    riskiest: c.riskiest.id,
    pilots: c.flyers.pilots,                                  // who flies each ship (1.76.0)
    pilot: c.flyers.pilot ? c.flyers.pilot.id : null,         // and the one getting in and out is measured on
    // How that pilot stood against the job when they left (1.77.0): it softens or sharpens a bad way out.
    flying: c.flyers.pilot ? {
      gap: clamp(rankFor(s, c.flyers.pilot, 'piloting', c.agents.length) - (offer.level || 0), -R.LEVEL.gapCap, R.LEVEL.gapCap),
      specialist: c.flyers.pilot.spec === R.TRANSIT.edgeSpec[def.approach],
      own: c.ships.some((x) => x.owner === c.flyers.pilot.id && c.flyers.pilots[x.id] === c.flyers.pilot.id),
    } : null,
    odds: o.win, clean: o.clean,                              // the two headline figures as sent, true: the dice and the rules go by these
    read: readFor(s, o, noise),                               // and what the commander was told of them
    noise: { win: noise.win || 0, clean: noise.clean || 0 },  // this mission's error, for what the master says of it later
    form,                                                     // the form each agent was sent in, in ranks
    // For the debrief's account of what counted: what the chances were made of when the team left, who was behind
    // each part, and (as they are made) the rolls that decided each phase.
    parts: { job: o.job.parts, move: o.in.parts },
    cast: castOf(s, offer, c.agents, c.ships, c.riskiest, assignments, { form, pilot: c.flyers.pilot }),
    rolls: {},
    longOdds,                                                 // 'unsure' or 'no' when this was long odds for the roster: a win pays for certain
    chance: { in: o.in.odds, job: o.job.odds, out: o.out.odds },
    raw: { in: o.in.raw, job: o.job.raw, out: o.out.raw },    // before what happens on the way shifts them
    ceil: { in: o.in.ceil, job: o.job.ceil, out: o.out.ceil }, // the most each phase can be, as the ships sent set it (1.78.0)
    fit: o.job.fit,
    phase: 'in', phaseEndsAt: 0,
    track: { in: null, job: null, out: null },                // each phase's result, shown as it happens
    mods: { job: 0, out: 0, harm: 1, pay: 1, learn: 1, noDeath: false },
    pending: null,                                            // the question the team is holding on, if any
    aborted: false, beats: [], status: 'out', result: null, debrief: null,
  };
  startPhase(m, 'in', now);
  s.missions.push(m);
  for (const a of c.agents) {
    a.status = 'out';
    if (a.reserve) continue;
    // The job wears on them from the moment they leave, most on whoever takes the riskiest part of it.
    a.load = Math.min(R.FORM.loadCap, (a.load || 0) + R.FORM.load[offer.risk] + (a.id === c.riskiest.id ? R.FORM.load.riskiest : 0));
    a.lastJobDay = s.clock.day;
    a.workedToday = true;
  }
  for (const x of c.ships) x.status = 'out';
  const index = s.board.offers.indexOf(offer);
  const felt = o.job.fit !== 'neutral' ? o.job.fit : o.in.fit;
  const shipOf = (a) => c.ships.find((x) => x.id === assignments.find((p) => p.agentId === a.id).shipId);
  const feel = (a) => sentMood(a, { riskiest: a.id === c.riskiest.id, ship: shipOf(a), fit: felt });
  const sent = c.agents.map((a) => a.id);
  // The first team from a dock is its action; whoever stays home is seen to when the commander leaves (people.js).
  if (more) alsoSent(s, sent, feel);
  else useAction(s, { sent, feel, sending: true });
  // Their own ship (1.77.0): flying it pleases them; someone else flying it, they mind.
  for (const x of c.ships) {
    const owner = x.owner ? s.agents.find((a) => a.id === x.owner) : null;
    if (owner) nudge(owner, c.flyers.pilots[x.id] === owner.id ? R.MOOD.ownShip : R.MOOD.shipTaken, 'ownShip');
  }
  // The rest of the board stays up while the commander is at this dock (1.83.0); what is not taken goes when they leave.
  if (s.board.offers.length > 1) s.board.offers.splice(index, 1);
  else s.board = null;
  s.stats.missionsSent += 1;
  say(s, 'mission', `${listNames(c.agents.map((a) => a.name))} sent on ${aJob(def.name)}: ${offer.risk} risk, about ${offer.seconds / 60} min of play time.`);
  return null;
}

export function passMission(s) {
  if (!atBay(s)) return 'The board is at Bay 42a.';
  // After a team has gone from this dock, passing lets the rest of the board go: the action is already spent (1.83.0).
  if (sendingOpen(s)) {
    s.board = null;
    say(s, 'mission', 'You let the rest of the board go.');
    return null;
  }
  if (!actionOpen(s)) return gateReason(s);
  if (!s.board) return 'No mission is on the board.';
  say(s, 'mission', "You passed on what the board had. That was this dock's action.");
  useAction(s, { all: true });
  s.board = null;
  s.stats.missionsPassed += 1;
  return null;
}

// ---- a mission's three phases ----

const beat = (m, text) => { m.beats.push(text); };
/** A roll that decides a phase, kept on the mission beside its chance so the debrief can say how close it was. */
function rolled(s, m, key, chance, what) {
  const hit = roll(s, chance, what);
  if (!m.rolls) m.rolls = {};
  m.rolls[key] = { chance: r3(chance), value: s.log[s.log.length - 1].value, hit };
  return hit;
}
function jobLine(m, won, lead) {
  const pool = won ? R.DEBRIEF.success : R.DEBRIEF.failure;
  return pool[m.seq % pool.length].replace('{kind}', R.MISSIONS[m.kind].name.toLowerCase()).replace('{lead}', lead);
}
const leadName = (s, m) => {
  const a = s.agents.find((x) => x.id === m.riskiest);
  return a ? a.name : 'The team';
};
/** The one agent on a job sent alone, by name; null for a team. A team is "they"; one agent is their name (1.77.0). */
const soloName = (s, m) => {
  if (!m.assignments || m.assignments.length !== 1) return null;
  const a = s.agents.find((x) => x.id === m.assignments[0].agentId);
  return a ? a.name : null;
};
/** Who flew the team in and out, by name: null for a team sent before pilots were named. */
const flyerName = (s, m) => {
  const a = m.pilot ? s.agents.find((x) => x.id === m.pilot) : null;
  return a ? a.name : null;
};

/** Play time has moved: each team out runs the phases whose time is up, oldest first. */
export function settleMissions(s) {
  const now = s.clock.playSeconds;
  for (;;) {
    const next = s.missions
      .filter((m) => m.status === 'out' && !m.pending && m.phaseEndsAt <= now)
      .sort((a, b) => a.phaseEndsAt - b.phaseEndsAt || a.seq - b.seq)[0];
    if (!next) break;
    runPhase(s, next, next.phaseEndsAt);
  }
}

/** One phase's time is up: roll it. A phase that goes wrong raises a question, and the mission holds on it. */
function runPhase(s, m, at) {
  const def = R.MISSIONS[m.kind];
  const label = `${def.name} ${m.id}`;
  if (m.phase === 'in') {
    if (roll(s, capAt(m, 'in', m.raw.in), `${label}: gets in unseen`)) {
      m.track.in = 'clean';
      const flyer = flyerName(s, m);
      const us = soloName(s, m) ? '' : ' them';
      if (def.approach === 'quiet') beat(m, flyer ? `${flyer} flew${us} in quietly, unseen.` : 'In quietly, and unseen.');
      else beat(m, flyer ? `${flyer} flew${us} in hard and fast, before anyone could set up.` : 'In hard and fast, before anyone could set up.');
      if (roll(s, R.EVENTS.openingChance, `${label}: an opening`)) { ask(s, m, 'opening', at); return; }
      if (dareCheck(s, m, at, label)) return;
      startPhase(m, 'job', at);
    } else {
      m.track.in = 'seen';
      const flyer = flyerName(s, m);
      const solo = soloName(s, m);
      beat(m, solo ? `${solo} was seen going in.` : flyer ? `They were seen going in, with ${flyer} flying.` : 'They were seen going in.');
      ask(s, m, 'seen', at);
    }
    return;
  }
  if (m.phase === 'job') {
    if (rolled(s, m, 'job', capAt(m, 'job', m.raw.job + m.mods.job), `${label}: the job`)) {
      m.track.job = 'won';
      beat(m, jobLine(m, true, leadName(s, m)));
      startPhase(m, 'out', at);
    } else {
      ask(s, m, 'wrong', at);
    }
    return;
  }
  if (m.phase === 'out') {
    if (roll(s, capAt(m, 'out', m.raw.out + m.mods.out), `${label}: gets out clean`)) {
      m.track.out = 'clean';
      const flyer = flyerName(s, m);
      beat(m, flyer ? `${flyer} flew${soloName(s, m) ? '' : ' them'} out clean.` : 'Out clean.');
      finish(s, m, false, at);
    } else {
      ask(s, m, 'hot', at);
    }
    return;
  }
  // Lying low is over: they move, with what is left of the heat.
  m.track.out = 'cooled';
  finish(s, m, true, at);
}

/**
 * After a clean entry with no opening, the boldest on the team may want to push the job a step riskier (1.77.0):
 * low to medium, medium to high. The most daring ask the commander; some of them do not wait for an answer. Never on
 * high-risk work, and never on the bay's own special work. Returns true when the mission is now holding or moved on.
 */
function dareCheck(s, m, at, label) {
  if (m.risk === 'high' || R.MISSIONS[m.kind].special) return false;
  const { agents } = teamOf(s, m);
  const bold = agents.filter((a) => !a.reserve && a.traits && (a.traits.daring || 0) > 0)
    .map((a) => ({ a, p: R.DARING.chance[a.traits.daring] * (a.id === m.riskiest ? R.DARING.riskiest : 1) }))
    .sort((x, y) => y.p - x.p)[0];
  if (!bold || !roll(s, bold.p, `${label}: ${bold.a.name} wants to push it further`)) return false;
  m.dare = bold.a.id;
  if (bold.a.traits.daring >= R.DARING.unaskedFrom && roll(s, R.DARING.unasked, `${label}: ${bold.a.name} does not wait for an answer`)) {
    raiseRisk(m);
    beat(m, `${bold.a.name} pushed it further without waiting for your word: this is ${m.risk}-risk work now.`);
    startPhase(m, 'job', at);
    return true;
  }
  ask(s, m, 'daring', at);
  return true;
}
/** A step riskier: the job and the way out are as hard as the riskier work's, and its harm, pay and learning follow. */
function raiseRisk(m) {
  const from = m.risk;
  const to = from === 'low' ? 'medium' : 'high';
  m.mods.job += R.ODDS.base[to] - R.ODDS.base[from];
  m.mods.out += R.TRANSIT.base[to] - R.TRANSIT.base[from];
  m.risk = to;
  m.raisedFrom = from;
  if (isHighProfile(m.kind, to)) m.profile = 'high';
}

/** Raise a question. The mission holds until decide() answers it: nothing happens to the team in the meantime. */
function ask(s, m, key, at) {
  const def = R.MISSIONS[m.kind];
  const kind = def.name.toLowerCase();
  const { agents } = teamOf(s, m);
  const names = listNames(agents.map((a) => a.name));
  const one = agents.length === 1;
  let q;
  if (key === 'seen') {
    const skill = def.approach === 'quiet' ? 'combat' : 'stealth';
    const chance = r3(chanceOf(R.ODDS.base[m.risk] + gapOf(s, agents, skill, m.level, m.form) * R.ODDS.perRankMain));
    q = {
      key, title: 'Seen going in', text: `${names} ${one ? 'was' : 'were'} seen on the way in to the ${kind}.`, chance,
      choices: [
        { id: 'press', label: 'Press on', note: `The job is ${pts(R.CASCADE.seenJob)} points harder and the way out ${pts(R.CASCADE.seenOut)}.` },
        { id: 'adapt', label: def.approach === 'quiet' ? 'Go in loud instead' : 'Find a quieter way in', chance,
          note: `Leans on ${R.SKILLS[skill].name}. If it works, the job is no harder. If it fails, the job is ${pts(R.EVENTS.adapt.failJob)} points harder and a bad exit hurts more.` },
        { id: 'abort', label: one ? `Pull ${names} out` : 'Pull them out', coins: R.COINS.pullOut, note: `The mission is dropped. ${one ? `${names} comes` : 'They come'} straight back, by an easier and gentler way out, and nobody dies.` },
      ],
    };
  } else if (key === 'opening') {
    q = {
      key, title: 'An opening', text: `${names} got in clean, and there is more here than the brief said.`,
      choices: [
        { id: 'stick', label: 'Stick to the job', note: 'Nothing changes.' },
        { id: 'more', label: 'Go for more', note: `The job is ${pts(R.EVENTS.more.job)} points harder. If it is won, it brings twice the salvage, a coin is twice as likely, and everyone learns 50% more.` },
      ],
    };
  } else if (key === 'daring') {
    const bold = agents.find((a) => a.id === m.dare) || agents[0];
    const to = m.risk === 'low' ? 'medium' : 'high';
    q = {
      key, title: `${bold.name} wants to push it further`, text: `${bold.name} wants to take the ${kind} further than the brief: it would be ${to}-risk work.`,
      choices: [
        { id: 'let', label: 'Let them', note: `The job and the way out get as hard as ${to}-risk work. Won, it pays and teaches as ${to}-risk work does.${to === 'high' ? ' On a bad way out, someone may not come back.' : ' A bad way out hurts more.'}` },
        { id: 'rein', label: 'Rein them in', note: `Nothing changes. ${bold.name} will not like it.` },
      ],
    };
  } else if (key === 'wrong') {
    const chance = r3(capAt(m, 'job', m.raw.job + m.mods.job + R.EVENTS.push.job));
    q = {
      key, title: 'It is going wrong', text: `The ${kind} is going wrong.`, chance,
      choices: [
        { id: 'cut', label: 'Cut losses', note: `The job fails. The way out is ${pts(R.CASCADE.failedJobOut)} points harder, and a failed mission costs: heat, wear, and exposure for the bay.` },
        { id: 'push', label: 'Push through', chance, note: `One more try. If that fails too, the way out is ${pts(R.EVENTS.push.failOut)} points harder and a bad exit hurts more.` },
      ],
    };
  } else {
    const deadly = !m.mods.noDeath && deathTable(m) != null;
    q = {
      key: 'hot', title: 'The way out is hot', text: `${names} cannot get out clean.`,
      choices: [
        { id: 'run', label: 'Run it', note: `${one ? `${names} takes` : 'They take'} their chances: injuries, an arrest, and a damaged or destroyed ship are all possible${deadly ? `, and on this mission ${one ? `${names} may` : 'someone may'} not come back` : ''}.` },
        { id: 'low', label: 'Lie low', minutes: Math.round(m.seconds * R.EVENTS.lieLow.share / 60), note: `${one ? `${names} goes` : 'They go'} to ground first. Half the harm on the way out.` },
        { id: 'buy', label: 'Buy a way out', coins: R.COINS.wayOut, note: 'Everyone comes home clean.' },
      ],
    };
  }
  m.pending = { ...q, at };
  s.stats.questions += 1;
  say(s, 'question', `${names} ${one ? 'needs' : 'need'} your word: ${q.title.toLowerCase()} on the ${kind}.`);
}

/** The commander's answer to a team's question. It can be given from anywhere; the mission moves on from now. */
export function decide(s, input) {
  const m = s.missions.find((x) => x.id === (input && input.missionId));
  if (!m || m.status !== 'out' || !m.pending) return 'That team is not waiting on an answer.';
  const q = m.pending;
  const pick = q.choices.find((c) => c.id === String(input.choice || ''));
  if (!pick) return 'That is not one of the choices.';
  if (pick.coins != null && s.coins < pick.coins) return `That costs ${coinWord(pick.coins)}.`;
  const def = R.MISSIONS[m.kind];
  const label = `${def.name} ${m.id}`;
  const now = s.clock.playSeconds;
  const solo = soloName(s, m); // one agent alone is named, not "them"
  m.pending = null;
  switch (`${q.key}:${pick.id}`) {
    case 'seen:press':
      m.mods.job += R.CASCADE.seenJob;
      m.mods.out += R.CASCADE.seenOut;
      beat(m, `You had ${solo || 'them'} press on.`);
      startPhase(m, 'job', now);
      break;
    case 'seen:adapt':
      if (roll(s, q.chance, `${label}: the change of approach works`)) {
        m.mods.out += R.EVENTS.adapt.passOut;
        beat(m, `${solo || 'They'} changed the approach, and it worked.`);
      } else {
        m.mods.job += R.EVENTS.adapt.failJob;
        m.mods.out += R.EVENTS.adapt.failOut;
        m.mods.harm *= R.EVENTS.adapt.failHarm;
        beat(m, `${solo || 'They'} changed the approach, and it made things worse.`);
      }
      startPhase(m, 'job', now);
      break;
    case 'seen:abort':
      pay(s, -pick.coins, `Pulled a team out of ${aJob(def.name)}`);
      m.aborted = true;
      m.track.job = 'dropped';
      m.mods.noDeath = true;
      m.mods.harm *= R.EVENTS.abort.harm;
      beat(m, `You pulled ${solo || 'them'} out.`);
      if (roll(s, capAt(m, 'out', m.raw.out + R.EVENTS.abort.out), `${label}: pulled out clean`)) {
        m.track.out = 'clean';
        beat(m, 'Out clean.');
        finish(s, m, false, now);
      } else {
        m.track.out = 'hot';
        beat(m, 'The way home was rough all the same.');
        finish(s, m, true, now);
      }
      break;
    case 'opening:stick':
      startPhase(m, 'job', now);
      break;
    case 'opening:more':
      m.mods.job += R.EVENTS.more.job;
      m.mods.pay *= R.EVENTS.more.pay;
      m.mods.learn *= R.EVENTS.more.learn;
      beat(m, `There was more there than the brief said, and ${solo || 'they'} went for it.`);
      startPhase(m, 'job', now);
      break;
    case 'daring:let': {
      const bold = s.agents.find((a) => a.id === m.dare);
      raiseRisk(m);
      beat(m, `${bold ? bold.name : 'One of them'} wanted to push it further, and you let them: this became ${m.risk}-risk work.`);
      startPhase(m, 'job', now);
      break;
    }
    case 'daring:rein': {
      const bold = s.agents.find((a) => a.id === m.dare);
      if (bold && bold.traits) nudge(bold, R.MOOD.reined[bold.traits.daring || 0], 'reined');
      beat(m, `${bold ? bold.name : 'One of them'} wanted to push it further. You reined them in.`);
      startPhase(m, 'job', now);
      break;
    }
    case 'wrong:cut':
      m.track.job = 'failed';
      m.mods.out += R.CASCADE.failedJobOut;
      beat(m, jobLine(m, false, leadName(s, m)));
      startPhase(m, 'out', now);
      break;
    case 'wrong:push':
      if (rolled(s, m, 'push', q.chance, `${label}: pushing through`)) {
        m.track.job = 'won';
        beat(m, `It was going wrong. ${solo || 'They'} pushed through, and it held.`);
      } else {
        m.track.job = 'failed';
        m.mods.out += R.EVENTS.push.failOut;
        m.mods.harm *= R.EVENTS.push.failHarm;
        beat(m, `It was going wrong. ${solo || 'They'} pushed, and it broke.`);
      }
      startPhase(m, 'out', now);
      break;
    case 'hot:run':
      m.track.out = 'hot';
      beat(m, `The way out was hot, and ${solo || 'they'} ran it.`);
      finish(s, m, true, now);
      break;
    case 'hot:low':
      m.track.out = 'low';
      m.mods.harm *= R.EVENTS.lieLow.harm;
      m.phase = 'low';
      m.phaseEndsAt = now + Math.round(m.seconds * R.EVENTS.lieLow.share);
      beat(m, `The way out was hot. ${solo || 'They'} went to ground to let it cool.`);
      break;
    case 'hot:buy':
      pay(s, -pick.coins, `Bought a team a way out of ${aJob(def.name)}`);
      m.track.out = 'bought';
      beat(m, `The way out was hot. You bought ${solo || 'them'} a way through.`);
      finish(s, m, false, now);
      break;
    default:
      m.pending = q;
      return 'That is not one of the choices.';
  }
  return null;
}

/**
 * What the pilot does to a bad way out (1.77.0): the harm is this times what it would be, smaller for each rank the
 * pilot was over the job when they left (a specialist counting one more), larger for each rank under. 1 for a team
 * sent before pilots counted.
 */
export function steadyOf(m) {
  const f = m && m.flying;
  if (!f) return 1;
  return clamp(1 - R.TRANSIT.steady.perRank * (f.gap + (f.specialist ? R.TRANSIT.steady.specialist : 0) + (f.own ? R.SHIPS.theirs.steady : 0)), R.TRANSIT.steady.floor, R.TRANSIT.steady.ceiling);
}

/** Which death table a mission is under, if any: high-risk work, or a team sent well against the odds. */
function deathTable(m) {
  return m.risk === 'high' ? R.HARM.death.high : m.odds < R.HARM.againstOddsBelow ? R.HARM.death.againstOdds : null;
}

/** How far under the job an agent is in the best of what the job asks of them: the further under, the likelier they are hurt. */
function underJob(s, a, m) {
  const def = R.MISSIONS[m.kind];
  const best = Math.max(...[def.main, def.second, 'piloting'].filter(Boolean).map((k) => rankFor(s, a, k, m.assignments.length, m.form)));
  return clamp(1 + R.HARM.perRankUnder * ((m.level || 0) - best), R.HARM.gapFloor, R.HARM.gapCeiling);
}

/**
 * The team is home. `harm` says whether the way out went wrong: only then can anyone be hurt or picked up, a ship be
 * damaged or destroyed or, where the job allows it, someone not come back. A failed job adds to all of it, and can
 * cost gear even with a clean way out. The accounting is sealed here and lands at the debrief.
 *
 * `at` is the play time they got home (1.84.0): the end of their last phase, or the moment of the answer that brought
 * them home. It is kept with a running count of teams home, so debriefs can be listed in the order teams came back.
 */
function finish(s, m, harm, at) {
  const def = R.MISSIONS[m.kind];
  const label = `${def.name} ${m.id}`;
  const { agents, ships } = teamOf(s, m);
  const won = m.track.job === 'won';
  const failed = !won && !m.aborted;
  const high = m.profile === 'high';
  const shipFor = (a) => {
    const p = m.assignments.find((x) => x.agentId === a.id);
    return p ? ships.find((x) => x.id === p.shipId) || null : null;
  };

  // The heat this mission puts on each agent.
  const cut = R.HEAT.missionCut[lvl(s, 'cover')];
  const heat = {};
  for (const a of agents) {
    let h = 0;
    if (high) h += R.HEAT.highProfile + (a.id === m.riskiest ? R.HEAT.riskiest : 0);
    if (failed) h += R.HEAT.failed;
    if (m.track.in === 'seen') h += R.HEAT.seen;
    const ship = shipFor(a);
    if (ship && isFlashy(ship)) h += R.HEAT.flashy;
    if (hotHeaded(a)) h += R.PAYBACK.heat; // set on a score and not yet hardened: not careful about it (1.76.0)
    heat[a.id] = Math.max(0, h - cut);
  }

  const injured = [];
  const shipsLost = [];
  const shipDamage = [];
  const arrested = [];
  let dead = null;
  if (harm) {
    // A good pilot gets them out of trouble in better shape; a poor one, in worse (1.77.0).
    const steady = steadyOf(m);
    const worse = (failed ? R.HARM.failedJob : 1) * m.mods.harm * steady;
    for (const a of agents) {
      const suit = a.gear.suit.damaged ? 1 : 1 - R.GEAR.suitPerGrade * (a.gear.suit.grade - R.GEAR.start);
      // The ship they rode in (1.78.0): one in poor shape brings its crew back hurt more often, shields less often.
      const hull = shipFor(a);
      const rode = hull ? R.SHIPS.bandLoss[bandOf(hull.condition)] * protectOf(hull) : 1;
      const ch = clamp(R.HARM.injury[m.risk] * worse * (a.id === m.riskiest ? R.HARM.riskiestJob : 1) * underJob(s, a, m) * suit * rode, 0, 0.95);
      if (roll(s, ch, `${label}: ${a.name} injured`)) injured.push(a.id);
    }
    for (const x of ships) {
      // Shields, and a higher tier, make a ship harder to destroy (1.78.0).
      const lost = clamp(R.HARM.shipLost[m.risk] * worse * R.SHIPS.bandLoss[bandOf(x.condition)] * protectOf(x) * sturdyOf(x), 0, 0.95);
      if (roll(s, lost, `${label}: ${x.name} destroyed`)) { shipsLost.push(x.id); continue; }
      const hit = clamp(R.SHIPS.damageChance[m.risk] * (failed ? R.SHIPS.damageFailed : 1) * m.mods.harm * steady * protectOf(x), 0, 0.95);
      if (roll(s, hit, `${label}: ${x.name} damaged`)) shipDamage.push({ shipId: x.id, loss: rollInt(s, R.SHIPS.damage[0], R.SHIPS.damage[1], `${label}: how badly ${x.name} is damaged`) });
    }
    // Everyone aboard a destroyed ship comes back hurt.
    for (const a of m.assignments) if (shipsLost.includes(a.shipId) && !injured.includes(a.agentId)) injured.push(a.agentId);
    // One death at most. Outside high-risk work it takes a team sent in well against the odds. What halves the harm
    // halves this too (1.76.0): lying low, as the choice says. A ship in poor shape makes it likelier, as it does a
    // ship being lost, and so does a poor pilot; a good one, less (1.77.0). When a ship is destroyed, it falls on
    // someone aboard it.
    const table = m.mods.noDeath ? null : deathTable(m);
    // And the least protected ship sent, by its shields (1.78.0).
    const shape = ships.length ? Math.max(...ships.map((x) => R.SHIPS.bandLoss[bandOf(x.condition)])) * Math.max(...ships.map(protectOf)) : 1;
    if (table && agents.length && roll(s, clamp((won ? table.won : table.failed) * m.mods.harm * steady * shape, 0, 0.95), `${label}: a death`)) {
      const wreck = agents.filter((a) => { const x = shipFor(a); return !!x && shipsLost.includes(x.id); });
      const pool = wreck.length ? wreck : agents;
      const who = rollPick(s, pool, pool.map((a) => (a.id === m.riskiest ? R.HARM.deathWeight.riskiest : R.HARM.deathWeight.other)), `${label}: who`, (a) => a.name);
      dead = who.id;
    }
    // An agent who is running hot is the one they are looking for.
    for (const a of agents) {
      if (a.id === dead) continue;
      // Against a faction that is wary of the organization, or worse, its people are looking (1.80.0).
      const ch = clamp((R.HEAT.arrest.base + R.HEAT.arrest.perDegree * (a.heat + heat[a.id])) * (failed ? R.HEAT.arrest.failed : 1) * m.mods.harm * arrestFactor(s, m.against), 0, 0.9);
      if (roll(s, ch, `${label}: ${a.name} picked up`)) arrested.push(a.id);
    }
  }

  // Gear takes the knocks of a failed job, and of a bad way out.
  const gearDamage = [];
  const gearChance = failed ? R.GEAR.damage.failed : harm ? R.GEAR.damage.badExit : 0;
  if (gearChance) {
    for (const a of agents) {
      if (a.id === dead) continue;
      const sound = Object.keys(R.GEAR.pieces).filter((p) => !a.gear[p].damaged);
      if (!sound.length || !roll(s, gearChance, `${label}: ${a.name}'s gear damaged`)) continue;
      gearDamage.push({ agentId: a.id, piece: sound.length > 1 ? rollPick(s, sound, sound.map(() => 1), `${label}: which piece`) : sound[0] });
    }
  }

  // What a won job brings: salvage always, and a coin now and then, likelier the higher the job's level.
  let coins = 0;
  let salvage = 0;
  if (won && !def.special) {
    // A job for a rival of the aligned faction pays 150% (1.80.0), as 6 coins to 4 on foot.
    const mult = R.REWARD_FIT[m.fit] * m.mods.pay * (m.giver && !isLead(s, m.giver) ? R.REGARD.rivalPay : 1);
    salvage = Math.round(salvageFor(m.kind, m.risk, m.level) * mult);
    const prize = m.risk === 'high' ? R.COINS.agentHighRisk : R.COINS.agentMission;
    if (roll(s, clamp(coinChanceFor(m.kind, m.level) * mult, 0, 1), `${label}: pays ${coinWord(prize)}`)) coins = prize;
  }
  // Against the odds: a job that was long odds for the roster pays for certain when it is won, on top of the roll above.
  const sure = won && !def.special && m.longOdds ? R.LONG_ODDS.prize[m.longOdds] || 0 : 0;
  coins += sure;

  // What it does to the bay's exposure.
  let exposure = (high ? R.EXPOSURE.highProfile : 0) + ships.filter(isFlashy).length * R.EXPOSURE.flashy + arrested.length * R.EXPOSURE.arrest;
  if (failed) exposure += R.EXPOSURE.failed + (high ? R.EXPOSURE.failedHighProfile : 0);

  m.result = {
    success: won, aborted: m.aborted, failed, harm, injured: injured.filter((id) => id !== dead), shipsLost, shipDamage, arrested, gearDamage, dead,
    coins, sure, salvage, heat, exposure, day: s.clock.day,
  };
  m.status = 'back';
  m.backAt = at;
  m.backOrder = s.ids.back = (s.ids.back || 0) + 1;
  m.phase = 'done';
  m.pending = null;
  say(s, 'mission', `The ${def.name.toLowerCase()} team is back. The debrief is waiting at Bay 42a.`);
}

/** The commander salutes one of the fallen at the head of a debrief: it folds to a line there (1.76.0). From anywhere. */
export function salute(s, input) {
  const m = s.missions.find((x) => x.id === (input && input.missionId));
  if (!m || !m.debrief || !m.debrief.lost) return 'There is nobody to salute on that debrief.';
  m.debrief.saluted = true;
  return null;
}

export function collect(s, missionId) {
  if (!atBay(s)) return 'Debriefs are collected at Bay 42a.';
  const m = s.missions.find((x) => x.id === missionId);
  if (!m || m.status !== 'back') return 'That debrief is not waiting.';
  applyResult(s, m);
  refreshSpecials(s); // someone picked up, or an agent now running hot: the board that is up says so
  const done = s.missions.filter((x) => x.status === 'collected');
  if (done.length > KEPT_DEBRIEFS) {
    const drop = new Set(done.slice(0, done.length - KEPT_DEBRIEFS).map((x) => x.id));
    s.missions = s.missions.filter((x) => !drop.has(x.id));
  }
  return null;
}

/** The debrief: what was sealed when the team came home now lands on the agents, the ships, the ledgers and the bay. */
function applyResult(s, m) {
  const def = R.MISSIONS[m.kind];
  const res = m.result;
  const kind = def.name.toLowerCase();
  const pairs = m.assignments.map((a) => ({ agent: s.agents.find((x) => x.id === a.agentId), ship: s.ships.find((x) => x.id === a.shipId) })).filter((p) => p.agent);
  const lines = [...m.beats];
  const team = pairs.map((p) => ({ agent: p.agent.name, ship: p.ship ? p.ship.name : null, riskiest: p.agent.id === m.riskiest, pilot: !!(m.pilots && p.ship && m.pilots[p.ship.id] === p.agent.id) }));

  const outcome = res.aborted ? 'pulled out' : res.success ? 'won' : 'failed';
  const ships = [...new Set(pairs.map((p) => p.ship).filter(Boolean))];
  const ownedLost = []; // a ship that was someone's own, destroyed: once the dead are counted, its owner wants the crew behind it
  for (const ship of ships) {
    ship.record.missions += 1;
    for (const p of pairs) {
      if (p.ship !== ship) continue;
      const f = ship.flownBy[p.agent.id] || { name: p.agent.name, n: 0 };
      ship.flownBy[p.agent.id] = { name: p.agent.name, n: f.n + 1 };
      const g = p.agent.flown[ship.id] || { name: ship.name, n: 0 };
      p.agent.flown[ship.id] = { name: ship.name, n: g.n + 1 };
    }
    // The ship's own record, and whose ship it is becoming (1.77.0).
    const pilotId = m.pilots ? m.pilots[ship.id] : null;
    const flyer = pilotId ? pairs.map((p) => p.agent).find((a) => a.id === pilotId) || null : null;
    const riders = pairs.filter((p) => p.ship === ship && p.agent !== flyer).map((p) => p.agent.name);
    const who = flyer ? ` Flown by ${flyer.name}${riders.length ? `, with ${listNames(riders)}` : ''}.` : riders.length ? ` With ${listNames(riders)}.` : '';
    shipNote(s, ship, `${def.name}, ${m.risk} risk: ${outcome}.${who}`);
    const lost = res.shipsLost.includes(ship.id);
    if (flyer && res.dead !== flyer.id) {
      if (!ship.piloted) ship.piloted = {};
      const n = (ship.piloted[flyer.id] = (ship.piloted[flyer.id] || 0) + 1);
      if (!ship.owner && n >= R.SHIPS.theirs.after && !lost) {
        ship.owner = flyer.id;
        lines.push(`${ship.name} is ${flyer.name}'s ship now.`);
        note(s, flyer, 'ship', `${ship.name} is theirs now.`);
        shipNote(s, ship, `Became ${flyer.name}'s ship.`);
      } else if (ship.owner === flyer.id && !lost && n % R.SHIPS.theirs.againEvery === 0) {
        lines.push(`${flyer.name} brought ${ship.name} home again.`);
      }
    }
    if (lost) {
      const aboard = pairs.filter((p) => p.ship === ship).map((p) => p.agent.name);
      lines.push(`${ship.name} did not come back. Aboard: ${aboard.join(', ')}.`);
      s.wall.push({ kind: 'ship', name: ship.name, detail: R.HULLS[ship.hull].name, day: s.clock.day, text: `Destroyed on ${aJob(def.name)}. Aboard: ${aboard.join(', ')}. ${ship.record.missions} mission${ship.record.missions === 1 ? '' : 's'} flown.` });
      if (ship.owner) ownedLost.push({ ship, wall: s.wall[s.wall.length - 1] });
      s.ships = s.ships.filter((x) => x !== ship);
      s.stats.shipsLost += 1;
    } else {
      const hit = res.shipDamage.find((d) => d.shipId === ship.id);
      lines.push(...tollOn(s, ship, { failed: res.failed, loss: hit ? hit.loss : 0 }));
      if (hit) {
        shipNote(s, ship, `Came home hit, at ${Math.round(ship.condition)}%.`);
        // Their own ship, brought home damaged under someone else: they mind.
        const owner = ship.owner && ship.owner !== pilotId ? s.agents.find((a) => a.id === ship.owner) : null;
        if (owner) nudge(owner, R.MOOD.shipHurt, 'ownShip');
      }
      // Its plaudits, and a specialist hull's nickname (1.79.0).
      lines.push(...shipPlaudits(s, ship, { won: res.success, approach: def.approach, way: m.track.out }));
      ship.status = 'ready';
    }
  }

  // The crew's shared record: everyone on this job has now worked with everyone else on it.
  const crew = pairs.map((p) => p.agent);
  for (let i = 0; i < crew.length; i++) for (let k = i + 1; k < crew.length; k++) bond(s, crew[i], crew[k], { kind: def.name, day: s.clock.day, result: outcome });

  // What the job teaches: the skills it names, and a little Piloting for everyone, since every job is flown to.
  const taught = [[def.main, 'main'], [def.second, 'second']];
  if (def.main !== 'piloting' && def.second !== 'piloting') taught.push(['piloting', 'second']);
  const medical = lvl(s, 'medical') > 0;
  const going = [];
  let lost = null; // the memorial, when someone did not come back: it leads the debrief (1.76.0)
  for (const p of pairs) {
    const a = p.agent;
    a.record.missions += 1;
    if (res.success) a.record.successes += 1;
    if (a.id === m.riskiest) a.record.riskiest += 1;
    if (res.dead === a.id) {
      lost = onDeath(s, a, m, { kind, ship: p.ship });
      s.agents = s.agents.filter((x) => x !== a);
      s.stats.deaths += 1;
      continue;
    }
    a.cleanRun = m.track.out === 'clean' ? a.cleanRun + 1 : 0;
    const others = crew.filter((x) => x !== a).map((x) => x.name);
    note(s, a, 'job', `${def.name}, ${m.risk} risk: ${outcome}${others.length ? `, with ${listNames(others)}` : ', alone'}${a.id === m.riskiest && others.length ? ', on the riskiest job' : ''}.${a.id === m.riskiest && carriedIt(m, res) ? ' Carried it.' : ''}`);
    if (a.reserve) {
      restoreReserve(a);
    } else {
      const mult = R.GROWTH.risk[m.risk] * (a.id === m.riskiest ? R.GROWTH.riskiestJob : 1) * (res.success ? m.mods.learn : 1);
      for (const [skill, key] of taught) {
        if (!skill) continue;
        // More is learned from a job above the agent's own rank in that skill, less from one below it.
        const stretch = clamp(1 + R.GROWTH.perRankGap * ((m.level || 0) - rankOf(a.skills[skill])), R.GROWTH.gapFloor, R.GROWTH.gapCeiling);
        grow(s, a, skill, (R.GROWTH.takePart[key] + (res.success ? R.GROWTH.success[key] : 0)) * mult * stretch, lines);
      }
    }
    addHeat(a, res.heat[a.id] || 0);
    if (!res.aborted) nudge(a, res.success ? R.MOOD.won : R.MOOD.failed[a.traits.nerve], res.success ? 'won' : 'failed');
    // The company they were sent in: it moves their mood, and the first time each way they say so.
    const liked = a.reserve ? 'either' : companyFit(a, crew.length);
    if (liked !== 'either') {
      nudge(a, liked === 'fit' ? R.FORM.company.pleased : R.FORM.company.minded, 'company');
      if (!a.remarked) a.remarked = {};
      if (!a.remarked[liked]) {
        a.remarked[liked] = true;
        const alone = crew.length <= 1;
        lines.push(liked === 'fit'
          ? (alone ? `${a.name} works best alone, and it showed.` : `${a.name} was glad of the company.`)
          : (alone ? `${a.name} missed having someone at their back.` : `${a.name} would rather have gone alone.`));
      }
    }
    const knock = res.gearDamage.find((d) => d.agentId === a.id);
    if (knock && !a.gear[knock.piece].damaged) {
      a.gear[knock.piece].damaged = true;
      s.stats.gearDamaged += 1;
      lines.push(`${a.name}'s ${knock.piece} was damaged ${res.failed ? 'when the mission failed' : 'on the way out'}. It does nothing for them until it is repaired.`);
    }
    const hurt = res.injured.includes(a.id);
    if (hurt) {
      a.record.injuries += 1;
      s.stats.injuries += 1;
      nudge(a, R.MOOD.injured[a.traits.nerve], 'injured');
      note(s, a, 'hurt', `Hurt on the way out of ${aJob(def.name)}.`);
    }
    if (res.arrested.includes(a.id)) {
      a.record.arrests += 1;
      s.stats.arrests += 1;
      a.status = 'held';
      a.held = { day: s.clock.day, highRisk: m.risk === 'high', kind: def.name };
      nudge(a, R.MOOD.arrested[a.traits.nerve], 'arrested');
      lines.push(`${a.name} was picked up on the way out${hurt ? ', hurt,' : ''} and is being held.`);
      note(s, a, 'held', `Picked up on the way out of ${aJob(def.name)}.`);
    } else if (hurt && s.clock.day > res.day) {
      a.status = 'ready';
      lines.push(`${a.name} was hurt on the way out and is already back on their feet.`);
    } else if (hurt) {
      a.status = 'injured';
      a.injuredDay = res.day;
      a.injuredAtDock = s.bay.docksCounted;
      lines.push(`${a.name} came back hurt and is out until ${medical ? 'the doctor is done with them, or the next daily tick' : 'the next daily tick'}.`);
    } else {
      a.status = 'ready';
    }
    ribbonChecks(s, a, m, res, lines);
    if (a.status !== 'held' && tenureCheck(s, a, lines)) continue;
    if (a.notice && a.notice.left <= 0 && a.status !== 'held') going.push(a);
  }

  // A ship that was someone's own did not come back, and they did (1.77.0): they want the crew behind it.
  for (const { ship, wall } of ownedLost) {
    const owner = s.agents.find((a) => a.id === ship.owner);
    if (owner) onShipLost(s, m, ship, owner, wall, lines);
  }

  // Special work pays in what it fixes.
  let exposure = res.exposure;
  if (m.kind === 'coverup' && res.success) {
    for (const a of s.agents) addHeat(a, -R.COVERUP.heat);
    exposure -= R.COVERUP.exposure;
    s.stats.coverups += 1;
    lines.push(`The trail is cold again: every agent runs ${R.COVERUP.heat} degrees cooler, and Bay 42a is less exposed.`);
  }
  if (m.kind === 'revenge') settleScore(s, m, res, crew.filter((a) => a.id !== res.dead && s.agents.includes(a)), lines, award);
  if (m.kind === 'breakout') {
    const held = s.agents.find((x) => x.id === m.target && x.status === 'held');
    if (res.success && held) {
      lines.push(`${held.name} is out, and home.`);
      free(s, held, lines, 'breakout');
      s.stats.breakouts += 1;
    } else if (res.success) {
      lines.push('There was nobody left to bring out: they were home already.');
    } else if (held) {
      lines.push(`${held.name} is still being held.`);
    }
  }

  if (res.salvage > 0) {
    salv(s, res.salvage, `${def.name}: salvage`);
    s.stats.salvageFromJobs += res.salvage;
    lines.push(`The mission brought in ${salvageWord(res.salvage)}.`);
  }
  if (res.coins > 0) {
    pay(s, res.coins, `${def.name} paid`);
    // Where the coins came from, in the Journal too (1.79.0).
    say(s, 'coins', `${def.name} won: it paid ${coinWord(res.coins)}${res.sure ? `, ${res.sure === res.coins ? 'all of it' : coinWord(res.sure)} for certain, for winning against the odds` : ''}.`);
    s.stats.coinsFromAgents += res.coins;
    lines.push(res.sure ? `It also paid ${coinWord(res.coins)}: ${res.sure === res.coins ? 'all of it' : coinWord(res.sure)} for certain, for winning against the odds.` : `It also paid ${coinWord(res.coins)}.`);
  }
  // Who it was for and against remember it (1.80.0): a won job moves regard.
  if (res.success && m.giver) {
    lines.push(`Done for ${withLeader(s, m.giver)}${m.against ? `, against ${withLeader(s, m.against)}` : ''}.`);
    regardForJob(s, { giver: m.giver, against: m.against });
  }
  // A won mission makes the organization's name (1.85.0): it adds its size to Dark Lepus's legend.
  if (res.success) addLegend(s, m, lines);
  if (res.aborted) s.stats.pulledOut += 1;
  else if (res.success) s.stats.successes += 1;
  else s.stats.failures += 1;
  feudAfterJob(s, crew.map((a) => a.id), res.success, lines);
  for (const p of pairs) if (s.agents.includes(p.agent)) speakUp(s, p.agent);
  m.debrief = { lines, counted: whatCounted(m, res), success: res.success, aborted: res.aborted, coins: res.coins, salvage: res.salvage, team, kindName: def.name, risk: m.risk, day: s.clock.day, collectedAt: s.clock.playSeconds, lost };
  m.status = 'collected';
  for (const a of going) leave(s, a, 'sour');
  // Last, because exposure that reaches the top loses the bay and everyone in it.
  if (exposure) addExposure(s, exposure);
}
