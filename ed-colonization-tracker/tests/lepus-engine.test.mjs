// 1.65.0, carried to the full build in 1.67.0 — the add-on game's rules (Bay 42a): coins, the bay, the 5-minute gate, recruiting, job levels,
// teams and their odds, missions in three phases on play time, the questions a team holds on, and what a debrief
// does. Every station, faction and name here is a fixture.
import { describe, it, expect } from 'vitest';
import { newRun, step, applyInput, view, preview, teamOdds, transitOdds, missionOdds, rankOf, rosterLevel, skillCap, skillLevel } from '../server/lepus/engine.js';
import { fastForward, bestTeam, nextDock } from '../server/lepus/autoplay.js';
import * as R from '../server/lepus/rules.js';
// These tests are about what is on the board, not how often it comes up (1.74.0): new work at every dock, as before.
R.INTEL.newWork = [1, 1, 1, 1];

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const PLAIN = R.PLAIN_ANSWERS;
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const S0 = run(); // a run with no bay: no master's lift, no levels
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const dockOther = { type: 'dock', station: 'Elsewhere', faction: 'Someone Else', allied: false };
const dockCarrier = { type: 'dock', station: 'A carrier', faction: null };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id }); // 1.80.0: 4 + 6 coins, as two jobs paid before
const checks = (s) => s.log.filter((e) => e.what.startsWith('recruit check')).length;
const chance = (v) => Math.min(R.ODDS.ceiling, Math.max(R.ODDS.floor, v));
const r3 = (n) => Math.round(n * 1000) / 1000;

const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
let nextId = 100;
/** An agent put straight on the roster. With no `potential` they have no ceilings, so the learning arithmetic shows whole. */
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
const addAgent = (s, spec = 'marksman', skills = {}, status = 'ready', potential = null) => {
  const id = `a${nextId++}`;
  s.agents.push({
    id, name: `Agent ${id}`, spec, quality: 'solid', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0, ...skills },
    potential: potential || { ...NO_CEILING },
    traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3 }, tenure: { kind: 'forGood', at: null, said: [] },
    status, readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {},
  });
  return id;
};
const addShip = (s, hull = 'sidewinder', status = 'ready') => {
  const id = `s${nextId++}`;
  s.ships.push({ id, name: `Ship ${id}`, hull, status, readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {} });
  return id;
};
/** A bay with the action open and a chosen mission on the board, at a chosen level. */
const withBoard = (kind, risk, level = 0, seed = 7) => {
  const s = withBay(seed);
  s.board = { drawnAtDock: s.dock.seq, offers: [{ kind, risk, seconds: R.MISSION_SECONDS[risk], level }] };
  return s;
};
/** The standing fixture: a Lifter and a Spy, both able to fly a little, sent in an Adder on a job at their level. */
const sent = ({ kind = 'heist', risk = 'medium', level = 2, seed = 7 } = {}) => {
  const s = withBoard(kind, risk, level, seed);
  const a = addAgent(s, 'lifter', { stealth: 250, piloting: 150 }); const b = addAgent(s, 'spy', { tech: 250, piloting: 150 });
  const ship = addShip(s, 'adder');
  go(s, { type: 'sendTeam', assignments: [{ agentId: a, shipId: ship }, { agentId: b, shipId: ship }], riskiest: a });
  return { s, a, b, ship, m: s.missions[0] };
};
describe('who flies (1.76.0)', () => {
  // A Lifter on the riskiest job and a Spy, in one Adder: the Lifter goes in on foot, so the Spy flies.
  const pair = (kind = 'heist', liftPiloting = 400) => {
    const s = withBoard(kind, 'medium', 2);
    const a = addAgent(s, 'lifter', { stealth: 250, piloting: liftPiloting }); const b = addAgent(s, 'evasion_pilot', { tech: 250, piloting: 150 });
    const ship = addShip(s, 'adder');
    return { s, a, b, ship, team: { assignments: [{ agentId: a, shipId: ship }, { agentId: b, shipId: ship }], riskiest: a } };
  };
  it('on foot, whoever takes the riskiest job leaves the flying to someone else aboard, even a weaker pilot', () => {
    const { s, b, ship, team } = pair();
    const p = preview(s, team);
    expect(p.ok).toBe(true);
    expect(p.flyers).toEqual({ [ship]: b });
    go(s, { type: 'sendTeam', ...team });
    const m = s.missions[0];
    expect([m.pilots, m.pilot]).toEqual([{ [ship]: b }, b]);
    // getting in and out goes by the Spy's Piloting (rank 1 against a level-2 job), not the Lifter's better 4, and the
    // evasion pilot's edge on a quiet job counts because the one flying has it
    expect(m.parts.move).toMatchObject({ pilot: -R.TRANSIT.perRank, edge: R.TRANSIT.edge });
    expect(m.cast.pilot).toBe(`Agent ${b}`);
  });
  it('naming the one on the riskiest job to fly, on foot, is refused while anyone else is aboard', () => {
    const { s, a, ship, team } = pair();
    expect(preview(s, { ...team, pilots: { [ship]: a } }).problems).toContain(`Agent ${a} takes the riskiest job on foot, so someone else aboard Ship ${ship} flies it.`);
  });
  it('on ship work the riskiest job is flying the lead ship', () => {
    const { s, a, b, ship, team } = pair('smuggling');
    expect(preview(s, team).flyers).toEqual({ [ship]: a });
    expect(preview(s, { ...team, pilots: { [ship]: b } }).problems).toContain(`On a smuggling mission the riskiest job is flying the lead ship, so Agent ${a} flies Ship ${ship}.`);
  });
  it('a pilot named for a ship has to be aboard it, and a lone agent flies themselves', () => {
    const { s, a, b, ship, team } = pair();
    const other = addShip(s, 'sidewinder');
    expect(preview(s, { ...team, pilots: { [other]: b } }).problems).toContain(`Whoever flies Ship ${other} has to be aboard it.`);
    const split = { assignments: [{ agentId: a, shipId: ship }, { agentId: b, shipId: other }], riskiest: a };
    expect(preview(s, split).flyers).toEqual({ [ship]: a, [other]: b });
  });
  it('with no seats given, getting in and out still goes by the best pilot on the team, as before', () => {
    const { s, a, b } = pair();
    const agents = [a, b].map((id) => s.agents.find((x) => x.id === id));
    expect(transitOdds(s, { kind: 'heist', risk: 'medium', level: 2 }, agents, [{ hull: 'adder' }]).parts.pilot).toBe(2 * R.TRANSIT.perRank);
  });
});

/** What finish() seals on a mission, with nothing gone wrong: a test overrides what it is about. */
const SEALED = { success: true, aborted: false, failed: false, harm: false, injured: [], shipsLost: [], shipDamage: [], arrested: [], gearDamage: [], dead: null, coins: 0, salvage: 0, heat: {}, exposure: 0 };
const answer = (x, choice) => go(x.s, { type: 'decide', missionId: x.m.id, choice });
/** Play a sent mission home a minute at a time, answering each question as told (plainly, unless told otherwise). */
const playOut = (x, answers = PLAIN) => {
  for (let i = 0; i < 900 && x.m.status === 'out'; i++) {
    if (x.m.pending) answer(x, answers[x.m.pending.key]);
    else go(x.s, mins(1));
  }
  return x;
};
/** Walk a sent mission forward until it asks `key`, answering anything earlier plainly. */
const walkTo = (x, key) => {
  for (let i = 0; i < 900 && x.m.status === 'out'; i++) {
    if (x.m.pending) { if (x.m.pending.key === key) return x; answer(x, PLAIN[x.m.pending.key]); }
    else go(x.s, mins(1));
  }
  return x;
};
/** The first seed for which `build(seed)` gives what `want` accepts: the dice are fixed by the seed, so this is too. */
const firstSeed = (build, want, upTo = 600) => {
  for (let seed = 1; seed <= upTo; seed++) { const x = build(seed); if (want(x)) return x; }
  throw new Error('no seed gave that');
};
const asking = (key, opts = {}) => firstSeed((seed) => walkTo(sent({ seed, ...opts }), key), (x) => !!x.m.pending && x.m.pending.key === key);

describe('void coins', () => {
  it('an on-foot mission for the aligned faction mints four, once per mission (1.80.0: it was five)', () => {
    const s = go(run(), onFoot('m-1'), onFoot('m-1'), onFoot('m-2'));
    expect(s.coins).toBe(8);
    expect(s.stats.onFootMissions).toBe(2);
    expect(s.ledger.map((l) => l.delta)).toEqual([4, 4]);
  });
  it('a mission for another faction mints nothing', () => {
    const s = go(run(), { type: 'onfoot', forLead: false, missionId: 'x' });
    expect(s.coins).toBe(0);
  });
});

describe('buying Bay 42a', () => {
  it('needs an aligned-faction station, Allied standing and nine coins', () => {
    const s = go(run(), onFoot('a'), rivalFoot('b'));
    expect(step(s, { type: 'buyBay' }).error).toMatch(/aligned faction controls/);
    expect(step(go(structuredClone(s), dockOther), { type: 'buyBay' }).error).toMatch(/aligned faction controls/);
    expect(step(go(structuredClone(s), { ...dockLead, allied: false }), { type: 'buyBay' }).error).toMatch(/Allied/);
    const poor = go(run(), onFoot('a'), dockLead);
    expect(step(poor, { type: 'buyBay' }).error).toMatch(/costs 9 coins/);
    const bought = go(structuredClone(s), dockLead, { type: 'buyBay' });
    expect(bought.coins).toBe(1);
    expect(bought.bay.station).toBe(PORT);
    expect(bought.dock.isBay).toBe(true);
    expect(step(bought, { type: 'buyBay' }).error).toMatch(/already have/);
  });
  it('the page is told which requirement is missing', () => {
    const v = view(go(run(), onFoot('a'), dockLead));
    expect(v.canBuyBay.ok).toBe(false);
    expect(v.canBuyBay.checks.map((c) => c.ok)).toEqual([true, true, false]);
  });
});

