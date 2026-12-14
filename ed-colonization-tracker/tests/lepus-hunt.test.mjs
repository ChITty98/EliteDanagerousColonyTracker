// 1.85.0 — Orion's hunt, Dark Lepus's legend, the reckoning and the score. The hunt is the run's hidden clock: bay
// actions and Orion's callers move it, only the keeper's word tells how near it is, and a false trail puts it back for
// a coin, each by less than the last. When it has run its length the reckoning comes at the next dock at the bay:
// untouchable at the legend's top tier, gone to ground below it, and the score is counted once. Every name here is a
// fixture, and every save is in a temporary folder.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ACTIONS, newRun, applyInput, view } from '../server/lepus/engine.js';
import { CLOSED } from '../server/lepus/core.js';
import { fastForward } from '../server/lepus/autoplay.js';
import { huntView, newHunt, stageOf, trailSize } from '../server/lepus/hunt.js';
import { addLegend, legendView, scoreParts, sizeOf, tierOf, totalOf } from '../server/lepus/score.js';
import { needsOf } from '../server/lepus/needs.js';
import { migrate } from '../server/lepus/migrate.js';
import { RUN_FILES, SCORES_FILE, addScore, loadRun, loadScores } from '../server/lepus/store.js';
import { createLepusApi } from '../server/lepus/api.js';
import * as R from '../server/lepus/rules.js';

// Nothing else comes up at the bay in this file.
R.BAY_EVENTS.chance = 0;

const LEAD = 'Fixture Faction';
const RIVAL = 'Fixture Rival';
const PORT = 'Fixture Port';
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: RIVAL, missionId: id });
const redock = (s) => go(s, mins(6), dockLead);
const said = (s) => s.feed.map((f) => f.text);

let nextId = 1850;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
const agent = (s, name, skills = {}, over = {}) => {
  const a = {
    id: `a${nextId++}`, name, spec: 'marksman', quality: 'solid', skills: { combat: 100, stealth: 0, tech: 0, piloting: 100, politics: 0, ...skills },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0, daring: 0 }, tenure: { kind: 'forGood', at: null, said: [] },
    status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0,
    tier: 'ordinary', hiredFor: 1,
    ...over,
  };
  s.agents.push(a);
  return a;
};
/** A run with Bay 42a and one agent at it, docked there with this dock's action open. */
const withBay = (seed) => {
  const s = go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
  agent(s, 'Fixture One');
  return s;
};
/** One bay action: a training session taken as this dock's action, in whatever a session can still teach. */
const act = (s) => {
  const a = s.agents[0];
  return go(s, { type: 'train', agentId: a.id, skill: R.SKILL_IDS.find((k) => a.skills[k] < 380) });
};
const actAgain = (s) => act(redock(s));
/** A faction that wants the organization stopped, and a day turning with its call to Orion certain or impossible. */
const sworn = (s) => { s.regard[RIVAL.toLowerCase()] = { name: RIVAL, points: -R.REGARD.cap, dealings: 3, calls: 0, day: 0 }; };
const tickWithCalls = (s, chance) => {
  const before = R.REGARD.orion.chance;
  R.REGARD.orion.chance = { low: chance, rising: chance, high: chance, critical: chance };
  try { go(s, { type: 'tick' }); } finally { R.REGARD.orion.chance = before; }
};

