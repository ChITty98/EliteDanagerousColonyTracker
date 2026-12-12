// 1.72.0 — luck, and what comes up: a mission that is long odds for the whole ready roster pays for certain when it
// is won; six situations that come up at the bay, each with an answer that asks nothing of the commander; a jealous
// streak in some agents; and candidates who are not all beginners (experienced for two coins, senior for three).
// Every name here is a fixture.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newRun, step, applyInput, view } from '../server/lepus/engine.js';
import { fastForward } from '../server/lepus/autoplay.js';
import { bond, makeCandidate, recruitPrice, moodSays } from '../server/lepus/people.js';
import { bestFor, longOddsOf } from '../server/lepus/missions.js';
import { needsOf } from '../server/lepus/needs.js';
import { addExposure } from '../server/lepus/bay.js';
import { migrate } from '../server/lepus/migrate.js';
import { loadRun, RUN_FILES } from '../server/lepus/store.js';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const PLAIN = R.PLAIN_ANSWERS;
const K = R.BAY_EVENTS.kinds;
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
const said = (s) => s.feed.map((f) => f.text);

let nextId = 1700;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
/** An agent put straight on the roster: even-tempered, here for good, not close-knit, not jealous, unless `over` says otherwise. */
const agent = (s, spec = 'marksman', skills = {}, over = {}) => {
  const id = `a${nextId++}`;
  const { traits, ...rest } = over;
  const a = {
    id, name: `Agent ${id}`, spec, quality: 'solid', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0, ...skills },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0, ...traits }, tenure: { kind: 'forGood', at: null, said: [] },
    status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0,
    tier: 'ordinary', hiredFor: 1,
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
const SEALED = { success: true, aborted: false, failed: false, harm: false, injured: [], shipsLost: [], shipDamage: [], arrested: [], gearDamage: [], dead: null, coins: 0, sure: 0, salvage: 0, heat: {}, exposure: 0 };
const teamOf = (pairs, riskiest) => ({ assignments: pairs.map(([a, x]) => ({ agentId: a.id, shipId: x.id })), riskiest: (riskiest || pairs[0][0]).id });
/** Send a team and play it home on the plain answers: the dice decide how it went. */
function play(s, team) {
  go(s, { type: 'sendTeam', ...team });
  const m = s.missions[s.missions.length - 1];
  for (let i = 0; i < 900 && m.status === 'out'; i++) {
    if (m.pending) go(s, { type: 'decide', missionId: m.id, choice: PLAIN[m.pending.key] });
    else go(s, mins(1));
  }
  return m;
}
/** The same, then dock and seal a result of the test's choosing on the mission. */
function home(s, team, over = {}) {
  const m = play(s, team);
  redock(s);
  m.result = { ...SEALED, day: s.clock.day, ...over };
  m.result.failed = !m.result.success && !m.result.aborted;
  return m;
}
/** One bay action goes by: a board is put up and passed on. */
function action(s) {
  board(s, 'heist', 'low', 0);
  go(s, { type: 'passMission' });
}

// Tests here turn the chance of something coming up at the bay off or all the way on; it is put back after each.
const CHANCE = R.BAY_EVENTS.chance;
afterEach(() => { R.BAY_EVENTS.chance = CHANCE; });

describe('long odds', () => {
  const heist = (risk, level) => ({ kind: 'heist', risk, seconds: R.MISSION_SECONDS[risk], level });
  /** One lifter of the second rank and an Adder: a high-risk heist is beyond them. */
  function thin(seed) {
    const s = withBay(seed);
    const lifter = agent(s, 'lifter', { stealth: 200, tech: 100, piloting: 150 }, { name: 'Fixture Lifter' });
    const x = ship(s, 'adder', { name: 'Fixture Ship 01' });
    return { s, lifter, x };
  }

  it("is the master's word on the best team the ready roster could field", () => {
    const { s } = thin();
    expect(R.LONG_ODDS).toEqual({ under: 0.5, prize: { unsure: 1, no: 2 } });
    expect(longOddsOf(s, heist('low', 2))).toBeNull();
    expect(longOddsOf(s, heist('medium', 2))).toBeNull();
    expect(longOddsOf(s, heist('high', 4))).toBe('unsure');
    expect(longOddsOf(s, heist('high', 6))).toBe('no');
    // the work that pays in what it fixes is never long odds
    expect(longOddsOf(s, { kind: 'coverup', risk: 'high', seconds: 600, level: 9 })).toBeNull();
    // someone better who is ready changes it, and it changes back when they cannot go
    const ace = agent(s, 'infiltrator', { stealth: 800, tech: 500, piloting: 400 }, { name: 'Fixture Ace' });
    expect(longOddsOf(s, heist('high', 4))).toBeNull();
    ace.status = 'injured';
    expect(longOddsOf(s, heist('high', 4))).toBe('unsure');
    // nobody ready at all: there is nothing to judge
    for (const a of s.agents) a.status = 'injured';
    expect(bestFor(s, heist('high', 4))).toBeNull();
    expect(longOddsOf(s, heist('high', 4))).toBeNull();
  });

  it('is on the board as a word and a prize, never a figure', () => {
    const { s } = thin();
    s.board = { drawnAtDock: s.dock.seq, offers: [heist('high', 4), heist('high', 6), heist('low', 2)] };
    s.bay.actionsLeft = 1;
    const marks = view(s).board.offers.map((o) => o.longOdds);
    expect(marks).toEqual([{ word: 'unsure', coins: 1 }, { word: 'no', coins: 2 }, null]);
    expect(JSON.stringify(marks)).not.toMatch(/0\.\d|%/);
  });

  it('is judged as the team leaves, on everyone who was ready and not only on who went', () => {
    const { s, lifter, x } = thin();
    board(s, 'heist', 'high', 4);
    go(s, { type: 'sendTeam', ...teamOf([[lifter, x]]) });
    const m = s.missions[s.missions.length - 1];
    expect(m.longOdds).toBe('unsure');
    expect(view(s).missions.find((v) => v.id === m.id).longOdds).toBe('unsure');

    // a thin team sent while a better agent sat ready is not long odds: that was a choice
    const t = thin();
    const ace = agent(t.s, 'infiltrator', { stealth: 800, tech: 500, piloting: 400 }, { name: 'Fixture Ace' });
    ship(t.s, 'sidewinder', { name: 'Fixture Ship 02' });
    board(t.s, 'heist', 'high', 4);
    go(t.s, { type: 'sendTeam', ...teamOf([[t.lifter, t.x]]) });
    expect(t.s.missions[t.s.missions.length - 1].longOdds).toBeNull();
    expect(ace.status).toBe('ready');
  });

  it('pays for certain when it is won, on top of what the job might pay, and nothing more when it fails', () => {
    R.BAY_EVENTS.chance = 0;
    for (const [level, word] of [[4, 'unsure'], [6, 'no']]) {
      const prize = R.LONG_ODDS.prize[word];
      const seen = { won: 0, failed: 0 };
      for (let seed = 1; seed <= 300 && !(seen.won >= 2 && seen.failed >= 2); seed++) {
        const { s, lifter, x } = thin(seed);
        board(s, 'heist', 'high', level);
        const m = play(s, teamOf([[lifter, x]]));
        expect(m.longOdds).toBe(word);
        const res = m.result;
        if (res.aborted) continue;
        if (!res.success) { expect(res.sure).toBe(0); seen.failed += 1; continue; }
        seen.won += 1;
        expect(res.sure).toBe(prize);
        expect(res.coins).toBeGreaterThanOrEqual(prize);
        redock(s);
        const before = s.coins;
        go(s, { type: 'collect', missionId: m.id });
        expect(s.coins).toBe(before + res.coins);
        const paid = m.debrief.lines.find((l) => l.startsWith('It also paid'));
        const certain = `${prize} coin${prize === 1 ? '' : 's'}`;
        expect(paid).toBe(res.coins === prize
          ? `It also paid ${certain}: all of it for certain, for winning against the odds.`
          : `It also paid ${res.coins} coins: ${certain} for certain, for winning against the odds.`);
        expect(m.debrief.counted).toContain(`${lifter.name} pulled it off against the odds.`); // one agent alone is named (1.77.0)
      }
      expect(seen.won).toBeGreaterThanOrEqual(2);
      expect(seen.failed).toBeGreaterThanOrEqual(2);
    }
  });

  it('pays nothing for certain on work the roster was a match for', () => {
    R.BAY_EVENTS.chance = 0;
    let won = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { s, lifter, x } = thin(seed);
      board(s, 'heist', 'low', 2);
      const m = play(s, teamOf([[lifter, x]]));
      expect(m.longOdds).toBeNull();
      expect(m.result.sure).toBe(0);
      if (!m.result.success) continue;
      won += 1;
      redock(s);
      go(s, { type: 'collect', missionId: m.id });
      expect(m.debrief.lines.join(' ')).not.toMatch(/for certain/);
    }
    expect(won).toBeGreaterThan(0);
  });
});

