// server/lepus/leaders.js
//
// Each faction's leader (1.81.0), as the commander names them. The game writes no names to its journal, so a name is
// taken on the commander's word, typed as the game shows it: a faction's leader is on the services screen of the
// stations it runs. An unnamed leader is only ever "the leader of" their faction; the add-on never invents one. A
// picture, when the commander gives one, is a file beside the saves named by the faction (api.js); a run keeps names.

import * as R from './rules.js';
import { lc, say } from './core.js';
import { localNames } from './regard.js';

/** A faction's key, for its leader's picture's file name: letters, digits and dashes only. */
export const leaderKey = (faction) => lc(faction).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'faction';

/** The name the commander gave a faction's leader, or null. */
export const leaderName = (s, faction) => {
  const e = faction && s.leaders ? s.leaders[lc(faction)] : null;
  return e && e.name ? e.name : null;
};

/** A faction with its leader, for a line of text: "HIP 104349 Ring (Proven Rafael Beck)", or the faction alone. */
export const withLeader = (s, faction) => {
  const n = leaderName(s, faction);
  return n ? `${faction} (${n})` : faction;
};

/** The factions whose leader can be named: the aligned faction, the bay's system, and any the organization has dealt with. */
export function knownFactions(s) {
  const seen = new Map();
  const add = (v) => {
    const t = String(v || '').trim();
    if (t && !seen.has(lc(t))) seen.set(lc(t), t);
  };
  add(s.leadFaction);
  for (const n of localNames(s)) add(n);
  for (const e of Object.values(s.regard || {})) add(e.name);
  for (const e of Object.values(s.leaders || {})) add(e.faction);
  return [...seen.values()];
}

const clean = (v) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, R.LEADERS.nameMax);

/** Name a faction's leader as the game shows it, or clear the name with an empty one. */
export function nameLeader(s, input) {
  const want = String((input && input.faction) || '').trim();
  const faction = knownFactions(s).find((f) => lc(f) === lc(want));
  if (!faction) return "That is not a faction this run knows: the aligned faction, the bay's system, or one the organization has dealt with.";
  const name = clean(input.name);
  if (!s.leaders) s.leaders = {};
  const key = lc(faction);
  const before = leaderName(s, faction);
  if (!name) {
    if (before) delete s.leaders[key];
    return null;
  }
  if (!/\p{L}/u.test(name)) return 'Type the name as the game shows it.';
  if (before === name) return null;
  s.leaders[key] = { faction, name, day: s.clock.day };
  say(s, 'regard', before ? `${faction} is led by ${name} now, where it was ${before}.` : `${faction} is led by ${name}.`);
  return null;
}
