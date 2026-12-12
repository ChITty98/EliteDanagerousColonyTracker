// 1.83.0 — the bay's own work is not offered again while a team is out on it; teams sent from one dock are one
// action, however many go; a job's level follows the roster's rank in the job's own skill; the read each candidate is
// given; carrying a 1.82 save forward; the keeper's pictures. Every name here is a fixture.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { newRun, applyInput, step, view, skillLevel } from '../server/lepus/engine.js';
import { makeCandidate, recruitRead } from '../server/lepus/people.js';
import { migrate } from '../server/lepus/migrate.js';
import { createLepusApi, ART_FOLDER } from '../server/lepus/api.js';
import { KEEPER_SLOTS } from '../server/lepus/needs.js';
import * as R from '../server/lepus/rules.js';
// New work at every dock: these tests are about what is on the board, not how often it comes up.
R.INTEL.newWork = [1, 1, 1, 1];

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const refused = (s, input) => step(s, input).error;
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id });
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
const redock = (s) => go(s, mins(6), dockLead);
const leave = (s) => go(s, { type: 'undock' });

let nextId = 1830;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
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
const ship = (s, hull = 'adder', over = {}) => {
  const x = { id: `s${nextId++}`, name: `Ship ${nextId}`, hull, status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {}, ...over };
  s.ships.push(x);
  return x;
};
const teamOf = (pairs, offer = 0) => ({ offer, assignments: pairs.map(([a, x]) => ({ agentId: a.id, shipId: x.id })), riskiest: pairs[0][0].id });
const kinds = (s) => (s.board ? s.board.offers.map((o) => o.kind) : []);
/** Play a mission out until it is back, a minute of play time at a time, answering every question plainly. */
const playHome = (s, m) => {
  for (let i = 0; i < 900 && m.status === 'out'; i++) {
    if (m.pending) go(s, { type: 'decide', missionId: m.id, choice: R.PLAIN_ANSWERS[m.pending.key] });
    else go(s, mins(1));
  }
};

describe("the bay's own work, while a team is out on it", () => {
  it('a breakout is not offered again until the team sent for it is home, and comes back if it failed', () => {
    const s = withBay();
    const held = agent(s, 'spy', {}, { status: 'held', held: { day: 0, highRisk: false, kind: 'Heist' } });
    const a = agent(s, 'marksman', { combat: 300, piloting: 200 });
    const x = ship(s);
    redock(s);
    const at = kinds(s).indexOf('breakout');
    expect(at).toBeGreaterThan(-1);
    go(s, { type: 'sendTeam', ...teamOf([[a, x]], at) });
    const m = s.missions[s.missions.length - 1];
    leave(s); redock(s);
    expect(kinds(s)).not.toContain('breakout');            // the team for it is still out
    playHome(s, m);
    redock(s);
    expect(m.status).toBe('back');
    expect(kinds(s)).not.toContain('breakout');            // back, and its debrief not read
    m.result = { ...m.result, success: false, failed: true, aborted: false };
    go(s, { type: 'collect', missionId: m.id });
    expect(held.status).toBe('held');
    leave(s); redock(s);
    expect(kinds(s)).toContain('breakout');                // it failed: they are still held, and the work is back
  });
  it('nor a cover-up while one is under way', () => {
    const s = withBay();
    const a = agent(s, 'saboteur', { tech: 300, stealth: 300, piloting: 200 });
    const x = ship(s);
    s.bay.exposure = R.EXPOSURE.coverupAt + 5;
    redock(s);
    const at = kinds(s).indexOf('coverup');
    expect(at).toBeGreaterThan(-1);
    go(s, { type: 'sendTeam', ...teamOf([[a, x]], at) });
    leave(s); redock(s);
    expect(kinds(s)).not.toContain('coverup');
  });
  it('nor a score to settle while a team is out settling it', () => {
    const s = withBay();
    s.scores = [{ id: 'k1', fallen: 'Fixture Fallen', by: 'The Fixture Crew', kind: 'heist', level: 2, day: 0, settled: null, closed: false }];
    const a = agent(s, 'marksman', { combat: 400, piloting: 300 });
    const x = ship(s, 'eagle');
    redock(s);
    const at = kinds(s).indexOf('revenge');
    expect(at).toBeGreaterThan(-1);
    go(s, { type: 'sendTeam', ...teamOf([[a, x]], at) });
    leave(s); redock(s);
    expect(kinds(s)).not.toContain('revenge');
  });
});