describe("Orion's hunt", () => {
  it('starts from nothing, far off, in a new run', () => {
    const s = run();
    expect(s.hunt).toEqual(newHunt());
    expect(s.hunt).toMatchObject({ at: 0, trails: 0, said: 'far', arrived: null, over: null });
    expect(stageOf(s.hunt)).toBe('far');
    expect(ACTIONS).toContain('falseTrail');
  });

  it('moves with every bay action, least while the bay is least exposed', () => {
    const s = withBay();
    const steps = [];
    for (const exposure of [0, 30, 60, 80]) {
      s.bay.exposure = exposure;
      const before = s.hunt.at;
      if (steps.length) redock(s);
      act(s);
      steps.push(Math.round((s.hunt.at - before) * 100) / 100);
    }
    expect(steps).toEqual([R.HUNT.step.low, R.HUNT.step.rising, R.HUNT.step.high, R.HUNT.step.critical]);
    expect(steps).toEqual([0.75, 1, 1.5, 2]);
    // and each action is counted under how exposed the bay was, for the score's secrecy
    expect([s.stats.actsLow, s.stats.actsRising, s.stats.actsHigh, s.stats.actsCritical]).toEqual([1, 1, 1, 1]);
    expect(s.stats.bayActions).toBe(4);
  });

  it('does not move for a dock, play time or a day with no action taken', () => {
    const s = withBay();
    redock(s);
    go(s, mins(40), { type: 'tick' }, dockLead);
    expect(s.hunt.at).toBe(0);
  });

  it('gains ground when a faction calls in Orion', () => {
    const s = withBay();
    sworn(s);
    tickWithCalls(s, 1);
    expect(s.stats.orionCalls).toBe(1);
    expect(s.hunt.at).toBe(R.HUNT.call);
    tickWithCalls(s, 0);
    expect(s.hunt.at).toBe(R.HUNT.call);
  });

  it('is told only in the keeper’s word: where it stands is never in what the page is given', () => {
    const s = withBay();
    s.hunt.at = 123.45;
    const v = view(s);
    expect(Object.keys(v.hunt).sort()).toEqual(['says', 'stage', 'trail', 'word']);
    expect(v.hunt).toMatchObject({ stage: 'trail', word: 'on the trail' });
    expect(v.debug).toBeNull();
    expect(JSON.stringify(v)).not.toContain('123.45');
    // a simulation's hidden view has it; a real run never does, whatever is asked
    expect(view(s, { debug: true }).debug.hunt).toMatchObject({ at: 123.45, length: R.HUNT.length, trails: 0, nextTrail: 20 });
    const real = { ...structuredClone(s), mode: 'real' };
    expect(view(real, { debug: true }).debug).toBeNull();
    expect(JSON.stringify(view(real, { debug: true }))).not.toContain('123.45');
  });

  it('has the keeper say each word once, as it changes, with no figure in it', () => {
    const s = withBay();
    s.hunt.at = R.HUNT.length * 0.4 - 0.5;
    act(s);
    const line = "The keeper: Orion's hounds have a trail, and it is ours.";
    expect(said(s).filter((t) => t === line)).toHaveLength(1);
    expect(s.hunt.said).toBe('trail');
    // at the dock it was said at, it is on the list of what needs the commander; at the next, it is not
    expect(needsOf(s).find((n) => n.kind === 'hunt')).toMatchObject({ tier: 6, tab: 'bay', title: 'The keeper: Orion is on the trail', text: "Orion's hounds have a trail, and it is ours." });
    actAgain(s);
    expect(said(s).filter((t) => t === line)).toHaveLength(1);
    expect(needsOf(s).some((n) => n.kind === 'hunt')).toBe(false);
    // every word of his, at every stage
    for (const at of [0, 90, 150, 185]) {
      s.hunt.at = at;
      expect(huntView(s).says).not.toMatch(/\d/);
      expect(huntView(s).word).not.toMatch(/\d/);
    }
    expect(said(s).filter((t) => t.startsWith('The keeper')).every((t) => !/\d/.test(t))).toBe(true);
  });

  it('stays on the list while Orion is at the door, and leads it once the hounds are through', () => {
    const s = withBay();
    s.hunt.at = R.HUNT.length * 0.9 - 0.5;
    s.hunt.said = 'close';
    act(s);
    expect(said(s)).toContain('The keeper: Orion is at the door. A false trail now, or they find us as we stand.');
    redock(s);
    expect(needsOf(s).find((n) => n.kind === 'hunt')).toMatchObject({ id: 'hunt:door', tier: 1, tab: 'bay', title: 'Orion is at the door' });
    s.hunt.at = R.HUNT.length - 0.5;
    act(s);
    expect(s.hunt.arrived).toEqual({ day: s.clock.day, dock: s.dockSeq });
    expect(said(s)).toContain("Orion's hounds have found the door of Bay 42a. The reckoning comes when you next dock there.");
    expect(needsOf(s)[0]).toMatchObject({ id: 'hunt:here', tier: 0, kind: 'hunt' });
    expect(view(s).hunt).toMatchObject({ stage: 'here', word: 'through the door', trail: { can: false, blocked: "Orion's hounds have found the door: no false trail turns them now." } });
    expect(s.final).toBeNull();   // the reckoning waits for the next dock at the bay
  });
});