describe('things that come up at the bay', () => {
  const open = (s, key, extra = {}) => { s.event = { key, day: s.clock.day, ...extra }; s.eventDay = s.clock.day; return s; };
  const answer = (choice) => ({ type: 'answerEvent', choice });

  it('come up by chance at a dock that counts: one a day at most, never over one that is open, never while the bay is dark', () => {
    R.BAY_EVENTS.chance = 1;
    const s = withBay();
    expect(s.event).toBeNull();                                               // buying the bay is not a dock
    redock(s);
    expect(['inspector', 'crate', 'talk', 'hull']).toContain(s.event.key);    // nobody on the roster yet: no feud, no day off
    expect(s.event.day).toBe(s.clock.day);
    const v = view(s).event;
    expect(v).toMatchObject({ key: s.event.key, title: K[s.event.key].title, day: s.clock.day });
    for (const c of v.choices) expect(Object.keys(c).sort()).toEqual(['blocked', 'coins', 'id', 'label', 'note', 'salvage']);
    expect(said(s)).toContain(`${v.title}.`);
    // a quick relaunch is not a dock that counts, and one is open anyway
    const first = s.event;
    go(s, mins(1), dockLead);
    expect(s.event).toBe(first);
    redock(s);
    expect(s.event).toBe(first);
    // answered: nothing more comes up that day
    go(s, answer(K[first.key].plain));
    expect(s.event).toBeNull();
    redock(s);
    redock(s);
    expect(s.event).toBeNull();
    // the next day something can
    go(s, { type: 'tick' });
    redock(s);
    expect(s.event).not.toBeNull();
    expect(s.event.day).toBe(s.clock.day);

    // a dark bay is left alone
    const d = withBay(3);
    d.bay.dark = { untilDay: d.clock.day + 2 };
    redock(d);
    expect(d.event).toBeNull();
    // and with no chance, nothing ever comes up
    R.BAY_EVENTS.chance = 0;
    const n = withBay(5);
    for (let i = 0; i < 20; i++) redock(n);
    expect(n.event).toBeNull();
    expect(CHANCE).toBe(0.2);
  });

  it('is on the list of what needs the commander, under a candidate and over upkeep', () => {
    const s = open(withBay(), 'crate');
    s.candidate = makeCandidate(s);
    ship(s, 'sidewinder', { name: 'Fixture Ship 01', condition: 20 });
    const needs = needsOf(s);
    const item = needs.find((n) => n.kind === 'event');
    expect(item).toMatchObject({ tier: 3, art: 'event', tab: 'board', answer: 'answerEvent', title: K.crate.title, text: K.crate.text, id: `event:crate:${s.clock.day}` });
    expect(item.choices).toEqual([
      { id: 'take', label: 'Take it', note: '400 salvage, and a little more attention on the bay.', call: null, coins: null, salvage: null, canAfford: true, blocked: null },
      { id: 'leave', label: 'Leave it', note: 'Nothing comes of it.', call: null, coins: null, salvage: null, canAfford: true, blocked: null },
    ]);
    expect(needs.map((n) => n.kind)).toEqual(['candidate', 'event', 'repair']);
    expect(view(s).needs.some((n) => n.kind === 'event')).toBe(true);
    expect(refused(s, answer('nonsense'))).toBe('That is not one of the answers.');
    go(s, answer('leave'));
    expect(refused(s, answer('leave'))).toBe('Nothing has come up.');
  });

  it('an inspector: paid off in salvage or with a coin, talked round by whoever is best at Politics, or let lie', () => {
    const base = (seed) => { const s = open(withBay(seed), 'inspector'); s.bay.exposure = 20; return s; };
    // paid off: nothing more comes of it
    let s = base();
    s.salvage = 0;
    expect(view(s).event.choices.find((c) => c.id === 'pay')).toMatchObject({ salvage: 300, blocked: 'Takes 300 salvage.' });
    expect(refused(s, answer('pay'))).toBe('Takes 300 salvage.');
    s.salvage = 500;
    go(s, answer('pay'));
    expect([s.salvage, s.bay.exposure, s.event]).toEqual([200, 20, null]);
    // a coin does in place of the salvage
    s = base();
    Object.assign(s, { coins: 1, salvage: 0 });
    go(s, answer('coin'));
    expect([s.coins, s.salvage, s.bay.exposure]).toEqual([0, 0, 20]);
    s = base();
    s.coins = 0;
    expect(refused(s, answer('coin'))).toBe('Takes 1 coin.');
    // let lie: the inspector writes something down
    s = base();
    go(s, answer('lie'));
    expect(s.bay.exposure).toBe(20 + K.inspector.lie);
    // with nobody ready there is nobody to send
    s = base();
    expect(view(s).event.choices.find((c) => c.id === 'talk')).toMatchObject({ label: 'Send someone to talk', blocked: 'Nobody is ready to send.' });
    expect(refused(s, answer('talk'))).toBe('Nobody is ready to send.');
    // sent to talk: the best ready agent in Politics goes, and it eases the bay's exposure or adds to it
    const out = { pass: 0, fail: 0 };
    for (let seed = 1; seed <= 80 && !(out.pass && out.fail); seed++) {
      const t = base(seed);
      const talker = agent(t, 'persuader', { politics: 300 }, { name: 'Fixture Talker' });
      agent(t, 'marksman', { politics: 900 }, { name: 'Fixture Hurt', status: 'injured' });
      expect(view(t).event.choices.find((c) => c.id === 'talk')).toMatchObject({ label: 'Send Fixture Talker to talk', blocked: null });
      go(t, answer('talk'));
      if (t.bay.exposure === 20 + K.inspector.talk.pass) {
        out.pass += 1;
        expect(said(t)).toContain('Fixture Talker talked the inspector round. The bay is a little less looked at.');
      } else {
        out.fail += 1;
        expect(t.bay.exposure).toBe(20 + K.inspector.talk.fail);
        expect(said(t)).toContain('Fixture Talker talked to the inspector, and it went badly. The bay is more looked at.');
      }
      expect([talker.heat, talker.status, t.event]).toEqual([0, 'ready', null]);
    }
    expect(out.pass > 0 && out.fail > 0).toBe(true);
  });

  describe('two who have fallen out', () => {
    function pair(seed) {
      R.BAY_EVENTS.chance = 0;
      const s = withBay(seed);
      const a = agent(s, 'lifter', { stealth: 300, tech: 200, piloting: 150 }, { name: 'Fixture One' });
      const b = agent(s, 'spy', { tech: 300, stealth: 200, piloting: 150 }, { name: 'Fixture Two' });
      const x = ship(s, 'adder', { name: 'Fixture Ship 01' });
      open(s, 'feud', { a: a.id, b: b.id });
      return { s, a, b, x };
    }

    it('back one of them: they are pleased, and the other is not', () => {
      const { s, a, b } = pair();
      expect(view(s).event).toMatchObject({ title: 'Two of yours have fallen out', text: 'Fixture One and Fixture Two are not speaking.' });
      expect(view(s).event.choices.map((c) => c.label)).toEqual(['Back Fixture One', 'Back Fixture Two', 'Send them out together next', 'Let it lie']);
      // each note names both of them, the one backed first (1.84.0)
      expect(view(s).event.choices.slice(0, 2).map((c) => c.note)).toEqual([
        'Fixture One is pleased. Fixture Two is not.',
        'Fixture Two is pleased. Fixture One is not.',
      ]);
      // with either of them gone from the roster, neither note can name them
      const gone = structuredClone(s);
      gone.agents = gone.agents.filter((x) => x.id !== b.id);
      expect(view(gone).event.choices.slice(0, 2).map((c) => c.note)).toEqual(Array(2).fill('The one you back is pleased. The other is not.'));
      go(s, answer('backB'));
      expect([a.mood, b.mood]).toEqual([-K.feud.back, K.feud.back]);
      expect([a.why.backed, b.why.backed]).toEqual([-K.feud.back, K.feud.back]);
      expect(said(s)).toContain('You backed Fixture Two. Fixture One did not take it well.');
      expect([s.feud, s.event]).toEqual([null, null]);
      // and each says so, once it weighs enough on them
      Object.assign(a, { mood: -20 });
      Object.assign(b, { mood: 20 });
      expect([moodSays(a), moodSays(b)]).toEqual(['On their mind: was not backed in a quarrel.', 'In good heart: was backed in a quarrel.']);
    });

    it('let it lie: it sits with both of them', () => {
      const { s, a, b } = pair();
      go(s, answer('lie'));
      expect([a.mood, b.mood, a.why.feud, b.why.feud]).toEqual([K.feud.lie, K.feud.lie, K.feud.lie, K.feud.lie]);
      expect(s.feud).toBeNull();
      // the Journal says who (1.84.1), and nobody is left waiting to go out together
      expect(said(s)).toContain('You let Fixture One and Fixture Two sort it out, or not.');
      expect(view(s).feud).toBeNull();
      expect(view(s).agents.map((x) => x.fellOutWith)).toEqual([null, null]);
    });

    it('sent out together next: the page says who, on both of them, until they have gone or one of them has left', () => {
      const marks = (s) => Object.fromEntries(view(s).agents.map((x) => [x.name, x.fellOutWith]));
      // nothing is marked while it is still waiting on an answer
      let p = pair();
      agent(p.s, 'marksman', { combat: 300 }, { name: 'Fixture Three' });
      expect(view(p.s).feud).toBeNull();
      go(p.s, answer('together'));
      expect(view(p.s).feud).toEqual({ a: { id: p.a.id, name: 'Fixture One' }, b: { id: p.b.id, name: 'Fixture Two' } });
      expect(marks(p.s)).toEqual({ 'Fixture One': 'Fixture Two', 'Fixture Two': 'Fixture One', 'Fixture Three': null });
      // a mission only one of them goes on leaves it standing
      board(p.s, 'heist', 'low', 1);
      go(p.s, { type: 'collect', missionId: home(p.s, teamOf([[p.a, p.x]])).id });
      expect(marks(p.s)).toEqual({ 'Fixture One': 'Fixture Two', 'Fixture Two': 'Fixture One', 'Fixture Three': null });
      // the day turning does not end it while both are with the bay
      go(p.s, { type: 'tick' });
      expect(p.s.feud).toEqual({ a: p.a.id, b: p.b.id });
      // sent out together, the marks go at once: it is settled when that debrief is read, won or failed
      redock(p.s);
      board(p.s, 'heist', 'low', 1);
      go(p.s, { type: 'sendTeam', ...teamOf([[p.a, p.x], [p.b, p.x]], p.a) });
      const both = p.s.missions[p.s.missions.length - 1];
      expect(both.status).toBe('out');
      expect(view(p.s).feud).toBeNull();
      expect(marks(p.s)).toEqual({ 'Fixture One': null, 'Fixture Two': null, 'Fixture Three': null });
      for (let i = 0; i < 900 && both.status === 'out'; i++) go(p.s, both.pending ? { type: 'decide', missionId: both.id, choice: PLAIN[both.pending.key] } : mins(1));
      expect(both.status).toBe('back');
      expect(view(p.s).feud).toBeNull();                      // home, its debrief not read yet
      expect(p.s.feud).toEqual({ a: p.a.id, b: p.b.id });
      go(p.s, dockLead, { type: 'collect', missionId: both.id });
      expect(p.s.feud).toBeNull();
      expect(view(p.s).feud).toBeNull();
      expect(marks(p.s)).toEqual({ 'Fixture One': null, 'Fixture Two': null, 'Fixture Three': null });

      // one of the two gone from the bay: the page stops saying it at once, and the day's turn lets it go
      p = pair(5);
      go(p.s, answer('together'));
      p.s.agents = p.s.agents.filter((x) => x.id !== p.b.id);
      expect(view(p.s).feud).toBeNull();
      expect(view(p.s).agents.map((x) => x.fellOutWith)).toEqual([null]);
      expect(p.s.feud).toEqual({ a: p.a.id, b: p.b.id });
      go(p.s, { type: 'tick' });
      expect(p.s.feud).toBeNull();
    });

    it('send them out together: they grumble now, a job won together mends it, and one that fails makes it worse', () => {
      const tally = (x) => (x.why && x.why.feud) || 0;
      let p = pair();
      go(p.s, answer('together'));
      expect([p.a.mood, p.b.mood]).toEqual([K.feud.together.now, K.feud.together.now]);
      expect(p.s.feud).toEqual({ a: p.a.id, b: p.b.id });
      board(p.s, 'heist', 'low', 1);
      const won = home(p.s, teamOf([[p.a, p.x], [p.b, p.x]], p.a));
      let was = [tally(p.a), tally(p.b)];
      go(p.s, { type: 'collect', missionId: won.id });
      expect(won.debrief.lines).toContain('Fixture One and Fixture Two have made it up.');
      expect(tally(p.a) - was[0]).toBeCloseTo(K.feud.together.won, 1);
      expect(tally(p.b) - was[1]).toBeCloseTo(K.feud.together.won, 1);
      expect(p.s.feud).toBeNull();

      p = pair(9);
      go(p.s, answer('together'));
      board(p.s, 'heist', 'low', 1);
      const failed = home(p.s, teamOf([[p.a, p.x], [p.b, p.x]], p.a), { success: false });
      was = [tally(p.a), tally(p.b)];
      go(p.s, { type: 'collect', missionId: failed.id });
      expect(failed.debrief.lines).toContain('Fixture One and Fixture Two are no better for it.');
      expect(tally(p.a) - was[0]).toBeCloseTo(K.feud.together.failed, 1);
      expect(p.s.feud).toBeNull();

      // a job that only one of them is on settles nothing
      p = pair(11);
      go(p.s, answer('together'));
      board(p.s, 'heist', 'low', 1);
      const alone = home(p.s, teamOf([[p.a, p.x]]));
      go(p.s, { type: 'collect', missionId: alone.id });
      expect(alone.debrief.lines.join(' ')).not.toMatch(/made it up|no better for it/);
      expect(p.s.feud).toEqual({ a: p.a.id, b: p.b.id });
    });
  });

  it('picks two with a failure behind them when there are such, and whoever is most worn asks for the day off', () => {
    R.BAY_EVENTS.chance = 1;
    const got = { feud: false, dayOff: false, anyTwo: false };
    for (let seed = 1; seed <= 300 && !(got.feud && got.dayOff && got.anyTwo); seed++) {
      const s = withBay(seed);
      const [a, b, c] = ['One', 'Two', 'Three'].map((n, i) => agent(s, 'marksman', { combat: 200 }, { name: `Fixture ${n}`, load: i }));
      if (seed % 2) {
        bond(s, b, c, { kind: 'Heist', day: 0, result: 'failed' });
        bond(s, a, b, { kind: 'Heist', day: 0, result: 'won' });
      }
      redock(s);
      const ev = s.event;
      if (ev.key === 'feud' && seed % 2) {
        got.feud = true;
        expect([ev.a, ev.b]).toEqual([b.id, c.id]);
        expect(view(s).event.text).toBe('Fixture Two and Fixture Three are not speaking.');
        // the Journal names the two when it comes up (1.84.1): its title alone named nobody
        expect(said(s)).toContain('Fixture Two and Fixture Three have fallen out.');
        expect(said(s)).not.toContain('Two of yours have fallen out.');
      } else if (ev.key === 'feud') {
        got.anyTwo = true;
        expect(ev.a).not.toBe(ev.b);
        expect([a.id, b.id, c.id]).toEqual(expect.arrayContaining([ev.a, ev.b]));
        const names = Object.fromEntries([a, b, c].map((x) => [x.id, x.name]));
        expect(said(s)).toContain(`${names[ev.a]} and ${names[ev.b]} have fallen out.`);
      } else if (ev.key === 'dayOff') {
        got.dayOff = true;
        expect(ev.a).toBe(c.id);
        expect(view(s).event.title).toBe('Fixture Three asks for a day off');
      }
    }
    expect(got).toEqual({ feud: true, dayOff: true, anyTwo: true });
  });

  it('a day off: given, they are away a while and come back rested and pleased; refused, they mind a little', () => {
    R.BAY_EVENTS.chance = 0;
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 200 }, { name: 'Fixture One', load: 3 });
    open(s, 'dayOff', { a: a.id });
    expect(view(s).event).toMatchObject({ title: 'Fixture One asks for a day off', text: 'Fixture One wants a day away from the bay.' });
    go(s, answer('grant'));
    expect(a).toMatchObject({ status: 'reporting', load: 0, mood: K.dayOff.grant.mood, backFrom: 'a day off', readyAt: s.clock.playSeconds + K.dayOff.grant.minutes * 60 });
    expect(a.why.dayOff).toBe(K.dayOff.grant.mood);
    expect(view(s).agents.find((v) => v.id === a.id)).toMatchObject({ status: 'reporting', awayOn: 'a day off', readyInSeconds: K.dayOff.grant.minutes * 60 });
    expect(refused(s, { type: 'makeMaster', agentId: a.id })).toBe('Fixture One is away on a day off.');
    go(s, mins(K.dayOff.grant.minutes - 1));
    expect(a.status).toBe('reporting');
    go(s, mins(1));
    expect(a.status).toBe('ready');
    expect(a.backFrom).toBeUndefined();
    expect(said(s)).toContain('Fixture One is back from a day off.');
    expect(view(s).agents.find((v) => v.id === a.id).awayOn).toBeNull();

    const t = withBay(3);
    const b = agent(t, 'marksman', {}, { name: 'Fixture Two' });
    open(t, 'dayOff', { a: b.id });
    go(t, answer('later'));
    expect([b.mood, b.status, b.why.dayOff]).toEqual([K.dayOff.later, 'ready', K.dayOff.later]);
    expect(said(t)).toContain('Fixture Two did not get the day.');
    // someone who has since gone out cannot be given it
    const u = withBay(4);
    const c = agent(u, 'marksman', {}, { name: 'Fixture Three', status: 'out' });
    open(u, 'dayOff', { a: c.id });
    expect(refused(u, answer('grant'))).toBe('They are not at the bay to be given it.');
  });

  it('a crate: taken, it is salvage and a little more attention on the bay; left, nothing', () => {
    const s = open(withBay(), 'crate');
    s.bay.exposure = 10;
    go(s, answer('take'));
    expect([s.salvage, s.bay.exposure, s.event]).toEqual([K.crate.salvage, 10 + K.crate.exposure, null]);
    const t = open(withBay(), 'crate');
    t.bay.exposure = 10;
    go(t, answer('leave'));
    expect([t.salvage, t.bay.exposure, t.event]).toEqual([0, 10, null]);
  });

  it('a hull with a dirty title: bought for salvage or a coin, its title takes its ticks; not with the hangar full', () => {
    const s = open(withBay(), 'hull', { hull: 'eagle' });
    expect(view(s).event.text).toBe('A dealer on the dock has an Eagle whose title will take longer than most to clean.');
    s.salvage = K.hull.salvage;
    const [ships, bought] = [s.ships.length, s.stats.shipsBought];
    go(s, answer('buy'));
    const x = s.ships[s.ships.length - 1];
    expect(x).toMatchObject({ hull: 'eagle', status: 'cleaning', cleanTicks: K.hull.cleanTicks });
    expect([s.salvage, s.ships.length - ships, s.stats.shipsBought - bought, s.event]).toEqual([0, 1, 1, null]);
    go(s, { type: 'tick' });
    expect(x.status).toBe('cleaning');
    go(s, { type: 'tick' });
    expect(x.status).toBe('ready');
    // a coin does in place of the salvage
    const t = open(withBay(3), 'hull', { hull: 'adder' });
    Object.assign(t, { coins: 1, salvage: 0 });
    expect(refused(t, answer('buy'))).toBe('Takes 600 salvage.');
    go(t, answer('coin'));
    expect([t.coins, t.ships[t.ships.length - 1].hull]).toEqual([0, 'adder']);
    // a full hangar: it cannot be bought either way, and it can still be passed on
    const u = open(withBay(4), 'hull', { hull: 'sidewinder' });
    Object.assign(u, { coins: 3, salvage: K.hull.salvage });
    while (u.ships.length < R.SHIPS.bayBerths) ship(u);
    const full = `The hangar holds ${R.SHIPS.bayBerths}.`;
    expect(view(u).event.choices.filter((c) => c.id !== 'pass').map((c) => c.blocked)).toEqual([full, full]);
    expect(refused(u, answer('buy'))).toBe(full);
    expect(refused(u, answer('coin'))).toBe(full);
    go(u, answer('pass'));
    expect([u.event, u.ships.length]).toEqual([null, R.SHIPS.bayBerths]);
  });

  it("talk about pad 42 is about the place: it moves the bay's exposure, and never an agent's heat", () => {
    R.BAY_EVENTS.chance = 0;
    const base = (seed) => {
      const s = withBay(seed);
      const a = agent(s, 'marksman', {}, { name: 'Fixture One', heat: 4 });
      s.bay.exposure = 30;
      open(s, 'talk');
      return { s, a };
    };
    expect(K.talk).toMatchObject({ plain: 'lie', low: -6, keeper: { coins: 1, exposure: -10 }, sticks: { chance: 1 / 3, exposure: 5 } });
    // lying low takes this dock's action
    let { s, a } = base();
    board(s, 'heist', 'low', 0);
    go(s, answer('low'));
    expect([s.bay.exposure, s.bay.actionsLeft, s.board]).toEqual([30 + K.talk.low, 0, null]);
    expect(a.heat).toBeLessThanOrEqual(4);
    expect(refused(open(s, 'talk'), answer('low'))).toBe("It takes this dock's action, at Bay 42a.");
    // the keeper deals with it, for a coin
    ({ s, a } = base(3));
    s.coins = 1;
    go(s, answer('keeper'));
    expect([s.coins, s.bay.exposure, a.heat]).toEqual([0, 30 + K.talk.keeper.exposure, 4]);
    ({ s } = base(4));
    s.coins = 0;
    expect(refused(s, answer('keeper'))).toBe('Takes 1 coin.');
    // let lie: it blows over, or it sticks, and then more eyes are on the bay
    const out = { stuck: 0, blew: 0 };
    for (let seed = 1; seed <= 120 && !(out.stuck && out.blew); seed++) {
      const t = base(seed);
      go(t.s, answer('lie'));
      expect(t.a.heat).toBe(4);
      if (t.s.bay.exposure === 30) {
        out.blew += 1;
        expect(said(t.s)).toContain('The talk about pad 42 blew over.');
      } else {
        out.stuck += 1;
        expect(t.s.bay.exposure).toBe(30 + K.talk.sticks.exposure);
        expect(said(t.s)).toContain('The talk about pad 42 has stuck. More eyes are on the bay.');
      }
    }
    expect(out.stuck > 0 && out.blew > 0).toBe(true);
  });

  it('every one has an answer that asks nothing, and an unanswered one gets it when the day turns', () => {
    R.BAY_EVENTS.chance = 0;
    expect(Object.keys(K)).toEqual(['inspector', 'feud', 'dayOff', 'crate', 'hull', 'talk']);
    for (const key of Object.keys(K)) {
      const s = withBay(2);
      const a = agent(s, 'marksman', {}, { name: 'Fixture One' });
      const b = agent(s, 'spy', {}, { name: 'Fixture Two' });
      open(s, key, { a: a.id, b: b.id, hull: 'eagle' });
      expect(view(s).event.choices.find((c) => c.id === K[key].plain)).toMatchObject({ coins: null, salvage: null, blocked: null });
      const [coins, salvage, ships] = [s.coins, s.salvage, s.ships.length];
      go(s, { type: 'tick' });
      expect(s.event).toBeNull();
      expect([s.coins, s.salvage, s.ships.length]).toEqual([coins, salvage, ships]);
    }
    const s = open(withBay(), 'crate');
    go(s, { type: 'tick' });
    expect(said(s)).toContain('You left the crate where it was.');
  });

  it('is answered at Bay 42a: away from it every answer waits, and the day still turns on it', () => {
    const s = open(withBay(), 'inspector');
    s.bay.exposure = 20;
    s.salvage = 1000;
    go(s, { type: 'dock', station: 'Elsewhere', faction: 'Someone Else', allied: false });
    expect(view(s).event.choices.map((c) => c.blocked)).toEqual(['Dock at Bay 42a.', 'Dock at Bay 42a.', 'Dock at Bay 42a.', 'Dock at Bay 42a.']);
    expect(needsOf(s).find((n) => n.kind === 'event').choices.every((c) => !c.canAfford)).toBe(true);
    expect(refused(s, answer('pay'))).toBe('What has come up is answered at Bay 42a.');
    expect(refused(s, answer('lie'))).toBe('What has come up is answered at Bay 42a.');
    // left until the day turns, it is let lie, with what letting it lie brings (after the day's own easing)
    go(s, { type: 'tick' });
    expect([s.event, s.bay.exposure, s.salvage]).toEqual([null, 20 - R.EXPOSURE.decay[0] + K.inspector.lie, 1000]);
    expect(said(s)).toContain('The inspector wrote something down, and left.');
    // back at the bay before then, it is answered as usual
    const t = open(withBay(3), 'crate');
    go(t, { type: 'dock', station: 'Elsewhere', faction: 'Someone Else', allied: false }, mins(6), dockLead);
    expect(view(t).event.choices.every((c) => c.blocked === null)).toBe(true);
    go(t, answer('take'));
    expect(t.salvage).toBe(K.crate.salvage);
  });

  it('fast-forward answers each one plainly, and spends nothing on them', () => {
    R.BAY_EVENTS.chance = 1;
    const s = withBay();
    fastForward(s, { docks: 40, minutesPerLoop: 8, tickEvery: 8, onFootEvery: 12 });
    expect(s.event).toBeNull();
    expect(s.feed.filter((f) => f.kind === 'event').length).toBeGreaterThan(4);
    expect(s.ledger.some((e) => /inspector|keeper dealt|dirty title|crate/i.test(e.why))).toBe(false);
  });

  it('goes with the bay when the bay is found', () => {
    const s = open(withBay(), 'talk');
    s.feud = { a: 'a1', b: 'a2' };
    s.bay.exposure = 99;
    addExposure(s, 5);
    expect([s.bay, s.event, s.feud]).toEqual([null, null, null]);
  });
});

