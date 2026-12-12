// 1.80.0 — regard: what each faction makes of the organization; on-foot work for the aligned faction, its rivals and
// anyone else; the board's people; the aligned faction losing ground; Orion called in; the rules that let the bay be
// where it is; and the start's gate. Every name here is a fixture.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { newRun, applyInput, view, teamOdds } from '../server/lepus/engine.js';
import { fastForward } from '../server/lepus/autoplay.js';
import { newTrack, track } from '../server/lepus/journalFeed.js';
import { arrestFactor, moveRegard, regardWord } from '../server/lepus/regard.js';
import { offerBoard } from '../server/lepus/missions.js';
import { migrate } from '../server/lepus/migrate.js';
import { createLepusApi } from '../server/lepus/api.js';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const RIVAL = 'Fixture Rival';
const THIRD = 'Fixture Third';
const PORT = 'Fixture Port';
const HOME = 3700000901;
const AWAY = 3700000902;
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id, more = {}) => ({ type: 'onfoot', forLead: true, missionId: id, ...more });
const rivalFoot = (id, more = {}) => ({ type: 'onfoot', side: 'rival', faction: RIVAL, missionId: id, ...more });
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
const local = (s, names = [LEAD, RIVAL, THIRD]) => {
  s.local = { systemAddress: 'sim', system: 'Fixture System', factions: names.map((name) => ({ name, influence: null })), day: s.clock.day };
  return s;
};
/** The aligned faction's share of the bay's system, as the journal would read it there. */
const reading = (points, { address = 'sim', war = false } = {}) => ({
  type: 'reading', systemAddress: address, system: 'Fixture System',
  factions: [{ name: LEAD, influence: points / 100 }, { name: RIVAL, influence: (100 - points) / 100 }],
  conflicts: war ? [{ a: LEAD, b: RIVAL, status: 'active' }] : [],
});
const T0 = Date.parse('2026-01-10T12:00:00Z');
const at = (sec) => new Date(T0 + sec * 1000).toISOString().replace('.000Z', 'Z');
const ev = (sec, event, more = {}) => ({ timestamp: at(sec), event, ...more });
const texts = (s) => s.feed.map((f) => f.text);

describe('on-foot work, by whom it was for (1.80.0)', () => {
  it('pays 4 for the aligned faction, 6 for a rival of it, and nothing for anyone else; read twice, paid once', () => {
    expect([R.COINS.onFootMission, R.COINS.onFootRival, R.COINS.bay]).toEqual([4, 6, 9]);
    const s = go(run(), onFoot('a'), rivalFoot('b'), rivalFoot('b'), { type: 'onfoot', side: 'other', faction: 'Far Fixture', missionId: 'c' });
    expect(s.coins).toBe(10);
    expect(s.stats).toMatchObject({ onFootMissions: 1, rivalMissions: 1, coinsFromOnFoot: 10 });
    expect(s.ledger.map((l) => l.why)).toEqual(['On-foot mission for the aligned faction', `On-foot mission for ${RIVAL}, a rival of ${LEAD}`]);
    expect(texts(s)).toEqual(expect.arrayContaining([
      `An on-foot mission for ${LEAD}: 4 coins.`,
      `An on-foot mission for ${RIVAL}, a rival of ${LEAD}: 6 coins.`,
      'An on-foot mission for another faction: no coins.',
    ]));
  });

  it('the bay takes three jobs for the aligned faction, two for its rivals, or one of each', () => {
    const two = go(run(), onFoot('a'), onFoot('b'), dockLead);
    expect(applyInput(two, { type: 'buyBay' })).toMatch(/costs 9 coins/);
    expect(go(run(), onFoot('a'), onFoot('b'), onFoot('c'), dockLead, { type: 'buyBay' }).coins).toBe(3);
    expect(go(run(), rivalFoot('a'), rivalFoot('b'), dockLead, { type: 'buyBay' }).coins).toBe(3);
    expect(go(run(), onFoot('a'), rivalFoot('b'), dockLead, { type: 'buyBay' }).coins).toBe(1);
  });
});