describe('a false trail', () => {
  it('cannot be laid while Orion is far off, away from the bay, or without the coin', () => {
    const s = withBay();
    s.coins = 3;
    expect(applyInput(s, { type: 'falseTrail' })).toBe('Orion is far off: there is no trail to lead astray yet.');
    s.hunt.at = 100;
    s.coins = 0;
    expect(applyInput(s, { type: 'falseTrail' })).toBe('A false trail costs 1 coin.');
    s.coins = 3;
    go(s, mins(6), { type: 'dock', station: 'Fixture Elsewhere', faction: RIVAL, allied: false });
    expect(applyInput(s, { type: 'falseTrail' })).toBe('A false trail is laid from Bay 42a.');
    expect(s.coins).toBe(3);
    expect(s.hunt.at).toBe(100);
  });

  it('costs a coin, puts the hunt back, and is no bay action', () => {
    const s = withBay();
    s.coins = 5;
    s.hunt.at = 100;
    s.hunt.said = 'trail';
    const actions = s.stats.bayActions;
    go(s, { type: 'falseTrail' });
    expect(s.hunt).toMatchObject({ at: 80, trails: 1 });
    expect(s.coins).toBe(4);
    expect(s.stats.falseTrails).toBe(1);
    expect(s.stats.bayActions).toBe(actions);
    expect(s.ledger[s.ledger.length - 1]).toMatchObject({ cur: 'coins', delta: -1, why: 'A false trail' });
    expect(said(s)).toContain('The keeper has laid a false trail. That will send them a long way round.');
    expect(view(s).hunt.trail).toEqual({ coins: 1, can: true, blocked: null, laid: 1 });
    // the next is worth less, and takes them a word further off: the keeper says so
    go(s, { type: 'falseTrail' });
    expect(s.hunt.at).toBe(63);
    expect(said(s)).toContain('The keeper: They have lost us. Orion is far off again.');
    expect(applyInput(s, { type: 'falseTrail' })).toBe('Orion is far off: there is no trail to lead astray yet.');
  });

  it('buys less each time, and never less than a step', () => {
    const sizes = [0, 1, 2, 3].map((trails) => Math.round(trailSize({ trails }) * 100) / 100);
    expect(sizes).toEqual([20, 17, 14.45, 12.28]);
    for (let n = 1; n < 60; n++) expect(trailSize({ trails: n })).toBeLessThanOrEqual(trailSize({ trails: n - 1 }));
    expect(trailSize({ trails: 60 })).toBe(R.HUNT.trail.floor);
    // what the keeper says of one goes by its size, and never gives it
    const s = withBay();
    s.coins = 3;
    s.hunt.at = 150;
    s.hunt.said = 'close';
    s.hunt.trails = 7;
    go(s, { type: 'falseTrail' });
    expect(said(s)).toContain('The keeper has laid a false trail. That buys us a while, and less than the last one did.');
    s.hunt.trails = 30;
    go(s, { type: 'falseTrail' });
    expect(said(s)).toContain('The keeper has laid a false trail. They are learning my hand. That bought us very little.');
  });
});