describe('teams from one dock: one action, however many go', () => {
  const three = () => {
    const s = withBay();
    const a = agent(s, 'lifter', { stealth: 300, piloting: 200 });
    const b = agent(s, 'spy', { tech: 300, piloting: 200 });
    const c = agent(s, 'marksman', { combat: 300 }, { traits: { ambition: 3, pride: 0, grudge: 0, nerve: 3 }, heat: 5 });
    const [x, y] = [ship(s), ship(s)];
    redock(s);
    return { s, a, b, c, x, y };
  };
  it('a second team goes on the rest of the board, and what is left goes when the commander leaves', () => {
    const { s, a, b, x, y } = three();
    expect([s.board.offers.length, s.bay.actionsLeft]).toEqual([3, 1]);
    go(s, { type: 'sendTeam', ...teamOf([[a, x]]) });
    expect([s.board.offers.length, s.bay.actionsLeft]).toEqual([2, 0]);
    expect(view(s).board).toMatchObject({ sending: true, reason: null });
    expect(view(s).bay.actionNote).toMatch(/more can go on the rest of the board while you are here/);
    go(s, { type: 'sendTeam', ...teamOf([[b, y]]) });
    expect([s.board.offers.length, s.missions.length, s.stats.bayActions]).toEqual([1, 2, 1]);
    leave(s);
    expect(s.board).toBeNull();
    expect(s.bay.sending).toBeNull();
  });
  it('whoever stays home is seen to once, when the commander leaves: they cool off and mind being left', () => {
    const { s, a, b, c, x, y } = three();
    go(s, { type: 'sendTeam', ...teamOf([[a, x]]) }, { type: 'sendTeam', ...teamOf([[b, y]]) });
    expect([c.heat, c.mood]).toEqual([5, 0]);              // more teams could still have gone
    leave(s);
    expect(c.heat).toBe(5 - R.HEAT.coolPerAction[0]);
    expect(c.why.benched).toBe(R.MOOD.benched * 3);
  });
  it('someone sent with the second team is not left behind', () => {
    const { s, a, b, c, x, y } = three();
    go(s, { type: 'sendTeam', ...teamOf([[a, x]]) }, { type: 'sendTeam', ...teamOf([[c, y]]) });
    leave(s);
    expect(c.why?.benched).toBeUndefined();
    expect(c.heat).toBe(5);                                // out on a job is not resting
    expect(b.heat).toBe(0);
  });
  it('passing after a team went lets the rest go without spending an action, and a new dock needs the gate', () => {
    const { s, a, x } = three();
    s.bay.levels.intel = 3;
    leave(s); redock(s);
    expect(s.bay.actionsLeft).toBe(2);
    go(s, { type: 'sendTeam', ...teamOf([[a, x]]) });
    go(s, { type: 'passMission' });
    expect([s.board, s.bay.actionsLeft]).toEqual([null, 1]);
    expect(s.feed.at(-1).text).toBe('You let the rest of the board go.');
    leave(s);
    go(s, dockLead);                                       // straight back: the gate has not passed
    expect(refused(s, { type: 'passMission' })).toMatch(/action is used for this dock|The gate is/);
  });
  it('the day turning ends it too', () => {
    const { s, a, c, x } = three();
    go(s, { type: 'sendTeam', ...teamOf([[a, x]]) }, { type: 'tick' });
    expect([s.board, s.bay.sending]).toEqual([null, null]);
    expect(c.why.benched).toBe(R.MOOD.benched * 3);
  });
});

describe("a job's level", () => {
  it("follows the best ready rank in the job's own skill, up to three ranks either way", () => {
    const s = withBay(11);
    agent(s, 'marksman', { combat: 700, politics: 100 });
    agent(s, 'persuader', { politics: 100, combat: 100 });
    expect([skillLevel(s, 'combat'), skillLevel(s, 'politics')]).toEqual([7, 1]);
    const seen = { combat: new Set(), politics: new Set() };
    for (let i = 0; i < 60; i++) {
      redock(s);
      for (const o of s.board.offers) {
        const main = R.MISSIONS[o.kind].main;
        if (seen[main]) seen[main].add(o.level);
      }
      go(s, { type: 'passMission' });
    }
    expect(Math.min(...seen.combat)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...seen.combat)).toBeLessThanOrEqual(10);
    expect(Math.max(...seen.politics)).toBeLessThanOrEqual(4);   // bribery and blackmail at the persuader's rank, not the marksman's
  });
});

