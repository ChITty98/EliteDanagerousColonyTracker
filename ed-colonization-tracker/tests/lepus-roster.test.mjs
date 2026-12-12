// 1.70.0 — room on the roster: a candidate still approaches when every seat is taken, and taking them on means
// making room (in someone's place, a bigger roster, a new master, a veteran's future); an agent can be made the
// bay's master at any point, for coins; and some agents are close-knit, and mind the roster growing past the size
// they joined at. Every name here is a fixture.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newRun, step, applyInput, view, effRank } from '../server/lepus/engine.js';
import { fastForward } from '../server/lepus/autoplay.js';
import { bond, makeCandidate } from '../server/lepus/people.js';
import { readMargin } from '../server/lepus/core.js';
import { migrate } from '../server/lepus/migrate.js';
import { loadRun, RUN_FILES } from '../server/lepus/store.js';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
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
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });

let nextId = 700;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
/** An agent put straight on the roster: even-tempered, here for good, not close-knit, unless `over` says otherwise. */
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
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {},
    joinedSize: 0, usedTo: 0, crowdedLeft: 0, tier: 'ordinary', hiredFor: 1,
    ...rest,
  };
  s.agents.push(a);
  const size = s.agents.filter((x) => !x.reserve).length;
  if (!a.joinedSize) a.joinedSize = size;
  if (!a.usedTo) a.usedTo = a.joinedSize;
  return a;
};
/** A bay with a full roster of three and a candidate waiting, with `coins` in hand. */
function full(coins = 9, seed = 7) {
  const s = withBay(seed);
  const crew = [agent(s, 'marksman', { combat: 300 }), agent(s, 'saboteur', { tech: 300 }), agent(s, 'advocate', { politics: 300 })];
  for (const a of crew) { a.joinedSize = 3; a.usedTo = 3; }
  s.candidate = makeCandidate(s);
  s.coins = coins;
  return { s, crew, name: s.candidate.name };
}
const take = (how, a) => ({ type: 'acceptRecruit', room: a ? { how, agentId: a.id } : { how } });
/** One bay action goes by: a board is put up and passed on. */
function action(s) {
  s.board = { drawnAtDock: s.dock.seq, offers: [{ kind: 'heist', risk: 'low', seconds: 600, level: 0 }] };
  s.bay.actionsLeft = 1;
  go(s, { type: 'passMission' });
}
const lastSaid = (s) => s.feed[s.feed.length - 1].text;

