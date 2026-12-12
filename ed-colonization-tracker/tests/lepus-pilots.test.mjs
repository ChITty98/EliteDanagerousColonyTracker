// 1.77.0 — a pilot who matters, a ship's shape in the chance of a death, and daring: the pilot's Piloting counts 7
// points a rank getting in and out and a specialist flying 15; the pilot also softens or sharpens a bad way out; a
// ship in poor shape makes a death likelier, and a destroyed ship is where it happens; a daring agent may want to push
// a job a step riskier. Every name here is a fixture.
import { describe, it, expect, afterEach } from 'vitest';
import { newRun, applyInput, transitOdds } from '../server/lepus/engine.js';
import { steadyOf } from '../server/lepus/missions.js';
import { daringOf } from '../server/lepus/people.js';
import { migrate } from '../server/lepus/migrate.js';
import * as R from '../server/lepus/rules.js';
R.INTEL.newWork = [1, 1, 1, 1];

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

let nextId = 5000;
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

// Some tests here set rules for a moment; each is put back.
const kept = { daring: structuredClone(R.DARING), opening: R.EVENTS.openingChance, bandLoss: structuredClone(R.SHIPS.bandLoss), death: structuredClone(R.HARM.death) };
afterEach(() => {
  Object.assign(R.DARING, structuredClone(kept.daring));
  R.EVENTS.openingChance = kept.opening;
  Object.assign(R.SHIPS.bandLoss, structuredClone(kept.bandLoss));
  Object.assign(R.HARM.death, structuredClone(kept.death));
});

describe('a pilot who matters (1.77.0)', () => {
  it('counts 7 points a rank getting in and out, and 15 for a specialist flying', () => {
    expect([R.TRANSIT.perRank, R.TRANSIT.edge]).toEqual([0.07, 0.15]);
    const s = run();
    const quiet = { kind: 'heist', risk: 'high', level: 4 };
    const weak = { spec: 'spy', skills: { piloting: 200 } };
    const ace = { spec: 'evasion_pilot', skills: { piloting: 600 } };
    expect(transitOdds(s, quiet, [weak], [{ hull: 'sidewinder' }]).odds).toBe(r3(R.TRANSIT.base.high - 2 * 0.07));
    expect(transitOdds(s, quiet, [ace], [{ hull: 'sidewinder' }]).odds).toBe(r3(Math.min(R.ODDS.ceiling, R.TRANSIT.base.high + 2 * 0.07 + 0.15)));
  });
  it('softens a bad way out for each rank over the job, a specialist counting one more, and sharpens it for each rank under', () => {
    expect(steadyOf({})).toBe(1);   // a team sent before pilots counted
    expect(steadyOf({ flying: { gap: 0, specialist: false } })).toBe(1);
    expect(r3(steadyOf({ flying: { gap: 2, specialist: true } }))).toBe(0.7);
    expect(r3(steadyOf({ flying: { gap: -2, specialist: false } }))).toBe(1.2);
    expect(steadyOf({ flying: { gap: 6, specialist: true } })).toBe(R.TRANSIT.steady.floor);
    expect(steadyOf({ flying: { gap: -6, specialist: false } })).toBe(R.TRANSIT.steady.ceiling);
  });
  it('keeps how the pilot stood against the job when they left', () => {
    const s = withBay();
    const lead = agent(s, 'lifter', { stealth: 300 });
    const flyer = agent(s, 'evasion_pilot', { piloting: 500 });
    const x = ship(s, 'adder');
    board(s, 'heist', 'medium', 3);
    go(s, { type: 'sendTeam', assignments: [{ agentId: lead.id, shipId: x.id }, { agentId: flyer.id, shipId: x.id }], riskiest: lead.id });
    expect(s.missions[0]).toMatchObject({ pilot: flyer.id, flying: { gap: 2, specialist: true } });
  });
});

describe("a ship's shape in the chance of a death (1.77.0)", () => {
  it('a ship in poor shape makes a death likelier, by as much as it makes losing the ship', () => {
    let found = null;
    for (let seed = 1; seed <= 300 && !found; seed++) {
      const s = withBay(seed);
      const a = agent(s, 'enforcer', { combat: 300, piloting: 300 });
      const x = ship(s, 'eagle', { condition: 10 });
      board(s, 'onfoot_massacre', 'high', 3);
      go(s, { type: 'sendTeam', assignments: [{ agentId: a.id, shipId: x.id }], riskiest: a.id });
      const m = playHome(s, s.missions[0]);
      if (m.track.out === 'hot' && m.track.job === 'won') found = { s, m };
    }
    const death = found.s.log.filter((e) => e.what.endsWith(': a death')).at(-1);
    expect(death.chance).toBe(r3(Math.min(0.95, R.HARM.death.high.won * steadyOf(found.m) * R.SHIPS.bandLoss.failing)));
  });
  it('when a ship is destroyed, the death falls on someone aboard it', () => {
    // for this test: only the failing ship can be lost, and a bad way out always kills someone
    Object.assign(R.SHIPS.bandLoss, { sound: 0, failing: 10 });
    R.HARM.death.high = { won: 1, failed: 1 };
    let deaths = 0;
    for (let seed = 1; seed <= 200 && deaths < 5; seed++) {
      const s = withBay(seed);
      const inWreck = agent(s, 'enforcer', { combat: 300, piloting: 300 });
      const inSound = agent(s, 'marksman', { combat: 300, piloting: 300 });
      const wreck = ship(s, 'eagle', { condition: 10 });
      const sound = ship(s, 'eagle', { condition: 100 });
      board(s, 'onfoot_massacre', 'high', 3);
      go(s, { type: 'sendTeam', assignments: [{ agentId: inWreck.id, shipId: wreck.id }, { agentId: inSound.id, shipId: sound.id }], riskiest: inSound.id });
      const m = playHome(s, s.missions[0]);
      if (!m.result || !m.result.dead || !m.result.shipsLost.includes(wreck.id)) continue;
      expect(m.result.dead).toBe(inWreck.id);
      deaths += 1;
    }
    expect(deaths).toBeGreaterThan(0);
  });
});

