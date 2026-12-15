// Light or dark at a place (1.95.0): the shapes the server hands over (server/journal/daylight.js) and the one line
// of words made from them. Shared by the 2nd Screen's card and the arrival briefing. Facts only: what was marked,
// what every way the light could move there agrees on, and the window in which it changes.

export type LightKind = 'light' | 'dark';
export interface DaylightChange { to: LightKind; from: string; by: string | null }
/** `replaced`: the kind of the tap this mark took the place of (the other button, a moment before, at the same place). */
export interface DaylightMark { id: string; kind: LightKind; at: string; replaced?: LightKind | null }
export interface DaylightEstimate {
  state: LightKind | 'unknown';
  /** Why nothing can be said: 'no-scan', 'no-rotation', 'no-parents', 'no-star', 'missing-scan', 'no-marks', 'pole'. */
  why: string | null;
  /** When the state is light or dark: the other may begin at `from` and has begun by `by`. */
  change: DaylightChange | null;
  /** When the state is not known: the next moment something is certain. */
  sure: { state: LightKind; from: string } | null;
  /** The light does not move there. */
  still: boolean;
  /** The newest mark made at that place. */
  last: DaylightMark | null;
}

const WORD: Record<LightKind, string> = { light: 'Light', dark: 'Dark' };

const clock = (d: Date): string => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

/** The day and the time on the device's own clock, as the device writes a day; the time alone when that is today. */
export function whenWords(iso: string, now: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (d.toDateString() === new Date(now).toDateString()) return clock(d);
  return `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} ${clock(d)}`;
}

/** "between 19:10 and 21:40": the day is said once when both ends fall on it, and not at all when it is today. */
export function betweenWords(from: string, by: string, now: number): string {
  const a = new Date(from); const b = new Date(by);
  const sameDay = !Number.isNaN(a.getTime()) && !Number.isNaN(b.getTime()) && a.toDateString() === b.toDateString();
  return `between ${whenWords(from, now)} and ${sameDay ? clock(b) : whenWords(by, now)}`;
}

export function agoWords(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, (now - t) / 60000);
  if (m < 2) return 'just now';
  if (m < 90) return `${Math.round(m)} min ago`;
  const h = m / 60;
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** "Marked dark 12 min ago", "Marked dark just now, in place of light", or null with no mark at that place. */
export function markWords(e: DaylightEstimate, now: number): string | null {
  if (!e.last) return null;
  return `Marked ${e.last.kind} ${agoWords(e.last.at, now)}${e.last.replaced ? `, in place of ${e.last.replaced}` : ''}`;
}

/**
 * What is known of the light at a place, in one line; null when nothing is.
 *   "Dark · light between 19:10 and 21:40"                           (both today)
 *   "Dark · light between Wed, Dec 16 19:10 and Thu, Dec 17 03:40"   (the day as the device writes it)
 *   "Light · dark no sooner than 21:05"
 *   "Light · the light does not move here"
 *   "Not known now · dark from Thu, Dec 17 03:40"
 */
export function estimateWords(e: DaylightEstimate, now: number): string | null {
  if (e.state === 'unknown') return e.sure ? `Not known now · ${e.sure.state} from ${whenWords(e.sure.from, now)}` : null;
  const head = WORD[e.state];
  if (e.still) return `${head} · the light does not move here`;
  const c = e.change;
  if (!c) return head;
  if (!c.by) return `${head} · ${c.to} no sooner than ${whenWords(c.from, now)}`;
  return `${head} · ${c.to} ${betweenWords(c.from, c.by, now)}`;
}

/**
 * Where the card's two buttons mark, said beside its heading: the place on file the commander is at and the body it is
 * on ("Fixture Forge · 2 f"), else "your position on 2 f". Light and dark belong to a place, never to a body: one side
 * of a body is lit while the other is not, so the body is never named alone. (1.97.1)
 */
export function hereWords(h: { short: string; place?: string | null }): string {
  return h.place ? `${h.place} · ${h.short}` : `your position on ${h.short}`;
}

/** The line for the arrival briefing: the estimate, else what was last marked there, else nothing. */
export function briefingWords(e: DaylightEstimate, now: number): string | null {
  return estimateWords(e, now) ?? markWords(e, now);
}
