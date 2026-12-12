// 1.78.0 — ships that matter more: wear that costs, a ship that lifts the 90% ceiling on what it takes part in (by its
// tier and its fittings, while it is in good shape), top tiers harder to destroy, and two lines of fittings: heat sinks
// and thrusters for getting in and out, shields and weapons for a bad way out, wear and ship combat. Every name here is
// a fixture.
import { describe, it, expect } from 'vitest';
import { newRun, applyInput, view, transitOdds, teamOdds } from '../server/lepus/engine.js';
import { steadyOf } from '../server/lepus/missions.js';
import { liftOf, protectOf, sturdyOf, tollOn } from '../server/lepus/ships.js';
import { migrate } from '../server/lepus/migrate.js';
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
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id }); // 1.80.0: 4 + 6 coins, as two jobs paid before
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
const r3 = (n) => Math.round(n * 1000) / 1000;

let nextId = 9000;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
const agent = (s, spec, skills = {}, over = {}) => {
  const id = `a${nextId++}`;
  const a = {
    id, name: `Agent ${id}`, spec, quality: 'solid', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0, ...skills },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0, daring: 0 },
    tenure: { kind: 'forGood', at: null, said: [] }, status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null, gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null, ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0,
    ...over,
  };
  s.agents.push(a);
  return a;
};
const ship = (s, hull = 'adder', over = {}) => {
  const x = { id: `s${nextId++}`, name: `Fixture Ship ${nextId}`, hull, status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {}, story: [], fit: { speed: 0, arms: 0 }, ...over };
  s.ships.push(x);
  return x;
};
const board = (s, kind, risk = 'medium', level = 2) => {
  s.board = { drawnAtDock: s.dock.seq, offers: [{ kind, risk, seconds: R.MISSION_SECONDS[risk], level }] };
  if (s.bay.actionsLeft < 1) s.bay.actionsLeft = 1;
  return s;
};
const playHome = (s, m) => {
  for (let i = 0; i < 900 && m.status === 'out'; i++) {
    if (m.pending) go(s, { type: 'decide', missionId: m.id, choice: R.PLAIN_ANSWERS[m.pending.key] });
    else go(s, mins(1));
  }
  return m;
};
const rollOf = (s, ending) => s.log.find((e) => e.what.endsWith(ending));
/** One team on a high-risk heist, played home, on the first seed whose way out goes wrong without the job failing. */
const hotRun = (fit, hull = 'adder', { risk = 'high', condition = 100 } = {}, upTo = 300) => {
  for (let seed = 1; seed <= upTo; seed++) {
    const s = withBay(seed);
    const a = agent(s, 'lifter', { stealth: 300, piloting: 200 }, { name: 'Fixture Lead' });
    const x = ship(s, hull, { fit, condition });
    board(s, 'heist', risk, 3);
    go(s, { type: 'sendTeam', assignments: [{ agentId: a.id, shipId: x.id }], riskiest: a.id });
    const m = playHome(s, s.missions[0]);
    if (m.track.out === 'hot' && !m.result.failed) return { s, m, a, x, seed };
  }
  throw new Error('no seed gave that');
};