describe('regard', () => {
  it('starts unaware, rises with work for a faction and falls with work against it, said in words', () => {
    const s = run();
    expect(regardWord(s, RIVAL)).toBe('unaware');
    go(s, rivalFoot('a'));
    expect(regardWord(s, RIVAL)).toBe('tolerates');
    go(s, rivalFoot('b'), rivalFoot('c'));
    expect(regardWord(s, RIVAL)).toBe('approves');
    go(s, onFoot('d', { against: THIRD }));
    expect(regardWord(s, LEAD)).toBe('tolerates');
    expect(regardWord(s, THIRD)).toBe('wary');
    moveRegard(s, THIRD, -4);
    expect(regardWord(s, THIRD)).toBe('wants it stopped');
    expect(texts(s)).toEqual(expect.arrayContaining([
      `${RIVAL} tolerates Dark Lepus now.`, `${RIVAL} approves of Dark Lepus now.`,
      `${THIRD} is wary of Dark Lepus now.`, `${THIRD} wants Dark Lepus stopped.`,
    ]));
  });

  it('a faction the work was both for and against stays where it was', () => {
    const s = go(run(), rivalFoot('a', { against: RIVAL }));
    expect(s.regard[RIVAL.toLowerCase()]).toMatchObject({ points: 2, dealings: 1 });
  });

  it('eases a point back toward nothing every three daily ticks, without a word in the Journal', () => {
    const s = go(run(), rivalFoot('a'));
    const before = s.feed.length;
    go(s, { type: 'tick' }, { type: 'tick' });
    expect(s.regard[RIVAL.toLowerCase()].points).toBe(2);
    go(s, { type: 'tick' });
    expect(s.regard[RIVAL.toLowerCase()].points).toBe(1);
    expect(regardWord(s, RIVAL)).toBe('knows of it');
    expect(s.feed.slice(before).some((f) => f.kind === 'regard')).toBe(false);
    // the job that brings it back says nothing new: the Journal last heard "tolerates"
    const heard = s.feed.length;
    go(s, rivalFoot('b'));
    expect(regardWord(s, RIVAL)).toBe('tolerates');
    expect(s.feed.slice(heard).some((f) => f.kind === 'regard')).toBe(false);
  });

  it('shows on the page: the aligned faction first, then the bay\'s system, best first', () => {
    const s = go(local(run()), rivalFoot('a'));
    const none = { position: null, dayStart: null, moved: null, leader: null, givesWork: true };   // givesWork: 1.84.2
    expect(view(s).regard).toEqual([
      { name: LEAD, word: 'unaware', aligned: true, local: true, calls: 0, ...none, key: 'fixture-faction' },
      { name: RIVAL, word: 'tolerates', aligned: false, local: true, calls: 0, position: 2, dayStart: 0, moved: 'up', leader: null, key: 'fixture-rival', givesWork: true },
      { name: THIRD, word: 'unaware', aligned: false, local: true, calls: 0, ...none, key: 'fixture-third' },
    ]);
  });
});