describe('the action gate', () => {
  const base = () => { const s = withBay(); addAgent(s); addShip(s); return go(s, mins(6), dockLead); };
  it('opens one action per dock, and the board offers one mission', () => {
    const s = base();
    expect(s.bay.actionsLeft).toBe(1);
    expect(s.board).not.toBeNull();
    go(s, { type: 'passMission' });
    expect(s.bay.actionsLeft).toBe(0);
    expect(s.board).toBeNull();
    expect(step(s, { type: 'passMission' }).error).toMatch(/used for this dock/);
    expect(s.stats.missionsPassed).toBe(1);
  });
  it('a dock inside five minutes of the last action opens nothing; five minutes on, it does', () => {
    const s = go(base(), { type: 'passMission' }, mins(4), dockLead);
    expect(s.bay.actionsLeft).toBe(0);
    expect(s.board).toBeNull();
    expect(view(s).board.reason).toMatch(/4 min of play time after the last action/);
    go(s, mins(1), dockLead);
    expect(s.bay.actionsLeft).toBe(1);
    expect(s.board).not.toBeNull();
  });
  it('the gate is checked at the dock: waiting on the pad does not open it', () => {
    const s = go(base(), { type: 'passMission' }, mins(1), dockLead, mins(30));
    expect(s.bay.actionsLeft).toBe(0);
  });
  it('docking somewhere else never opens the bay', () => {
    const s = go(base(), mins(10), dockOther);
    expect(s.bay.actionsLeft).toBe(0);
    expect(view(s).bay.actionNote).toMatch(/Dock at Bay 42a/);
  });
});

describe('recruiting', () => {
  it('nobody approaches before there is a bay', () => {
    const s = run();
    for (let i = 0; i < 8; i++) go(s, mins(6), dockLead);
    expect(checks(s)).toBe(0);
  });
  it('is checked on every other dock that counts', () => {
    const s = withBay();
    for (let i = 0; i < 8; i++) go(s, mins(6), dockOther);
    expect(s.recruit.counted).toBe(8);
    expect(checks(s)).toBe(4);
  });
  it('a quick relaunch is not another dock', () => {
    const s = withBay();
    for (let i = 0; i < 10; i++) go(s, mins(1), dockLead);
    expect(s.recruit.counted).toBe(2); // minute 1 and minute 6
    expect(checks(s)).toBe(1);
  });
  it('never at a dock with no faction; a full roster no longer stops anyone approaching (1.70.0: tests/lepus-roster.test.mjs)', () => {
    const s = withBay();
    for (let i = 0; i < 6; i++) go(s, mins(6), dockCarrier);
    expect(s.recruit.counted).toBe(0);
    for (let i = 0; i < R.INTEL.roster[0]; i++) addAgent(s);
    for (let i = 0; i < 6; i++) go(s, mins(6), dockOther);
    expect(checks(s)).toBe(3); // every other counted dock, whatever the roster holds
  });
  const rangeFor = (c, k) => {
    const [lo, hi] = k === R.SPECS[c.spec].skill ? R.CANDIDATE.own[c.quality] : k === 'piloting' ? R.CANDIDATE.piloting : R.CANDIDATE.other;
    return [k === 'piloting' ? Math.max(lo, R.CANDIDATE.piloting[0]) : lo, hi];
  };
  it('a candidate shows a specialization, five ranked skills and the hull that fits', () => {
    const s = withBay(3);
    let found = null;
    for (let i = 0; i < 200 && !found; i++) { go(s, mins(6), dockOther); found = s.candidate; }
    expect(found).not.toBeNull();
    expect(found.hull).toBe(R.SPECS[found.spec].hull);
    for (const k of R.SKILL_IDS) {
      const [lo, hi] = rangeFor(found, k);
      expect(found.skills[k]).toBeGreaterThanOrEqual(lo);
      expect(found.skills[k]).toBeLessThanOrEqual(hi);
    }
    const v = view(s).candidate;
    expect(v.skills).toHaveLength(5);
    expect(v.specName).toBe(R.SPECS[found.spec].name);
    go(s, mins(6), dockCarrier);
    expect(s.candidate).toBeNull(); // met at one dock, gone by the next
  });
  it('everyone can fly: no candidate starts under the second rank in Piloting', () => {
    let seen = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = withBay(seed);
      for (let i = 0; i < 60; i++) {
        go(s, mins(6), dockOther);
        if (!s.candidate) continue;
        seen += 1;
        expect(s.candidate.skills.piloting).toBeGreaterThanOrEqual(100);
        expect(rankOf(s.candidate.skills.piloting)).toBeGreaterThanOrEqual(1);
      }
    }
    expect(seen).toBeGreaterThan(20);
    expect(R.CANDIDATE.piloting[0]).toBe(100);
  });
  const candidate = { name: 'Fixture Recruit', spec: 'evasion_pilot', skills: { combat: 10, stealth: 20, tech: 30, piloting: 260, politics: 40 }, hull: 'adder' };
  it('accepting costs a coin; the recruit and their hull report ten minutes of play time later', () => {
    const s = withBay();
    s.candidate = { ...candidate };
    go(s, { type: 'acceptRecruit' });
    expect(s.coins).toBe(0);
    expect(s.agents).toHaveLength(1);
    expect(s.agents[0].status).toBe('reporting');
    expect(s.ships.map((x) => [x.hull, x.status])).toEqual([['adder', 'reporting']]);
    go(s, mins(9));
    expect(s.agents[0].status).toBe('reporting');
    go(s, mins(1));
    expect(s.agents[0].status).toBe('ready');
    expect(s.ships[0].status).toBe('ready');
    expect(step(s, { type: 'acceptRecruit' }).error).toMatch(/Nobody is waiting/);
  });
  it('passing is free; no coin, no recruit', () => {
    const s = withBay();
    s.candidate = { ...candidate };
    go(s, { type: 'passRecruit' });
    expect(s.coins).toBe(1);
    expect(s.agents).toHaveLength(0);
    const broke = withBay();
    broke.coins = 0;
    broke.candidate = { ...candidate };
    expect(step(broke, { type: 'acceptRecruit' }).error).toMatch(/costs 1 coin/);
  });
  it('with the hangar full, the recruit arrives without the hull', () => {
    const s = withBay();
    for (let i = 0; i < R.SHIPS.bayBerths; i++) addShip(s);
    s.candidate = { ...candidate };
    go(s, { type: 'acceptRecruit' });
    expect(s.ships).toHaveLength(R.SHIPS.bayBerths);
    expect(view(s).agents).toHaveLength(1);
  });
});

describe('teams', () => {
  it('everyone needs a seat, and someone takes the riskiest job', () => {
    const s = withBoard('heist', 'medium');
    const a = addAgent(s); const b = addAgent(s);
    const side = addShip(s, 'sidewinder'); const adder = addShip(s, 'adder');
    expect(preview(s, { assignments: [{ agentId: a, shipId: side }, { agentId: b, shipId: side }], riskiest: a }).problems.join(' ')).toMatch(/seats 1/);
    expect(preview(s, { assignments: [{ agentId: a, shipId: adder }, { agentId: b, shipId: adder }], riskiest: a }).ok).toBe(true);
    expect(preview(s, { assignments: [{ agentId: a, shipId: adder }], riskiest: null }).problems.join(' ')).toMatch(/riskiest job/);
    expect(preview(s, { assignments: [{ agentId: a, shipId: null }], riskiest: a }).problems.join(' ')).toMatch(/needs a ship/);
    expect(preview(s, { assignments: [], riskiest: null }).ok).toBe(false);
  });
  it('three agents at most, each of them ready, nobody twice', () => {
    const s = withBoard('heist', 'medium');
    const ids = [addAgent(s), addAgent(s), addAgent(s), addAgent(s)];
    const ships = [addShip(s, 'adder'), addShip(s, 'adder')];
    const four = ids.map((id, i) => ({ agentId: id, shipId: ships[i < 2 ? 0 : 1] }));
    expect(preview(s, { assignments: four, riskiest: ids[0] }).problems.join(' ')).toMatch(/3 agents at most/);
    const hurt = addAgent(s, 'spy', {}, 'injured');
    expect(preview(s, { assignments: [{ agentId: hurt, shipId: ships[0] }], riskiest: hurt }).problems.join(' ')).toMatch(/not ready/);
    expect(preview(s, { assignments: [{ agentId: ids[0], shipId: ships[0] }, { agentId: ids[0], shipId: ships[0] }], riskiest: ids[0] }).problems.join(' ')).toMatch(/picked twice/);
  });
});