describe('fittings: bought and taken out (1.78.0)', () => {
  it('are bought at the bay, 500 salvage then 1,000 or a coin in place, two levels in all on a ship', () => {
    const s = withBay();
    const x = ship(s, 'adder');
    s.salvage = 2000;
    go(s, { type: 'fitShip', shipId: x.id, line: 'arms' });
    expect([x.fit, s.salvage]).toEqual([{ speed: 0, arms: 1 }, 1500]);
    go(s, { type: 'fitShip', shipId: x.id, line: 'arms' });
    expect([x.fit, s.salvage]).toEqual([{ speed: 0, arms: 2 }, 500]);
    expect(applyInput(s, { type: 'fitShip', shipId: x.id, line: 'arms' })).toBe('At its top level.');
    expect(applyInput(s, { type: 'fitShip', shipId: x.id, line: 'speed' })).toBe('No room: 2 levels in all.');
    // a level taken out makes room, and nothing comes back for it
    go(s, { type: 'unfitShip', shipId: x.id, line: 'arms' });
    expect([x.fit, s.salvage]).toEqual([{ speed: 0, arms: 1 }, 500]);
    s.coins = 1;
    s.salvage = 0;
    go(s, { type: 'fitShip', shipId: x.id, line: 'speed', with: 'coin' });
    expect([x.fit, s.coins]).toEqual([{ speed: 1, arms: 1 }, 0]);
    expect(x.story.map((e) => e.text)).toEqual([
      'Fitted with shields and weapons, level 1.', 'Fitted with shields and weapons, level 2.',
      'A level of shields and weapons taken out.', 'Fitted with heat sinks and thrusters, level 1.',
    ]);
  });

  it('are refused without the salvage, on a ship that is not ready, and away from the bay', () => {
    const s = withBay();
    const x = ship(s, 'adder');
    s.salvage = 100;
    expect(applyInput(s, { type: 'fitShip', shipId: x.id, line: 'speed' })).toBe('That fitting costs 500 salvage.');
    expect(applyInput(s, { type: 'fitShip', shipId: x.id, line: 'nonsense' })).toBe('That is not a fitting.');
    expect(applyInput(s, { type: 'unfitShip', shipId: x.id, line: 'speed' })).toBe(`${x.name} has no heat sinks and thrusters to take out.`);
    x.status = 'out';
    s.salvage = 5000;
    expect(applyInput(s, { type: 'fitShip', shipId: x.id, line: 'speed' })).toBe(`${x.name} is not in the hangar to be worked on.`);
    x.status = 'ready';
    go(s, { type: 'dock', station: 'Fixture Elsewhere', faction: 'Other Fixture Faction' });
    expect(applyInput(s, { type: 'fitShip', shipId: x.id, line: 'speed' })).toBe('Ships are fitted while docked at Bay 42a.');
    expect(x.fit).toEqual({ speed: 0, arms: 0 });
  });

  it('show on the page: each line with the price of its next level, or why there is none, and how much the ship lifts', () => {
    const s = withBay();
    const small = ship(s, 'adder');
    const big = ship(s, 'caspian_explorer', { fit: { speed: 1, arms: 1 } });
    const shipView = (x) => view(s).ships.find((v) => v.id === x.id);
    expect(shipView(small)).toMatchObject({ fit: { speed: 0, arms: 0 }, fitting: { speed: { price: 500, blocked: null }, arms: { price: 500, blocked: null } }, lift: null });
    expect(shipView(big)).toMatchObject({ fitting: { speed: { price: null, blocked: 'No room: 2 levels in all.' } }, lift: 'full' });
    big.condition = 60;
    expect(shipView(big).lift).toBe('half');
    big.condition = 40;
    expect(shipView(big).lift).toBe('none');
    expect(view(s).rules.fittings).toEqual({ lines: [{ id: 'speed', name: 'Heat sinks and thrusters' }, { id: 'arms', name: 'Shields and weapons' }], price: [500, 1000], capacity: 2, max: 2 });
  });
});

