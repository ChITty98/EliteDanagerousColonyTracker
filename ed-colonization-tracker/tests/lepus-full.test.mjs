// 1.67.0 — the add-on game's full build: salvage beside coins, ranks to Elite II and a bought Elite III, a weaker and
// wider pool of candidates, potential checks, the twelve-hull ship list with berths, title cleaning and condition,
// gear, heat, exposure and going dark, arrests, bail, breakouts and cover-ups, hidden traits and mood, tenure with
// the 07 and the master, the bay's eight tracks, and carrying a 1.66 save forward. Every name here is a fixture.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTIONS, newRun, step, applyInput, view, preview, teamOdds, transitOdds, rankOf, skillCap, effRank } from '../server/lepus/engine.js';
import { bestTeam, fastForward, upkeep } from '../server/lepus/autoplay.js';
import { coinChanceFor, isHighProfile, salvageFor, steadyOf } from '../server/lepus/missions.js';
import { bond, formOf, makeCandidate, tenureCheck } from '../server/lepus/people.js';
import { migrate } from '../server/lepus/migrate.js';
import { loadRun, saveRun, RUN_FILES } from '../server/lepus/store.js';
import * as R from '../server/lepus/rules.js';
// These tests are about what is on the board, not how often it comes up (1.74.0): new work at every dock, as before.
R.INTEL.newWork = [1, 1, 1, 1];

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const PLAIN = R.PLAIN_ANSWERS;
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const refused = (s, input) => step(s, input).error;
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const dockOther = { type: 'dock', station: 'Elsewhere', faction: 'Someone Else', allied: false };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id }); // 1.80.0: 4 + 6 coins, as two jobs paid before
const r3 = (n) => Math.round(n * 1000) / 1000;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
/** Dock at the bay again, the gate passed: an action is open and the board is up. */
const redock = (s) => go(s, mins(6), dockLead);

let nextId = 500;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
/** An agent put straight on the roster: no ceilings, no temper, here for good, unless `over` says otherwise. */
const agent = (s, spec = 'marksman', skills = {}, over = {}) => {
  const id = `a${nextId++}`;
  const a = {
    id, name: `Agent ${id}`, spec, quality: 'solid', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0, ...skills },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3 }, tenure: { kind: 'forGood', at: null, said: [] },
    status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {},
    ...over,
  };
  s.agents.push(a);
  return a;
};
const ship = (s, hull = 'sidewinder', over = {}) => {
  const x = { id: `s${nextId++}`, name: `Ship ${nextId}`, hull, status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {}, ...over };
  s.ships.push(x);
  return x;
};
/** Put one chosen mission on the board, with the action open. */
const board = (s, kind, risk = 'medium', level = 2, extra = {}) => {
  s.board = { drawnAtDock: s.dock.seq, offers: [{ kind, risk, seconds: R.MISSION_SECONDS[risk], level, ...extra }] };
  if (s.bay.actionsLeft < 1) s.bay.actionsLeft = 1;
  return s;
};
const SEALED = { success: true, aborted: false, failed: false, harm: false, injured: [], shipsLost: [], shipDamage: [], arrested: [], gearDamage: [], dead: null, coins: 0, salvage: 0, heat: {}, exposure: 0 };
const teamOf = (pairs, riskiest) => ({ assignments: pairs.map(([a, x]) => ({ agentId: a.id, shipId: x.id })), riskiest: (riskiest || pairs[0][0]).id });
/** Send a team on the board's first mission and play it home, answering as told. Returns the mission, back and undocked. */
const play = (s, team, answers = PLAIN) => {
  go(s, { type: 'sendTeam', ...team });
  const m = s.missions[s.missions.length - 1];
  for (let i = 0; i < 900 && m.status === 'out'; i++) {
    if (m.pending) go(s, { type: 'decide', missionId: m.id, choice: answers[m.pending.key] });
    else go(s, mins(1));
  }
  return m;
};
/** Send, play home, dock at the bay, and seal a result of the test's choosing on the mission. */
const home = (s, team, over = {}) => {
  const m = play(s, team);
  redock(s);
  m.result = { ...SEALED, day: s.clock.day, ...over };
  m.result.failed = !m.result.success && !m.result.aborted;
  return m;
};
const collect = (s, m) => go(s, { type: 'collect', missionId: m.id });
const said = (m) => m.debrief.lines.join(' ');
const feed = (s) => s.feed.map((f) => f.text).join(' ');
/** The standing team: a Lifter and a Spy in an Adder, on a heist at their level. */
const crew = (seed = 7, { kind = 'heist', risk = 'medium', level = 2, prep = () => {} } = {}) => {
  const s = withBay(seed);
  const a = agent(s, 'lifter', { stealth: 250, piloting: 150 });
  const b = agent(s, 'spy', { tech: 250, piloting: 150 });
  const x = ship(s, 'adder');
  board(s, kind, risk, level);
  prep({ s, a, b, x });
  return { s, a, b, x, team: teamOf([[a, x], [b, x]], a) };
};
/** The first seed whose standing mission ends as `want` accepts. The dice are fixed by the seed, so this is too. */
const firstRun = (opts, want, answers = PLAIN, upTo = 400) => {
  for (let seed = 1; seed <= upTo; seed++) {
    const c = crew(seed, opts);
    const m = play(c.s, c.team, answers);
    if (want(m, c)) return { ...c, m };
  }
  throw new Error('no seed gave that');
};
const rollOf = (s, ending) => s.log.find((e) => e.what.endsWith(ending));

describe('salvage, the everyday currency', () => {
  it('a won job brings a hundred for each unit of its risk, and a hundred more for every three levels', () => {
    expect(salvageFor('heist', 'low', 0)).toBe(100);
    expect(salvageFor('heist', 'medium', 2)).toBe(200);
    expect(salvageFor('heist', 'high', 5)).toBe(400);
    expect(salvageFor('heist', 'high', 10)).toBe(600);
    expect(salvageFor('coverup', 'high', 10)).toBe(0); // special work pays in what it fixes
    const won = firstRun({}, (m) => m.result.success);
    expect(won.m.result.salvage).toBe(200);
    const failed = firstRun({}, (m) => m.result.failed);
    expect(failed.m.result.salvage).toBe(0);
  });
  it('the hull the job wants adds half again, a general hull neither adds nor takes, the opposite kind halves it, and going for more doubles it', () => {
    const smuggle = (hull) => firstRun({ kind: 'smuggling', prep: (c) => { c.x.hull = hull; } }, (m) => m.result.success).m.result.salvage;
    expect(smuggle('adder')).toBe(300);       // 1.79.0: half again (was a quarter)
    expect(smuggle('cobra_mk_v')).toBe(200);  // a general hull is never the wrong hull (1.79.0)
    expect(smuggle('vulture')).toBe(100);     // a battle hull where the job wanted a smuggler
    const more = firstRun({}, (m) => m.result.success && m.mods.pay === 2, { ...PLAIN, opening: 'more' });
    expect(more.m.result.salvage).toBe(400);
  });
  it('lands in its own ledger at the debrief, beside any coin the job paid', () => {
    const c = crew();
    const m = home(c.s, c.team, { salvage: 400, coins: 1 });
    const coins = c.s.coins;
    collect(c.s, m);
    expect(c.s.salvage).toBe(400);
    expect(c.s.coins).toBe(coins + 1);
    expect(c.s.ledger.slice(-2).map((l) => [l.cur, l.delta])).toEqual([['salvage', 400], ['coins', 1]]);
    expect(said(m)).toMatch(/brought in 400 salvage\. It also paid 1 coin\./);
    expect(c.s.stats).toMatchObject({ salvageFromJobs: 400, coinsFromAgents: 1 });
    expect(view(c.s).salvage).toBe(400);
  });
  it('there is no rate between the two: a coin can always be paid in place of a salvage price, whatever its size', () => {
    const s = withBay();
    const a = agent(s, 'spy', {}, { gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 3, damaged: true } } });
    const cheap = ship(s, 'adder', { condition: 90 });       // 80 salvage to repair
    const dear = ship(s, 'python', { condition: 20 });        // 1,600
    const waiting = ship(s, 'corsair', { status: 'cleaning', cleanTicks: 1 });
    s.bay.levels.assessment = 1;
    s.coins = 6; s.salvage = 5000; // the salvage is there, and the coin is still taken when it is asked for
    for (const input of [
      { type: 'repairShip', shipId: cheap.id }, { type: 'repairShip', shipId: dear.id }, { type: 'rushClean', shipId: waiting.id },
      { type: 'repairGear', agentId: a.id, piece: 'suit' }, { type: 'buyGear', agentId: a.id, piece: 'weapon' }, { type: 'check', agentId: a.id },
    ]) go(s, { ...input, with: 'coin' });
    expect([s.coins, s.salvage]).toEqual([0, 5000]);
    expect([cheap.condition, dear.condition, waiting.status, a.gear.suit.damaged, a.gear.weapon.grade, a.checked]).toEqual([100, 100, 'ready', false, 2, true]);
    expect(s.ledger.slice(-6).every((l) => l.cur === 'coins' && l.delta === -1)).toBe(true);
    // with no coin left it is refused, and the salvage button still works
    const worn = ship(s, 'eagle', { condition: 50 });
    expect(refused(s, { type: 'repairShip', shipId: worn.id, with: 'coin' })).toMatch(/That takes 1 coin/);
    go(s, { type: 'repairShip', shipId: worn.id });
    expect(s.salvage).toBe(5000 - 400);
    // and nothing trades one currency for the other
    expect(ACTIONS.some((x) => /salvage/i.test(x))).toBe(false);
    expect(refused(s, { type: 'coinForSalvage' })).toMatch(/Unknown input/);
    expect(view(s).rules.prices).toMatchObject({ inPlaceOfSalvage: 1 });
    expect(view(s).rules.prices).not.toHaveProperty('forSalvage');
  });
  it('a coin from agents is a rarity until the work is near the top of the ladder', () => {
    expect(R.COINS.agentChance).toEqual([0.01, 0.01, 0.02, 0.03, 0.05, 0.08, 0.13, 0.21, 0.34, 0.55, 0.89]);
    expect(coinChanceFor('heist', 4)).toBe(0.05);
    expect(coinChanceFor('breakout', 9)).toBe(0);
    const o = view(board(crew().s, 'heist', 'high', 7)).board.offers[0];
    expect(o).toMatchObject({ salvage: 500, coinChance: 0.21, coins: R.COINS.agentHighRisk });
  });
});

describe('ranks above Elite', () => {
  it('the ladder runs to Elite II by work, and Elite III is bought: one coin, one skill, once', () => {
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 1000, stealth: 950 });
    expect(view(s).agents[0].canBuyRank).toEqual(['combat']);
    expect(refused(s, { type: 'buyRank', agentId: a.id, skill: 'stealth' })).toMatch(/has to reach Elite II first/);
    s.coins = 0;
    expect(refused(s, { type: 'buyRank', agentId: a.id, skill: 'combat' })).toMatch(/costs 1 coin/);
    s.coins = 2;
    go(s, { type: 'buyRank', agentId: a.id, skill: 'combat' });
    expect([s.coins, a.skills.combat, rankOf(a.skills.combat), a.elite3]).toEqual([1, 1100, R.BOUGHT_RANK, 'combat']);
    expect(view(s).agents[0].skills[0]).toMatchObject({ rankName: 'Elite III', progress: 100 });
    expect(skillCap(a, 'combat')).toBe(1100);
    a.skills.stealth = 1000;
    expect(refused(s, { type: 'buyRank', agentId: a.id, skill: 'stealth' })).toMatch(/already holds Elite III, in Combat/);
  });
  it('a job can be offered at any level up to Elite II', () => {
    expect(R.LEVEL.spread).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    const s = withBay(3);
    agent(s, 'spy', { tech: 1000 });
    const levels = new Set();
    for (let i = 0; i < 40; i++) {
      redock(s);
      // A job's level follows the roster in its own skill (1.83.0): the spy's Elite II sets the tech work.
      for (const o of s.board.offers) if (R.MISSIONS[o.kind].main === 'tech') levels.add(o.level);
      go(s, { type: 'passMission' });
    }
    expect(Math.max(...levels)).toBe(R.TOP_RANK);
    expect(Math.min(...levels)).toBeGreaterThanOrEqual(R.TOP_RANK - 3);
  });
});

describe('training', () => {
  it('a session costs a coin, or the dock\'s action', () => {
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 150 });
    s.coins = 2;
    go(s, { type: 'train', agentId: a.id, skill: 'combat', pay: 'coin' });
    expect([a.skills.combat, s.coins, s.bay.actionsLeft]).toEqual([150 + R.TRAINING.points[0], 1, 1]);
    go(s, { type: 'train', agentId: a.id, skill: 'combat' });
    expect([a.skills.combat, s.coins, s.bay.actionsLeft]).toEqual([230, 1, 0]);
    expect(refused(s, { type: 'train', agentId: a.id, skill: 'combat' })).toMatch(/action is used for this dock/);
    expect(s.stats.trainings).toBe(2);
    expect(feed(s)).toMatch(/trained in Combat: that was this dock's action/);
  });
  it('reaches a rank set by the training track, and no further', () => {
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 395 });
    s.coins = 9;
    go(s, { type: 'train', agentId: a.id, skill: 'combat', pay: 'coin' });
    expect(a.skills.combat).toBe(400); // the fifth rank is as far as an unlevelled trainer takes anyone
    expect(refused(s, { type: 'train', agentId: a.id, skill: 'combat', pay: 'coin' })).toMatch(/Training reaches Gunslinger/);
    s.bay.levels.training = 1;
    go(s, { type: 'train', agentId: a.id, skill: 'combat', pay: 'coin' });
    expect(a.skills.combat).toBe(400 + R.TRAINING.points[1]);
    expect(view(s).rules.training).toEqual({ points: 55, reach: 6, share: 0.55 });
  });
  it('stops at the agent\'s own ceiling, and that is how the commander learns of it', () => {
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 180, tech: 90 }, { potential: { ...NO_CEILING, combat: 1, tech: 0 } });
    s.coins = 9;
    go(s, { type: 'train', agentId: a.id, skill: 'combat', pay: 'coin' });
    expect(a.skills.combat).toBe(199);
    expect(feed(s)).toMatch(/has peaked as a marksman\. Combat stops at Mostly Defenceless/);
    expect(refused(s, { type: 'train', agentId: a.id, skill: 'combat', pay: 'coin' })).toMatch(/gone as far as they will in Combat/);
    go(s, { type: 'train', agentId: a.id, skill: 'tech', pay: 'coin' });
    expect(feed(s)).toMatch(/has gone as far as they will in Tech: Directionless/);
    expect(view(s).agents[0].skills.filter((k) => k.peaked).map((k) => k.id)).toEqual(['combat', 'tech']);
    expect(a.ribbons).toEqual(['peak']);
  });
  it('is not for the 07, for anyone who is not ready, or for a dark bay', () => {
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 100 }, { status: 'injured' });
    expect(refused(s, { type: 'train', agentId: a.id, skill: 'combat' })).toMatch(/not ready/);
    a.status = 'ready';
    a.reserve = true;
    expect(refused(s, { type: 'train', agentId: a.id, skill: 'combat' })).toMatch(/past training/);
    a.reserve = false;
    go(s, { type: 'goDark' });
    expect(refused(s, { type: 'train', agentId: a.id, skill: 'combat' })).toMatch(/dark/);
  });
});

