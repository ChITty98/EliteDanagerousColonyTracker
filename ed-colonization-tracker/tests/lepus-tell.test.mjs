// 1.71.0 — the game says more of what happened and why: the debrief's account of what counted on a job, each
// agent's own reasons for how they feel, and one list of what needs the commander, with a picture slot for each
// kind of thing on it. Every name here is a fixture.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { newRun, step, applyInput, view } from '../server/lepus/engine.js';
import { makeCandidate, nudge, whyOf, moodSays } from '../server/lepus/people.js';
import { whatCounted, carriedIt } from '../server/lepus/afterword.js';
import { needsOf, ART_SLOTS } from '../server/lepus/needs.js';
import { createLepusApi, ART_FOLDER } from '../server/lepus/api.js';
import * as R from '../server/lepus/rules.js';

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
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id }); // 1.80.0: 4 + 6 coins, as two jobs paid before
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
const redock = (s) => go(s, mins(6), dockLead);

let nextId = 1200;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
const agent = (s, spec = 'marksman', skills = {}, over = {}) => {
  const id = `a${nextId++}`;
  const { traits, ...rest } = over;
  const a = {
    id, name: `Agent ${id}`, spec, quality: 'solid', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0, ...skills },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, ...traits }, tenure: { kind: 'forGood', at: null, said: [] },
    status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0,
    ...rest,
  };
  s.agents.push(a);
  return a;
};
const ship = (s, hull = 'sidewinder', over = {}) => {
  const x = { id: `s${nextId++}`, name: `Fixture Ship ${nextId}`, hull, status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {}, ...over };
  s.ships.push(x);
  return x;
};
const board = (s, kind, risk = 'medium', level = 2, extra = {}) => {
  s.board = { drawnAtDock: s.dock.seq, offers: [{ kind, risk, seconds: R.MISSION_SECONDS[risk], level, ...extra }] };
  if (s.bay.actionsLeft < 1) s.bay.actionsLeft = 1;
  return s;
};
const SEALED = { success: true, aborted: false, failed: false, harm: false, injured: [], shipsLost: [], shipDamage: [], arrested: [], gearDamage: [], dead: null, coins: 0, salvage: 0, heat: {}, exposure: 0 };
const teamOf = (pairs, riskiest) => ({ assignments: pairs.map(([a, x]) => ({ agentId: a.id, shipId: x.id })), riskiest: (riskiest || pairs[0][0]).id });
/** Send a team, play it home, dock, and seal a result of the test's choosing on the mission. */
function home(s, team, over = {}) {
  go(s, { type: 'sendTeam', ...team });
  const m = s.missions[s.missions.length - 1];
  for (let i = 0; i < 900 && m.status === 'out'; i++) {
    if (m.pending) go(s, { type: 'decide', missionId: m.id, choice: PLAIN[m.pending.key] });
    else go(s, mins(1));
  }
  redock(s);
  m.result = { ...SEALED, day: s.clock.day, ...over };
  m.result.failed = !m.result.success && !m.result.aborted;
  return m;
}
/**
 * One bay action goes by: a team of someone else leaves, and whoever is waiting at the bay is left behind. (1.77.0:
 * passing on the board, or training someone, is no longer being left behind.)
 */
// One bay action with a team leaving; the commander leaves the dock (1.83.0: whoever stayed home is seen to then) and
// docks again straight away for the next.
function action(s) {
  const goer = agent(s, 'lifter', { stealth: 300, piloting: 300 });
  const x = ship(s, 'adder');
  board(s, 'heist', 'low', 0);
  go(s, { type: 'sendTeam', ...teamOf([[goer, x]]) }, { type: 'undock' }, dockLead);
}
const said = (s) => s.feed.map((f) => f.text);