describe('what a ship does to the odds (1.78.0)', () => {
  it('heat sinks and thrusters add five points a level getting in and out, for the ship the riskiest job rides in', () => {
    const s = withBay();
    const a = agent(s, 'spy', { stealth: 300, piloting: 300 });
    const quiet = { kind: 'heist', risk: 'medium', level: 3 };
    for (const speed of [0, 1, 2]) {
      const x = { id: `x${speed}`, hull: 'adder', condition: 100, fit: { speed, arms: 0 } };
      expect(transitOdds(s, quiet, [a], [x], [{ agentId: a.id, shipId: x.id }]).parts.speed).toBe(r3(speed * 0.05));
    }
  });

  it('shields and weapons add five points a level to the job on the two combat ship jobs, by the best-armed ship, and nothing elsewhere', () => {
    const s = withBay();
    const pilot = { spec: 'combat_pilot', skills: { piloting: 300 } };
    const armed = { hull: 'eagle', fit: { speed: 0, arms: 2 } };
    const bare = { hull: 'eagle' };
    expect(teamOdds(s, { kind: 'ship_massacre', risk: 'medium', level: 3 }, [pilot], [bare, armed]).parts.arms).toBe(0.1);
    expect(teamOdds(s, { kind: 'ship_assassination', risk: 'medium', level: 3 }, [pilot], [armed]).parts.arms).toBe(0.1);
    expect(teamOdds(s, { kind: 'smuggling', risk: 'medium', level: 3 }, [pilot], [armed]).parts.arms).toBe(0);
    expect(teamOdds(s, { kind: 'heist', risk: 'medium', level: 3 }, [pilot], [armed]).parts.arms).toBe(0);
  });

  it('a worn ship costs 5 points, a damaged one 12 and a failing one 20, on the way in and out', () => {
    const s = withBay();
    const a = agent(s, 'spy', { piloting: 300 });
    const quiet = { kind: 'heist', risk: 'medium', level: 3 };
    for (const [condition, cost] of [[100, 0], [74, -0.05], [49, -0.12], [10, -0.2]]) {
      expect(transitOdds(s, quiet, [a], [{ hull: 'eagle', condition }]).parts.condition).toBe(cost);
    }
  });

  it('a ship lifts the 90% ceiling getting in and out: by its tier and its heat sinks, all of it while sound, half worn, none damaged', () => {
    const s = withBay();
    const ace = agent(s, 'evasion_pilot', { stealth: 800, piloting: 800 });
    const quiet = { kind: 'heist', risk: 'low', level: 0 };
    const odds = (x) => transitOdds(s, quiet, [ace], [x], [{ agentId: ace.id, shipId: x.id }]).odds;
    expect(odds({ id: 'x1', hull: 'adder', condition: 100 })).toBe(0.9);
    expect(odds({ id: 'x2', hull: 'cobra_mk_v', condition: 100 })).toBe(0.92);
    expect(odds({ id: 'x3', hull: 'caspian_explorer', condition: 100 })).toBe(0.96);
    expect(odds({ id: 'x4', hull: 'caspian_explorer', condition: 100, fit: { speed: 2, arms: 0 } })).toBe(0.98);
    expect(odds({ id: 'x5', hull: 'caspian_explorer', condition: 60, fit: { speed: 2, arms: 0 } })).toBe(0.94);
    expect(odds({ id: 'x6', hull: 'caspian_explorer', condition: 40, fit: { speed: 2, arms: 0 } })).toBe(0.9);
    expect(r3(liftOf({ hull: 'anaconda_mk_ii', condition: 100, fit: { speed: 0, arms: 1 } }, 'arms'))).toBe(0.07);
  });

  it('on ship work the job itself is lifted too; on foot it stays at 90%', () => {
    const s = withBay();
    const ace = { spec: 'combat_pilot', skills: { piloting: 800, combat: 800 } };
    const kestrel = { hull: 'kestrel_mk_ii', condition: 100, fit: { speed: 0, arms: 2 } };
    expect(teamOdds(s, { kind: 'ship_massacre', risk: 'low', level: 0 }, [ace], [kestrel]).odds).toBe(0.98);
    expect(teamOdds(s, { kind: 'smuggling', risk: 'low', level: 0 }, [ace], [kestrel]).ceil).toBe(0.96);
    expect(teamOdds(s, { kind: 'onfoot_massacre', risk: 'low', level: 0 }, [ace], [kestrel]).odds).toBe(0.9);
  });

  it('a team sent keeps the ceilings its ships set, and the rolls go by them', () => {
    const s = withBay();
    const ace = agent(s, 'evasion_pilot', { stealth: 800, piloting: 800 });
    const x = ship(s, 'caspian_explorer');
    board(s, 'heist', 'low', 0);
    go(s, { type: 'sendTeam', assignments: [{ agentId: ace.id, shipId: x.id }], riskiest: ace.id });
    const m = s.missions[0];
    expect(m.ceil).toEqual({ in: 0.96, job: 0.9, out: 0.96 });
    playHome(s, m);
    expect(rollOf(s, ': gets in unseen').chance).toBe(0.96);
  });
});