describe('daring (1.77.0)', () => {
  /** A low-risk heist sent with a daring Lifter on the riskiest job, played to the end of a clean way in. */
  const cleanEntry = ({ daring = 3, risk = 'low' } = {}) => {
    R.EVENTS.openingChance = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = withBay(seed);
      const bold = agent(s, 'lifter', { stealth: 300, piloting: 300 }, { name: 'Fixture Bold', traits: { daring } });
      const x = ship(s, 'adder');
      board(s, 'heist', risk, 2);
      go(s, { type: 'sendTeam', assignments: [{ agentId: bold.id, shipId: x.id }], riskiest: bold.id });
      const m = s.missions[0];
      for (let i = 0; i < 60 && m.phase === 'in' && !m.pending; i++) go(s, mins(1));
      if (m.track.in === 'clean') return { s, m, bold };
    }
    throw new Error('no clean way in');
  };
  it('a daring agent may want to push a job a step riskier, and asks', () => {
    Object.assign(R.DARING, { chance: [0, 1, 1, 1], unasked: 0 });
    const { s, m } = cleanEntry();
    expect(m.pending).toMatchObject({ key: 'daring', title: 'Fixture Bold wants to push it further' });
    expect(m.pending.choices.map((c) => c.id)).toEqual(['let', 'rein']);
    go(s, { type: 'decide', missionId: m.id, choice: 'let' });
    expect(m).toMatchObject({ risk: 'medium', raisedFrom: 'low', phase: 'job' });
    expect(m.mods.job).toBeCloseTo(R.ODDS.base.medium - R.ODDS.base.low, 5);
    expect(m.mods.out).toBeCloseTo(R.TRANSIT.base.medium - R.TRANSIT.base.low, 5);
    expect(m.beats.at(-1)).toBe('Fixture Bold wanted to push it further, and you let them: this became medium-risk work.');
  });
  it('reined in, nothing changes but their mood', () => {
    Object.assign(R.DARING, { chance: [0, 1, 1, 1], unasked: 0 });
    const { s, m, bold } = cleanEntry();
    go(s, { type: 'decide', missionId: m.id, choice: 'rein' });
    expect(m.risk).toBe('low');
    expect(bold.why.reined).toBe(R.MOOD.reined[3]);
    expect(m.beats.at(-1)).toBe('Fixture Bold wanted to push it further. You reined them in.');
    expect(R.PLAIN_ANSWERS.daring).toBe('rein');
  });
  it('the most daring sometimes do not ask', () => {
    Object.assign(R.DARING, { chance: [0, 1, 1, 1], unasked: 1 });
    const { m } = cleanEntry();
    expect(m.pending).toBeNull();
    expect(m.risk).toBe('medium');
    expect(m.beats.at(-1)).toBe('Fixture Bold pushed it further without waiting for your word: this is medium-risk work now.');
    // below the degree that does not wait, they always ask
    const two = cleanEntry({ daring: 2 });
    expect(two.m.pending).toMatchObject({ key: 'daring' });
  });
  it('never on high-risk work', () => {
    Object.assign(R.DARING, { chance: [0, 1, 1, 1], unasked: 0 });
    const { m } = cleanEntry({ risk: 'high' });
    expect(m.pending).toBeNull();
    expect(m.risk).toBe('high');
  });
  it('is hidden and drawn from the run\'s seed and the name, not the dice, as often as the other traits', () => {
    const s = run(11);
    const rolls = s.rng.rolls;
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) counts[daringOf(s, `Fixture ${i}`)] += 1;
    expect(s.rng.rolls).toBe(rolls);
    R.TRAITS.weight.forEach((w, d) => expect(Math.abs(counts[d] / 4000 - w)).toBeLessThan(0.03));
    expect(daringOf(s, 'Fixture 1')).toBe(daringOf(run(11), 'Fixture 1'));
  });
  it('a save carried forward gets everyone\'s daring without touching the dice', () => {
    const s = withBay();
    agent(s, 'spy', {}, { name: 'Fixture One' });
    for (const a of s.agents) delete a.traits.daring;
    s.version = 10;
    const j = migrate(structuredClone(s));
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(j.rng).toEqual(s.rng);
    expect(j.agents[0].traits.daring).toBe(daringOf(s, 'Fixture One'));
  });
});