describe('what counted, in the debrief', () => {
  /** A spy three ranks over a low-risk espionage job, with an evasion pilot along, in an Adder. */
  function sent(over = {}) {
    const s = withBay();
    const spy = agent(s, 'spy', { tech: 550, stealth: 100, piloting: 150 }, { name: 'Fixture Spy' });
    const pilot = agent(s, 'evasion_pilot', { piloting: 320, tech: 0 }, { name: 'Fixture Pilot' });
    const x = ship(s, 'adder', { name: 'Fixture Ship 01' });
    board(s, 'espionage', 'low', 2);
    over.prep?.({ s, spy, pilot, x });
    const m = home(s, teamOf([[spy, x], [pilot, x]], spy), over.result);
    return { s, spy, pilot, x, m };
  }

  it('keeps what the chances were made of when the team left, and who was behind each part', () => {
    const { m } = sent();
    expect(Object.keys(m.parts)).toEqual(['job', 'move']);
    expect(m.parts.job).toMatchObject({ base: R.ODDS.base.low, main: 3 * R.ODDS.perRankMain, edge: R.ODDS.edge });
    expect(m.cast).toMatchObject({ lead: 'Fixture Spy', mainGap: 3, pilot: 'Fixture Pilot', pilotGap: 1, moveEdge: 'Fixture Pilot', edge: { name: 'Fixture Spy', spec: 'spy' }, gear: 1, extra: 1, form: null });
    expect(m.rolls.job).toMatchObject({ chance: expect.any(Number), value: expect.any(Number), hit: expect.any(Boolean) });
  });

  it('says who carried a won job and what helped most, in ranks and words', () => {
    // four ranks over in Tech: the biggest single thing, ahead of an Evasion pilot flying the quiet way in (1.77.0)
    const { s, spy, m } = sent({ prep: ({ spy: who }) => { who.skills.tech = 650; } });
    m.rolls = { job: { chance: 0.9, value: 0.3, hit: true } };
    go(s, { type: 'collect', missionId: m.id });
    const counted = m.debrief.counted;
    expect(counted[0]).toBe('Fixture Spy carried it. What helped most: Fixture Spy was four ranks over the job in Tech; Fixture Pilot flies the way a quiet approach wants.');
    expect(counted.join(' ')).not.toMatch(/\d+%|points?\b|0\.\d/);
    expect(view(s).missions.find((x) => x.id === m.id).debrief.counted).toEqual(counted);
    expect(spy.story.filter((e) => e.kind === 'job').pop().text).toMatch(/on the riskiest job\. Carried it\.$/);
    expect(carriedIt(m, m.result)).toBe(true);
    expect(R.AFTERWORD).toMatchObject({ matters: 0.03, shown: 2, near: 0.08, easy: 0.4, longOdds: 0.5, shouldWin: 0.65, readOff: 0.08 });
  });

  it('says what was against a team, and how close a failure came', () => {
    const { s, m } = sent({
      prep: ({ spy, x }) => { spy.skills.tech = 0; spy.skills.stealth = 0; x.condition = 30; },
      result: { success: false },
    });
    m.rolls = { job: { chance: 0.5, value: 0.53, hit: false } };
    m.odds = 0.4;
    go(s, { type: 'collect', missionId: m.id });
    const counted = m.debrief.counted;
    // a damaged ship costs 12 points from 1.78.0, more than two ranks of Tech (8): it leads
    expect(counted.find((l) => l.startsWith('What was against them:'))).toBe('What was against them: Fixture Ship 01 went out damaged; Fixture Spy was two ranks under the job in Tech.');
    expect(counted).toContain('The job itself nearly came off.');
    expect(counted.some((l) => l.includes('carried it'))).toBe(false);
    expect(carriedIt(m, m.result)).toBe(false);
  });

  it("says a gap in ranks as the odds counted it, the day's form included, halves and all (1.76.0)", () => {
    const { m } = sent();
    const won = { ...SEALED, success: true };
    const cast = { ...m.cast, pilot: 'Fixture Pilot', pilotGap: -1.5 };
    const lines = whatCounted({ ...m, cast, parts: { job: { ...m.parts.job }, move: { ...m.parts.move, pilot: -0.06 } }, rolls: {}, read: null }, won);
    expect(lines.join(' ')).toContain('Fixture Pilot was a rank and a half under the job in Piloting');
    const half = whatCounted({ ...m, cast: { ...cast, pilotGap: -0.5 }, parts: { job: { ...m.parts.job }, move: { ...m.parts.move, pilot: -0.04 } }, rolls: {}, read: null }, won);
    expect(half.join(' ')).toContain('Fixture Pilot was half a rank under the job in Piloting');
  });

  it('says how close the job itself was: smoothly, nearly wrong, against the odds, bad luck', () => {
    const { m } = sent();
    const won = { ...SEALED, success: true };
    const lost = { ...SEALED, success: false, failed: true };
    const close = (rolls, odds, res) => whatCounted({ ...m, rolls, odds, read: null }, res).filter((l) => !l.startsWith('What ') && !l.includes('What helped'));
    expect(close({ job: { chance: 0.9, value: 0.2 } }, 0.8, won)).toEqual(['The job itself went smoothly.']);
    expect(close({ job: { chance: 0.6, value: 0.55 } }, 0.6, won)).toEqual(['The job itself nearly went wrong.']);
    expect(close({ job: { chance: 0.6, value: 0.4 } }, 0.6, won)).toEqual([]);
    expect(close({ job: { chance: 0.4, value: 0.1 } }, 0.35, won)).toEqual(['They pulled it off against the odds.']);
    expect(close({ job: { chance: 0.8, value: 0.95 } }, 0.8, lost)).toEqual(['The job should have worked: that was bad luck.']);
    expect(close({ job: { chance: 0.5, value: 0.9 } }, 0.5, lost)).toEqual([]);
    // when the team pushed through, that is the roll that decided it
    expect(close({ job: { chance: 0.7, value: 0.9 }, push: { chance: 0.5, value: 0.47 } }, 0.7, won)).toEqual(['The job itself nearly went wrong.']);
  });

  it("says so when the master's word was a word away from the truth, and well away", () => {
    const { m } = sent();
    const won = { ...SEALED, success: true };
    const off = (win, odds, by = 'The keeper') => whatCounted({ ...m, rolls: {}, odds, read: { win, clean: 0.5, by } }, won).filter((l) => l.startsWith('This was'));
    expect(off(0.7, 0.58)).toEqual(['This was harder than the keeper said.']);
    expect(off(0.55, 0.7, 'Fixture Master')).toEqual(['This was easier than Fixture Master said.']);
    expect(off(0.7, 0.66)).toEqual([]);                 // close enough
    expect(off(0.8, 0.7)).toEqual([]);                  // well off, but the same word
  });

  it('names what happened on the way in, the ship that went out in poor shape, and the form the lead left in', () => {
    const { s, m } = sent({ prep: ({ spy, x }) => { x.condition = 30; spy.load = R.FORM.wornOut; } });
    m.track.in = 'seen';
    const all = whatCounted(m, { ...SEALED, success: false, failed: true }).join(' ');
    expect(all).toMatch(/they were seen going in/);
    const worn = whatCounted({ ...m, track: { in: 'clean' } }, { ...SEALED, success: false, failed: true }).join(' ');
    expect(worn).toMatch(/Fixture Spy went out worn out|Fixture Ship 01 went out (damaged|failing)/);
    expect(s.missions).toHaveLength(1);
  });

  it('has nothing to say of a team pulled out, or one sent before any of this was kept', () => {
    const { m } = sent();
    expect(whatCounted(m, { ...SEALED, success: false, aborted: true })).toEqual([]);
    expect(whatCounted({ ...m, parts: undefined }, { ...SEALED })).toEqual([]);
    expect(whatCounted({ ...m, cast: undefined }, { ...SEALED })).toEqual([]);
    const old = { ...m, parts: undefined, cast: undefined };
    expect(carriedIt(old, { ...SEALED })).toBe(false);
  });
});