describe('a skill that has stopped', () => {
  it('is said once at the debrief: plainly for a side skill, in full for their own, and once more when all five are done', () => {
    const c = crew(7, { prep: ({ a }) => {
      Object.assign(a.skills, { tech: 90, piloting: 180 });
      a.potential = { ...NO_CEILING, stealth: 2, tech: 0, piloting: 1 };
      a.peaked = { combat: true, politics: true };
      a.tenure = { kind: 'goal', after: 20, at: null, said: [] };
    } });
    const m = home(c.s, c.team);
    collect(c.s, m);
    expect(said(m)).toMatch(/Agent a\d+ has peaked as a lifter\. Stealth stops at Scout, whatever work they are given\./);
    expect(said(m)).toMatch(/has gone as far as they will in Tech: Directionless\./);
    expect(said(m)).toMatch(/has gone as far as they will in Piloting: Mostly Harmless\./);
    expect(said(m)).toMatch(/has nothing left to learn\. What they are now is what they will be\./);
    expect(c.a.allPeaked).toBe(true);
    expect(c.a.ribbons).toContain('peak');
    expect(c.a.tenure.at).toBe(21); // someone here for a goal starts counting down from their peak
    expect(view(c.s).agents[0].allPeaked).toBe(true);
    // the next job says none of it again
    board(c.s, 'heist');
    const again = home(c.s, c.team);
    collect(c.s, again);
    expect(said(again)).not.toMatch(/peaked|as far as they will|nothing left/);
  });
  it('at the very top of the ladder it reads as the top, not as a limit', () => {
    const c = crew(7, { level: 10, prep: ({ a }) => { a.skills.stealth = 990; } });
    const m = home(c.s, c.team);
    collect(c.s, m);
    expect(c.a.skills.stealth).toBe(1000);
    expect(said(m)).toMatch(/has reached Elite II in Stealth: the top of the ladder/);
  });
});

describe('candidates: a weak, wide pool', () => {
  const pool = (n = 900) => { const s = withBay(11); return Array.from({ length: n }, () => makeCandidate(s)); };
  it('three in ten are washouts, half are solid and one in five is a natural', () => {
    // Of ordinary candidates (1.84.0). An experienced or senior one is never a washout, so over every candidate the
    // washout share is 25%, on this test's own floor, and it passed or failed by the luck of the seed.
    const all = pool().filter((c) => c.tier === 'ordinary');
    const share = (q) => all.filter((c) => c.quality === q).length / all.length;
    expect(share('washout')).toBeGreaterThan(0.25); expect(share('washout')).toBeLessThan(0.35);
    expect(share('solid')).toBeGreaterThan(0.45); expect(share('solid')).toBeLessThan(0.55);
    expect(share('natural')).toBeGreaterThan(0.15); expect(share('natural')).toBeLessThan(0.25);
  });
  it('a washout stops within two ranks of where they start; a natural goes at least five further, or to the top', () => {
    for (const c of pool(400)) {
      const own = R.SPECS[c.spec].skill;
      const over = c.potential[own] - rankOf(c.skills[own]);
      if (c.quality === 'washout') expect(over).toBeLessThanOrEqual(2);
      if (c.quality === 'natural') expect(over >= 5 || c.potential[own] === R.TOP_RANK).toBe(true);
      for (const k of R.TRAITS.ids) { expect(c.traits[k]).toBeGreaterThanOrEqual(0); expect(c.traits[k]).toBeLessThanOrEqual(3); }
      expect(R.TENURE.kinds).toContain(c.tenure.kind);
      if (c.tenure.kind === 'missions') { expect(c.tenure.at).toBeGreaterThanOrEqual(80); expect(c.tenure.at).toBeLessThanOrEqual(250); }
    }
  });
  it('quality, ceilings, traits and tenure never reach the page in a real run, or outside the debug view', () => {
    const s = withBay(3);
    for (let i = 0; i < 200 && !s.candidate; i++) go(s, mins(6), dockOther);
    s.coins = 5;
    const hidden = (v) => JSON.stringify(v);
    expect(hidden(view(s))).not.toMatch(/"quality"|"traits"|"tenure"|"potential"|washout|natural/);
    expect(view(s, { debug: true }).candidate.hidden).toMatchObject({ quality: s.candidate.quality, traits: s.candidate.traits });
    go(s, { type: 'acceptRecruit' });
    expect(hidden(view(s))).not.toMatch(/"quality"|"traits"|"tenure"|"potential"/);
    expect(view(s, { debug: true }).agents[0].hidden.tenure).toMatch(/for good|stands down/);
    expect(view({ ...s, mode: 'real' }, { debug: true }).agents[0].hidden).toBeNull();
  });
});

describe('the assessor', () => {
  const pair = () => {
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 150 }, { potential: { combat: 9, stealth: 4, tech: 5, piloting: 7, politics: 8 } });
    const b = agent(s, 'spy', { tech: 150 }, { potential: { combat: 3, stealth: 4, tech: 10, piloting: 2, politics: 1 } });
    return { s, a, b };
  };
  it('a potential check needs the assessment track, costs salvage, and reports bands, never a number', () => {
    const { s, a } = pair();
    expect(refused(s, { type: 'check', agentId: a.id })).toMatch(/needs the assessment track/);
    expect(view(s).agents[0]).toMatchObject({ assessed: false, checkPrice: null });
    s.bay.levels.assessment = 1;
    expect(view(s).agents[0].checkPrice).toBe(500);
    expect(refused(s, { type: 'check', agentId: a.id })).toMatch(/costs 500 salvage/);
    s.salvage = 600;
    go(s, { type: 'check', agentId: a.id });
    expect(s.salvage).toBe(100);
    const v = view(s);
    expect(v.agents[0].skills.map((k) => k.band)).toEqual(['high', 'low', 'middling', 'middling', 'high']);
    expect(v.agents[1].skills.map((k) => k.band)).toEqual([null, null, null, null, null]);
    expect(JSON.stringify(v)).not.toContain('"potential"');
    expect(refused(s, { type: 'check', agentId: a.id })).toMatch(/has been assessed/);
  });
  it('the second level halves the price and ranks the agents against each other in each skill', () => {
    const { s, b } = pair();
    s.bay.levels.assessment = 2;
    s.salvage = 250;
    go(s, { type: 'check', agentId: b.id });
    expect(s.salvage).toBe(0);
    const [first, second] = view(s).agents;
    expect(first.skills.map((k) => k.standing.place)).toEqual([1, 1, 2, 1, 1]);
    expect(second.skills.map((k) => k.standing.place)).toEqual([2, 1, 1, 2, 2]);
    expect(first.skills[0].standing.of).toBe(2);
  });
  it('the third level assesses every agent and every candidate, free', () => {
    const { s } = pair();
    s.bay.levels.assessment = 3;
    const v = view(s);
    expect(v.agents.map((a) => [a.assessed, a.checkPrice])).toEqual([[true, null], [true, null]]);
    expect(v.agents[1].skills[2].band).toBe('high');
    s.candidate = makeCandidate(s);
    expect(view(s).candidate.skills.every((k) => ['low', 'middling', 'high'].includes(k.band))).toBe(true);
    s.bay.levels.assessment = 2;
    expect(view(s).candidate.skills.every((k) => k.band === null)).toBe(true);
  });
});

describe('the hangar: twelve hulls in four tiers', () => {
  it('a hull costs one to four coins by its tier, and seats what the game seats', () => {
    const hulls = view(withBay()).rules.hulls;
    expect(hulls.map((h) => h.price)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]);
    expect(Object.fromEntries(hulls.map((h) => [h.name, h.seats]))).toEqual({
      Sidewinder: 1, Eagle: 1, Adder: 2, 'Cobra Mk V': 3, Vulture: 2, 'Type-8 Transporter': 1,
      Python: 2, 'Fer-de-Lance': 2, Corsair: 2, 'Anaconda Mk II': 3, 'Kestrel Mk II': 1, 'Caspian Explorer': 4,
    });
    for (const tier of [0, 1, 2, 3]) expect(new Set(hulls.filter((h) => h.tier === tier).map((h) => h.role))).toEqual(new Set(['general', 'battle', 'smuggler']));
    expect(hulls.filter((h) => h.flashy).map((h) => h.tier)).toEqual([2, 2, 2, 3, 3, 3]);
  });
  it('the bay\'s own pad takes four entry hulls; anything bigger needs an Operation Runner', () => {
    const s = withBay();
    s.coins = 30;
    expect(refused(s, { type: 'buyShip', hull: 'cobra_mk_v' })).toMatch(/needs an Operation Runner/);
    for (let i = 0; i < 4; i++) go(s, { type: 'buyShip', hull: 'sidewinder' });
    expect(refused(s, { type: 'buyShip', hull: 'adder' })).toMatch(/The hangar holds 4/);
    go(s, { type: 'buyLevel', track: 'ships' });
    expect(feed(s)).toMatch(/An Operation Runner is yours: 4 more berths/);
    expect(view(s).bay.berths).toMatchObject({ total: 8, used: 4, runners: 1 });
    for (let i = 0; i < 4; i++) go(s, { type: 'buyShip', hull: 'vulture' });
    expect(s.coins).toBe(30 - 4 - 3 - 8);
    expect(refused(s, { type: 'buyShip', hull: 'sidewinder' })).toMatch(/The hangar holds 8/);
    s.ships.shift(); // an entry hull gone: the room it leaves is the bay's own pad
    expect(refused(s, { type: 'buyShip', hull: 'python' })).toMatch(/The Runner holds 4 hulls above the entry tier/);
    go(s, { type: 'buyShip', hull: 'eagle' });
    go(s, { type: 'buyLevel', track: 'ships' });
    expect(view(s).bay.berths).toMatchObject({ total: 12, runners: 2 });
  });
  it('a bought hull above the entry tier waits while its title is cleaned: a day, two for the top tier', () => {
    const s = withBay();
    s.coins = 30; s.salvage = 600;
    s.bay.levels.ships = 1;
    const a = agent(s, 'combat_pilot', { piloting: 300 });
    go(s, { type: 'buyShip', hull: 'vulture' }, { type: 'buyShip', hull: 'kestrel_mk_ii' }, { type: 'buyShip', hull: 'eagle' });
    const [vulture, kestrel, eagle] = s.ships;
    expect([vulture.status, vulture.cleanTicks, kestrel.cleanTicks, eagle.status]).toEqual(['cleaning', 1, 2, 'ready']);
    board(s, 'ship_massacre');
    expect(refused(s, { type: 'sendTeam', ...teamOf([[a, vulture]]) })).toMatch(/title is still being cleaned/);
    go(s, { type: 'tick' });
    expect([vulture.status, kestrel.status, kestrel.cleanTicks]).toEqual(['ready', 'cleaning', 1]);
    expect(refused(s, { type: 'rushClean', shipId: vulture.id, with: 'coin' })).toMatch(/not waiting on its title/);
    go(s, { type: 'rushClean', shipId: kestrel.id, with: 'salvage' });
    expect([kestrel.status, s.salvage]).toEqual(['ready', 100]);
    go(s, { type: 'buyShip', hull: 'caspian_explorer' });
    const coins = s.coins;
    go(s, { type: 'rushClean', shipId: s.ships[3].id, with: 'coin' });
    expect([s.ships[3].cleanTicks, s.coins]).toEqual([1, coins - 1]);
    s.bay.levels.maintenance = 2;
    expect(view(s).rules.hulls.find((h) => h.id === 'kestrel_mk_ii').cleanTicks).toBe(1); // the mechanic's crew cleans a top-tier title a day sooner
  });
  it('a better hull helps where it is flown: on the way in and out, and on a job that wants a hull', () => {
    const s = withBay();
    const pilot = { spec: 'spy', skills: { piloting: 300 } };
    const quiet = { kind: 'heist', risk: 'medium', level: 3 };
    expect(transitOdds(s, quiet, [pilot], [{ hull: 'sidewinder' }]).parts.tier).toBe(0);
    expect(transitOdds(s, quiet, [pilot], [{ hull: 'cobra_mk_v' }]).parts.tier).toBe(0.03);
    expect(transitOdds(s, quiet, [pilot], [{ hull: 'caspian_explorer' }]).parts).toMatchObject({ tier: 0.09, fit: 0.12 });
    expect(transitOdds(s, quiet, [pilot], [{ hull: 'kestrel_mk_ii' }]).parts).toMatchObject({ tier: 0, fit: -0.1 }); // the wrong kind of hull lends nothing
    expect(teamOdds(s, quiet, [pilot], [{ hull: 'caspian_explorer' }]).parts.tier).toBe(0); // on-foot work: only the seats count
    expect(teamOdds(s, { kind: 'smuggling', risk: 'medium', level: 3 }, [pilot], [{ hull: 'type_8' }]).parts).toMatchObject({ tier: 0.03, fit: 0.12 });
    s.bay.levels.ships = 3;
    expect(transitOdds(s, quiet, [pilot], [{ hull: 'python' }]).parts.tier).toBe(0.09); // the shipwright's tuning: 4.5 points a tier
  });
  it('a pilot in a ship they know, and a hull with a long record, have an edge', () => {
    const s = withBay();
    const a = agent(s, 'spy', { piloting: 300 });
    const x = ship(s, 'sidewinder');
    const offer = { kind: 'heist', risk: 'medium', level: 3 };
    const asg = [{ agentId: a.id, shipId: x.id }];
    expect(transitOdds(s, offer, [a], [x], asg).parts.trusty).toBe(0);
    a.flown[x.id] = { name: x.name, n: R.SHIPS.trusty.agentMissions };
    expect(transitOdds(s, offer, [a], [x], asg).parts.trusty).toBe(0.02);
    x.record.missions = R.SHIPS.trusty.shipMissions;
    expect(transitOdds(s, offer, [a], [x], asg).parts.trusty).toBe(0.03);
  });
});

