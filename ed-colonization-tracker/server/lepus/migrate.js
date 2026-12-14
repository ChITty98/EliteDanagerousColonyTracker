// server/lepus/migrate.js
//
// Carrying an older save forward. A run is never thrown away for being old: store.js keeps a copy of the file as it
// was, and this turns it into the current shape. Everyone and everything in it stays; what the older build did not
// have starts from nothing (salvage, heat, exposure, the bay's levels) or is rolled now from the save's own dice
// (each agent's traits and how long they mean to stay).

import * as R from './rules.js';
import { ACTS_KEY, an, listNames, rollPick, rollUnit, say, skillCap, zeroStats } from './core.js';
import { bond, chooseFace, daringOf, recruitRead, rollCompany, rollTenure, rollTraits, wearFace } from './people.js';
import { zeroLevels } from './bay.js';
import { isHighProfile, salvageFor } from './missions.js';
import { attachOld, rememberOld } from './memorial.js';
import { newHunt } from './hunt.js';
import { sizeOf } from './score.js';

/** Bring an older save up to this version, in place. Returns it, or null when it is not one this build can carry forward. */
export function migrate(j) {
  if (!j || typeof j !== 'object') return null;
  if (j.version === 3) fromV3(j);
  if (j.version === 4) fromV4(j);
  if (j.version === 5) fromV5(j);
  if (j.version === 6) fromV6(j);
  if (j.version === 7) fromV7(j);
  if (j.version === 8) fromV8(j);
  if (j.version === 9) fromV9(j);
  if (j.version === 10) fromV10(j);
  if (j.version === 11) fromV11(j);
  if (j.version === 12) fromV12(j);
  if (j.version === 13) fromV13(j);
  if (j.version === 14) fromV14(j);
  if (j.version === 15) fromV15(j);
  if (j.version === 16) fromV16(j);
  if (j.version === 17) fromV17(j);
  if (j.version === 18) fromV18(j);
  if (j.version === 19) fromV19(j);
  return j.version === R.SAVE_VERSION ? j : null;
}

/**
 * 1.85 to 1.97: the Copperhead replaces the Type-8 Transporter as the second tier's smuggler hull. Every Type-8 the
 * hangar holds becomes a Copperhead and keeps everything else: its name, condition, repairs, fittings, title
 * cleaning, record, plaudits, nickname, owner and who has flown it. Same tier and role, so its price, its berth and
 * its nickname pool do not change; it seats three now, not one. The hull named in a debrief still kept, and a
 * contact's prize of a Type-8, become the Copperhead too. What the Journal, the ledger and the wall already say in
 * words (a ship bought or destroyed as a Type-8) is the record of what happened and is left as it was. No dice.
 */
function fromV19(j) {
  const OLD = 'type_8';
  const NEW = 'copperhead';
  for (const x of j.ships || []) if (x && x.hull === OLD) x.hull = NEW;
  for (const m of j.missions || []) {
    const team = m && m.debrief && Array.isArray(m.debrief.team) ? m.debrief.team : [];
    for (const t of team) if (t && t.hull === OLD) t.hull = NEW;
  }
  const prize = j.real && j.real.contact && j.real.contact.prize;
  if (prize && prize.hull === OLD) prize.hull = NEW;
  if (j.event && j.event.hull === OLD) j.event.hull = NEW;
  if (j.candidate && j.candidate.hull === OLD) j.candidate.hull = NEW;
  j.version = 20;
  return j;
}

/**
 * 1.84 to 1.85: Orion's hunt, Dark Lepus's legend and the run's end. The hunt starts from nothing: it was not being
 * counted before, so nothing the run did before counts toward it. The legend is the run's own, so it is made up from
 * its record: each won mission whose debrief is still kept adds its size, and each older win (the save keeps only the
 * latest debriefs) adds the kept wins' average, or the least a win is worth when none is kept. How exposed the bay
 * was at each action was not kept before either: the score's secrecy counts from here.
 */
