// server/lepus/memorial.js
//
// A death, and what it does to the bay (1.76.0). These are professionals: nobody grieves on the clock. A teammate
// says a hard word over the fallen and the wall gets a proper memorial; the people behind the job get a name; and the
// crew want them. That anger is a score to settle: a job on the board whatever the dice say, with an edge for those
// who want it. Until it is settled an agent who has not lost anyone before is hot-headed about it (a degree of heat on
// every job); each loss they live through, and long service, makes them colder about the next. Left alone, a score
// cools after a few daily ticks.
//
// Every pick here is made from the names, not the run's dice, so a save carried forward gets the same words.

import * as R from './rules.js';
import { rankOf, say } from './core.js';
import { note } from './people.js';

/** A stable number from a text: the same names always pick the same words. */
export function hashOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const pick = (list, key) => list[hashOf(key) % list.length];
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const firstName = (name) => String(name || '').split(' ')[0] || name;
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const jobsWord = (n) => `${n < WORDS.length ? WORDS[n] : n} mission${n === 1 ? '' : 's'}`;

/** Hardened: they have lived through enough losses, or flown enough jobs, that the next one makes them colder, not careless. */
export const hardened = (a) => (a.losses || 0) >= R.PAYBACK.hardenLosses || ((a.record && a.record.missions) || 0) >= R.PAYBACK.hardenMissions;

/** The scores still open: a death nobody has settled yet, with someone still set on it. */
export const openScores = (s) => (s.scores || []).filter((x) => !x.settled && !x.closed);
export const scoreById = (s, id) => (s.scores || []).find((x) => x.id === id) || null;

/** Who on the roster worked with the fallen most, from the crew's record of who has been out with whom. */
function closestTo(s, fallenId, fallenName) {
  let best = null;
  for (const b of Object.values(s.bonds || {})) {
    const one = b.a.id === fallenId || (!fallenId && b.a.name === fallenName) ? b.b : b.b.id === fallenId || (!fallenId && b.b.name === fallenName) ? b.a : null;
    if (!one) continue;
    const agent = s.agents.find((x) => x.id === one.id);
    if (agent && (!best || b.jobs > best.jobs)) best = { agent, jobs: b.jobs };
  }
  return best;
}

/** The last word over the fallen: a teammate's, hard and short, and a vow. Nobody's: the master's or the keeper's. */
export function lastWords(s, fallen, killers) {
  const closest = closestTo(s, fallen.id || null, fallen.name);
  // A crew's name starts a sentence with a capital: "The Velvet Hook will not be that lucky."
  const fill = (line) => line.replace(/\{first\}/g, firstName(fallen.name))
    .replace(/(^|[.!?:]\s+)\{killers\}/g, (_, at) => `${at}${cap(killers)}`).replace(/\{killers\}/g, killers)
    .replace(/\{jobs\}/g, jobsWord(closest ? closest.jobs : 0));
  const key = `${fallen.name}:${killers}`;
  if (!closest) {
    const master = s.bay && s.bay.master && !s.bay.master.keeper ? s.bay.master.name : 'The keeper';
    return { by: master, text: fill(pick(R.LAST_WORDS.keeper, key)) };
  }
  const own = R.LAST_WORDS.bySpec[fallen.spec] || [];
  return { by: closest.agent.name, text: fill(pick([...own, ...own, ...R.LAST_WORDS.general], key)) };
}

/** What stays on the wall: a few of the things the agent's own record holds, newest first. */
function momentsOf(a) {
  const kept = (a.story || []).filter((e) => ['ribbon', 'rank', 'peak'].includes(e.kind) || (e.kind === 'job' && /Carried it\.$/.test(e.text)));
  return kept.slice(-R.PAYBACK.moments).reverse().map((e) => ({ day: e.day, text: e.text }));
}

/**
 * An agent did not come back. Their memorial goes on the wall, a teammate says the last word, the people behind the
 * job get a name, and everyone who worked with them wants that crew. Returns the memorial, for the debrief.
 */
