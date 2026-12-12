// server/lepus/score.js
//
// Dark Lepus's legend, and the run's score (1.85.0).
//
// The legend is the organization's name, built from what its agents win, and it only grows. Each won mission adds
// its size; a tier reached is said aloud. The page draws it as a graded meter with no figures on it.
//
// The score is counted once, when the reckoning comes (hunt.js), from what the run then holds, and kept in the save
// as it was counted. Nothing that happens afterwards changes it. Every table is in rules.js (LEGEND, SCORE).

import * as R from './rules.js';
import { ownSkill, rankOf, say } from './core.js';

export const newLegend = () => ({ points: 0 });
const pointsOf = (s) => (s.legend && Number.isFinite(s.legend.points) ? s.legend.points : 0);

/** The tier a number of legend points stands at: its id, its name, where it is among the tiers, whether it is the top. */
export function tierOf(points) {
  const tiers = R.LEGEND.tiers;
  let index = 0;
  for (let i = 0; i < tiers.length; i++) if (points >= tiers[i][1]) index = i;
  const id = tiers[index][0];
  return { id, name: R.LEGEND.names[id], index, top: index === tiers.length - 1 };
}
export const legendTier = (s) => tierOf(pointsOf(s));

/** What a mission is worth to the legend when it is won: by its risk, and one more for every few job levels. */
export const sizeOf = (m) => (R.LEGEND.silent.includes(m.kind) ? 0 : (R.LEGEND.size.byRisk[m.risk] || 1) + Math.floor((m.level || 0) / R.LEGEND.size.perLevels));

/**
 * A won mission adds its size to the legend, once. A tier reached is said in the Journal, and in the debrief when
 * one is being written.
 */
export function addLegend(s, m, lines = null) {
  if (m.legendDone) return;
  m.legendDone = true;
  const n = sizeOf(m);
  if (!n) return;
  if (!s.legend) s.legend = newLegend();
  const before = tierOf(s.legend.points);
  s.legend.points += n;
  const after = tierOf(s.legend.points);
  if (after.index <= before.index) return;
  say(s, 'bay', `Dark Lepus is ${after.name} now.`);
  if (lines) lines.push(`Word of this one travels. Dark Lepus is ${after.name} now.`);
}

/** The legend as the page may see it: its tier in words, and where it stands on a meter that runs to the top tier. */
export function legendView(s) {
  const points = pointsOf(s);
  const t = tierOf(points);
  const top = R.LEGEND.tiers[R.LEGEND.tiers.length - 1][1];
  return {
    tier: t.id, name: t.name, index: t.index, top: t.top,
    share: Math.min(1, points / top),
    tiers: R.LEGEND.tiers.map(([id, from]) => ({ id, name: R.LEGEND.names[id], from: from / top })),
  };
}

const LABELS = {
  legend: "Dark Lepus's legend",
  own: 'Your own legend: on-foot missions for your aligned faction',
  ranks: 'Agents still with the bay: ranks in their own skill',
  ribbons: 'Their ribbons',
  agents: 'Agents still with the bay',
  masters: 'Masters made',
  levels: "Bay 42a's levels",
  wins: 'Missions won',
  secrecy: 'Secrecy: bay actions taken while exposure was low',
  untouchable: 'Untouchable',
  lost: 'Bays lost',
};

/** The score's parts as the run stands: what each counts, what one of it is worth, and what that comes to. */
export function scoreParts(s, ending = null) {
  const still = s.agents || [];
  const st = s.stats || {};
  const low = st.actsLow || 0;
  const rising = st.actsRising || 0;
  const acts = low + rising + (st.actsHigh || 0) + (st.actsCritical || 0);
  const secrecy = acts ? Math.round((R.SCORE.secrecy * (low + rising * R.SCORE.risingCounts)) / acts) : 0;
  const levels = s.bay && s.bay.levels ? Object.values(s.bay.levels).reduce((n, v) => n + (v || 0), 0) : 0;
  const rows = [
    ['legend', pointsOf(s), R.SCORE.legend],
    ['own', st.onFootMissions || 0, R.SCORE.own],
    ['ranks', still.reduce((n, a) => n + rankOf(a.skills[ownSkill(a)]), 0), R.SCORE.rank],
    ['ribbons', still.reduce((n, a) => n + (Array.isArray(a.ribbons) ? a.ribbons.length : 0), 0), R.SCORE.ribbon],
    ['agents', still.length, R.SCORE.agent],
    ['masters', st.masters || 0, R.SCORE.master],
    ['levels', levels, R.SCORE.level],
    ['wins', st.successes || 0, R.SCORE.win],
    ['secrecy', secrecy, 1],
    ['untouchable', ending === 'untouchable' ? 1 : 0, R.SCORE.untouchable],
    ['lost', st.baysLost || 0, R.SCORE.bayLost],
  ];
  return rows.map(([id, n, each]) => ({ id, label: LABELS[id], n, each, points: n * each }));
}
export const totalOf = (parts) => parts.reduce((n, p) => n + p.points, 0);

/** The run's end as it is kept: how it ended, the legend's tier then, and the score, counted once. */
export function finalOf(s, ending) {
  const parts = scoreParts(s, ending);
  const t = legendTier(s);
  const score = totalOf(parts);
  return {
    // What tells one run's end from another's in the scores file: its dice, where it ended, and what it scored. The
    // same seed played to the same end is the same run; played differently, it is another.
    id: `${s.rng.seed}-${s.clock.day}-${s.dockSeq}-${s.rng.rolls}-${score}`,
    mode: s.mode, ending, endingName: R.ENDINGS[ending], tier: t.id, tierName: t.name,
    day: s.clock.day, dock: s.dockSeq, playSeconds: s.clock.playSeconds,
    score, parts,
  };
}
