// server/lepus/afterword.js
//
// What counted on a job (1.71.0): the debrief's own account of who and what made the difference, in words and ranks,
// never in points. It is built from the same parts the master's reasons are built from, as they stood when the team
// left: those are kept on the mission at send (they used to be worked out and thrown away), with who was behind
// each, and each phase's roll is kept beside its chance. So it says what was true on the day, not what would be
// true of the same people now.
//
// A debrief gets up to four lines: what helped most, what was against them, how close it was, and, when the
// master's word was well off the truth, that it was. A team sent before these were kept gets none.

import * as R from './rules.js';
import { an, effRank, verdictOf } from './core.js';
import { bandOf, fitOf, tierOf } from './ships.js';
import { companyFit, masterId, moodOf, restOf, stanceWith } from './people.js';

const RANKS = ['', 'a rank', 'two ranks', 'three ranks', 'four ranks', 'five ranks', 'six ranks'];
const HALF_RANKS = ['half a rank', 'a rank and a half', 'two and a half ranks', 'three and a half ranks', 'four and a half ranks', 'five and a half ranks'];
/** A gap in ranks, in words. Form on the day moves a rank by halves, so a gap can be a half (1.76.0). */
const ranks = (n) => {
  const x = Math.min(6, Math.round(Math.abs(n) * 2) / 2);
  return Number.isInteger(x) ? RANKS[x] || 'six ranks' : HALF_RANKS[Math.floor(x)];
};

/** How an agent was when they left, as the one thing that told most: rested or worn, pleased or sour, and so on. */
function formWord(s, a, size) {
  if (!a || a.reserve) return null;
  const company = companyFit(a, size);
  const stance = stanceWith(s, a, masterId(s));
  const told = [
    [R.FORM.rest[restOf(s, a)], { sharp: 'sharp', tired: 'tired', wornOut: 'worn out' }[restOf(s, a)]],
    [R.FORM.mood[moodOf(a)], { pleased: 'in good spirits', sour: 'sour' }[moodOf(a)]],
    [company === 'fit' ? R.FORM.company.fit : company === 'against' ? R.FORM.company.against : 0, company === 'fit' ? 'in the company they like' : 'not in the company they like'],
    [stance === 'trusts' ? R.FORM.master.trusts : stance === 'atOdds' ? R.FORM.master.atOdds : 0, stance === 'trusts' ? 'sure of the master' : 'at odds with the master'],
  ].filter(([v, word]) => v && word);
  const total = told.reduce((n, [v]) => n + v, 0);
  if (!total) return null;
  const main = told.filter(([v]) => Math.sign(v) === Math.sign(total)).sort((x, y) => Math.abs(y[0]) - Math.abs(x[0]))[0];
  return main ? { v: total, word: main[1] } : null;
}

/**
 * Who was behind each part of a team's chances, taken when the team leaves: names and plain facts only, so the
 * debrief can speak of them however the roster has changed by then.
 */
