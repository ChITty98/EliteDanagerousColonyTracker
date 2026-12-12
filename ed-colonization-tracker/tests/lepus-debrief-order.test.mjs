// 1.84.0 — debriefs in the order teams came home. A team home is given the play time it got back and its place in a
// count kept through the run; the Board lists debriefs waiting the first home first, and debriefs read the latest
// home first. Before, nothing recorded when a team got home: the waiting list was in the order sent, and the read
// ones went by the time of collection, which ties for everything collected at one dock. Every name here is a fixture.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newRun, applyInput, view } from '../server/lepus/engine.js';
import { migrate } from '../server/lepus/migrate.js';
import { loadRun, RUN_FILES } from '../server/lepus/store.js';
import { firstHomeFirst, latestHomeFirst } from '../src/features/lepus/order.ts';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const secs = (n) => ({ type: 'time', seconds: n });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id });
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
const redock = (s) => go(s, mins(6), dockLead);

// These tests are about when teams get home, so the dice are kept out of it, for this file only: nothing comes up at
// the bay, no clean way in turns up an opening, and a phase can be made certain to fail as well as certain to go right.
R.BAY_EVENTS.chance = 0;
R.EVENTS.openingChance = 0;
R.ODDS.floor = 0;

let nextId = 1840;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
/** An agent put straight on the roster: even-tempered, here for good, not daring. */
const agent = (s, name, spec = 'lifter') => {
  const a = {
    id: `a${nextId++}`, name, spec, quality: 'solid', skills: { combat: 200, stealth: 300, tech: 200, piloting: 200, politics: 200 },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0, daring: 0 }, tenure: { kind: 'forGood', at: null, said: [] },
    status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0,
    tier: 'ordinary', hiredFor: 1,
  };
  s.agents.push(a);
  return a;
};
const ship = (s, name) => {
  const x = { id: `s${nextId++}`, name, hull: 'adder', status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {} };
  s.ships.push(x);
  return x;
};
/** Three agents, a ship each, docked at the bay with an action open. */
function crew(seed) {
  const s = withBay(seed);
  const pairs = ['One', 'Two', 'Three'].map((n, i) => [agent(s, `Fixture ${n}`), ship(s, `Fixture Ship 0${i + 1}`)]);
  redock(s);
  return { s, pairs };
}
/** Put these missions on the board, in this order, with the dock's action open. */
const board = (s, ...risks) => {
  s.board = { drawnAtDock: s.dock.seq, offers: risks.map((risk) => ({ kind: 'heist', risk, seconds: R.MISSION_SECONDS[risk], level: 1 })) };
  if (s.bay.actionsLeft < 1) s.bay.actionsLeft = 1;
};
/**
 * Send one agent in one ship on the first mission on the board, and take the dice out of its three phases: each goes
 * right for certain, or (`wrong`) one of them goes wrong for certain.
 */
function send(s, [a, x], wrong = null) {
  go(s, { type: 'sendTeam', offer: 0, assignments: [{ agentId: a.id, shipId: x.id }], riskiest: a.id });
  const m = s.missions[s.missions.length - 1];
  m.ceil = { in: 1, job: 1, out: 1 };
  m.raw = { in: 2, job: 2, out: 2, ...(wrong ? { [wrong]: -9 } : {}) };
  return m;
}
const ids = (list) => list.map((m) => m.id);
/** The two lists as the Board shows them: debriefs waiting, and debriefs read. */
const waiting = (s) => ids(firstHomeFirst(view(s).missions.filter((m) => m.status === 'back')));
const read = (s) => ids(latestHomeFirst(view(s).missions.filter((m) => m.status === 'collected')));

describe('three teams sent from one dock', () => {
  it('are listed in the order they came home, not the order they were sent', () => {
    const { s, pairs } = crew();
    board(s, 'medium', 'high', 'low');
    const t0 = s.clock.playSeconds;
    const [medium, high, low] = pairs.map((p) => send(s, p));
    expect(ids([medium, high, low])).toEqual(['m1', 'm2', 'm3']);
    expect(view(s).missions.every((m) => m.backOrder === null)).toBe(true);   // nobody is home yet
    expect(s.ids.back).toBe(0);

    go(s, mins(45));   // all three are home, each when its own play time was up: 10, 20 and 40 minutes
    expect([low, medium, high].map((m) => m.status)).toEqual(['back', 'back', 'back']);
    expect([low.backAt, medium.backAt, high.backAt]).toEqual([t0 + 600, t0 + 1200, t0 + 2400]);
    expect([low.backOrder, medium.backOrder, high.backOrder]).toEqual([1, 2, 3]);
    expect(s.ids.back).toBe(3);
    // the debriefs waiting: the first home first (the order sent was medium, high, low)
    expect(waiting(s)).toEqual(['m3', 'm1', 'm2']);

    // collected at one dock, in any order: the play clock stands still there, so the times of collection tie
    go(s, dockLead);
    for (const m of [high, low, medium]) go(s, { type: 'collect', missionId: m.id });
    expect(new Set(s.missions.map((m) => m.debrief.collectedAt)).size).toBe(1);
    // the debriefs read: the latest home first
    expect(read(s)).toEqual(['m2', 'm1', 'm3']);
    expect(waiting(s)).toEqual([]);
    // a collected debrief keeps its place in the order home
    expect(view(s).missions.map((m) => [m.id, m.backOrder])).toEqual([['m3', 1], ['m2', 3], ['m1', 2]]);
  });

  it('one still waiting sits in the waiting list by when it came home, whatever has been read since', () => {
    const { s, pairs } = crew();
    board(s, 'high', 'low', 'medium');
    const [high, low, medium] = pairs.map((p) => send(s, p));
    go(s, mins(45), dockLead);
    expect(waiting(s)).toEqual([low.id, medium.id, high.id]);
    go(s, { type: 'collect', missionId: medium.id });
    expect(waiting(s)).toEqual([low.id, high.id]);
    expect(read(s)).toEqual([medium.id]);
    go(s, { type: 'collect', missionId: high.id }, { type: 'collect', missionId: low.id });
    expect(read(s)).toEqual([high.id, medium.id, low.id]);
  });
});

