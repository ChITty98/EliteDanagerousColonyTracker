// server/lepus/hunt.js
//
// Orion's hunt for Dark Lepus (1.85.0): the run's hidden clock, and the reckoning it ends in.
//
// The hunt is counted in steps and is never shown. Every bay action moves it, least while the bay's exposure is low,
// and so does a faction calling in Orion. The keeper says how near it is in one of four words (far off, on the
// trail, close, at the door), each said once when it changes; nothing else tells. For a coin the keeper lays a false
// trail, which puts the hunt back, each one by less than the last.
//
// When the hunt has run its length, Orion's hounds have found the door, and the reckoning comes at the commander's
// next dock at the bay. Dark Lepus's legend decides it. At the top tier it is untouchable: the hunt is over and the
// bay carries on. Below it, Dark Lepus goes to ground: the bay closes for the rest of the run, with everything in
// it left as it stood, to be read. Either way the run's score is counted then, once, and kept (score.js).
//
// Nothing here draws from the dice. Every figure is in rules.js (HUNT).

import * as R from './rules.js';
import { atBay, clamp, coinWord, fmt, pay, say } from './core.js';
import { addLegend, finalOf, legendTier } from './score.js';

export const newHunt = () => ({ at: 0, trails: 0, said: 'far', saidAt: null, arrived: null, over: null, overAt: null });

const ORDER = ['far', 'trail', 'close', 'door'];
const r2 = (n) => Math.round(n * 100) / 100;

/** How near the hunt is, as one of the keeper's four words. */
export const stageOf = (h) => R.HUNT.stages.find(([, from]) => h.at >= from * R.HUNT.length)[0];

/** Where things stand, for the page: one of the four words, or what came after them. */
export function stageShown(s) {
  const h = s.hunt;
  if (!h) return 'far';
  if (h.over) return h.over === 'untouchable' ? 'over' : 'ground';
  return h.arrived ? 'here' : stageOf(h);
}

export const STAGE_WORDS = { far: 'far off', trail: 'on the trail', close: 'close', door: 'at the door', here: 'through the door', over: 'called off', ground: 'gone to ground' };

// The keeper's own words on it. No figure is ever in them.
const SAYS = {
  far: 'Orion is looking for us, as Orion always is. Not near here.',
  trail: "Orion's hounds have a trail, and it is ours.",
  close: "Orion's hounds are close. They are asking after this station by name.",
  door: 'Orion is at the door. A false trail now, or they find us as we stand.',
  here: 'They have found the door. Nothing I lay now will turn them.',
  over: "Orion's hounds were called off. Nobody will sign the order now.",
  ground: 'The pad is theirs. We were never here.',
};
// What the keeper says when a false trail has put them a word further off.
const EASED = {
  far: 'They have lost us. Orion is far off again.',
  trail: 'They are back on a cold trail.',
  close: 'They are off the door. Still close.',
};
// And of what a false trail bought, by its size.
const BOUGHT = {
  long: 'That will send them a long way round.',
  while: 'That buys us a while, and less than the last one did.',
  little: 'They are learning my hand. That bought us very little.',
};
export const keeperSays = (stage) => SAYS[stage] || null;

/** The keeper's word has changed: said once, in the Journal, and kept for the dock it was said at. */
function tell(s) {
  const h = s.hunt;
  const now = stageOf(h);
  if (now === h.said) return;
  const nearer = ORDER.indexOf(now) > ORDER.indexOf(h.said);
  const text = nearer ? SAYS[now] : EASED[now];
  h.said = now;
  h.saidAt = { dock: s.dockSeq, nearer, stage: now, text };
  say(s, 'bay', `The keeper: ${text}`);
}

function move(s, steps) {
  const h = s.hunt;
  if (!h || h.over || h.arrived || !(steps > 0)) return;
  h.at = r2(clamp(h.at + steps, 0, R.HUNT.length));
  if (h.at < R.HUNT.length) { tell(s); return; }
  h.arrived = { day: s.clock.day, dock: s.dockSeq };
  h.said = 'door';
  say(s, 'bay', "Orion's hounds have found the door of Bay 42a. The reckoning comes when you next dock there.");
}