describe('the job itself: the team against the job\'s level', () => {
  it('is measured by its best agent in each skill the job names', () => {
    const offer = { kind: 'heist', risk: 'medium', level: 3 }; // Stealth, then Tech; edge for a Lifter or an Infiltrator
    const thief = { spec: 'lifter', skills: { stealth: 300, tech: 0 } };  // at the job in Stealth
    const coder = { spec: 'spy', skills: { stealth: 0, tech: 400 } };     // a rank above it in Tech
    const side = { hull: 'sidewinder' };
    const o = teamOdds(S0, offer, [thief, coder], [side]);
    expect(o.parts).toEqual({ base: 0.65, main: 0, second: 0.02, team: 0.05, edge: 0.08, fit: 0, gear: 0, tier: 0, wing: 0, condition: 0, arms: 0, wants: 0 });
    expect(o.odds).toBeCloseTo(0.8, 5);
    // alone, the coder is three ranks short in the main skill
    expect(teamOdds(S0, offer, [coder], [side]).parts).toMatchObject({ main: -0.12, second: 0.02, team: 0, edge: 0 });
    // ranks above the job help; past the cap they stop counting
    expect(teamOdds(S0, { kind: 'onfoot_massacre', risk: 'high', level: 1 }, [{ spec: 'spy', skills: { combat: 800 } }], [side]).parts.main).toBe(0.24);
    expect(teamOdds(S0, { kind: 'onfoot_massacre', risk: 'high', level: 8 }, [{ spec: 'spy', skills: { combat: 0 } }], [side]).parts.main).toBe(-0.24);
  });
  it('a good pilot who is poor on foot does poorly on on-foot work of the same level', () => {
    const pilot = { spec: 'combat_pilot', skills: { piloting: 600, combat: 100, stealth: 0 } };
    const eagle = { hull: 'eagle' };
    expect(teamOdds(S0, { kind: 'ship_massacre', risk: 'medium', level: 6 }, [pilot], [eagle]).odds).toBe(0.85); // the right hull: 12 points (1.79.0)
    expect(teamOdds(S0, { kind: 'onfoot_massacre', risk: 'medium', level: 6 }, [pilot], [eagle]).odds).toBe(0.45);
    expect(teamOdds(S0, { kind: 'onfoot_assassination', risk: 'medium', level: 6 }, [pilot], [eagle]).odds).toBe(0.33);
  });
  it('someone out of reach of the job, on foot and at the stick, adds nothing; a pilot who can fly it does', () => {
    const offer = { kind: 'onfoot_massacre', risk: 'medium', level: 6 };
    const ace = { spec: 'marksman', skills: { combat: 600, piloting: 100 } };
    const tagAlong = { spec: 'spy', skills: { combat: 100, piloting: 100 } };
    const pilot = { spec: 'evasion_pilot', skills: { combat: 0, piloting: 600 } };
    const second = { spec: 'enforcer', skills: { combat: 400 } };
    const ships = [{ hull: 'adder' }];
    expect(teamOdds(S0, offer, [ace], ships).odds).toBe(0.65);
    expect(teamOdds(S0, offer, [ace, tagAlong], ships)).toMatchObject({ odds: 0.65, parts: { team: 0 } });
    expect(teamOdds(S0, offer, [ace, pilot], ships)).toMatchObject({ odds: 0.7, parts: { team: 0.05 } });
    expect(teamOdds(S0, offer, [ace, second], ships)).toMatchObject({ odds: 0.78, parts: { team: 0.05, edge: 0.08 } });
    // at the bottom of the ladder everyone is within reach
    expect(teamOdds(S0, { ...offer, level: 2 }, [tagAlong, tagAlong], ships).parts.team).toBe(0.05);
  });
  it('the hull the job wants adds to the odds; a general hull is never wrong; only the opposite kind costs', () => {
    const offer = { kind: 'smuggling', risk: 'low', level: 0 };
    const pilot = { spec: 'marksman', skills: { piloting: 0, stealth: 0 } };
    expect(teamOdds(S0, offer, [pilot], [{ hull: 'adder' }])).toMatchObject({ fit: 'good', odds: 0.9 });           // 80 + 12, at the ceiling
    expect(teamOdds(S0, offer, [pilot], [{ hull: 'sidewinder' }])).toMatchObject({ fit: 'neutral', odds: 0.8 });   // 1.79.0: was the wrong hull
    expect(teamOdds(S0, offer, [pilot], [{ hull: 'eagle' }])).toMatchObject({ fit: 'poor', odds: 0.7 });
    expect(teamOdds(S0, { kind: 'heist', risk: 'low', level: 0 }, [pilot], [{ hull: 'eagle' }]).fit).toBe('neutral');
  });
  it('the best chance any team gets is 90%, and the worst 5%', () => {
    expect(R.ODDS.ceiling).toBe(0.9);
    const ace = { spec: 'combat_pilot', skills: { piloting: 800 } };
    expect(teamOdds(S0, { kind: 'ship_massacre', risk: 'low', level: 4 }, [ace, ace, ace], [{ hull: 'eagle' }]).odds).toBe(0.9);
    const lost = { spec: 'advocate', skills: { piloting: 0 } };
    expect(teamOdds(S0, { kind: 'ship_massacre', risk: 'high', level: 8 }, [lost], [{ hull: 'adder' }]).odds).toBe(0.11); // the opposite kind of hull
    expect(teamOdds(S0, { kind: 'smuggling', risk: 'high', level: 8 }, [lost], [{ hull: 'eagle' }]).odds).toBe(R.ODDS.floor); // the opposite kind, far under the job
  });
  it('a well-chosen team at the job\'s level reaches the 90% on low risk', () => {
    const fighters = [{ spec: 'enforcer', skills: { combat: 500 } }, { spec: 'marksman', skills: { combat: 500 } }, { spec: 'marksman', skills: { combat: 400 } }];
    const at = (risk) => teamOdds(S0, { kind: 'onfoot_massacre', risk, level: 5 }, fighters, [{ hull: 'adder' }, { hull: 'adder' }]).odds;
    expect(at('low')).toBe(0.9);
    expect(at('medium')).toBe(0.83);
    expect(at('high')).toBe(0.63);
  });
});

describe('getting in and getting out: the pilot and the hull', () => {
  const quiet = { kind: 'heist', risk: 'medium', level: 3 };
  const loud = { kind: 'onfoot_massacre', risk: 'medium', level: 3 };
  const evader = { spec: 'evasion_pilot', skills: { piloting: 300 } };
  const fighter = { spec: 'combat_pilot', skills: { piloting: 300 } };
  it('a quiet approach wants an Evasion pilot and a smuggler hull; a loud one a Combat pilot and a battle hull', () => {
    expect(transitOdds(S0, quiet, [evader], [{ hull: 'adder' }])).toMatchObject({ odds: 0.9, fit: 'good', parts: { base: 0.75, pilot: 0, edge: 0.15, fit: 0.12 } });
    expect(transitOdds(S0, quiet, [fighter], [{ hull: 'adder' }]).parts.edge).toBe(0);
    expect(transitOdds(S0, loud, [fighter], [{ hull: 'eagle' }])).toMatchObject({ odds: 0.9, fit: 'good' });
    expect(transitOdds(S0, loud, [evader], [{ hull: 'eagle' }]).parts.edge).toBe(0);
  });
  it('a general hull is neutral either way, and the opposite kind costs', () => {
    expect(transitOdds(S0, quiet, [evader], [{ hull: 'sidewinder' }])).toMatchObject({ odds: 0.9, fit: 'neutral' });
    expect(transitOdds(S0, quiet, [evader], [{ hull: 'eagle' }])).toMatchObject({ odds: 0.8, fit: 'poor' });
    expect(transitOdds(S0, loud, [fighter], [{ hull: 'adder' }])).toMatchObject({ odds: 0.8, fit: 'poor' });
    expect(transitOdds(S0, quiet, [evader], [{ hull: 'eagle' }, { hull: 'adder' }]).fit).toBe('good');
  });
  it('the team\'s best pilot is measured against the job\'s level', () => {
    const rookie = { spec: 'spy', skills: { piloting: 100 } };
    // 7 points a rank (1.77.0: it was 4)
    expect(transitOdds(S0, quiet, [rookie], [{ hull: 'sidewinder' }]).parts.pilot).toBe(-0.14);
    expect(transitOdds(S0, quiet, [rookie, evader], [{ hull: 'sidewinder' }]).parts.pilot).toBe(0);
    expect(transitOdds(S0, { ...quiet, level: 1 }, [evader], [{ hull: 'sidewinder' }]).parts.pilot).toBe(0.14);
    expect(transitOdds(S0, { ...quiet, risk: 'low' }, [evader], [{ hull: 'sidewinder' }]).parts.base).toBe(0.85);
    expect(transitOdds(S0, { ...quiet, risk: 'high' }, [evader], [{ hull: 'sidewinder' }]).parts.base).toBe(0.65);
  });
});