describe("Dark Lepus's legend", () => {
  it('grows by the size of each mission won, a cover-up adding nothing, and never twice for one mission', () => {
    expect(sizeOf({ kind: 'heist', risk: 'low', level: 0 })).toBe(1);
    expect(sizeOf({ kind: 'heist', risk: 'medium', level: 2 })).toBe(2);
    expect(sizeOf({ kind: 'heist', risk: 'medium', level: 3 })).toBe(3);
    expect(sizeOf({ kind: 'ship_massacre', risk: 'high', level: 7 })).toBe(5);
    expect(sizeOf({ kind: 'ship_massacre', risk: 'high', level: 10 })).toBe(6);
    expect(sizeOf({ kind: 'coverup', risk: 'high', level: 9 })).toBe(0);
    const s = withBay();
    const m = { kind: 'heist', risk: 'high', level: 6 };
    addLegend(s, m);
    addLegend(s, m);
    expect(s.legend.points).toBe(5);
    addLegend(s, { kind: 'coverup', risk: 'low', level: 0 });
    expect(s.legend.points).toBe(5);
  });

  it('climbs through four tiers, each said when it is reached', () => {
    expect([0, 59, 60, 179, 180, 399, 400, 9000].map((p) => tierOf(p).id)).toEqual(['rumour', 'rumour', 'shadows', 'shadows', 'rivals', 'rivals', 'known', 'known']);
    expect(tierOf(400)).toMatchObject({ name: 'a name that needs no explaining', top: true });
    const s = withBay();
    s.legend.points = 58;
    const lines = [];
    addLegend(s, { kind: 'heist', risk: 'low', level: 0 }, lines);
    expect(lines).toEqual([]);
    addLegend(s, { kind: 'heist', risk: 'medium', level: 0 }, lines);
    expect(s.legend.points).toBe(61);
    expect(lines).toEqual(['Word of this one travels. Dark Lepus is a name the shadows use now.']);
    expect(said(s)).toContain('Dark Lepus is a name the shadows use now.');
  });

  it('is shown as a place on a meter that runs to the top tier, in words', () => {
    const s = withBay();
    s.legend.points = 100;
    expect(legendView(s)).toMatchObject({ tier: 'shadows', name: 'a name the shadows use', index: 1, top: false, share: 0.25 });
    expect(legendView(s).tiers.map((t) => t.from)).toEqual([0, 0.15, 0.45, 1]);
    s.legend.points = 950;
    expect(legendView(s)).toMatchObject({ tier: 'known', top: true, share: 1 });
    expect(view(s).legend).toEqual(legendView(s));
  });

  it('is what a played run’s wins come to', () => {
    const s = run(21);
    fastForward(s, { docks: 60, minutesPerLoop: 8, onFootEvery: 10, tickEvery: 8 });
    const won = s.missions.filter((m) => m.status === 'collected' && m.debrief.success);
    expect(won.length).toBeGreaterThan(3);
    expect(won.length).toBe(s.stats.successes);   // few enough that every debrief is still kept
    expect(s.legend.points).toBe(won.reduce((n, m) => n + sizeOf(m), 0));
    expect(won.every((m) => m.legendDone)).toBe(true);
  });
});