/** A bay action has been used: the hunt moves, by how exposed the bay was when it was. */
export function huntStep(s, band) { move(s, R.HUNT.step[band] || 0); }

/** A faction has called in Orion: the hunt gains ground. */
export function huntCall(s) { move(s, R.HUNT.call); }

/** What the next false trail would put the hunt back, in steps: each is worth less than the last, down to a floor. */
export const trailSize = (h) => Math.max(R.HUNT.trail.floor, R.HUNT.trail.first * R.HUNT.trail.keep ** (h.trails || 0));

/** What stands in the way of a false trail now, or null. */
export function trailProblem(s) {
  const h = s.hunt;
  if (!h || h.over) return 'The hunt is over.';
  if (h.arrived) return "Orion's hounds have found the door: no false trail turns them now.";
  if (stageOf(h) === 'far') return 'Orion is far off: there is no trail to lead astray yet.';
  if (!atBay(s)) return 'A false trail is laid from Bay 42a.';
  if (s.coins < R.HUNT.trail.coins) return `A false trail costs ${coinWord(R.HUNT.trail.coins)}.`;
  return null;
}

/** The keeper lays a false trail: a coin, and the hunt is put back. */
export function falseTrail(s) {
  const stop = trailProblem(s);
  if (stop) return stop;
  const h = s.hunt;
  const size = trailSize(h);
  pay(s, -R.HUNT.trail.coins, 'A false trail');
  h.trails += 1;
  s.stats.falseTrails = (s.stats.falseTrails || 0) + 1;
  h.at = r2(Math.max(0, h.at - size));
  say(s, 'bay', `The keeper has laid a false trail. ${BOUGHT[R.HUNT.bought.find(([, from]) => size >= from)[0]]}`);
  tell(s);
  return null;
}

/**
 * The commander has docked at the bay with Orion's hounds through the door: the reckoning. What teams already home
 * have won is known by now, read or not, so it counts toward the name first. Returns whether it came.
 */
export function reckon(s) {
  const h = s.hunt;
  if (!h || h.over || !h.arrived || !atBay(s)) return false;
  for (const m of s.missions) if (m.status === 'back' && m.result && m.result.success) addLegend(s, m);
  const tier = legendTier(s);
  h.over = tier.top ? 'untouchable' : 'ground';
  h.overAt = { day: s.clock.day, dock: s.dockSeq };
  if (tier.top) {
    say(s, 'bay', `The reckoning. Orion's hounds came to the door of Bay 42a and were called off: Dark Lepus is ${tier.name}, and nobody will sign the order now. The hunt is over, and the bay carries on. Nobody in the light knows whose it is.`);
  } else {
    // Gone to ground: the bay closes, with everyone and everything in it left as it stood.
    Object.assign(s.bay, { closed: { day: s.clock.day }, actionsLeft: 0, sending: null });
    s.board = null;
    s.candidate = null;
    s.event = null;
    s.feud = null;
    if (s.real) Object.assign(s.real, { errand: null, contact: null });
    say(s, 'bay', "The reckoning. Orion's hounds came through the door of Bay 42a and found an empty pad. Dark Lepus has gone to ground: from here it is a legend people allude to. Nobody in the light knows whose it was.");
  }
  s.final = finalOf(s, h.over);
  say(s, 'bay', `The run's score is ${fmt(s.final.score)}. It is counted once, and it is locked.`);
  return true;
}

/** The hunt as the page may see it: the keeper's word and what he says, and whether a false trail can be laid. Never where it stands. */
export function huntView(s) {
  const h = s.hunt;
  if (!h) return null;
  const stage = stageShown(s);
  const blocked = trailProblem(s);
  return {
    stage, word: STAGE_WORDS[stage], says: SAYS[stage],
    trail: h.over ? null : { coins: R.HUNT.trail.coins, can: !blocked, blocked, laid: h.trails || 0 },
  };
}

/** Where the hunt really stands: for a simulation's hidden view, and nowhere else. */
export function huntHidden(s) {
  const h = s.hunt;
  if (!h) return null;
  return { at: h.at, length: R.HUNT.length, trails: h.trails || 0, nextTrail: r2(trailSize(h)), arrived: !!h.arrived, over: h.over || null };
}