export function onDeath(s, a, m, { kind, ship }) {
  const def = R.MISSIONS[m.kind];
  const killers = pick(R.PAYBACK.crews, `${a.name}:${s.clock.day}:${m.id}`);
  const words = lastWords(s, { id: a.id, name: a.name, spec: a.spec }, killers);
  if (!s.scores) s.scores = [];
  s.ids.score = (s.ids.score || 0) + 1;
  const score = { id: `k${s.ids.score}`, fallen: a.name, by: killers, kind: m.kind, level: m.level || 0, day: s.clock.day, settled: null, closed: false };
  s.scores.push(score);
  const memorial = {
    name: a.name, spec: a.spec, specName: R.SPECS[a.spec].name, nickname: a.nickname || null, rank: rankOf(a.skills[R.SPECS[a.spec].skill]), tier: a.tier || 'ordinary',
    face: a.face || null,   // their own picture, on the wall too (1.82.0)
    joinedDay: a.joinedDay ?? null, missions: a.record.missions, won: a.record.successes, ribbons: a.ribbons.map((id) => (R.RIBBONS[id] ? R.RIBBONS[id].name : id)),
    moments: momentsOf(a), how: `Killed on ${/^[aeiou]/i.test(def.name) ? 'an' : 'a'} ${kind} mission${ship ? `, out of ${ship.name}` : ''}.`,
    // What they could do, as it stood (1.77.0): each skill's rank and name, and whether it had gone as far as it would.
    skills: R.SKILL_IDS.map((k) => { const rank = rankOf(a.skills[k]); return { id: k, name: R.SKILLS[k].name, rank, rankName: R.SKILLS[k].ranks[rank], peaked: !!(a.peaked && a.peaked[k]) }; }),
    killers, words, score: score.id, settled: null, closed: false,
  };
  s.wall.push({ kind: 'agent', name: a.name, detail: R.SPECS[a.spec].name, day: s.clock.day, text: `Killed on ${/^[aeiou]/i.test(def.name) ? 'an' : 'a'} ${kind} mission. ${a.record.missions} mission${a.record.missions === 1 ? '' : 's'}, ${a.record.successes} won.`, memorial });
  say(s, 'agent', `${a.name} did not come back from the ${kind}. ${cap(killers)} did it. ${words.by}: "${words.text}"`);
  wantIt(s, score, a.id, a.name);
  return memorial;
}

/** Everyone who worked with the fallen wants the crew that did it: the closest longest, the hardened not so long. */
function wantIt(s, score, fallenId, fallenName) {
  for (const b of Object.values(s.bonds || {})) {
    const one = b.a.id === fallenId || (!fallenId && b.a.name === fallenName) ? b.b : b.b.id === fallenId || (!fallenId && b.b.name === fallenName) ? b.a : null;
    const agent = one ? s.agents.find((x) => x.id === one.id) : null;
    if (!agent || !b.jobs) continue;
    const cold = hardened(agent);
    const ticks = Math.max(1, R.PAYBACK.days + Math.min(R.PAYBACK.closeBonus, Math.floor(b.jobs / R.PAYBACK.perJobs)) - (cold ? R.PAYBACK.hardenedLess : 0));
    // A second loss before the first is settled: they want the newer crew, for as long as the longer of the two.
    const until = s.clock.day + ticks;
    agent.wants = { score: score.id, untilDay: Math.max(until, agent.wants ? agent.wants.untilDay : 0) };
    agent.losses = (agent.losses || 0) + 1;
    note(s, agent, 'loss', `Lost ${fallenName}. Wants revenge on ${score.by}.`);
  }
}

/** A score job is home. Won, it is settled: the memorial says who did it, and everyone who went earns a ribbon. */
export function settleScore(s, m, res, crew, lines, award) {
  const score = scoreById(s, m.target);
  if (!score || score.settled || score.closed) return;
  if (!res.success) {
    lines.push(`${cap(score.by)} are still out there.`);
    return;
  }
  const names = crew.map((a) => a.name);
  score.settled = { by: names, day: s.clock.day };
  const wall = wallOf(s, score.id);
  if (wall && wall.memorial) wall.memorial.settled = { by: names, day: s.clock.day };
  else if (wall) wall.settled = { by: names, day: s.clock.day };
  lines.push(`The score for ${score.fallen} is settled. ${cap(score.by)} are done.`);
  for (const a of s.agents) {
    if (a.wants && a.wants.score === score.id) { delete a.wants; note(s, a, 'loss', `The score for ${score.fallen} is settled.`); }
  }
  for (const a of crew) award(s, a, 'score', lines);
}