describe('the journal: whose job it was', () => {
  const jump = (sec, addr, names) => ev(sec, 'FSDJump', {
    StarSystem: `Fixture System ${addr}`, SystemAddress: addr, Factions: names.map((n) => ({ Name: n, MyReputation: 50, Influence: 0.3 })),
  });
  const effects = (name, addr) => [{ Faction: name, Effects: [], Influence: [{ SystemAddress: addr, Trend: 'UpGood', Influence: '+' }], ReputationTrend: 'UpGood', Reputation: '+' }];

  it('a job that raised another faction where the aligned faction was last seen is a rival\'s; elsewhere it is nobody\'s', () => {
    const t = newTrack();
    const lead = { lead: LEAD };
    const home = track(t, jump(10, HOME, [LEAD, RIVAL]), lead).inputs;
    expect(home).toContainEqual({ type: 'reading', systemAddress: String(HOME), system: `Fixture System ${HOME}`, factions: [{ name: LEAD, influence: 0.3 }, { name: RIVAL, influence: 0.3 }], conflicts: [] });
    expect(track(t, jump(20, AWAY, [RIVAL, THIRD]), lead).inputs.some((i) => i.type === 'reading')).toBe(false);
    const done = (sec, id, more) => track(t, ev(sec, 'MissionCompleted', { Name: 'Mission_OnFoot_Massacre_MB_name', MissionID: id, ...more }), lead).inputs[0];
    expect(done(30, 1, { Faction: RIVAL, TargetFaction: THIRD, FactionEffects: effects(RIVAL, HOME) }))
      .toEqual({ type: 'onfoot', missionId: '1', forLead: false, side: 'rival', faction: RIVAL, against: THIRD });
    expect(done(40, 2, { Faction: RIVAL, FactionEffects: effects(RIVAL, AWAY) })).toMatchObject({ side: 'other', faction: RIVAL });
    expect(done(50, 3, { Faction: LEAD, TargetFaction: RIVAL, FactionEffects: effects(LEAD, HOME) })).toMatchObject({ side: 'aligned', faction: LEAD, against: RIVAL });
    // a job taken naming nobody, read from whom it raised
    expect(done(60, 4, { Faction: '', FactionEffects: effects(RIVAL, HOME) })).toMatchObject({ side: 'rival', faction: RIVAL });
  });

  it('remembers, for the start, every port with who ran it and whether it has a concourse, and every system\'s factions', () => {
    const t = newTrack();
    const dock = (sec, name, id, type, faction, services) => track(t, ev(sec, 'Docked', {
      StationName: name, MarketID: id, StationType: type, StarSystem: 'Fixture System', SystemAddress: HOME, StationFaction: { Name: faction }, StationServices: services,
    }));
    dock(0, 'Fixture Port', 3700000101, 'Coriolis', LEAD, ['dock', 'missions', 'socialspace']);
    dock(10, 'Fixture Settlement', 3700000102, 'OnFootSettlement', LEAD, ['dock', 'missions']);
    track(t, jump(20, AWAY, [RIVAL, THIRD]));
    expect(t.ports['3700000101']).toMatchObject({ station: 'Fixture Port', type: 'Coriolis', system: 'Fixture System', faction: LEAD, concourse: true });
    expect(t.ports['3700000102']).toMatchObject({ type: 'OnFootSettlement', concourse: false });
    expect(t.systems[String(AWAY)]).toMatchObject({ name: `Fixture System ${AWAY}`, factions: [RIVAL, THIRD] });
  });
});

describe('the aligned faction losing ground in the bay\'s system', () => {
  it('raises the bay\'s exposure by the part of a fall below half, scaled by its regard; a first reading, a rise and a drift do nothing', () => {
    const s = withBay();   // a job for the aligned faction: it tolerates the organization, so a loss lands at three quarters
    expect(regardWord(s, LEAD)).toBe('tolerates');
    const e0 = s.bay.exposure;
    go(s, reading(35));
    expect(s.bay.exposure).toBe(e0);
    expect(s.bay.host).toMatchObject({ points: 35, war: false });
    go(s, reading(35.1), reading(35));
    expect(s.bay.exposure).toBe(e0);
    go(s, reading(33));
    expect(s.bay.exposure).toBe(e0 + 15);   // 2 points x 10 x 0.75
    expect(s.stats.hostLosses).toBe(1);
    expect(texts(s)).toContain(`${LEAD} has lost ground in Fixture System since the last reading. Its people are looking harder at their own station.`);
    go(s, reading(40));
    expect(s.bay.exposure).toBe(e0 + 15);
    go(s, reading(60), reading(55));       // above half: it does not mind
    expect(s.bay.exposure).toBe(e0 + 15);
    go(s, reading(52), reading(47));       // only the 3 points under half count
    expect(s.bay.exposure).toBe(e0 + 15 + 23);
  });

  it('skips the reading where a war starts, and readings of other systems', () => {
    const s = go(withBay(), reading(35));
    const e0 = s.bay.exposure;
    go(s, reading(30, { war: true }));        // the game sets both sides of a war equal
    go(s, reading(20, { address: 'elsewhere' }));
    expect(s.bay.exposure).toBe(e0);
    go(s, reading(29, { war: true }));        // a fall in the war counts
    expect(s.bay.exposure).toBe(e0 + 8);      // 1 point x 10 x 0.75, rounded
  });

  it('lands harder the less the aligned faction thinks of the organization', () => {
    const fan = go(withBay(), onFoot('x1'), onFoot('x2'), reading(35), reading(33));
    expect(regardWord(fan, LEAD)).toBe('approves');
    const sore = withBay();
    moveRegard(sore, LEAD, -10);
    expect(regardWord(sore, LEAD)).toBe('wants it stopped');
    go(sore, reading(35), reading(33));
    expect([fan.bay.exposure, sore.bay.exposure]).toEqual([10, 40]);
  });
});