describe('the whole mission\'s odds', () => {
  it('the chance to succeed counts a team that is seen going in and presses on', () => {
    const team = [{ spec: 'lifter', skills: { stealth: 250, piloting: 150 } }, { spec: 'spy', skills: { tech: 250, piloting: 150 } }];
    const o = missionOdds(S0, { kind: 'heist', risk: 'medium', level: 2 }, team, [{ hull: 'adder' }]);
    expect(o.in.odds).toBe(0.8); // a rank under the job in Piloting: 7 points off (1.77.0); the right hull 12 on (1.79.0)
    expect(o.job.odds).toBe(0.78);
    expect(o.win).toBe(0.75);    // 0.8 × 0.78 + 0.2 × 0.63
    expect(o.clean).toBe(0.755);
    const seenJob = chance(o.job.raw + R.CASCADE.seenJob);
    expect(o.win).toBeCloseTo(o.in.odds * o.job.odds + (1 - o.in.odds) * seenJob, 3);
    expect(o.win).toBeLessThanOrEqual(R.ODDS.ceiling);
  });
  it('a specialist flown by a pilot at the job\'s level succeeds about three times in four across the board\'s mix of risks', () => {
    const team = [{ spec: 'enforcer', skills: { combat: 400, piloting: 100 } }, { spec: 'evasion_pilot', skills: { piloting: 400 } }];
    const ships = [{ hull: 'sidewinder' }, { hull: 'sidewinder' }];
    const mean = R.RISKS.reduce((n, risk) => n + R.RISK_WEIGHT[risk] * missionOdds(S0, { kind: 'onfoot_massacre', risk, level: 4 }, team, ships).win, 0);
    expect(mean).toBeGreaterThan(0.72);
    expect(mean).toBeLessThan(0.8);
  });
  it('the board\'s preview gives the two headline figures and each phase', () => {
    const s = withBoard('heist', 'medium', 2);
    const a = addAgent(s, 'lifter', { stealth: 250, piloting: 150 }); const ship = addShip(s, 'adder');
    const p = preview(s, { assignments: [{ agentId: a, shipId: ship }], riskiest: a }, { debug: true }); // the true figures: the debug view's
    expect(p).toMatchObject({ ok: true, phases: { in: { odds: 0.8, fit: 'good' }, job: { odds: 0.69 }, out: { odds: 0.8 } } });
    expect(p.odds).toBe(r3(0.8 * 0.69 + 0.2 * 0.54));
    expect(p.clean).toBeGreaterThan(0);
    expect(preview(s, { assignments: [], riskiest: null })).toMatchObject({ ok: false, odds: null, phases: null });
  });
});

describe('the board', () => {
  const pilotCrew = (seed) => { const s = withBay(seed); addAgent(s, 'combat_pilot', { piloting: 650 }); addShip(s, 'eagle'); return s; };
  it('offers three different missions, one of them always in a ready agent\'s trade', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = go(pilotCrew(seed), mins(6), dockLead);
      const kinds = s.board.offers.map((o) => o.kind);
      expect(kinds).toHaveLength(R.INTEL.offers[0]);
      expect(new Set(kinds).size).toBe(R.INTEL.offers[0]);
      expect(R.MISSIONS[kinds[0]].main).toBe('piloting'); // a flying crew is never offered on-foot work alone
      for (const k of kinds) expect(R.MISSIONS[k].special).toBeFalsy();
    }
    expect(R.INTEL.offers[0]).toBe(3);
    expect(view(go(pilotCrew(1), mins(6), dockLead)).board.offers).toHaveLength(3);
  });
  it('stays until a team is sent or it is passed on: docking again draws nothing new', () => {
    const s = go(pilotCrew(4), mins(6), dockLead);
    const first = JSON.stringify(s.board);
    go(s, mins(10), dockOther, mins(10), dockLead);
    expect(JSON.stringify(s.board)).toBe(first);
    expect(view(go(structuredClone(s), mins(1), dockOther)).board).toMatchObject({ offers: [], reason: expect.stringMatching(/Dock at Bay 42a/) });
    go(s, { type: 'passMission' });
    expect(s.board).toBeNull();
    go(s, mins(6), dockLead);
    expect(s.board).not.toBeNull();
    expect(JSON.stringify(s.board)).not.toBe(first);
  });
  it('a team is sent on the mission that was chosen, and the rest of the board waits until the commander leaves', () => {
    const s = go(pilotCrew(9), mins(6), dockLead);
    const [agent] = s.agents; const [ship] = s.ships;
    const team = { offer: 2, assignments: [{ agentId: agent.id, shipId: ship.id }], riskiest: agent.id };
    const kind = s.board.offers[2].kind;
    expect(preview(s, team).ok).toBe(true);
    expect(preview(s, { ...team, offer: 7 }).problems.join(' ')).toMatch(/not on the board/);
    go(s, { type: 'sendTeam', ...team });
    expect(s.missions[0].kind).toBe(kind);
    // Sending teams is one action however many go (1.83.0): the rest stays up while the commander is here.
    expect(s.board.offers.map((o) => o.kind)).not.toContain(kind);
    expect(s.board.offers).toHaveLength(2);
    go(s, { type: 'undock' });
    expect(s.board).toBeNull();
  });
  it('sets each mission\'s level by the best rank a ready agent holds in the job\'s own skill (1.83.0)', () => {
    const shifts = new Set(); const mains = new Set();
    for (let seed = 1; seed <= 40; seed++) {
      const s = pilotCrew(seed);
      for (let i = 0; i < 3; i++) {
        go(s, mins(6), dockLead);
        for (const o of s.board.offers) {
          const shift = o.level - skillLevel(s, R.MISSIONS[o.kind].main);
          if (o.level > 0 && o.level < R.TOP_RANK) shifts.add(shift);   // off the ends of the ladder, unclamped
          expect(Math.abs(shift)).toBeLessThanOrEqual(3);
          mains.add(R.MISSIONS[o.kind].main);
        }
        go(s, { type: 'passMission' });
      }
    }
    expect([...shifts].sort((a, b) => a - b)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    expect(mains.size).toBeGreaterThan(2);
    const s = withBay();
    addAgent(s, 'spy', { tech: 250 });
    go(s, mins(6), dockLead);
    const o = s.board.offers[0];
    expect(view(s).board.offers[0]).toMatchObject({ level: o.level, levelName: R.SKILLS[R.MISSIONS[o.kind].main].ranks[o.level] });
  });
  it('goes by who is ready, and by the whole roster when nobody is', () => {
    const s = withBay();
    addAgent(s, 'spy', { tech: 250 });
    const ace = addAgent(s, 'marksman', { combat: 720 }, 'injured');
    expect(rosterLevel(s)).toBe(2);
    s.agents[0].status = 'out';
    expect(rosterLevel(s)).toBe(7);
    s.agents.find((x) => x.id === ace).status = 'ready';
    expect(rosterLevel(s)).toBe(7);
    expect(rosterLevel(withBay())).toBe(0);
  });
  it('stays on the ladder at both ends', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const low = withBay(seed); addAgent(low, 'spy', {}); go(low, mins(6), dockLead);
      for (const o of low.board.offers) expect(o.level).toBeGreaterThanOrEqual(0);
      const top = withBay(seed); addAgent(top, 'spy', { tech: 800 }); go(top, mins(6), dockLead);
      for (const o of top.board.offers) expect(o.level).toBeLessThanOrEqual(R.TOP_RANK);
    }
  });
});

describe('skill ceilings', () => {
  /** Candidates as the dice make them, gathered over a few runs. */
  const candidates = (n = 40) => {
    const out = [];
    for (let seed = 1; seed <= 16 && out.length < n; seed++) {
      const s = withBay(seed);
      for (let i = 0; i < 60 && out.length < n; i++) { go(s, mins(6), dockOther); if (s.candidate) out.push(structuredClone(s.candidate)); }
    }
    return out;
  };
  const rangeOf = (c, k) => (k === R.SPECS[c.spec].skill ? R.CANDIDATE.ownCeiling[c.quality] : k === 'piloting' ? R.CANDIDATE.pilotingCeiling : R.CANDIDATE.otherCeiling[c.quality]);
  it('every candidate is rolled a ceiling in each skill, by their hidden quality: a natural far above a washout', () => {
    const all = candidates();
    expect(all.length).toBeGreaterThan(20);
    for (const c of all) {
      for (const k of R.SKILL_IDS) {
        const [lo, hi] = rangeOf(c, k);
        const over = c.potential[k] - rankOf(c.skills[k]);
        expect(c.potential[k]).toBeLessThanOrEqual(R.TOP_RANK);
        expect(over).toBeGreaterThanOrEqual(c.potential[k] === R.TOP_RANK ? 0 : lo);
        expect(over).toBeLessThanOrEqual(hi);
      }
    }
    expect(R.CANDIDATE.ownCeiling.natural[0]).toBeGreaterThan(R.CANDIDATE.ownCeiling.washout[1]);
  });
  it('recruits who start alike can top out ranks apart', () => {
    const over = candidates(60).map((c) => c.potential[R.SPECS[c.spec].skill] - rankOf(c.skills[R.SPECS[c.spec].skill]));
    expect(new Set(over).size).toBeGreaterThanOrEqual(3);
  });
  it('a skill stops at its ceiling, and the bar then reads full', () => {
    const s = withBoard('onfoot_massacre', 'medium', 3);
    const a = addAgent(s, 'enforcer', { combat: 360, piloting: 180 }, 'ready', { combat: 3, stealth: 0, tech: 0, piloting: 1, politics: 0 });
    const ship = addShip(s, 'sidewinder');
    go(s, { type: 'sendTeam', assignments: [{ agentId: a, shipId: ship }], riskiest: a });
    const x = playOut({ s, m: s.missions[0] });
    go(s, mins(6), dockLead);
    x.m.result = { ...SEALED, day: s.clock.day };
    go(s, { type: 'collect', missionId: x.m.id });
    expect(s.agents[0].skills.combat).toBe(399);   // 360 + 54 would be 414: stopped at the top of the fourth rank
    expect(s.agents[0].skills.piloting).toBe(199); // and Piloting at the top of the second
    expect(x.m.debrief.lines.join(' ')).not.toMatch(/is now/);
    expect(x.m.debrief.lines.join(' ')).toMatch(/has peaked as an enforcer\. Combat stops at Soldier/);
    expect(skillCap(s.agents[0], 'combat')).toBe(399);
    expect(skillCap({ potential: { combat: 10 } }, 'combat')).toBe(1000);
    expect(skillCap({ potential: null }, 'combat')).toBe(1000);
    expect(view(s).agents[0].skills.find((k) => k.id === 'combat')).toMatchObject({ rankName: 'Soldier', progress: 100 });
  });
  it('ceilings are never shown outside a simulation\'s debug view', () => {
    const s = withBay(3);
    for (let i = 0; i < 200 && !s.candidate; i++) go(s, mins(6), dockOther);
    s.coins = 5;
    expect(view(s).candidate.ceilings).toBeNull();
    expect(view(s, { debug: true }).candidate.ceilings).toHaveLength(5);
    go(s, { type: 'acceptRecruit' });
    expect(s.agents[0].potential).toBeTruthy();
    expect(view(s).agents[0].ceilings).toBeNull();
    expect(JSON.stringify(view(s))).not.toContain('"potential"');
    expect(view(s, { debug: true }).agents[0].ceilings).toHaveLength(5);
    expect(view({ ...s, mode: 'real' }, { debug: true }).agents[0].ceilings).toBeNull();
  });
  it('agents stay the specialists they were recruited as, however long the run', () => {
    let own = 0; let other = 0; let n = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = run(seed);
      fastForward(s, { docks: 400, onFootEvery: 5, tickEvery: 20 });
      for (const a of s.agents) {
        const mine = R.SPECS[a.spec].skill;
        own += rankOf(a.skills[mine]);
        other += R.SKILL_IDS.filter((k) => k !== mine && k !== 'piloting').reduce((sum, k) => sum + rankOf(a.skills[k]), 0) / R.SKILL_IDS.filter((k) => k !== mine && k !== 'piloting').length;
        n += 1;
        for (const k of R.SKILL_IDS) expect(a.skills[k]).toBeLessThanOrEqual(skillCap(a, k));
      }
    }
    expect(own / n).toBeGreaterThan(other / n + 2.5);
  });
});

