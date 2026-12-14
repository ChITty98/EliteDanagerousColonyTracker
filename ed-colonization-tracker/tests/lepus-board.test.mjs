// 1.74.0 — mission opportunities come and go: new work comes up by chance at a dock at the bay that counts, more
// often with the Intel and roster track, and what nobody took up lapses when the day turns. The bay's own work (a
// breakout, a cover-up) is offered whenever there is cause. Every name here is a fixture.
import { describe, it, expect, afterEach } from 'vitest';
import { newRun, applyInput, view } from '../server/lepus/engine.js';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id }); // 1.80.0: 4 + 6 coins, as two jobs paid before
/** A bay with one agent, ready, and the board cleared. */
function bay(seed = 7) {
  const s = go(newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT }), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
  s.agents.push({
    id: 'a900', name: 'Fixture One', spec: 'marksman', quality: 'solid', skills: { combat: 300, stealth: 100, tech: 100, piloting: 150, politics: 0 },
    potential: { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0 },
    tenure: { kind: 'forGood', at: null, said: [] }, status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null, gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null, ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0, tier: 'ordinary', hiredFor: 1,
  });
  s.board = null;
  return s;
}
const AS_BUILT = [...R.INTEL.newWork];
const EVENTS = R.BAY_EVENTS.chance;
afterEach(() => { R.INTEL.newWork = [...AS_BUILT]; R.BAY_EVENTS.chance = EVENTS; });