describe('the read of a candidate', () => {
  const WORDS = R.RECRUIT_READ.words.map(([w]) => w);
  const truth = (c) => R.RECRUIT_READ.words.find(([, lowest]) => c.potential[R.SPECS[c.spec].skill] >= lowest)[0];
  it('comes with every candidate, in one of five words, from whoever reads for the bay, and rolls no dice', () => {
    const s = withBay();
    for (let i = 0; i < 50; i++) {
      const c = makeCandidate(s);
      expect(WORDS).toContain(c.read.word);
      expect(c.read.by).toBe('The keeper');
      const rolls = s.rng.rolls;
      expect(recruitRead(s, c)).toEqual(c.read);          // the same candidate at the same dock reads the same
      expect(s.rng.rolls).toBe(rolls);
    }
  });
  it('is closer with the assessment track and a veteran made master', () => {
    const share = (prep) => {
      const s = withBay(5);
      prep(s);
      let right = 0;
      for (let i = 0; i < 1500; i++) { const c = makeCandidate(s); if (c.read.word === truth(c)) right += 1; }
      return right / 1500;
    };
    const keeper = share(() => {});
    const best = share((s) => {
      s.bay.levels.assessment = 3;
      s.bay.master = { id: 'a1', name: 'Fixture Master', spec: 'marksman', skill: 'combat', rank: 7, lift: true, keeper: false, day: 0, missions: 60, successes: 40 };
    });
    expect(best).toBeGreaterThan(keeper + 0.15);
    expect(keeper).toBeGreaterThan(0.3);
  });
  it('is kept by the agent they become, and shows on both cards as a word and who said it, nothing more', () => {
    const s = withBay();
    s.coins = 20;
    s.candidate = makeCandidate(s);
    const said = s.candidate.read;
    expect(view(s).candidate.read).toEqual(said);
    expect(Object.keys(view(s).candidate.read).sort()).toEqual(['by', 'word']);
    go(s, { type: 'acceptRecruit' });
    const a = s.agents[s.agents.length - 1];
    expect(a.read).toEqual(said);
    expect(view(s).agents.find((x) => x.id === a.id).read).toEqual(said);
  });
});

describe('carrying a 1.82 save forward', () => {
  it('starts with no dock sending, and gives a waiting candidate the read they would have had', () => {
    const s = withBay();
    s.candidate = makeCandidate(s);
    const j = structuredClone(s);
    j.version = 16;
    delete j.bay.sending;
    delete j.candidate.read;
    const k = migrate(j);
    expect(k.version).toBe(20);
    expect(k.bay.sending).toBeNull();
    expect(k.candidate.read).toEqual(s.candidate.read);
  });
});

describe("the keeper's pictures", () => {
  let dir; let api;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-keeper-')); api = createLepusApi({ dir }); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const get = (url) => new Promise((resolve) => {
    const req = Readable.from([]);
    req.method = 'GET';
    req.headers = {};
    const res = { status: 0, head: {}, writeHead(st, h) { this.status = st; this.head = h || {}; }, end(body) { resolve({ status: this.status, body }); } };
    if (!api.handle(req, res, new URL(url, 'http://localhost'))) resolve({ status: 0 });
  });
  it('are served by slot name: as he is, and for each of his five words', async () => {
    expect(KEEPER_SLOTS).toEqual(['keeper', 'keeper-easy', 'keeper-probably', 'keeper-maybe', 'keeper-unsure', 'keeper-no']);
    fs.mkdirSync(path.join(dir, ART_FOLDER));
    for (const slot of KEEPER_SLOTS) fs.writeFileSync(path.join(dir, ART_FOLDER, `${slot}.webp`), Buffer.from([1]));
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'keeper-smug.webp'), Buffer.from([2]));
    for (const slot of KEEPER_SLOTS) expect((await get(`/api/lepus/art/${slot}`)).status).toBe(200);
    expect((await get('/api/lepus/art/keeper-smug')).status).toBe(404);
  });
});