describe('a mission runs in three phases on play time', () => {
  it('sending uses the dock\'s action, takes the team and the ship out, and starts them on the way in', () => {
    const { s, m } = sent();
    expect(m).toMatchObject({ status: 'out', risk: 'medium', level: 2, approach: 'quiet', phase: 'in', phaseEndsAt: 300, pending: null });
    expect(m.chance).toEqual({ in: 0.8, job: 0.78, out: 0.8 });
    expect(m.odds).toBe(0.75);
    expect(m.clean).toBe(0.755);
    expect(s.agents.map((x) => x.status)).toEqual(['out', 'out']);
    expect(s.ships[0].status).toBe('out');
    expect(s.bay.actionsLeft).toBe(0);
    expect(view(s).missions[0]).toMatchObject({ status: 'out', phase: 'in', remainingSeconds: 300, question: null, track: { in: null, job: null, out: null } });
    expect(view(s).questions).toBe(0);
  });
  it('a quarter of the time getting in, half on the job, a quarter getting out', () => {
    const walk = (seed) => {
      const x = sent({ seed });
      x.snap = [5, 10, 5].map((t) => { go(x.s, mins(t)); return { pending: !!x.m.pending, phase: x.m.phase, status: x.m.status, track: { ...x.m.track }, ends: x.m.phaseEndsAt }; });
      return x;
    };
    const x = firstSeed(walk, (r) => r.snap.every((p) => !p.pending) && r.snap[1].track.job === 'won' && r.snap[2].status === 'back');
    expect(x.snap[0]).toMatchObject({ phase: 'job', status: 'out', track: { in: 'clean', job: null }, ends: 900 });
    expect(x.snap[1]).toMatchObject({ phase: 'out', status: 'out', track: { job: 'won', out: null }, ends: 1200 });
    expect(x.snap[2]).toMatchObject({ phase: 'done', status: 'back', track: { in: 'clean', job: 'won', out: 'clean' } });
    expect(x.m.result).toMatchObject({ success: true, aborted: false, injured: [], shipsLost: [], dead: null });
    // one long step runs the same phases in the same order
    const again = sent({ seed: x.s.rng.seed });
    go(again.s, mins(60));
    const plain = (r) => ({ ...r, heat: Object.values(r.heat) });
    expect(plain(again.m.result)).toEqual(plain(x.m.result));
    const unnamed = (lines) => lines.map((l) => l.replace(/Agent a\d+/g, 'Agent')); // the fixture's names differ run to run
    expect(unnamed(again.m.beats)).toEqual(unnamed(x.m.beats));
  });
  it('the page is shown each phase\'s result as it happens, and the accounting only at the debrief', () => {
    const x = playOut(sent());
    const plain = view(x.s);
    expect(plain.missions[0].status).toBe('back');
    expect(plain.missions[0].track.in).not.toBeNull();
    expect(plain.missions[0].sealed).toBeUndefined();
    expect(plain.missions[0].debrief).toBeUndefined();
    expect(plain.agents.map((a) => a.status)).toEqual(['debrief', 'debrief']);
    expect(plain.ships[0].status).toBe('debrief');
    expect(plain.debug).toBeNull();
    expect(JSON.stringify(plain)).not.toContain('"injured"');
    const open = view(x.s, { debug: true });
    expect(typeof open.missions[0].sealed.success).toBe('boolean');
    expect(open.debug.log.length).toBeGreaterThan(0);
    const real = view({ ...x.s, mode: 'real' }, { debug: true });
    expect(real.debug).toBeNull();
    expect(real.missions[0].sealed).toBeUndefined();
  });
  it('the debrief is collected at the bay, and only there', () => {
    const x = playOut(sent());
    go(x.s, dockOther);
    expect(step(x.s, { type: 'collect', missionId: x.m.id }).error).toMatch(/collected at Bay 42a/);
    go(x.s, mins(6), dockLead, { type: 'collect', missionId: x.m.id });
    expect(x.m.status).toBe('collected');
    expect(view(x.s).missions[0].debrief.lines.length).toBeGreaterThan(0);
    expect(step(x.s, { type: 'collect', missionId: x.m.id }).error).toMatch(/not waiting/);
  });
});

describe('a team that is seen going in asks what to do, and holds', () => {
  it('waits for the answer however long it takes', () => {
    const x = asking('seen');
    expect(x.m).toMatchObject({ phase: 'in', track: { in: 'seen', job: null } });
    const askedAt = x.m.pending.at;
    go(x.s, mins(120));
    expect(x.m.status).toBe('out');
    expect(x.m.pending.key).toBe('seen');
    expect(x.m.track.job).toBeNull();
    const q = view(x.s).missions[0];
    expect(q.remainingSeconds).toBeNull();
    expect(q.question).toMatchObject({ key: 'seen', title: 'Seen going in', heldSeconds: x.s.clock.playSeconds - askedAt });
    expect(q.question.choices.map((c) => c.id)).toEqual(['press', 'adapt', 'abort']);
    expect(q.question.choices[1]).toMatchObject({ call: 'maybe', label: 'Go in loud instead' }); // the master's word on it, never the figure
    expect(q.question.choices[1]).not.toHaveProperty('chance');
    expect(view(x.s, { debug: true }).missions[0].question.choices[1].truth).toBe(0.57); // Combat two ranks under the job
    expect(q.question.choices[2]).toMatchObject({ coins: 3, canAfford: false });
    expect(view(x.s).questions).toBe(1);
    expect(step(x.s, { type: 'decide', missionId: x.m.id, choice: 'nope' }).error).toMatch(/not one of the choices/);
    expect(step(x.s, { type: 'decide', missionId: 'm404', choice: 'press' }).error).toMatch(/not waiting on an answer/);
  });
  it('pressing on makes the job and the way out harder, and the job starts from the answer', () => {
    const x = asking('seen');
    go(x.s, mins(30));
    answer(x, 'press');
    expect(x.m.mods).toMatchObject({ job: -0.15, out: -0.1, harm: 1 });
    expect(x.m).toMatchObject({ phase: 'job', pending: null, phaseEndsAt: x.s.clock.playSeconds + 600 });
    expect(x.m.beats).toContain('You had them press on.');
    expect(x.s.stats.questions).toBe(1);
  });
  it('changing the approach is a gamble on another skill', () => {
    const tried = (seed) => { const x = walkTo(sent({ seed }), 'seen'); if (x.m.pending && x.m.pending.key === 'seen') answer(x, 'adapt'); return x; };
    const worked = firstSeed(tried, (x) => x.m.beats.some((b) => /it worked/.test(b)));
    expect(worked.m.mods).toMatchObject({ job: 0, out: -0.1, harm: 1 });
    expect(worked.m.phase).toBe('job');
    const worse = firstSeed(tried, (x) => x.m.beats.some((b) => /made things worse/.test(b)));
    expect(worse.m.mods).toMatchObject({ job: -0.25, out: -0.15, harm: 1.5 });
    const loudJob = asking('seen', { kind: 'onfoot_massacre' });
    expect(view(loudJob.s).missions[0].question.choices[1].label).toBe('Find a quieter way in');
  });
  it('pulling them out costs three coins, drops the job and brings them straight home', () => {
    const x = asking('seen');
    expect(step(x.s, { type: 'decide', missionId: x.m.id, choice: 'abort' }).error).toMatch(/costs 3 coins/);
    expect(x.m.pending.key).toBe('seen');
    x.s.coins = 5;
    expect(view(x.s).missions[0].question.choices[2].canAfford).toBe(true);
    answer(x, 'abort');
    expect(x.s.coins).toBe(2);
    expect(x.s.ledger[x.s.ledger.length - 1]).toMatchObject({ delta: -3 });
    expect(x.m).toMatchObject({ status: 'back', aborted: true, track: { in: 'seen', job: 'dropped' } });
    expect(x.m.result).toMatchObject({ aborted: true, success: false, dead: null, coins: 0 });
    go(x.s, mins(6), dockLead, { type: 'collect', missionId: x.m.id });
    expect(x.s.stats).toMatchObject({ pulledOut: 1, successes: 0, failures: 0 });
    expect(view(x.s).missions[0].debrief).toMatchObject({ aborted: true, success: false });
    // they still learn from having gone: 12 for taking part × 1.5 for the risk × 1.5 for the riskiest job
    expect(x.s.agents.find((a) => a.id === x.a).skills.stealth).toBe(277);
  });
});

