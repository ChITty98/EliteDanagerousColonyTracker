// 1.77.0 — ships with a record and an owner, a run's days by the game's calendar, who is out on a mission as the
// roster shows it, and the attention training draws. Every name here is a fixture.
import { describe, it, expect, afterEach } from 'vitest';
import { newRun, applyInput, view, transitOdds } from '../server/lepus/engine.js';
import { shipNote } from '../server/lepus/ships.js';
import { migrate } from '../server/lepus/migrate.js';
import * as R from '../server/lepus/rules.js';
import { calendarFrom } from '../src/features/lepus/calendar.ts';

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
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

let nextId = 7000;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
const agent = (s, spec, skills = {}, over = {}) => {
  const id = `a${nextId++}`;
  const a = {
    id, name: `Agent ${id}`, spec, quality: 'solid', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0, ...skills },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0, daring: 0, ...(over.traits || {}) },
    tenure: { kind: 'forGood', at: null, said: [] }, status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null, gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null, ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0,
  };
  delete over.traits;
  Object.assign(a, over);
  s.agents.push(a);
  return a;
};
const ship = (s, hull = 'adder', over = {}) => {
  const x = { id: `s${nextId++}`, name: `Fixture Ship ${nextId}`, hull, status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {}, ...over };
  s.ships.push(x);
  return x;
};
const board = (s, kind, risk = 'medium', level = 2) => {
  s.board = { drawnAtDock: s.dock.seq, offers: [{ kind, risk, seconds: R.MISSION_SECONDS[risk], level }] };
  if (s.bay.actionsLeft < 1) s.bay.actionsLeft = 1;
  return s;
};
const playHome = (s, m, answers = R.PLAIN_ANSWERS) => {
  for (let i = 0; i < 900 && m.status === 'out'; i++) {
    if (m.pending) go(s, { type: 'decide', missionId: m.id, choice: answers[m.pending.key] });
    else go(s, mins(1));
  }
  return m;
};
const send = (s, pairs, riskiest, more = {}) => go(s, { type: 'sendTeam', assignments: pairs.map(([a, x]) => ({ agentId: a.id, shipId: x ? x.id : null })), riskiest: riskiest.id, ...more });

// Some tests here set rules for a moment; each is put back.
const kept = { opening: R.EVENTS.openingChance, bandLoss: structuredClone(R.SHIPS.bandLoss), death: structuredClone(R.HARM.death) };
afterEach(() => {
  R.EVENTS.openingChance = kept.opening;
  Object.assign(R.SHIPS.bandLoss, structuredClone(kept.bandLoss));
  Object.assign(R.HARM.death, structuredClone(kept.death));
});

