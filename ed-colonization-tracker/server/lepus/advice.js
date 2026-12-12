// server/lepus/advice.js
//
// The keeper's suggestions (1.84.2). When the bay starts to run into what one of its tracks can do, whoever is master
// says so: once, at the dock where it first holds, and after that the track carries the note on the Bay 42a tab for
// as long as it holds. It is said again only when the next level's limit starts to bite.
//
// Only the four tracks that cap something are ever suggested: training (someone's own trade has gone past what the
// bay's training teaches), gear (someone carries the best the bay can get), the roster (it is full) and the hangar (no
// berth is free, while the next level brings a Runner). The others cap nothing.
//
// It is said in the bay's own words, never in ranks or figures (the commander, 2026-11-29: "lets not explicitely say
// ranks, lets say something more in universe like so and so has mastered the training program software").

import * as R from './rules.js';
import { listNames, lvl, ownSkill, rankOf, readBy, roster, rosterCap, say } from './core.js';
import { berths } from './ships.js';

const TOP_LEVEL = R.COINS.level.length;

/** A few people by name: all of them up to three, then the first two and how many more. */
const who = (names) => (names.length <= 3 ? listNames(names) : `${names[0]}, ${names[1]} and ${names.length - 2} others`);
const many = (names) => names.length > 1;

/** What stands behind each suggestion: who is held back, or true when it is the bay itself. Null when nothing is. */
const HOLDS = {
  // Their own trade, still able to grow, has gone as far as this bay's training teaches.
  training: (s, level) => {
    const reach = R.TRAINING.rankCap[level];
    const held = roster(s).filter((a) => a.status !== 'veteran' && !a.peaked[ownSkill(a)] && rankOf(a.skills[ownSkill(a)]) >= reach);
    return held.length ? held.map((a) => a.name) : null;
  },
  // Someone carries a weapon or a suit of the best grade the bay can get.
  gear: (s, level) => {
    const top = R.GEAR.maxByLevel[level];
    const held = roster(s).filter((a) => a.status !== 'veteran' && a.gear && (a.gear.weapon.grade >= top || a.gear.suit.grade >= top));
    return held.length ? held.map((a) => a.name) : null;
  },
  // Every seat on the roster is taken.
  intel: (s) => (roster(s).length >= rosterCap(s) ? [] : null),
  // No berth is free, and the next level of the ships track brings a Runner.
  ships: (s, level) => {
    const b = berths(s);
    return b.used >= b.total && R.RUNNERS[level + 1] > R.RUNNERS[level] ? [] : null;
  },
};

/** What is said for each, in the bay's own words. */
const SAYS = {
  training: (names) => `${who(names)} ${many(names) ? 'have' : 'has'} mastered every training program we run here. Better ones would take them further.`,
  gear: (names) => `${who(names)} ${many(names) ? 'are' : 'is'} carrying the best kit we can get our hands on here. A better supply line would arm them better.`,
  intel: () => 'We are as many as I can find work and cover for. A wider net would let me carry one more.',
  ships: (names, level) => (level === 0
    ? 'There is not a berth left on our pad. An Operation Runner would give us somewhere to put the next hull.'
    : "Every berth is taken, the Runner's too. A second Runner would give us room."),
};

/**
 * The tracks whoever is master would raise now, in the order the Bay 42a tab lists them: each with who is held back
 * (by name, where it is people) and what is said. Nothing for a track already at its top level.
 */
export function suggestions(s) {
  if (!s.bay) return [];
  const out = [];
  for (const track of Object.keys(HOLDS)) {
    const level = lvl(s, track);
    if (level >= TOP_LEVEL) continue;
    const names = HOLDS[track](s, level);
    if (names) out.push({ track, level, names, text: SAYS[track](names, level) });
  }
  return out;
}

/**
 * A dock at the bay that counted: whoever is master speaks up about a track they have not yet spoken up about at its
 * present level. It goes in the Journal, and "What needs you" carries it for this dock (needs.js).
 */
export function suggestCheck(s) {
  if (!s.bay || s.bay.dark || s.bay.shut || !s.dock) return;
  const said = s.bay.suggested || (s.bay.suggested = {});
  const fresh = suggestions(s).filter((t) => said[t.track] !== t.level);
  if (!fresh.length) return;
  const by = readBy(s);
  for (const t of fresh) {
    said[t.track] = t.level;
    say(s, 'bay', `${by} suggests the ${R.TRACKS[t.track].name} track: ${t.text}`);
  }
  s.bay.suggestedAt = { dock: s.dock.seq, tracks: fresh.map((t) => t.track) };
}

/** The suggestions first made at the dock the commander is at now: what "What needs you" shows, for this dock only. */
export function suggestedHere(s) {
  const at = s.bay && s.bay.suggestedAt;
  if (!at || !s.dock || at.dock !== s.dock.seq || !Array.isArray(at.tracks)) return [];
  return suggestions(s).filter((t) => at.tracks.includes(t.track));
}
