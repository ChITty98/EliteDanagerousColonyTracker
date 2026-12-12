// server/lepus/people.js
//
// The agents: who turns up, what each one can become, and how they feel about it. A candidate's quality, the
// ceiling on each skill, four personality traits and how long they mean to stay are all rolled when they appear and
// all hidden. What the commander sees is what an agent shows: the ranks they hold, their mood, the heat on them,
// the moment a skill stops for good, and the remarks of someone near the end of their time.

import * as R from './rules.js';
import {
  agentName, an, atBay, clamp, coinWord, lvl, masterRead, ownSkill, pay, rankName, rankOf, rollInt, rollPick, roster, rosterCap,
  salvageWord, say, shipName, skillCap, spend,
} from './core.js';
import { bandOf, berthProblem, newShip, tierOf } from './ships.js';

// ---- the record: each agent's own story, and who has worked with whom ----

const STORY_CAP = 40;
/** One line in an agent's own service record: what happened, on which day. */
export function note(s, a, kind, text) {
  if (!a.story) a.story = [];
  a.story.push({ day: s.clock.day, at: s.clock.playSeconds, kind, text });
  if (a.story.length > STORY_CAP) a.story.splice(0, a.story.length - STORY_CAP);
}
const idNumber = (id) => Number(String(id).replace(/\D/g, '')) || 0;
/**
 * Two agents have been on a job together: the crew's shared record, kept for every pair and kept after either of
 * them is gone. `job` is { kind, day, result }, where result is 'won', 'failed' or 'pulled out'.
 */
export function bond(s, x, y, job) {
  if (!s.bonds) s.bonds = {};
  const [first, second] = [x, y].sort((p, q) => idNumber(p.id) - idNumber(q.id) || String(p.id).localeCompare(String(q.id)));
  const key = `${first.id}|${second.id}`;
  const b = s.bonds[key] || (s.bonds[key] = { a: { id: first.id, name: first.name }, b: { id: second.id, name: second.name }, jobs: 0, won: 0, failed: 0, last: null });
  b.jobs += 1;
  if (job.result === 'won') b.won += 1;
  else if (job.result === 'failed') b.failed += 1;
  b.last = { kind: job.kind, day: job.day, result: job.result };
}

// ---- candidates ----

export function rollTraits(s, who) {
  const t = {};
  for (const k of R.TRAITS.ids) t[k] = rollPick(s, [0, 1, 2, 3], R.TRAITS.weight, `${who}: ${R.TRAITS.names[k]}`);
  return t;
}
/** The company an agent likes on a job: -1 a loner, 0 either, 1 a team player. Hidden, like the traits. */
export const rollCompany = (s, who) => rollPick(s, [-1, 0, 1], R.FORM.company.weight, `${who}: the company they like`, (v) => (v < 0 ? 'loner' : v > 0 ? 'team player' : 'either'));

export function rollTenure(s, who) {
  const kind = rollPick(s, R.TENURE.kinds, R.TENURE.weight, `${who}: how long they mean to stay`);
  if (kind === 'missions') return { kind, at: rollInt(s, R.TENURE.missions[0], R.TENURE.missions[1], `${who}: missions before they stand down`), said: [] };
  if (kind === 'goal') return { kind, after: rollInt(s, R.TENURE.afterPeak[0], R.TENURE.afterPeak[1], `${who}: missions after their peak`), at: null, said: [] };
  return { kind, at: null, said: [] };
}

/** Someone who approaches the commander at a dock. Everything about what they can become is rolled here, and hidden. */
export function makeCandidate(s) {
  const specIds = Object.keys(R.SPECS);
  const spec = rollPick(s, specIds, specIds.map(() => 1), 'candidate: specialization', (k) => R.SPECS[k].name);
  // Most are ordinary; now and then one has been at it a while, and rarely one is a senior hand.
  const tierIds = Object.keys(R.CANDIDATE.tiers);
  const odds = tierIds.map((id) => R.CANDIDATE.tiers[id].chance || 0);
  odds[0] = 1 - odds.reduce((n, v) => n + v, 0);
  const tier = rollPick(s, tierIds, odds, 'candidate: experience');
  const T = R.CANDIDATE.tiers[tier];
  const proven = tier !== 'ordinary';
  const quality = proven
    ? rollPick(s, R.CANDIDATE.provenQuality.quality, R.CANDIDATE.provenQuality.weight, 'candidate: quality')
    : rollPick(s, R.CANDIDATE.quality, R.CANDIDATE.weight, 'candidate: quality');
  const own = R.SPECS[spec].skill;
  const skills = {};
  for (const k of R.SKILL_IDS) {
    // The specialization's own skill follows their quality. Everyone can fly: Piloting never rolls under its floor.
    const [lo, hi] = k === own ? (T.own || R.CANDIDATE.own[quality]) : k === 'piloting' ? (T.piloting || R.CANDIDATE.piloting) : (T.other || R.CANDIDATE.other);
    skills[k] = rollInt(s, k === 'piloting' ? Math.max(lo, R.CANDIDATE.piloting[0]) : lo, hi, `candidate: ${R.SKILLS[k].name} points`);
  }
  // Hidden potential: the rank each skill can ever reach, never shown outside a simulation's debug view.
  const potential = {};
  for (const k of R.SKILL_IDS) {
    const [lo, hi] = k === own ? R.CANDIDATE.ownCeiling[quality] : k === 'piloting' ? R.CANDIDATE.pilotingCeiling : R.CANDIDATE.otherCeiling[quality];
    potential[k] = Math.min(R.TOP_RANK, rankOf(skills[k]) + rollInt(s, lo, hi, `candidate: ${R.SKILLS[k].name} ceiling, ranks over the start`));
  }
  // A senior's own skill is certain to be able to reach the top of the ladder.
  if (T.ownCeiling === 'top') potential[own] = R.TOP_RANK;
  const name = agentName(s);
  const traits = { ...rollTraits(s, 'candidate'), daring: daringOf(s, name) };
  const c = { name, spec, tier, quality, skills, potential, traits, tenure: rollTenure(s, 'candidate'), company: rollCompany(s, 'candidate'), hull: R.SPECS[spec].hull, face: chooseFace(s, spec) };
  c.read = recruitRead(s, c);   // what whoever reads for the bay makes of them (1.83.0)
  return c;
}