describe('the board\'s people', () => {
  it('names who each offer is for and against from the bay\'s system; smuggling is against nobody, and the bay\'s own work names neither', () => {
    const s = local(withBay(11));
    const seen = [];
    for (let i = 0; i < 6; i++) { offerBoard(s); seen.push(...s.board.offers); }
    expect(seen.some((o) => o.giver)).toBe(true);
    for (const o of seen) {
      if (R.MISSIONS[o.kind].special) { expect(o.giver).toBeUndefined(); continue; }
      expect([LEAD, RIVAL, THIRD]).toContain(o.giver);
      if (o.kind === 'smuggling') expect(o.against).toBeUndefined();
      else { expect([LEAD, RIVAL, THIRD]).toContain(o.against); expect(o.against).not.toBe(o.giver); }
    }
  });

  it('names nobody when the journal has not read the bay\'s system', () => {
    const s = withBay(11);
    offerBoard(s);
    expect(s.board.offers.every((o) => o.giver === undefined && o.against === undefined)).toBe(true);
  });

  it('a faction wary of the organization, or worse, gives it no work', () => {
    const s = local(withBay(11));   // the rival's own job in withBay left it tolerating the organization
    moveRegard(s, RIVAL, -4);
    expect(regardWord(s, RIVAL)).toBe('wary');
    for (let i = 0; i < 8; i++) { offerBoard(s); for (const o of s.board.offers) expect(o.giver).not.toBe(RIVAL); }
  });

  it('work against a wary faction is harder, and gets agents picked up more often', () => {
    const s = run();
    const pilot = { spec: 'marksman', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0 } };
    const offer = { kind: 'heist', risk: 'low', level: 0, against: RIVAL };
    const plain = teamOdds(s, offer, [pilot], []);
    expect(plain.parts.regard).toBeUndefined();
    moveRegard(s, RIVAL, -2);
    const wary = teamOdds(s, offer, [pilot], []);
    expect(wary.parts.regard).toBe(-0.05);
    expect(wary.raw).toBeCloseTo(plain.raw - 0.05, 5);
    moveRegard(s, RIVAL, -4);
    expect(teamOdds(s, offer, [pilot], []).parts.regard).toBe(-0.1);
    expect([arrestFactor(s, RIVAL), arrestFactor(s, THIRD), arrestFactor(s, null)]).toEqual([2, 1, 1]);
  });

  it('a job for a rival of the aligned faction pays half again more, and the page says whom it is for and against', () => {
    const s = local(withBay(11));
    moveRegard(s, THIRD, -2);
    const offer = (giver) => ({ kind: 'heist', risk: 'low', level: 0, seconds: 600, giver, against: THIRD, noise: { win: 0, clean: 0 } });
    s.board = { drawnAtDock: s.dock.seq, offers: [offer(RIVAL), offer(LEAD)] };
    const [rival, mine] = view(s).board.offers;
    expect(rival).toMatchObject({ giver: RIVAL, against: THIRD, rival: true, againstWord: 'wary' });
    expect(mine).toMatchObject({ giver: LEAD, against: THIRD, rival: false });
    expect(rival.salvage).toBe(Math.round(mine.salvage * 1.5));
  });

  it('a won job moves regard, and its debrief says whom it was done for', () => {
    const s = local(withBay(5));
    fastForward(s, { docks: 80, minutesPerLoop: 12, onFootEvery: 0, tickEvery: 20 });
    const lines = s.missions.filter((m) => m.debrief && m.debrief.success && m.giver).flatMap((m) => m.debrief.lines);
    expect(lines.some((l) => /^Done for Fixture /.test(l))).toBe(true);
    expect([RIVAL, THIRD].some((n) => s.regard[n.toLowerCase()] && s.regard[n.toLowerCase()].dealings > 0)).toBe(true);
  });
});