describe('why an agent feels as they do', () => {
  it('remembers each cause, and says the one or two that weigh most, on the side their mood is on', () => {
    const s = withBay();
    const a = agent(s);
    expect(whyOf(a)).toEqual([]);
    nudge(a, -9, 'benched');
    expect(whyOf(a)).toEqual([]);                        // not far enough from even to say anything yet
    nudge(a, -8, 'hull');
    nudge(a, -2, 'failed');                              // too small to name
    nudge(a, 6, 'trained');                              // on the other side
    expect(a.mood).toBe(-13);
    expect(a.why).toEqual({ benched: -9, hull: -8, failed: -2, trained: 6 });
    expect(whyOf(a)).toEqual(['left at the bay while others went', 'did not like the ship they were given']);
    expect(moodSays(a)).toBe('On their mind: left at the bay while others went, and did not like the ship they were given.');
    nudge(a, -30, 'benched');
    expect(moodSays(a)).toBe('Unhappy: left at the bay while others went, and did not like the ship they were given.');
    const b = agent(s);
    nudge(b, 20, 'work'); nudge(b, 20, 'address');
    expect(moodSays(b)).toBe('Pleased: glad of the work, and likes their address.');
    nudge(b, -20, 'work');
    expect(moodSays(b)).toBe('In good heart: likes their address.');
    expect([R.MOOD.whyFrom, R.MOOD.whyAtLeast]).toEqual([12, 3]);
    // every cause has words for the way it can go, and none of them names a trait
    for (const [key, [up, down]] of Object.entries(R.MOOD_WHY)) {
      expect(up || down, key).toBeTruthy();
      expect(`${up} ${down}`).not.toMatch(/ambition|pride|grudge|nerve|close-knit/i);
    }
  });

  it('shows on their card, and never as a trait', () => {
    const s = withBay();
    const a = agent(s, 'marksman', {}, { traits: { ambition: 3 } });
    agent(s, 'spy', {}, { reserve: true });
    for (let i = 0; i < 4; i++) action(s);
    const card = view(s).agents[0];
    expect(card).toMatchObject({ mood: 'sour', moodSays: 'Unhappy: left at the bay while others went.' });
    expect(view(s).agents[1].moodSays).toBeNull();
    expect(JSON.stringify(view(s))).not.toMatch(/"ambition"/);
    expect(a.why.benched).toBe(4 * R.MOOD.benched * 3);
  });

  it('is said aloud by an agent who turns sour: once for each sour spell', () => {
    const s = withBay();
    const a = agent(s, 'marksman', {}, { traits: { ambition: 3 } });
    const line = `${a.name} is unhappy: left at the bay while others went.`;
    let acted = 0;
    while (!said(s).includes(line) && acted < 10) { action(s); acted += 1; }
    expect(acted).toBe(3);                                // -12 an action: sour (-34) on the third
    for (let i = 0; i < 2; i++) action(s);
    expect(said(s).filter((t) => t === line)).toHaveLength(1);
    // once they have come round and soured again, they say so again
    a.mood = 0; a.why = {};
    a.status = 'injured';                                 // not left behind this time: nothing is added
    action(s);
    expect(a.saidSour).toBe(false);
    a.status = 'ready';
    for (let i = 0; i < 3; i++) action(s);
    expect(said(s).filter((t) => t === line)).toHaveLength(2);
  });

  it('fades as the mood eases, and holds while what caused it goes on', () => {
    const s = withBay();
    const a = agent(s);
    nudge(a, -40, 'failed');
    action(s);                                            // nothing adds to it: it eases by the grudge's step
    expect(a.mood).toBe(-40 + R.MOOD.decay[0]);
    expect(a.why.failed).toBe(-28);
    const b = agent(s, 'marksman', {}, { traits: { ambition: 2 } });
    nudge(b, -20, 'failed');
    action(s);                                            // left at the bay: the easing is taken back, and this adds to it
    expect(b.mood).toBe(-20 + R.MOOD.benched * 2);
    expect(b.why).toEqual({ failed: -20, benched: R.MOOD.benched * 2 });
    for (let i = 0; i < 6; i++) action(s);
    expect(a.mood).toBe(0);
    expect(a.why).toEqual({});
  });

  it('gives a close-knit agent their own reason, and says what weighs on someone who gives notice', () => {
    const s = withBay();
    const reasons = new Set();
    for (let i = 0; i < 3; i++) {
      nextId = 1300 + i;
      const k = agent(s, 'marksman', {}, { traits: { closeKnit: 3 } });
      nudge(k, -20, 'crowded');
      reasons.add(whyOf(k)[0]);
    }
    expect([...reasons].sort()).toEqual([...R.CROWDED_WHY].sort());
    nextId = 1400;
    const t = withBay();
    const a = agent(t, 'marksman', {}, { traits: { ambition: 3 } });
    let acted = 0;
    while (!a.notice && acted < 20) { action(t); acted += 1; }
    const lines = said(t);
    const at = lines.indexOf(`${a.name} has given notice. They have been sour for a long while, and will go their own way unless that changes.`);
    expect(at).toBeGreaterThan(-1);
    expect(lines[at + 1]).toBe(`What weighs on ${a.name}: left at the bay while others went.`);
  });

  it('keeps the work and the ship apart, so each can be named', () => {
    const s = withBay();
    const proud = agent(s, 'spy', { tech: 250, piloting: 150 }, { traits: { ambition: 2, pride: 3 } });
    const x = ship(s, 'eagle');                           // a fighter: the wrong hull for a quiet job
    board(s, 'espionage', 'low', 2);
    go(s, { type: 'sendTeam', ...teamOf([[proud, x]], proud) });
    expect(proud.why.work).toBe((R.MOOD.sent + R.MOOD.riskiest) * 2);
    expect(proud.why.hull).toBe(R.MOOD.poorFit * 3);
  });
});

