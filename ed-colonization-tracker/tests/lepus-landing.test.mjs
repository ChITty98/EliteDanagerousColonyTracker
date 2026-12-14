// 1.96.0 — a word from Dark Lepus when the commander lands: one ready-made sentence for a co-pilot to say, built from
// the titles the "what needs you" list already shows. At the bay it speaks for what is waiting there; anywhere else
// only for a team holding for the commander's word and a candidate. Each thing is said at one landing and not again
// until it changes. Every name here is a fixture.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newRun, applyInput } from '../server/lepus/engine.js';
import { needsOf } from '../server/lepus/needs.js';
import { landingIds, landingLine } from '../server/lepus/landing.js';
import { createLepusApi } from '../server/lepus/api.js';
import { saveRun, RUN_FILES } from '../server/lepus/store.js';
import { newReal } from '../server/lepus/station.js';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const dockElsewhere = { type: 'dock', station: 'Fixture Outpost', faction: 'Fixture League', allied: false };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id });
const agent = (id, name) => ({
  id, name, spec: 'marksman', quality: 'solid', skills: { combat: 300, stealth: 100, tech: 100, piloting: 150, politics: 0 },
  potential: { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0 },
  tenure: { kind: 'forGood', at: null, said: [] }, status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
  heat: 0, mood: 0, sourFor: 0, notice: null, gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
  peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null, ribbons: [], nickname: null, cleanRun: 0,
  record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
  company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0, tier: 'ordinary', hiredFor: 1,
});
const NEW_WORK = [...R.INTEL.newWork];
const EVENTS = R.BAY_EVENTS.chance;
const RECRUIT = R.RECRUIT.chance;
beforeEach(() => { R.INTEL.newWork = [0, 0, 0, 0]; R.BAY_EVENTS.chance = 0; R.RECRUIT.chance = 0; });
afterEach(() => { R.INTEL.newWork = [...NEW_WORK]; R.BAY_EVENTS.chance = EVENTS; R.RECRUIT.chance = RECRUIT; });

/** A bay with two agents, docked at it, nothing on the board and nothing waiting. */
function bay(seed = 7) {
  const s = go(newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT }), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
  s.agents.push(agent('a900', 'Fixture One'), agent('a901', 'Fixture Two'));
  s.board = null;
  return go(s, mins(6), dockLead);
}
const teamBack = (id, kind) => ({ id, kind, status: 'back', assignments: [] });
const teamAsking = (id, agents) => ({
  id, kind: 'espionage', status: 'out', assignments: agents.map((agentId) => ({ agentId })), noise: null,
  pending: { key: 'opening', title: 'An opening', text: 'There is more to take.', choices: [] },
});
const oneJob = (s) => ({ drawnAtDock: s.dock.seq, offers: [{ kind: 'heist', risk: 'low', seconds: 600, level: 0, noise: { win: 0, clean: 0 } }] });