describe('Orion', () => {
  let saved;
  beforeEach(() => { saved = { ...R.REGARD.orion.chance }; });
  afterEach(() => { Object.assign(R.REGARD.orion.chance, saved); });

  it('a faction that wants the organization stopped calls him in at a daily tick; the aligned faction never does', () => {
    R.REGARD.orion.chance.low = 1;
    const s = withBay();
    moveRegard(s, RIVAL, -12);
    moveRegard(s, LEAD, -14);
    expect([regardWord(s, RIVAL), regardWord(s, LEAD)]).toEqual(['wants it stopped', 'wants it stopped']);
    go(s, { type: 'tick' });
    expect(s.stats.orionCalls).toBe(1);
    expect(s.orion.calls).toEqual([{ faction: RIVAL, day: 1, exposure: 0 }]);
    expect(s.bay.exposure).toBe(R.REGARD.orion.exposure);
    expect(texts(s)).toContain(`${RIVAL} has been asking after Orion. Orion's hounds have been seen around ${PORT}.`);
    expect(view(s).regard.find((r) => r.name === RIVAL)).toMatchObject({ calls: 1 });
    R.REGARD.orion.chance.low = 0;
    go(s, { type: 'tick' });
    expect(s.stats.orionCalls).toBe(1);
  });

  it('is called in more often the more the bay is drawing eyes', () => {
    const c = R.REGARD.orion.chance;
    expect(c.low).toBeLessThan(c.rising);
    expect(c.rising).toBeLessThan(c.high);
    expect(c.high).toBeLessThan(c.critical);
  });
});

describe('the rules that let the bay be where it is', () => {
  it('goes dark while the commander is not Allied or another faction runs the station, and opens again when both hold', () => {
    const s = withBay();
    go(s, mins(10), { ...dockLead, allied: false });
    expect(s.bay.shut).toMatch(/no longer Allied with Fixture Faction/);
    expect(s.bay.actionsLeft).toBe(0);
    expect(view(s).bay.shut).toBe(s.bay.shut);
    expect(view(s).board.reason).toBe(s.bay.shut);
    go(s, mins(10), { ...dockLead, faction: RIVAL });
    expect(s.bay.shut).toMatch(/no longer runs Fixture Port/);
    go(s, mins(10), dockLead);
    expect(s.bay.shut).toBeNull();
    expect(s.bay.actionsLeft).toBeGreaterThan(0);
    expect(texts(s)).toContain('Bay 42a is open again: the rules that let it be here hold once more.');
  });

  it('is bought only at a port or outpost: never where the dock lists no concourse, nor on a megaship', () => {
    const s = go(run(), onFoot('a'), rivalFoot('b'));
    go(s, { ...dockLead, concourse: false, stationType: 'OnFootSettlement' });
    expect(applyInput(s, { type: 'buyBay' })).toMatch(/port or outpost/);
    expect(view(s).canBuyBay.checks[0]).toEqual({ label: 'Docked at a port or outpost your aligned faction controls', ok: false });
    go(s, { ...dockLead, concourse: true, stationType: 'MegaShip' });
    expect(applyInput(s, { type: 'buyBay' })).toMatch(/port or outpost/);
    go(s, { ...dockLead, concourse: true, stationType: 'Coriolis', systemAddress: HOME, system: 'Fixture System' });
    expect(applyInput(s, { type: 'buyBay' })).toBeNull();
    expect(s.bay).toMatchObject({ systemAddress: String(HOME), system: 'Fixture System', host: null, shut: null });
  });
});