describe('a ship\'s condition', () => {
  it('every mission wears the ship, and a failed job three times as much', () => {
    const won = crew();
    collect(won.s, home(won.s, won.team));
    expect(won.x.condition).toBe(100 - R.SHIPS.wear[0]);
    const failed = crew();
    collect(failed.s, home(failed.s, failed.team, { success: false }));
    expect(failed.x.condition).toBe(100 - 3 * R.SHIPS.wear[0]);
    failed.s.bay.levels.maintenance = 3;
    board(failed.s, 'heist');
    collect(failed.s, home(failed.s, failed.team));
    expect(failed.x.condition).toBe(100 - 3 * R.SHIPS.wear[0] - R.SHIPS.wear[3]); // the Runner's crew: half the wear
  });
  it('damage on the way out lands at the debrief, and names the band it leaves the ship in', () => {
    const c = crew();
    const m = home(c.s, c.team, { harm: true, shipDamage: [{ shipId: c.x.id, loss: 30 }] });
    collect(c.s, m);
    // a mission's wear (6 at the first maintenance level, 1.77.0) and the 30-point hit: 64, worn; 36 points at 8 each
    expect(c.x.condition).toBe(64);
    expect(said(m)).toMatch(/took damage on the way out\. Its condition is 64%: worn\./);
    expect(view(c.s).ships[0]).toMatchObject({ condition: 64, band: 'worn', repairCost: 290, scrapValue: 100 });
    expect(c.x.story.at(-1)).toEqual({ day: c.s.clock.day, text: 'Came home hit, at 64%.' }); // its own record (1.77.0)
    expect(c.s.stats.shipsDamaged).toBe(1);
    expect(['sound', 'worn', 'damaged', 'failing'].map((b) => R.SHIPS.bands.find(([id]) => id === b)[1])).toEqual([75, 50, 25, 0]);
  });
  it('a ship in poor condition can still be sent, at worse odds where it is flown', () => {
    const s = withBay();
    const pilot = { spec: 'spy', skills: { piloting: 300 } };
    const quiet = { kind: 'heist', risk: 'medium', level: 3 };
    const flown = { kind: 'ship_massacre', risk: 'medium', level: 3 };
    // 1.78.0: worn 5 points, damaged 12, failing 20 (it was 2, 6 and 12)
    for (const [condition, cost] of [[100, 0], [74, -0.05], [49, -0.12], [10, -0.2]]) {
      expect(transitOdds(s, quiet, [pilot], [{ hull: 'eagle', condition }]).parts.condition).toBe(cost);
      expect(teamOdds(s, flown, [pilot], [{ hull: 'eagle', condition }]).parts.condition).toBe(cost);
      expect(teamOdds(s, quiet, [pilot], [{ hull: 'eagle', condition }]).parts.condition).toBe(0);
    }
    // and it is likelier to be destroyed when the way out goes wrong
    const hot = (condition) => firstRun({ risk: 'high', prep: (c) => { c.x.condition = condition; } }, (m) => m.track.out === 'hot' && !m.result.failed);
    const sound = hot(100); const failing = hot(10);
    // (as the pilot leaves it: a pilot under the job makes a bad way out worse, one over it gentler, 1.77.0)
    expect(rollOf(sound.s, 'destroyed').chance).toBe(r3(R.HARM.shipLost.high * steadyOf(sound.m)));
    expect(rollOf(failing.s, 'destroyed').chance).toBe(r3(R.HARM.shipLost.high * R.SHIPS.bandLoss.failing * steadyOf(failing.m)));
  });
  it('a way out that goes wrong damages a ship three times in ten on low risk, six in ten on high, and half as often again after a failed job', () => {
    // as the pilot leaves it (1.77.0): a pilot under the job makes a bad way out worse; 95% is as likely as it gets
    const is = (risk, failed, plain) => {
      const c = firstRun({ risk }, (m) => m.track.out === 'hot' && m.result.failed === failed && m.result.shipsLost.length === 0);
      expect(rollOf(c.s, 'damaged').chance).toBe(r3(Math.min(0.95, plain * steadyOf(c.m))));
    };
    is('low', false, 0.3);
    is('high', false, 0.6);
    is('low', true, 0.45);
    is('high', true, 0.9);
  });
  it('repairs cost salvage: more for a higher tier and for each earlier repair, less with a mechanic', () => {
    const s = withBay();
    const adder = ship(s, 'adder', { condition: 67 });
    const python = ship(s, 'python', { condition: 50 });
    const price = () => view(s).ships.map((x) => x.repairCost);
    expect(price()).toEqual([260, 1000]);              // 33 points at 8, 50 points at 20
    expect(refused(s, { type: 'repairShip', shipId: adder.id })).toMatch(/costs 260 salvage/);
    s.salvage = 300;
    go(s, { type: 'repairShip', shipId: adder.id });
    expect([adder.condition, adder.repairs, s.salvage, s.stats.shipsRepaired]).toEqual([100, 1, 40, 1]);
    expect(refused(s, { type: 'repairShip', shipId: adder.id })).toMatch(/needs no repair/);
    adder.condition = 67;
    expect(price()[0]).toBe(290);                      // a tenth more for the second repair
    s.bay.levels.maintenance = 2;
    expect(price()).toEqual([200, 700]);               // 30% off
  });
  it('a hull can be scrapped for a little salvage', () => {
    const s = withBay();
    const python = ship(s, 'python');
    const out = ship(s, 'eagle', { status: 'out' });
    go(s, { type: 'scrapShip', shipId: python.id });
    expect([s.salvage, s.ships.length, s.stats.shipsScrapped]).toEqual([300, 1, 1]);
    expect(s.wall).toHaveLength(0);
    expect(refused(s, { type: 'scrapShip', shipId: out.id })).toMatch(/not in the hangar/);
  });
});