describe('a ship of their own (1.77.0)', () => {
  it('becomes theirs once they have flown it on six missions, and the debrief, their record and the ship say so', () => {
    let done = null;
    for (let seed = 1; seed <= 60 && !done; seed++) {
      const s = withBay(seed);
      const a = agent(s, 'evasion_pilot', { stealth: 400, piloting: 600 }, { name: 'Fixture Flyer' });
      const x = ship(s, 'adder', { piloted: { [a.id]: R.SHIPS.theirs.after - 1 } });
      board(s, 'heist', 'low', 1);
      send(s, [[a, x]], a);
      const m = playHome(s, s.missions[0]);
      if (m.result.dead || m.result.shipsLost.length) continue;
      go(s, { type: 'collect', missionId: m.id });
      done = { s, a, x, m };
    }
    const { s, a, x, m } = done;
    expect(R.SHIPS.theirs.after).toBe(6);
    expect(x.owner).toBe(a.id);
    expect(m.debrief.lines).toContain(`${x.name} is Fixture Flyer's ship now.`);
    expect(x.story.map((e) => e.text)).toContain("Became Fixture Flyer's ship.");
    expect(a.story.map((e) => e.text)).toContain(`${x.name} is theirs now.`);
    const v = view(s);
    expect(v.ships.find((y) => y.id === x.id)).toMatchObject({ owner: 'Fixture Flyer', ownerId: a.id });
    expect(v.agents.find((y) => y.id === a.id).theirShip).toBe(x.name);
  });

  it('they fly it a little better than a ship they only know', () => {
    const s = withBay();
    const a = agent(s, 'spy', { stealth: 300, piloting: 300 });
    const mine = ship(s, 'adder', { owner: a.id });
    const plain = ship(s, 'adder');
    const quiet = { kind: 'heist', risk: 'medium', level: 3 };
    expect(transitOdds(s, quiet, [a], [mine], [{ agentId: a.id, shipId: mine.id }]).parts.trusty).toBe(R.SHIPS.theirs.edge);
    expect(transitOdds(s, quiet, [a], [plain], [{ agentId: a.id, shipId: plain.id }]).parts.trusty).toBe(0);
  });

  it('is who the board seats at its controls, unless someone else is named', () => {
    const s = withBay();
    const owner = agent(s, 'lifter', { stealth: 300, piloting: 100 }, { name: 'Fixture Owner' });
    const ace = agent(s, 'evasion_pilot', { stealth: 300, piloting: 600 }, { name: 'Fixture Ace' });
    const lead = agent(s, 'lifter', { stealth: 500 }, { name: 'Fixture Lead' });
    const x = ship(s, 'cobra_mk_v', { owner: owner.id });
    board(s, 'heist', 'low', 1);
    send(s, [[lead, x], [owner, x], [ace, x]], lead);
    expect(s.missions[0].pilots[x.id]).toBe(owner.id);
  });

  it('they like to fly it, and mind someone else flying it', () => {
    const s = withBay();
    const owner = agent(s, 'evasion_pilot', { stealth: 300, piloting: 400 }, { name: 'Fixture Owner' });
    const other = agent(s, 'lifter', { stealth: 300, piloting: 300 }, { name: 'Fixture Other' });
    const x = ship(s, 'adder', { owner: owner.id });
    board(s, 'heist', 'low', 1);
    send(s, [[other, x]], other);
    expect(owner.why.ownShip).toBe(R.MOOD.shipTaken);

    const t = withBay();
    const flies = agent(t, 'evasion_pilot', { stealth: 300, piloting: 400 }, { name: 'Fixture Owner' });
    const y = ship(t, 'adder', { owner: flies.id });
    board(t, 'heist', 'low', 1);
    send(t, [[flies, y]], flies);
    expect(flies.why.ownShip).toBe(R.MOOD.ownShip);
  });

  it('lost, it is a score of its own: the crew behind it goes on the wall, and its owner wants revenge until it is let go', () => {
    // for this test: only the failing ship can be lost, and nobody dies
    Object.assign(R.SHIPS.bandLoss, { sound: 0, failing: 10 });
    R.HARM.death.high = { won: 0, failed: 0 };
    let done = null;
    for (let seed = 1; seed <= 200 && !done; seed++) {
      const s = withBay(seed);
      const owner = agent(s, 'evasion_pilot', { piloting: 300 }, { name: 'Fixture Owner' });
      const flyer = agent(s, 'enforcer', { combat: 300, piloting: 300 }, { name: 'Fixture Flyer' });
      const x = ship(s, 'eagle', { condition: 10, owner: owner.id });
      board(s, 'onfoot_massacre', 'high', 3);
      send(s, [[flyer, x]], flyer);
      const m = playHome(s, s.missions[0]);
      if (!m.result.shipsLost.includes(x.id)) continue;
      go(s, { type: 'collect', missionId: m.id });
      done = { s, owner, x, m };
    }
    const { s, owner, x, m } = done;
    const wall = s.wall.find((w) => w.kind === 'ship' && w.name === x.name);
    expect(wall).toMatchObject({ settled: null, closed: false });
    expect(R.PAYBACK.crews).toContain(wall.killers);
    expect(owner.wants.score).toBe(wall.score);
    expect(m.debrief.lines).toContain(`${x.name} was Fixture Owner's ship. ${cap(wall.killers)} did it, and Fixture Owner wants revenge.`);
    expect(view(s).wall.find((w) => w.kind === 'ship')).toMatchObject({ killers: wall.killers, settled: null, closed: false });
    for (let i = 0; i < 12 && !wall.closed; i++) go(s, { type: 'tick' });
    expect(owner.wants).toBeUndefined();
    expect(view(s).wall.find((w) => w.kind === 'ship')).toMatchObject({ closed: true, settled: null });
  });
});