function fromV18(j) {
  const kept = (j.missions || []).filter((m) => m && m.status === 'collected' && m.debrief && m.debrief.success && !R.LEGEND.silent.includes(m.kind));
  let points = 0;
  for (const m of kept) { points += sizeOf(m); m.legendDone = true; }
  const won = Math.max(0, ((j.stats && j.stats.successes) || 0) - ((j.stats && j.stats.coverups) || 0));
  const older = Math.max(0, won - kept.length);
  const least = Math.min(...Object.values(R.LEGEND.size.byRisk));
  j.legend = { points: Math.round(points + older * (kept.length ? points / kept.length : least)) };
  j.hunt = newHunt();
  j.final = null;
  for (const k of ['falseTrails', ...Object.values(ACTS_KEY)]) if (!Number.isFinite(j.stats[k])) j.stats[k] = 0;
  j.version = 19;
  return j;
}

/**
 * 1.83 to 1.84: the order teams came home. An older save never kept when a team got back, so every team already home
 * (its debrief waiting or read) is put in order by when its last phase ended, the earlier sent first among equals, and
 * that time is taken as when it got home. The count of teams home starts from theirs.
 */
function fromV17(j) {
  const home = (j.missions || []).filter((m) => m && (m.status === 'back' || m.status === 'collected'))
    .sort((p, q) => (p.phaseEndsAt ?? 0) - (q.phaseEndsAt ?? 0) || (p.seq ?? 0) - (q.seq ?? 0));
  home.forEach((m, i) => { m.backOrder = i + 1; m.backAt = m.phaseEndsAt ?? null; });
  j.ids.back = home.length;
  j.version = 18;
  return j;
}

/**
 * 1.82 to 1.83: no dock has had teams go from it yet under the new rule, and a candidate waiting at this dock is
 * given the read they would have had when they approached. Agents already on the books keep none.
 */
function fromV16(j) {
  if (j.bay && j.bay.sending === undefined) j.bay.sending = null;
  if (j.candidate && j.candidate.spec && j.candidate.potential && !j.candidate.read) j.candidate.read = recruitRead(j, j.candidate);
  j.version = 17;
  return j;
}

/** The name hash the page picked an agent's picture by before 1.82.0 (FNV-1a, as AgentFace.tsx has it). */
const nameHash = (name) => {
  let h = 2166136261;
  const t = String(name || '');
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};

/**
 * 1.81 to 1.82: each agent's own face. Everyone on the books, the longest-serving first, keeps the picture the page
 * gave them by name where nobody of their kind already has it, and the rest take a free one; the candidate too. How
 * often each face has been worn starts from those.
 */
function fromV15(j) {
  j.faces = {};
  const n = R.FACES.perSpec;
  const order = [...(j.agents || [])].filter((a) => a && a.spec).sort((p, q) => (p.joinedAt ?? 0) - (q.joinedAt ?? 0));
  const taken = {};
  for (const a of order) {
    const mine = taken[a.spec] || (taken[a.spec] = new Set());
    const was = ((nameHash(a.name) >>> 12) % 4) + 1;
    let face = a.face && !mine.has(a.face) ? a.face : !mine.has(was) ? was : null;
    for (let f = 1; face == null && f <= n; f++) if (!mine.has(f)) face = f;
    a.face = face || was;
    mine.add(a.face);
    wearFace(j, a.spec, a.face);
  }
  if (j.candidate && j.candidate.spec && !j.candidate.face) j.candidate.face = chooseFace(j, j.candidate.spec);
  j.version = 16;
  return j;
}

/** 1.80 to 1.81: leaders' names (none yet), and where each faction's regard stood as the day began (where it is now). */
function fromV14(j) {
  if (!j.leaders || typeof j.leaders !== 'object') j.leaders = {};
  for (const e of Object.values(j.regard || {})) if (e && e.dayStart === undefined) e.dayStart = e.points || 0;
  j.version = 15;
  return j;
}

/**
 * 1.79 to 1.80: regard, the board's factions, the bay's system, Orion's callers. Nobody has any regard yet. A
 * simulation's bay is in its one system; a real run's learns its system at the next dock there. Offers already on the
 * board keep no faction.
 */