describe('the reckoning', () => {
  /** Orion's hounds through the door, with the commander still at the dock the last action was taken at. */
  const atTheEnd = (points = 0) => {
    const s = withBay();
    s.legend.points = points;
    s.hunt.at = R.HUNT.length - 0.5;
    s.hunt.said = 'door';
    act(s);
    return s;
  };

  it('comes at the next dock at the bay, and not before', () => {
    const s = atTheEnd();
    go(s, mins(6), { type: 'dock', station: 'Fixture Elsewhere', faction: RIVAL, allied: false });
    expect(s.final).toBeNull();
    redock(s);
    expect(s.final).toMatchObject({ ending: 'ground', endingName: 'gone to ground', tier: 'rumour', day: s.clock.day, dock: s.dockSeq });
    expect(s.hunt).toMatchObject({ over: 'ground', overAt: { day: s.clock.day, dock: s.dockSeq } });
  });

  it('below the top tier, Dark Lepus goes to ground: the bay closes, and nothing in it is taken away', () => {
    const s = atTheEnd(399);
    const agents = s.agents.length;
    redock(s);
    expect(s.final.ending).toBe('ground');
    expect(s.bay.closed).toEqual({ day: s.clock.day });
    expect([s.agents.length, s.bay.levels, s.wall.length]).toEqual([agents, s.bay.levels, 0]);
    expect(said(s).some((t) => t.startsWith("The reckoning. Orion's hounds came through the door of Bay 42a and found an empty pad."))).toBe(true);
    expect(said(s)).toContain(`The run's score is ${s.final.score}. It is counted once, and it is locked.`);
    const v = view(s);
    expect(v.bay).toMatchObject({ closed: true, actionOpen: false, canGoDark: false, actionNote: CLOSED });
    expect(v.bay.tracks.every((t) => !t.canBuy)).toBe(true);
    expect(v.board).toMatchObject({ offers: [], reason: CLOSED });
    expect(v.hunt).toMatchObject({ stage: 'ground', word: 'gone to ground', trail: null });
    // it leads what needs the commander at the dock it came at
    expect(needsOf(s)[0]).toMatchObject({ tier: 0, kind: 'reckoning', tab: 'bay', title: 'The reckoning: Dark Lepus has gone to ground' });
    // nothing starts there again
    const one = s.agents[0];
    for (const input of [{ type: 'train', agentId: one.id, skill: 'combat' }, { type: 'buyLevel', track: 'training' }, { type: 'goDark' }, { type: 'falseTrail' }, { type: 'passMission' }, { type: 'buyShip', hull: 'sidewinder' }]) {
      expect(applyInput(s, input)).toBe(CLOSED);
    }
    // and the day turning changes nothing in it
    s.bay.exposure = 40;
    const lines = s.feed.length;
    go(s, { type: 'tick' }, mins(6), dockLead);
    expect([s.bay.exposure, s.feed.length, s.candidate, s.board]).toEqual([40, lines, null, null]);
    expect(needsOf(s)).toEqual([]);
  });

  it('still puts a team that is out and holding for the commander’s word on the list once the bay has closed', () => {
    const s = atTheEnd();
    // A team still out, holding on a question, when the hounds come through the door.
    s.missions.push({
      id: 'mFixture', seq: 99, status: 'out', kind: 'heist', risk: 'low', level: 0, assignments: [{ agentId: s.agents[0].id, shipId: null }], phaseEndsAt: 0,
      pending: { key: 'seen', title: 'Seen going in', text: 'They were seen.', choices: [{ id: 'press', label: 'Press on', note: 'Harder from here.' }] },
    });
    redock(s);
    expect(s.bay.closed).toBeTruthy();
    const kinds = needsOf(s).map((n) => n.kind);
    expect(kinds).toEqual(['reckoning', 'question']);
    expect(needsOf(s)[1]).toMatchObject({ tier: 1, missionId: 'mFixture', answer: 'decide', title: 'Fixture One needs your word' });
    // and at later docks, with the reckoning said, the team is still there to be answered
    redock(s);
    expect(needsOf(s).map((n) => n.kind)).toEqual(['question']);
  });

  it('at the top tier, Dark Lepus is untouchable: the hunt is over and the bay carries on', () => {
    const s = atTheEnd(400);
    redock(s);
    expect(s.final).toMatchObject({ ending: 'untouchable', endingName: 'untouchable', tier: 'known', tierName: 'a name that needs no explaining' });
    expect(s.bay.closed).toBeUndefined();
    expect(said(s).some((t) => t.startsWith("The reckoning. Orion's hounds came to the door of Bay 42a and were called off"))).toBe(true);
    expect(needsOf(s)[0]).toMatchObject({ tier: 0, kind: 'reckoning', title: 'The reckoning: Dark Lepus is untouchable' });
    expect(view(s).hunt).toMatchObject({ stage: 'over', word: 'called off', trail: null });
    // the bay still works, the hunt no longer moves, and no call brings Orion's hounds
    const at = s.hunt.at;
    act(s);
    actAgain(s);
    expect(s.hunt.at).toBe(at);
    sworn(s);
    tickWithCalls(s, 1);
    expect(s.stats.orionCalls).toBe(0);
    expect(applyInput(s, { type: 'falseTrail' })).toBe('The hunt is over.');
  });

  it('counts what teams already home have won toward the name, read or not', () => {
    const s = atTheEnd(398);
    const home = { id: 'mFixture', seq: 99, status: 'back', kind: 'heist', risk: 'medium', level: 0, assignments: [], result: { success: true } };
    const lost = { id: 'mFixture2', seq: 100, status: 'back', kind: 'heist', risk: 'high', level: 9, assignments: [], result: { success: false } };
    s.missions.push(home, lost);
    go(s, mins(6), dockLead);
    expect(s.legend.points).toBe(400);
    expect(s.final.ending).toBe('untouchable');
    expect([home.legendDone, lost.legendDone]).toEqual([true, undefined]);
    addLegend(s, home);                       // the debrief, read later, adds nothing more
    expect(s.legend.points).toBe(400);
  });

  it('locks the score: nothing that happens afterwards changes it', () => {
    const s = atTheEnd(400);
    redock(s);
    const kept = structuredClone(s.final);
    expect(kept.score).toBe(totalOf(kept.parts));
    expect(kept.parts.find((p) => p.id === 'untouchable')).toMatchObject({ n: 1, each: 200, points: 200 });
    s.stats.successes += 50;
    s.legend.points += 500;
    actAgain(s);
    go(s, { type: 'tick' });
    redock(s);
    expect(s.final).toEqual(kept);
    expect(view(s).final).toEqual(kept);
    expect(needsOf(s).some((n) => n.kind === 'reckoning')).toBe(false);   // said at the dock it came at, and no longer
  });

  it('ends a played run cleanly: what was out still comes home and is read, and nothing more starts', () => {
    const s = run(11);
    fastForward(s, { docks: 120, minutesPerLoop: 8, onFootEvery: 10, tickEvery: 8 });
    expect(s.bay).toBeTruthy();
    s.hunt.at = R.HUNT.length - 0.1;
    s.hunt.said = 'door';
    const sum = fastForward(s, { docks: 40, minutesPerLoop: 8, onFootEvery: 10, tickEvery: 8 });
    expect(s.final).toMatchObject({ ending: 'ground' });
    expect(sum).toMatchObject({ ending: 'gone to ground', score: s.final.score, huntWord: 'gone to ground' });
    expect(sum.reckoningAtDock).toBeGreaterThan(0);
    expect(s.bay.closed).toBeTruthy();
    expect(s.missions.every((m) => m.status === 'collected')).toBe(true);
    const kept = structuredClone(s.final);
    const sent = s.stats.missionsSent;
    const later = fastForward(s, { docks: 30, minutesPerLoop: 8, onFootEvery: 10, tickEvery: 8 });
    expect(s.final).toEqual(kept);
    expect(s.stats.missionsSent).toBe(sent);
    expect(later).toMatchObject({ reckoningAtDock: null, ending: 'gone to ground' });
  });

  it('tells fast-forward where Orion stands while the hunt is on', () => {
    const s = run(5);
    const sum = fastForward(s, { docks: 30, minutesPerLoop: 8, onFootEvery: 10, tickEvery: 8 });
    expect(sum).toMatchObject({ huntWord: 'far off', reckoningAtDock: null, ending: null, score: null });
  });
});