describe('mission opportunities', () => {
  it('come up more often with the Intel and roster track: now and then, often, usually, at every dock', () => {
    expect(R.INTEL.newWork).toEqual([1 / 3, 1 / 2, 2 / 3, 1]);
    expect(R.INTEL.newWorkWords).toEqual(['now and then', 'often', 'usually', 'at every dock']);
    R.BAY_EVENTS.chance = 0;
    const rate = (level) => {
      let up = 0;
      const N = 300;
      for (let seed = 1; seed <= N; seed++) {
        const s = bay(seed);
        s.bay.levels.intel = level;
        go(s, mins(6), dockLead);
        if (s.board) up += 1;
      }
      return up / N;
    };
    const r0 = rate(0);
    const r1 = rate(1);
    const r2 = rate(2);
    expect(r0).toBeGreaterThan(0.25); expect(r0).toBeLessThan(0.42);
    expect(r1).toBeGreaterThan(0.4); expect(r1).toBeLessThan(0.6);
    expect(r2).toBeGreaterThan(0.57); expect(r2).toBeLessThan(0.76);
    expect(rate(3)).toBe(1);
  });

  it('are rolled for only at a dock that counts, and say so in the dice; at the top level there is no roll', () => {
    const s = bay();
    go(s, mins(6), dockLead);
    const rolls = s.log.filter((r) => r.what === 'new mission opportunities').length;
    expect(rolls).toBe(1);
    s.board = null;
    go(s, mins(1), dockLead);                      // a quick relaunch: no new roll
    expect(s.log.filter((r) => r.what === 'new mission opportunities').length).toBe(1);
    const t = bay(3);
    t.bay.levels.intel = 3;
    go(t, mins(6), dockLead);
    expect(t.board).not.toBeNull();
    expect(t.log.some((r) => r.what === 'new mission opportunities')).toBe(false);
  });

  it('lapse when the day turns, and the page says what to expect while there are none', () => {
    R.INTEL.newWork = [1, 1, 1, 1];
    const s = bay();
    go(s, mins(6), dockLead);
    expect(s.board).not.toBeNull();
    go(s, { type: 'tick' });
    expect(s.board).toBeNull();
    expect(s.feed.some((f) => f.text === 'The day has turned: the mission opportunities nobody took up have gone.')).toBe(true);
    R.INTEL.newWork = [0, 0, 0, 0];
    go(s, mins(6), dockLead);
    expect(s.board).toBeNull();
    expect(view(s).board).toEqual({ offers: [], reason: 'No mission opportunities right now. New ones come up now and then at a dock here, and lapse when the day turns.', sending: false });
  });

  it("are the bay's own work whenever it has cause: a breakout for someone held, whatever the dice say", () => {
    R.INTEL.newWork = [0, 0, 0, 0];
    const s = bay();
    Object.assign(s.agents[0], { status: 'held', held: { day: 0, kind: 'Heist', risk: 'low' } });
    s.agents.push({ ...structuredClone(s.agents[0]), id: 'a901', name: 'Fixture Two', status: 'ready', held: null });
    go(s, mins(6), dockLead);
    expect(s.board.offers.map((o) => o.kind)).toEqual(['breakout']);
    expect(s.board.offers[0].target).toBe('a900');
  });

  it("come up beside the bay's own work: a board of nothing but a breakout does not keep new work off it (1.77.0)", () => {
    R.INTEL.newWork = [0, 0, 0, 0];
    const s = bay();
    Object.assign(s.agents[0], { status: 'held', held: { day: 0, kind: 'Heist', risk: 'low' } });
    s.agents.push({ ...structuredClone(s.agents[0]), id: 'a901', name: 'Fixture Two', status: 'ready', held: null });
    go(s, mins(6), dockLead);
    expect(s.board.offers.map((o) => o.kind)).toEqual(['breakout']);
    R.INTEL.newWork = [1, 1, 1, 1];
    go(s, mins(6), dockLead);
    expect(s.board.offers.some((o) => !R.MISSIONS[o.kind].special)).toBe(true);
    expect(s.board.offers.filter((o) => o.kind === 'breakout')).toHaveLength(1);
  });

  // 1.96.0 — the aligned faction's work comes first, and a young organization is offered nothing at high risk.
  /** A bay in a system of four factions, three of which give work (one is wary of the organization). */
  const LOCALS = [LEAD, 'Fixture Rival', 'Fixture League', 'Fixture Ring'];
  function localBay(seed) {
    const s = bay(seed);
    s.local = { systemAddress: 'fixture', system: 'Fixture System', day: 0, factions: LOCALS.map((name) => ({ name, influence: 0.25 })) };
    s.regard['fixture ring'] = { name: 'Fixture Ring', points: -R.REGARD.cap, dealings: 3, calls: 0, day: 0 };
    return s;
  }
  const boardsOver = (seeds, prepare = () => {}) => {
    const out = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const s = localBay(seed);
      prepare(s);
      go(s, mins(6), dockLead);
      if (s.board) out.push(s);
    }
    return out;
  };

  it("put the aligned faction's work first: the board's first job is its own, with no draw (1.96.0)", () => {
    R.INTEL.newWork = [1, 1, 1, 1];
    R.BAY_EVENTS.chance = 0;
    const runs = boardsOver(120);
    expect(runs).toHaveLength(120);
    for (const s of runs) {
      expect(s.board.offers).toHaveLength(3);
      expect(s.board.offers[0].giver).toBe(LEAD);
      // two draws of "who it is for", for the second and third jobs: the first had none
      expect(s.log.filter((r) => /^board: who the .* is for$/.test(r.what))).toHaveLength(2);
      for (const o of s.board.offers) expect(o.giver).not.toBe('Fixture Ring');   // it gives the organization no work
    }
  });

  it('draw the aligned faction for the other jobs as often as every other faction together (1.96.0)', () => {
    expect(R.BOARD.leadShare).toBe(1 / 2);
    R.INTEL.newWork = [1, 1, 1, 1];
    R.BAY_EVENTS.chance = 0;
    const runs = boardsOver(400);
    const later = runs.flatMap((s) => s.board.offers.slice(1));
    const share = later.filter((o) => o.giver === LEAD).length / later.length;
    expect(later).toHaveLength(800);
    expect(share).toBeGreaterThan(0.44);
    expect(share).toBeLessThan(0.56);
    // and the dice say so: the aligned faction's draw is logged at a half, another faction's at a quarter
    const draws = runs.flatMap((s) => s.log.filter((r) => /^board: who the .* is for$/.test(r.what)));
    expect(new Set(draws.map((r) => `${r.result}:${r.chance}`))).toEqual(new Set([`${LEAD}:0.5`, 'Fixture Rival:0.25', 'Fixture League:0.25']));
  });

  it('draw as before when the aligned faction gives no work: every faction that does is as likely as the next (1.96.0)', () => {
    R.INTEL.newWork = [1, 1, 1, 1];
    R.BAY_EVENTS.chance = 0;
    const runs = boardsOver(60, (s) => { s.regard[LEAD.toLowerCase()] = { name: LEAD, points: -R.REGARD.cap, dealings: 3, calls: 0, day: 0 }; });
    for (const s of runs) {
      expect(s.board.offers.every((o) => o.giver === 'Fixture Rival' || o.giver === 'Fixture League')).toBe(true);
      expect(s.log.filter((r) => /^board: who the .* is for$/.test(r.what)).every((r) => r.chance === 0.5)).toBe(true);
    }
  });

  it('offer a young organization nothing at high risk, until it has sent five teams (1.96.0)', () => {
    expect(R.BOARD.youngUntil).toBe(5);
    R.INTEL.newWork = [1, 1, 1, 1];
    R.BAY_EVENTS.chance = 0;
    const risksAt = (sent) => boardsOver(300, (s) => { s.stats.missionsSent = sent; }).flatMap((s) => s.board.offers.map((o) => o.risk));
    for (const sent of [0, 4]) {
      const risks = risksAt(sent);
      expect(risks).toHaveLength(900);
      expect(risks.includes('high')).toBe(false);
      // low and medium keep the proportion they had: 0.45 to 0.35
      const low = risks.filter((r) => r === 'low').length / risks.length;
      expect(low).toBeGreaterThan(0.51);
      expect(low).toBeLessThan(0.62);
    }
    const grown = risksAt(5);
    const high = grown.filter((r) => r === 'high').length / grown.length;
    expect(high).toBeGreaterThan(0.15);
    expect(high).toBeLessThan(0.25);
  });

  it('still offer a young organization a score to settle at high risk: that is its own rule (1.96.0)', () => {
    R.INTEL.newWork = [0, 0, 0, 0];
    R.BAY_EVENTS.chance = 0;
    const s = localBay(5);
    expect(s.stats.missionsSent).toBe(0);
    s.scores.push({ id: 'k1', fallen: 'Fixture Fallen', by: 'the Fixture crew', kind: 'heist', level: 2, day: 0, settled: null, closed: false });
    go(s, mins(6), dockLead);
    expect(s.board.offers.map((o) => [o.kind, o.risk, o.target])).toEqual([['revenge', 'high', 'k1']]);
  });

  it('say on the Bay 42a tab how often each level brings them, in words', () => {
    const s = bay();
    const intel = view(s).bay.tracks.find((t) => t.id === 'intel');
    expect(intel.lines).toEqual([
      'New mission opportunities now and then, 3 at a time; a roster of 3.',
      'New mission opportunities often, 4 at a time; a roster of 4.',
      'New mission opportunities usually, 5 at a time; a roster of 5.',
      'New mission opportunities at every dock, 5 at a time; a roster of 6, and two actions a dock.',
    ]);
    // and each skill's ladder goes out once, for the rank meter
    const ladders = view(s).rules.ladders;
    expect(Object.keys(ladders)).toEqual(R.SKILL_IDS);
    for (const k of R.SKILL_IDS) expect(ladders[k]).toEqual(R.SKILLS[k].ranks);
  });
});