function fromV13(j) {
  if (!j.regard || typeof j.regard !== 'object') j.regard = {};
  if (j.local === undefined) j.local = null;
  if (!j.orion || typeof j.orion !== 'object' || !Array.isArray(j.orion.calls)) j.orion = { calls: [] };
  if (j.bay) {
    if (j.bay.systemAddress === undefined) j.bay.systemAddress = j.mode === 'sim' ? 'sim' : null;
    for (const k of ['system', 'host', 'shut']) if (j.bay[k] === undefined) j.bay[k] = null;
  }
  j.stats = { ...zeroStats(), ...(j.stats || {}) };
  if (j.real && j.real.journal && (!j.real.journal.systems || typeof j.real.journal.systems !== 'object')) j.real.journal.systems = {};
  j.version = 14;
  return j;
}

/**
 * 1.78 to 1.79: plaudits. Every ship starts with none, and no nickname; its counts toward them come from the debriefs
 * still kept that name it (wins by kind, and how each way out went), so a plaudit already earned arrives on its next mission.
 */
function fromV12(j) {
  for (const x of j.ships || []) {
    if (!Array.isArray(x.plaudits)) x.plaudits = [];
    if (x.nickname === undefined) x.nickname = null;
    if (!x.runs || typeof x.runs !== 'object') x.runs = runsFrom(j, x);
  }
  j.version = 13;
  return j;
}

function runsFrom(j, x) {
  const runs = { hot: 0, clean: 0, quiet: 0, loud: 0 };
  const done = (j.missions || []).filter((m) => m.status === 'collected' && m.debrief && Array.isArray(m.debrief.team) && m.debrief.team.some((t) => t.ship === x.name))
    .sort((p, q) => (p.debrief.collectedAt ?? 0) - (q.debrief.collectedAt ?? 0));
  for (const m of done) {
    const way = m.track ? m.track.out : null;
    if (way === 'clean') runs.clean += 1;
    else { runs.clean = 0; if (way && way !== 'bought') runs.hot += 1; }
    if (m.debrief.success && R.MISSIONS[m.kind]) runs[R.MISSIONS[m.kind].approach === 'loud' ? 'loud' : 'quiet'] += 1;
  }
  return runs;
}

/** 1.77 to 1.78: fittings. Every ship starts with none. */
function fromV11(j) {
  for (const x of j.ships || []) if (!x.fit || typeof x.fit !== 'object') x.fit = { speed: 0, arms: 0 };
  j.version = 12;
  return j;
}

/**
 * 1.76 to 1.77: daring, a new hidden trait. Each agent's, and the candidate's, is drawn now as a new one's is, from
 * the run's seed and their name: the save's dice are not touched.
 */
function fromV10(j) {
  for (const a of j.agents || []) if (a.traits && a.traits.daring == null) a.traits.daring = daringOf(j, a.name);
  if (j.candidate && j.candidate.traits && j.candidate.traits.daring == null) j.candidate.traits.daring = daringOf(j, j.candidate.name);
  // Left at the bay while others went was counted on every training session too, not only when a team left. It cannot
  // be told apart now, so it is let go for everyone; nothing else about anyone's mood changes.
  for (const a of j.agents || []) {
    const held = a.why ? a.why.benched : 0;
    if (!held) continue;
    a.mood = Math.max(R.MOOD.min, Math.min(R.MOOD.max, Math.round(a.mood - held)));
    delete a.why.benched;
  }
  // A death remembered before this build leads the debrief it happened in, and the Journal names the crew behind it.
  for (const w of j.wall || []) if (w.kind === 'agent' && w.memorial) attachOld(j, w);
  // Ships: their own record from the debriefs still kept, and whose ship each is, from who has flown it most.
  for (const x of j.ships || []) {
    if (!Array.isArray(x.story)) x.story = shipStoryFrom(j, x);
    if (x.owner === undefined) {
      const top = Object.entries(x.flownBy || {}).sort((p, q) => q[1].n - p[1].n)[0];
      x.owner = top && top[1].n >= R.SHIPS.theirs.after && (j.agents || []).some((a) => a.id === top[0]) ? top[0] : null;
    }
    if (!x.piloted || typeof x.piloted !== 'object') x.piloted = pilotedFrom(j, x);
  }
  // "Jobs" are "missions" (1.77.0): what the save already says in the old words is said in the new, wherever the page
  // shows it. The riskiest job, and the job itself (a mission's middle phase), keep their words.
  rewordSave(j);
  j.version = 11;
  return j;
}