describe('the other questions', () => {
  it('a clean entry can turn up an opening: more pay and learning for a harder job', () => {
    const x = asking('opening');
    expect(x.m.track.in).toBe('clean');
    expect(view(x.s).missions[0].question.choices.map((c) => c.id)).toEqual(['stick', 'more']);
    answer(x, 'more');
    expect(x.m.mods).toMatchObject({ job: -0.1, pay: 2, learn: 1.5 });
    expect(x.m.phase).toBe('job');
    const y = asking('opening');
    answer(y, 'stick');
    expect(y.m.mods).toMatchObject({ job: 0, pay: 1, learn: 1 });
  });
  it('a job going wrong can be cut short or pushed through', () => {
    const x = asking('wrong');
    expect(x.m.track.job).toBeNull();
    const before = { ...x.m.mods };
    const q = view(x.s, { debug: true }).missions[0].question;
    expect(q.choices.map((c) => c.id)).toEqual(['cut', 'push']);
    expect(q.choices[1].truth).toBe(r3(chance(x.m.raw.job + before.job + R.EVENTS.push.job)));
    answer(x, 'cut');
    expect(x.m.track.job).toBe('failed');
    expect(x.m.mods.out).toBeCloseTo(before.out - 0.1, 5);
    expect(x.m.phase).toBe('out');
    const pushed = (seed) => { const y = walkTo(sent({ seed }), 'wrong'); if (y.m.pending && y.m.pending.key === 'wrong') { y.was = { ...y.m.mods }; answer(y, 'push'); } return y; };
    const held = firstSeed(pushed, (y) => y.was && y.m.track.job === 'won');
    expect(held.m.mods).toMatchObject({ out: held.was.out, harm: held.was.harm });
    const broke = firstSeed(pushed, (y) => y.was && y.m.track.job === 'failed');
    expect(broke.m.mods.out).toBeCloseTo(broke.was.out - 0.2, 5);
    expect(broke.m.mods.harm).toBeCloseTo(broke.was.harm * 1.5, 5);
  });
  it('a hot way out can be run, waited out or bought', () => {
    const run1 = asking('hot');
    expect(view(run1.s).missions[0].question.choices.map((c) => c.id)).toEqual(['run', 'low', 'buy']);
    answer(run1, 'run');
    expect(run1.m).toMatchObject({ status: 'back', track: { out: 'hot' } });

    const low = asking('hot');
    const harm = low.m.mods.harm;
    answer(low, 'low');
    // lying low takes the mission's whole play time again (1.76.0: it was half)
    expect(low.m).toMatchObject({ status: 'out', phase: 'low', track: { out: 'low' }, phaseEndsAt: low.s.clock.playSeconds + 1200 });
    expect(low.m.mods.harm).toBeCloseTo(harm * 0.5, 5);
    expect(view(low.s).missions[0]).toMatchObject({ phase: 'low', remainingSeconds: 1200 });
    go(low.s, mins(20));
    expect(low.m).toMatchObject({ status: 'back', track: { out: 'cooled' } });

    const buy = asking('hot');
    expect(step(buy.s, { type: 'decide', missionId: buy.m.id, choice: 'buy' }).error).toMatch(/costs 2 coins/);
    buy.s.coins = 4;
    answer(buy, 'buy');
    expect(buy.s.coins).toBe(2);
    expect(buy.m).toMatchObject({ status: 'back', track: { out: 'bought' } });
    expect(buy.m.result).toMatchObject({ injured: [], shipsLost: [], dead: null });
  });
});

describe('what the dice may do', () => {
  /** The standing team sent `seeds` times and played home. */
  const outcomes = (opts, answers = PLAIN, seeds = 300, coins = 0) => {
    const all = [];
    for (let seed = 1; seed <= seeds; seed++) { const x = sent({ seed, ...opts }); x.s.coins = coins; all.push(playOut(x, answers)); }
    return all;
  };
  it('nobody is hurt and nothing is lost unless the way out goes wrong', () => {
    let harmed = 0;
    for (const x of outcomes({ risk: 'high' })) {
      const r = x.m.result;
      if (x.m.track.out === 'clean') expect([r.injured.length, r.shipsLost.length, r.dead]).toEqual([0, 0, null]);
      else if (r.injured.length || r.shipsLost.length || r.dead) harmed += 1;
    }
    expect(harmed).toBeGreaterThan(0);
  });
  it('outside high-risk work nobody dies unless the team went in well against the odds', () => {
    for (const x of outcomes({ risk: 'low' })) expect(x.m.result.dead).toBeNull();
    for (const x of outcomes({ risk: 'medium' })) expect(x.m.result.dead).toBeNull();
    let deaths = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = withBoard('smuggling', 'low', 8, seed);
      const a = addAgent(s, 'advocate'); const ship = addShip(s, 'eagle');
      go(s, { type: 'sendTeam', assignments: [{ agentId: a, shipId: ship }], riskiest: a });
      const x = playOut({ s, m: s.missions[0] });
      expect(x.m.odds).toBeLessThan(R.HARM.againstOddsBelow);
      if (x.m.result.dead) deaths += 1;
    }
    expect(deaths).toBeGreaterThan(0);
  });
  it('high-risk work can kill, one agent at most, and not always the one on the riskiest job', () => {
    let deaths = 0; let others = 0;
    for (const x of outcomes({ risk: 'high' }, PLAIN, 900)) {
      const r = x.m.result;
      if (!r.dead) continue;
      deaths += 1;
      if (r.dead !== x.a) others += 1;
      expect([x.a, x.b]).toContain(r.dead);
      expect(r.injured).not.toContain(r.dead);
      expect(x.m.track.out).not.toBe('clean');
    }
    expect(deaths).toBeGreaterThan(0);
    expect(deaths).toBeLessThan(450);
    expect(others).toBeGreaterThan(0);
  });
  it('everyone aboard a destroyed ship comes back hurt', () => {
    let seen = 0;
    for (const x of outcomes({ risk: 'high' }, PLAIN, 600)) {
      const r = x.m.result;
      if (!r.shipsLost.includes(x.ship)) continue;
      seen += 1;
      for (const id of [x.a, x.b]) expect(r.dead === id || r.injured.includes(id)).toBe(true);
    }
    expect(seen).toBeGreaterThan(0);
  });
  it('only a won job can pay coins', () => {
    for (const x of outcomes({ risk: 'high' })) {
      const r = x.m.result;
      if (!r.success) expect(r.coins).toBe(0);
      else expect([0, R.COINS.agentHighRisk]).toContain(r.coins);
      expect(r.success).toBe(x.m.track.job === 'won');
    }
  });
  it('a team that is pulled out never wins, never pays and never loses anyone', () => {
    let pulled = 0;
    for (const x of outcomes({ risk: 'high' }, { ...PLAIN, seen: 'abort' }, 300, 99)) {
      if (!x.m.result.aborted) continue;
      pulled += 1;
      expect(x.m.result).toMatchObject({ success: false, coins: 0, dead: null });
      expect(x.s.coins).toBe(99 - R.COINS.pullOut);
    }
    expect(pulled).toBeGreaterThan(0);
  });
  it('the higher the job, the likelier a win pays', () => {
    const payChance = (level) => {
      for (let seed = 1; seed <= 200; seed++) {
        const x = playOut(sent({ seed, level }));
        const pays = x.s.log.find((e) => e.what.includes('pays'));
        if (pays) return pays.chance;
      }
      return null;
    };
    expect(payChance(0)).toBe(0.01);
    expect(payChance(2)).toBe(0.02);
    expect(payChance(4)).toBe(0.05);
    expect(R.COINS.agentChance).toHaveLength(R.TOP_RANK + 1); // one for each level a job can have
  });
});