describe('gear: a weapon and a suit for each agent', () => {
  it('a grade costs salvage, three hundred times the grade, up to what the gear track allows', () => {
    const s = withBay();
    const a = agent(s);
    expect(view(s).agents[0].gear.weapon).toEqual({ grade: 1, damaged: false, max: 2, nextPrice: 600, repairPrice: null });
    expect(refused(s, { type: 'buyGear', agentId: a.id, piece: 'weapon' })).toMatch(/Grade 2 costs 600 salvage/);
    s.salvage = 2000;
    go(s, { type: 'buyGear', agentId: a.id, piece: 'weapon' });
    expect([a.gear.weapon.grade, s.salvage]).toEqual([2, 1400]);
    expect(refused(s, { type: 'buyGear', agentId: a.id, piece: 'weapon' })).toMatch(/Grade 2 is as far as the quartermaster goes/);
    s.bay.levels.gear = 1;
    go(s, { type: 'buyGear', agentId: a.id, piece: 'weapon' });
    expect([a.gear.weapon.grade, s.salvage]).toEqual([3, 500]);
    expect(refused(s, { type: 'buyGear', agentId: a.id, piece: 'helmet' })).toMatch(/weapon or the suit/);
    expect(R.GEAR.maxByLevel).toEqual([2, 3, 4, 5]);
  });
  it('the weapon of whoever does the main skill adds to on-foot work; a damaged one adds nothing', () => {
    const s = withBay();
    const lead = agent(s, 'enforcer', { combat: 300 }, { gear: { weapon: { grade: 3, damaged: false }, suit: { grade: 1, damaged: false } } });
    const other = agent(s, 'spy', { combat: 100 }, { gear: { weapon: { grade: 5, damaged: false }, suit: { grade: 1, damaged: false } } });
    const onFootJob = { kind: 'onfoot_massacre', risk: 'medium', level: 3 };
    expect(teamOdds(s, onFootJob, [other, lead], [{ hull: 'adder' }]).parts.gear).toBe(0.03);   // the lead's grade 3, not the tag-along's 5
    expect(teamOdds(s, { kind: 'ship_massacre', risk: 'medium', level: 3 }, [lead], [{ hull: 'eagle' }]).parts.gear).toBe(0);
    lead.gear.weapon.damaged = true;
    expect(teamOdds(s, onFootJob, [other, lead], [{ hull: 'adder' }]).parts.gear).toBe(0);
  });
  it('a suit cuts its wearer\'s chance of injury a tenth a grade', () => {
    const hurt = (grade) => {
      const c = firstRun({ prep: ({ a, b }) => { a.gear.suit.grade = grade; b.gear.suit.grade = grade; } }, (m) => m.track.out === 'hot' && !m.result.failed);
      return r3(rollOf(c.s, `${c.b.name} injured`).chance / steadyOf(c.m)); // the pilot's part is tested on its own
    };
    // the Spy, not on the riskiest job, at the job's level: the plain medium-risk chance
    expect(hurt(1)).toBe(R.HARM.injury.medium);
    expect(hurt(3)).toBe(r3(R.HARM.injury.medium * 0.8));
    expect(hurt(5)).toBe(r3(R.HARM.injury.medium * 0.6));
  });
  it('a failed job can cost a piece of gear even with a clean way out; a won one only when the way out goes wrong', () => {
    const failedClean = firstRun({}, (m) => m.result.failed && m.track.out === 'clean');
    expect(rollOf(failedClean.s, "'s gear damaged").chance).toBe(R.GEAR.damage.failed);
    const wonHot = firstRun({}, (m) => m.result.success && m.track.out === 'hot');
    expect(rollOf(wonHot.s, "'s gear damaged").chance).toBe(R.GEAR.damage.badExit);
    const wonClean = firstRun({}, (m) => m.result.success && m.track.out === 'clean');
    expect(rollOf(wonClean.s, "'s gear damaged")).toBeUndefined();
  });
  it('damaged gear does nothing until it is repaired, for a hundred salvage a grade', () => {
    const c = crew(7, { prep: ({ a }) => { a.gear.weapon.grade = 2; } });
    const m = home(c.s, c.team, { success: false, gearDamage: [{ agentId: c.a.id, piece: 'weapon' }] });
    collect(c.s, m);
    expect(c.a.gear.weapon.damaged).toBe(true);
    expect(said(m)).toMatch(/'s weapon was damaged when the mission failed\. It does nothing for them until it is repaired\./);
    expect(view(c.s).agents[0].gear.weapon).toMatchObject({ damaged: true, nextPrice: null, repairPrice: 200 });
    expect(refused(c.s, { type: 'buyGear', agentId: c.a.id, piece: 'weapon' })).toMatch(/needs repairing first/);
    c.s.salvage = 200;
    go(c.s, { type: 'repairGear', agentId: c.a.id, piece: 'weapon' });
    expect([c.a.gear.weapon.damaged, c.s.salvage]).toEqual([false, 0]);
    expect(c.s.stats).toMatchObject({ gearDamaged: 1, gearRepaired: 1 });
  });
});

describe('heat: how hot an agent is running', () => {
  /** What a mission should have put on an agent, from what happened on it. */
  const expected = (m, id, flashy = false, cut = 0) => {
    const high = isHighProfile(m.kind, m.risk);
    const h = (high ? 1 + (id === m.riskiest ? 1 : 0) : 0) + (m.result.failed ? 2 : 0) + (m.track.in === 'seen' ? 1 : 0) + (flashy ? 1 : 0);
    return Math.max(0, h - cut);
  };
  it('loud work and high-risk work are high profile; quiet low-risk work is not', () => {
    expect(isHighProfile('onfoot_massacre', 'low')).toBe(true);
    expect(isHighProfile('heist', 'high')).toBe(true);
    expect(isHighProfile('heist', 'medium')).toBe(false);
    expect(view(board(crew().s, 'heist', 'high', 2)).board.offers[0].profile).toBe('high');
    expect(view(board(crew().s, 'heist', 'low', 2)).board.offers[0].profile).toBe('quiet');
  });
  it('a mission heats everyone on it: for high-profile work, for the riskiest part of it, for being seen, and most for a failed job', () => {
    const seen = new Set();
    for (const [kind, risk] of [['heist', 'medium'], ['onfoot_massacre', 'medium'], ['heist', 'high']]) {
      for (let seed = 1; seed <= 40; seed++) {
        const c = crew(seed, { kind, risk });
        const m = play(c.s, c.team);
        for (const id of [c.a.id, c.b.id]) { expect(m.result.heat[id]).toBe(expected(m, id)); seen.add(m.result.heat[id]); }
      }
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('a flashy hull adds a degree for those aboard, and a cover track takes one off every mission', () => {
    const flashy = firstRun({ kind: 'onfoot_massacre', prep: (c) => { c.x.hull = 'corsair'; } }, () => true);
    expect(flashy.m.result.heat[flashy.b.id]).toBe(expected(flashy.m, flashy.b.id, true));
    const covered = firstRun({ kind: 'onfoot_massacre', prep: (c) => { c.s.bay.levels.cover = 2; } }, () => true);
    expect(covered.m.result.heat[covered.a.id]).toBe(expected(covered.m, covered.a.id, false, 1));
  });
  it('lands at the debrief and shows on the agent', () => {
    const c = crew();
    const m = home(c.s, c.team, { heat: { [c.a.id]: 4, [c.b.id]: 1 } });
    collect(c.s, m);
    expect(view(c.s).agents.map((a) => a.heat)).toEqual([4, 1]);
    c.a.heat = 9;
    board(c.s, 'heist');
    collect(c.s, home(c.s, c.team, { heat: { [c.a.id]: 4 } }));
    expect(c.a.heat).toBe(R.HEAT.max);
  });
  it('cools a degree each time an agent sits a bay action out, and a degree when the day turns', () => {
    const s = withBay();
    const sitter = agent(s, 'spy', { tech: 200 }, { heat: 5 });
    const goer = agent(s, 'lifter', { stealth: 200 }, { heat: 5 });
    const x = ship(s, 'adder');
    redock(s);
    go(s, { type: 'passMission' });
    expect([sitter.heat, goer.heat]).toEqual([4, 4]);
    redock(s);
    board(s, 'heist', 'low', 2);
    go(s, { type: 'sendTeam', ...teamOf([[goer, x]]) });
    expect([sitter.heat, goer.heat]).toEqual([4, 4]); // more teams could still go from this dock (1.83.0)
    go(s, { type: 'undock' });
    expect([sitter.heat, goer.heat]).toEqual([3, 4]); // out on a job is not resting
    go(s, { type: 'tick' });
    expect([sitter.heat, goer.heat]).toEqual([2, 4]);
    s.bay.levels.cover = 3;
    sitter.heat = 5;
    redock(s);
    go(s, { type: 'passMission' });
    expect(sitter.heat).toBe(2); // three degrees an action with the keeper's best cover
  });
  it('past two degrees it costs the team on the way in and out, a point a degree, capped', () => {
    const s = withBay();
    const offer = { kind: 'heist', risk: 'medium', level: 1 };
    const at = (...heats) => transitOdds(s, offer, heats.map((heat) => ({ spec: 'spy', skills: { piloting: 100 }, heat })), [{ hull: 'sidewinder' }]).parts.heat;
    expect(at(0)).toBe(0);
    expect(at(2)).toBe(0);
    expect(at(5)).toBe(-0.03);
    expect(at(10)).toBe(-0.08);
    expect(at(10, 10, 10)).toBe(-0.12);
    expect(teamOdds(s, offer, [{ spec: 'spy', skills: {}, heat: 10 }], [{ hull: 'sidewinder' }]).parts).not.toHaveProperty('heat');
  });
});

describe('arrests', () => {
  it('when a way out goes wrong, the hotter an agent runs the likelier they are picked up, and more so after a failed job', () => {
    const picked = (heat, failed) => {
      const c = firstRun({ prep: ({ b }) => { b.heat = heat; } }, (m) => m.track.out === 'hot' && m.result.failed === failed);
      return { chance: rollOf(c.s, `${c.b.name} picked up`).chance, added: c.m.result.heat[c.b.id] };
    };
    const cool = picked(0, false);
    expect(cool.chance).toBe(r3(R.HEAT.arrest.base + R.HEAT.arrest.perDegree * cool.added));
    const hot = picked(6, false);
    expect(hot.chance).toBe(r3(R.HEAT.arrest.base + R.HEAT.arrest.perDegree * (6 + hot.added)));
    const blown = picked(6, true);
    expect(blown.chance).toBe(r3((R.HEAT.arrest.base + R.HEAT.arrest.perDegree * (6 + blown.added)) * R.HEAT.arrest.failed));
    const clean = firstRun({}, (m) => m.track.out === 'clean');
    expect(rollOf(clean.s, 'picked up')).toBeUndefined();
  });
  const heldCrew = (over = {}) => {
    const c = crew(7, over);
    const m = home(c.s, c.team, { harm: true, arrested: [c.b.id], exposure: R.EXPOSURE.arrest });
    collect(c.s, m);
    return { ...c, m };
  };
  it('an agent who is picked up is held: off the board, and the bay more exposed', () => {
    const c = heldCrew();
    expect(c.b.status).toBe('held');
    expect(said(c.m)).toMatch(/was picked up on the way out and is being held/);
    expect([c.b.record.arrests, c.s.stats.arrests, c.s.bay.exposure]).toEqual([1, 1, 5]);
    expect(view(c.s).agents[1]).toMatchObject({ status: 'held', held: { kind: 'Heist', bail: 1 } });
    board(c.s, 'heist');
    expect(refused(c.s, { type: 'sendTeam', ...teamOf([[c.b, c.x]]) })).toMatch(/is not ready/);
  });
  it('bail is a coin, two after high-risk work, and one less with an Advocate ready', () => {
    const c = heldCrew();
    c.s.coins = 0;
    expect(refused(c.s, { type: 'bail', agentId: c.b.id })).toMatch(/Bail for Agent a\d+ is 1 coin/);
    c.b.held.highRisk = true;
    expect(view(c.s).agents[1].held.bail).toBe(2);
    const advocate = agent(c.s, 'advocate', { politics: 200 });
    expect(view(c.s).agents[1].held.bail).toBe(1);
    advocate.status = 'injured';
    expect(view(c.s).agents[1].held.bail).toBe(2);
    c.s.coins = 2;
    go(c.s, { type: 'bail', agentId: c.b.id });
    expect([c.b.status, c.b.held, c.s.coins, c.s.stats.bails]).toEqual(['ready', null, 0, 1]);
    expect(c.b.ribbons).toContain('walked');
    expect(c.b.mood).toBeGreaterThan(0);
    expect(refused(c.s, { type: 'bail', agentId: c.b.id })).toMatch(/Nobody by that name is being held/);
  });
  it('while someone is held the board carries a breakout for them; winning it brings them home', () => {
    const c = heldCrew();
    redock(c.s);
    const offers = c.s.board.offers;
    expect(offers).toHaveLength(R.INTEL.offers[0]);
    const index = offers.findIndex((o) => o.kind === 'breakout');
    expect(offers[index].target).toBe(c.b.id);
    expect(view(c.s).board.offers[index]).toMatchObject({ special: 'breakout', target: c.b.name, salvage: 0, coinChance: 0, profile: 'high' });
    c.s.board.offers = [offers[index]];
    const m = home(c.s, teamOf([[c.a, c.x]]));
    collect(c.s, m);
    expect(c.b.status).toBe('ready');
    expect(said(m)).toMatch(new RegExp(`${c.b.name} is out, and home\\.`));
    expect(c.s.stats.breakouts).toBe(1);
    expect(c.b.ribbons).toContain('walked');
  });
  it('a failed breakout leaves them where they are, and bailing them takes the breakout off the board', () => {
    const c = heldCrew();
    redock(c.s);
    c.s.board.offers = c.s.board.offers.filter((o) => o.kind === 'breakout');
    const m = home(c.s, teamOf([[c.a, c.x]]), { success: false });
    collect(c.s, m);
    expect(c.b.status).toBe('held');
    expect(said(m)).toMatch(/is still being held/);
    redock(c.s);
    expect(c.s.board.offers.some((o) => o.kind === 'breakout')).toBe(true);
    c.s.coins = 1;
    go(c.s, { type: 'bail', agentId: c.b.id });
    expect(c.s.board.offers.some((o) => o.kind === 'breakout')).toBe(false);
  });
  it('someone who is held may talk when the day turns, and that exposes the bay', () => {
    let talked = null;
    for (let seed = 1; seed <= 200 && !talked; seed++) {
      const s = withBay(seed);
      agent(s, 'spy', {}, { status: 'held', held: { day: 0, highRisk: false, kind: 'Heist' } });
      go(s, { type: 'tick' });
      if (s.stats.talks) talked = s;
    }
    expect(talked.bay.exposure).toBe(R.EXPOSURE.talk);
    expect(feed(talked)).toMatch(/has been talking to the people holding them/);
    expect(rollOf(talked, 'held: talks').chance).toBe(R.EXPOSURE.talkChance);
  });
});

describe('exposure: how close Bay 42a is to being found', () => {
  it('a mission adds to it for high-profile work, flashy hulls and arrests, and most for a failed job', () => {
    const seen = new Set();
    for (const [kind, risk, hull] of [['heist', 'medium', 'adder'], ['onfoot_massacre', 'medium', 'adder'], ['heist', 'high', 'corsair']]) {
      for (let seed = 1; seed <= 40; seed++) {
        const c = crew(seed, { kind, risk, prep: (y) => { y.x.hull = hull; } });
        const m = play(c.s, c.team);
        const high = isHighProfile(kind, risk);
        const want = (high ? 1 : 0) + (hull === 'corsair' ? 1 : 0) + m.result.arrested.length * 5 + (m.result.failed ? 4 + (high ? 4 : 0) : 0);
        expect(m.result.exposure).toBe(want);
        seen.add(m.result.failed ? 'failed' : 'won');
      }
    }
    expect(seen.size).toBe(2);
  });
  it('lands at the debrief, eases a little each day, and reads as low, rising, high or critical', () => {
    const c = crew();
    collect(c.s, home(c.s, c.team, { success: false, exposure: 8 }));
    expect(c.s.bay.exposure).toBe(8);
    go(c.s, { type: 'tick' });
    expect(c.s.bay.exposure).toBe(7);
    c.s.bay.levels.cover = 3;
    go(c.s, { type: 'tick' });
    expect(c.s.bay.exposure).toBe(3);
    const band = (value) => { c.s.bay.exposure = value; return view(c.s).bay.exposure.band; };
    expect([0, 24, 25, 49, 50, 74, 75, 99].map(band)).toEqual(['low', 'low', 'rising', 'rising', 'high', 'high', 'critical', 'critical']);
  });
  it('crossing into critical is said aloud, once', () => {
    const c = crew();
    c.s.bay.exposure = 70;
    collect(c.s, home(c.s, c.team, { success: false, exposure: 8 }));
    expect(feed(c.s)).toMatch(/Bay 42a is close to being found\. Go dark, or get a cover-up done/);
    const lines = c.s.feed.length;
    board(c.s, 'heist');
    collect(c.s, home(c.s, c.team, { success: false, exposure: 8 }));
    expect(c.s.feed.slice(lines).map((f) => f.text).join(' ')).not.toMatch(/close to being found/);
  });
  it('going dark cuts it by two fifths and shuts the bay for two daily ticks', () => {
    const c = crew();
    c.s.bay.exposure = 80;
    go(c.s, { type: 'goDark' });
    expect([c.s.bay.exposure, c.s.board, c.s.bay.actionsLeft]).toEqual([48, null, 0]);
    expect(refused(c.s, { type: 'goDark' })).toMatch(/already dark/);
    redock(c.s);
    expect(view(c.s).board).toEqual({ offers: [], reason: 'Bay 42a is dark: no work starts here until it reopens.', sending: false });
    expect(view(c.s).bay.dark).toEqual({ untilDay: 2, ticksLeft: 2 });
    go(c.s, { type: 'tick' });
    redock(c.s);
    expect(c.s.board).toBeNull();
    go(c.s, { type: 'tick' });
    expect(feed(c.s)).toMatch(/Bay 42a is open again/);
    redock(c.s);
    expect(c.s.board.offers.length).toBeGreaterThan(0);
    expect(c.s.stats.wentDark).toBe(1);
  });
  it('a team already out still comes home to a dark bay', () => {
    const c = crew();
    go(c.s, { type: 'sendTeam', ...c.team }, { type: 'goDark' });
    const m = c.s.missions[0];
    for (let i = 0; i < 200 && m.status === 'out'; i++) { if (m.pending) go(c.s, { type: 'decide', missionId: m.id, choice: PLAIN[m.pending.key] }); else go(c.s, mins(1)); }
    redock(c.s);
    collect(c.s, m);
    expect(m.status).toBe('collected');
  });
  it('at a hundred the bay is found: the roster scatters and the hangar is seized, and the coins and salvage stay', () => {
    const c = crew();
    c.s.bay.exposure = 97;
    c.s.coins = 12; c.s.salvage = 700;
    const m = home(c.s, c.team, { success: false, exposure: 5 });
    collect(c.s, m);
    expect([c.s.bay, c.s.agents.length, c.s.ships.length, c.s.board]).toEqual([null, 0, 0, null]);
    expect([c.s.coins, c.s.salvage, c.s.stats.baysLost]).toEqual([12, 700, 1]);
    expect(c.s.wall[0]).toMatchObject({ kind: 'bay', name: `Bay 42a at ${PORT}`, text: 'Found and shut down. 2 agents scattered, 1 ship seized.' });
    const v = view(c.s);
    expect([v.bay, v.agents, v.board.reason]).toEqual([null, [], 'The board comes with Bay 42a.']);
    expect(v.missions.map((x) => x.status)).toEqual(['collected']);
    // it can be bought again, from nothing
    go(c.s, { type: 'buyBay' });
    expect(c.s.bay).toMatchObject({ exposure: 0, levels: { training: 0, cover: 0 } });
  });
  it('a hot agent, or an exposed bay, puts a cover-up on the board; winning it cools everyone and the bay', () => {
    const c = crew(7, { prep: ({ a }) => { a.heat = R.HEAT.coverupAt; } });
    c.s.board = null;
    redock(c.s);
    const index = c.s.board.offers.findIndex((o) => o.kind === 'coverup');
    expect(index).toBeGreaterThanOrEqual(0);
    c.s.board.offers = [c.s.board.offers[index]];
    c.b.heat = 1;
    c.s.bay.exposure = 40;
    const m = home(c.s, c.team);
    collect(c.s, m);
    expect([c.a.heat, c.b.heat, c.s.bay.exposure, c.s.stats.coverups]).toEqual([R.HEAT.coverupAt - 3, 0, 25, 1]);
    expect(said(m)).toMatch(/every agent runs 3 degrees cooler, and Bay 42a is less exposed/);
    const exposed = crew();
    exposed.s.bay.exposure = R.EXPOSURE.coverupAt;
    exposed.s.board = null;
    redock(exposed.s);
    expect(exposed.s.board.offers.some((o) => o.kind === 'coverup')).toBe(true);
    const calm = crew();
    calm.s.board = null;
    redock(calm.s);
    expect(calm.s.board.offers.some((o) => R.MISSIONS[o.kind].special)).toBe(false);
  });
});

describe('injuries', () => {
  it('an agent under the job is likelier to be hurt, 15% a rank; one over it, less', () => {
    // as the pilot leaves it too (1.77.0); 95% is as likely as it gets
    const hurt = (level, under) => {
      const c = firstRun({ level }, (m) => m.track.out === 'hot' && !m.result.failed);
      expect(rollOf(c.s, `${c.b.name} injured`).chance).toBe(r3(Math.min(0.95, R.HARM.injury.medium * under * steadyOf(c.m))));
    };
    hurt(2, 1);      // the Spy holds the third rank in Tech: at the job
    hurt(4, 1.3);    // two ranks under
    hurt(0, 0.7);    // two over
    hurt(10, 2.2);   // eight under
    expect([R.HARM.gapFloor, R.HARM.gapCeiling]).toEqual([0.4, 2.5]);
  });
  it('the doctor has an agent back on their feet for a coin', () => {
    const s = withBay();
    const a = agent(s, 'spy', {}, { status: 'injured', injuredDay: 0, injuredAtDock: 0 });
    s.coins = 0;
    expect(refused(s, { type: 'doctor', agentId: a.id })).toMatch(/The doctor costs 1 coin/);
    s.coins = 1;
    go(s, { type: 'doctor', agentId: a.id });
    expect([a.status, s.coins]).toEqual(['ready', 0]);
    expect(refused(s, { type: 'doctor', agentId: a.id })).toMatch(/Nobody by that name is injured/);
  });
  it('with a medical track an injury ends after so many docks at the bay, when that comes before the daily tick', () => {
    const c = crew();
    c.s.bay.levels.medical = 1;
    const m = home(c.s, c.team, { harm: true, injured: [c.a.id] });
    collect(c.s, m);
    expect(said(m)).toMatch(/out until the doctor is done with them, or the next daily tick/);
    expect(view(c.s).agents[0].healsInDocks).toBe(6);
    for (let i = 0; i < 5; i++) redock(c.s);
    expect([c.a.status, view(c.s).agents[0].healsInDocks]).toEqual(['injured', 1]);
    go(c.s, dockLead); // a quick relaunch is not another dock
    expect(c.a.status).toBe('injured');
    redock(c.s);
    expect(c.a.status).toBe('ready');
    expect(R.MEDICAL.bayDocks).toEqual([null, 6, 4, 2]);
  });
});

describe('mood', () => {
  // One bay action goes by with a team leaving and the agent under test left at the bay (1.77.0: passing on the board
  // is no longer being left behind). It is felt when the commander leaves the dock (1.83.0).
  const pass = (s) => {
    go(s, mins(6), dockLead);
    const goer = agent(s, 'lifter', { stealth: 300, piloting: 300 });
    const x = ship(s, 'adder');
    board(s, 'heist', 'low', 0);
    go(s, { type: 'sendTeam', ...teamOf([[goer, x]]) }, { type: 'undock' });
  };
  it('an ambitious agent left at the bay sours, gives notice, and in the end goes their own way', () => {
    const s = withBay();
    const a = agent(s, 'spy', { tech: 200 }, { traits: { ambition: 3, pride: 0, grudge: 3, nerve: 3 } });
    const moods = [];
    for (let i = 0; i < 5; i++) { pass(s); moods.push(a.mood); }
    expect(moods).toEqual([-12, -24, -36, -48, -60]); // twelve a time, and none of it eases while it goes on
    expect(view(s).agents[0]).toMatchObject({ mood: 'sour', notice: true }); // sour from the third, notice three actions on
    expect(feed(s)).toMatch(/has given notice/);
    pass(s); pass(s);
    expect(s.agents.includes(a)).toBe(true);
    pass(s);
    expect(s.agents.includes(a)).toBe(false);
    expect(s.wall[0]).toMatchObject({ kind: 'left', detail: 'Spy' });
    expect(s.stats.left).toBe(1);
  });
  it('the less ambitious take longer, and someone with no ambition never minds', () => {
    const s = withBay();
    const mild = agent(s, 'spy', {}, { traits: { ambition: 1, pride: 0, grudge: 0, nerve: 3 } });
    const steady = agent(s, 'spy', {}, { traits: { ambition: 0, pride: 0, grudge: 3, nerve: 3 } });
    for (let i = 0; i < 8; i++) pass(s);
    expect([mild.mood, view(s).agents[0].mood, steady.mood]).toEqual([-32, 'content', 0]);
    pass(s);
    expect(view(s).agents[0].mood).toBe('sour');
    for (let i = 0; i < 30; i++) pass(s);
    expect([steady.mood, steady.notice]).toEqual([0, null]);
  });
  it('a grievance eases once its cause stops, quickly for some and slowly for those who hold a grudge', () => {
    const eased = (grudge) => {
      const s = withBay();
      const a = agent(s, 'spy', {}, { traits: { ambition: 0, pride: 0, grudge, nerve: 3 }, mood: -30 });
      pass(s);
      return a.mood;
    };
    expect([0, 1, 2, 3].map(eased)).toEqual([-18, -22, -25, -28]);
  });
  it('being sent pleases the ambitious, the riskiest job most; notice is withdrawn when they come round', () => {
    const s = withBay();
    const a = agent(s, 'lifter', { stealth: 250, piloting: 150 }, { traits: { ambition: 3, pride: 0, grudge: 3, nerve: 3 }, mood: -60, sourFor: 3, notice: { left: 2, day: 0 } });
    const x = ship(s, 'sidewinder');
    board(s, 'heist', 'low', 2);
    go(s, { type: 'sendTeam', ...teamOf([[a, x]]) });
    expect(a.mood).toBe(-60 + 2 + 18 + 18);
    expect(a.notice).toBeNull();
    expect(feed(s)).toMatch(/has come round, and is staying/);
  });
  it('the ship-proud care what they are given to fly', () => {
    const feel = (hull, kind = 'heist', condition = 100) => {
      const s = withBay();
      const a = agent(s, 'lifter', { stealth: 250, piloting: 150 }, { traits: { ambition: 0, pride: 3, grudge: 0, nerve: 3 } });
      const x = ship(s, hull, { condition });
      board(s, kind, 'low', 2);
      go(s, { type: 'sendTeam', ...teamOf([[a, x]]) });
      return a.mood;
    };
    expect(feel('sidewinder')).toBe(0);                    // a plain hull, neither here nor there
    expect(feel('adder')).toBe(12);                        // the right hull for a quiet way in
    expect(feel('eagle')).toBe(-18);                       // the wrong one
    expect(feel('python')).toBe(18);                       // two tiers up
    expect(feel('corsair')).toBe(30);                      // two tiers up, and the right kind
    expect(feel('sidewinder', 'smuggling')).toBe(0);       // a general hull is never the wrong hull (1.79.0)
    expect(feel('eagle', 'smuggling')).toBe(-18);          // the opposite kind, on a job that wants a smuggler
    expect(feel('sidewinder', 'heist', 40)).toBe(-15);     // a damaged ship
  });
  it('a pleased agent works half a rank above themselves, and a sour one a rank below', () => {
    const s = withBay();
    const offer = { kind: 'heist', risk: 'medium', level: 2 };
    const main = (mood) => teamOdds(s, offer, [{ id: 'x', spec: 'lifter', skills: { stealth: 200 }, mood }], [{ hull: 'adder' }]).parts.main;
    expect(main(0)).toBe(0);       // content, and at the job
    expect(main(40)).toBe(0.02);   // half a rank up: two points
    expect(main(-40)).toBe(-0.04); // a rank down: four
    expect(teamOdds(s, offer, [{ id: 'x', spec: 'lifter', skills: { stealth: 200 }, mood: 40 }], [{ hull: 'adder' }]).parts).not.toHaveProperty('mood');
  });
  it('results move it: a win lifts, and a failed job, an injury or an arrest weigh most on the nervous', () => {
    const after = (nerve, over) => {
      const c = crew(7, { prep: ({ a }) => { a.traits = { ambition: 0, pride: 0, grudge: 0, nerve }; } });
      collect(c.s, home(c.s, c.team, over(c)));
      return c.a.mood;
    };
    expect(after(3, () => ({}))).toBe(5);
    expect(after(3, () => ({ success: false }))).toBe(-2);
    expect(after(0, () => ({ success: false }))).toBe(-8);
    expect(after(0, (c) => ({ harm: true, injured: [c.a.id] }))).toBe(5 - 16);
    expect(after(3, (c) => ({ harm: true, injured: [c.a.id] }))).toBe(5 - 4);
    expect(after(0, (c) => ({ harm: true, arrested: [c.a.id] }))).toBe(5 - 24);
  });
  it('the nervous fret while the bay is exposed', () => {
    const s = withBay();
    const nervy = agent(s, 'spy', {}, { traits: { ambition: 0, pride: 0, grudge: 3, nerve: 0 } });
    const steady = agent(s, 'spy', {}, { traits: { ambition: 0, pride: 0, grudge: 3, nerve: 3 } });
    s.bay.exposure = 60;
    pass(s);
    expect([nervy.mood, steady.mood]).toEqual([-3, 0]);
  });
});

describe('tenure: an agent\'s time at the bay', () => {
  it('someone near the end says so, three times, and then stands down', () => {
    const s = withBay();
    const a = agent(s, 'spy', {}, { tenure: { kind: 'missions', at: 12, said: [] } });
    const after = (missions) => { a.record.missions = missions; const lines = []; const done = tenureCheck(s, a, lines); return { lines, done }; };
    expect(after(1).lines).toEqual([]);
    expect(after(2).lines[0]).toMatch(/has started talking about what comes after this work/);
    expect(after(3).lines).toEqual([]);
    expect(after(7).lines[0]).toMatch(/a handful of missions left in them/);
    expect(after(11).lines[0]).toMatch(/the next mission is their last/);
    const last = after(12);
    expect(last.done).toBe(true);
    expect(last.lines[0]).toMatch(/has done what they came to do, and is standing down/);
    expect(a.status).toBe('veteran');
    expect(R.TENURE.missions).toEqual([80, 250]);
  });
  it('someone here for good never stands down', () => {
    const s = withBay();
    const a = agent(s, 'spy', {}, { record: { missions: 5000, successes: 0, riskiest: 0, injuries: 0, arrests: 0 } });
    expect(tenureCheck(s, a, [])).toBe(false);
    expect(a.status).toBe('ready');
  });
  const veteranAt = (over = {}) => {
    const s = withBay();
    const a = agent(s, 'enforcer', { combat: 720, stealth: 300, piloting: 250 }, { status: 'veteran', record: { missions: 120, successes: 90, riskiest: 60, injuries: 2, arrests: 0 }, ...over });
    s.coins = 3;
    return { s, a };
  };
  it('a veteran can walk, with a place on the wall', () => {
    const { s, a } = veteranAt();
    expect(refused(s, { type: 'veteran', agentId: a.id, choice: 'sing' })).toMatch(/not one of the choices/);
    go(s, { type: 'veteran', agentId: a.id, choice: 'walk' });
    expect(s.agents).toHaveLength(0);
    expect(s.wall[0]).toMatchObject({ kind: 'retired', detail: 'Enforcer', text: 'Stood down with their work done. 120 missions, 90 won.' });
  });
  it('or stay on as the 07: off the roster, a coin a job, fading without work and sharp again with it', () => {
    const { s, a } = veteranAt();
    go(s, { type: 'veteran', agentId: a.id, choice: 'reserve' });
    expect([s.coins, a.reserve, a.status]).toEqual([2, true, 'ready']);
    expect(view(s).agents[0]).toMatchObject({ reserve: true, mood: 'content' });
    for (let i = 0; i < R.INTEL.roster[0]; i++) agent(s, 'spy'); // the roster is full without counting them
    expect(s.agents).toHaveLength(4);
    const other = veteranAt().a; other.id = 'other'; s.agents.push(other);
    expect(refused(s, { type: 'veteran', agentId: 'other', choice: 'reserve' })).toMatch(/already has its 07/);
    s.agents.pop();
    // two actions sat out: two points off every skill each time
    redock(s); go(s, { type: 'passMission' }); redock(s); go(s, { type: 'passMission' });
    expect([a.skills.combat, a.skills.stealth]).toEqual([716, 296]);
    // a job costs a coin, brings the edge back (never past what they retired with), and earns the Martini
    const x = ship(s, 'sidewinder');
    redock(s);
    board(s, 'onfoot_massacre', 'low', 5);
    const team = teamOf([[a, x]]);
    expect(preview(s, team).fee).toBe(1);
    const m = home(s, team);
    expect(s.coins).toBe(1);
    expect(s.ledger.some((l) => /The 07 on an on-foot massacre mission/.test(l.why))).toBe(true);
    collect(s, m);
    expect([a.skills.combat, a.skills.stealth]).toEqual([720, 300]);
    expect(a.ribbons).toContain('martini');
    s.coins = 0;
    board(s, 'onfoot_massacre', 'low', 5);
    expect(refused(s, { type: 'sendTeam', ...team })).toMatch(/The 07 costs 1 coin a mission/);
  });
  it('or become the bay\'s master: everyone works a rank higher in their best skill', () => {
    const { s, a } = veteranAt();
    const rookie = agent(s, 'marksman', { combat: 250 });
    const offer = { kind: 'onfoot_massacre', risk: 'medium', level: 2 };
    expect(view(s).bay.master).toMatchObject({ keeper: true, lift: false });
    const before = teamOdds(s, offer, [rookie], [{ hull: 'sidewinder' }]).parts.main;
    go(s, { type: 'veteran', agentId: a.id, choice: 'master' });
    expect(s.agents.map((x) => x.id)).toEqual([rookie.id]);
    expect(view(s).bay.master).toMatchObject({ keeper: false, lift: true, skill: 'combat', skillName: 'Combat', rankName: 'Deadeye' });
    expect([rankOf(rookie.skills.combat), effRank(s, rookie, 'combat'), effRank(s, rookie, 'stealth')]).toEqual([2, 3, 0]);
    expect(teamOdds(s, offer, [rookie], [{ hull: 'sidewinder' }]).parts.main).toBe(r3(before + R.ODDS.perRankMain));
    expect(view(s).agents[0].skills.map((k) => k.lift)).toEqual([1, 0, 0, 0, 0]);
    // the next master takes the role over, and the old one goes to the wall
    const next = agent(s, 'spy', { tech: 900 }, { status: 'veteran' });
    go(s, { type: 'veteran', agentId: next.id, choice: 'master' });
    expect(s.bay.master.skill).toBe('tech');
    expect(s.wall[0]).toMatchObject({ kind: 'retired', detail: 'Master of Combat' });
  });
});

describe('Bay 42a\'s levels', () => {
  it('eight tracks, three levels each, for three, five and eight coins', () => {
    const s = withBay();
    s.coins = 20;
    const tracks = view(s).bay.tracks;
    expect(tracks.map((t) => t.id)).toEqual(R.TRACK_IDS);
    expect(tracks.every((t) => t.lines.length === 4 && t.lines.every((line) => line.length > 10))).toBe(true);
    expect(tracks.find((t) => t.id === 'maintenance')).toMatchObject({ canBuy: false, reason: 'Needs an Operation Runner (the ships track).' });
    expect(refused(s, { type: 'buyLevel', track: 'maintenance' })).toMatch(/needs an Operation Runner first/);
    expect(refused(s, { type: 'buyLevel', track: 'catering' })).toMatch(/not one of the bay's tracks/);
    go(s, { type: 'buyLevel', track: 'cover' }, { type: 'buyLevel', track: 'cover' }, { type: 'buyLevel', track: 'cover' });
    expect([s.coins, s.bay.levels.cover, s.stats.levelsBought]).toEqual([4, 3, 3]);
    expect(refused(s, { type: 'buyLevel', track: 'cover' })).toMatch(/at its top level/);
    expect(view(s).bay.tracks.find((t) => t.id === 'cover')).toMatchObject({ level: 3, price: null, canBuy: false, reason: null });
    go(s, { type: 'buyLevel', track: 'ships' });
    expect(refused(s, { type: 'buyLevel', track: 'maintenance' })).toMatch(/costs 3 coins/);
    // Short of coins is not a reason the page needs spelled out (1.76.0): the button shows the price, the header the coins.
    expect(view(s).bay.tracks.find((t) => t.id === 'maintenance')).toMatchObject({ canBuy: false, reason: null });
    expect(view(s).bay.tracks.find((t) => t.id === 'training').lines[0]).toBe(`A session teaches ${R.TRAINING.points[0]}% of a rank, up to ${R.TRAINING.rankCap[0]}/10.`);
    go(s, mins(6), dockOther);
    expect(refused(s, { type: 'buyLevel', track: 'gear' })).toMatch(/while docked there/);
  });
  it('intel and roster: more missions on the board, a bigger roster, and at the top two actions a dock', () => {
    const s = withBay();
    for (let i = 0; i < 3; i++) agent(s, 'spy', { tech: 200, piloting: 150 });
    s.candidate = makeCandidate(s);
    s.coins = 5;
    expect(refused(s, { type: 'acceptRecruit' })).toMatch(/The roster holds 3/);
    s.bay.levels.intel = 1;
    go(s, { type: 'acceptRecruit' });
    expect(s.agents).toHaveLength(4);
    redock(s);
    expect(s.board.offers).toHaveLength(4);
    s.bay.levels.intel = 3;
    go(s, { type: 'passMission' });
    redock(s);
    expect([s.board.offers.length, s.bay.actionsLeft]).toEqual([5, 2]);
    expect(view(s).bay.actionNote).toBe('2 actions are open for this dock.');
    const [a, b] = s.agents;
    const x = ship(s, 'adder'); const y = ship(s, 'adder');
    const second = s.board.offers[1].kind;
    go(s, { type: 'sendTeam', ...teamOf([[a, x]]) });
    expect([s.board.offers.length, s.board.offers[0].kind, s.bay.actionsLeft]).toEqual([4, second, 1]);
    go(s, { type: 'sendTeam', ...teamOf([[b, y]]) });
    // Sending teams is one action however many go (1.83.0): the second is still there, for training say.
    expect([s.board.offers.length, s.bay.actionsLeft, s.missions.length]).toEqual([3, 1, 2]);
    expect(view(s).bay.actionNote).toBe('One action is open for this dock.');
  });
});

describe('ribbons, and the one nickname', () => {
  it('come from an agent\'s own record', () => {
    const c = crew(7, { risk: 'high', prep: ({ a }) => { a.record.missions = 9; } });
    const m = home(c.s, c.team);
    collect(c.s, m);
    expect(c.a.ribbons).toEqual(['first', 'ten', 'iron']);
    expect(c.b.ribbons).toEqual(['first']);
    expect(c.a.nickname).toBe('the Closer');
    expect(said(m)).toContain(`earned the Iron ribbon. The bay has started calling ${c.a.name} the Closer.`);
    expect(view(c.s).agents[0]).toMatchObject({ nickname: 'the Closer', ribbons: [{ id: 'first', name: 'First mission' }, { id: 'ten' }, { id: 'iron' }] });
    // a later ribbon that carries a name does not rename them
    c.a.cleanRun = 9;
    board(c.s, 'heist');
    const tenth = home(c.s, c.team);
    tenth.track.out = 'clean';   // the way out is the dice's to decide: this one is made the tenth clean one in a row
    collect(c.s, tenth);
    expect(c.a.ribbons).toContain('ghost');
    expect(c.a.nickname).toBe('the Closer');
  });
  it('a clean run is broken by one bad way out', () => {
    const c = crew(7, { prep: ({ a }) => { a.cleanRun = 9; } });
    const m = play(c.s, c.team);
    redock(c.s);
    m.result = { ...SEALED, day: c.s.clock.day };
    m.track.out = 'hot';
    collect(c.s, m);
    expect([c.a.cleanRun, c.a.ribbons.includes('ghost')]).toEqual([0, false]);
  });
});

describe('letting an agent go', () => {
  it('costs a coin, frees their place on the roster, and is not a loss for the wall', () => {
    const s = withBay();
    const a = agent(s, 'spy');
    const out = agent(s, 'spy', {}, { status: 'out' });
    expect(refused(s, { type: 'dismiss', agentId: out.id })).toMatch(/is out on a mission/);
    s.coins = 0;
    expect(refused(s, { type: 'dismiss', agentId: a.id })).toMatch(/Letting an agent go costs 1 coin/);
    s.coins = 2;
    go(s, { type: 'dismiss', agentId: a.id });
    expect(s.agents.map((x) => x.id)).toEqual([out.id]);
    expect([s.coins, s.wall.length, s.stats.dismissed]).toEqual([1, 0, 1]);
    expect(s.ledger[s.ledger.length - 1]).toMatchObject({ cur: 'coins', delta: -1, why: `Let ${a.name} go` });
    expect(view(s).rules.prices.release).toBe(1);
  });
  it('a veteran who walks, and an agent who leaves by themselves, cost nothing', () => {
    const s = withBay();
    const old = agent(s, 'spy', {}, { status: 'veteran' });
    const coins = s.coins;
    go(s, { type: 'veteran', agentId: old.id, choice: 'walk' });
    expect(s.coins).toBe(coins);
  });
});

describe('the crew\'s shared history', () => {
  const trio = () => {
    const s = withBay();
    const a = agent(s, 'lifter', { stealth: 250, piloting: 150 });
    const b = agent(s, 'spy', { tech: 250, piloting: 150 });
    const c = agent(s, 'marksman', { combat: 250, piloting: 150 });
    const x = ship(s, 'cobra_mk_v');
    const job = (who, over = {}, kind = 'heist') => { board(s, kind); const m = home(s, teamOf(who.map((p) => [p, x]), who[0]), over); collect(s, m); return m; };
    return { s, a, b, c, x, job };
  };
  it('keeps, for every pair, the jobs they have done together and how they went', () => {
    const t = trio();
    t.job([t.a, t.b]);
    t.job([t.a, t.b], { success: false });
    t.job([t.a, t.b, t.c]);
    t.job([t.c]); // alone: nobody to have worked with
    const bonds = view(t.s).crew.bonds;
    expect(bonds.map((b) => [b.a, b.b, b.jobs, b.won, b.failed])).toEqual([
      [t.a.name, t.b.name, 3, 2, 1],
      [t.a.name, t.c.name, 1, 1, 0],
      [t.b.name, t.c.name, 1, 1, 0],
    ]);
    expect(bonds[0].last).toMatchObject({ kind: 'Heist', result: 'won' });
    expect(bonds.every((b) => b.aState === 'here' && b.bState === 'here')).toBe(true);
    expect(view(t.s).crew).toMatchObject({ sent: 4, won: 3, failed: 1, pulledOut: 0, killed: 0 });
  });
  it('a team that was pulled out worked together, and neither won nor failed', () => {
    const t = trio();
    t.job([t.a, t.b], { success: false, aborted: true });
    expect(view(t.s).crew.bonds[0]).toMatchObject({ jobs: 1, won: 0, failed: 0, last: { result: 'pulled out' } });
  });
  it('someone who is gone stays in it, and a veteran made master is marked as the master', () => {
    const t = trio();
    t.job([t.a, t.b, t.c]);
    t.job([t.a, t.b], { dead: null });
    board(t.s, 'heist');
    const fatal = home(t.s, teamOf([[t.a, t.x], [t.b, t.x]], t.a), { harm: true, dead: t.b.id });
    collect(t.s, fatal);
    t.c.status = 'veteran';
    go(t.s, { type: 'veteran', agentId: t.c.id, choice: 'master' });
    const rows = view(t.s).crew.bonds;
    expect(rows.find((b) => b.b === t.b.name && b.a === t.a.name)).toMatchObject({ jobs: 3, aState: 'here', bState: 'gone' });
    expect(rows.find((b) => b.a === t.a.name && b.b === t.c.name)).toMatchObject({ jobs: 1, aState: 'here', bState: 'master' });
    expect(view(t.s).crew.killed).toBe(1);
    expect(t.s.bay.master.id).toBe(t.c.id);
  });
  it('each agent has a record of their own: joining, each job and who it was with, and what it brought', () => {
    const s = withBay(3);
    for (let i = 0; i < 200 && !s.candidate; i++) go(s, mins(6), dockOther);
    s.coins = 5;
    go(s, { type: 'acceptRecruit' });
    expect(s.agents[0].story.map((e) => e.kind)).toEqual(['joined']);
    expect(s.agents[0].story[0].text).toMatch(/^Joined as an? [a-z ]+, bringing the [A-Z][a-z]+ /);
    const t = trio();
    t.a.record.missions = 9;
    const m = t.job([t.a, t.b], { harm: true, injured: [t.b.id], arrested: [t.a.id] }, 'heist');
    expect(m.status).toBe('collected');
    const mine = view(t.s).agents[0];
    expect(mine.story.map((e) => e.kind)).toEqual(['ribbon', 'ribbon', 'held', 'rank', 'job']); // newest first
    expect(mine.story[4].text).toBe(`Heist, medium risk: won, with ${t.b.name}, on the riskiest job.`);
    expect(mine.story[3].text).toBe('Reached Surveyor in Stealth.');
    expect(mine.story[2].text).toBe('Picked up on the way out of a heist mission.');
    expect(mine.story.slice(0, 2).map((e) => e.text).sort()).toEqual(['Earned the First mission ribbon.', 'Earned the Ten missions ribbon.']);
    expect(mine.closest).toEqual({ name: t.b.name, jobs: 1, won: 1, failed: 0 });
    expect(view(t.s).agents[1].story.map((e) => e.text)).toContain('Hurt on the way out of a heist mission.');
    t.s.coins = 2;
    go(t.s, { type: 'bail', agentId: t.a.id });
    expect(view(t.s).agents[0].story[0].text).toBe('Earned the Walked out ribbon.');
    expect(view(t.s).agents[0].story[1].text).toBe('Out on bail.');
    const alone = t.job([t.c]);
    expect(alone.status).toBe('collected');
    expect(view(t.s).agents[2].story.find((e) => e.kind === 'job').text).toBe('Heist, medium risk: won, alone.');
  });
  it('keeps the last forty lines of a record, and shows nothing an agent hides', () => {
    const t = trio();
    for (let i = 0; i < 45; i++) t.job([t.a]);
    expect(t.a.story).toHaveLength(40);
    expect(JSON.stringify(view(t.s).agents.map((x) => x.story))).not.toMatch(/washout|natural|ambition|grudge|nerve|ceiling/i);
  });
});

describe('more than one ship on a ship job', () => {
  const pilot = { spec: 'combat_pilot', skills: { piloting: 400 } };
  const wing = (kind, ...hulls) => teamOdds(run(), { kind, risk: 'medium', level: 4 }, [pilot, pilot, pilot], hulls.map((hull) => ({ hull }))).parts.wing;
  it('each ship after the first adds three points to the job, if it is a fighter or a general hull', () => {
    expect(wing('ship_massacre', 'eagle')).toBe(0);
    expect(wing('ship_massacre', 'eagle', 'eagle')).toBe(0.03);
    expect(wing('ship_massacre', 'eagle', 'sidewinder')).toBe(0.03);
    expect(wing('ship_assassination', 'vulture', 'cobra_mk_v', 'eagle')).toBe(0.06);
    expect(wing('ship_massacre', 'sidewinder', 'sidewinder')).toBe(0.03); // no fighter among them: the wrong hull still costs, the second ship still helps
  });
  it('a cargo hull adds nothing, and other work is no better for a second ship', () => {
    expect(wing('ship_massacre', 'eagle', 'adder')).toBe(0);
    expect(wing('ship_massacre', 'adder', 'type_8', 'corsair')).toBe(0);
    for (const kind of ['heist', 'smuggling', 'onfoot_massacre', 'breakout']) expect(wing(kind, 'eagle', 'eagle')).toBe(0);
    expect(Object.keys(R.MISSIONS).filter((k) => R.MISSIONS[k].wing)).toEqual(['ship_assassination', 'ship_massacre']);
  });
  it('the board says so on those missions, and the read counts it for the team', () => {
    const s = withBay();
    const a = agent(s, 'combat_pilot', { piloting: 450 });
    const b = agent(s, 'combat_pilot', { piloting: 450 });
    const x = ship(s, 'eagle'); const y = ship(s, 'eagle');
    board(s, 'ship_massacre', 'medium', 4);
    expect(view(s).board.offers[0].wing).toBe(true);
    const told = preview(s, { assignments: [{ agentId: a.id, shipId: x.id }, { agentId: b.id, shipId: y.id }], riskiest: a.id });
    expect(told.reasons.job).toContainEqual({ key: 'wing', side: 'for', size: 'slight' });
    board(s, 'heist', 'medium', 4);
    expect(view(s).board.offers[0].wing).toBe(false);
  });
});

describe('the riskiest job is the job\'s main work', () => {
  const pair = () => {
    const s = withBay();
    const lifter = agent(s, 'lifter', { stealth: 450, piloting: 250 });
    const spy = agent(s, 'spy', { stealth: 150, tech: 450, piloting: 250 });
    const x = ship(s, 'adder');
    board(s, 'heist', 'medium', 4);
    const team = (who) => ({ assignments: [{ agentId: lifter.id, shipId: x.id }, { agentId: spy.id, shipId: x.id }], riskiest: who.id });
    return { s, lifter, spy, x, team };
  };
  it('whoever takes it is the one measured against the job in the main skill', () => {
    const { s, lifter, spy, x, team } = pair();
    const best = preview(s, team(lifter), { debug: true }).phases.job;
    const weak = preview(s, team(spy), { debug: true }).phases.job;
    expect([best.parts.main, best.odds]).toEqual([0, 0.78]);       // the Lifter, at the job in Stealth
    expect([weak.parts.main, weak.odds]).toEqual([-0.12, 0.66]);   // the Spy, three ranks under it
    expect(weak.parts.second).toBe(best.parts.second);             // the second skill still goes by the team's best
    expect(weak.parts.team).toBe(best.parts.team);
    // with nobody named, the board takes the team's best to be on it
    expect(teamOdds(s, s.board.offers[0], [spy, lifter], [x]).parts.main).toBe(0);
  });
  it('the mission is sent, and rolled, on that figure', () => {
    const { s, spy, team } = pair();
    go(s, { type: 'sendTeam', ...team(spy) });
    expect(s.missions[0].chance.job).toBe(0.66);
    expect(s.missions[0].raw.job).toBe(0.66);
  });
  it('their weapon is the one that counts on on-foot work', () => {
    const { s, lifter, spy, team } = pair();
    spy.gear.weapon.grade = 3;
    expect(preview(s, team(lifter), { debug: true }).phases.job.parts.gear).toBe(0);
    expect(preview(s, team(spy), { debug: true }).phases.job.parts.gear).toBe(0.03);
  });
  it('someone weaker on it still learns the most: that is the price of bringing them on', () => {
    const learned = (who) => {
      const p = pair();
      const m = home(p.s, p.team(p[who]));
      collect(p.s, m);
      return p.spy.skills.stealth - 150;
    };
    expect(learned('lifter')).toBe(63); // along for the ride: (12 + 12) x 1.5 for medium risk x 1.75 for a job three ranks over them
    expect(learned('spy')).toBe(95);    // on the riskiest job: 50% more
  });
  it('fast-forward puts its best in the main skill on it', () => {
    const { s, lifter } = pair();
    const team = bestTeam(s);
    expect(team.riskiest).toBe(lifter.id);
    expect(team.odds).toBe(preview(s, { offer: team.offer, assignments: team.assignments, riskiest: team.riskiest }, { debug: true }).odds);
  });
});

describe('the master\'s read', () => {
  /** The standing crew on its heist, with the mission's error set by the test. */
  const read = (noise = { win: 1, clean: -1 }, prep = () => {}) => {
    const c = crew(7, { prep });
    c.s.board.offers[0].noise = noise;
    return c;
  };
  const whole = (v) => Math.round(v * 100) / 100;
  const verdict = (v) => R.READ.verdict.find(([, under]) => v < under)[0];
  const way = (v) => R.READ.way.find(([, under]) => v < under)[0];

  it('the commander is told a word from the master, never a figure', () => {
    const c = read({ win: 0, clean: 0 });
    const told = preview(c.s, c.team);
    expect(told.read).toEqual({ verdict: 'probably', way: 'clean', by: 'The keeper', grade: 'rough' }); // the right hull counts more (1.79.0)
    expect([told.odds, told.clean, told.phases]).toEqual([null, null, null]);
    expect(JSON.stringify(told)).not.toMatch(/"parts"|"raw"|"noise"|"win"|"margin"|0\.\d/);
    expect(R.READ.verdict.map(([id]) => id)).toEqual(['no', 'unsure', 'maybe', 'probably', 'easy']);
    expect(R.READ.way.map(([id]) => id)).toEqual(['rough', 'either', 'clean']);
  });
  it('each word covers a band of chances', () => {
    expect([0.05, 0.29, 0.3, 0.49, 0.5, 0.64, 0.65, 0.84, 0.85, 0.99].map(verdict)).toEqual(['no', 'no', 'unsure', 'unsure', 'maybe', 'maybe', 'probably', 'probably', 'easy', 'easy']);
    expect([0.2, 0.49, 0.5, 0.74, 0.75, 0.9].map(way)).toEqual(['rough', 'rough', 'either', 'either', 'clean', 'clean']);
  });
  it('the word comes from a read that is the true figure, off by the mission\'s own error, so it can be wrong', () => {
    // the keeper thinks ten points better of the job than is true, and ten worse of the way out; the Spy flies at the
    // job's level, so the truth sits just under the next word
    const c = read(undefined, ({ b }) => { b.skills.piloting = 200; });
    const debug = preview(c.s, c.team, { debug: true });
    expect([debug.read.win, debug.read.clean, debug.read.margin]).toEqual([whole(debug.odds + 0.1), whole(debug.clean - 0.1), 0.1]);
    const told = preview(c.s, c.team);
    expect([told.read.verdict, told.read.way]).toEqual([verdict(debug.read.win), way(debug.read.clean)]);
    expect([told.read.verdict, verdict(debug.odds)]).toEqual(['easy', 'probably']);
    expect(told.read).not.toHaveProperty('win');
    const real = preview({ ...c.s, mode: 'real' }, c.team, { debug: true }); // the figures are only ever for a simulation
    expect(real.odds).toBeNull();
    expect(real.read).not.toHaveProperty('win');
  });
  it('says what is for the team and what is against it, in words and not in points', () => {
    const c = read();
    expect(preview(c.s, c.team).reasons).toEqual({
      move: [{ key: 'pilot', side: 'against', size: 'plain' }, { key: 'fit', side: 'for', size: 'strong' }],
      job: [{ key: 'team', side: 'for', size: 'plain' }, { key: 'edge', side: 'for', size: 'plain' }],
    });
    const stranger = preview(c.s, { assignments: [{ agentId: 'nobody', shipId: c.x.id }], riskiest: 'nobody' });
    expect([stranger.ok, stranger.read, stranger.reasons]).toEqual([false, null, null]); // a team the bay does not know has nothing said of it
    const far = read({ win: 0, clean: 0 }, ({ a, b }) => { a.skills.stealth = 950; b.skills.stealth = 950; });
    expect(preview(far.s, far.team).reasons.job[0]).toEqual({ key: 'main', side: 'for', size: 'strong' });
  });
  it('the error is the mission\'s own: asking again, or with another team, does not move it', () => {
    const c = read({ win: 0.5, clean: 0.5 });
    const one = { assignments: [{ agentId: c.a.id, shipId: c.x.id }], riskiest: c.a.id };
    for (const team of [c.team, one]) {
      const debug = preview(c.s, team, { debug: true });
      expect(debug.read).toEqual(preview(c.s, team, { debug: true }).read);
      expect([debug.read.win, debug.read.clean]).toEqual([whole(debug.odds + 0.05), whole(debug.clean + 0.05)]);
    }
  });
  it('is drawn when the mission goes on the board, anywhere within the margin', () => {
    const s = withBay(5);
    agent(s, 'spy', { tech: 250 });
    const seen = [];
    for (let i = 0; i < 40; i++) { redock(s); for (const o of s.board.offers) seen.push(o.noise.win, o.noise.clean); go(s, { type: 'passMission' }); }
    expect(seen.every((u) => u >= -1 && u <= 1)).toBe(true);
    expect(Math.min(...seen)).toBeLessThan(-0.8);
    expect(Math.max(...seen)).toBeGreaterThan(0.8);
    expect(Math.abs(seen.reduce((a, b) => a + b, 0) / seen.length)).toBeLessThan(0.15); // as often over as under
    expect(JSON.stringify(view(s))).not.toContain('"noise"');
    redock(s);
    expect(rollOf(s, 'way out of the ' + R.MISSIONS[s.board.offers[s.board.offers.length - 1].kind].name.toLowerCase())).toBeTruthy(); // and logged, like every draw
  });
  it('reads better with a veteran as master and with each level of intel: rough, fair, good, sharp', () => {
    const c = read();
    const now = () => { const p = preview(c.s, c.team, { debug: true }); return [p.read.margin, p.read.grade]; };
    expect(now()).toEqual([0.1, 'rough']);
    c.s.bay.levels.intel = 3;
    expect(now()).toEqual([0.07, 'fair']);
    c.s.bay.master = { id: 'a999', name: 'Fixture Veteran', keeper: false, lift: true, skill: 'politics', rank: 8, nickname: null };
    c.s.bay.levels.intel = 0;
    expect(now()).toEqual([0.06, 'fair']);
    c.s.bay.levels.intel = 1;
    expect(now()).toEqual([0.05, 'good']);
    c.s.bay.levels.intel = 3;
    expect(now()).toEqual([0.03, 'sharp']);
    expect(preview(c.s, c.team).read.by).toBe('Fixture Veteran');
    expect(view(c.s).bay.read).toEqual({ by: 'Fixture Veteran', grade: 'sharp' });
    expect(JSON.stringify(view(c.s).bay.read)).not.toMatch(/\d/); // the page is not told how far off the read can be
  });
  it('never reads under 1% or over 99%', () => {
    const sure = read({ win: 1, clean: 1 }, ({ a, b }) => { a.skills.stealth = 1000; a.skills.piloting = 1000; b.skills.tech = 1000; });
    const high = preview(sure.s, sure.team, { debug: true });
    expect(high.phases.job.odds).toBe(0.9);
    expect(high.read.win).toBeLessThanOrEqual(0.99);
    const lost = read({ win: -1, clean: -1 }, (c) => { c.s.board.offers[0].level = 10; c.s.board.offers[0].risk = 'high'; });
    lost.s.board.offers[0].noise = { win: -1, clean: -1 };
    const low = preview(lost.s, lost.team, { debug: true });
    expect(low.read.win).toBeGreaterThanOrEqual(0.01);
    expect(low.read.clean).toBeGreaterThanOrEqual(0.01);
    expect(preview(lost.s, lost.team).read.verdict).toBe('no');
  });
  it('a team that is sent keeps the word it was given, while the dice go by the true figure', () => {
    const c = read(undefined, ({ b }) => { b.skills.piloting = 200; });
    const debug = preview(c.s, c.team, { debug: true });
    go(c.s, { type: 'sendTeam', ...c.team });
    const m = c.s.missions[0];
    expect([m.odds, m.clean]).toEqual([debug.odds, debug.clean]);
    expect(m.read).toEqual({ win: debug.read.win, clean: debug.read.clean, margin: 0.1, by: 'The keeper' });
    const shown = view(c.s).missions[0];
    expect(shown.read).toEqual({ verdict: 'easy', way: way(debug.read.clean), by: 'The keeper' });
    expect([shown.odds, shown.clean, shown.truth]).toEqual([undefined, undefined, undefined]);
    expect(view(c.s, { debug: true }).missions[0].truth).toEqual({ odds: debug.odds, clean: debug.clean, read: { win: debug.read.win, clean: debug.read.clean } });
    expect(JSON.stringify(view(c.s).missions)).not.toMatch(/"noise"|"raw"|"margin"|"win"|"chance"/);
    // the word is kept as it was given, even after the master reads better
    c.s.bay.levels.intel = 3;
    expect(view(c.s).missions[0].read.verdict).toBe('easy');
  });
  it('the chance on a question\'s choices is the master\'s word too', () => {
    let asked = null;
    for (let seed = 1; seed <= 400 && !asked; seed++) {
      const c = crew(seed);
      c.s.board.offers[0].noise = { win: 1, clean: 0 };
      go(c.s, { type: 'sendTeam', ...c.team });
      const m = c.s.missions[0];
      for (let i = 0; i < 200 && m.status === 'out' && !(m.pending && m.pending.key === 'wrong'); i++) {
        if (m.pending) go(c.s, { type: 'decide', missionId: m.id, choice: PLAIN[m.pending.key] }); else go(c.s, mins(1));
      }
      if (m.pending && m.pending.key === 'wrong') asked = { ...c, m };
    }
    const truth = asked.m.pending.choices.find((x) => x.id === 'push').chance;
    const told = view(asked.s).missions[0].question.choices.find((x) => x.id === 'push');
    expect(told.call).toBe(verdict(Math.min(0.99, whole(truth + 0.1))));
    expect(told).not.toHaveProperty('chance');
    expect(told.truth).toBeNull();
    expect(view(asked.s).missions[0].question.choices.find((x) => x.id === 'cut').call).toBeNull(); // not a gamble: nothing to call
    expect(view(asked.s, { debug: true }).missions[0].question.choices.find((x) => x.id === 'push').truth).toBe(truth);
    // the roll itself is on the true chance
    go(asked.s, { type: 'decide', missionId: asked.m.id, choice: 'push' });
    expect(rollOf(asked.s, 'pushing through').chance).toBe(truth);
  });
});

describe('form: how an agent is, on top of what they can do', () => {
  const offer = { kind: 'heist', risk: 'medium', level: 2 };
  const main = (s, a) => teamOdds(s, offer, [a], [{ hull: 'adder' }], a).parts.main;
  it('a job tires whoever goes, most on the riskiest part of it', () => {
    const c = crew(7, { risk: 'high' });
    go(c.s, { type: 'sendTeam', ...c.team });
    expect([c.a.load, c.b.load]).toEqual([4, 3]); // high risk: three, and one more on the riskiest job
    expect([c.a.lastJobDay, c.a.workedToday]).toEqual([0, true]);
    expect(R.FORM.load).toEqual({ low: 1, medium: 2, high: 3, riskiest: 1 });
    // and nobody gets more worn than a few nights can mend
    const worn = crew(7, { risk: 'high', prep: ({ a }) => { a.load = 9; } });
    go(worn.s, { type: 'sendTeam', ...worn.team });
    expect(worn.a.load).toBe(R.FORM.loadCap);
  });
  it('tired at five and worn out at eight: a rank, then two, below themselves', () => {
    const s = withBay();
    const a = agent(s, 'lifter', { stealth: 250 });
    const at = (load) => { a.load = load; return [view(s).agents[0].rest, main(s, a)]; };
    expect(at(0)).toEqual(['fresh', 0]);
    expect(at(4)).toEqual(['fresh', 0]);
    expect(at(5)).toEqual(['tired', -0.04]);
    expect(at(8)).toEqual(['wornOut', -0.08]);
  });
  it('sharp for a day after a job, while they are not tired: half a rank up', () => {
    const s = withBay();
    const a = agent(s, 'lifter', { stealth: 250 }, { load: 0, lastJobDay: 0 });
    expect([view(s).agents[0].rest, main(s, a)]).toEqual(['sharp', 0.02]);
    go(s, { type: 'tick' });
    expect(view(s).agents[0].rest).toBe('sharp');  // the next day, still
    go(s, { type: 'tick' });
    expect(view(s).agents[0].rest).toBe('fresh');  // two days on, no longer
    Object.assign(a, { lastJobDay: s.clock.day, load: 6 });
    expect(view(s).agents[0].rest).toBe('tired');  // tired comes first
  });
  it('a team is sent, and judged from then on, on the form it left in', () => {
    const c = crew(7, { prep: ({ a }) => { a.load = 6; } });
    const before = preview(c.s, c.team, { debug: true }).phases.job.parts.main;
    expect(before).toBe(-0.04); // the Lifter is tired: a rank under the job they would otherwise be level with
    go(c.s, { type: 'sendTeam', ...c.team });
    const m = c.s.missions[0];
    expect(m.form).toEqual({ [c.a.id]: -1, [c.b.id]: 0 });
    expect(m.raw.job).toBe(r3(0.78 - 0.04));
    expect(c.a.load).toBe(9); // worn out now, but that is the next job's business
  });
  it('some like to work alone and some in company: half a rank either way', () => {
    const s = withBay();
    const loner = agent(s, 'lifter', { stealth: 250 }, { company: -1 });
    const mate = agent(s, 'spy', { tech: 250 }, { company: 1 });
    const either = agent(s, 'spy', { tech: 250 });
    expect([formOf(s, loner, 1), formOf(s, loner, 2), formOf(s, mate, 1), formOf(s, mate, 3), formOf(s, either, 1), formOf(s, either, 2)]).toEqual([0.5, -0.5, -0.5, 0.5, 0, 0]);
    expect(R.FORM.company.weight).toEqual([0.25, 0.5, 0.25]);
  });
  it('they say which the first time, and it moves their mood', () => {
    const s = withBay();
    const loner = agent(s, 'lifter', { stealth: 250, piloting: 150 }, { company: -1 });
    const mate = agent(s, 'spy', { tech: 250, piloting: 150 }, { company: 1 });
    const x = ship(s, 'adder');
    board(s, 'heist');
    const solo = home(s, teamOf([[loner, x]]));
    collect(s, solo);
    expect(said(solo)).toMatch(/works best alone, and it showed\./);
    expect(loner.mood).toBe(5 + 3);
    board(s, 'heist');
    const pair = home(s, teamOf([[loner, x], [mate, x]], loner));
    collect(s, pair);
    expect(said(pair)).toMatch(/Agent a\d+ would rather have gone alone\./);
    expect(said(pair)).toMatch(/Agent a\d+ was glad of the company\./);
    board(s, 'heist');
    const again = home(s, teamOf([[loner, x], [mate, x]], loner));
    collect(s, again);
    expect(said(again)).not.toMatch(/gone alone|glad of the company/); // said once
    // what they lean to is hidden, like the traits
    expect(JSON.stringify(view(s))).not.toMatch(/"company"|loner|team player/);
    expect(view(s, { debug: true }).agents[0].hidden).toMatchObject({ company: 'loner' });
    const pool = Array.from({ length: 400 }, () => makeCandidate(s).company);
    expect(new Set(pool)).toEqual(new Set([-1, 0, 1]));
  });
  it('the 07 has no form: they fade without work instead', () => {
    const s = withBay();
    const old = agent(s, 'lifter', { stealth: 700 }, { reserve: true, load: 9, mood: -80, company: -1 });
    expect(formOf(s, old, 3)).toBe(0);
    expect(view(s).agents[0].rest).toBe('fresh');
  });
});

describe('the master\'s affinity', () => {
  const job = (result) => ({ kind: 'Heist', day: 0, result });
  const together = (s, x, y, won, failed) => { for (let i = 0; i < won; i++) bond(s, x, y, job('won')); for (let i = 0; i < failed; i++) bond(s, x, y, job('failed')); };
  it('under the keeper everyone is neutral', () => {
    const s = withBay();
    const a = agent(s, 'spy');
    const b = agent(s, 'lifter');
    together(s, a, b, 6, 0);
    expect([formOf(s, a, 1), view(s).agents[0].stance]).toEqual([0, 'neutral']);
  });
  it('an agent who has won with the master works half a rank above themselves under them; one who has failed with them, half a rank below', () => {
    const s = withBay();
    const vet = agent(s, 'enforcer', { combat: 700 }, { status: 'veteran' });
    const friend = agent(s, 'spy', { tech: 250 });
    const rival = agent(s, 'lifter', { stealth: 250 });
    const stranger = agent(s, 'marksman', { combat: 250 });
    together(s, vet, friend, 3, 0);
    together(s, vet, rival, 0, 1);
    // before the choice is made, the page says how each of them would stand with this veteran as master
    expect(view(s).agents[0].asMaster).toEqual({ trusts: [friend.name], atOdds: [rival.name], neutral: 1 });
    expect(view(s).agents[1].asMaster).toBeNull();
    go(s, { type: 'veteran', agentId: vet.id, choice: 'master' });
    expect([formOf(s, friend, 1), formOf(s, rival, 1), formOf(s, stranger, 1)]).toEqual([0.5, -0.5, 0]);
    expect(view(s).agents.map((x) => x.stance)).toEqual(['trusts', 'atOdds', 'neutral']);
    // and it counts in the odds like any other half rank
    const offer = { kind: 'espionage', risk: 'medium', level: 2 };
    expect(teamOdds(s, offer, [friend], [{ hull: 'adder' }], friend).parts.main).toBe(0.02);
  });
  it('a win together counts one in favour, and a failure two against', () => {
    const stance = (won, failed) => {
      const s = withBay();
      const vet = agent(s, 'enforcer', { combat: 700 }, { status: 'veteran' });
      const other = agent(s, 'spy');
      together(s, vet, other, won, failed);
      go(s, { type: 'veteran', agentId: vet.id, choice: 'master' });
      return view(s).agents[0].stance;
    };
    expect([stance(3, 0), stance(2, 0), stance(5, 1), stance(4, 1)]).toEqual(['trusts', 'neutral', 'trusts', 'neutral']);
    expect([stance(0, 1), stance(2, 2), stance(3, 2), stance(0, 0)]).toEqual(['atOdds', 'atOdds', 'neutral', 'neutral']);
  });
});

describe('lodging: where the agents sleep', () => {
  const tick = (s) => go(s, { type: 'tick' });
  it('only a night\'s sleep takes weariness off, and how much depends on the rooms', () => {
    const s = withBay();
    const a = agent(s, 'spy', {}, { load: 9, workedToday: true });
    go(s, mins(600), dockLead, { type: 'passMission' });
    expect(a.load).toBe(9); // sitting a bay action out rests nobody
    tick(s);
    expect([a.load, a.workedToday]).toEqual([5, false]); // bunks: four a night
    Object.assign(a, { load: 9, workedToday: true }); s.bay.lodging = 1; tick(s);
    expect(a.load).toBe(3); // cabins: six
    Object.assign(a, { load: 9, workedToday: true }); s.bay.lodging = 2; tick(s);
    expect(a.load).toBe(1); // private quarters: eight
    expect(view(s).bay.lodging).toMatchObject({ level: 2, dayOff: 2, rooms: [{ name: 'Bunks in the bay', rest: 4 }, { name: 'Cabins', rest: 6 }, { name: 'Private quarters', rest: 8 }] });
  });
  it('a day with no job in it counts as two nights, and someone out on a job gets no night at home', () => {
    const s = withBay();
    const idle = agent(s, 'spy', {}, { load: 9 });
    const away = agent(s, 'spy', {}, { load: 9, status: 'out', workedToday: true });
    tick(s);
    expect([idle.load, away.load]).toEqual([1, 9]);
  });
  it('the den\'s rooms are fitted out with salvage, once, for everyone, or with a coin in its place', () => {
    const s = withBay();
    expect(refused(s, { type: 'fitOut' })).toMatch(/Cabins cost 1,500 salvage/);
    s.salvage = 1500;
    go(s, { type: 'fitOut' });
    expect([s.bay.lodging, s.salvage]).toEqual([1, 0]);
    s.coins = 1;
    go(s, { type: 'fitOut', with: 'coin' });
    expect([s.bay.lodging, s.coins, s.stats.roomsFitted]).toEqual([2, 0, 2]);
    expect(refused(s, { type: 'fitOut' })).toMatch(/as good as they get/);
    go(s, mins(6), dockOther);
    expect(refused(s, { type: 'fitOut' })).toMatch(/while docked there/);
  });
  it('a residence is one agent\'s own and takes a coin: a night there takes all their weariness off', () => {
    const s = withBay();
    const a = agent(s, 'spy', {}, { load: 9, heat: 6, workedToday: true });
    s.coins = 0;
    expect(refused(s, { type: 'house', agentId: a.id, kind: 'quiet' })).toMatch(/A residence costs 1 coin/);
    s.coins = 2;
    expect(refused(s, { type: 'house', agentId: a.id, kind: 'palace' })).toMatch(/quiet address or a fine one/);
    go(s, { type: 'house', agentId: a.id, kind: 'quiet' });
    expect([a.home, s.coins, view(s).agents[0].home]).toEqual(['quiet', 1, 'quiet']);
    expect(a.story[a.story.length - 1]).toMatchObject({ kind: 'home', text: 'Moved into a quiet address on the station.' });
    tick(s);
    expect([a.load, a.heat]).toEqual([0, 4]); // all of it, and two degrees cooler
    expect(refused(s, { type: 'house', agentId: a.id, kind: 'quiet' })).toMatch(/already has a quiet address/);
    go(s, { type: 'house', agentId: a.id, kind: 'fine' });
    expect([a.home, s.coins, s.stats.residences]).toEqual(['fine', 0, 2]);
  });
  it('an agent still running hot after the night, asleep in the den\'s own rooms, exposes the bay; a quiet address keeps theirs away', () => {
    const s = withBay();
    const hot = agent(s, 'spy', {}, { heat: 7 });
    agent(s, 'spy', {}, { heat: 5 });
    s.bay.exposure = 10;
    tick(s);
    expect([hot.heat, s.bay.exposure]).toEqual([6, 10]); // one eases off with the day, one comes home with the hot agent; the other cooled to four
    Object.assign(hot, { home: 'quiet', heat: 9 });
    tick(s);
    expect([hot.heat, s.bay.exposure]).toEqual([7, 9]);
  });
  it('a fine address lifts their mood every day, withdraws notice, and draws eyes of its own', () => {
    const s = withBay();
    const a = agent(s, 'spy', {}, { mood: -50, sourFor: 4, notice: { left: 2, day: 0 } });
    s.coins = 1; s.bay.exposure = 10;
    go(s, { type: 'house', agentId: a.id, kind: 'fine' });
    expect([a.mood, a.notice, a.sourFor]).toEqual([-30, null, 0]);
    expect(feed(s)).toMatch(/has withdrawn their notice/);
    tick(s);
    expect([a.mood, s.bay.exposure]).toEqual([-24, 10]); // six a night; the point it draws cancels the day's easing
  });
  it('an ambitious agent expects lodging to match their record, and one with no ambition does not care', () => {
    const s = withBay();
    const proven = agent(s, 'spy', {}, { traits: { ambition: 2, pride: 0, grudge: 0, nerve: 3 }, record: { missions: 12, successes: 9, riskiest: 4, injuries: 0, arrests: 0 } });
    const steady = agent(s, 'spy', {}, { record: { missions: 60, successes: 40, riskiest: 4, injuries: 0, arrests: 0 } });
    tick(s); tick(s);
    expect([proven.mood, steady.mood]).toEqual([-8, 0]); // two a night for each degree of ambition
    expect(s.feed.filter((f) => /thinks their record has earned better than bunks in the bay/.test(f.text))).toHaveLength(1); // said once
    s.bay.lodging = 1; tick(s);
    expect(proven.mood).toBe(-8);  // a cabin is what ten missions have earned
    s.bay.lodging = 2; tick(s);
    expect(proven.mood).toBe(-6);  // better than that: it pleases them
    proven.record.missions = 50; s.bay.lodging = 1; tick(s);
    expect(proven.mood).toBe(-10); // a veteran expects private quarters, or a residence
    expect(feed(s)).toMatch(/earned better than cabins/);
    proven.home = 'quiet'; tick(s);
    expect(proven.mood).toBe(-8);
    expect(R.LODGING.standing).toEqual({ proven: 10, veteran: 50, eliteRank: 8 });
  });
  it('the reserve keeps their own arrangements', () => {
    const s = withBay();
    const old = agent(s, 'spy', {}, { reserve: true });
    s.coins = 1;
    expect(refused(s, { type: 'house', agentId: old.id, kind: 'fine' })).toMatch(/keeps their own arrangements/);
  });
});

describe('fast-forward keeps house', () => {
  it('bails who is held, repairs what is worn out, lets a veteran walk and goes dark when the bay is critical', () => {
    const s = withBay();
    const held = agent(s, 'spy', {}, { status: 'held', held: { day: 0, highRisk: false, kind: 'Heist' } });
    const old = agent(s, 'spy', {}, { status: 'veteran' });
    const x = ship(s, 'adder', { condition: 40 });
    s.coins = 2; s.salvage = 1000; s.bay.exposure = 80;
    upkeep(s);
    expect([held.status, x.condition, s.agents.includes(old), !!s.bay.dark, s.bay.exposure]).toEqual(['ready', 100, false, true, 48]);
  });
  it('plays a long run with every system on and never breaks the save', () => {
    for (const seed of [3, 17]) {
      const s = run(seed);
      go(s, onFoot('a'), rivalFoot('b'));
      fastForward(s, { docks: 400, minutesPerLoop: 8, onFootEvery: 12, tickEvery: 8 });
      const copy = JSON.parse(JSON.stringify(s));
      expect(copy).toEqual(s);
      expect(s.stats.missionsSent).toBeGreaterThan(100);
      expect(s.salvage).toBeGreaterThanOrEqual(0);
      expect(s.coins).toBeGreaterThanOrEqual(0);
      for (const a of s.agents) {
        expect(a.heat).toBeGreaterThanOrEqual(0); expect(a.heat).toBeLessThanOrEqual(R.HEAT.max);
        expect(a.mood).toBeGreaterThanOrEqual(R.MOOD.min); expect(a.mood).toBeLessThanOrEqual(R.MOOD.max);
        for (const k of R.SKILL_IDS) expect(a.skills[k]).toBeLessThanOrEqual(skillCap(a, k));
      }
      for (const x of s.ships) { expect(x.condition).toBeGreaterThanOrEqual(0); expect(x.condition).toBeLessThanOrEqual(100); }
      if (s.bay) { expect(s.bay.exposure).toBeGreaterThanOrEqual(0); expect(s.bay.exposure).toBeLessThan(R.EXPOSURE.max); }
      expect(() => view(s, { debug: true })).not.toThrow();
    }
  });
});

describe('carrying a 1.66 save forward', () => {
  const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'lepus-save-v3.json');
  const old = () => JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  it('keeps everyone and everything, and adds what the old build did not have', () => {
    const before = old();
    const s = migrate(old());
    expect([before.version, s.version]).toEqual([3, R.SAVE_VERSION]);
    expect(s.agents.map((a) => [a.name, a.spec, a.skills, a.record.missions])).toEqual(before.agents.map((a) => [a.name, a.spec, a.skills, a.record.missions]));
    expect(s.ships.map((x) => [x.name, x.hull])).toEqual(before.ships.map((x) => [x.name, x.hull]));
    expect([s.coins, s.salvage, s.wall.length, s.clock]).toEqual([before.coins, 0, before.wall.length, before.clock]);
    expect(s.bay).toMatchObject({ station: before.bay.station, exposure: 0, dark: null, master: { keeper: true }, levels: Object.fromEntries(R.TRACK_IDS.map((k) => [k, 0])) });
    for (const a of s.agents) {
      expect(a).toMatchObject({ heat: 0, mood: 0, reserve: false, gear: { weapon: { grade: 1 }, suit: { grade: 1 } } });
      for (const k of R.TRAITS.ids) expect([0, 1, 2, 3]).toContain(a.traits[k]);
      expect(R.TENURE.kinds).toContain(a.tenure.kind);
      for (const k of R.SKILL_IDS) expect(a.skills[k]).toBeLessThanOrEqual(skillCap(a, k));
      if (a.record.missions >= 10) expect(a.ribbons).toContain('ten');
    }
    for (const x of s.ships) expect(x).toMatchObject({ condition: 100, repairs: 0 });
    expect(s.ledger.every((l) => l.cur === 'coins')).toBe(true);
    expect(feed(s)).toMatch(/carried over to the full build/);
    expect(migrate({ version: 2, mode: 'sim' })).toBeNull();
    expect(migrate(null)).toBeNull();
  });
  it('a ceiling at the old top of the ladder reads as the new top', () => {
    const j = old();
    j.agents[0].potential.combat = 8;
    j.agents[0].potential.tech = 5;
    const s = migrate(j);
    expect([s.agents[0].potential.combat, s.agents[0].potential.tech]).toEqual([R.TOP_RANK, 5]);
  });
  it('the run plays on: the question is answered, the debriefs collected, and the bay keeps working', () => {
    const s = migrate(old());
    expect(s.missions.filter((m) => m.status === 'out' && m.pending)).toHaveLength(1);
    for (let i = 0; i < 400 && s.missions.some((m) => m.status === 'out'); i++) {
      for (const m of s.missions.filter((x) => x.status === 'out' && x.pending)) go(s, { type: 'decide', missionId: m.id, choice: PLAIN[m.pending.key] });
      go(s, mins(1));
    }
    go(s, mins(6), { type: 'dock', station: s.bay.station, faction: s.leadFaction, allied: true });
    for (const m of s.missions.filter((x) => x.status === 'back')) collect(s, m);
    expect(s.missions.every((m) => m.status === 'collected')).toBe(true);
    expect(s.salvage).toBeGreaterThanOrEqual(0);
    expect(() => fastForward(s, { docks: 60, minutesPerLoop: 8, onFootEvery: 12, tickEvery: 8 })).not.toThrow();
    expect(() => view(s, { debug: true })).not.toThrow();
  });
  it('the old file is kept beside the new one, once, and never overwritten', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-migrate-'));
    try {
      const file = path.join(dir, RUN_FILES.sim);
      const backup = path.join(dir, 'dark-lepus-sim.v3-backup.json');
      const original = fs.readFileSync(FIXTURE);
      fs.writeFileSync(file, original);
      const s = loadRun(dir, 'sim');
      expect(s.version).toBe(R.SAVE_VERSION);
      expect(fs.readFileSync(backup).equals(original)).toBe(true);
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).version).toBe(R.SAVE_VERSION);
      expect(loadRun(dir, 'sim').agents.map((a) => a.name)).toEqual(s.agents.map((a) => a.name));
      expect(fs.readdirSync(dir).sort()).toEqual(['dark-lepus-sim.json', 'dark-lepus-sim.v3-backup.json']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('a 1.67.0 save is carried forward too: its missions get the master\'s read, and a copy of it is kept', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-migrate-'));
    try {
      const c = crew(7);
      redock(c.s);
      go(c.s, { type: 'sendTeam', ...c.team });
      redock(c.s);
      // two jobs done before it, so there is history to rebuild
      for (const over of [{}, { success: false }]) { const m = c.s.missions[c.s.missions.length - 1]; for (let i = 0; i < 200 && m.status === 'out'; i++) { if (m.pending) go(c.s, { type: 'decide', missionId: m.id, choice: PLAIN[m.pending.key] }); else go(c.s, mins(1)); } redock(c.s); m.result = { ...SEALED, day: c.s.clock.day, ...over, failed: over.success === false }; collect(c.s, m); board(c.s, 'heist'); go(c.s, { type: 'sendTeam', ...c.team }); }
      redock(c.s);
      // as 1.67.0 wrote it: no error on the board's missions, no read on the team that is out, no shared record
      const v4 = JSON.parse(JSON.stringify(c.s));
      v4.version = 4;
      for (const o of v4.board.offers) delete o.noise;
      for (const m of v4.missions) { delete m.read; delete m.noise; }
      delete v4.bonds;
      for (const a of v4.agents) delete a.story;
      saveRun(dir, 'sim', v4);
      const s = loadRun(dir, 'sim');
      expect(s.version).toBe(R.SAVE_VERSION);
      expect(s.board.offers.every((o) => Math.abs(o.noise.win) <= 1 && Math.abs(o.noise.clean) <= 1)).toBe(true);
      expect(s.missions[0].read).toEqual({ win: v4.missions[0].odds, clean: v4.missions[0].clean, margin: 0, by: null });
      // the crew's shared record is rebuilt from the debriefs the save still holds
      expect(Object.values(s.bonds)).toEqual(Object.values(c.s.bonds));
      expect(view(s).crew.bonds[0]).toMatchObject({ a: c.a.name, b: c.b.name, jobs: 2, won: 1, failed: 1 });
      expect(s.agents[0].story.map((e) => e.kind)).toEqual(['joined', 'ribbon', 'job', 'job']);
      expect(s.agents[0].story[1]).toMatchObject({ day: null, text: 'Earned the First mission ribbon.' }); // earned before records were kept: no day to give
      expect(s.agents[0].story[2].text).toBe(`Heist, medium risk: won, with ${c.b.name}, on the riskiest job.`);
      expect(view(s).agents[0].story[0].text).toBe(`Heist, medium risk: failed, with ${c.b.name}, on the riskiest job.`);
      expect(s.agents.map((a) => a.name)).toEqual(v4.agents.map((a) => a.name));
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'dark-lepus-sim.v4-backup.json'), 'utf8')).version).toBe(4);
      expect(() => view(s)).not.toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('a 1.67 save is carried forward: everyone starts rested, in the bay\'s bunks, and the company each likes is rolled then', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-migrate-'));
    try {
      const c = crew(7);
      const v5 = JSON.parse(JSON.stringify(c.s));
      v5.version = 5;
      delete v5.bay.lodging;
      for (const a of v5.agents) for (const k of ['company', 'load', 'lastJobDay', 'workedToday', 'home', 'remarked']) delete a[k];
      saveRun(dir, 'sim', v5);
      const s = loadRun(dir, 'sim');
      expect(s.version).toBe(R.SAVE_VERSION);
      expect(s.bay.lodging).toBe(0);
      for (const a of s.agents) {
        expect([-1, 0, 1]).toContain(a.company);
        expect(a).toMatchObject({ load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {} });
      }
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'dark-lepus-sim.v5-backup.json'), 'utf8')).version).toBe(5);
      expect(() => view(s, { debug: true })).not.toThrow();
      expect(view(s).agents.map((a) => a.rest)).toEqual(['fresh', 'fresh']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('a file this build cannot read is copied aside before a fresh run could replace it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-migrate-'));
    try {
      const file = path.join(dir, RUN_FILES.sim);
      fs.writeFileSync(file, 'not a save');
      expect(loadRun(dir, 'sim')).toBeNull();
      expect(fs.readFileSync(path.join(dir, 'dark-lepus-sim.unreadable-backup.json'), 'utf8')).toBe('not a save');
      fs.writeFileSync(file, JSON.stringify({ version: 99, mode: 'sim' }));
      expect(loadRun(dir, 'sim')).toBeNull();
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'dark-lepus-sim.v99-backup.json'), 'utf8')).version).toBe(99);
      expect(loadRun(path.join(dir, 'nowhere'), 'sim')).toBeNull(); // no file at all: nothing to keep
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