describe('the sentence for a landing at Bay 42a', () => {
  it('is nothing when nothing is waiting', () => {
    const s = bay();
    expect(s.dock.isBay).toBe(true);
    expect(landingLine(s)).toBeNull();
  });

  it('names the one thing waiting, in the words the list shows it in', () => {
    const s = bay();
    s.missions.push(teamBack('m1', 'espionage'));
    expect(needsOf(s).find((n) => n.kind === 'back').title).toBe('The espionage team is back');
    expect(landingLine(s)).toEqual({ line: 'Dark Lepus: the espionage team is back.', ids: ['back:m1'] });
  });

  it('leads with the most pressing and counts the rest, in words', () => {
    const s = bay();
    s.missions.push(teamBack('m1', 'heist'), teamBack('m2', 'sabotage'));
    s.candidate = { name: 'Fixture Three', spec: 'enforcer', tier: 'ordinary' };
    const two = landingLine(s);
    expect(two.line).toBe('Dark Lepus: the heist team is back, and two more are waiting.');
    expect(two.ids).toEqual(['back:m1', 'back:m2', 'candidate:Fixture Three']);
    s.missions.pop();
    expect(landingLine(s).line).toBe('Dark Lepus: the heist team is back, and one more is waiting.');
  });

  it('keeps a name as it is written, and makes a small letter of anything else', () => {
    const s = bay();
    s.missions.push(teamAsking('m3', ['a900', 'a901']));
    expect(landingLine(s).line).toBe('Dark Lepus: Fixture One and Fixture Two need your word.');
    s.missions = [];
    s.candidate = { name: 'Fixture Three', spec: 'enforcer', tier: 'ordinary' };
    expect(landingLine(s).line).toBe('Dark Lepus: Fixture Three, enforcer, wants in.');
    s.candidate = null;
    s.event = { key: 'talk', day: s.clock.day };
    expect(landingLine(s)).toEqual({ line: 'Dark Lepus: talk about pad 42.', ids: [`event:talk:${s.clock.day}`] });
  });

  it('gives the count a sentence of its own after a title that has a comma in it', () => {
    const s = bay();
    // An errand, as a run of the commander's own holds one: the list shows it with a colon.
    s.real = { ...newReal(null), errand: { kind: 'bartender', reason: 0, salvage: R.ERRANDS.salvage, day: s.clock.day } };
    expect(needsOf(s).find((n) => n.kind === 'errand').title).toBe('An errand: a trade at the bar');
    expect(landingLine(s)).toEqual({ line: 'Dark Lepus: an errand, a trade at the bar.', ids: [`errand:${s.clock.day}:bartender`] });
    s.board = oneJob(s);
    // Not "an errand, a trade at the bar, and one more is waiting", which reads as three things.
    expect(landingLine(s).line).toBe('Dark Lepus: an errand, a trade at the bar. One more is waiting.');
    s.real = null;
    s.candidate = { name: 'Fixture Three', spec: 'enforcer', tier: 'ordinary' };
    expect(landingLine(s).line).toBe('Dark Lepus: Fixture Three, enforcer, wants in. One more is waiting.');
    s.candidate = null;
    s.agents.push(agent('a902', 'Fixture Three'));
    s.missions.push(teamAsking('m3', ['a900', 'a901', 'a902']), teamBack('m1', 'heist'));
    expect(landingLine(s).line).toBe('Dark Lepus: Fixture One, Fixture Two and Fixture Three need your word. Two more are waiting.');
    s.missions = [];
    s.event = { key: 'hull', day: s.clock.day };
    expect(landingLine(s).line).toBe('Dark Lepus: a hull, cheap, with a dirty title. One more is waiting.');
  });

  it("speaks of work on the board while this dock's action is open, and not once it is used", () => {
    const s = bay();
    s.board = oneJob(s);
    expect(s.bay.actionsLeft).toBeGreaterThan(0);
    expect(landingLine(s)).toEqual({ line: 'Dark Lepus: there is work on the board.', ids: [`board:${s.dock.seq}`] });
    s.missions.push(teamBack('m1', 'heist'));
    expect(landingLine(s).line).toBe('Dark Lepus: the heist team is back, and one more is waiting.');
    s.bay.actionsLeft = 0;
    expect(landingLine(s)).toEqual({ line: 'Dark Lepus: the heist team is back.', ids: ['back:m1'] });
  });

  it("leaves Orion, the bay's exposure and upkeep to the list: they are not spoken", () => {
    const s = bay();
    s.bay.exposure = 100;
    s.ships.push({ id: 's900', name: 'Fixture Ship 01', hull: 'adder', condition: 5, status: 'ready' });
    const kinds = needsOf(s).map((n) => n.kind);
    expect(kinds).toContain('exposed');
    expect(kinds).toContain('repair');
    expect(landingLine(s)).toBeNull();
  });

  it('has no figure in it, whatever is waiting', () => {
    const s = bay();
    s.missions.push(teamBack('m1', 'heist'), teamBack('m2', 'sabotage'), teamAsking('m3', ['a900']));
    s.candidate = { name: 'Fixture Three', spec: 'enforcer', tier: 'senior' };
    s.board = oneJob(s);
    const { line } = landingLine(s);
    expect(line).toBe('Dark Lepus: Fixture One needs your word, and four more are waiting.');
    expect(/\d/.test(line)).toBe(false);
  });
});