describe('two teams home in the same minute', () => {
  it('keep the order they came home in, though the one sent first came home second', () => {
    const { s, pairs } = crew();
    board(s, 'medium');
    const t0 = s.clock.playSeconds;
    const first = send(s, pairs[0]);                 // 20 minutes: home at t0 + 1200
    go(s, secs(590), dockLead);
    board(s, 'low');
    const second = send(s, pairs[1]);                // 10 minutes, sent 590 seconds later: home at t0 + 1190
    go(s, secs(560));
    expect([first.status, second.status]).toEqual(['out', 'out']);
    go(s, mins(1));                                  // one minute of play time, and both are home
    expect([second.backAt, first.backAt]).toEqual([t0 + 1190, t0 + 1200]);
    expect([second.backOrder, first.backOrder]).toEqual([1, 2]);
    expect(waiting(s)).toEqual([second.id, first.id]);
    go(s, dockLead, { type: 'collect', missionId: first.id }, { type: 'collect', missionId: second.id });
    expect(first.debrief.collectedAt).toBe(second.debrief.collectedAt);
    expect(read(s)).toEqual([first.id, second.id]);  // the later home on top
  });

  it('home at the very same second, the one sent first counts as home first', () => {
    const { s, pairs } = crew();
    board(s, 'low', 'low');
    const [a, b] = [send(s, pairs[0]), send(s, pairs[1])];
    go(s, mins(10));
    expect(a.backAt).toBe(b.backAt);
    expect([a.backOrder, b.backOrder]).toEqual([1, 2]);
    expect(waiting(s)).toEqual([a.id, b.id]);
  });
});

describe('a team brought home by an answer', () => {
  /** One team whose way out goes hot for certain, and one that comes home clean while the first is holding. */
  function held() {
    const { s, pairs } = crew();
    s.coins = 10;
    board(s, 'low', 'medium');
    const t0 = s.clock.playSeconds;
    const asking = send(s, pairs[0], 'out');
    const clean = send(s, pairs[1]);
    go(s, mins(25));
    expect(asking.pending).toMatchObject({ key: 'hot', at: t0 + 600 });   // asked when its ten minutes were up
    expect([asking.status, clean.status, clean.backOrder]).toEqual(['out', 'back', 1]);
    return { s, asking, clean, t0 };
  }

  it('gets the time of the answer, and its place in the order home from then', () => {
    for (const choice of ['run', 'buy']) {
      const { s, asking, clean, t0 } = held();
      go(s, { type: 'decide', missionId: asking.id, choice });
      expect(asking.status).toBe('back');
      expect(asking.backAt).toBe(s.clock.playSeconds);
      expect(asking.backAt).toBe(t0 + 25 * 60);           // not when the way out went hot, fifteen minutes before
      expect(asking.backOrder).toBe(2);                   // the team that was home while it held is ahead of it
      expect(waiting(s)).toEqual([clean.id, asking.id]);
    }
  });

  it('pulled out on the way in: home at the moment of the answer', () => {
    const { s, pairs } = crew();
    s.coins = 10;
    board(s, 'medium');
    const m = send(s, pairs[0], 'in');
    go(s, mins(9));
    expect(m.pending.key).toBe('seen');
    go(s, { type: 'decide', missionId: m.id, choice: 'abort' });
    expect([m.status, m.backAt, m.backOrder]).toEqual(['back', s.clock.playSeconds, 1]);
  });

  it('lying low: home when the lying low is over, not when the answer was given', () => {
    const { s, asking, clean, t0 } = held();
    go(s, { type: 'decide', missionId: asking.id, choice: 'low' });
    expect(asking.status).toBe('out');
    const answered = s.clock.playSeconds;
    go(s, mins(15));
    expect(asking.status).toBe('back');
    expect(asking.backAt).toBe(answered + Math.round(asking.seconds * R.EVENTS.lieLow.share));
    expect(answered).toBe(t0 + 25 * 60);
    expect([clean.backOrder, asking.backOrder]).toEqual([1, 2]);
  });
});