/** A number from 0 to 1 drawn from text (FNV-1a), for what must not use the run's dice. */
const hashUnit = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
};
/** The keeper's own trade, before the bay (1.83.0): drawn from the run's seed. Never shown, never told, anywhere. */
const keeperSkill = (s) => R.SKILL_IDS[Math.floor(hashUnit(`${s && s.rng ? s.rng.seed : 0}:keeper`) * R.SKILL_IDS.length)];

/**
 * What whoever reads for the bay makes of a candidate (1.83.0): how far their own skill could go, in one of five words.
 * Made once, when they approach, and kept with them. It can be off, by an amount fixed for each candidate and drawn
 * from the run's seed, the dock and their name, so the run's dice roll as they did. The assessment track and a veteran
 * made master read closer; whoever reads rates their own trade a little high.
 */
export function recruitRead(s, c) {
  const RR = R.RECRUIT_READ;
  const m = s.bay && s.bay.master && !s.bay.master.keeper ? s.bay.master : null;
  const own = R.SPECS[c.spec].skill;
  const margin = Math.max(RR.floor, RR.margin - RR.perAssessLevel * lvl(s, 'assessment') - RR.veteranMaster * masterRead(m));
  const off = (2 * hashUnit(`${s.rng ? s.rng.seed : 0}:${s.dockSeq || 0}:${c.name}:read`) - 1) * margin;
  const seen = Math.round((c.potential[own] || 0) + off + (own === (m ? m.skill : keeperSkill(s)) ? RR.lean : 0));
  return { word: RR.words.find(([, lowest]) => seen >= lowest)[0], by: m ? m.name : 'The keeper' };
}

/**
 * Daring (1.77.0), a seventh hidden trait: how far they will push a job past the brief. Drawn from the run's own seed
 * and the agent's name rather than the dice, so adding it left everything else a run rolls exactly as it was. Degrees
 * 0 to 3, as often as the other traits.
 */
export function daringOf(s, name) {
  const text = `${s && s.rng ? s.rng.seed : 0}:${name}:daring`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  const u = (h >>> 0) / 4294967296;
  let at = 0;
  for (let d = 0; d < R.TRAITS.weight.length; d++) { at += R.TRAITS.weight[d]; if (u < at) return d; }
  return R.TRAITS.weight.length - 1;
}

/**
 * A face for someone new (1.82.0): one of their specialization's pictures that nobody of their kind on the books is
 * wearing, the one worn least so far, the lowest first among equals. So faces go 1, 2, 3 while there are new ones, and
 * one comes round again only after its wearer has gone. With more of one kind on the books than there are pictures,
 * the least worn is shared.
 */
export function chooseFace(s, spec) {
  const n = R.FACES.perSpec;
  const worn = (s.faces && s.faces[spec]) || [];
  const busy = new Set((s.agents || []).filter((a) => a && a.spec === spec && a.face).map((a) => a.face));
  if (s.candidate && s.candidate.spec === spec && s.candidate.face) busy.add(s.candidate.face);
  const least = (free) => {
    let best = null;
    for (let f = 1; f <= n; f++) if (free(f) && (best == null || (worn[f - 1] || 0) < (worn[best - 1] || 0))) best = f;
    return best;
  };
  return least((f) => !busy.has(f)) ?? least(() => true);
}

/** A face is worn: counted, so the next newcomer of that kind is given one worn less. */
export function wearFace(s, spec, face) {
  if (!s.faces) s.faces = {};
  const list = s.faces[spec] || (s.faces[spec] = Array(R.FACES.perSpec).fill(0));
  if (face >= 1 && face <= list.length) list[face - 1] += 1;
}
/** What taking a candidate on costs: more for one who has been at it a while. */
export const recruitPrice = (c) => R.COINS.recruitBy[(c && c.tier) || 'ordinary'] ?? R.COINS.recruit;

/**
 * Jealousy: someone on the roster has been given something. Whoever is jealous and has not got the same minds it,
 * once, by how jealous they are. `lacks` says whether an agent is without it.
 */
export function envy(s, lucky, lacks, why = 'jealous', by = R.MOOD.jealous) {
  for (const o of roster(s)) {
    const k = o === lucky ? 0 : o.traits.jealousy || 0;
    if (!k || o.status === 'veteran' || !lacks(o)) continue;
    nudge(o, by[k], why);
    speakUp(s, o);
  }
}
/** A jealous agent has been given the same as the others: what they held against it is let go. */
export function appease(a, why = 'jealous') {
  const held = a.why ? a.why[why] : 0;
  if (!held) return;
  delete a.why[why];
  a.mood = clamp(Math.round(a.mood - held), R.MOOD.min, R.MOOD.max);
}

export function newAgent(s, c, readyAt) {
  s.ids.agent += 1;
  // Their own face (1.82.0): the one they approached with, counted as worn.
  const face = c.face || chooseFace(s, c.spec);
  wearFace(s, c.spec, face);
  return {
    id: `a${s.ids.agent}`, name: c.name, spec: c.spec, quality: c.quality || 'solid', face,
    read: c.read || null,   // the read they were given when they approached (1.83.0)
    skills: { ...c.skills }, potential: { ...c.potential }, traits: { ...c.traits }, tenure: { ...c.tenure, said: [] },
    status: 'reporting', readyAt, joinedAt: s.clock.playSeconds, joinedDay: s.clock.day,
    injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: R.GEAR.start, damaged: false }, suit: { grade: R.GEAR.start, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: c.company ?? 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {},
    // Close-knit: the size of the roster the day they joined, the size they have since got used to, and how much
    // longer a spell of minding a bigger one has to run. Set when they take their seat.
    joinedSize: 0, usedTo: 0, crowdedLeft: 0,
    // What they were taken on as, and for how many coins: a jealous agent minds someone hired for more than they were.
    tier: c.tier || 'ordinary', hiredFor: recruitPrice(c),
  };
}

/**
 * A recruit has taken their seat. They take the roster as they find it; whoever is close-knit and was here before
 * them finds it bigger than they joined, or than they have got used to, and says so.
 */