describe('jealousy', () => {
  /** Three on the roster: one who is not jealous, one who is, and one who is very. */
  function crew(seed) {
    R.BAY_EVENTS.chance = 0;
    const s = withBay(seed);
    const plain = agent(s, 'marksman', { combat: 300 }, { name: 'Fixture Plain' });
    const some = agent(s, 'spy', { tech: 300 }, { name: 'Fixture Some', traits: { jealousy: 2 } });
    const much = agent(s, 'lifter', { stealth: 300 }, { name: 'Fixture Much', traits: { jealousy: 3 } });
    Object.assign(s, { coins: 9, salvage: 5000 });
    return { s, plain, some, much };
  }
  const moods = (...list) => list.map((a) => a.mood);

  it('is a sixth trait, rolled like the others and as hidden as they are', () => {
    expect(R.TRAITS.ids).toEqual(['ambition', 'pride', 'grudge', 'nerve', 'closeKnit', 'jealousy']);
    expect(R.TRAITS.names.jealousy).toBe('Jealousy');
    expect(R.MOOD.jealous).toEqual([0, -5, -9, -13]);
    const { s, much } = crew();
    s.candidate = makeCandidate(s);
    expect([0, 1, 2, 3]).toContain(s.candidate.traits.jealousy);
    expect(s.log.some((r) => r.what === 'candidate: Jealousy')).toBe(true);
    expect(JSON.stringify(view(s)).includes('jealousy')).toBe(false);
    expect(view(s, { debug: true }).agents.find((x) => x.id === much.id).hidden.traits).toMatchObject({ jealousy: 3 });
    const real = newRun({ seed: 3, mode: 'real', leadFaction: LEAD, startedAt: '2026-01-10T12:00:00Z' });
    real.agents = structuredClone(s.agents);
    expect(JSON.stringify(view(real, { debug: true })).includes('jealousy')).toBe(false);
  });

  it('minds someone else being given an address they have not got: once, and by how jealous they are', () => {
    const { s, plain, some, much } = crew();
    go(s, { type: 'house', agentId: plain.id, kind: 'quiet' });
    expect(moods(plain, some, much)).toEqual([0, -9, -13]);
    expect([some.why.jealous, much.why.jealous]).toEqual([-9, -13]);
    const says = 'On their mind: thinks others are being favoured.';
    expect(moodSays(much)).toBe(says);
    expect(view(s).agents.find((v) => v.id === much.id).moodSays).toBe(says);
    expect(moodSays(some)).toBeNull();                                     // not enough on their mind to say so yet
    // given the same, what they held against it is let go; whoever is still without minds it again
    go(s, { type: 'house', agentId: some.id, kind: 'quiet' });
    expect(moods(plain, some, much)).toEqual([0, 0, -26]);
    expect(some.why.jealous).toBeUndefined();
    // and with everyone housed nobody is left to mind
    go(s, { type: 'house', agentId: much.id, kind: 'quiet' });
    expect(moods(plain, some, much)).toEqual([0, 0, 0]);
    expect(much.why.jealous).toBeUndefined();
  });

  it('minds better gear the same way, piece by piece', () => {
    const { s, plain, some, much } = crew();
    go(s, { type: 'buyGear', agentId: plain.id, piece: 'weapon' });
    expect(moods(plain, some, much)).toEqual([0, -9, -13]);
    go(s, { type: 'buyGear', agentId: some.id, piece: 'weapon' });
    expect(moods(plain, some, much)).toEqual([0, 0, -26]);
    // a suit is its own matter: whoever has a worse suit minds it, whatever weapon they carry
    go(s, { type: 'buyGear', agentId: much.id, piece: 'suit' });
    expect(moods(plain, some, much)).toEqual([0, -9, 0]);
  });

  it('minds a recruit taken on for more coins than they were, and not an ordinary one', () => {
    const { s, plain, some, much } = crew();
    s.bay.levels.intel = 3;
    s.candidate = { ...makeCandidate(s), tier: 'ordinary' };
    go(s, { type: 'acceptRecruit' });
    expect(moods(plain, some, much)).toEqual([0, 0, 0]);
    s.candidate = { ...makeCandidate(s), tier: 'experienced' };
    go(s, { type: 'acceptRecruit' });
    const hand = s.agents[s.agents.length - 1];
    expect(hand).toMatchObject({ tier: 'experienced', hiredFor: 2 });
    expect(moods(plain, some, much)).toEqual([0, -9, -13]);
    // a senior is minded by everyone taken on for less, the experienced hand included
    Object.assign(hand, { mood: 0, traits: { ...hand.traits, jealousy: 1, closeKnit: 0 } });
    s.candidate = { ...makeCandidate(s), tier: 'senior' };
    go(s, { type: 'acceptRecruit' });
    expect(moods(some, much, hand)).toEqual([-18, -26, -5]);
    expect(s.coins).toBe(9 - 1 - 2 - 3);
  });

  it('minds being passed over for master by someone with the shorter record', () => {
    const { s, plain, some, much } = crew();
    plain.record.missions = 12;
    some.record.missions = 30;
    much.record.missions = 5;
    go(s, { type: 'makeMaster', agentId: plain.id });
    expect(moods(some, much)).toEqual([-9, 0]);
    expect(s.coins).toBe(9 - R.COINS.masterEarly);
    // someone standing down who is made master costs nothing, and nobody minds it
    const t = crew(3);
    t.plain.status = 'veteran';
    t.some.record.missions = 30;
    go(t.s, { type: 'makeMaster', agentId: t.plain.id });
    expect(moods(t.some, t.much)).toEqual([0, 0]);
    expect(t.s.coins).toBe(9);
  });

  it('leaves alone anyone standing down, and the 07', () => {
    const { s, plain, some, much } = crew();
    some.status = 'veteran';
    const old = agent(s, 'spy', {}, { name: 'Fixture Reserve', reserve: true, traits: { jealousy: 3 } });
    go(s, { type: 'house', agentId: plain.id, kind: 'quiet' });
    expect(moods(some, much, old)).toEqual([0, -13, 0]);
  });

  it('a very jealous agent who stays sour gives notice, where an even-tempered one never does', () => {
    const { s, plain, much } = crew();
    plain.mood = -90;
    much.mood = -90;
    for (let i = 0; i < R.MOOD.sourLimit[3] + 1 && !much.notice; i++) action(s);
    expect(much.notice).not.toBeNull();
    expect(plain.notice).toBeNull();
  });
});

