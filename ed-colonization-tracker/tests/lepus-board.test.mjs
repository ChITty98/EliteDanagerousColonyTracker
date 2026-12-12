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