function seat(s, newcomer) {
  const size = roster(s).length;
  // Nobody minds the bay's first seats being filled: a full starting crew is the smallest outfit anyone joins.
  newcomer.joinedSize = Math.max(size, R.INTEL.roster[0]);
  newcomer.usedTo = newcomer.joinedSize;
  for (const a of roster(s)) {
    const k = a === newcomer ? 0 : a.traits.closeKnit || 0;
    const was = a.usedTo || size;
    if (!k || size <= was) continue;
    nudge(a, R.MOOD.crowdedOnce[k], 'crowded');
    if (!a.remarked) a.remarked = {};
    if (a.remarked.size !== size) {
      a.remarked.size = size;
      const text = R.CROWDED_REMARKS[(Number(String(a.id).slice(1)) || 0) % R.CROWDED_REMARKS.length]
        .replace('{name}', a.name).replace('{was}', R.SIZE_WORDS[was] || String(was));
      say(s, 'agent', text);
      note(s, a, 'crowded', text.replace(`${a.name} `, '').replace(/^./, (ch) => ch.toUpperCase()));
    }
    if (k === 1) a.usedTo = size;                              // said, and done with
    else if (k === 2) a.crowdedLeft = R.MOOD.crowdedSpell;     // a spell of minding it, then they are used to it
    speakUp(s, a);
  }
}

export function acceptRecruit(s) {
  const c = s.candidate;
  if (!c) return 'Nobody is waiting on an answer.';
  const cap = rosterCap(s);
  if (roster(s).length >= cap) return `The roster holds ${cap}.`;
  const price = recruitPrice(c);
  if (s.coins < price) return `${c.tier && c.tier !== 'ordinary' ? `${an(R.CANDIDATE.tiers[c.tier].name.toLowerCase())} recruit` : 'A recruit'} costs ${coinWord(price)}.`.replace(/^./, (ch) => ch.toUpperCase());
  pay(s, -price, `Recruited ${c.name}`);
  const readyAt = s.clock.playSeconds + R.RECRUIT_REPORT_SECONDS;
  const agent = newAgent(s, c, readyAt);
  s.agents.push(agent);
  seat(s, agent);
  if (agent.hiredFor > R.COINS.recruit) envy(s, agent, (o) => (o.hiredFor || R.COINS.recruit) < agent.hiredFor);
  s.stats.recruits += 1;
  const hull = R.HULLS[c.hull];
  const joined = `Joined as ${an(R.SPECS[c.spec].name.toLowerCase())}`;
  if (!berthProblem(s, hull.tier)) {
    const name = shipName(s, c.hull);
    newShip(s, c.hull, name, { status: 'reporting', readyAt, broughtBy: c.name });
    note(s, agent, 'joined', `${joined}, bringing the ${hull.name} ${name}.`);
    say(s, 'recruit', `${c.name} has joined, bringing the ${hull.name} ${name}. They report to Bay 42a in ${R.RECRUIT_REPORT_SECONDS / 60} min of play time.`);
  } else {
    note(s, agent, 'joined', `${joined}.`);
    say(s, 'recruit', `${c.name} has joined. The hangar is full, so they arrive without their ${hull.name}.`);
  }
  s.candidate = null;
  return null;
}

export function passRecruit(s) {
  if (!s.candidate) return 'Nobody is waiting on an answer.';
  say(s, 'recruit', `You passed on ${s.candidate.name}.`);
  s.candidate = null;
  s.stats.candidatesPassed += 1;
  return null;
}

// ---- leaving: let go, gone sour, or stood down with honour ----

const tally = (a) => `${a.record.missions} mission${a.record.missions === 1 ? '' : 's'}, ${a.record.successes} won`;

export function leave(s, a, how) {
  s.agents = s.agents.filter((x) => x !== a);
  if (how === 'sour') {
    s.wall.push({ kind: 'left', name: a.name, detail: R.SPECS[a.spec].name, day: s.clock.day, text: `Went their own way after a long sour spell. ${tally(a)}.` });
    s.stats.left += 1;
    say(s, 'agent', `${a.name} has gone their own way.`);
  } else if (how === 'walked') {
    s.wall.push({ kind: 'retired', name: a.name, detail: R.SPECS[a.spec].name, day: s.clock.day, text: `Stood down with their work done. ${tally(a)}.` });
    s.stats.retired += 1;
    say(s, 'agent', `${a.name} has stood down, and left on good terms.`);
  } else {
    s.stats.dismissed += 1;
    say(s, 'agent', `You let ${a.name} go.`);
  }
}

/** A breakout on the board is for one held agent: when they are no longer held, it comes off. */
function dropBreakout(s, a) {
  if (!s.board) return;
  s.board.offers = s.board.offers.filter((o) => !(o.kind === 'breakout' && o.target === a.id));
  if (!s.board.offers.length) s.board = null;
}

export function dismiss(s, input) {
  if (!atBay(s)) return 'An agent is let go at Bay 42a.';
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a) return 'That agent is not on the roster.';
  if (a.status === 'out') return `${a.name} is out on a mission.`;
  if (s.coins < R.COINS.release) return `Letting an agent go costs ${coinWord(R.COINS.release)}.`;
  letGo(s, a);
  return null;
}

/**
 * An agent is let go, wherever the word is given from: the release is paid, and anyone close-knit who has worked
 * with them minds it, twice over when the two had done a good many jobs together.
 */
export function letGo(s, a) {
  pay(s, -R.COINS.release, `Let ${a.name} go`);
  dropBreakout(s, a);
  leave(s, a, 'dismissed');
  for (const other of roster(s)) {
    const k = other.traits.closeKnit || 0;
    const b = k ? Object.values(s.bonds || {}).find((x) => (x.a.id === other.id && x.b.id === a.id) || (x.b.id === other.id && x.a.id === a.id)) : null;
    if (!b || !b.jobs) continue;
    nudge(other, R.MOOD.comradeGone[k] * (b.jobs >= R.MOOD.comradeClose ? 2 : 1), 'comrade');
    say(s, 'agent', `${other.name} did not take it well that ${a.name} was let go. They had ${b.jobs === 1 ? 'a mission' : `${b.jobs} missions`} together.`);
    speakUp(s, other);
  }
}

// ---- ribbons and the one nickname ----

export function award(s, a, id, lines) {
  if (a.ribbons.includes(id)) return;
  a.ribbons.push(id);
  const out = [`${a.name} earned the ${R.RIBBONS[id].name} ribbon.`];
  if (!a.nickname && R.NICKNAMES[id]) {
    a.nickname = R.NICKNAMES[id];
    out.push(`The bay has started calling ${a.name} ${a.nickname}.`);
  }
  note(s, a, 'ribbon', `Earned the ${R.RIBBONS[id].name} ribbon.${out.length > 1 ? ` The bay started calling them ${a.nickname}.` : ''}`);
  for (const text of out) { if (lines) lines.push(text); else say(s, 'agent', text); }
}