const OLD_RIBBONS = { 'First job': 'First mission', 'Ten jobs': 'Ten missions', 'Fifty jobs': 'Fifty missions', 'A hundred jobs': 'A hundred missions' };
const REWORDED = [
  ['The job brought in ', 'The mission brought in '],
  ['The job paid ', 'The mission paid '],
  ['The job is dropped.', 'The mission is dropped.'],
  [', and on this job ', ', and on this mission '],
  ['the next job is their last', 'the next mission is their last'],
  ['a handful of jobs left in them', 'a handful of missions left in them'],
  ['A job won together mends it', 'A mission won together mends it'],
  ['You have taken a job ', 'You have taken a mission '],
  ['That job for ', 'That mission for '],
  ['never once asked what a job paid', 'never once asked what a mission paid'],
  ['Next job, I have theirs', 'Next mission, I have theirs'],
  ['coin a job.', 'coin a mission.'],
  ['coins a job.', 'coins a mission.'],
  ['when the job failed', 'when the mission failed'],
  ...Object.entries(OLD_RIBBONS).map(([from, to]) => [`${from} ribbon`, `${to} ribbon`]),
];

/** A line in the old words, in the new (1.77.0): "a heist job" is "a heist mission", and the rest as listed above. */
function reword(text) {
  if (typeof text !== 'string' || !/\bjobs?\b/.test(text)) return text;
  let t = text;
  for (const def of Object.values(R.MISSIONS)) {
    const name = def.name.toLowerCase();
    t = t.split(an(`${name} job`)).join(an(`${name} mission`));
  }
  for (const [from, to] of REWORDED) t = t.split(from).join(to);
  return t;
}

/** Every line of a save that the page shows, reworded: records, the Journal, the ledger, debriefs and the wall. */
function rewordSave(j) {
  const memorial = (mem) => {
    if (!mem) return;
    mem.how = reword(mem.how);
    if (mem.words) mem.words.text = reword(mem.words.text);
    if (Array.isArray(mem.moments)) for (const x of mem.moments) x.text = reword(x.text);
    if (Array.isArray(mem.ribbons)) mem.ribbons = mem.ribbons.map((r) => OLD_RIBBONS[r] || r);
  };
  for (const a of j.agents || []) for (const e of a.story || []) e.text = reword(e.text);
  for (const f of j.feed || []) f.text = reword(f.text);
  for (const l of j.ledger || []) l.why = reword(l.why);
  for (const w of j.wall || []) { w.text = reword(w.text); memorial(w.memorial); }
  for (const m of j.missions || []) {
    if (Array.isArray(m.beats)) m.beats = m.beats.map(reword);
    const d = m.debrief;
    if (!d) continue;
    if (Array.isArray(d.lines)) d.lines = d.lines.map(reword);
    if (Array.isArray(d.counted)) d.counted = d.counted.map(reword);
    memorial(d.lost);
  }
  for (const x of j.ships || []) for (const e of x.story || []) e.text = reword(e.text);
}

/**
 * Who has flown a ship, as the debriefs still kept name its pilot (from 1.76.0): the agent's id and how many times, for
 * whoever is still on the roster. It counts toward the ship becoming theirs.
 */
function pilotedFrom(j, x) {
  const out = {};
  for (const m of j.missions || []) {
    const d = m.status === 'collected' ? m.debrief : null;
    if (!d || !Array.isArray(d.team)) continue;
    const flyer = d.team.find((t) => t.ship === x.name && t.pilot && t.agent);
    const a = flyer ? (j.agents || []).find((y) => y.name === flyer.agent) : null;
    if (a) out[a.id] = (out[a.id] || 0) + 1;
  }
  return out;
}