describe("a ship's record (1.77.0)", () => {
  it('keeps every mission it went on, and who flew it, newest first on the page', () => {
    const s = withBay();
    const flyer = agent(s, 'evasion_pilot', { stealth: 300, piloting: 600 }, { name: 'Fixture Flyer' });
    const rider = agent(s, 'lifter', { stealth: 500 }, { name: 'Fixture Rider' });
    const x = ship(s, 'adder');
    board(s, 'heist', 'low', 1);
    send(s, [[flyer, x], [rider, x]], rider);
    const m = playHome(s, s.missions[0]);
    go(s, { type: 'collect', missionId: m.id });
    const outcome = m.debrief.aborted ? 'pulled out' : m.debrief.success ? 'won' : 'failed';
    expect(x.story[0]).toEqual({ day: s.clock.day, text: `${R.MISSIONS.heist.name}, low risk: ${outcome}. Flown by Fixture Flyer, with Fixture Rider.` });
    if (s.ships.includes(x)) {
      x.condition = 50;
      s.salvage = 10000;
      go(s, { type: 'repairShip', shipId: x.id });
      expect(x.story.at(-1)).toEqual({ day: s.clock.day, text: 'Repaired, as good as new.' });
      expect(view(s).ships.find((y) => y.id === x.id).story[0].text).toBe('Repaired, as good as new.');
    }
  });

  it('keeps the last forty lines', () => {
    const s = withBay();
    const x = ship(s, 'adder');
    for (let i = 0; i < 45; i++) shipNote(s, x, `Fixture line ${i}`);
    expect(R.SHIPS.storyCap).toBe(40);
    expect(x.story.length).toBe(40);
    expect(x.story[0].text).toBe('Fixture line 5');
  });

  it('a save carried forward: each ship gets its record from the debriefs kept, and an owner from who has flown it most', () => {
    const s = withBay();
    const a = agent(s, 'evasion_pilot', {}, { name: 'Fixture Flyer' });
    const x = ship(s, 'adder', { flownBy: { [a.id]: { name: 'Fixture Flyer', n: R.SHIPS.theirs.after } } });
    const y = ship(s, 'eagle', { flownBy: { [a.id]: { name: 'Fixture Flyer', n: R.SHIPS.theirs.after - 1 } } });
    s.missions = [{
      id: 'm1', kind: 'heist', risk: 'low', status: 'collected',
      debrief: { day: 2, collectedAt: 100, success: true, aborted: false, kindName: R.MISSIONS.heist.name, risk: 'low', lines: [], team: [{ agent: 'Fixture Flyer', ship: x.name, riskiest: true, pilot: true }] },
    }];
    s.version = 10;
    const j = migrate(structuredClone(s));
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(j.rng).toEqual(s.rng);
    // the debrief names who flew it: that counts toward it becoming theirs
    expect(j.ships.find((v) => v.id === x.id)).toMatchObject({ owner: a.id, piloted: { [a.id]: 1 }, story: [{ day: 2, text: `${R.MISSIONS.heist.name}, low risk: won. Flown by Fixture Flyer.` }] });
    expect(j.ships.find((v) => v.id === y.id)).toMatchObject({ owner: null, piloted: {}, story: [] });
    expect(migrate(structuredClone(j))).toEqual(j);
  });
});