/** After a mission: what this agent's record has earned them. */
export function ribbonChecks(s, a, m, res, lines) {
  if (res.success && a.record.successes === 1) award(s, a, 'first', lines);
  if (a.record.missions >= R.RIBBON_AT.ten) award(s, a, 'ten', lines);
  if (a.record.missions >= R.RIBBON_AT.fifty) award(s, a, 'fifty', lines);
  if (a.record.missions >= R.RIBBON_AT.hundred) award(s, a, 'hundred', lines);
  if (res.success && m.odds < R.HARM.againstOddsBelow) award(s, a, 'odds', lines);
  if (res.success && m.risk === 'high' && a.id === m.riskiest) award(s, a, 'iron', lines);
  if (a.cleanRun >= R.RIBBON_AT.ghostRun) award(s, a, 'ghost', lines);
  if (a.record.injuries >= R.RIBBON_AT.scars) award(s, a, 'scar', lines);
  if (rankOf(a.skills[ownSkill(a)]) >= R.RIBBON_AT.eliteRank) award(s, a, 'elite', lines);
  if (a.reserve && res.success) award(s, a, 'martini', lines);
}

// ---- skills: growth, and the moment one stops ----

/** A skill has reached its ceiling: say so, once. This is the one thing a real run tells about potential. */
function notePeak(s, a, skill, lines) {
  a.peaked[skill] = true;
  s.stats.peaks += 1;
  const name = R.SKILLS[skill].name;
  const rank = rankName(skill, a.skills[skill]);
  note(s, a, 'peak', rankOf(a.skills[skill]) >= R.TOP_RANK ? `Reached ${rank} in ${name}, the top of the ladder.` : `${name} stopped at ${rank}.`);
  if (skill === ownSkill(a)) {
    lines.push(rankOf(a.skills[skill]) >= R.TOP_RANK
      ? `${a.name} has reached ${rank} in ${name}: the top of the ladder. Nobody goes further by work alone.`
      : `${a.name} has peaked as ${an(R.SPECS[a.spec].name.toLowerCase())}. ${name} stops at ${rank}, whatever work they are given.`);
    award(s, a, 'peak', lines);
    if (a.tenure.kind === 'goal' && a.tenure.at == null) a.tenure.at = a.record.missions + a.tenure.after;
  } else {
    lines.push(`${a.name} has gone as far as they will in ${name}: ${rank}.`);
  }
  if (!a.allPeaked && R.SKILL_IDS.every((k) => a.peaked[k])) {
    a.allPeaked = true;
    lines.push(`${a.name} has nothing left to learn. What they are now is what they will be.`);
  }
}

/** Add points to a skill, stopping at its ceiling. Lines for the debrief: a new rank, and a skill that has stopped. */
export function grow(s, a, skill, gain, lines) {
  const before = rankOf(a.skills[skill]);
  const cap = skillCap(a, skill);
  a.skills[skill] = Math.max(a.skills[skill], Math.min(cap, Math.round(a.skills[skill] + gain)));
  if (rankOf(a.skills[skill]) > before) {
    lines.push(`${a.name} is now ${rankName(skill, a.skills[skill])} in ${R.SKILLS[skill].name}.`);
    note(s, a, 'rank', `Reached ${rankName(skill, a.skills[skill])} in ${R.SKILLS[skill].name}.`);
  }
  if (a.skills[skill] >= cap && !a.peaked[skill]) notePeak(s, a, skill, lines);
}

/** The 07's edge comes back with work: every skill a little, never past what they retired with. */
export function restoreReserve(a) {
  for (const k of R.SKILL_IDS) a.skills[k] = Math.min(a.retiredAt ? a.retiredAt[k] : a.skills[k], a.skills[k] + R.RESERVE.restore);
}

export const bestSkill = (a) => [...R.SKILL_IDS].sort((x, y) => a.skills[y] - a.skills[x] || (y === ownSkill(a)) - (x === ownSkill(a)))[0];

// ---- form: how an agent is, on top of what they can do ----

/** Rested or worn: sharp (worked within the last day, and not tired), fresh, tired or worn out. */
export function restOf(s, a) {
  const load = a.load || 0;
  if (load >= R.FORM.wornOut) return 'wornOut';
  if (load >= R.FORM.tired) return 'tired';
  return a.lastJobDay != null && s.clock.day - a.lastJobDay <= 1 ? 'sharp' : 'fresh';
}
/** The veteran who holds the master's role, by the id they had as an agent. Null under the keeper. */
export const masterId = (s) => (s.bay && s.bay.master && !s.bay.master.keeper ? s.bay.master.id || null : null);
/**
 * How an agent stands with someone as master, from the jobs the two of them did together: a win counts one in
 * favour, a failure two against. 'trusts', 'atOdds', or 'neutral' when there is too little either way, or no history.
 */
export function stanceWith(s, a, id) {
  if (!id || !s.bonds || a.id === id) return 'neutral';
  const b = Object.values(s.bonds).find((x) => (x.a.id === a.id && x.b.id === id) || (x.b.id === a.id && x.a.id === id));
  if (!b) return 'neutral';
  const favour = b.won - R.FORM.master.failureWeighs * b.failed;
  return favour >= R.FORM.master.favour ? 'trusts' : favour <= R.FORM.master.against ? 'atOdds' : 'neutral';
}
/** Sent alone, or with others: does that suit them? 'fit', 'against', or 'either' for someone with no leaning. */
export const companyFit = (a, size) => (!a.company ? 'either' : (a.company < 0) === (size <= 1) ? 'fit' : 'against');
/**
 * How many ranks an agent works above or below themselves on a mission, from how they are: their mood, how rested
 * they are, whether they are sent in the company they like, and how they stand with the master. The 07 has none.
 */
export function formOf(s, a, size = 1) {
  if (!a || a.reserve) return 0;
  const company = companyFit(a, size);
  const stance = stanceWith(s, a, masterId(s));
  return R.FORM.mood[moodOf(a)] + R.FORM.rest[restOf(s, a)]
    + (company === 'fit' ? R.FORM.company.fit : company === 'against' ? R.FORM.company.against : 0)
    + (stance === 'trusts' ? R.FORM.master.trusts : stance === 'atOdds' ? R.FORM.master.atOdds : 0);
}

// ---- lodging: where they sleep ----

/** Where an agent sleeps, as a tier: the den's shared rooms (0 to 2), or a residence of their own (3). */
export const lodgingTier = (s, a) => (a.home ? R.LODGING.rooms.length : (s.bay && s.bay.lodging) || 0);
/** What an agent's record has earned, in the same tiers: a bunk for a newcomer, a cabin for the proven, quarters for a veteran. */
export function expectedTier(a) {
  const L = R.LODGING.standing;
  if (a.record.missions >= L.veteran || rankOf(a.skills[ownSkill(a)]) >= L.eliteRank) return 2;
  return a.record.missions >= L.proven ? 1 : 0;
}