export function castOf(s, offer, agents, ships, lead, assignments = [], { form = null, pilot: flying = null } = {}) {
  const def = R.MISSIONS[offer.kind];
  const level = offer.level || 0;
  // Ranks as the odds counted them: their own, the master's lift, and their form on the day (1.76.0).
  const at = (a, skill) => effRank(s, a, skill) + (form && form[a.id] != null ? form[a.id] : 0);
  const bestIn = (skill) => [...agents].sort((x, y) => at(y, skill) - at(x, skill) || (y.skills[skill] || 0) - (x.skills[skill] || 0))[0] || null;
  const second = def.second ? bestIn(def.second) : null;
  const pilot = flying || bestIn('piloting');
  const wanted = def.hull === 'any' ? [] : ships.filter((x) => R.HULLS[x.hull].role === def.hull).sort((x, y) => tierOf(y) - tierOf(x));
  const want = R.TRANSIT.hullRole[def.approach];
  const suited = ships.filter((x) => R.HULLS[x.hull].role === want);
  const worn = [...ships].sort((x, y) => x.condition - y.condition)[0];
  const hot = [...agents].sort((x, y) => (y.heat || 0) - (x.heat || 0))[0];
  const edge = agents.find((a) => def.edge.includes(a.spec)) || null;
  const moveEdge = agents.find((a) => a.spec === R.TRANSIT.edgeSpec[def.approach]) || null;
  const knows = assignments.map((p) => agents.find((x) => x.id === p.agentId)).find((a) => a && a.flown && assignments.some((p) => p.agentId === a.id && a.flown[p.shipId] && a.flown[p.shipId].n >= R.SHIPS.trusty.agentMissions)) || null;
  // Fittings (1.78.0): the ship the pilot flew, and the best-armed ship sent.
  const flownIn = pilot ? ships.find((x) => assignments.some((p) => p.agentId === pilot.id && p.shipId === x.id)) || null : null;
  const armed = [...ships].sort((x, y) => fitOf(y).arms - fitOf(x).arms)[0] || null;
  const named = (x) => `${R.HULLS[x.hull].name} ${x.name}`;
  return {
    lead: lead ? lead.name : null,
    mainGap: lead ? at(lead, def.main) - level : 0,
    second: second ? second.name : null,
    secondGap: second && def.second ? at(second, def.second) - level : 0,
    pilot: pilot ? pilot.name : null,
    pilotGap: pilot ? at(pilot, 'piloting') - level : 0,
    edge: edge ? { name: edge.name, spec: R.SPECS[edge.spec].name.toLowerCase() } : null,
    moveEdge: moveEdge ? moveEdge.name : null,
    hull: wanted[0] ? `${R.HULLS[wanted[0].hull].name} ${wanted[0].name}` : null,
    moveHull: suited[0] ? `${R.HULLS[suited[0].hull].name} ${suited[0].name}` : null,
    worn: worn && bandOf(worn.condition) !== 'sound' ? { name: worn.name, band: bandOf(worn.condition) } : null,
    hot: hot && (hot.heat || 0) > R.HEAT.free ? hot.name : null,
    knows: knows ? knows.name : null,
    fast: flownIn && fitOf(flownIn).speed ? named(flownIn) : null,
    armed: armed && fitOf(armed).arms ? named(armed) : null,
    gear: lead && lead.gear ? lead.gear.weapon.grade : null,
    form: formWord(s, lead, agents.length),
    extra: Math.max(0, agents.length - 1),
  };
}

/** Each thing that moved the team's chances, as a clause, with how much it moved them (for ranking only). */
function clauses(m) {
  const def = R.MISSIONS[m.kind];
  const C = m.cast;
  const job = m.parts.job;
  const move = m.parts.move;
  const main = R.SKILLS[def.main].name;
  const out = [];
  const add = (key, v, text) => { if (v && text) out.push({ key, v, text }); };
  const against = (gap, skill, who) => (gap < 0 ? `${who} was ${ranks(gap)} under the job in ${skill}` : `${who} had little to spare in ${skill}`);
  const over = (gap, skill, who) => (gap > 0 ? `${who} was ${ranks(gap)} over the job in ${skill}` : `${who} was a match for the job in ${skill}`);

  if (C.lead) add('main', job.main, job.main > 0 ? over(C.mainGap, main, C.lead) : against(C.mainGap, main, C.lead));
  if (def.second && C.second) {
    const second = R.SKILLS[def.second].name;
    add('second', job.second, job.second > 0 ? over(C.secondGap, second, C.second) : `nobody was closer than ${ranks(C.secondGap || -1)} under the job in ${second}`);
  }
  add('team', job.team, job.team > R.ODDS.perExtraAgent ? 'two more pairs of hands were within reach of the job' : 'a second pair of hands was within reach of the job');
  if (C.edge) add('edge', job.edge, `this is ${an(C.edge.spec)}'s kind of work, and ${C.edge.name} is one`);
  add('fit', job.fit, job.fit > 0 ? `the ${C.hull || 'right hull'} was the hull the job wanted` : 'no hull of the kind the job wanted went');
  if (C.lead && C.gear) add('gear', job.gear, `${C.lead} carried a grade ${C.gear} weapon`);
  add('tier', job.tier || move.tier, C.hull || C.moveHull ? `the ${C.hull || C.moveHull} is a better class of hull` : 'a better class of hull');
  add('wing', job.wing, 'a second ship brought more guns');
  if (C.worn) add('condition', Math.min(job.condition, move.condition), `${C.worn.name} went out ${C.worn.band}`);
  if (C.pilot) add('pilot', move.pilot, move.pilot > 0 ? over(C.pilotGap, 'Piloting', C.pilot) : against(C.pilotGap, 'Piloting', C.pilot));
  if (C.moveEdge) add('approach', move.edge, `${C.moveEdge} flies the way a ${def.approach} approach wants`);
  add('moveFit', move.fit, move.fit > 0 ? `the ${C.moveHull || 'right hull'} suits a ${def.approach} approach` : `the hulls sent were wrong for a ${def.approach} approach`);
  if (C.hot) add('heat', move.heat, `${C.hot} was running hot, and was watched for`);
  add('speed', move.speed, `the ${C.fast || 'ship'} has heat sinks and thrusters fitted`);
  add('arms', job.arms, `the ${C.armed || 'ship'} carries shields and weapons`);
  if (C.knows) add('trusty', move.trusty, `${C.knows} knows their ship`);
  else add('trusty', move.trusty, 'an old hull that has never let anyone down');
  if (C.form && C.lead) add('form', C.form.v * R.ODDS.perRankMain, `${C.lead} went out ${C.form.word}`);
  // What happened on the way, where it changed the job itself.
  // A job sent with one agent speaks of them by name, not as a team (1.77.0).
  const one = m.assignments && m.assignments.length === 1 ? C.lead : null;
  if (m.track && m.track.in === 'seen') add('seen', R.CASCADE.seenJob, one ? `${one} was seen going in` : 'they were seen going in');
  if (m.mods && m.mods.pay > 1) add('more', R.EVENTS.more.job, one ? `${one} went for more than the brief asked` : 'they went for more than the brief asked');
  return out;
}

