/**
 * The order teams came home in (1.84.0). Every team home carries `backOrder`, a count kept through the run: 1 for the
 * first team ever home, 2 for the next. The Board lists debriefs by it, not by when a team was sent or when its
 * debrief was collected: a debrief is collected at a dock, where the play clock stands still, so two collected at one
 * dock tied and fell back to the order sent.
 */
interface Homed { backOrder?: number | null }

/** Debriefs waiting to be collected: the first team home first. One with no count keeps its place, below the rest. */
export const firstHomeFirst = <T extends Homed>(list: T[]): T[] =>
  [...list].sort((p, q) => (p.backOrder ?? Number.MAX_SAFE_INTEGER) - (q.backOrder ?? Number.MAX_SAFE_INTEGER));

/** Debriefs already read: the latest team home first. One with no count keeps its place, below the rest. */
export const latestHomeFirst = <T extends Homed>(list: T[]): T[] =>
  [...list].sort((p, q) => (q.backOrder ?? -1) - (p.backOrder ?? -1));
