// 1.84.2 — the keeper's suggestions, and who gives no work. When the bay starts to run into what one of its tracks
// can do, whoever is master says so once, in the bay's own words, and the track carries the note on the Bay 42a tab
// for as long as it holds. And the Board says which factions give the organization no work, where their work would
// have been. Every name here is a fixture.
import { describe, it, expect } from 'vitest';
import { newRun, applyInput, view } from '../server/lepus/engine.js';
import { suggestions } from '../server/lepus/advice.js';
import { needsOf } from '../server/lepus/needs.js';
import { moveRegard } from '../server/lepus/regard.js';
import { offerBoard } from '../server/lepus/missions.js';
import * as R from '../server/lepus/rules.js';

// Nothing else comes up at the bay in this file: these tests are about what whoever is master says.
R.BAY_EVENTS.chance = 0;

const LEAD = 'Fixture Faction';
const RIVAL = 'Fixture Rival';
const THIRD = 'Fixture Third';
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
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
const redock = (s) => go(s, mins(6), dockLead);
const said = (s) => s.feed.map((f) => f.text);

let nextId = 1842;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
/** An agent put straight on the roster: a marksman (their own trade is Combat) unless said otherwise. */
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
const ship = (s, name) => {
  const x = { id: `s${nextId++}`, name, hull: 'sidewinder', status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {} };
  s.ships.push(x);
  return x;
};
const of = (s, track) => suggestions(s).find((t) => t.track === track) || null;
const trackOf = (s, id) => view(s).bay.tracks.find((t) => t.id === id);
const TRAINED = 'has mastered every training program we run here. Better ones would take them further.';

describe('what whoever is master would raise', () => {
  it('nothing, while the bay is not running into anything', () => {
    const s = withBay();
    agent(s, 'Fixture One', { combat: 399 });
    ship(s, 'Fixture Ship 01');
    expect(suggestions(s)).toEqual([]);
    expect(view(s).bay.tracks.every((t) => t.suggests === null && t.suggestsBy === null)).toBe(true);
    expect(suggestions(run())).toEqual([]);   // and nothing without a bay
  });

  it('the Training track, once someone’s own trade has gone as far as the bay’s training teaches', () => {
    const s = withBay();
    const one = agent(s, 'Fixture One', { combat: 400 });
    expect(of(s, 'training')).toEqual({ track: 'training', level: 0, names: ['Fixture One'], text: `Fixture One ${TRAINED}` });
    // a side skill past it is not a reason, and nor is a trade that has stopped for good
    one.skills.combat = 399;
    one.skills.piloting = 700;
    expect(of(s, 'training')).toBeNull();
    one.skills.combat = 450;
    one.peaked.combat = true;
    expect(of(s, 'training')).toBeNull();
    one.peaked = {};
    // the 07 is past training, and someone standing down is not waiting on it
    agent(s, 'Fixture Reserve', { combat: 900 }, { reserve: true });
    agent(s, 'Fixture Veteran', { combat: 900 }, { status: 'veteran' });
    expect(of(s, 'training').names).toEqual(['Fixture One']);
    // two are named, and more than three are counted
    agent(s, 'Fixture Two', { tech: 520 }, { spec: 'spy' });
    expect(of(s, 'training').text).toBe('Fixture One and Fixture Two have mastered every training program we run here. Better ones would take them further.');
    agent(s, 'Fixture Three', { combat: 400 });
    agent(s, 'Fixture Four', { combat: 400 });
    expect(of(s, 'training').text).toBe('Fixture One, Fixture Two and 2 others have mastered every training program we run here. Better ones would take them further.');
    // the next level teaches more, so it is quiet again until someone has been through that too; the top level never is suggested
    s.bay.levels.training = 1;
    expect(of(s, 'training')).toBeNull();
    one.skills.combat = 600;
    expect(of(s, 'training')).toMatchObject({ level: 1, names: ['Fixture One'] });
    s.bay.levels.training = 3;
    one.skills.combat = 1000;
    expect(of(s, 'training')).toBeNull();
  });

  it('the Gear track, once someone carries the best the bay can get', () => {
    const s = withBay();
    const one = agent(s, 'Fixture One');
    expect(of(s, 'gear')).toBeNull();
    one.gear.suit.grade = 2;
    expect(of(s, 'gear')).toMatchObject({ level: 0, names: ['Fixture One'], text: 'Fixture One is carrying the best kit we can get our hands on here. A better supply line would arm them better.' });
    agent(s, 'Fixture Two', {}, { gear: { weapon: { grade: 2, damaged: false }, suit: { grade: 1, damaged: false } } });
    expect(of(s, 'gear').text).toBe('Fixture One and Fixture Two are carrying the best kit we can get our hands on here. A better supply line would arm them better.');
    s.bay.levels.gear = 1;
    expect(of(s, 'gear')).toBeNull();
  });

  it('the Intel and roster track, once every seat is taken', () => {
    const s = withBay();
    agent(s, 'Fixture One');
    agent(s, 'Fixture Two');
    expect(of(s, 'intel')).toBeNull();
    agent(s, 'Fixture Three');
    expect(of(s, 'intel')).toMatchObject({ level: 0, names: [], text: 'We are as many as I can find work and cover for. A wider net would let me carry one more.' });
    agent(s, 'Fixture Reserve', {}, { reserve: true });   // the 07 holds no seat
    s.bay.levels.intel = 1;
    expect(of(s, 'intel')).toBeNull();
    s.bay.levels.intel = 3;
    for (const n of ['Four', 'Five', 'Six']) agent(s, `Fixture ${n}`);
    expect(of(s, 'intel')).toBeNull();                    // full, and nothing further to raise
  });

  it('the Ships track, once no berth is free, while the next level brings a Runner', () => {
    const s = withBay();
    for (let i = 1; i <= 3; i++) ship(s, `Fixture Ship 0${i}`);
    expect(of(s, 'ships')).toBeNull();
    ship(s, 'Fixture Ship 04');
    expect(of(s, 'ships')).toMatchObject({ level: 0, text: 'There is not a berth left on our pad. An Operation Runner would give us somewhere to put the next hull.' });
    s.bay.levels.ships = 1;
    expect(of(s, 'ships')).toBeNull();
    for (let i = 5; i <= 8; i++) ship(s, `Fixture Ship 0${i}`);
    expect(of(s, 'ships')).toMatchObject({ level: 1, text: "Every berth is taken, the Runner's too. A second Runner would give us room." });
    s.bay.levels.ships = 2;
    for (let i = 9; i <= 12; i++) ship(s, `Fixture Ship ${i}`);
    expect(of(s, 'ships')).toBeNull();                    // the third level brings no Runner
  });

  it('is said in the bay’s own words: never a rank, never a figure', () => {
    const s = withBay();
    for (const n of ['One', 'Two', 'Three']) agent(s, `Fixture ${n}`, { combat: 500 }, { gear: { weapon: { grade: 2, damaged: false }, suit: { grade: 2, damaged: false } } });
    for (let i = 1; i <= 4; i++) ship(s, `Fixture Ship 0${i}`);
    const all = suggestions(s);
    expect(all.map((t) => t.track)).toEqual(['training', 'gear', 'intel', 'ships']);
    for (const t of all) {
      const words = t.text.split('Fixture One').join('').split('Fixture Two').join('').split('Fixture Three').join('');
      expect(words).not.toMatch(/rank|level|grade|\d|%/i);
    }
  });
});