describe('a candidate when the roster is full', () => {
  it('still approaches: every other counted dock, as before, whatever the roster holds', () => {
    const s = withBay();
    for (let i = 0; i < R.INTEL.roster[0]; i++) agent(s);
    let seen = 0;
    for (let i = 0; i < 80; i++) { go(s, mins(6), dockOther); if (s.candidate) seen += 1; }
    expect(s.recruit.counted).toBe(80);
    expect(seen).toBeGreaterThan(5);
    expect(s.stats.candidates).toBe(seen);
    // and never at a dock with no faction, as before
    const t = withBay();
    for (let i = 0; i < 6; i++) go(t, mins(6), { type: 'dock', station: 'A fleet carrier', faction: null, allied: false });
    expect(t.recruit.counted).toBe(0);
  });

  it('cannot simply be taken on: the card says the roster is full, and lists every way to make room', () => {
    const { s, crew, name } = full();
    expect(refused(s, { type: 'acceptRecruit' })).toBe(`The roster holds 3. Someone has to make room for ${name}.`);
    const c = view(s).candidate;
    expect(c).toMatchObject({ full: true, canAccept: false, reason: 'The roster holds 3: taking them on means making room.' });
    expect(c.room.expand).toEqual({ level: 1, roster: 4, trackName: 'Intel and roster', total: R.COINS.level[0] + R.COINS.recruit, blocked: null });
    expect(c.room.agents.map((x) => x.id)).toEqual(crew.map((a) => a.id));
    expect(c.room.agents[0].ways).toEqual([
      { how: 'swap', total: R.COINS.release + R.COINS.recruit, blocked: null },
      { how: 'master', total: R.COINS.masterEarly + R.COINS.recruit, blocked: null },
    ]);
    expect(c.room.agents[0].asMaster).toEqual({ trusts: [], atOdds: [], neutral: 2 });
    // with a seat free there is nothing to choose
    s.agents.pop();
    expect(view(s).candidate).toMatchObject({ full: false, canAccept: true, room: null });
    expect([R.COINS.release, R.COINS.recruit, R.COINS.masterEarly]).toEqual([1, 1, 1]);
  });

  it('can be taken on in someone\'s place: the release coin and the recruit\'s, and their ship stays', () => {
    const { s, crew, name } = full(2);
    s.ships.push({ id: 's1', name: 'Fixture Ship 01', hull: 'sidewinder', status: 'ready', condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {}, broughtBy: crew[1].name });
    go(s, dockOther);                                  // the candidate is met away from the bay, and that is where it is settled
    s.candidate = makeCandidate(s);
    expect(refused(s, take('swap', { id: 'nobody' }))).toBe('That agent is not on the roster.');
    expect(refused(s, take('sideways', crew[1]))).toBe('That is not a way to make room.');
    go(s, take('swap', crew[1]));
    expect(s.coins).toBe(0);
    expect(s.agents.map((a) => a.id)).not.toContain(crew[1].id);
    expect(s.agents).toHaveLength(3);
    expect(s.agents[2]).toMatchObject({ status: 'reporting', joinedSize: 3, usedTo: 3 });
    expect(s.ships.map((x) => x.id)).toContain('s1');
    expect([s.stats.dismissed, s.stats.recruits, s.candidate]).toEqual([1, 1, null]);
    expect(s.ledger.slice(-2).map((e) => e.why)).toEqual([`Let ${crew[1].name} go`, `Recruited ${s.agents[2].name}`]);
    expect(name).toBeTruthy();
  });

  it('pays nothing and loses nobody when the whole of it cannot be paid for, or the one chosen is out on a job', () => {
    const { s, crew, name } = full(1);
    expect(refused(s, take('swap', crew[0]))).toBe(`Making room and taking ${name} on costs 2 coins.`);
    expect(view(s).candidate.room.agents[0].ways[0]).toEqual({ how: 'swap', total: 2, blocked: 'Takes 2 coins in all.' });
    s.coins = 9;
    crew[0].status = 'out';
    expect(refused(s, take('swap', crew[0]))).toBe(`${crew[0].name} is out on a mission.`);
    expect(refused(s, take('master', crew[0]))).toBe(`${crew[0].name} is out on a mission.`);
    crew[1].status = 'held';
    expect(refused(s, take('master', crew[1]))).toBe(`${crew[1].name} is being held.`);
    expect([s.coins, s.agents.length, s.stats.dismissed]).toEqual([9, 3, 0]);
  });

  it('can be made room for by a bigger roster: the next level of Intel and roster, from the card', () => {
    const { s } = full(9);
    go(s, dockOther);
    s.candidate = makeCandidate(s);
    go(s, take('expand'));
    expect(s.coins).toBe(9 - R.COINS.level[0] - R.COINS.recruit);
    expect([s.bay.levels.intel, s.agents.length, view(s).rules.rosterCap, s.stats.levelsBought]).toEqual([1, 4, 4, 1]);
    expect(s.agents[3]).toMatchObject({ joinedSize: 4, usedTo: 4 });
    // at the track's top there is no bigger roster to be had
    const t = full(20);
    t.s.bay.levels.intel = R.COINS.level.length;
    for (let i = 0; i < 3; i++) agent(t.s);
    expect(view(t.s).candidate.room.expand).toBeNull();
    expect(refused(t.s, take('expand'))).toBe('The roster is as large as it gets.');
  });

  it('can be made room for by a new master: coins before their time is up, the seat is theirs to give', () => {
    const { s, crew } = full(9);
    go(s, take('master', crew[0]));
    expect(s.coins).toBe(9 - R.COINS.masterEarly - R.COINS.recruit);
    expect(s.bay.master).toMatchObject({ id: crew[0].id, keeper: false, lift: true, skill: 'combat' });
    expect(s.agents.map((a) => a.id)).not.toContain(crew[0].id);
    expect([s.agents.length, s.stats.masters, s.stats.dismissed]).toEqual([3, 1, 0]);
  });

  it('offers a veteran who is standing down their three futures, and never a paid release', () => {
    const { s, crew } = full(9);
    crew[2].status = 'veteran';
    const ways = () => view(s).candidate.room.agents[2].ways;
    expect(ways()).toEqual([
      { how: 'master', total: R.COINS.recruit, blocked: null },
      { how: 'reserve', total: R.COINS.reserve + R.COINS.recruit, blocked: null },
      { how: 'walk', total: R.COINS.recruit, blocked: null },
    ]);
    expect(refused(s, take('swap', crew[2]))).toBe('That is not a way to make room.');
    // the 07: off the roster, still at the bay
    const kept = structuredClone(s);
    go(kept, take('reserve', crew[2]));
    expect(kept.coins).toBe(9 - R.COINS.reserve - R.COINS.recruit);
    expect(kept.agents.find((a) => a.id === crew[2].id)).toMatchObject({ reserve: true, status: 'ready' });
    expect(kept.agents.filter((a) => !a.reserve)).toHaveLength(3);
    // master, free
    const made = structuredClone(s);
    go(made, take('master', crew[2]));
    expect([made.coins, made.bay.master.id]).toEqual([9 - R.COINS.recruit, crew[2].id]);
    // or they walk, on good terms
    go(s, take('walk', crew[2]));
    expect([s.coins, s.stats.retired, s.stats.dismissed, s.agents.length]).toEqual([9 - R.COINS.recruit, 1, 0, 3]);
    // with a 07 already in reserve, that future is closed
    const t = full(9);
    t.crew[2].status = 'veteran';
    agent(t.s, 'spy', {}, { reserve: true });
    expect(view(t.s).candidate.room.agents[2].ways[1]).toMatchObject({ how: 'reserve', blocked: 'The reserve already has its 07.' });
    expect(refused(t.s, take('reserve', t.crew[2]))).toBe('The reserve already has its 07.');
  });

  it('is never made room for by fast-forward: it takes a candidate only when a seat is free', () => {
    const s = withBay();
    for (let i = 0; i < 3; i++) agent(s, 'marksman', { combat: 300, piloting: 200 });
    s.coins = 30;
    const names = s.agents.map((a) => a.name).sort();
    fastForward(s, { docks: 60, minutesPerLoop: 8, onFootEvery: 0, tickEvery: 8 });
    expect(s.stats.candidates).toBeGreaterThan(0);
    expect([s.stats.dismissed, s.stats.masters, s.stats.levelsBought, s.stats.recruits]).toEqual([0, 0, 0, 0]);
    expect(s.agents.filter((a) => names.includes(a.name)).length).toBe(s.agents.length);
  });
});