/** A residence of their own for one agent, on the den's station: a quiet address or a fine one. It takes a coin. */
export function house(s, input) {
  if (!atBay(s)) return 'A residence is arranged at Bay 42a.';
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a) return 'That agent is not on the roster.';
  if (a.reserve) return `${a.name} is in reserve, and keeps their own arrangements.`;
  const kind = String((input && input.kind) || '');
  const name = R.LODGING.residence[kind];
  if (!name) return 'Pick a quiet address or a fine one.';
  if (a.home === kind) return `${a.name} already has ${name.toLowerCase()}.`;
  if (s.coins < R.COINS.residence) return `A residence costs ${coinWord(R.COINS.residence)}.`;
  pay(s, -R.COINS.residence, `${name} for ${a.name}`);
  a.home = kind;
  appease(a);
  envy(s, a, (o) => !o.home);
  s.stats.residences += 1;
  note(s, a, 'home', `Moved into ${name.toLowerCase()} on the station.`);
  say(s, 'agent', `${a.name} has ${name.toLowerCase()} on the station now.`);
  if (kind === 'fine') {
    nudge(a, R.LODGING.fine.moodOnMove, 'address');
    a.sourFor = 0;
    if (a.notice) {
      a.notice = null;
      say(s, 'agent', `${a.name} has withdrawn their notice.`);
    }
  }
  return null;
}

// ---- mood and heat ----

export const moodOf = (a) => (a.mood <= R.MOOD.sour ? 'sour' : a.mood >= R.MOOD.pleased ? 'pleased' : 'content');
/**
 * Move an agent's mood. `why` is the cause, kept in a tally of its own so the agent can say what weighs on them:
 * each cause's share fades as the mood itself eases.
 */
export function nudge(a, delta, why = null) {
  if (a.reserve || !delta) return;
  a.mood = clamp(Math.round(a.mood + delta), R.MOOD.min, R.MOOD.max);
  if (!why) return;
  if (!a.why) a.why = {};
  a.why[why] = Math.round(((a.why[why] || 0) + delta) * 10) / 10;
}
const fade = (why, share) => Object.fromEntries(Object.entries(why).map(([k, v]) => [k, Math.round(v * share * 10) / 10]).filter(([, v]) => Math.abs(v) >= 1));
/** An easing taken back: what each cause stood at before it, and whatever was added since. */
function unfade(was, eased, now) {
  const out = {};
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const v = Math.round(((was[k] || 0) + ((now[k] || 0) - (eased[k] || 0))) * 10) / 10;
    if (Math.abs(v) >= 1) out[k] = v;
  }
  return out;
}

/**
 * Why an agent feels as they do: the one or two things that weigh most on the side their mood is on, in words.
 * Nothing until their mood is some way from even, and never a trait or its degree.
 */
export function whyOf(a) {
  if (!a || a.reserve || Math.abs(a.mood || 0) < R.MOOD.whyFrom) return [];
  const side = Math.sign(a.mood);
  const own = (key) => {
    if (key === 'crowded') return side < 0 ? R.CROWDED_WHY[(Number(String(a.id).slice(1)) || 0) % R.CROWDED_WHY.length] : null;
    const words = R.MOOD_WHY[key];
    return words ? words[side > 0 ? 0 : 1] : null;
  };
  return Object.entries(a.why || {})
    .filter(([, v]) => Math.sign(v) === side && Math.abs(v) >= R.MOOD.whyAtLeast)
    .sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))
    .map(([key]) => own(key)).filter(Boolean).slice(0, 2);
}
/** The same, as the line on their card: "Unhappy: left at the bay while others went." Null when there is nothing to say. */
export function moodSays(a) {
  const why = whyOf(a);
  if (!why.length) return null;
  const mood = moodOf(a);
  const lead = mood === 'sour' ? 'Unhappy' : mood === 'pleased' ? 'Pleased' : a.mood < 0 ? 'On their mind' : 'In good heart';
  return `${lead}: ${why.join(', and ')}.`;
}

/** An agent who has turned sour says so, and why: once for each sour spell. */
export function speakUp(s, a) {
  if (!a || a.reserve) return;
  if (moodOf(a) !== 'sour') { a.saidSour = false; return; }
  if (a.saidSour) return;
  a.saidSour = true;
  const why = whyOf(a);
  say(s, 'agent', why.length ? `${a.name} is unhappy: ${why.join(', and ')}.` : `${a.name} is unhappy.`);
}
export function addHeat(a, n) {
  a.heat = clamp(Math.round((a.heat + n) * 10) / 10, 0, R.HEAT.max);
}

/** Being sent: the ambitious are glad of the work, and the ship-proud care what they were given to fly. */
export function sentMood(a, { riskiest, ship, fit }) {
  const A = a.traits.ambition;
  const P = a.traits.pride;
  // Two causes, kept apart so they can be told apart: the work itself, and the ship they were given for it.
  let hull = 0;
  if (ship) {
    hull += R.MOOD.hullTier * P * tierOf(ship);
    const band = bandOf(ship.condition);
    if (band === 'damaged' || band === 'failing') hull += R.MOOD.damagedShip * P;
  }
  if (fit === 'good') hull += R.MOOD.goodFit * P;
  else if (fit === 'poor') hull += R.MOOD.poorFit * P;
  nudge(a, R.MOOD.sent * A + (riskiest ? R.MOOD.riskiest * A : 0), 'work');
  nudge(a, hull, 'hull');
}

/**
 * One of the bay's actions has been used. Whoever was ready and left at the bay cools off, and minds it if they are
 * ambitious. Good humour fades by itself; a grievance eases only on an action that did not add to it, and slowly
 * for those who hold a grudge. A long sour spell ends in notice, and notice that is not answered ends with the
 * agent gone.
 * @param {Set<string>} sent  the agents this action sent out
 * @param {string|null} trained  the agent this action trained
 * @param {((agent: object) => void)|null} feel  what being sent does to an agent's mood, counted before their sour spell is
 * @param {{ sending?: boolean }} how  the first team from a dock (1.83.0): sending teams is one action however many go,
 *   so whoever is ready and stays home is seen to when the commander leaves (closeSending), once it is known who went
 */