describe('said once, at the dock where it first holds', () => {
  const LINE = `The keeper suggests the Training track: Fixture One ${TRAINED}`;
  const count = (s, text) => said(s).filter((t) => t === text).length;

  it('goes in the Journal and on “What needs you” for that dock, and stays beside the track after', () => {
    const s = withBay();
    redock(s);                                            // a dock that counts, with nothing to say yet
    expect(said(s).some((t) => t.includes('suggests'))).toBe(false);
    const one = agent(s, 'Fixture One', { combat: 400 });
    expect(count(s, LINE)).toBe(0);                       // nothing is said until a dock at the bay that counts
    go(s, mins(1), dockLead);                             // straight back in: not a dock that counts
    expect(count(s, LINE)).toBe(0);
    expect(trackOf(s, 'training').suggests).toBe(`Fixture One ${TRAINED}`);   // though the track already carries it
    redock(s);
    expect(count(s, LINE)).toBe(1);
    expect(needsOf(s).find((n) => n.kind === 'suggest')).toEqual({
      tier: 6, id: `suggest:${s.dock.seq}`, kind: 'suggest', art: 'keeper', tab: 'bay',
      title: 'The keeper suggests the Training track', text: `Fixture One ${TRAINED}`,
    });
    expect(trackOf(s, 'training')).toMatchObject({ suggests: `Fixture One ${TRAINED}`, suggestsBy: 'The keeper' });
    expect(s.bay.suggested).toEqual({ training: 0 });
    // the next dock: he has said it; only the track still carries it
    redock(s);
    expect(count(s, LINE)).toBe(1);
    expect(needsOf(s).some((n) => n.kind === 'suggest')).toBe(false);
    expect(trackOf(s, 'training').suggests).toBe(`Fixture One ${TRAINED}`);
    // the level is bought: nothing to say, until its own limit starts to bite, and then once more
    s.coins = 20;
    go(s, { type: 'buyLevel', track: 'training' });
    expect(trackOf(s, 'training')).toMatchObject({ level: 1, suggests: null, suggestsBy: null });
    redock(s);
    expect(said(s).filter((t) => t.includes('suggests the Training track')).length).toBe(1);
    one.skills.combat = 600;
    redock(s);
    redock(s);
    expect(said(s).filter((t) => t.includes('suggests the Training track')).length).toBe(2);
    expect(s.bay.suggested).toEqual({ training: 1 });
  });

  it('two that come up at one dock are one item', () => {
    const s = withBay();
    agent(s, 'Fixture One', { combat: 400 });
    agent(s, 'Fixture Two');
    agent(s, 'Fixture Three');
    redock(s);
    const item = needsOf(s).find((n) => n.kind === 'suggest');
    expect(item.title).toBe('The keeper suggests the Training track and the Intel and roster track');
    expect(item.text).toBe('What is said of each is beside it on the Bay 42a tab.');
    expect(said(s)).toEqual(expect.arrayContaining([
      `The keeper suggests the Training track: Fixture One ${TRAINED}`,
      'The keeper suggests the Intel and roster track: We are as many as I can find work and cover for. A wider net would let me carry one more.',
    ]));
    expect(s.bay.suggestedAt).toEqual({ dock: s.dock.seq, tracks: ['training', 'intel'] });
    expect(view(s).needs.some((n) => n.kind === 'suggest')).toBe(true);
  });

  it('a veteran made master says it in their own name, and a dark bay says nothing', () => {
    const s = withBay();
    agent(s, 'Fixture One', { combat: 400 });
    s.bay.master = { id: 'a1', name: 'Fixture Master', spec: 'marksman', skill: 'combat', rank: 7, lift: true, keeper: false, day: 0, missions: 60, successes: 40 };
    redock(s);
    expect(said(s)).toContain(`Fixture Master suggests the Training track: Fixture One ${TRAINED}`);
    expect(needsOf(s).find((n) => n.kind === 'suggest')).toMatchObject({ art: 'suggest', title: 'Fixture Master suggests the Training track' });
    expect(trackOf(s, 'training').suggestsBy).toBe('Fixture Master');

    const d = withBay(3);
    agent(d, 'Fixture One', { combat: 400 });
    d.bay.dark = { untilDay: d.clock.day + 2 };
    redock(d);
    expect(said(d).some((t) => t.includes('suggests'))).toBe(false);
    expect(d.bay.suggested).toBeUndefined();
  });

  it('a save from before this carries on: nothing has been said yet, so it is said at the next dock that counts', () => {
    const s = withBay();
    agent(s, 'Fixture One', { combat: 400 });
    expect('suggested' in s.bay).toBe(false);
    const j = JSON.parse(JSON.stringify(s));
    redock(j);
    expect(said(j)).toContain(LINE);
  });
});