describe('what a debrief does', () => {
  /** The standing team, home and docked at the bay, with a result of the test's choosing sealed on the mission. */
  const home = (over = () => ({}), opts) => {
    const x = playOut(sent(opts));
    go(x.s, mins(6), dockLead);
    x.m.result = { ...SEALED, day: x.s.clock.day, ...over(x) };
    x.m.result.failed = !x.m.result.success && !x.m.result.aborted;
    return x;
  };
  const collect = (x) => go(x.s, { type: 'collect', missionId: x.m.id });
  it('a win pays its coins and grows the skills the job used, most for the riskiest job', () => {
    const x = home(() => ({ coins: 3 }));
    const coins = x.s.coins;
    collect(x);
    expect(x.s.coins).toBe(coins + 3);
    expect(x.s.stats.coinsFromAgents).toBe(3);
    expect(x.m.debrief.lines.join(' ')).toMatch(/paid 3 coins/);
    // medium risk, won: (12 + 12) × 1.5 = 36 in the main skill, × 1.5 again on the riskiest job
    expect(x.s.agents[0].skills.stealth).toBe(250 + 54);
    // two ranks under the job in Stealth, the second agent learns half as much again from it
    expect(x.s.agents[1].skills.stealth).toBe(54);
    expect(x.s.agents[1].skills.tech).toBe(250 + 18);
    expect(x.m.debrief.lines.join(' ')).toMatch(/is now Surveyor in Stealth/);
    expect(x.s.agents.map((a) => a.status)).toEqual(['ready', 'ready']);
    expect(x.s.agents[0].record).toMatchObject({ missions: 1, successes: 1, riskiest: 1 });
    expect(x.s.ships[0].record.missions).toBe(1);
    expect(view(x.s).ships[0].flownMostBy.times).toBe(1);
  });
  it('every job teaches everyone on it a little Piloting', () => {
    const x = home();
    collect(x);
    // the second skill's rate: (6 + 6) × 1.5 = 18, × 1.25 for a job a rank over their Piloting, × 1.5 on the riskiest job
    expect(x.s.agents[0].skills.piloting).toBe(150 + 34);
    expect(x.s.agents[1].skills.piloting).toBe(150 + 23);
  });
  it('a loss still teaches, less', () => {
    const x = home(() => ({ success: false }));
    collect(x);
    expect(x.s.agents[1].skills.stealth).toBe(27); // 12 × 1.5 for taking part, × 1.5 for a job two ranks over them; nothing for the result
    expect(x.s.stats.failures).toBe(1);
  });
  it('a tag-along adds nothing to the odds and learns the most', () => {
    const s = withBoard('onfoot_massacre', 'medium', 6);
    const ace = addAgent(s, 'marksman', { combat: 600, piloting: 100 });
    const rookie = addAgent(s, 'spy', { combat: 100, piloting: 100 });
    const ship = addShip(s, 'adder');
    const team = { assignments: [{ agentId: ace, shipId: ship }, { agentId: rookie, shipId: ship }], riskiest: ace };
    expect(preview(s, team, { debug: true }).phases.job).toMatchObject({ odds: 0.65, parts: { team: 0 } });
    go(s, { type: 'sendTeam', ...team });
    const x = playOut({ s, m: s.missions[0] });
    go(s, mins(6), dockLead);
    x.m.result = { ...SEALED, day: s.clock.day };
    collect(x);
    expect(s.agents.find((a) => a.id === ace).skills.combat).toBe(600 + 54);     // at the job: 36 × 1.5 for the riskiest job
    expect(s.agents.find((a) => a.id === rookie).skills.combat).toBe(100 + 72);  // five ranks under it: 36 × 2, the most a job teaches
  });
  it('a job far below an agent teaches them little', () => {
    const s = withBoard('onfoot_massacre', 'low', 0);
    const vet = addAgent(s, 'enforcer', { combat: 640, piloting: 100 });
    const ship = addShip(s, 'sidewinder');
    go(s, { type: 'sendTeam', assignments: [{ agentId: vet, shipId: ship }], riskiest: vet });
    const x = playOut({ s, m: s.missions[0] });
    go(s, mins(6), dockLead);
    x.m.result = { ...SEALED, day: s.clock.day };
    collect(x);
    expect(s.agents[0].skills.combat).toBe(640 + 9); // (12 + 12) × 1.5 for the riskiest job × 0.25, the floor
  });
  it('going for more, and winning, teaches half as much again', () => {
    const x = asking('opening');
    answer(x, 'more');
    playOut(x);
    go(x.s, mins(6), dockLead);
    x.m.result = { ...SEALED, day: x.s.clock.day };
    collect(x);
    expect(x.s.agents[0].skills.stealth).toBe(250 + 81); // 54 × 1.5
  });
  it('an injured agent is out until the next daily tick', () => {
    const x = home((y) => ({ injured: [y.a] }));
    collect(x);
    const a = () => x.s.agents.find((y) => y.id === x.a);
    expect(a().status).toBe('injured');
    expect(x.m.debrief.lines.join(' ')).toMatch(/out until the next daily tick/);
    go(x.s, mins(600));
    expect(a().status).toBe('injured');
    go(x.s, { type: 'tick' });
    expect(a().status).toBe('ready');
  });
  it('a tick that passed before the debrief has already healed the injury', () => {
    const x = home((y) => ({ injured: [y.a] }));
    go(x.s, { type: 'tick' });
    collect(x);
    expect(x.s.agents.find((y) => y.id === x.a).status).toBe('ready');
    expect(x.m.debrief.lines.join(' ')).toMatch(/already back on their feet/);
  });
  it('a destroyed ship leaves the hangar for the wall', () => {
    const x = home((y) => ({ shipsLost: [y.ship], injured: [y.a, y.b] }));
    collect(x);
    expect(x.s.ships.find((y) => y.id === x.ship)).toBeUndefined();
    expect(x.s.wall).toHaveLength(1);
    expect(x.s.wall[0]).toMatchObject({ kind: 'ship', detail: 'Adder' });
    expect(x.s.wall[0].text).toMatch(/Aboard: Agent a\d+, Agent a\d+/);
    expect(x.s.stats.shipsLost).toBe(1);
    expect(x.s.agents.map((a) => a.status)).toEqual(['injured', 'injured']);
  });
  it('a fallen agent leaves the roster for the wall, and their ship can come home', () => {
    const x = home((y) => ({ dead: y.a }));
    collect(x);
    expect(x.s.agents.map((a) => a.id)).toEqual([x.b]);
    expect(x.s.wall[0]).toMatchObject({ kind: 'agent', detail: 'Lifter' });
    // the loss leads the debrief as a memorial, not a line among the rest (1.76.0); the feed still says it
    expect(x.m.debrief.lines.join(' ')).not.toMatch(/did not come back/);
    expect(x.m.debrief.lost).toMatchObject({ spec: 'lifter', words: { by: `Agent ${x.b}` } });
    expect(x.s.wall[0].memorial).toEqual(x.m.debrief.lost);
    expect(x.s.feed.some((f) => /did not come back/.test(f.text))).toBe(true);
    expect(x.s.ships.find((y) => y.id === x.ship).status).toBe('ready');
    expect(x.s.stats.deaths).toBe(1);
  });
  it('the debrief tells the mission in the order it happened', () => {
    const x = asking('seen');
    answer(x, 'press');
    playOut(x);
    go(x.s, mins(6), dockLead);
    collect(x);
    const lines = x.m.debrief.lines;
    expect(lines[0]).toBe(`They were seen going in, with Agent ${x.b} flying.`);
    expect(lines[1]).toBe('You had them press on.');
    expect(lines.length).toBeGreaterThan(3);
  });
});

describe('ships', () => {
  it('a hull costs a coin, is bought at the bay, and the hangar holds four', () => {
    const s = withBay();
    s.coins = 6;
    go(s, { type: 'buyShip', hull: 'eagle', name: '  Fixture   Kite ' });
    expect(s.ships[0]).toMatchObject({ hull: 'eagle', name: 'Fixture Kite', status: 'ready' });
    expect(s.coins).toBe(5);
    expect(step(s, { type: 'buyShip', hull: 'anaconda' }).error).toMatch(/not on the list/);
    expect(step(s, { type: 'buyShip', hull: 'adder', name: 'fixture kite' }).error).toMatch(/Another ship has that name/);
    go(s, { type: 'buyShip', hull: 'adder' }, { type: 'buyShip', hull: 'adder' }, { type: 'buyShip', hull: 'sidewinder' });
    expect(new Set(s.ships.map((x) => x.name)).size).toBe(4);
    expect(step(s, { type: 'buyShip', hull: 'adder' }).error).toMatch(/hangar holds 4/);
    expect(step(go(structuredClone(s), mins(6), dockOther), { type: 'buyShip', hull: 'adder' }).error).toMatch(/docked at Bay 42a/);
  });
  it('a ship can be renamed, to a name no other ship has', () => {
    const s = withBay();
    const a = addShip(s); const b = addShip(s);
    go(s, { type: 'renameShip', shipId: a, name: 'Fixture Lantern' });
    expect(s.ships[0].name).toBe('Fixture Lantern');
    expect(step(s, { type: 'renameShip', shipId: b, name: 'FIXTURE LANTERN' }).error).toMatch(/Another ship/);
    expect(step(s, { type: 'renameShip', shipId: b, name: '   ' }).error).toMatch(/needs a name/);
  });
});