describe('the score', () => {
  it('counts the two legends, the agents, the bay, the wins and secrecy, and a bay lost against it', () => {
    const s = withBay();
    Object.assign(s.agents[0], { skills: { combat: 250, stealth: 900, tech: 0, piloting: 100, politics: 0 }, ribbons: ['first', 'ten'] });
    agent(s, 'Fixture Two', { tech: 730 }, { spec: 'spy', ribbons: ['first'] });
    Object.assign(s.bay.levels, { training: 2, intel: 1 });
    Object.assign(s.stats, { successes: 12, masters: 1, baysLost: 1, actsLow: 3, actsRising: 2, actsHigh: 1, actsCritical: 0 });
    s.legend.points = 77;
    const rows = (ending) => Object.fromEntries(scoreParts(s, ending).map((p) => [p.id, [p.n, p.each, p.points]]));
    expect(rows(null)).toEqual({
      legend: [77, 1, 77],
      own: [1, 3, 3],            // the one on-foot mission done for the aligned faction; the rival's is not the commander's legend
      ranks: [9, 2, 18],         // their own skills: Combat at 2, Tech at 7
      ribbons: [3, 3, 9],
      agents: [2, 5, 10],
      masters: [1, 25, 25],
      levels: [3, 5, 15],
      wins: [12, 1, 12],
      secrecy: [67, 1, 67],      // three actions at low exposure and two at rising, of six
      untouchable: [0, 200, 0],
      lost: [1, -150, -150],
    });
    expect(totalOf(scoreParts(s, null))).toBe(86);
    expect(totalOf(scoreParts(s, 'untouchable'))).toBe(286);
    expect(scoreParts(s, null).every((p) => typeof p.label === 'string' && p.label.length > 0)).toBe(true);
    // a simulation's hidden view shows what the run would score as it stands
    expect(view(s, { debug: true }).debug).toMatchObject({ legendPoints: 77, score: { total: 86 } });
  });

  it('gives secrecy nothing before any bay action, and all of it when every action was taken at low exposure', () => {
    const s = withBay();
    const secrecy = () => scoreParts(s, null).find((p) => p.id === 'secrecy').points;
    expect(secrecy()).toBe(0);
    act(s);
    actAgain(s);
    expect(secrecy()).toBe(100);
    s.bay.exposure = 60;
    actAgain(s);
    actAgain(s);
    expect(secrecy()).toBe(50);
  });
});