/** A ship's record, rebuilt from the debriefs a save still keeps: each mission it went on, and who was aboard. */
function shipStoryFrom(j, x) {
  const done = (j.missions || []).filter((m) => m.status === 'collected' && m.debrief && Array.isArray(m.debrief.team))
    .sort((p, q) => (p.debrief.collectedAt ?? 0) - (q.debrief.collectedAt ?? 0));
  const story = [];
  for (const m of done) {
    const d = m.debrief;
    const aboard = d.team.filter((t) => t.ship === x.name && t.agent);
    if (!aboard.length) continue;
    const flyer = aboard.find((t) => t.pilot);
    const riders = aboard.filter((t) => t !== flyer).map((t) => t.agent);
    const outcome = d.aborted ? 'pulled out' : d.success ? 'won' : 'failed';
    const who = flyer ? ` Flown by ${flyer.agent}${riders.length ? `, with ${listNames(riders)}` : ''}.` : ` With ${listNames(riders)}.`;
    story.push({ day: d.day ?? null, text: `${d.kindName || R.MISSIONS[m.kind].name}, ${d.risk || m.risk} risk: ${outcome}.${who}` });
  }
  return story.slice(-R.SHIPS.storyCap);
}

/**
 * 1.75 to 1.76: a death gets a memorial, and leaves a score to settle. An agent killed before memorials were kept
 * gets one from what the save still holds: their record from the wall, their moments from the debriefs they appear
 * in, and the last word from whoever on the roster worked with them most. A recent death opens a score, wanted by
 * everyone who worked with them. Teams already out keep the old way of counting who flew them.
 */
function fromV9(j) {
  if (!Array.isArray(j.scores)) j.scores = [];
  for (const w of j.wall || []) if (w.kind === 'agent' && !w.memorial) rememberOld(j, w);
  j.version = 10;
  return j;
}

/**
 * 1.72 to 1.73: the lead faction is called the aligned faction now (the commander's word). A simulation still on the
 * old stand-in names for its faction and its station takes the new ones; a name the commander gave is left alone.
 */
function fromV8(j) {
  if (j.mode === 'sim') {
    const faction = (v) => (v === 'Your lead faction' ? 'Your aligned faction' : v);
    const station = (v) => (v === 'Lead-faction station' ? 'Aligned-faction station' : v);
    j.leadFaction = faction(j.leadFaction);
    if (j.sim) j.sim.leadStation = station(j.sim.leadStation);
    if (j.bay) j.bay.station = station(j.bay.station);
    if (j.dock) Object.assign(j.dock, { station: station(j.dock.station), faction: faction(j.dock.faction) });
  }
  j.version = 9;
  return j;
}

/**
 * 1.71 to 1.72: jealousy, and what each agent was taken on as. Each agent's jealousy is rolled now from the save's
 * own dice; everyone already on the roster was an ordinary recruit, taken on for a coin.
 */
function fromV7(j) {
  const roll = (who) => rollPick(j, [0, 1, 2, 3], R.TRAITS.weight, `carried over: ${who}: ${R.TRAITS.names.jealousy}`);
  for (const a of j.agents || []) {
    if (a.traits && a.traits.jealousy == null) a.traits.jealousy = roll(a.name);
    Object.assign(a, { tier: a.tier || 'ordinary', hiredFor: a.hiredFor || R.COINS.recruit });
  }
  if (j.candidate) {
    if (j.candidate.traits && j.candidate.traits.jealousy == null) j.candidate.traits.jealousy = roll('candidate');
    if (!j.candidate.tier) j.candidate.tier = 'ordinary';
  }
  // Nothing has come up at the bay yet, and nobody has fallen out.
  Object.assign(j, { event: j.event ?? null, eventDay: j.eventDay ?? null, feud: j.feud ?? null });
  j.version = 8;
  return j;
}

/**
 * 1.69 to 1.70: the close-knit trait. Each agent's is rolled now from the save's own dice, as it would have been
 * when they first turned up, and each takes the roster as it stands for the size they joined at: nobody minds growth
 * that has already happened. A real run is carried the same way as a simulation.
 */