describe('a save in the old words (1.77.0)', () => {
  it('says "mission" where it said "job", and keeps the riskiest job and the job itself', () => {
    const s = withBay();
    const a = agent(s, 'spy', {}, {
      name: 'Fixture Agent',
      story: [
        { day: 1, kind: 'ribbon', text: 'Earned the First job ribbon.' },
        { day: 2, kind: 'hurt', text: 'Hurt on the way out of an on-foot assassination job.' },
        { day: 3, kind: 'job', text: 'Heist, low risk: won, with Fixture Other, on the riskiest job.' },
      ],
    });
    s.feed = [{ at: 0, day: 1, kind: 'mission', text: 'Fixture Agent sent on a heist job: low risk, about 10 min of play time.' }];
    s.ledger = [{ at: 0, day: 1, cur: 'coins', delta: -1, why: 'The 07 on a sabotage job', balance: 3 }];
    s.wall = [{
      kind: 'agent', name: 'Fixture Fallen', detail: 'Advocate', day: 1, text: 'Killed on a sabotage job. 10 missions, 9 won.',
      memorial: {
        name: 'Fixture Fallen', spec: 'advocate', specName: 'Advocate', nickname: null, rank: 3, tier: 'ordinary', joinedDay: 0, missions: 10, won: 9,
        ribbons: ['First job', 'Ten jobs'], moments: [], how: 'Killed on a sabotage job.', killers: 'the Fixture Crew',
        words: { by: 'Fixture Agent', text: 'Fixture words.' }, score: 'k1', settled: null, closed: false,
      },
    }];
    s.missions = [{
      id: 'm1', kind: 'heist', risk: 'low', status: 'collected',
      debrief: {
        day: 1, success: true, aborted: false, team: [],
        lines: ['The job brought in 300 salvage.', 'The job paid 1 coin.', 'Fixture Agent earned the Ten jobs ribbon.', 'The job itself went smoothly.'],
        counted: ['What was against them: Fixture Agent was two ranks under the job in Piloting.'],
      },
    }];
    s.version = 10;
    const j = migrate(structuredClone(s));
    expect(j.agents.find((x) => x.id === a.id).story.map((e) => e.text)).toEqual([
      'Earned the First mission ribbon.', 'Hurt on the way out of an on-foot assassination mission.', 'Heist, low risk: won, with Fixture Other, on the riskiest job.',
    ]);
    expect(j.feed[0].text).toBe('Fixture Agent sent on a heist mission: low risk, about 10 min of play time.');
    expect(j.ledger[0].why).toBe('The 07 on a sabotage mission');
    expect(j.wall[0].text).toBe('Killed on a sabotage mission. 10 missions, 9 won.');
    expect(j.wall[0].memorial).toMatchObject({ how: 'Killed on a sabotage mission.', ribbons: ['First mission', 'Ten missions'] });
    expect(j.missions[0].debrief.lines).toEqual(['The mission brought in 300 salvage.', 'The mission paid 1 coin.', 'Fixture Agent earned the Ten missions ribbon.', 'The job itself went smoothly.']);
    expect(j.missions[0].debrief.counted).toEqual(['What was against them: Fixture Agent was two ranks under the job in Piloting.']);
    expect(migrate(structuredClone(j))).toEqual(j);
  });
});

