// server/lepus/regard.js
//
// Regard (1.80.0): what each faction makes of the organization, from the work it does. Every job moves it, the
// commander's own on-foot work and the agents' alike: up with the faction it was for, down with the faction it was
// against. It is the organization's, never the commander's: the commander's standing stays the game's own figure, and
// regard is only ever shown in words.
//
// What it does: work against a faction that is wary of the organization, or worse, is harder and gets agents picked up
// more often, and such a faction gives the organization no work. The aligned faction's regard sets how hard its own
// loss of ground lands on the bay's exposure. Another faction that wants the organization stopped calls in Orion, more
// often the more the bay is drawing eyes, and Orion's hounds raise its exposure. Each call is kept, and brings the
// hunt closer (1.85.0, hunt.js).

import * as R from './rules.js';
import { clamp, lc, roll, say } from './core.js';
import { addExposure, exposureBand } from './bay.js';
import { leaderKey, leaderName, withLeader } from './leaders.js';
import { huntCall } from './hunt.js';

export const UNAWARE = 'unaware';

/** Whether a faction is the run's aligned faction. */
export const isLead = (s, name) => !!name && !!s.leadFaction && lc(name) === lc(s.leadFaction);

/** The factions of the bay's system, as the journal last read them: the board's people. */
export const localNames = (s) => (s.local && Array.isArray(s.local.factions) ? s.local.factions.map((f) => f.name).filter(Boolean) : []);

const entryOf = (s, name) => (name && s.regard ? s.regard[lc(name)] || null : null);

/** The word for a faction's regard: unaware until the organization has dealt with it. */
export const wordFor = (e) => (!e || !e.dealings ? UNAWARE : R.REGARD.words.find(([, from]) => e.points >= from)[0]);
export const regardWord = (s, name) => wordFor(entryOf(s, name));

const SAID = {
  approves: (f) => `${f} approves of Dark Lepus now.`,
  tolerates: (f) => `${f} tolerates Dark Lepus now.`,
  'knows of it': (f) => `${f} knows of Dark Lepus now.`,
  wary: (f) => `${f} is wary of Dark Lepus now.`,
  'wants it stopped': (f) => `${f} wants Dark Lepus stopped.`,
};


/** Move a faction's regard for the organization. A first dealing makes it aware of it. */
export function moveRegard(s, name, delta) {
  const label = String(name || '').trim();
  if (!label || !delta) return;
  if (!s.regard) s.regard = {};
  const key = lc(label);
  const e = s.regard[key] || (s.regard[key] = { name: label, points: 0, dealings: 0, calls: 0, day: null });
  // The Journal hears a faction's word when it differs from the last one it heard: a quiet fade and the job that
  // undoes it say nothing new.
  const last = e.said || wordFor(e);
  e.dealings += 1;
  e.day = s.clock.day;
  e.points = clamp(e.points + delta, -R.REGARD.cap, R.REGARD.cap);
  const after = wordFor(e);
  if (after !== last && SAID[after]) {
    say(s, 'regard', SAID[after](withLeader(s, e.name)));
    e.said = after;
  }
}

/** A job done, in person or by a team: up with who it was for, down with who it was against. */
export function regardForJob(s, { giver = null, against = null } = {}) {
  if (giver) moveRegard(s, giver, R.REGARD.moves.for);
  if (against && !(giver && lc(against) === lc(giver))) moveRegard(s, against, -R.REGARD.moves.against);
}

/** The odds part on work against a faction: nothing, unless it is wary of the organization or worse. */
export const disdainOdds = (s, name) => (name ? R.REGARD.odds[regardWord(s, name)] || 0 : 0);

/** How much likelier an agent is picked up on work against a faction. */
export const arrestFactor = (s, name) => (name ? R.REGARD.arrest[regardWord(s, name)] || 1 : 1);

/** Whether a faction still gives the organization work. */
export const givesWork = (s, name) => !R.REGARD.noWork.includes(regardWord(s, name));

/** How hard the aligned faction's loss of ground lands, by its regard for the organization. */
export const hostSensitivity = (s) => R.REGARD.hostLoss[regardWord(s, s.leadFaction)] ?? 1;

/**
 * The day has turned: regard eases a point back toward nothing every few days, quietly (the Regard card shows where
 * it stands), and another faction that wants the organization stopped may call in Orion, the likelier the more the
 * bay is drawing eyes.
 */
export function regardTick(s) {
  if (!s.regard) return;
  if (R.REGARD.fadeEvery > 0 && s.clock.day % R.REGARD.fadeEvery === 0) {
    for (const e of Object.values(s.regard)) if (e.points) e.points -= Math.sign(e.points);
  }
  // Where each stands as the new day starts (1.81.0): the meter's ring, so a move since then shows.
  for (const e of Object.values(s.regard)) e.dayStart = e.points;
  if (!s.bay) return;
  // Once the reckoning has left Dark Lepus untouchable, nobody will sign the order (1.85.0): no call brings Orion's hounds.
  if (s.hunt && s.hunt.over) return;
  for (const e of Object.values(s.regard)) {
    if (isLead(s, e.name) || wordFor(e) !== 'wants it stopped') continue;
    const band = exposureBand(s.bay.exposure);
    if (!roll(s, R.REGARD.orion.chance[band] || 0, `${e.name} calls in Orion`)) continue;
    e.calls = (e.calls || 0) + 1;
    if (!s.orion || !Array.isArray(s.orion.calls)) s.orion = { calls: [] };
    s.orion.calls.push({ faction: e.name, day: s.clock.day, exposure: s.bay.exposure });
    s.stats.orionCalls = (s.stats.orionCalls || 0) + 1;
    say(s, 'bay', `${leaderName(s, e.name) || e.name} has been asking after Orion. Orion's hounds have been seen around ${s.bay.station}.`);
    huntCall(s);   // and the hunt gains ground (1.85.0)
    addExposure(s, R.REGARD.orion.exposure);
    if (!s.bay) return;
  }
}

/** The view's rows: the aligned faction first, then the bay's system, then anyone else the organization has dealt with. */
export function regardRows(s) {
  const rows = new Map();
  const add = (name, local) => {
    const label = String(name || '').trim();
    if (!label) return;
    const key = lc(label);
    const e = entryOf(s, label);
    const known = !!e && e.dealings > 0;
    const position = known ? e.points : null;
    const dayStart = known ? (e.dayStart ?? 0) : null;
    const row = rows.get(key) || {
      name: e ? e.name : label, word: wordFor(e), aligned: isLead(s, label), local: false, calls: e ? e.calls || 0 : 0,
      // Whether it still gives the organization work (1.84.2): the Board says who does not.
      givesWork: !R.REGARD.noWork.includes(wordFor(e)),
      // The meter (1.81.0): where it stands, and where it stood when the day turned; the page draws them without figures.
      position, dayStart, moved: position == null ? null : position > dayStart ? 'up' : position < dayStart ? 'down' : null,
      leader: leaderName(s, label), key: leaderKey(label),
    };
    if (local) row.local = true;
    rows.set(key, row);
  };
  if (s.leadFaction) add(s.leadFaction, false);
  for (const n of localNames(s)) add(n, true);
  for (const e of Object.values(s.regard || {})) add(e.name, false);
  const order = (w) => { const i = R.REGARD.words.findIndex(([x]) => x === w); return i < 0 ? R.REGARD.words.length : i; };
  return [...rows.values()].sort((a, b) => Number(b.aligned) - Number(a.aligned) || Number(b.local) - Number(a.local) || order(a.word) - order(b.word) || a.name.localeCompare(b.name));
}
