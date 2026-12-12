// server/lepus/recruit.js
//
// Taking a candidate on when the roster is full (1.70.0). A candidate still approaches with every seat taken, and
// is still gone at the next dock, so the room for them is made in the same breath as taking them on, from wherever
// the commander is. There are four ways:
//   in someone's place   an agent is let go (the release coin), and the candidate has their seat
//   a bigger roster      the next level of the Intel and roster track is bought, which adds a seat
//   a new master         an agent is made the bay's master, which takes them off the roster: coins before their
//                        time is up, nothing when they are standing down
//   a veteran's future   someone who is standing down still fills a seat until it is settled: master, the 07, or walk
// Each costs what it costs anywhere else, with the recruit's own coin on top.

import * as R from './rules.js';
import { coinWord, lvl, pay, roster, rosterCap } from './core.js';
import { acceptRecruit, envy, keepInReserve, leave, letGo, masterPrice, masterProblem, promote, recruitPrice } from './people.js';
import { canRaise, raiseLevel } from './bay.js';

/** The ways one agent could give up their seat: what each costs (the recruit's coin not counted) and what stops it. */
export function waysFor(s, a) {
  if (a.status === 'veteran') {
    return [
      { how: 'master', cost: 0, blocked: null },
      { how: 'reserve', cost: R.COINS.reserve, blocked: s.agents.some((x) => x.reserve) ? 'The reserve already has its 07.' : null },
      { how: 'walk', cost: 0, blocked: null },
    ];
  }
  return [
    { how: 'swap', cost: R.COINS.release, blocked: a.status === 'out' ? `${a.name} is out on a mission.` : null },
    { how: 'master', cost: masterPrice(a), blocked: masterProblem(s, a) },
  ];
}

/** Every way room could be made for a candidate now: a bigger roster, and each agent's ways of giving up their seat. */
export function roomWays(s) {
  const level = lvl(s, 'intel');
  return {
    expand: canRaise(s, 'intel') ? { cost: R.COINS.level[level], level: level + 1, roster: R.INTEL.roster[level + 1] } : null,
    agents: roster(s).map((a) => ({ agent: a, ways: waysFor(s, a) })),
  };
}

/**
 * The commander takes the candidate on. With a seat free that is all there is to it; with the roster full,
 * `input.room` says how room is made: { how: 'expand' } or { how: 'swap' | 'master' | 'reserve' | 'walk', agentId }.
 * Nothing is paid and nobody goes unless the whole of it can be paid for.
 */
export function takeOn(s, input) {
  const c = s.candidate;
  if (!c) return 'Nobody is waiting on an answer.';
  const cap = rosterCap(s);
  if (roster(s).length < cap) return acceptRecruit(s);
  const room = (input && input.room) || null;
  if (!room || !room.how) return `The roster holds ${cap}. Someone has to make room for ${c.name}.`;

  let cost = 0;
  let make = null;
  if (room.how === 'expand') {
    if (!canRaise(s, 'intel')) return 'The roster is as large as it gets.';
    const level = lvl(s, 'intel');
    cost = R.COINS.level[level];
    make = () => {
      pay(s, -cost, `${R.TRACKS.intel.name} to level ${level + 1}`);
      raiseLevel(s, 'intel');
      s.stats.levelsBought += 1;
    };
  } else {
    const a = roster(s).find((x) => x.id === room.agentId);
    if (!a) return 'That agent is not on the roster.';
    const way = waysFor(s, a).find((w) => w.how === room.how);
    if (!way) return 'That is not a way to make room.';
    if (way.blocked) return way.blocked;
    cost = way.cost;
    make = {
      swap: () => letGo(s, a),
      master: () => {
        if (cost) {
          pay(s, -cost, `Made ${a.name} the master`);
          envy(s, a, (o) => o.record.missions > a.record.missions);
        }
        promote(s, a);
      },
      reserve: () => keepInReserve(s, a),
      walk: () => leave(s, a, 'walked'),
    }[room.how];
  }
  const total = cost + recruitPrice(c);
  if (s.coins < total) return `Making room and taking ${c.name} on costs ${coinWord(total)}.`;
  make();
  return acceptRecruit(s);
}