export function afterAction(s, sent, trained, feel = null, { sending = false } = {}) {
  const ctx = { cool: R.HEAT.coolPerAction[lvl(s, 'cover')], exposed: s.bay.exposure >= R.EXPOSURE.coverupAt, size: roster(s).length, sentAny: sent.size > 0 };
  const going = [];
  const waiting = [];
  for (const a of s.agents) {
    if (sending && a.status === 'ready' && !sent.has(a.id)) waiting.push(a.id);
    else actionOn(s, a, sent.has(a.id), trained, feel, ctx, going);
  }
  if (sending) s.bay.sending = { dock: s.dock.seq, waiting, ctx };
  for (const a of going) leave(s, a, 'sour');
}

/** Another team from the dock where one already went (1.83.0): for them it is the same action as the first. */
export function alsoSent(s, ids, feel) {
  const p = s.bay.sending;
  const going = [];
  for (const id of ids) {
    const a = s.agents.find((x) => x.id === id);
    if (!a) continue;
    const at = p.waiting.indexOf(id);
    if (at >= 0) {
      p.waiting.splice(at, 1);
      actionOn(s, a, true, null, feel, p.ctx, going);
    } else if (!a.reserve) {
      // Not at home when the first team went: being sent is all that counts.
      if (feel) feel(a);
      speakUp(s, a);
    }
  }
  for (const a of going) leave(s, a, 'sour');
}

/**
 * The commander has left the dock teams went from (1.83.0): undocked, docked again, or the day turned. What was left
 * on the board goes, and whoever stayed home is seen to as part of that action: they cool off, and mind being left.
 */
export function closeSending(s) {
  const p = s.bay && s.bay.sending;
  if (!p) return;
  s.bay.sending = null;
  s.board = null;
  const going = [];
  for (const id of p.waiting) {
    const a = s.agents.find((x) => x.id === id);
    if (a) actionOn(s, a, false, null, null, p.ctx, going);
  }
  for (const a of going) leave(s, a, 'sour');
}

/** What one action does to one agent: sent out, or at home, trained or left behind. */
function actionOn(s, a, isSent, trained, feel, ctx, going) {
  const atHome = a.status === 'ready' || a.status === 'injured' || a.status === 'veteran';
  if (atHome && !isSent) addHeat(a, -ctx.cool);
  if (a.reserve) {
    if (atHome && !isSent) for (const k of R.SKILL_IDS) a.skills[k] = Math.max(0, a.skills[k] - R.RESERVE.fade);
    return;
  }
  if (a.status === 'held' || a.status === 'veteran' || a.status === 'reporting') return;
  const start = a.mood;
  const d = R.MOOD.decay[a.traits.grudge];
  a.mood = start > 0 ? Math.max(0, start - d) : Math.min(0, start + d);
  const eased = a.mood;
  // What each cause weighs fades with the mood it made.
  const whyWas = { ...(a.why || {}) };
  const whyEased = fade(whyWas, start ? eased / start : 0);
  a.why = { ...whyEased };
  // Left at the bay while others went: only when a team did go (1.77.0). Training someone else is not that; it is
  // attention, which a jealous agent minds instead (bay.js).
  if (isSent) { if (feel) feel(a); }
  else if (ctx.sentAny && a.status === 'ready' && a.id !== trained) nudge(a, R.MOOD.benched * a.traits.ambition, 'benched');
  if (ctx.exposed) nudge(a, R.MOOD.exposed[a.traits.nerve], 'exposed');
  // Close-knit: the roster is bigger than they are used to. Someone who minds it a great deal never gets used to it.
  const knit = a.traits.closeKnit || 0;
  const over = knit >= 2 ? ctx.size - (a.usedTo || ctx.size) : 0;
  if (over > 0) {
    nudge(a, R.MOOD.crowded * over, 'crowded');
    if (knit === 2) {
      a.crowdedLeft = (a.crowdedLeft || 0) - 1;
      if (a.crowdedLeft <= 0) a.usedTo = ctx.size;
    }
  }
  // A grievance does not ease while whatever caused it goes on: this action's easing is taken back.
  if (start <= 0 && a.mood < eased) {
    a.mood = clamp(start + (a.mood - eased), R.MOOD.min, R.MOOD.max);
    a.why = unfade(whyWas, whyEased, a.why);
  }
  speakUp(s, a);
  a.sourFor = moodOf(a) === 'sour' ? a.sourFor + 1 : 0;
  if (a.notice) {
    if (moodOf(a) !== 'sour') {
      a.notice = null;
      say(s, 'agent', `${a.name} has come round, and is staying.`);
    } else {
      a.notice.left -= 1;
      if (a.notice.left <= 0 && a.status !== 'out') going.push(a);
    }
  } else {
    const limit = R.MOOD.sourLimit[Math.max(a.traits.ambition, a.traits.pride, a.traits.closeKnit || 0, a.traits.jealousy || 0)];
    if (limit != null && a.sourFor >= limit) {
      a.notice = { left: R.MOOD.noticeActions, day: s.clock.day };
      say(s, 'agent', `${a.name} has given notice. They have been sour for a long while, and will go their own way unless that changes.`);
      const why = whyOf(a);
      if (why.length) say(s, 'agent', `What weighs on ${a.name}: ${why.join(', and ')}.`);
    }
  }
}

// ---- injuries ----

function heal(s, a, text) {
  a.status = 'ready';
  a.injuredDay = null;
  a.injuredAtDock = null;
  say(s, 'agent', text);
}
/** With a medical track, an injury ends after so many docks at the bay, when that comes before the daily tick. */
export function healByDocks(s) {
  const need = R.MEDICAL.bayDocks[lvl(s, 'medical')];
  if (need == null) return;
  for (const a of s.agents) {
    if (a.status === 'injured' && a.injuredAtDock != null && s.bay.docksCounted - a.injuredAtDock >= need) heal(s, a, `${a.name} is fit again: the doctor's work.`);
  }
}
/** The day has turned: the injured are fit again, and everyone not out on a job cools a little. */
export function peopleTick(s) {
  const rooms = R.LODGING.rooms[(s.bay && s.bay.lodging) || 0];
  for (const a of s.agents) {
    if (a.status === 'injured' && a.injuredDay < s.clock.day) heal(s, a, `${a.name} is fit again.`);
    if (a.status === 'out') continue; // away on a job: no night at home
    addHeat(a, -(a.home === 'quiet' ? R.LODGING.quiet.coolPerNight : R.HEAT.coolPerTick));
    if (a.reserve) continue;
    // A night's sleep is the only thing that takes weariness off: how much depends on where they sleep, and a day
    // with no job in it counts double.
    const nights = a.workedToday ? 1 : R.LODGING.dayOff;
    a.load = a.home ? 0 : Math.max(0, (a.load || 0) - rooms.rest * nights);
    a.workedToday = false;
    if (a.status === 'held') continue;
    // Standing: an ambitious agent minds being lodged below what their record has earned, and likes being above it.
    const ambition = a.traits ? a.traits.ambition : 0;
    const expected = expectedTier(a);
    const gap = lodgingTier(s, a) - expected;
    if (ambition && gap < 0) {
      nudge(a, R.LODGING.slighted * ambition, 'rooms');
      if (!a.remarked) a.remarked = {};
      if (a.remarked.slight !== expected) {
        a.remarked.slight = expected;
        say(s, 'agent', `${a.name} thinks their record has earned better than ${rooms.name.replace(/^[A-Z]/, (ch) => ch.toLowerCase())}.`);
      }
    } else if (ambition && gap > 0) {
      nudge(a, R.LODGING.wellKept * ambition, 'rooms');
    }
    if (a.home === 'fine') nudge(a, R.LODGING.fine.moodPerNight, 'address');
    speakUp(s, a);
  }
}