describe('the master\'s role, at any time', () => {
  it('can be given to any agent at the bay for coins, and for nothing to one who is standing down', () => {
    const s = withBay();
    const a = agent(s, 'marksman', { combat: 420 }, { record: { missions: 3, successes: 2, riskiest: 1, injuries: 0, arrests: 0 } });
    const b = agent(s, 'saboteur', { tech: 610 });
    s.coins = 0;
    expect(view(s).agents[0].master).toMatchObject({ price: R.COINS.masterEarly, blocked: 'Costs 1 coin.', skillName: 'Combat', rankName: R.SKILLS.combat.ranks[4], read: 'none', trusts: [], atOdds: [], neutral: 1 });
    expect(refused(s, { type: 'makeMaster', agentId: a.id })).toBe(`Making ${a.name} the master before their time is up costs 1 coin.`);
    s.coins = 3;
    go(s, dockOther);
    expect(refused(s, { type: 'makeMaster', agentId: a.id })).toBe("The master's role is settled at Bay 42a.");
    expect(view(s).agents[0].master.blocked).toBe('Dock at Bay 42a.');
    go(s, dockLead);
    a.status = 'reporting';
    expect(refused(s, { type: 'makeMaster', agentId: a.id })).toBe(`${a.name} has not reported to the bay yet.`);
    a.status = 'ready';
    go(s, { type: 'makeMaster', agentId: a.id });
    expect(s.coins).toBe(2);
    expect(s.bay.master).toMatchObject({ id: a.id, name: a.name, skill: 'combat', rank: 4, missions: 3 });
    expect(s.agents.map((x) => x.id)).toEqual([b.id]);
    expect(lastSaid(s)).toBe(`${a.name} is the bay's master now. Anyone ranked under them in Combat works a rank higher in it.`);
    // a veteran is made master for nothing, and the one before goes to the wall
    b.status = 'veteran';
    expect(view(s).agents[0].master).toMatchObject({ price: 0, blocked: null });
    go(s, { type: 'makeMaster', agentId: b.id });
    expect([s.coins, s.bay.master.id, s.stats.masters]).toEqual([2, b.id, 2]);
    expect(s.wall[s.wall.length - 1]).toMatchObject({ kind: 'retired', name: a.name, detail: 'Master of Combat' });
    expect(refused(s, { type: 'makeMaster', agentId: 'nobody' })).toBe('That agent is not on the roster.');
  });

  it('lends a rank only to those ranked under the master in their skill', () => {
    const s = withBay();
    const low = agent(s, 'marksman', { combat: 250 });
    const level = agent(s, 'marksman', { combat: 430 });
    const high = agent(s, 'marksman', { combat: 610 });
    s.bay.master = { id: 'a1', name: 'Fixture Master', keeper: false, lift: true, skill: 'combat', rank: 4, nickname: null, missions: 60 };
    expect([effRank(s, low, 'combat'), effRank(s, level, 'combat'), effRank(s, high, 'combat')]).toEqual([3, 4, 6]);
    expect(effRank(s, low, 'tech')).toBe(0);
    const lifts = view(s).agents.map((a) => a.skills.find((k) => k.id === 'combat').lift);
    expect(lifts).toEqual([1, 0, 0]);
    // a master on file from before ranks were kept lends it to everyone, as they did then
    delete s.bay.master.rank;
    expect(effRank(s, high, 'combat')).toBe(7);
  });

  it('reads a team as well as their record has earned: all of a veteran\'s read from fifty missions, half from ten', () => {
    const s = withBay();
    const margin = (missions) => { s.bay.master = { id: 'a1', name: 'Fixture Master', keeper: false, lift: true, skill: 'combat', rank: 4, nickname: null, missions }; return readMargin(s); };
    expect(readMargin(s)).toBe(R.READ.margin);                       // the keeper
    expect([margin(0), margin(9), margin(10), margin(49), margin(50), margin(200)]).toEqual([0.1, 0.1, 0.08, 0.08, 0.06, 0.06]);
    expect(margin(undefined)).toBe(0.06);                             // made master before records counted: a veteran
    const fresh = agent(s, 'spy', { tech: 300 });
    const proven = agent(s, 'spy', { tech: 300 }, { record: { missions: 12, successes: 9, riskiest: 3, injuries: 0, arrests: 0 } });
    const old = agent(s, 'spy', { tech: 300 }, { record: { missions: 64, successes: 50, riskiest: 30, injuries: 2, arrests: 0 } });
    expect([fresh, proven, old].map((a) => view(s).agents.find((x) => x.id === a.id).master.read)).toEqual(['none', 'half', 'full']);
    expect(view(s).rules.prices.masterEarly).toBe(1);
  });
});