const listed = (items) => items.map((x) => x.text).join('; ');

/** Whether the agent on the riskiest job carried a won job: their own part of it was the largest thing for the team. */
export function carriedIt(m, res) {
  if (!m.parts || !m.cast || !res || !res.success || res.aborted) return false;
  const top = clauses(m).filter((x) => x.v >= R.AFTERWORD.matters).sort((x, y) => y.v - x.v)[0];
  return !!top && (top.key === 'main' || top.key === 'gear' || top.key === 'form');
}

/** The debrief's account of what counted: up to four lines. Empty for a team pulled out, or sent before parts were kept. */
export function whatCounted(m, res) {
  if (!m.parts || !m.cast || !res || res.aborted) return [];
  const all = clauses(m);
  const helped = all.filter((x) => x.v >= R.AFTERWORD.matters).sort((x, y) => y.v - x.v).slice(0, R.AFTERWORD.shown);
  const hurt = all.filter((x) => x.v <= -R.AFTERWORD.matters).sort((x, y) => x.v - y.v).slice(0, R.AFTERWORD.shown);
  const lines = [];
  const upper = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  if (helped.length) lines.push(`${carriedIt(m, res) ? `${m.cast.lead} carried it. ` : ''}What helped most: ${listed(helped)}.`);
  const one = m.assignments && m.assignments.length === 1 ? m.cast.lead : null;
  if (hurt.length) lines.push(`What was against ${one || 'them'}: ${listed(hurt)}.`);

  // How close it was: the roll that decided the job, against its chance, and the chance it was sent at.
  const r = (m.rolls && (m.rolls.push || m.rolls.job)) || null;
  if (res.success) {
    if (m.longOdds || m.odds < R.AFTERWORD.longOdds) lines.push(`${one || 'They'} pulled it off against the odds.`);
    else if (r && r.chance - r.value < R.AFTERWORD.near) lines.push('The job itself nearly went wrong.');
    else if (r && r.chance - r.value >= R.AFTERWORD.easy) lines.push('The job itself went smoothly.');
  } else if (m.odds >= R.AFTERWORD.shouldWin) lines.push('The job should have worked: that was bad luck.');
  else if (r && r.value - r.chance < R.AFTERWORD.near) lines.push('The job itself nearly came off.');

  // The master's word against the truth, when the two were a word apart and well apart.
  if (m.read && m.read.win != null && Math.abs(m.read.win - m.odds) >= R.AFTERWORD.readOff && verdictOf(m.read.win) !== verdictOf(m.odds)) {
    const by = m.read.by ? m.read.by.replace(/^The /, 'the ') : 'the master';
    lines.push(upper(`this was ${m.read.win > m.odds ? 'harder' : 'easier'} than ${by} said.`));
  }
  return lines;
}