export function doctor(s, input) {
  if (!atBay(s)) return 'The doctor works at Bay 42a.';
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a || a.status !== 'injured') return 'Nobody by that name is injured.';
  if (s.coins < R.COINS.doctor) return `The doctor costs ${coinWord(R.COINS.doctor)}.`;
  pay(s, -R.COINS.doctor, `The doctor saw ${a.name}`);
  heal(s, a, `The doctor has ${a.name} back on their feet.`);
  return null;
}

// ---- the assessor: a potential check ----

/** A ceiling as the assessor reports it: low, middling or high. Never the number. */
export const bandFor = (ceiling) => R.ASSESS.bands.find(([, upTo]) => ceiling <= upTo)[0];

export function check(s, input) {
  if (!atBay(s)) return 'The assessor works at Bay 42a.';
  const level = lvl(s, 'assessment');
  if (!level) return 'A potential check needs the assessment track.';
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a) return 'That agent is not on the roster.';
  if (a.checked || level >= 3) return `${a.name} has been assessed.`;
  const price = R.SALVAGE.check[level];
  const stop = spend(s, price, `Assessed ${a.name}`, input.with === 'coin', `A check costs ${salvageWord(price)}.`);
  if (stop) return stop;
  a.checked = true;
  s.stats.checks += 1;
  say(s, 'agent', `The assessor has looked ${a.name} over.`);
  return null;
}

// ---- Elite III: the rank above the ladder, bought ----

export function buyRank(s, input) {
  if (!atBay(s)) return 'That is arranged at Bay 42a.';
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a) return 'That agent is not on the roster.';
  const skill = String((input && input.skill) || '');
  if (!R.SKILLS[skill]) return 'Pick a skill.';
  const top = R.SKILLS[skill].ranks[R.TOP_RANK];
  if (a.elite3) return `${a.name} already holds ${R.SKILLS[a.elite3].ranks[R.BOUGHT_RANK]}, in ${R.SKILLS[a.elite3].name}.`;
  if (rankOf(a.skills[skill]) < R.TOP_RANK) return `${R.SKILLS[skill].name} has to reach ${top} first.`;
  if (s.coins < R.COINS.eliteIII) return `That costs ${coinWord(R.COINS.eliteIII)}.`;
  pay(s, -R.COINS.eliteIII, `${a.name} to ${R.SKILLS[skill].ranks[R.BOUGHT_RANK]} in ${R.SKILLS[skill].name}`);
  a.elite3 = skill;
  a.skills[skill] = R.BOUGHT_RANK * R.RANK_POINTS;
  say(s, 'agent', `${a.name} is now ${R.SKILLS[skill].ranks[R.BOUGHT_RANK]} in ${R.SKILLS[skill].name}.`);
  return null;
}

// ---- gear: the quartermaster ----

function gearOf(s, input) {
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a) return { error: 'That agent is not on the roster.' };
  const piece = String((input && input.piece) || '');
  if (!R.GEAR.pieces[piece]) return { error: 'Pick the weapon or the suit.' };
  if (a.status === 'out' || a.status === 'held') return { error: `${a.name} is not at the bay.` };
  return { a, piece, g: a.gear[piece] };
}
export const gearPrice = (g) => R.SALVAGE.gearGrade * (g.grade + 1);
export const gearRepairPrice = (g) => R.SALVAGE.gearRepair * g.grade;

export function buyGear(s, input) {
  if (!atBay(s)) return 'The quartermaster works at Bay 42a.';
  const { a, piece, g, error } = gearOf(s, input);
  if (error) return error;
  const max = R.GEAR.maxByLevel[lvl(s, 'gear')];
  if (g.damaged) return `${a.name}'s ${piece} needs repairing first.`;
  if (g.grade >= max) return max >= R.GEAR.maxByLevel[3] ? 'That is the top grade.' : `Grade ${max} is as far as the quartermaster goes at this level of the gear track.`;
  const price = gearPrice(g);
  const stop = spend(s, price, `${a.name}'s ${piece} to grade ${g.grade + 1}`, input.with === 'coin', `Grade ${g.grade + 1} costs ${salvageWord(price)}.`);
  if (stop) return stop;
  g.grade += 1;
  appease(a);
  envy(s, a, (o) => !!o.gear && o.gear[piece].grade < g.grade);
  s.stats.gearBought += 1;
  return null;
}

export function repairGear(s, input) {
  if (!atBay(s)) return 'The quartermaster works at Bay 42a.';
  const { a, piece, g, error } = gearOf(s, input);
  if (error) return error;
  if (!g.damaged) return `${a.name}'s ${piece} needs no repair.`;
  const price = gearRepairPrice(g);
  const stop = spend(s, price, `Repaired ${a.name}'s ${piece}`, input.with === 'coin', `That repair costs ${salvageWord(price)}.`);
  if (stop) return stop;
  g.damaged = false;
  s.stats.gearRepaired += 1;
  return null;
}

// ---- held agents: bail ----