/** The day turns: anger that has run its course is let go, and a score nobody wants any more is closed, unsettled. */
export function coolScores(s) {
  for (const a of s.agents) {
    if (!a.wants || s.clock.day < a.wants.untilDay) continue;
    const score = scoreById(s, a.wants.score);
    delete a.wants;
    if (score) note(s, a, 'loss', `Let the score with ${score.by} go.`);
  }
  for (const score of openScores(s)) {
    if (s.agents.some((a) => a.wants && a.wants.score === score.id)) continue;
    score.closed = true;
    const wall = wallOf(s, score.id);
    if (wall && wall.memorial) wall.memorial.closed = true;
    else if (wall) wall.closed = true;
    say(s, 'agent', `Nobody is set on ${score.by} any more. The score for ${score.fallen} goes unsettled.`);
  }
}

/** A degree of heat on every job for an agent who is set on a score and not yet hardened: they are not careful about it. */
export const hotHeaded = (a) => !!a.wants && !hardened(a);

/** The wall's entry a score belongs to: a fallen agent's memorial, or a lost ship's line (1.77.0). */
const wallOf = (s, id) => s.wall.find((w) => (w.memorial && w.memorial.score === id) || w.score === id) || null;

/** A memorial as it stands now: a debrief keeps a copy from the day, but whether the score is settled is the wall's. */
export function liveMemorial(s, mem) {
  if (!mem) return null;
  const wall = wallOf(s, mem.score);
  return wall && wall.memorial ? { ...mem, settled: wall.memorial.settled, closed: !!wall.memorial.closed } : mem;
}

/**
 * Someone's own ship did not come back, and they did (1.77.0). The people behind the job get a name, the wall's line
 * for the ship carries the score, and its owner wants them, as for one of the crew: a score job goes on the board.
 */
export function onShipLost(s, m, ship, owner, wall, lines) {
  const killers = pick(R.PAYBACK.crews, `${ship.name}:${s.clock.day}:${m.id}`);
  if (!s.scores) s.scores = [];
  s.ids.score = (s.ids.score || 0) + 1;
  const score = { id: `k${s.ids.score}`, fallen: ship.name, ship: true, by: killers, kind: m.kind, level: m.level || 0, day: s.clock.day, settled: null, closed: false };
  s.scores.push(score);
  if (wall) Object.assign(wall, { score: score.id, killers, settled: null, closed: false });
  const ticks = Math.max(1, R.PAYBACK.days + R.PAYBACK.closeBonus - (hardened(owner) ? R.PAYBACK.hardenedLess : 0));
  owner.wants = { score: score.id, untilDay: Math.max(s.clock.day + ticks, owner.wants ? owner.wants.untilDay : 0) };
  note(s, owner, 'loss', `Lost ${ship.name}, their ship. Wants revenge on ${killers}.`);
  lines.push(`${ship.name} was ${owner.name}'s ship. ${cap(killers)} did it, and ${owner.name} wants revenge.`);
  return score;
}

/**
 * Carrying a save forward (1.77.0): a death remembered before this build leads the debrief it happened in, while that
 * debrief is kept, in place of its one line; and the Journal names the crew behind it, once.
 */
export function attachOld(j, w) {
  const mem = w.memorial;
  if (!Array.isArray(mem.skills)) mem.skills = skillsFromDebriefs(j, w.name);
  const line = `${w.name} did not come back from the`;
  for (const m of j.missions || []) {
    const d = m.debrief;
    if (!d || d.lost || !Array.isArray(d.lines) || !d.lines.some((l) => l.startsWith(line))) continue;
    d.lost = { ...mem };
    d.lines = d.lines.filter((l) => !l.startsWith(line));
    break;
  }
  if (!Array.isArray(j.feed)) j.feed = [];
  if (!j.feed.some((f) => f.text.includes(mem.killers) && f.text.includes(w.name))) {
    j.feed.push({ at: j.clock ? j.clock.playSeconds : 0, day: j.clock ? j.clock.day : 0, kind: 'agent', text: `${w.name} did not come back. ${cap(mem.killers)} did it. ${mem.words.by}: "${mem.words.text}"` });
  }
}