describe('close-knit agents, and the size of the roster', () => {
  /** A bay of three (the first of them as close-knit as asked), then a recruit taken on by a bigger roster. */
  function grown(k, seed = 7) {
    const s = withBay(seed);
    const a = agent(s, 'marksman', { combat: 300 }, { traits: { closeKnit: k } });
    const others = [agent(s, 'saboteur'), agent(s, 'advocate')];
    for (const x of [a, ...others]) { x.joinedSize = 3; x.usedTo = 3; }
    s.candidate = makeCandidate(s);
    s.coins = 9;
    go(s, take('expand'));
    return { s, a, others };
  }

  it('takes the roster as they find it: a recruit\'s size is the roster the day they join', () => {
    const s = withBay();
    s.candidate = makeCandidate(s);
    s.coins = 3;
    go(s, { type: 'acceptRecruit' });
    // the bay's first three seats are the smallest outfit anyone joins: filling them troubles nobody
    expect(s.agents[0]).toMatchObject({ joinedSize: 3, usedTo: 3, crowdedLeft: 0 });
    s.agents[0].traits.closeKnit = 3;
    s.candidate = makeCandidate(s);
    go(s, { type: 'acceptRecruit' });
    expect(s.agents[1]).toMatchObject({ joinedSize: 3, usedTo: 3 });
    expect(s.agents[0].mood).toBe(0);
    expect(Object.keys(s.agents[1].traits).sort()).toEqual(['ambition', 'closeKnit', 'daring', 'grudge', 'jealousy', 'nerve', 'pride']);
    expect(R.TRAITS.names.closeKnit).toBe('Close-knit');
  });

  it('does not trouble someone who is not close-knit at all', () => {
    const { s, a } = grown(0);
    expect([a.mood, a.usedTo]).toEqual([0, 3]);
    for (let i = 0; i < 12; i++) action(s);
    expect(a.mood).toBe(0);
    expect(s.feed.some((f) => f.text.includes(a.name))).toBe(false);
  });

  it('a little close-knit: they say so once, mind it that day, and are used to it', () => {
    const { s, a } = grown(1);
    expect(a.mood).toBe(R.MOOD.crowdedOnce[1]);
    expect(a.usedTo).toBe(4);
    const said = s.feed.filter((f) => f.text.startsWith(a.name));
    expect(said).toHaveLength(1);
    expect(R.CROWDED_REMARKS.map((t) => t.replace('{name}', a.name).replace('{was}', 'three'))).toContain(said[0].text);
    expect(a.story[a.story.length - 1].kind).toBe('crowded');
    const before = a.mood;
    action(s);
    expect(a.mood).toBeGreaterThan(before);            // nothing keeps it going: it eases like any passing mood
  });

  it('more close-knit: they sour for a spell of bay actions, then get used to the new size', () => {
    const { s, a } = grown(2);
    expect([a.mood, a.usedTo, a.crowdedLeft]).toEqual([R.MOOD.crowdedOnce[2], 3, R.MOOD.crowdedSpell]);
    for (let i = 1; i <= R.MOOD.crowdedSpell; i++) {
      action(s);
      expect(a.mood).toBe(R.MOOD.crowdedOnce[2] + R.MOOD.crowded * i);   // it does not ease while it goes on
    }
    expect([a.usedTo, a.crowdedLeft]).toEqual([4, 0]);
    const low = a.mood;
    action(s);
    expect(a.mood).toBe(low + R.MOOD.decay[0]);        // used to it now: the grievance eases
    expect([R.MOOD.crowdedOnce, R.MOOD.crowded, R.MOOD.crowdedSpell]).toEqual([[0, -8, -18, -22], -2, 8]);
    // by the end of the spell they have been sour for a while, which is the tell
    expect(low).toBeLessThanOrEqual(R.MOOD.sour);
  });

  it('a great deal: they never get used to it, give notice in the end, and come round only when the roster shrinks', () => {
    const { s, a, others } = grown(3);
    expect(a.mood).toBe(R.MOOD.crowdedOnce[3]);
    let acted = 0;
    while (!a.notice && acted < 40) { action(s); acted += 1; }
    expect(a.notice).not.toBeNull();
    expect(a.usedTo).toBe(3);
    expect(acted).toBeLessThan(15);
    expect(s.feed.some((f) => f.text === `${a.name} has given notice. They have been sour for a long while, and will go their own way unless that changes.`)).toBe(true);
    // the roster back at the size they joined: nothing more is added, and the mood can ease again
    s.agents = s.agents.filter((x) => x !== others[0]);
    const low = a.mood;
    action(s);
    expect(a.mood).toBe(low + R.MOOD.decay[0]);
    // and a second recruit past their size is minded as much as the first
    const t = grown(3);
    t.s.bay.levels.intel = 2;
    t.s.candidate = makeCandidate(t.s);
    t.s.coins = 1;
    go(t.s, { type: 'acceptRecruit' });
    expect(t.a.mood).toBe(2 * R.MOOD.crowdedOnce[3]);
  });

  it('gives each close-knit agent one of three reasons, and always the same one', () => {
    const said = new Set();
    for (let i = 0; i < 3; i++) {
      const s = withBay();
      nextId = 900 + i;
      const a = agent(s, 'marksman', {}, { traits: { closeKnit: 1 } });
      agent(s); agent(s);
      a.joinedSize = 3; a.usedTo = 3;
      s.candidate = makeCandidate(s);
      s.coins = 9;
      go(s, take('expand'));
      expect(lastSaidBy(s, a)).not.toMatch(/[{}]/);
      said.add(lastSaidBy(s, a));
    }
    expect(said.size).toBe(3);
    nextId = 1000;
  });
  const lastSaidBy = (s, a) => [...s.feed].reverse().find((f) => f.text.includes(a.name)).text.replace(a.name, '');

  it('minds a comrade being let go, and only that: not a stranger, and not someone made master or walking out', () => {
    const s = withBay();
    const knit = agent(s, 'marksman', {}, { traits: { closeKnit: 2 } });
    const friend = agent(s, 'saboteur');
    const stranger = agent(s, 'advocate');
    const cool = agent(s, 'spy');
    for (let i = 0; i < R.MOOD.comradeClose; i++) bond(s, knit, friend, { kind: 'heist', day: 0, result: 'won' });
    bond(s, cool, friend, { kind: 'heist', day: 0, result: 'won' });
    s.coins = 9;
    go(s, { type: 'dismiss', agentId: stranger.id });
    expect(knit.mood).toBe(0);                                         // never worked with them
    go(s, { type: 'dismiss', agentId: friend.id });
    expect(knit.mood).toBe(2 * R.MOOD.comradeGone[2]);                 // five jobs together: twice over
    expect(cool.mood).toBe(0);                                         // worked with them, but is not close-knit
    expect(lastSaid(s)).toBe(`${knit.name} did not take it well that ${friend.name} was let go. They had 5 missions together.`);
    // made master, or walking out on good terms, is not being let go
    const t = withBay();
    const k2 = agent(t, 'marksman', {}, { traits: { closeKnit: 3 } });
    const vet = agent(t, 'saboteur', { tech: 500 }, { status: 'veteran' });
    const other = agent(t, 'advocate', { politics: 500 });
    bond(t, k2, vet, { kind: 'heist', day: 0, result: 'won' });
    bond(t, k2, other, { kind: 'heist', day: 0, result: 'won' });
    t.coins = 9;
    go(t, { type: 'veteran', agentId: vet.id, choice: 'walk' }, { type: 'makeMaster', agentId: other.id });
    expect(k2.mood).toBe(0);
    // one job together is minded once over
    const u = withBay();
    const k1 = agent(u, 'marksman', {}, { traits: { closeKnit: 1 } });
    const once = agent(u, 'saboteur');
    bond(u, k1, once, { kind: 'heist', day: 0, result: 'failed' });
    u.coins = 2;
    go(u, { type: 'dismiss', agentId: once.id });
    expect(k1.mood).toBe(R.MOOD.comradeGone[1]);
    expect(lastSaid(u)).toMatch(/They had a mission together\.$/);
  });

  it('counts only the roster: the master and the 07 neither add to its size nor mind it', () => {
    const { s, a, others } = grown(3);
    expect(s.agents.filter((x) => !x.reserve)).toHaveLength(4);
    go(s, { type: 'makeMaster', agentId: others[0].id });            // one off the roster: back to the size they joined at
    const low = a.mood;
    action(s);
    expect(a.mood).toBe(low + R.MOOD.decay[0]);
    // the 07 does not count either
    others[1].status = 'veteran';
    go(s, { type: 'veteran', agentId: others[1].id, choice: 'reserve' });
    s.candidate = makeCandidate(s);
    go(s, { type: 'acceptRecruit' });
    expect(s.agents.filter((x) => !x.reserve)).toHaveLength(3);
    const now = a.mood;
    action(s);
    expect(a.mood).toBeGreaterThan(now);
    // and a close-knit agent made master is done minding anything
    expect(view(s).bay.master.name).toBe(others[0].name);
  });

  it('stays hidden: only a simulation\'s debug view names the trait or the size they joined at', () => {
    const { s, a } = grown(2);
    const plain = JSON.stringify(view(s));
    expect(plain.includes('closeKnit')).toBe(false);
    expect(plain.includes('joinedSize')).toBe(false);
    const seen = view(s, { debug: true }).agents.find((x) => x.id === a.id).hidden;
    expect(seen).toMatchObject({ traits: { closeKnit: 2 }, joinedSize: 3, usedTo: 3 });
    const real = newRun({ seed: 3, mode: 'real', leadFaction: LEAD, startedAt: '2026-01-10T12:00:00Z' });
    real.agents = structuredClone(s.agents);
    expect(JSON.stringify(view(real, { debug: true })).includes('closeKnit')).toBe(false);
  });
});