describe('what needs the commander', () => {
  it('is empty when nothing does', () => {
    const s = withBay();
    agent(s);
    s.bay.actionsLeft = 0; // this dock's action is spent, so there is no free training session to point at
    expect(needsOf(s)).toEqual([]);
    expect(view(s).needs).toEqual([]);
    expect(needsOf(run())).toEqual([]);
  });

  it("points at a free training session while this dock's action is open, and only when a session would teach someone (1.76.0)", () => {
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 150 });
    expect(needsOf(s)).toEqual([{
      tier: 6, id: `train:${s.dock.seq}`, kind: 'train', art: 'train', tab: 'agents', title: 'A free training session',
      text: "This dock's action is open, so one session costs nothing. Sending a team uses the same action.",
    }]);
    go(s, { type: 'train', agentId: a.id, skill: 'combat', pay: 'action' });
    expect(needsOf(s)).toEqual([]); // the action is spent
    const reserve = withBay();
    agent(reserve, 'marksman', {}, { reserve: true });
    expect(needsOf(reserve)).toEqual([]);
    const capped = withBay();
    const reach = R.TRAINING.rankCap[0] * R.RANK_POINTS;
    agent(capped, 'marksman', { combat: reach, stealth: reach, tech: reach, piloting: reach, politics: reach });
    expect(needsOf(capped)).toEqual([]); // training reaches no further in any skill
    const dark = withBay();
    agent(dark);
    dark.bay.dark = { untilDay: 99 };
    expect(needsOf(dark).map((n) => n.kind)).not.toContain('train');
  });

  it('lists what does, most pressing first: a mission event, a candidate, their own work, an agent, upkeep', () => {
    const s = newRun({ seed: 7, mode: 'real', leadFaction: LEAD, startedAt: '2026-01-10T12:00:00Z' });
    go(s, onFoot('f1'), rivalFoot('f2'), dockLead);
    for (const role of Object.keys(R.STATION_ROLES)) { go(s, { type: 'foot', on: true }, { type: 'namePerson', role, name: `Fixture ${role}` }); }
    go(s, { type: 'nameLeader', faction: LEAD, name: 'Fixture Leader' });   // 1.81.0: the faction's leader too
    go(s, { type: 'buyBay' });
    const spy = agent(s, 'spy', { tech: 250, piloting: 150 }, { name: 'Fixture Spy' });
    const x = ship(s, 'adder', { name: 'Fixture Ship 01' });
    board(s, 'espionage', 'low', 2);
    go(s, { type: 'sendTeam', ...teamOf([[spy, x]], spy) });
    const m = s.missions[0];
    m.pending = { key: 'wrong', title: 'It is going wrong', text: 'The espionage is going wrong.', at: 0, chance: 0.6, choices: [{ id: 'cut', label: 'Cut losses', note: 'The job fails.' }, { id: 'push', label: 'Push through', note: 'One more try.', chance: 0.6 }] };
    const back = { ...structuredClone(m), id: 'm9', pending: null, status: 'back' };
    s.missions.push(back);
    s.candidate = { ...makeCandidate(s), tier: 'ordinary' };
    s.real.errand = { kind: 'pioneer', reason: 0, salvage: 300, day: 0 };
    s.real.contact = { ask: 0, prize: { kind: 'coins', coins: 3 }, day: 0, untilDay: 3, jobs: {} };
    agent(s, 'marksman', {}, { name: 'Fixture Veteran', status: 'veteran' });
    agent(s, 'marksman', {}, { name: 'Fixture Held', status: 'held', held: { day: 0, kind: 'heist', risk: 'low' } });
    const leaving = agent(s, 'marksman', {}, { name: 'Fixture Leaving', notice: { left: 2, day: 0 }, mood: -50, why: { benched: -50 } });
    const sour = agent(s, 'marksman', {}, { name: 'Fixture Sour', mood: -40, why: { hull: -40 } });
    ship(s, 'eagle', { name: 'Fixture Ship 02', condition: 30 });
    spy.gear.suit.damaged = true;
    s.bay.exposure = 80;
    const needs = needsOf(s);
    expect(needs.map((n) => `${n.tier} ${n.kind}`)).toEqual([
      '1 question', '1 exposed', '1 back', '2 candidate', '4 errand', '4 contact', '5 veteran', '5 held', '5 notice', '5 sour', '6 repair', '6 repair',
    ]);
    expect(needs[0]).toMatchObject({ id: `question:${m.id}:wrong`, art: 'wrong', tab: 'board', missionId: m.id, title: 'Fixture Spy needs your word', text: 'It is going wrong. The espionage is going wrong.' });
    expect(needs[0].choices).toEqual([
      { id: 'cut', label: 'Cut losses', note: 'The job fails.', call: null, coins: null, salvage: null, canAfford: true, blocked: null },
      { id: 'push', label: 'Push through', note: 'One more try.', call: expect.stringMatching(/^(no|unsure|maybe|probably|easy)$/), coins: null, salvage: null, canAfford: true, blocked: null },
    ]);
    expect(needs[1]).toMatchObject({ title: 'Bay 42a is close to being found', tab: 'bay' });
    expect(needs[3]).toMatchObject({ title: `${s.candidate.name}, ${R.SPECS[s.candidate.spec].name.toLowerCase()}, wants in`, text: 'They are gone at your next dock.' });
    expect(needs[4].title).toBe('An errand: a purchase at Pioneer Supplies');
    expect(needs[5].text).toMatch(/On top of the mission's own coins: 3 coins more\.$/);
    expect(needs[7].text).toMatch(/^Bail is \d coins?, arranged at Bay 42a\.$/);
    expect(needs[8]).toMatchObject({ title: `${leaving.name} has given notice`, text: 'What weighs on them: left at the bay while others went.' });
    expect(needs[9]).toMatchObject({ title: `${sour.name} is unhappy`, text: 'Did not like the ship they were given.' });
    expect(needs[10]).toMatchObject({ tab: 'hangar', title: '1 ship needs repair', text: 'Fixture Ship 02.' });
    expect(needs[11]).toMatchObject({ tab: 'agents', title: '1 agent has damaged gear' });
    for (const n of needs) expect(ART_SLOTS, n.art).toContain(n.art);
    expect(new Set(needs.map((n) => n.id)).size).toBe(needs.length);
    expect(JSON.stringify(needs)).not.toMatch(/0\.\d|\d+%/);
    expect(view(s).needs).toHaveLength(needs.length);
    expect(view(s).dock.seq).toBe(s.dock.seq);
    // exposure that is high without being critical is upkeep, not an alarm
    s.bay.exposure = 60;
    expect(needsOf(s).find((n) => n.kind === 'exposed')).toMatchObject({ tier: 6, title: "The bay's exposure is high" });
    expect(refused(s, { type: 'nonsense' })).toBe('Unknown input.');
  });
});