// ---- carrying a save forward (1.76.0): a death before memorials gets one, from what the save still holds ----

/** The things the fallen did, as the debriefs they appear in still tell them: newest first, a few. */
function momentsFromDebriefs(j, name) {
  const out = [];
  for (const m of j.missions || []) {
    if (!m.debrief || !Array.isArray(m.debrief.lines)) continue;
    for (const line of m.debrief.lines) {
      if (!line.includes(name) || /did not come back|was glad of the company|would rather have gone/.test(line)) continue;
      if (/took the hard part|is now|earned the|carried it/i.test(line)) out.push({ day: m.debrief.day ?? null, text: line });
    }
  }
  return out.slice(-R.PAYBACK.moments).reverse();
}

/**
 * What an agent killed before memorials were kept could do, as far as the debriefs they appear in still say (1.77.0):
 * each skill a debrief named a rank in, the latest of them, and whether it had gone as far as it would. The rest are
 * not known.
 */
function skillsFromDebriefs(j, name) {
  const known = new Map();
  const done = (j.missions || []).filter((m) => m.debrief && Array.isArray(m.debrief.lines)).sort((p, q) => (p.debrief.collectedAt ?? 0) - (q.debrief.collectedAt ?? 0));
  for (const m of done) {
    for (const line of m.debrief.lines) {
      let hit = null;
      let peaked = false;
      const now = line.startsWith(`${name} is now `) ? /^.+ is now (.+) in (\w+)\.$/.exec(line) : null;
      const top = line.startsWith(`${name} has gone as far as they will in `) ? /in (\w+): (.+)\.$/.exec(line) : null;
      if (now) hit = { skill: now[2], rankName: now[1] };
      else if (top) { hit = { skill: top[1], rankName: top[2] }; peaked = true; }
      if (!hit) continue;
      const id = R.SKILL_IDS.find((k) => R.SKILLS[k].name === hit.skill);
      const rank = id ? R.SKILLS[id].ranks.indexOf(hit.rankName) : -1;
      if (rank >= 0) known.set(id, { id, name: R.SKILLS[id].name, rank, rankName: hit.rankName, peaked });
    }
  }
  return R.SKILL_IDS.filter((k) => known.has(k)).map((k) => known.get(k));
}

/** A wall entry for an agent killed before memorials were kept: the memorial, and a score when the death is recent. */
export function rememberOld(j, w) {
  const spec = Object.keys(R.SPECS).find((k) => R.SPECS[k].name === w.detail) || null;
  const got = /(\d+) missions?, (\d+) won/.exec(w.text || '');
  const killers = pick(R.PAYBACK.crews, `${w.name}:${w.day}`);
  const words = lastWords(j, { id: null, name: w.name, spec }, killers);
  if (!j.ids) j.ids = {};
  j.ids.score = (j.ids.score || 0) + 1;
  const score = { id: `k${j.ids.score}`, fallen: w.name, by: killers, kind: null, level: Math.max(0, ...[0, ...(j.missions || []).filter((m) => m.debrief && m.debrief.day === w.day).map((m) => m.level || 0)]), day: w.day, settled: null, closed: false };
  w.memorial = {
    name: w.name, spec, specName: w.detail || null, nickname: null, rank: null, tier: 'ordinary', joinedDay: null, face: null,
    missions: got ? Number(got[1]) : null, won: got ? Number(got[2]) : null, ribbons: [],
    moments: momentsFromDebriefs(j, w.name), how: w.text ? w.text.split('. ')[0] + '.' : null,
    killers, words, score: score.id, settled: null, closed: false,
  };
  if (!j.scores) j.scores = [];
  j.scores.push(score);
  const recent = j.clock && j.clock.day - w.day <= R.PAYBACK.days;
  if (recent) wantIt(j, score, null, w.name);
  else { score.closed = true; w.memorial.closed = true; }
}