describe('carrying a 1.69 save forward', () => {
  const old = () => {
    const s = withBay();
    const names = ['Fixture One', 'Fixture Two', 'Fixture Three'];
    for (const name of names) {
      const a = agent(s, 'marksman', { combat: 300 });
      a.name = name;
      delete a.traits.closeKnit; delete a.joinedSize; delete a.usedTo; delete a.crowdedLeft;
    }
    agent(s, 'spy', {}, { reserve: true, name: 'Fixture Reserve' });
    delete s.agents[3].traits.closeKnit;
    s.candidate = makeCandidate(s);
    delete s.candidate.traits.closeKnit;
    // and nothing 1.72 added: no jealousy, and nothing about what anyone was taken on as
    for (const a of s.agents) { delete a.traits.jealousy; delete a.tier; delete a.hiredFor; }
    delete s.candidate.traits.jealousy; delete s.candidate.tier;
    s.version = 6;
    return s;
  };

  it('rolls each agent\'s close-knit from the save\'s own dice, and takes the roster as it stands for the size they joined at', () => {
    const before = old();
    const rolls = before.rng.rolls;
    const j = migrate(structuredClone(before));
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(R.SAVE_VERSION).toBe(20);
    // a bay that has not filled its first three seats yet: three is still the size everyone starts from
    const young = old();
    young.agents = young.agents.slice(0, 1);
    expect(migrate(young).agents[0]).toMatchObject({ joinedSize: 3, usedTo: 3 });
    for (const a of j.agents) {
      expect([0, 1, 2, 3]).toContain(a.traits.closeKnit);
      expect(a).toMatchObject({ joinedSize: 3, usedTo: 3, crowdedLeft: 0 });
    }
    expect([0, 1, 2, 3]).toContain(j.candidate.traits.closeKnit);
    // two steps: close-knit for everyone (1.70), then jealousy for everyone (1.72)
    expect(j.rng.rolls).toBe(rolls + 10);
    expect(j.log.slice(-10).map((r) => r.what)).toEqual([
      'carried over: Fixture One: Close-knit', 'carried over: Fixture Two: Close-knit', 'carried over: Fixture Three: Close-knit',
      'carried over: Fixture Reserve: Close-knit', 'carried over: candidate: Close-knit',
      'carried over: Fixture One: Jealousy', 'carried over: Fixture Two: Jealousy', 'carried over: Fixture Three: Jealousy',
      'carried over: Fixture Reserve: Jealousy', 'carried over: candidate: Jealousy',
    ]);
    for (const a of j.agents) expect(a).toMatchObject({ tier: 'ordinary', hiredFor: 1 });
    expect(j.candidate.tier).toBe('ordinary');
    // nobody minds growth that has already happened: the next bay action moves no moods
    j.board = { drawnAtDock: j.dock.seq, offers: [{ kind: 'heist', risk: 'low', seconds: 600, level: 0 }] };
    j.bay.actionsLeft = 1;
    go(j, { type: 'passMission' });
    expect(j.agents.filter((a) => !a.reserve).map((a) => a.mood)).toEqual([0, 0, 0]);
    expect(migrate(structuredClone(j))).toMatchObject({ version: R.SAVE_VERSION });   // already current: left as it is
  });

  it('keeps a copy of the file as it was, for a simulation and for a real run alike', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-roster-'));
    try {
      const sim = old();
      const real = { ...old(), mode: 'real', sim: null, real: { startedAt: '2026-01-10T12:00:00Z', who: null, journal: null, day: { tick: null, turnedAt: '2026-01-10T12:00:00Z' }, people: {}, walked: {}, errand: null, errandDay: null, errandsDone: 0, proved: {}, contact: null, contactRestUntil: 0, contactJobsDone: 0 } };
      fs.writeFileSync(path.join(dir, RUN_FILES.sim), JSON.stringify(sim));
      fs.writeFileSync(path.join(dir, RUN_FILES.real), JSON.stringify(real));
      expect(loadRun(dir, 'sim')).toMatchObject({ version: R.SAVE_VERSION, mode: 'sim' });
      expect(loadRun(dir, 'real')).toMatchObject({ version: R.SAVE_VERSION, mode: 'real', real: { startedAt: '2026-01-10T12:00:00Z' } });
      expect(fs.readdirSync(dir).sort()).toEqual(['dark-lepus-sim.json', 'dark-lepus-sim.v6-backup.json', 'dark-lepus.json', 'dark-lepus.v6-backup.json']);
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'dark-lepus.v6-backup.json'), 'utf8')).version).toBe(6);
      expect(JSON.parse(fs.readFileSync(path.join(dir, RUN_FILES.real), 'utf8')).version).toBe(R.SAVE_VERSION);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