function fromV6(j) {
  const size = Math.max(R.INTEL.roster[0], (j.agents || []).filter((a) => !a.reserve).length);
  const roll = (who) => rollPick(j, [0, 1, 2, 3], R.TRAITS.weight, `carried over: ${who}: ${R.TRAITS.names.closeKnit}`);
  for (const a of j.agents || []) {
    if (a.traits && a.traits.closeKnit == null) a.traits.closeKnit = roll(a.name);
    Object.assign(a, { joinedSize: a.joinedSize || size, usedTo: a.usedTo || size, crowdedLeft: a.crowdedLeft || 0 });
  }
  if (j.candidate && j.candidate.traits && j.candidate.traits.closeKnit == null) j.candidate.traits.closeKnit = roll('candidate');
  j.version = 7;
  return j;
}

/**
 * 1.67 to 1.68: lodging and form. Everyone starts rested, in the bay's bunks; the company each agent likes is rolled
 * now from the save's own dice, as it would have been when they first turned up.
 */
function fromV5(j) {
  if (j.bay && j.bay.lodging == null) j.bay.lodging = 0;
  for (const a of j.agents || []) {
    if (a.company == null) a.company = rollCompany(j, `carried over: ${a.name}`);
    Object.assign(a, { load: a.load || 0, lastJobDay: a.lastJobDay ?? null, workedToday: !!a.workedToday, home: a.home || null, remarked: a.remarked || {} });
  }
  if (j.candidate && j.candidate.company == null) j.candidate.company = rollCompany(j, 'carried over: candidate');
  j.stats = { ...zeroStats(), ...j.stats };
  j.version = 6;
  return j;
}

/**
 * 1.67.0 to 1.67.1: the master's read. Each mission on the board gets the error in what is told of it; a team already
 * sent keeps the figure the page showed, as the read it was given.
 */
function fromV4(j) {
  for (const o of (j.board && j.board.offers) || []) {
    if (!o.noise) o.noise = { win: rollUnit(j, "carried over: the master's read of a job on the board"), clean: rollUnit(j, "carried over: the master's read of its way out") };
  }
  for (const m of j.missions || []) {
    if (!m.read) m.read = { win: m.odds, clean: m.clean, margin: 0, by: null };
    if (!m.noise) m.noise = { win: 0, clean: 0 };
  }
  seedHistory(j);
  j.version = 5;
  return j;
}

/**
 * The crew's shared record and each agent's own, for a save from before they were kept. Both are rebuilt from the
 * debriefs the save still holds (the last thirty): who went with whom and how it ended. Anything older is gone, and a
 * ribbon earned before this has no day to give. A teammate who is no longer on the roster is kept by name.
 */
function seedHistory(j) {
  if (!j.bonds) j.bonds = {};
  const byName = new Map((j.agents || []).map((a) => [a.name, a]));
  const fresh = new Set();
  for (const a of j.agents || []) {
    if (a.story) continue;
    fresh.add(a);
    a.story = [{ day: a.joinedDay ?? null, at: a.joinedAt ?? 0, kind: 'joined', text: `Joined as ${an(R.SPECS[a.spec].name.toLowerCase())}.` }];
    for (const id of a.ribbons || []) a.story.push({ day: null, at: 0, kind: 'ribbon', text: `Earned the ${R.RIBBONS[id].name} ribbon.` });
  }
  const seeded = Object.keys(j.bonds).length > 0;
  for (const m of (j.missions || []).filter((x) => x.status === 'collected' && x.debrief && Array.isArray(x.debrief.team))) {
    const d = m.debrief;
    const result = d.aborted ? 'pulled out' : d.success ? 'won' : 'failed';
    const crew = d.team.filter((t) => t.agent).map((t) => ({ who: byName.get(t.agent) || { id: `gone:${t.agent}`, name: t.agent }, riskiest: !!t.riskiest }));
    if (!seeded) for (let i = 0; i < crew.length; i++) for (let k = i + 1; k < crew.length; k++) bond(j, crew[i].who, crew[k].who, { kind: d.kindName, day: d.day, result });
    for (const c of crew) {
      if (!fresh.has(c.who)) continue;
      const others = crew.filter((x) => x !== c).map((x) => x.who.name);
      c.who.story.push({ day: d.day, at: d.collectedAt ?? 0, kind: 'job', text: `${d.kindName}, ${d.risk} risk: ${result}${others.length ? `, with ${listNames(others)}` : ', alone'}${c.riskiest && others.length ? ', on the riskiest job' : ''}.` });
    }
  }
}