describe('who gives no work', () => {
  const local = (s) => {
    s.local = { systemAddress: 'sim', system: 'Fixture System', factions: [LEAD, RIVAL, THIRD].map((name) => ({ name, influence: null })), day: s.clock.day };
    return s;
  };
  const row = (s, name) => view(s).regard.find((r) => r.name === name);

  it('each faction on the Regard list says whether it still gives the organization work', () => {
    const s = local(withBay());                          // on foot once for each: both know of it
    expect([row(s, LEAD).givesWork, row(s, RIVAL).givesWork, row(s, THIRD).givesWork]).toEqual([true, true, true]);
    moveRegard(s, LEAD, -4);                             // two won against it
    expect(row(s, LEAD)).toMatchObject({ word: 'wary', givesWork: false, aligned: true, local: true });
    moveRegard(s, THIRD, -8);
    expect(row(s, THIRD)).toMatchObject({ word: 'wants it stopped', givesWork: false });
    moveRegard(s, LEAD, 2);                              // an on-foot mission for it: it knows of it again, and gives work
    expect(row(s, LEAD)).toMatchObject({ word: 'knows of it', givesWork: true });
  });

  it('a wary aligned faction is offered no work for it, and work against it says whose side it is on', () => {
    R.INTEL.newWork = [1, 1, 1, 1];
    const s = local(withBay(11));
    agent(s, 'Fixture One', { combat: 300 });
    moveRegard(s, LEAD, -4);
    const seen = { forLead: 0, againstLead: 0, other: 0 };
    for (let i = 0; i < 40; i++) {
      s.board = null;
      offerBoard(s);
      for (const o of view(s).board.offers) {
        if (o.giver === LEAD) seen.forLead += 1;
        expect(o.againstLead).toBe(o.against === LEAD);
        if (o.againstLead) seen.againstLead += 1; else seen.other += 1;
      }
    }
    expect(seen.forLead).toBe(0);
    expect(seen.againstLead).toBeGreaterThan(0);
    expect(seen.other).toBeGreaterThan(0);
  });
});