describe('candidates who are not beginners', () => {
  it('are rare, and rarer: about one in eight is experienced and about one in twenty-five is senior', () => {
    const s = withBay(11);
    const seen = { ordinary: 0, experienced: 0, senior: 0 };
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const c = makeCandidate(s);
      seen[c.tier] += 1;
      if (c.tier === 'ordinary') continue;
      const own = R.SPECS[c.spec].skill;
      const rank = Math.floor(c.skills[own] / R.RANK_POINTS);
      // never a washout, and always with somewhere left to go
      if (c.quality === 'washout' || c.potential[own] < rank + R.CANDIDATE.ownCeiling.solid[0]) throw new Error(`a poor ${c.tier} candidate: ${JSON.stringify(c)}`);
      if (c.tier === 'experienced' && rank !== 4 && rank !== 5) throw new Error(`an experienced candidate at rank ${rank}`);
      if (c.tier === 'senior' && rank !== 6 && rank !== 7) throw new Error(`a senior candidate at rank ${rank}`);
      // a senior's own skill is certain to be able to reach the top of the ladder
      if (c.tier === 'senior' && c.potential[own] !== R.TOP_RANK) throw new Error('a senior candidate with a ceiling under the top');
    }
    expect(seen.ordinary + seen.experienced + seen.senior).toBe(N);
    expect(seen.experienced / N).toBeGreaterThan(0.09);
    expect(seen.experienced / N).toBeLessThan(0.16);
    expect(seen.senior / N).toBeGreaterThan(0.025);
    expect(seen.senior / N).toBeLessThan(0.06);
    expect([R.CANDIDATE.tiers.experienced.chance, R.CANDIDATE.tiers.senior.chance]).toEqual([1 / 8, 1 / 25]);
    expect(R.COINS.recruitBy).toEqual({ ordinary: 1, experienced: 2, senior: 3 });
    expect(s.log.some((r) => r.what === 'candidate: experience')).toBe(true);
    // Four thousand candidates named in one run is slow since names stopped repeating (1.84.0): the time allowed
    // is for that, with the rest of the suite running beside it.
  }, 30000);

  it('cost what they are: one coin, two for experienced, three for senior', () => {
    const cases = [['ordinary', 1, 'A recruit costs 1 coin.', 'Ordinary'], ['experienced', 2, 'An experienced recruit costs 2 coins.', 'Experienced'], ['senior', 3, 'A senior recruit costs 3 coins.', 'Senior']];
    for (const [tier, price, short, tierName] of cases) {
      const s = withBay();
      s.candidate = { ...makeCandidate(s), tier, name: 'Fixture Hand' };
      expect(recruitPrice(s.candidate)).toBe(price);
      s.coins = price - 1;
      expect(view(s).candidate).toMatchObject({ tier, tierName, price, canAccept: false, reason: `Taking them on costs ${price} coin${price === 1 ? '' : 's'}.` });
      expect(refused(s, { type: 'acceptRecruit' })).toBe(short);
      s.coins = price;
      expect(view(s).candidate).toMatchObject({ canAccept: true, reason: null });
      go(s, { type: 'acceptRecruit' });
      expect(s.coins).toBe(0);
      expect(s.agents[0]).toMatchObject({ name: 'Fixture Hand', tier, hiredFor: price });
      expect(s.ledger[s.ledger.length - 1]).toMatchObject({ cur: 'coins', delta: -price, why: 'Recruited Fixture Hand' });
    }
    expect(view(withBay()).rules.prices.recruitBy).toEqual({ ordinary: 1, experienced: 2, senior: 3 });
  });

  it('say what they are when they approach: a senior is the find that makes a run', () => {
    const s = withBay();
    s.candidate = { ...makeCandidate(s), tier: 'senior', name: 'Fixture Hand', spec: 'marksman' };
    const card = () => needsOf(s).find((n) => n.kind === 'candidate');
    expect(card()).toMatchObject({ tier: 2, title: 'Fixture Hand, senior marksman, wants in', text: 'A senior hand: their own skill can go all the way to the top of the ladder. They are gone at your next dock.' });
    s.candidate.tier = 'experienced';
    expect(card()).toMatchObject({ title: 'Fixture Hand, experienced marksman, wants in', text: 'They have been at this a while. They are gone at your next dock.' });
    s.candidate.tier = 'ordinary';
    expect(card()).toMatchObject({ title: 'Fixture Hand, marksman, wants in', text: 'They are gone at your next dock.' });
  });

  it('with the roster full, making room is priced with their own coins on top', () => {
    const s = withBay();
    const crew = [agent(s, 'marksman', { combat: 300 }), agent(s, 'saboteur', { tech: 300 }), agent(s, 'advocate', { politics: 300 })];
    s.candidate = { ...makeCandidate(s), tier: 'senior', name: 'Fixture Hand' };
    s.coins = 3;
    const swap = () => view(s).candidate.room.agents[0].ways.find((w) => w.how === 'swap');
    expect(swap()).toEqual({ how: 'swap', total: R.COINS.release + 3, blocked: 'Takes 4 coins in all.' });
    const take = { type: 'acceptRecruit', room: { how: 'swap', agentId: crew[0].id } };
    expect(refused(s, take)).toBe('Making room and taking Fixture Hand on costs 4 coins.');
    s.coins = 4;
    expect(swap().blocked).toBeNull();
    go(s, take);
    expect(s.coins).toBe(0);
    expect(s.agents.map((a) => a.name)).toEqual([crew[1].name, crew[2].name, 'Fixture Hand']);
  });
});