describe('the sentence for a landing anywhere else', () => {
  it('speaks only for a team holding for your word and a candidate', () => {
    const s = bay();
    s.missions.push(teamBack('m1', 'heist'));
    s.board = oneJob(s);
    go(s, mins(6), dockElsewhere);
    expect(s.dock.isBay).toBe(false);
    expect(needsOf(s).some((n) => n.kind === 'back')).toBe(true);   // still on the list
    expect(landingLine(s)).toBeNull();                               // and not spoken away from the bay
    s.candidate = { name: 'Fixture Three', spec: 'enforcer', tier: 'ordinary' };
    expect(landingLine(s)).toEqual({ line: 'Dark Lepus: Fixture Three, enforcer, wants in.', ids: ['candidate:Fixture Three'] });
    s.missions.push(teamAsking('m3', ['a900']));
    expect(landingLine(s).line).toBe('Dark Lepus: Fixture One needs your word, and one more is waiting.');
  });

  it('is nothing once the commander has left the station', () => {
    const s = bay();
    s.missions.push(teamBack('m1', 'heist'));
    s.dock.away = true;
    expect(landingLine(s)).toBeNull();
  });
});

describe('each thing is said at one landing', () => {
  it('leaves out what has been said, and speaks only for what is new', () => {
    const s = bay();
    s.missions.push(teamBack('m1', 'heist'));
    const first = landingLine(s);
    const said = new Set(first.ids);
    expect(landingLine(s, said)).toBeNull();
    s.missions.push(teamBack('m2', 'sabotage'));
    expect(landingLine(s, said)).toEqual({ line: 'Dark Lepus: the sabotage team is back.', ids: ['back:m2'] });
  });

  it('knows every id that could be said, so a caller can forget what has gone', () => {
    const s = bay();
    s.missions.push(teamBack('m1', 'heist'));
    s.board = oneJob(s);
    const ids = landingIds(s);
    expect(ids.has('back:m1')).toBe(true);
    expect(ids.has(`board:${s.dock.seq}`)).toBe(true);
    s.board = null;
    expect(landingIds(s).has(`board:${s.dock.seq}`)).toBe(false);
  });
});

describe('the door for a host: landing()', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-landing-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const realRun = (prepare) => {
    const s = bay();
    prepare(s);
    saveRun(dir, 'real', { ...s, mode: 'real' });
    return createLepusApi({ dir, now: () => 1234567 });
  };

  it('is null with no run of your own, whatever the simulation holds', () => {
    const s = bay();
    s.missions.push(teamBack('m1', 'heist'));
    saveRun(dir, 'sim', s);
    expect(createLepusApi({ dir }).landing()).toBeNull();
  });

  it('counts a thing as said only once the host says it has spoken', () => {
    const api = realRun((s) => { s.missions.push(teamBack('m1', 'heist')); });
    const first = api.landing();
    expect(first.line).toBe('Dark Lepus: the heist team is back.');
    expect(api.landing().line).toBe(first.line);     // offered, never spoken: offered again at the next landing
    first.spoken();
    expect(api.landing()).toBeNull();                // spoken: not again
  });

  it('says a thing afresh when it has gone and come back, and writes nothing to the save for any of it', () => {
    const api = realRun((s) => { s.missions.push(teamBack('m1', 'heist')); });
    const file = path.join(dir, RUN_FILES.real);
    const before = fs.readFileSync(file, 'utf8');
    api.landing().spoken();
    expect(api.landing()).toBeNull();
    const run = api.peek('real');
    const kept = run.missions.splice(0, 1);
    expect(api.landing()).toBeNull();                // gone: forgotten
    run.missions.push(...kept);
    expect(api.landing().line).toBe('Dark Lepus: the heist team is back.');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(JSON.parse(before).saidAtLanding).toBeUndefined();
  });

  it('forgets what was said when the app starts again: it is not in the save', () => {
    const api = realRun((s) => { s.missions.push(teamBack('m1', 'heist')); });
    api.landing().spoken();
    expect(api.landing()).toBeNull();
    expect(createLepusApi({ dir }).landing().line).toBe('Dark Lepus: the heist team is back.');
  });
});