describe('who is out on a mission, as the roster shows it (1.77.0)', () => {
  it('names the mission, the phase, the play time to go, and when the team is holding for your word', () => {
    R.EVENTS.openingChance = 1;   // for this test: a question comes up once they are in
    const s = withBay();
    const a = agent(s, 'lifter', { stealth: 300, piloting: 300 });
    const x = ship(s, 'adder');
    board(s, 'heist', 'low', 1);
    send(s, [[a, x]], a);
    const m = s.missions[0];
    const job = () => view(s).agents.find((v) => v.id === a.id).job;
    const total = ['in', 'job', 'out'].reduce((n, p) => n + Math.round(m.seconds * R.PHASE_SHARE[p]), 0);
    expect(job()).toEqual({ missionId: m.id, kindName: R.MISSIONS.heist.name, phase: 'in', minutes: Math.ceil(total / 60), waiting: false });
    for (let i = 0; i < 300 && !m.pending && m.status === 'out'; i++) go(s, mins(1));
    expect(m.pending).toBeTruthy();
    expect(job().waiting).toBe(true);
    playHome(s, m);
    expect(job()).toEqual({ missionId: m.id, kindName: R.MISSIONS.heist.name, phase: 'back', minutes: 0, waiting: false });
    go(s, { type: 'collect', missionId: m.id });
    expect(job()).toBeNull();
    expect(view(s).missions.find((v) => v.id === m.id).debrief.collectedAt).toBe(s.clock.playSeconds);
  });

  it('a mission flown alone names the one agent, never "them"', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = withBay(seed);
      const a = agent(s, 'lifter', { stealth: 300, piloting: 300 }, { name: 'Fixture Alone' });
      const x = ship(s, 'adder');
      board(s, 'heist', 'medium', 2);
      send(s, [[a, x]], a);
      const m = playHome(s, s.missions[0]);
      for (const b of m.beats) expect(b).not.toMatch(/flew them|They were seen/);
    }
  });
});

describe('the attention training draws (1.77.0)', () => {
  it('a jealous agent with fewer sessions minds one going to someone else; once trained themselves, they let it go', () => {
    const s = withBay();
    s.coins = 10;
    const trained = agent(s, 'spy', {}, { name: 'Fixture Trained' });
    const jealous = agent(s, 'marksman', {}, { name: 'Fixture Jealous', traits: { jealousy: 3 } });
    const calm = agent(s, 'marksman', {}, { name: 'Fixture Calm' });
    go(s, { type: 'train', agentId: trained.id, skill: 'stealth', pay: 'coin' });
    expect(jealous.why.trainedOthers).toBe(R.MOOD.jealousTraining[3]);
    expect(jealous.mood).toBe(R.MOOD.jealousTraining[3]);
    expect(calm.why?.trainedOthers).toBeUndefined();
    go(s, { type: 'train', agentId: jealous.id, skill: 'combat', pay: 'coin' });
    expect(jealous.why.trainedOthers).toBeUndefined();
    expect(jealous.mood).toBe(R.MOOD.trained);
  });

  it('left at the bay counts only when a team went, not when someone else trained', () => {
    const s = withBay();
    const trained = agent(s, 'lifter', { stealth: 300, piloting: 300 }, { name: 'Fixture Trained' });
    const keen = agent(s, 'marksman', {}, { name: 'Fixture Keen', traits: { ambition: 3 } });
    s.bay.actionsLeft = 1;
    go(s, { type: 'train', agentId: trained.id, skill: 'stealth', pay: 'action' });
    expect(keen.why?.benched).toBeUndefined();
    const x = ship(s, 'adder');
    board(s, 'heist', 'low', 1);
    send(s, [[trained, x]], trained);
    expect(keen.why?.benched).toBeUndefined();   // more teams could still go from this dock (1.83.0)
    go(s, { type: 'undock' });
    expect(keen.why.benched).toBe(R.MOOD.benched * 3);
  });
});

describe("the game's calendar (1.77.0)", () => {
  it("dates a simulation's days from when it began", () => {
    const s = withBay();
    delete s.sim.startedAt;
    expect(view(s).calendar).toEqual({ day0: null });
    s.sim.startedAt = '2026-11-10T15:00:00.000Z';
    s.clock.day = 3;
    expect(view(s).calendar).toEqual({ day0: '2026-11-10' });
  });

  it('shows a day as the date the game shows on it, 1,286 years on', () => {
    const dateOf = calendarFrom('2026-11-18');
    expect(dateOf(0)).toBe('18 Nov 3312');
    expect(dateOf(13)).toBe('1 Dec 3312');
    expect(calendarFrom('2026-12-31')(1)).toBe('1 Jan 3313');
    expect(calendarFrom(null)(5)).toBe('day 5');
    expect(calendarFrom('not a date')(5)).toBe('day 5');
  });
});