describe('carrying a 1.72 save forward', () => {
  it("gives a simulation still on the old stand-in names the aligned faction's, and leaves a name given by the commander alone", () => {
    const s = withBay();
    s.version = 8;
    const old = structuredClone(s);
    old.leadFaction = 'Your lead faction';
    old.sim.leadStation = 'Lead-faction station';
    old.bay.station = 'Lead-faction station';
    Object.assign(old.dock, { station: 'Lead-faction station', faction: 'Your lead faction' });
    expect(migrate(structuredClone(old))).toMatchObject({
      version: R.SAVE_VERSION, leadFaction: 'Your aligned faction', sim: { leadStation: 'Aligned-faction station' },
      bay: { station: 'Aligned-faction station' }, dock: { station: 'Aligned-faction station', faction: 'Your aligned faction' },
    });
    expect(migrate(structuredClone(s))).toMatchObject({ version: R.SAVE_VERSION, leadFaction: LEAD, sim: { leadStation: PORT }, bay: { station: PORT } });
    // a real run's faction and stations are the game's own names: never touched
    expect(migrate({ ...structuredClone(old), mode: 'real' })).toMatchObject({ version: R.SAVE_VERSION, leadFaction: 'Your lead faction' });
  });
});

describe('carrying a 1.71 save forward', () => {
  const old = () => {
    const s = withBay();
    for (const name of ['Fixture One', 'Fixture Two']) agent(s, 'marksman', { combat: 300 }, { name, mood: -7 });
    s.candidate = makeCandidate(s);
    for (const p of [...s.agents, s.candidate]) { delete p.traits.jealousy; delete p.tier; delete p.hiredFor; }
    delete s.event; delete s.eventDay; delete s.feud;
    s.version = 7;
    return s;
  };

  it("rolls everyone's jealousy from the save's own dice, and takes everyone on the roster as an ordinary recruit", () => {
    const before = old();
    const rolls = before.rng.rolls;
    const j = migrate(structuredClone(before));
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(R.SAVE_VERSION).toBe(19);
    expect(j.rng.rolls).toBe(rolls + 3);
    expect(j.log.slice(-3).map((r) => r.what)).toEqual(['carried over: Fixture One: Jealousy', 'carried over: Fixture Two: Jealousy', 'carried over: candidate: Jealousy']);
    for (const a of j.agents) {
      expect([0, 1, 2, 3]).toContain(a.traits.jealousy);
      expect(a).toMatchObject({ tier: 'ordinary', hiredFor: 1, mood: -7 });   // nobody's mood moves for being carried over
    }
    expect([0, 1, 2, 3]).toContain(j.candidate.traits.jealousy);
    expect(j.candidate.tier).toBe('ordinary');
    expect([j.event, j.eventDay, j.feud]).toEqual([null, null, null]);
    // everything else about them is as it was
    // (daring, from 1.77.0, is drawn on the way through as well, and each is given a face of their own, from 1.82.0)
    expect(j.agents.every((a) => a.face >= 1 && a.face <= R.FACES.perSpec)).toBe(true);
    expect(j.agents.map((a) => ({ ...a, traits: { ...a.traits, jealousy: undefined, daring: undefined }, tier: undefined, hiredFor: undefined, face: undefined })))
      .toEqual(before.agents.map((a) => ({ ...a, traits: { ...a.traits, jealousy: undefined, daring: undefined }, tier: undefined, hiredFor: undefined, face: undefined })));
    expect(migrate(structuredClone(j))).toMatchObject({ version: R.SAVE_VERSION, rng: { rolls: rolls + 3 } });   // already current: left as it is
  });

  it('keeps a copy of the file as it was', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-luck-'));
    try {
      fs.writeFileSync(path.join(dir, RUN_FILES.sim), JSON.stringify(old()));
      expect(loadRun(dir, 'sim')).toMatchObject({ version: R.SAVE_VERSION, mode: 'sim' });
      expect(fs.readdirSync(dir).sort()).toEqual(['dark-lepus-sim.json', 'dark-lepus-sim.v7-backup.json']);
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'dark-lepus-sim.v7-backup.json'), 'utf8')).version).toBe(7);
      expect(JSON.parse(fs.readFileSync(path.join(dir, RUN_FILES.sim), 'utf8')).version).toBe(R.SAVE_VERSION);
      // loading it again makes no second copy
      loadRun(dir, 'sim');
      expect(fs.readdirSync(dir).length).toBe(2);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