const OLD_TOP = 8; // Elite: the top of the ladder before Elite I and II were added

function carryPerson(j, p, label) {
  const potential = {};
  // A ceiling at the old top reads as the top of the new ladder: it was the ladder that stopped them, not the roll.
  for (const k of R.SKILL_IDS) potential[k] = !p.potential || p.potential[k] >= OLD_TOP ? R.TOP_RANK : p.potential[k];
  p.potential = potential;
  p.quality = null; // rolled before qualities existed
  p.traits = rollTraits(j, label);
  p.tenure = rollTenure(j, label);
}

function fromV3(j) {
  j.salvage = 0;
  j.ledger = (j.ledger || []).map((e) => ({ cur: 'coins', ...e }));
  j.stats = { ...zeroStats(), ...j.stats };
  if (j.sim && j.sim.sinceTick == null) j.sim.sinceTick = 0;
  if (j.bay) {
    const b = j.bay;
    j.bay = {
      station: b.station, marketId: b.marketId ?? null, boughtAt: b.boughtAt, boughtDay: b.boughtDay, lastActionAt: b.lastActionAt ?? null,
      actionsLeft: b.actionOpen ? 1 : 0, docksCounted: 0, lastCountedAt: null,
      levels: zeroLevels(), exposure: 0, dark: null,
      master: { name: 'The keeper', keeper: true, lift: false },
    };
  }
  for (const a of j.agents || []) {
    carryPerson(j, a, `carried over: ${a.name}`);
    Object.assign(a, {
      injuredAtDock: a.status === 'injured' ? 0 : null,
      heat: 0, mood: 0, sourFor: 0, notice: null,
      gear: { weapon: { grade: R.GEAR.start, damaged: false }, suit: { grade: R.GEAR.start, damaged: false } },
      peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
      ribbons: [], nickname: null, cleanRun: 0,
    });
    a.record = { missions: 0, successes: 0, riskiest: 0, injuries: 0, ...a.record, arrests: 0 };
    a.flown = a.flown || {};
    // A skill already at its ceiling showed a full bar before; it is marked as stopped, without a new message.
    for (const k of R.SKILL_IDS) if (a.skills[k] >= skillCap(a, k)) a.peaked[k] = true;
    a.allPeaked = R.SKILL_IDS.every((k) => a.peaked[k]);
    if (a.tenure.kind === 'goal' && a.peaked[R.SPECS[a.spec].skill]) a.tenure.at = a.record.missions + a.tenure.after;
    // The service ribbons their record has already earned.
    if (a.record.successes >= 1) a.ribbons.push('first');
    for (const id of ['ten', 'fifty', 'hundred']) if (a.record.missions >= R.RIBBON_AT[id]) a.ribbons.push(id);
  }
  for (const x of j.ships || []) Object.assign(x, { condition: 100, repairs: 0, cleanTicks: 0 });
  if (j.candidate) carryPerson(j, j.candidate, 'carried over: candidate');
  for (const m of j.missions || []) {
    m.profile = isHighProfile(m.kind, m.risk) ? 'high' : 'quiet';
    m.target = null;
    if (m.track && m.track.job === 'lost') m.track.job = 'failed';
    if (m.result) {
      const r = m.result;
      const pay = (m.mods && m.mods.pay) || 1;
      m.result = {
        ...r, failed: !r.success && !r.aborted, harm: false, shipDamage: [], arrested: [], gearDamage: [], heat: {}, exposure: 0,
        salvage: r.success ? Math.round(salvageFor(m.kind, m.risk, m.level || 0) * R.REWARD_FIT[m.fit || 'neutral'] * pay) : 0,
      };
    }
    if (m.debrief && m.debrief.salvage == null) m.debrief.salvage = 0;
  }
  j.version = 4;
  say(j, 'bay', 'This run has been carried over to the full build. Everyone and everything in it is still here. Salvage, gear, heat, exposure and the bay\'s levels start from nothing.');
  return j;
}