describe('what a ship does when the way out goes wrong (1.78.0)', () => {
  it('shields halve the chance the ship is destroyed or damaged and its crew hurt; the dice before it are the same', () => {
    const bare = hotRun({ speed: 0, arms: 0 });
    const shielded = hotRun({ speed: 0, arms: 2 });
    expect(shielded.seed).toBe(bare.seed);
    const chance = (c, ending) => rollOf(c.s, ending).chance;
    expect(chance(bare, 'destroyed')).toBe(r3(Math.min(0.95, R.HARM.shipLost.high * steadyOf(bare.m))));
    expect(chance(shielded, 'destroyed')).toBe(r3(Math.min(0.95, R.HARM.shipLost.high * 0.5 * steadyOf(shielded.m))));
    expect(chance(shielded, 'Fixture Lead injured')).toBeCloseTo(chance(bare, 'Fixture Lead injured') / 2, 2);
  });

  it('a top-tier hull is half as easy to destroy; the tiers between, 0.8 and 0.65', () => {
    expect(R.SHIPS.sturdy).toEqual([1, 0.8, 0.65, 0.5]);
    expect(['adder', 'cobra_mk_v', 'python', 'anaconda_mk_ii'].map((hull) => sturdyOf({ hull }))).toEqual([1, 0.8, 0.65, 0.5]);
    const top = hotRun({ speed: 0, arms: 0 }, 'caspian_explorer');
    expect(rollOf(top.s, 'destroyed').chance).toBe(r3(Math.min(0.95, R.HARM.shipLost.high * 0.5 * steadyOf(top.m))));
  });

  it('a worn ship brings its crew back hurt more often, by as much as it is likelier to be lost', () => {
    expect(R.SHIPS.bandLoss).toEqual({ sound: 1, worn: 1.5, damaged: 2.2, failing: 3 });
    // low risk, so the chance stays under the 95% it can never pass
    const sound = hotRun({ speed: 0, arms: 0 }, 'adder', { risk: 'low' });
    const worn = hotRun({ speed: 0, arms: 0 }, 'adder', { risk: 'low', condition: 60 });
    const injury = (c) => rollOf(c.s, 'Fixture Lead injured').chance / steadyOf(c.m);
    expect(injury(worn) / injury(sound)).toBeCloseTo(1.5, 1);
  });

  it("shields take a quarter a level off a mission's wear", () => {
    for (const arms of [0, 1, 2]) {
      const s = withBay();
      const x = ship(s, 'adder', { fit: { speed: 0, arms } });
      tollOn(s, x, { failed: false, loss: 0 });
      expect(x.condition).toBe(100 - R.SHIPS.wear[0] * protectOf(x));
    }
    expect(R.FITTINGS.protect).toEqual([1, 0.75, 0.5]);
  });
});

describe('a save carried forward (1.78.0)', () => {
  it('gives every ship no fittings, and touches nothing else', () => {
    const s = withBay();
    const x = ship(s, 'adder');
    delete x.fit;
    s.version = 11;
    const j = migrate(structuredClone(s));
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(j.ships[0].fit).toEqual({ speed: 0, arms: 0 });
    expect(j.rng).toEqual(s.rng);
    expect(migrate(structuredClone(j))).toEqual(j);
  });
});
