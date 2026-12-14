// server/lepus/landing.js
//
// What a host's co-pilot may say of your run when the commander lands (1.96.0, the commander 2026-12-13: "the copilot
// could alert me when i land about the dark lepus when there's an opportunity to do something when landing"). Ready-made
// words, built from the titles the "what needs you" list already shows, with no figure in them: the most pressing thing
// by its title, and a count of the rest ("…, and two more are waiting", or a sentence of its own after a title that has
// a comma in it).
//
//   at Bay 42a      what is waiting there: a team holding for the commander's word, a team back, a candidate, something
//                   that has come up, an errand, the contact's work, an agent who needs them, and work on the board
//                   while this dock's action is open
//   anywhere else   only a team holding for their word and a candidate, since neither can wait
//
// Orion, the bay's exposure and upkeep are left to the list and its pop-up: they are not spoken.
//
// Each thing is said at one landing and not again until it changes. This file keeps nothing itself: the caller holds
// the ids already said, and adds a sentence's ids to them once that sentence has really been spoken.

import { actionOpen, atBay } from './core.js';
import { needsOf } from './needs.js';

const AT_BAY = new Set(['question', 'back', 'candidate', 'event', 'errand', 'contact', 'veteran', 'held', 'notice', 'sour']);
const ANYWHERE = new Set(['question', 'candidate']);
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

const boardId = (s) => (s.board && Array.isArray(s.board.offers) && s.board.offers.length ? `board:${s.board.drawnAtDock}` : null);

/** Every thing that could be said of the run as it stands, by id: what the caller keeps its "already said" list against. */
export function landingIds(s) {
  const ids = new Set(needsOf(s).map((n) => n.id));
  const b = boardId(s);
  if (b) ids.add(b);
  return ids;
}

/** A title as it reads in the middle of a sentence: its first letter small, unless it opens with somebody's name. */
function inSentence(s, title) {
  const named = s.agents.some((a) => a.name && title.startsWith(a.name)) || (!!s.candidate && !!s.candidate.name && title.startsWith(s.candidate.name));
  return named ? title : title.charAt(0).toLowerCase() + title.slice(1);
}

/**
 * The sentence for this landing, and the ids it speaks for; null when nothing is waiting that has not been said.
 * @param {object} s            the run
 * @param {Set<string>} [said]  ids already said at an earlier landing
 * @returns {{ line: string, ids: string[] } | null}
 */
export function landingLine(s, said = new Set()) {
  if (!s || !s.dock || s.dock.away) return null;
  const here = atBay(s);
  const kinds = here ? AT_BAY : ANYWHERE;
  const items = needsOf(s)
    .filter((n) => kinds.has(n.kind) && !said.has(n.id))
    // "An errand: a purchase at Pioneer Supplies" has a colon of its own, and the sentence opens with one.
    .map((n) => ({ id: n.id, words: inSentence(s, n.kind === 'errand' ? n.title.replace(': ', ', ') : n.title) }));
  const b = here && actionOpen(s) ? boardId(s) : null;
  if (b && !said.has(b)) items.push({ id: b, words: 'there is work on the board' });
  if (!items.length) return null;
  const ids = items.map((x) => x.id);
  const first = items[0].words;
  const more = items.length - 1;
  if (!more) return { line: `Dark Lepus: ${first}.`, ids };
  const waiting = `${WORDS[more] || String(more)} more ${more === 1 ? 'is' : 'are'} waiting`;
  // A title with a comma of its own ("an errand, a trade at the bar"; "a hull, cheap, with a dirty title") would run
  // on into ", and one more" as if it were a list of three things. There the count is a sentence of its own.
  const line = first.includes(',')
    ? `Dark Lepus: ${first}. ${waiting.charAt(0).toUpperCase()}${waiting.slice(1)}.`
    : `Dark Lepus: ${first}, and ${waiting}.`;
  return { line, ids };
}