describe('carrying a 1.84 save forward', () => {
  /** A played run made to look as 1.84 saved it. */
  const asV18 = (s) => {
    const j = structuredClone(s);
    delete j.hunt;
    delete j.legend;
    delete j.final;
    for (const k of ['falseTrails', 'actsLow', 'actsRising', 'actsHigh', 'actsCritical']) delete j.stats[k];
    for (const m of j.missions) delete m.legendDone;
    j.version = 18;
    return j;
  };
  const played = () => {
    const s = run(21);
    fastForward(s, { docks: 60, minutesPerLoop: 8, onFootEvery: 10, tickEvery: 8 });
    return s;
  };

  it('starts the hunt from nothing, and makes the legend up from the run’s own record', () => {
    const s = played();
    const kept = s.missions.filter((m) => m.status === 'collected' && m.debrief.success && m.kind !== 'coverup');
    const points = kept.reduce((n, m) => n + sizeOf(m), 0);
    expect(kept.length).toBeGreaterThan(3);
    const j = migrate(asV18(s));
    expect(j.version).toBe(20);
    expect(R.SAVE_VERSION).toBe(20);
    expect(j.hunt).toEqual(newHunt());
    expect(j.final).toBeNull();
    expect(j.legend).toEqual({ points });
    expect(j.stats).toMatchObject({ falseTrails: 0, actsLow: 0, actsRising: 0, actsHigh: 0, actsCritical: 0 });
    expect(j.missions.filter((m) => m.legendDone).map((m) => m.id)).toEqual(kept.map((m) => m.id));
    expect([j.agents.length, j.ships.length, j.coins, j.stats.successes]).toEqual([s.agents.length, s.ships.length, s.coins, s.stats.successes]);
  });

  it('counts each win older than the debriefs still kept at the kept wins’ average, and a cover-up never', () => {
    const s = played();
    const kept = s.missions.filter((m) => m.status === 'collected' && m.debrief.success && m.kind !== 'coverup');
    const points = kept.reduce((n, m) => n + sizeOf(m), 0);
    const old = asV18(s);
    old.stats.successes += 6;      // six more wins than the save still holds debriefs for,
    old.stats.coverups += 2;       // two of them cover-ups
    expect(migrate(old).legend).toEqual({ points: Math.round(points + 4 * (points / kept.length)) });
    // with no debrief kept at all, each win counts the least a win can
    const bare = asV18(s);
    bare.missions = [];
    Object.assign(bare.stats, { successes: 5, coverups: 1 });
    expect(migrate(bare).legend).toEqual({ points: 4 });
  });

  it('keeps a copy of the file as it was, beside the save', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-hunt-'));
    try {
      const text = JSON.stringify(asV18(played()));
      fs.writeFileSync(path.join(dir, RUN_FILES.sim), text);
      const j = loadRun(dir, 'sim');
      expect(j).toMatchObject({ version: 20, mode: 'sim', hunt: { at: 0 } });
      expect(fs.readdirSync(dir).sort()).toEqual(['dark-lepus-sim.json', 'dark-lepus-sim.v18-backup.json']);
      expect(fs.readFileSync(path.join(dir, 'dark-lepus-sim.v18-backup.json'), 'utf8')).toBe(text);
      expect(JSON.parse(fs.readFileSync(path.join(dir, RUN_FILES.sim), 'utf8')).version).toBe(20);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("past runs' scores", () => {
  let dir;
  let api;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-hunt-'));
    api = createLepusApi({ dir, now: () => 1234567 });
  });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  function call(method, url, body) {
    return new Promise((resolve) => {
      const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      req.method = method;
      const res = { status: 0, writeHead(st) { this.status = st; }, end(text) { resolve({ status: this.status, body: JSON.parse(text) }); } };
      api.handle(req, res, new URL(url, 'http://localhost'));
    });
  }
  const sim = (body) => call('POST', '/api/lepus/sim', body);
  const actOn = (body) => call('POST', '/api/lepus/act', body);
  const scoresFile = () => path.join(dir, SCORES_FILE);
  /** A simulation played through the handler to its reckoning: Orion's hounds put at the door's end by hand. */
  const toTheEnd = async (seed) => {
    await sim({ type: 'reset', seed, leadFaction: LEAD });
    await sim({ type: 'onfoot' });
    await sim({ type: 'onfoot', side: 'rival' });
    await sim({ type: 'dock', where: 'lead' });
    await actOn({ type: 'buyBay' });
    const s = api.peek('sim');
    const one = agent(s, 'Fixture One');
    s.hunt.at = R.HUNT.length - 0.5;
    s.hunt.said = 'door';
    await actOn({ type: 'train', agentId: one.id, skill: 'combat' });
    await sim({ type: 'time', minutes: 6 });
    return sim({ type: 'dock', where: 'lead' });
  };

  it('are kept in a file of their own, once for each run, and ride with every view', async () => {
    expect((await call('GET', '/api/lepus/state')).body.view.past).toEqual([]);
    expect(fs.existsSync(scoresFile())).toBe(false);
    const ended = await toTheEnd(42);
    const final = ended.body.view.final;
    expect(final).toMatchObject({ ending: 'ground', mode: 'sim' });
    const file = JSON.parse(fs.readFileSync(scoresFile(), 'utf8'));
    expect(file).toMatchObject({ version: 1, runs: [{ id: final.id, score: final.score, ending: 'ground', savedAt: new Date(1234567).toISOString() }] });
    expect(ended.body.view.past.map((p) => p.id)).toEqual([final.id]);
    await sim({ type: 'time', minutes: 6 });
    await sim({ type: 'dock', where: 'lead' });
    expect(JSON.parse(fs.readFileSync(scoresFile(), 'utf8')).runs).toHaveLength(1);
    // a handler started later reads the same file, and adds nothing for a run it already holds
    const again = createLepusApi({ dir, now: () => 7654321 });
    again.peek('sim');
    expect(loadScores(dir)).toMatchObject({ ok: true, runs: [{ id: final.id }] });
  });

  it('outlast a fresh run, and the finished run is copied aside before the new one takes its place', async () => {
    const final = (await toTheEnd(42)).body.view.final;
    const reset = await sim({ type: 'reset', seed: 43, leadFaction: LEAD });
    expect(reset.body.view).toMatchObject({ final: null, bay: null, hunt: { stage: 'far' } });
    expect(reset.body.view.past.map((p) => p.id)).toEqual([final.id]);
    expect(fs.readdirSync(dir).sort()).toEqual(['dark-lepus-scores.json', 'dark-lepus-sim.ended-backup.json', 'dark-lepus-sim.json']);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'dark-lepus-sim.ended-backup.json'), 'utf8'))).toMatchObject({ rng: { seed: 42 }, final: { id: final.id } });
    // a run that has had no reckoning is started over as before, with no copy made
    await sim({ type: 'reset', seed: 44, leadFaction: LEAD });
    expect(fs.readdirSync(dir).filter((n) => n.includes('ended'))).toEqual(['dark-lepus-sim.ended-backup.json']);
    // and a second finished run is listed with the first, the latest first
    const second = (await toTheEnd(45)).body.view;
    expect(second.past.map((p) => p.id)).toEqual([second.final.id, final.id]);
  });

  it('tell two runs from the same seed apart when they were played differently, and keep one played the same once', async () => {
    const first = (await toTheEnd(42)).body.view.final;
    // The same seed again, played the same way: the same run, kept once.
    const same = (await toTheEnd(42)).body.view;
    expect(same.final.id).toBe(first.id);
    expect(same.past).toHaveLength(1);
    // And again, with one more on-foot mission done on the way: another run, with another score.
    await sim({ type: 'reset', seed: 42, leadFaction: LEAD });
    await sim({ type: 'onfoot' });
    await sim({ type: 'onfoot' });
    await sim({ type: 'onfoot', side: 'rival' });
    await sim({ type: 'dock', where: 'lead' });
    await actOn({ type: 'buyBay' });
    const s = api.peek('sim');
    const one = agent(s, 'Fixture One');
    s.hunt.at = R.HUNT.length - 0.5;
    s.hunt.said = 'door';
    await actOn({ type: 'train', agentId: one.id, skill: 'combat' });
    await sim({ type: 'time', minutes: 6 });
    const other = (await sim({ type: 'dock', where: 'lead' })).body.view;
    expect(other.final.id).not.toBe(first.id);
    expect(other.final.score).toBe(first.score + R.SCORE.own);
    expect(other.past.map((p) => p.id)).toEqual([other.final.id, first.id]);
  });

  it('are never written over when the file there cannot be read: it is copied aside and left as it is', async () => {
    fs.writeFileSync(scoresFile(), 'not json at all');
    const ended = await toTheEnd(42);
    expect(ended.body.view.final).toMatchObject({ ending: 'ground' });
    expect(ended.body.view.past).toEqual([]);
    expect(fs.readFileSync(scoresFile(), 'utf8')).toBe('not json at all');
    expect(fs.readFileSync(path.join(dir, 'dark-lepus-scores.unreadable-backup.json'), 'utf8')).toBe('not json at all');
    expect(addScore(dir, { id: 'x', score: 1 })).toBeNull();
  });

  it('take a false trail through the handler like any other action', async () => {
    await sim({ type: 'reset', seed: 42, leadFaction: LEAD });
    const r = await actOn({ type: 'falseTrail' });
    expect(r.body).toMatchObject({ ok: false, error: 'Orion is far off: there is no trail to lead astray yet.' });
  });
});