describe('carrying a 1.83 save forward', () => {
  /** A save as 1.83.0 left it: nothing says when a team got home, or in what order. */
  const asV17 = (s) => {
    const j = structuredClone(s);
    j.version = 17;
    delete j.ids.back;
    for (const m of j.missions) { delete m.backAt; delete m.backOrder; }
    return j;
  };
  /** Three teams sent from one dock: the low-risk one home and waiting, the medium one home and read, the high one still out. */
  function midway() {
    const { s, pairs } = crew();
    board(s, 'medium', 'high', 'low');
    const [medium, high, low] = pairs.map((p) => send(s, p));
    go(s, mins(25), dockLead, { type: 'collect', missionId: medium.id });
    expect([medium.status, high.status, low.status]).toEqual(['collected', 'out', 'back']);
    return { s, medium, high, low };
  }
  const byId = (j, m) => j.missions.find((x) => x.id === m.id);

  it('puts every team already home in order by when its last phase ended, and counts them', () => {
    const { s, medium, high, low } = midway();
    const old = asV17(s);
    expect(old.missions.some((m) => 'backOrder' in m || 'backAt' in m)).toBe(false);
    const j = migrate(old);
    expect(j.version).toBe(20);
    expect(R.SAVE_VERSION).toBe(20);
    // the same order the teams were given as they came home, and the time each last phase ended as the time home
    expect([byId(j, low).backOrder, byId(j, medium).backOrder]).toEqual([1, 2]);
    expect([byId(j, low).backAt, byId(j, medium).backAt]).toEqual([low.phaseEndsAt, medium.phaseEndsAt]);
    expect([byId(j, low).backAt, byId(j, medium).backAt]).toEqual([low.backAt, medium.backAt]);
    expect(j.ids).toEqual({ ...s.ids, back: 2 });
    // a team still out has no place yet, and takes the next one when it gets home
    expect(byId(j, high)).not.toHaveProperty('backOrder');
    expect(view(j).missions.find((m) => m.id === high.id).backOrder).toBeNull();
    go(j, mins(20));
    expect([byId(j, high).status, byId(j, high).backOrder, j.ids.back]).toEqual(['back', 3, 3]);
    // nothing else about the save moved, and no dice were rolled for it
    const again = migrate(asV17(s));
    expect(again.rng).toEqual(s.rng);
    expect(again.missions.map((m) => ({ ...m, backAt: undefined, backOrder: undefined }))).toEqual(s.missions.map((m) => ({ ...m, backAt: undefined, backOrder: undefined })));
    expect(migrate(structuredClone(again))).toEqual(again);   // already current: left as it is
  });

  it('two whose last phases ended at the same second: the one sent first is first', () => {
    const { s, medium, low } = midway();
    const old = asV17(s);
    byId(old, low).phaseEndsAt = byId(old, medium).phaseEndsAt;
    const j = migrate(old);
    expect([byId(j, medium).backOrder, byId(j, low).backOrder]).toEqual([1, 2]);   // medium was sent first (m1), low third (m3)
    expect(j.ids.back).toBe(2);
  });

  it('a save with nobody home yet starts the count at nothing, and a real run is carried the same way', () => {
    const fresh = asV17(withBay());
    expect(migrate(fresh)).toMatchObject({ version: 20, ids: { back: 0 } });
    const { s } = midway();
    const real = migrate({ ...asV17(s), mode: 'real' });
    expect(real).toMatchObject({ version: 20, mode: 'real', ids: { back: 2 } });
  });

  it('keeps a copy of the file as it was, beside the save', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-order-'));
    try {
      const { s, medium, low } = midway();
      fs.writeFileSync(path.join(dir, RUN_FILES.sim), JSON.stringify(asV17(s)));
      const j = loadRun(dir, 'sim');
      expect(j).toMatchObject({ version: 20, mode: 'sim', ids: { back: 2 } });
      expect([byId(j, low).backOrder, byId(j, medium).backOrder]).toEqual([1, 2]);
      expect(fs.readdirSync(dir).sort()).toEqual(['dark-lepus-sim.json', 'dark-lepus-sim.v17-backup.json']);
      const kept = JSON.parse(fs.readFileSync(path.join(dir, 'dark-lepus-sim.v17-backup.json'), 'utf8'));
      expect(kept.version).toBe(17);
      expect(kept.ids.back).toBeUndefined();
      expect(JSON.parse(fs.readFileSync(path.join(dir, RUN_FILES.sim), 'utf8'))).toMatchObject({ version: 20, ids: { back: 2 } });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