describe('a run replays', () => {
  const script = [onFoot('1'), rivalFoot('2'), dockLead, { type: 'buyBay' }, mins(6), dockOther, mins(6), dockOther, mins(6), dockLead, { type: 'tick' }, mins(30), dockLead];
  it('the same seed and the same inputs give the same game', () => {
    const play = (seed) => { const s = go(run(seed), ...script); fastForward(s, { docks: 60, onFootEvery: 4 }); return JSON.stringify(s); };
    expect(play(11)).toBe(play(11));
    expect(play(11)).not.toBe(play(12));
  });
  it('step never changes the state it was given, and a refused input hands it back', () => {
    const s = go(run(), onFoot('1'));
    const before = JSON.stringify(s);
    const ok = step(s, rivalFoot('2'));
    expect(JSON.stringify(s)).toBe(before);
    expect(ok.state.coins).toBe(10);
    const no = step(s, { type: 'buyBay' });
    expect(no.state).toBe(s);
    expect(no.error).toBeTruthy();
    expect(step(s, { type: 'nonsense' }).error).toMatch(/Unknown input/);
  });
});

describe('the Next dock button', () => {
  it('passes a haul loop of play time and docks at the bay, leaving every decision to the commander', () => {
    const s = withBay();
    addAgent(s, 'spy', { tech: 250 });
    const before = s.clock.playSeconds; const docks = s.stats.docks;
    const info = nextDock(s, {});
    expect(info).toEqual({ minutes: R.SIM_LOOP.minutes, tickEvery: R.SIM_LOOP.docksPerDay, ticked: false, day: 0, docksToTick: R.SIM_LOOP.docksPerDay - 1 });
    expect(s.clock.playSeconds - before).toBe(R.SIM_LOOP.minutes * 60);
    expect(s.stats.docks).toBe(docks + 1);
    expect(s.dock).toMatchObject({ station: PORT, isBay: true });
    expect(s.board.offers).toHaveLength(R.INTEL.offers[0]); // the board is up, and nothing was sent for them
    expect(s.missions).toHaveLength(0);
    expect(view(s).simLoop).toEqual({ docksSinceTick: 1 });
  });
  it('turns the day by itself every so many docks, which is what heals an injury', () => {
    const s = withBay();
    addAgent(s, 'marksman', { combat: 300 }, 'injured');
    s.agents[0].injuredDay = s.clock.day;
    for (let i = 1; i < 8; i++) expect(nextDock(s, { minutes: 8, tickEvery: 8 }).ticked).toBe(false);
    expect(s.agents[0].status).toBe('injured');
    expect(nextDock(s, { minutes: 8, tickEvery: 8 })).toMatchObject({ ticked: true, day: 1, docksToTick: 8 });
    expect(s.agents[0].status).toBe('ready');
    expect(view(s).simLoop).toEqual({ docksSinceTick: 0 });
    expect(nextDock(s, { tickEvery: 0 })).toMatchObject({ ticked: false, docksToTick: null }); // 0: the day never turns by itself
  });
  it('docks at the aligned-faction station until there is a bay, and is for simulations only', () => {
    const s = run();
    nextDock(s, { minutes: 5 });
    expect(s.dock).toMatchObject({ station: PORT, leadControlled: true });
    expect(s.bay).toBeNull();
    expect(view({ ...s, mode: 'real' }).simLoop).toBeNull();
    expect(() => nextDock({ ...run(), mode: 'real' }, {})).toThrow(/simulations only/);
  });
});

describe('how a job and a hull read in a sentence', () => {
  it('says "an" before a vowel, and calls the work a mission', () => {
    const s = withBoard('onfoot_assassination', 'low', 2);
    const a = addAgent(s, 'marksman', { combat: 250, piloting: 150 }); const ship = addShip(s, 'sidewinder');
    go(s, { type: 'sendTeam', assignments: [{ agentId: a, shipId: ship }], riskiest: a });
    expect(s.feed.some((f) => /sent on an on-foot assassination mission: low risk/.test(f.text))).toBe(true);
    const b = withBoard('bribery', 'low', 2);
    const p = addAgent(b, 'advocate', { politics: 250, piloting: 150 }); const hull = addShip(b, 'sidewinder');
    go(b, { type: 'sendTeam', assignments: [{ agentId: p, shipId: hull }], riskiest: p });
    expect(b.feed.some((f) => /sent on a bribery or blackmail mission: low risk/.test(f.text))).toBe(true);
    expect(b.feed.some((f) => /on a on-|sent on a bribery or blackmail:/.test(f.text))).toBe(false);
  });
  it('buys "an Adder", "a Sidewinder" and "an Eagle"', () => {
    const s = withBay(); s.coins = 5;
    go(s, { type: 'buyShip', hull: 'adder' }, { type: 'buyShip', hull: 'sidewinder' }, { type: 'buyShip', hull: 'eagle' });
    expect(s.ledger.slice(-3).map((l) => l.why)).toEqual(['Bought an Adder', 'Bought a Sidewinder', 'Bought an Eagle']);
  });
});

describe('fast-forward', () => {
  it('plays the loops and reports what happened', () => {
    const s = run(5);
    const sum = fastForward(s, { docks: 120, minutesPerLoop: 12, onFootEvery: 5, tickEvery: 20 });
    expect(sum.playMinutes).toBe(120 * 12);
    expect(sum.bayBoughtAtDock).toBe(15); // twelve coins after the third on-foot mission, at loop 15 (1.80.0: four a mission)
    expect(sum.onFootMissions).toBe(24);
    expect(sum.missionsSent).toBeGreaterThan(0);
    expect(sum.successes + sum.failures).toBeLessThanOrEqual(sum.missionsSent);
    expect(sum.questions).toBeGreaterThan(0);
    expect(sum.agentsNow).toBeLessThanOrEqual(R.INTEL.roster[0]);
    expect(sum.shipsNow).toBeLessThanOrEqual(R.SHIPS.bayBerths);
    expect(s.coins).toBeGreaterThanOrEqual(0);
    expect(s.coins).toBe(s.stats.coinsFromOnFoot + s.stats.coinsFromAgents - s.stats.coinsSpent);
    expect(s.ledger.every((l) => l.balance >= 0)).toBe(true);
  });
  it('gives every question the plain answer, and never spends a coin on one', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = run(seed);
      fastForward(s, { docks: 150, onFootEvery: 5, tickEvery: 20 });
      expect(s.stats.pulledOut).toBe(0);
      expect(s.ledger.some((l) => /Pulled a team out|way out/.test(l.why))).toBe(false);
      for (const m of s.missions) expect(['seen', 'opening', 'wrong', 'hot', undefined]).toContain(m.pending ? m.pending.key : undefined);
      expect(s.missions.every((m) => m.track.out !== 'low' && m.track.out !== 'bought')).toBe(true);
    }
  });
  it('passes on a mission nobody who reads the odds would send a team on', () => {
    let passed = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = run(seed);
      const sum = fastForward(s, { docks: 150, onFootEvery: 5, tickEvery: 20 });
      passed += sum.missionsPassed;
      expect(sum.missionsPassed).toBe(s.stats.missionsPassed);
      for (const m of s.missions) expect(m.odds).toBeGreaterThanOrEqual(R.AUTOPLAY.passBelow);
    }
    expect(passed).toBeGreaterThan(0);
  });
  it('picks the team with the best chance from who is ready', () => {
    const s = withBoard('smuggling', 'low');
    const pilot = addAgent(s, 'evasion_pilot', { piloting: 300 });
    addAgent(s, 'marksman', {}, 'injured');
    addShip(s, 'sidewinder'); const adder = addShip(s, 'adder');
    const team = bestTeam(s);
    expect(team.offer).toBe(0);
    expect(team.assignments).toEqual([{ agentId: pilot, shipId: adder }]);
    expect(team.riskiest).toBe(pilot);
  });
  it('is for simulations only', () => {
    expect(() => fastForward({ ...run(), mode: 'real' }, {})).toThrow(/simulations only/);
  });
});

describe('ranks', () => {
  it('follow the game\'s ladders, a hundred points a rank, with Elite I and II above Elite', () => {
    expect(rankOf(0)).toBe(0);
    expect(rankOf(450)).toBe(4);
    expect(rankOf(5000)).toBe(R.BOUGHT_RANK);
    const s = withBay();
    addAgent(s, 'combat_pilot', { piloting: 450, combat: 1000 });
    const skills = view(s).agents[0].skills;
    expect(skills.find((k) => k.id === 'piloting')).toMatchObject({ rankName: 'Expert', ladder: 'Combat', progress: 50 });
    expect(skills.find((k) => k.id === 'combat')).toMatchObject({ rankName: 'Elite II', progress: 100 });
    for (const k of R.SKILL_IDS) expect(R.SKILLS[k].ranks).toHaveLength(R.BOUGHT_RANK + 1);
  });
  it('every specialization and mission names skills, hulls and an approach that exist', () => {
    for (const spec of Object.values(R.SPECS)) { expect(R.SKILL_IDS).toContain(spec.skill); expect(R.HULLS[spec.hull]).toBeTruthy(); }
    for (const m of Object.values(R.MISSIONS)) {
      expect(R.SKILL_IDS).toContain(m.main);
      if (m.second) expect(R.SKILL_IDS).toContain(m.second);
      for (const e of m.edge) expect(R.SPECS[e]).toBeTruthy();
      expect(['any', 'battle', 'smuggler']).toContain(m.hull);
      expect(['quiet', 'loud']).toContain(m.approach);
    }
    expect(Object.values(R.PHASE_SHARE).reduce((a, b) => a + b, 0)).toBe(1);
    expect(Object.keys(R.PLAIN_ANSWERS).sort()).toEqual(['daring', 'hot', 'opening', 'seen', 'wrong']);
  });
});
