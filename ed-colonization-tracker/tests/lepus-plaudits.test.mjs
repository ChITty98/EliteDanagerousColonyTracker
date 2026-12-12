// 1.79.0 — a general hull is the baseline and a specialist pays on its own work; ships earn plaudits from their own
// record, and a specialist hull's first plaudit of its kind gives it a nickname; a coin a mission pays shows in the
// Journal. Every name here is a fixture.
import { describe, it, expect } from 'vitest';
import { newRun, applyInput, view } from '../server/lepus/engine.js';
import { nicknameFor, shipPlaudits } from '../server/lepus/ships.js';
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

let nextId = 9500;
const agent = (s, spec, skills = {}, over = {}) => {
  const id = `a${nextId++}`;
  const a = {
    id, name: `Agent ${id}`, spec, quality: 'solid', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0, ...skills },
    potential: { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0, daring: 0 },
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
  const x = {
    id: `s${nextId++}`, name: `Fixture Ship ${nextId}`, hull, status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0,
    record: { missions: 0 }, flownBy: {}, story: [], fit: { speed: 0, arms: 0 }, plaudits: [], runs: { hot: 0, clean: 0, quiet: 0, loud: 0 }, nickname: null, ...over,
  };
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

describe('the roles (1.79.0)', () => {
  it('are named general, smuggler and battle on the page', () => {
    const s = withBay();
    expect(R.HULL_ROLES).toEqual({ general: 'general', battle: 'battle', smuggler: 'smuggler' });
    const hull = (id) => view(s).rules.hulls.find((h) => h.id === id).roleLabel;
    expect(['sidewinder', 'adder', 'eagle'].map(hull)).toEqual(['general', 'smuggler', 'battle']);
  });

  it('the right hull counts 12 points on its own work and pays half again; the opposite kind costs 10 and halves the pay', () => {
    expect([R.ODDS.fit, R.TRANSIT.fit]).toEqual([{ good: 0.12, neutral: 0, poor: -0.1 }, { good: 0.12, neutral: 0, poor: -0.1 }]);
    expect(R.REWARD_FIT).toEqual({ good: 1.5, neutral: 1, poor: 0.5 });
  });
});

describe('plaudits (1.79.0)', () => {
  it('a ship earns "Clean ten" for ten clean ways out in a row, and a bad one starts the count again', () => {
    const s = withBay();
    const x = ship(s, 'sidewinder');
    for (let i = 0; i < 9; i++) shipPlaudits(s, x, { won: true, approach: 'quiet', way: 'clean' });
    shipPlaudits(s, x, { won: true, approach: 'quiet', way: 'hot' });
    expect(x.runs.clean).toBe(0);
    for (let i = 0; i < 9; i++) expect(shipPlaudits(s, x, { won: true, approach: 'quiet', way: 'clean' })).toEqual([]);
    expect(shipPlaudits(s, x, { won: true, approach: 'quiet', way: 'clean' })).toEqual([`${x.name} earned "Clean ten".`]);
    expect(x.plaudits).toEqual([{ id: 'cleanTen', day: s.clock.day }]);
    expect(shipPlaudits(s, x, { won: true, approach: 'quiet', way: 'clean' })).toEqual([]); // once only
  });

  it('"Through the fire" after five ways out gone wrong it came home from; a way out bought does not count', () => {
    const s = withBay();
    const x = ship(s, 'sidewinder');
    for (let i = 0; i < 4; i++) shipPlaudits(s, x, { won: false, approach: 'loud', way: i % 2 ? 'hot' : 'low' });
    shipPlaudits(s, x, { won: false, approach: 'loud', way: 'bought' });
    expect(x.plaudits).toEqual([]);
    expect(shipPlaudits(s, x, { won: false, approach: 'loud', way: 'hot' })).toEqual([`${x.name} earned "Through the fire".`]);
  });

  it('"Hard to kill" when it comes home under a quarter of its condition', () => {
    const s = withBay();
    const x = ship(s, 'sidewinder', { condition: 24 });
    expect(shipPlaudits(s, x, { won: false, approach: 'quiet', way: 'hot' })).toEqual([`${x.name} earned "Hard to kill".`]);
    expect(x.story.at(-1).text).toBe('Earned "Hard to kill". Came home at under a quarter of its condition.');
  });

  it('a smuggler hull earns "Ten quiet runs" and its nickname on its tenth quiet win; a general hull never gets a nickname', () => {
    const s = withBay();
    const smuggler = ship(s, 'adder');
    const general = ship(s, 'sidewinder');
    for (let i = 0; i < 9; i++) { shipPlaudits(s, smuggler, { won: true, approach: 'quiet', way: 'hot' }); shipPlaudits(s, general, { won: true, approach: 'quiet', way: 'hot' }); }
    const lines = shipPlaudits(s, smuggler, { won: true, approach: 'quiet', way: 'hot' });
    expect(lines[0]).toBe(`${smuggler.name} earned "Ten quiet runs".`);
    expect(R.SHIP_NICKNAMES.smuggler).toContain(smuggler.nickname);
    expect(lines).toContain(`The bay calls ${smuggler.name} "${smuggler.nickname}" now.`);
    expect(s.feed.at(-1).text).toBe(`The bay calls ${smuggler.name} "${smuggler.nickname}" now.`);
    shipPlaudits(s, general, { won: true, approach: 'quiet', way: 'hot' });
    expect(general.plaudits.map((p) => p.id)).not.toContain('quietRuns');
    expect(general.nickname).toBeNull();
  });

  it('a battle hull earns "Ten fights won" on its tenth loud win, and a name from its own list', () => {
    const s = withBay();
    const x = ship(s, 'eagle');
    for (let i = 0; i < 9; i++) shipPlaudits(s, x, { won: true, approach: 'loud', way: 'hot' });
    expect(x.nickname).toBeNull();
    shipPlaudits(s, x, { won: true, approach: 'loud', way: 'hot' });
    expect(x.plaudits.map((p) => p.id)).toContain('tenFights');
    expect(R.SHIP_NICKNAMES.battle).toContain(x.nickname);
  });

  it('a nickname comes from the run\'s seed and the ship\'s name, not the dice, and no two ships share one', () => {
    const s = withBay(11);
    const a = ship(s, 'adder', { name: 'Fixture Alpha' });
    const rolls = s.rng.rolls;
    const first = nicknameFor(s, a);
    expect(nicknameFor(s, a)).toBe(first);
    expect(s.rng.rolls).toBe(rolls);
    a.nickname = first;
    const b = ship(s, 'adder', { name: 'Fixture Alpha' }); // the same name would draw the same nickname
    expect(nicknameFor(s, b)).not.toBe(first);
  });

  it('a mission home moves the counts: the debrief names a plaudit earned', () => {
    let done = null;
    for (let seed = 1; seed <= 80 && !done; seed++) {
      const s = withBay(seed);
      const a = agent(s, 'lifter', { stealth: 400, piloting: 300 });
      const x = ship(s, 'adder', { runs: { hot: 0, clean: R.SHIP_PLAUDITS.cleanTen.needs - 1, quiet: 0, loud: 0 } });
      board(s, 'heist', 'low', 1);
      go(s, { type: 'sendTeam', assignments: [{ agentId: a.id, shipId: x.id }], riskiest: a.id });
      const m = playHome(s, s.missions[0]);
      if (m.track.out !== 'clean' || m.result.shipsLost.length) continue;
      go(s, { type: 'collect', missionId: m.id });
      done = { s, x, m };
    }
    expect(done.m.debrief.lines).toContain(`${done.x.name} earned "Clean ten".`);
    expect(view(done.s).ships.find((v) => v.id === done.x.id)).toMatchObject({ plaudits: [{ id: 'cleanTen', name: 'Clean ten' }], tally: 0 });
  });

  it('the page shows a bar for every ten missions', () => {
    const s = withBay();
    const x = ship(s, 'adder', { record: { missions: 37 } });
    expect(view(s).ships.find((v) => v.id === x.id).tally).toBe(3);
  });
});

describe('where the coins came from (1.79.0)', () => {
  it('a won mission that pays a coin says so in the Journal', () => {
    let done = null;
    for (let seed = 1; seed <= 400 && !done; seed++) {
      const s = withBay(seed);
      const a = agent(s, 'lifter', { stealth: 900, piloting: 500 });
      const x = ship(s, 'adder');
      board(s, 'heist', 'low', 9); // near the top of the ladder: a coin is likely
      go(s, { type: 'sendTeam', assignments: [{ agentId: a.id, shipId: x.id }], riskiest: a.id });
      const m = playHome(s, s.missions[0]);
      if (!m.result.success || !m.result.coins) continue;
      go(s, { type: 'collect', missionId: m.id });
      done = { s, m };
    }
    expect(done.s.feed.some((f) => f.kind === 'coins' && f.text.startsWith(`${R.MISSIONS.heist.name} won: it paid `))).toBe(true);
  });
});

describe('a save carried forward (1.79.0)', () => {
  it('gives every ship no plaudits and no nickname, and its counts from the debriefs still kept', () => {
    const s = withBay();
    const x = ship(s, 'adder', { name: 'Fixture Runner' });
    delete x.plaudits; delete x.runs; delete x.nickname;
    s.missions = [
      { id: 'm1', kind: 'heist', risk: 'low', status: 'collected', track: { in: 'clean', job: 'won', out: 'clean' }, debrief: { day: 1, collectedAt: 10, success: true, aborted: false, lines: [], team: [{ agent: 'Fixture One', ship: 'Fixture Runner', riskiest: true, pilot: true }] } },
      { id: 'm2', kind: 'ship_massacre', risk: 'low', status: 'collected', track: { in: 'clean', job: 'won', out: 'hot' }, debrief: { day: 2, collectedAt: 20, success: true, aborted: false, lines: [], team: [{ agent: 'Fixture One', ship: 'Fixture Runner', riskiest: true, pilot: true }] } },
      { id: 'm3', kind: 'heist', risk: 'low', status: 'collected', track: { in: 'clean', job: 'won', out: 'clean' }, debrief: { day: 3, collectedAt: 30, success: true, aborted: false, lines: [], team: [{ agent: 'Fixture One', ship: 'Another Ship', riskiest: true, pilot: true }] } },
    ];
    s.version = 12;
    const j = migrate(structuredClone(s));
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(j.ships[0]).toMatchObject({ plaudits: [], nickname: null, runs: { hot: 1, clean: 0, quiet: 1, loud: 1 } });
    expect(j.rng).toEqual(s.rng);
    expect(migrate(structuredClone(j))).toEqual(j);
  });
});