export function bailPrice(s, a) {
  const advocate = s.agents.some((x) => x !== a && x.spec === 'advocate' && x.status === 'ready');
  const base = a.held && a.held.highRisk ? R.COINS.bail.highRisk : R.COINS.bail.base;
  return Math.max(0, base - (advocate ? R.COINS.bail.advocate : 0));
}
/** Home again, bailed or broken out. */
export function free(s, a, lines, how = 'bail') {
  a.status = 'ready';
  a.held = null;
  nudge(a, R.MOOD.freed, 'freed');
  note(s, a, 'freed', how === 'breakout' ? 'Broken out by the team.' : 'Out on bail.');
  award(s, a, 'walked', lines);
}
export function bail(s, input) {
  if (!atBay(s)) return 'Bail is arranged from Bay 42a.';
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a || a.status !== 'held') return 'Nobody by that name is being held.';
  const price = bailPrice(s, a);
  if (s.coins < price) return `Bail for ${a.name} is ${coinWord(price)}.`;
  if (price) pay(s, -price, `Bail for ${a.name}`);
  s.stats.bails += 1;
  say(s, 'agent', price ? `${a.name} is out on bail.` : `${a.name} is out: the advocate saw to it.`);
  dropBreakout(s, a);
  free(s, a, null);
  return null;
}

// ---- tenure: standing down, and what a veteran does next ----

const REMARKS = {
  10: (n) => `${n} has started talking about what comes after this work.`,
  5: (n) => `${n} says they have a handful of missions left in them.`,
  1: (n) => `${n} says the next mission is their last.`,
};

/** After a mission: is this agent's time up, or near it? Returns true when they are standing down. */
export function tenureCheck(s, a, lines) {
  const t = a.tenure;
  if (a.reserve || !t || t.at == null) return false;
  const left = t.at - a.record.missions;
  if (left <= 0) {
    a.status = 'veteran';
    a.injuredDay = null;
    a.injuredAtDock = null;
    a.notice = null;
    note(s, a, 'veteran', 'Stood down, their work done.');
    lines.push(`${a.name} has done what they came to do, and is standing down. What they do next is yours to settle at Bay 42a.`);
    return true;
  }
  const due = R.TENURE.remarksAt.filter((n) => left <= n && !t.said.includes(n));
  if (due.length) {
    t.said.push(...due);
    lines.push(REMARKS[Math.min(...due)](a.name));
  }
  return false;
}

export function veteran(s, input) {
  if (!atBay(s)) return "A veteran's future is settled at Bay 42a.";
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  if (!a || a.status !== 'veteran') return 'Nobody by that name is standing down.';
  const choice = String((input && input.choice) || '');
  if (choice === 'walk') { leave(s, a, 'walked'); return null; }
  if (choice === 'reserve') {
    if (s.agents.some((x) => x.reserve)) return 'The reserve already has its 07.';
    if (s.coins < R.COINS.reserve) return `Keeping ${a.name} on as the 07 costs ${coinWord(R.COINS.reserve)}.`;
    keepInReserve(s, a);
    return null;
  }
  if (choice === 'master') { promote(s, a); return null; }
  return 'That is not one of the choices.';
}

/** A veteran is kept on as the 07: in reserve, off the roster, paid by the job. */
export function keepInReserve(s, a) {
  pay(s, -R.COINS.reserve, `Kept ${a.name} on as the 07`);
  Object.assign(a, { reserve: true, status: 'ready', retiredAt: { ...a.skills }, notice: null, mood: 0, sourFor: 0, tenure: { kind: 'forGood', at: null, said: [] } });
  note(s, a, 'reserve', 'Kept on as the 07.');
  s.stats.reserved += 1;
  say(s, 'agent', `${a.name} is the 07 now: in reserve, off the roster, and ${coinWord(R.COINS.reserveJob)} a mission.`);
}

/**
 * An agent becomes the bay's master: off the roster for good, lending a rank in their best skill to anyone ranked
 * under them in it. Whoever held the role hands it on. As master they have no mood and no traits: nothing about the
 * roster troubles them any more.
 */
export function promote(s, a) {
  const skill = bestSkill(a);
  const old = s.bay.master;
  if (old && !old.keeper) s.wall.push({ kind: 'retired', name: old.name, detail: `Master of ${R.SKILLS[old.skill].name}`, day: s.clock.day, text: `Handed the master's role on to ${a.name}.` });
  s.bay.master = { id: a.id, name: a.name, nickname: a.nickname, spec: a.spec, skill, rank: rankOf(a.skills[skill]), lift: true, keeper: false, day: s.clock.day, missions: a.record.missions, successes: a.record.successes };
  s.agents = s.agents.filter((x) => x !== a);
  s.stats.masters += 1;
  say(s, 'agent', `${a.name} is the bay's master now. Anyone ranked under them in ${R.SKILLS[skill].name} works a rank higher in it.`);
}

/**
 * The commander picks which of the two faces the bay's master is shown with (1.88.0), and can change it at any time,
 * from anywhere. It is kept with the master, so whoever takes the seat next starts with none picked. It chooses a
 * picture and nothing else: the game writes no pronoun for anyone.
 */
export function masterFace(s, input) {
  const m = s.bay ? s.bay.master : null;
  if (!m || m.keeper) return "The keeper has a face of their own. This is for an agent who holds the master's seat.";
  const face = String((input && input.face) || '');
  if (!R.MASTER_FACES.includes(face)) return 'Pick one of the two faces.';
  m.face = face;
  return null;
}

/** What stops an agent being made master, or null. Someone standing down can always be. */
export function masterProblem(s, a) {
  if (!a || a.reserve) return 'That agent is not on the roster.';
  if (a.status === 'out') return `${a.name} is out on a mission.`;
  if (a.status === 'held') return `${a.name} is being held.`;
  if (a.status === 'reporting') return a.backFrom ? `${a.name} is away on ${a.backFrom}.` : `${a.name} has not reported to the bay yet.`;
  return null;
}
/** What making an agent master costs: nothing when they are standing down, coins before their time is up. */
export const masterPrice = (a) => (a.status === 'veteran' ? 0 : R.COINS.masterEarly);

/** The commander makes an agent the bay's master, at any point in their time with it. */
export function makeMaster(s, input) {
  if (!atBay(s)) return "The master's role is settled at Bay 42a.";
  const a = s.agents.find((x) => x.id === (input && input.agentId));
  const stop = masterProblem(s, a);
  if (stop) return stop;
  const price = masterPrice(a);
  if (s.coins < price) return `Making ${a.name} the master before their time is up costs ${coinWord(price)}.`;
  if (price) {
    pay(s, -price, `Made ${a.name} the master`);
    envy(s, a, (o) => o.record.missions > a.record.missions);   // passed over, with the longer record
  }
  promote(s, a);
  return null;
}