describe('the start, and the simulation\'s buttons', () => {
  let dir;
  let api;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-regard-'));
    api = createLepusApi({ dir, notify: () => {}, now: () => T0 });
  });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  function call(method, url, body) {
    return new Promise((resolve) => {
      const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      req.method = method;
      const res = { status: 0, writeHead(code) { this.status = code; }, end(text) { resolve({ status: this.status, body: JSON.parse(text) }); } };
      if (!api.handle(req, res, new URL(url, 'http://localhost'))) resolve({ status: 0, body: null });
    });
  }

  it('lists each faction\'s ports and outposts and its rivals, and begins only Allied, with a port or outpost', async () => {
    const station = (name, id, type, faction, services) => ({ StationName: name, MarketID: id, StationType: type, StarSystem: 'Fixture System', SystemAddress: HOME, StationFaction: { Name: faction }, StationServices: services });
    api.journal([
      ev(-90, 'LoadGame', { Commander: 'VexMoor', FID: 'F0000001' }),
      ev(-80, 'FSDJump', { StarSystem: 'Fixture System', SystemAddress: HOME, Factions: [{ Name: LEAD, MyReputation: 100, Influence: 0.4 }, { Name: RIVAL, MyReputation: 95, Influence: 0.35 }, { Name: THIRD, MyReputation: 20, Influence: 0.25 }] }),
      ev(-70, 'Docked', station('Fixture Settlement', 3700000102, 'OnFootSettlement', RIVAL, ['dock', 'missions'])),
      ev(-60, 'Undocked', { StationName: 'Fixture Settlement', MarketID: 3700000102 }),
      ev(-50, 'Docked', station(PORT, 3700000101, 'Coriolis', LEAD, ['dock', 'missions', 'socialspace'])),
    ]);
    const { setup } = (await call('GET', '/api/lepus/state?run=real')).body;
    expect(setup.factions.find((f) => f.name === LEAD)).toMatchObject({ allied: true, ports: [{ station: PORT, system: 'Fixture System' }], rivals: [RIVAL, THIRD] });
    expect(setup.factions.find((f) => f.name === RIVAL)).toMatchObject({ allied: true, ports: [], rivals: [LEAD, THIRD] });
    expect(setup.rules).toMatchObject({ onFootMission: 4, onFootRival: 6 });
    const start = async (leadFaction) => (await call('POST', '/api/lepus/real', { type: 'start', leadFaction })).body;
    expect((await start(THIRD)).error).toBe(`You need to be Allied with ${THIRD} to begin: the journal last showed you Cordial.`);
    expect((await start(RIVAL)).error).toBe(`${RIVAL} needs a port or outpost you have docked at that it runs. Dock at one, then begin.`);
    expect((await start(LEAD)).error).toBeUndefined();
  });

  it('a simulation pays 6 for a rival\'s job, names its stand-in rivals, and can make the aligned faction lose ground', async () => {
    const sim = (body) => call('POST', '/api/lepus/sim', body);
    await sim({ type: 'reset', seed: 42, leadFaction: LEAD });
    const first = (await sim({ type: 'onfoot', side: 'rival' })).body.view;
    expect(first.coins).toBe(6);
    expect(first.regard.map((x) => [x.name, x.word])).toEqual([[LEAD, 'unaware'], ['The Rival Syndicate', 'tolerates'], ['The Rival Combine', 'unaware'], ['The Rival League', 'unaware']]);
    expect((await sim({ type: 'lose' })).body.error).toMatch(/once there is a Bay 42a/);
    await sim({ type: 'onfoot', side: 'rival' });
    await sim({ type: 'dock', where: 'lead' });
    expect((await call('POST', '/api/lepus/act', { type: 'buyBay' })).body.ok).toBe(true);
    const lost = (await sim({ type: 'lose' })).body.view;
    expect(lost.bay.exposure.value).toBe(20);   // 2 points x 10, by an aligned faction unaware of the organization
  });
});

describe('carrying a 1.79 save forward', () => {
  it('gives it no regard yet, a simulation\'s bay its one system, and nothing else changed', () => {
    const s = withBay();
    const old = JSON.parse(JSON.stringify(s));
    old.version = 13;
    for (const k of ['regard', 'local', 'orion']) delete old[k];
    for (const k of ['systemAddress', 'system', 'host', 'shut']) delete old.bay[k];
    for (const k of ['rivalMissions', 'hostLosses', 'orionCalls']) delete old.stats[k];
    const j = migrate(old);
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(j).toMatchObject({ regard: {}, local: null, orion: { calls: [] } });
    expect(j.bay).toMatchObject({ systemAddress: 'sim', system: null, host: null, shut: null, station: PORT });
    expect(j.stats).toMatchObject({ rivalMissions: 0, hostLosses: 0, orionCalls: 0, docks: s.stats.docks });
  });
});