describe('pictures for what needs the commander', () => {
  let dir;
  let api;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-art-')); api = createLepusApi({ dir }); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  function get(url, headers = {}) {
    return new Promise((resolve) => {
      const req = Readable.from([]);
      req.method = 'GET';
      req.headers = headers;
      const res = { status: 0, head: {}, writeHead(s, h) { this.status = s; this.head = h || {}; }, end(body) { resolve({ status: this.status, head: this.head, body }); } };
      if (!api.handle(req, res, new URL(url, 'http://localhost'))) resolve({ status: 0 });
    });
  }

  it('are served from the lepus-art folder beside the saves, by slot name, whatever the picture format', async () => {
    expect((await get('/api/lepus/art/candidate')).status).toBe(404);     // no folder yet: a plain emblem is drawn instead
    fs.mkdirSync(path.join(dir, ART_FOLDER));
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'candidate.png'), Buffer.from([1, 2, 3]));
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'wrong.jpg'), Buffer.from([4, 5]));
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'sour.webp'), Buffer.from([6]));
    const png = await get('/api/lepus/art/candidate');
    expect(png).toMatchObject({ status: 200, head: { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' } });
    expect([...png.body]).toEqual([1, 2, 3]);
    expect((await get('/api/lepus/art/candidate.png')).status).toBe(200);
    expect((await get('/api/lepus/art/wrong')).head['Content-Type']).toBe('image/jpeg');
    expect((await get('/api/lepus/art/sour')).head['Content-Type']).toBe('image/webp');
    // unchanged since it was last fetched: nothing is sent again
    expect((await get('/api/lepus/art/candidate', { 'if-none-match': png.head.ETag })).status).toBe(304);
    expect(ART_FOLDER).toBe('lepus-art');
    // a picture in place of an agent's drawn face: eight for each specialization (1.82.0: four), and nothing past that
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'agent-marksman-1.png'), Buffer.from([7]));
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'agent-marksman-8.png'), Buffer.from([8]));
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'agent-marksman-9.png'), Buffer.from([9]));
    expect((await get('/api/lepus/art/agent-marksman-1')).status).toBe(200);
    expect((await get('/api/lepus/art/agent-marksman-8')).status).toBe(200);
    expect((await get('/api/lepus/art/agent-marksman-9')).status).toBe(404);
    expect((await get('/api/lepus/art/agent-nobody-1')).status).toBe(404);
    expect(ART_SLOTS).toEqual(['seen', 'opening', 'wrong', 'hot', 'exposed', 'back', 'candidate', 'event', 'errand', 'contact', 'veteran', 'notice', 'held', 'sour', 'repair', 'train', 'daring', 'hunt', 'reckoning']);
  });

  it('serve nothing that is not one of the slots, wherever it is', async () => {
    fs.mkdirSync(path.join(dir, ART_FOLDER));
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'secret.png'), Buffer.from([9]));
    fs.writeFileSync(path.join(dir, 'candidate.png'), Buffer.from([9]));
    for (const name of ['secret', 'secret.png', '../candidate', '..%2Fcandidate', 'candidate/../../dark-lepus-sim', '']) {
      expect((await get(`/api/lepus/art/${name}`)).status, name).toBe(404);
    }
  });
});
