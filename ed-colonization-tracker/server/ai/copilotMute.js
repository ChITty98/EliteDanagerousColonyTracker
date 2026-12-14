// server/ai/copilotMute.js
//
// The commander's rule (2026-09-05): "if I'm in combat I really don't want to be hearing the
// copilot at that moment." The journal announces a fight the same way it announces an auto-dock:
// through the Music event. Combat_SRV (in the Rhino, 100 on file), Combat_Dogfight (977) and
// Combat_LargeDogFight (98) are the tracks seen; anything the game files under Combat_ counts.
// The next non-combat track is the all-clear. copilot.js holds EVERY line while this is true.

export function isCombatTrack(track) {
  return /^Combat_/i.test(String(track || ''));
}

/** Fold one journal event into the combat flag; non-Music events leave it alone. */
export function nextCombatState(prev, ev) {
  if (!ev || ev.event !== 'Music' || typeof ev.MusicTrack !== 'string') return !!prev;
  return isCombatTrack(ev.MusicTrack);
}

// ---- a fight on foot (1.93.1) ----
// The music rule did not hold on the night the commander raided a settlement on foot (2026-12-14): the co-pilot spoke
// eighteen times in 28 minutes, three of them about the hull. What the journal is known to write on foot is each time
// the commander is shot at (UnderAttack, Target "You": six that night) and each kill that pays a bounty or a bond.
// Either one holds every line for FOOT_FIGHT_HOLD_MS, and the hold ends at once when they are back aboard. A kill that
// pays nothing writes no line at all, so a long lull inside a raid can still let a line through.
export const FOOT_FIGHT_HOLD_MS = 120_000; // the two minutes the damage check already calls "recent"; a starting figure

/** A journal line that says the commander is fighting, when they are on foot. */
export function isFootFightEvent(ev) {
  if (!ev) return false;
  if (ev.event === 'UnderAttack') return ev.Target === 'You';
  return ev.event === 'Bounty' || ev.event === 'FactionKillBond';
}

/** When the latest such line was written, by its own time: `prev`, or this event's when it is one and is later. */
export function nextFootFightAt(prev, ev, afoot) {
  const had = prev || 0;
  if (!afoot || !isFootFightEvent(ev)) return had;
  const t = Date.parse(ev.timestamp);
  return Number.isFinite(t) && t > had ? t : had;
}

/** True while a fight on foot holds the co-pilot's lines. */
export function footFightHolds(lastAt, afoot, now = Date.now()) {
  return !!afoot && !!lastAt && now - lastAt < FOOT_FIGHT_HOLD_MS;
}
