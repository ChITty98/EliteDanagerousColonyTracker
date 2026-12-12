// 1.69.0 — the real run: the same engine, fed by the game's journal instead of the simulation panel, with the
// commander's own work at the bay's station (its people by name, errands, the contact's work). Every journal line
// here is made up: the faction, the port, the people and the account id are fixtures, never the commander's own.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import * as R from '../server/lepus/rules.js';
import { applyInput, newRun, view } from '../server/lepus/engine.js';
import { beginFeed, feed, galaxyTick, mergeTrack, newTrack, standingOf, track } from '../server/lepus/journalFeed.js';
import { createLepusApi } from '../server/lepus/api.js';
import { RUN_FILES } from '../server/lepus/store.js';

const LEAD = 'Fixture Faction';
const OTHER = 'Other Fixture Faction';
const PORT_ID = 3700000101;
const ELSEWHERE_ID = 3700000102;
const PORT = { StationName: 'Fixture Port', MarketID: PORT_ID, StationType: 'Coriolis', StationFaction: { Name: LEAD } };
const ELSEWHERE = { StationName: 'Fixture Depot', MarketID: ELSEWHERE_ID, StationType: 'Outpost', StationFaction: { Name: OTHER } };
const CARRIER = { StationName: 'K8R-M2X', MarketID: 3700000199, StationType: 'FleetCarrier', StationFaction: { Name: 'FleetCarrier' } };
const T0 = Date.parse('2026-01-10T12:00:00Z');
const at = (sec) => new Date(T0 + sec * 1000).toISOString().replace('.000Z', 'Z');
const ev = (sec, event, more = {}) => ({ timestamp: at(sec), event, ...more });
const standings = (rep = 100) => [{ Name: LEAD, MyReputation: rep }, { Name: OTHER, MyReputation: 10 }];
const ME = { Commander: 'VexMoor', FID: 'F0000001', Credits: 987654321 };
const kinds = (out) => out.inputs.map((i) => i.type);

/** A real run begun at second 0, with the journal having the commander where `docked` and `onFoot` say. */
function realRun({ seed = 7, docked = false, onFoot = false, rep = 100 } = {}) {
  const s = newRun({ seed, mode: 'real', leadFaction: LEAD, startedAt: at(0) });
  const facts = newTrack();
  track(facts, ev(-90, 'LoadGame', ME));
  track(facts, ev(-80, 'Location', { Docked: docked, ...(docked ? PORT : {}), Factions: standings(rep) }));
  if (onFoot) track(facts, ev(-70, 'Disembark', { SRV: false, OnPlanet: true }));
  beginFeed(s, facts);
  return s;
}
const act = (s, input) => applyInput(s, input);
const dockAtPort = { type: 'dock', station: 'Fixture Port', marketId: PORT_ID, faction: LEAD, allied: true };
/** Leave, pass some play time, and dock at the port again: a dock that counts once six minutes have gone by. */
function redock(s, minutes = 6) {
  act(s, { type: 'undock' });
  act(s, { type: 'time', seconds: minutes * 60 });
  act(s, dockAtPort);
}
/** A real run with Bay 42a bought at Fixture Port: its three people named, two missions done for the coins. */
function withBay(opts = {}) {
  const s = realRun({ docked: true, onFoot: true, ...opts });
  for (const role of Object.keys(R.STATION_ROLES)) expect(act(s, { type: 'namePerson', role, name: `Fixture ${role}` })).toBeNull();
  expect(act(s, { type: 'nameLeader', faction: LEAD, name: 'Fixture Leader' })).toBeNull(); // 1.81.0: the faction's leader too
  act(s, { type: 'onfoot', missionId: 'before-1', forLead: true });
  act(s, { type: 'onfoot', missionId: 'before-2', side: 'rival', faction: 'Fixture Rival' }); // 1.80.0: 4 + 6 coins
  expect(act(s, { type: 'buyBay' })).toBeNull();
  return s;
}

describe('the journal, read line by line', () => {
  it('counts play time only while a game is loaded, and a quiet stretch for two minutes at most', () => {
    const t = newTrack();
    expect(track(t, ev(0, 'Fileheader')).seconds).toBe(0);
    expect(track(t, ev(30, 'Commander', { FID: ME.FID })).seconds).toBe(0);   // the main menu is not play
    expect(track(t, ev(40, 'LoadGame', ME)).seconds).toBe(0);
    expect(track(t, ev(45, 'ReceiveText')).seconds).toBe(5);
    expect(track(t, ev(75, 'ReceiveText')).seconds).toBe(30);
    expect(track(t, ev(900, 'ReceiveText')).seconds).toBe(R.JOURNAL.quietGapSeconds);
    expect(R.JOURNAL.quietGapSeconds).toBe(120);
    expect(track(t, ev(910, 'Shutdown')).seconds).toBe(10);
    expect(track(t, ev(2000, 'Fileheader')).seconds).toBe(0);
    expect(track(t, ev(2010, 'LoadGame', ME)).seconds).toBe(0);
    expect(track(t, ev(2020, 'Music', { MusicTrack: 'MainMenu' })).seconds).toBe(10);
    expect(track(t, ev(2100, 'Music', { MusicTrack: 'Exploration' })).seconds).toBe(0);
  });

  it('takes a line the game only writes in flight as proof that a game is loaded', () => {
    const t = newTrack();
    track(t, ev(0, 'Docked', PORT));   // the first line it ever saw: no LoadGame before it
    expect(t.inGame).toBe(true);
    expect(track(t, ev(20, 'Undocked', PORT)).seconds).toBe(20);
  });

  it('never reads a line twice: one older than the last read is passed over', () => {
    const t = newTrack();
    track(t, ev(0, 'LoadGame', ME));
    track(t, ev(100, 'Docked', PORT));
    const old = track(t, ev(50, 'Undocked', PORT));
    expect(old).toEqual({ seconds: 0, inputs: [] });
    expect(t.at).toBe(at(100));
    expect(t.docked.station).toBe('Fixture Port');
    // and the same dock handed over a second time is one dock
    expect(track(t, ev(100, 'Docked', PORT)).inputs).toEqual([]);
  });

  it('reads a dock with who runs the station and whether the commander is Allied with their aligned faction', () => {
    const t = newTrack();
    track(t, ev(0, 'LoadGame', ME));
    track(t, ev(5, 'FSDJump', { StarSystem: 'Fixture System', Factions: standings(100) }));
    // 1.80.0: and its type, whether it lists a concourse (a line with no services says neither), and its system
    const where = { stationType: 'Coriolis', concourse: null, systemAddress: null, system: null };
    expect(track(t, ev(60, 'Docked', PORT), { lead: LEAD }).inputs).toEqual([{ type: 'dock', station: 'Fixture Port', marketId: PORT_ID, faction: LEAD, allied: true, ...where }]);
    expect(track(t, ev(120, 'Undocked', PORT), { lead: LEAD }).inputs).toEqual([{ type: 'undock' }]);
    // a fleet carrier's "faction" is not a faction
    expect(track(t, ev(180, 'Docked', CARRIER), { lead: LEAD }).inputs).toEqual([{ type: 'dock', station: 'K8R-M2X', marketId: 3700000199, faction: null, allied: true, ...where, stationType: 'FleetCarrier' }]);
    // riding the carrier through a jump is still being docked on it; jumping in one's own ship is not
    expect(track(t, ev(240, 'CarrierJump', { Docked: true, Factions: standings(60) }), { lead: LEAD }).inputs).toEqual([]);
    expect(t.docked.station).toBe('K8R-M2X');
    expect(track(t, ev(300, 'FSDJump', { Factions: standings(60) }), { lead: LEAD }).inputs).toEqual([{ type: 'undock' }]);
    // the standing is the latest the journal showed: Friendly now, so not Allied
    expect(track(t, ev(360, 'Docked', PORT), { lead: LEAD }).inputs[0]).toMatchObject({ faction: LEAD, allied: false });
  });

  it('treats loading into the game where the journal already had the commander as the same dock', () => {
    const t = newTrack();
    track(t, ev(0, 'LoadGame', ME));
    track(t, ev(10, 'Docked', PORT));
    track(t, ev(20, 'Shutdown'));
    track(t, ev(500, 'LoadGame', ME));
    expect(track(t, ev(510, 'Location', { Docked: true, ...PORT })).inputs).toEqual([]);
    // loading in docked somewhere else is a dock; loading in undocked is having left
    expect(kinds(track(t, ev(520, 'Location', { Docked: true, ...ELSEWHERE })))).toEqual(['dock']);
    expect(kinds(track(t, ev(530, 'Location', { Docked: false })))).toEqual(['undock']);
    expect(kinds(track(t, ev(540, 'Location', { Docked: false })))).toEqual([]);
  });

  it('knows the commander is on foot at the station they are docked at, and nowhere else', () => {
    const t = newTrack();
    track(t, ev(0, 'LoadGame', ME));
    expect(kinds(track(t, ev(5, 'Disembark', { SRV: false, OnPlanet: true })))).toEqual([]); // out on a planet, not at a station
    track(t, ev(8, 'Embark', { SRV: false }));
    track(t, ev(10, 'Docked', PORT));
    expect(kinds(track(t, ev(20, 'Disembark', { SRV: true, OnPlanet: true })))).toEqual([]);   // into a buggy
    // a planetary port's concourse says only "on a planet": the station is the dock's
    expect(track(t, ev(30, 'Disembark', { SRV: false, OnPlanet: true })).inputs).toEqual([{ type: 'foot', on: true }]);
    expect(kinds(track(t, ev(35, 'Disembark', { SRV: false, OnStation: true })))).toEqual([]);  // already out
    // loading back in on foot names no station: the dock stands
    track(t, ev(40, 'Shutdown'));
    track(t, ev(400, 'LoadGame', ME));
    expect(kinds(track(t, ev(410, 'Location', { Docked: false, OnFoot: true })))).toEqual([]);
    expect(t.docked.station).toBe('Fixture Port');
    expect(track(t, ev(420, 'Embark', { SRV: false })).inputs).toEqual([{ type: 'foot', on: false }]);
    // leaving the station ends it too
    track(t, ev(430, 'Disembark', { SRV: false, OnStation: true }));
    expect(kinds(track(t, ev(440, 'Undocked', PORT)))).toEqual(['undock']);
    expect(t.onFoot).toBe(false);
  });

  it('reads on-foot missions, and leaves the ship kind alone', () => {
    const t = newTrack();
    track(t, ev(0, 'LoadGame', ME));
    const read = (sec, event, more) => track(t, ev(sec, event, more), { lead: LEAD }).inputs;
    expect(read(10, 'MissionAccepted', { Name: 'Mission_Courier_Boom', MissionID: 1, Faction: LEAD })).toEqual([]);
    expect(read(20, 'MissionAccepted', { Name: 'Mission_OnFoot_Massacre_003', MissionID: 2, Faction: LEAD })).toEqual([{ type: 'accepted', missionId: '2', faction: LEAD }]);
    expect(read(30, 'MissionAccepted', { Name: 'Mission_OnFoot_AssassinationIllegal_Hard', MissionID: 3, Faction: '' })).toEqual([{ type: 'accepted', missionId: '3', faction: '' }]);
    expect(read(40, 'MissionCompleted', { Name: 'Mission_Courier_Boom_name', MissionID: 1, Faction: LEAD })).toEqual([]);
    expect(read(50, 'MissionCompleted', { Name: 'Mission_OnFoot_Massacre_003_name', MissionID: 2, Faction: LEAD })).toEqual([{ type: 'onfoot', missionId: '2', forLead: true, side: 'aligned', faction: LEAD, against: null }]);
    expect(read(60, 'MissionCompleted', { Name: 'Mission_OnFoot_Collect_name', MissionID: 4, Faction: OTHER })).toEqual([{ type: 'onfoot', missionId: '4', forLead: false, side: 'other', faction: OTHER, against: null }]);
    // a completion that names no faction is read from who it raised the commander's standing with
    const effects = (name) => [{ Faction: name, Effects: [], Influence: [{ Trend: 'UpGood', Influence: '+' }], ReputationTrend: 'UpGood', Reputation: '+' }];
    expect(read(70, 'MissionCompleted', { Name: 'Mission_OnFoot_AssassinationIllegal_Hard_name', MissionID: 3, Faction: '', FactionEffects: effects(LEAD) })[0].forLead).toBe(true);
    expect(read(80, 'MissionCompleted', { Name: 'Mission_OnFoot_Heist_name', MissionID: 5, Faction: '', FactionEffects: effects(OTHER) })[0].forLead).toBe(false);
    expect(read(90, 'MissionFailed', { Name: 'Mission_OnFoot_Massacre_003_name', MissionID: 6 })).toEqual([{ type: 'ended', missionId: '6' }]);
    expect(read(95, 'MissionAbandoned', { Name: 'Mission_OnFoot_Sabotage_Power_007_name', MissionID: 7 })).toEqual([{ type: 'ended', missionId: '7' }]);
    expect(read(99, 'MissionFailed', { Name: 'Mission_Courier_Boom_name', MissionID: 8 })).toEqual([]);
  });

  it('reads what is bought at Pioneer Supplies and what is sold or traded at a bar, with the station it was at', () => {
    const t = newTrack();
    track(t, ev(0, 'LoadGame', ME));
    expect(track(t, ev(10, 'BuyMicroResources', { Name: 'amm_grenade_emp', Category: 'Consumable', Count: 1, Price: 1, MarketID: PORT_ID })).inputs).toEqual([{ type: 'bought', marketId: PORT_ID }]);
    expect(track(t, ev(20, 'SellMicroResources', { TotalCount: 1, Price: 1, MarketID: PORT_ID })).inputs).toEqual([{ type: 'bartered', marketId: PORT_ID }]);
    expect(track(t, ev(30, 'TradeMicroResources', { TotalCount: 1 })).inputs).toEqual([{ type: 'bartered', marketId: null }]);
  });

  it("names a standing in the game's own words", () => {
    expect([100, 90, 89.9, 35, 34, 4, 3.9, 0, -3.9, -4, -34, -35, -100].map(standingOf)).toEqual(
      ['Allied', 'Allied', 'Friendly', 'Friendly', 'Cordial', 'Cordial', 'Neutral', 'Neutral', 'Neutral', 'Unfriendly', 'Unfriendly', 'Hostile', 'Hostile']);
  });

  it('folds two readings together: the later standing, and the later position', () => {
    const live = newTrack();
    track(live, ev(500, 'LoadGame', ME));
    track(live, ev(510, 'Location', { Docked: true, ...ELSEWHERE, Factions: [{ Name: LEAD, MyReputation: 95 }] }));
    const back = newTrack();
    track(back, ev(0, 'LoadGame', ME));
    track(back, ev(10, 'Location', { Docked: true, ...PORT, Factions: standings(100) }));
    mergeTrack(live, back);
    expect(live.docked.station).toBe('Fixture Depot');               // what was read later stands
    expect(live.rep[LEAD.toLowerCase()].rep).toBe(95);
    expect(live.rep[OTHER.toLowerCase()].rep).toBe(10);              // and what only the older reading had is kept
    const empty = newTrack();
    mergeTrack(empty, back);
    expect(empty).toMatchObject({ at: at(10), inGame: true, docked: { station: 'Fixture Port' } });
  });
});

describe('a real run, fed by the journal', () => {
  it('begins where the journal has the commander, at zero', () => {
    const s = realRun({ docked: true, onFoot: true });
    const v = view(s);
    expect(v).toMatchObject({ mode: 'real', coins: 0, salvage: 0, leadFaction: LEAD, bay: null, debug: null, simLoop: null });
    expect(v.dock).toMatchObject({ station: 'Fixture Port', leadControlled: true, away: false, onFoot: true });
    expect(v.real).toMatchObject({ startedAt: at(0), place: 'onFoot', inGame: true, people: { station: 'Fixture Port', canName: true, named: 0, of: 4, leader: { faction: LEAD, name: null } } });
    expect(view(realRun()).real).toMatchObject({ place: 'unknown', people: null });
    // the simulation has no such part
    expect(view(newRun({ seed: 7, mode: 'sim', leadFaction: LEAD })).real).toBeNull();
  });

  it('counts nothing the journal wrote before the run began', () => {
    const s = realRun();
    const r = feed(s, [
      ev(-30, 'Docked', PORT),
      ev(-20, 'MissionCompleted', { Name: 'Mission_OnFoot_Collect_name', MissionID: 11, Faction: LEAD }),
    ]);
    expect(r).toEqual({ notable: false, seconds: 0 });
    expect([s.coins, s.dock, s.clock.playSeconds]).toEqual([0, null, 0]);
  });

  it('plays a haul loop from the lines: play time, a dock, leaving, and a mission for the aligned faction', () => {
    const s = realRun();
    let r = feed(s, [ev(10, 'ReceiveText'), ev(40, 'ReceiveText')]);
    expect(r).toEqual({ notable: false, seconds: 40 });
    expect(s.clock.playSeconds).toBe(40);
    r = feed(s, [ev(100, 'Docked', PORT)]);
    expect(r.notable).toBe(true);
    expect(s.clock.playSeconds).toBe(100);
    expect(s.dock).toMatchObject({ station: 'Fixture Port', leadControlled: true, allied: true, at: 100, away: false });
    feed(s, [ev(160, 'Undocked', PORT)]);
    expect(s.dock.away).toBe(true);
    expect(view(s).real.place).toBe('away');
    expect(view(s).canBuyBay.checks[0].ok).toBe(false);
    const done = ev(200, 'MissionCompleted', { Name: 'Mission_OnFoot_Massacre_MB_name', MissionID: 12, Faction: LEAD });
    feed(s, [done]);
    expect(s.coins).toBe(R.COINS.onFootMission);
    feed(s, [done]);                                    // the same line handed over again: paid once
    expect(s.coins).toBe(R.COINS.onFootMission);
    feed(s, [ev(260, 'MissionCompleted', { Name: 'Mission_OnFoot_Collect_name', MissionID: 13, Faction: OTHER })]);
    expect(s.coins).toBe(R.COINS.onFootMission);
    expect(s.stats.docks).toBe(1);
  });

  it("reads past another commander's session, and leaves this one where they were", () => {
    const s = realRun();
    feed(s, [ev(10, 'Docked', PORT)]);
    expect(s.real.who).toMatch(/^[0-9a-f]{12}$/);
    feed(s, [
      ev(20, 'Shutdown'),
      ev(100, 'Fileheader'),
      ev(110, 'LoadGame', { Commander: 'Fixture Alt', FID: 'F0000002' }),
      ev(120, 'Location', { Docked: false }),
      ev(200, 'Docked', ELSEWHERE),
      ev(300, 'MissionCompleted', { Name: 'Mission_OnFoot_Collect_name', MissionID: 21, Faction: LEAD }),
      ev(400, 'Shutdown'),
    ]);
    expect([s.coins, s.stats.docks, s.dock.station, s.dock.away, s.clock.playSeconds]).toEqual([0, 1, 'Fixture Port', false, 20]);
    // back as the run's own commander, loaded where they were left: no new dock, and play time counts again
    feed(s, [ev(1000, 'Fileheader'), ev(1010, 'LoadGame', ME), ev(1020, 'Location', { Docked: true, ...PORT }), ev(1050, 'ReceiveText')]);
    expect([s.stats.docks, s.clock.playSeconds]).toEqual([1, 60]);
  });

  it("keeps the run's own commander by name, and no account id, credit figure or other commander's name", () => {
    const s = realRun();
    feed(s, [ev(10, 'Commander', { FID: ME.FID, Name: ME.Commander }), ev(20, 'LoadGame', ME), ev(30, 'Docked', PORT)]);
    expect(s.real.name).toBe(ME.Commander);
    expect(view(s).real).toMatchObject({ commander: ME.Commander, otherCommander: false });
    // another commander on the same computer: read past, said to be in the game, and never named
    feed(s, [ev(40, 'Shutdown'), ev(100, 'Fileheader'), ev(110, 'LoadGame', { Commander: 'Fixture Alt', FID: 'F0000002', Credits: 123456789 })]);
    expect(view(s).real).toMatchObject({ commander: ME.Commander, otherCommander: true });
    const saved = JSON.stringify(s);
    for (const secret of [ME.FID, String(ME.Credits), 'Fixture Alt', 'F0000002', '123456789']) expect(saved.includes(secret)).toBe(false);
    feed(s, [ev(200, 'Shutdown')]);
    expect(view(s).real.otherCommander).toBe(false);
    feed(s, [ev(300, 'Fileheader'), ev(310, 'LoadGame', ME)]);
    expect(view(s).real).toMatchObject({ commander: ME.Commander, otherCommander: false });
  });

  it('turns the day at the galaxy tick: once for each tick, and never twice within twelve hours', () => {
    const s = realRun();
    const hour = 3600;
    expect(galaxyTick(s, at(-2 * hour))).toBe(false);          // a tick from before the run began
    expect(s.clock.day).toBe(0);
    expect(galaxyTick(s, at(3 * hour))).toBe(false);           // too soon after the run began
    expect(galaxyTick(s, at(22 * hour))).toBe(true);
    expect(s.clock.day).toBe(1);
    expect(galaxyTick(s, at(22 * hour))).toBe(false);          // the same tick, reported again
    expect(galaxyTick(s, at(20 * hour))).toBe(false);          // an older one
    expect(galaxyTick(s, at(46 * hour))).toBe(true);
    expect(s.clock.day).toBe(2);
    expect(s.real.day).toEqual({ tick: at(46 * hour), turnedAt: at(46 * hour) });
    expect(galaxyTick(s, 'not a time')).toBe(false);
  });

  it("dates its days by the game's calendar, from when the day last turned (1.77.0)", () => {
    const s = realRun();
    expect(galaxyTick(s, at(22 * 3600))).toBe(true);
    expect(s.clock.day).toBe(1);
    expect(view(s).calendar).toEqual({ day0: '2026-01-10' });
  });

  it('turns the day by itself a day after it last turned, when no tick was seen in time', () => {
    const s = realRun();
    const hour = 3600;
    feed(s, [ev(23 * hour, 'ReceiveText')]);
    expect(s.clock.day).toBe(0);
    const r = feed(s, [ev(24 * hour + 5, 'ReceiveText')]);
    expect([s.clock.day, r.notable]).toEqual([1, true]);
    expect(galaxyTick(s, at(25 * hour))).toBe(false);          // the tick that was late: the day has already turned
    expect(s.clock.day).toBe(1);
    feed(s, [ev(40 * hour, 'ReceiveText')]);
    expect(s.clock.day).toBe(1);
    expect(galaxyTick(s, at(47 * hour))).toBe(true);           // the next day's tick, on time
    expect(s.clock.day).toBe(2);
    // a week away is one day turned on coming back, not seven
    feed(s, [ev(47 * hour + 7 * 24 * hour, 'ReceiveText')]);
    expect(s.clock.day).toBe(3);
  });
});

describe("the bay's station: its people, by the names the commander reports", () => {
  it('has no station people in a simulation, and asks nothing about them there', () => {
    const s = newRun({ seed: 7, mode: 'sim', leadFaction: LEAD });
    act(s, { type: 'onfoot', forLead: true });
    act(s, { type: 'onfoot', side: 'rival', faction: 'Fixture Rival' }); // 1.80.0: 4 + 6 coins
    act(s, { type: 'dock', station: 'Fixture Port', faction: LEAD, allied: true });
    expect(act(s, { type: 'namePerson', role: 'bartender', name: 'Fixture Barkeep' })).toMatch(/simulation has no station people/);
    expect(view(s).canBuyBay.checks).toHaveLength(3);
    expect(act(s, { type: 'buyBay' })).toBeNull();
  });

  it('takes a name once the journal has had the commander on foot at that station', () => {
    const s = realRun({ docked: true });
    expect(act(s, { type: 'namePerson', role: 'bartender', name: 'Fixture Barkeep' })).toMatch(/Get out at Fixture Port first/);
    expect(view(s).real.people).toMatchObject({ canName: false, named: 0 });
    act(s, { type: 'foot', on: true });
    expect(act(s, { type: 'namePerson', role: 'cook', name: 'Fixture Cook' })).toMatch(/not one of a station's people/);
    expect(act(s, { type: 'namePerson', role: 'bartender', name: '  ' })).toMatch(/as the game shows it/);
    expect(act(s, { type: 'namePerson', role: 'bartender', name: '12345' })).toMatch(/as the game shows it/);
    expect(act(s, { type: 'namePerson', role: 'bartender', name: `  Fixture \n  Barkeep ${'x'.repeat(80)}` })).toBeNull();
    const first = view(s).real.people.roles.find((x) => x.id === 'bartender').name;
    expect(first.startsWith('Fixture Barkeep x')).toBe(true);
    expect(first.length).toBe(R.PERSON_NAME_MAX);
    // back in the ship, the name can still be put right: the commander was on foot there
    act(s, { type: 'foot', on: false });
    expect(act(s, { type: 'namePerson', role: 'bartender', name: 'Fixture Barkeep' })).toBeNull();
    expect(s.feed[s.feed.length - 1].text).toBe(`The bartender at Fixture Port is Fixture Barkeep now, where it was ${first}.`);
    expect(act(s, { type: 'namePerson', role: 'contact', name: 'Fixture Contact' })).toBeNull();
    expect(s.feed[s.feed.length - 1].text).toBe(`${LEAD}'s contact at Fixture Port is Fixture Contact.`);
    expect(view(s).real.people).toMatchObject({ named: 2, of: 4, forBay: false });   // 1.81.0: the faction's leader is the fourth
    expect(view(s).real.people.roles.map((x) => x.label)).toEqual(['The bartender', 'The Pioneer Supplies trader', `${LEAD}'s contact`]);
  });

  it('asks for an aligned-faction station to name people at, until there is a bay', () => {
    const s = realRun();
    expect(act(s, { type: 'namePerson', role: 'bartender', name: 'Fixture Barkeep' })).toMatch(/Dock at a station your aligned faction controls/);
    act(s, { type: 'dock', station: 'Fixture Depot', marketId: ELSEWHERE_ID, faction: OTHER, allied: true });
    act(s, { type: 'foot', on: true });
    expect(act(s, { type: 'namePerson', role: 'bartender', name: 'Fixture Barkeep' })).toMatch(/Dock at a station your aligned faction controls/);
    expect(view(s).real.people).toBeNull();
  });

  it('will not put Bay 42a at a station whose people are not known', () => {
    const s = realRun({ docked: true, onFoot: true });
    act(s, { type: 'onfoot', missionId: 'a', forLead: true });
    act(s, { type: 'onfoot', missionId: 'b', side: 'rival', faction: 'Fixture Rival' });
    expect(act(s, { type: 'buyBay' })).toBe(`Bay 42a needs its station's people known first. Still to name at Fixture Port: the bartender, the Pioneer Supplies trader, ${LEAD}'s contact and ${LEAD}'s leader.`);
    act(s, { type: 'namePerson', role: 'bartender', name: 'Fixture Barkeep' });
    act(s, { type: 'namePerson', role: 'contact', name: 'Fixture Contact' });
    expect(act(s, { type: 'buyBay' })).toMatch(new RegExp(`Still to name at Fixture Port: the Pioneer Supplies trader and ${LEAD}'s leader\\.$`));
    const checks = view(s).canBuyBay.checks;
    expect(checks).toHaveLength(4);
    expect(checks[3]).toMatchObject({ ok: false });
    expect(checks[3].label).toMatch(/\(2 of 4\)$/);
    act(s, { type: 'namePerson', role: 'trader', name: 'Fixture Trader' });
    expect(act(s, { type: 'buyBay' })).toBe(`Bay 42a needs its station's people known first. Still to name at Fixture Port: ${LEAD}'s leader.`);
    expect(act(s, { type: 'nameLeader', faction: LEAD, name: 'Fixture Leader' })).toBeNull();   // 1.81.0: the faction's leader, from its services screen
    expect(view(s).canBuyBay.ok).toBe(true);
    expect(act(s, { type: 'buyBay' })).toBeNull();
    expect(s.bay.station).toBe('Fixture Port');
    expect(view(s).real.people).toMatchObject({ forBay: true, named: 4, leader: { faction: LEAD, name: 'Fixture Leader' } });
    // the names of another station are not this one's
    const t = realRun({ docked: true, onFoot: true });
    t.real.people = structuredClone(s.real.people);
    act(t, { type: 'onfoot', missionId: 'a', forLead: true });
    act(t, { type: 'onfoot', missionId: 'b', side: 'rival', faction: 'Fixture Rival' });
    act(t, { type: 'dock', station: 'Fixture Second Port', marketId: 3700000103, faction: LEAD, allied: true });
    expect(act(t, { type: 'buyBay' })).toMatch(/Still to name at Fixture Second Port/);
  });

  it('lets nothing be done at the bay once the commander has left it', () => {
    const s = withBay();
    expect(view(s).bay.docked).toBe(true);
    act(s, { type: 'undock' });
    const v = view(s);
    expect(v.bay).toMatchObject({ docked: false, actionOpen: false, actionNote: 'Dock at Bay 42a to act.', canGoDark: false });
    expect(v.board.reason).toBe('Dock at Bay 42a to see the board.');
    expect(act(s, { type: 'goDark' })).toBe('Going dark is ordered at Bay 42a.');
    expect(act(s, { type: 'buyShip', hull: 'sidewinder' })).toBe('Ships are bought while docked at Bay 42a.');
    expect(act(s, { type: 'fitOut' })).toMatch(/while docked there/);
    // getting out counts only while docked
    act(s, { type: 'foot', on: true });
    expect(s.dock.onFoot).toBe(false);
    act(s, dockAtPort);
    expect(view(s).bay.docked).toBe(true);
  });
});

describe('errands: small jobs at the bay\'s station, proved by the journal', () => {
  const proofOf = (kind, marketId = PORT_ID) => ({ type: kind === 'pioneer' ? 'bought' : 'bartered', marketId });
  const otherProof = (kind) => proofOf(kind === 'pioneer' ? 'bartender' : 'pioneer');

  it('brings one up at a dock at the bay that counts, and pays its salvage once the journal shows it done', () => {
    const s = withBay();
    expect(view(s).real).toMatchObject({ errand: null, errandNote: 'The next comes with a dock at Bay 42a.' });
    redock(s);
    const e = view(s).real.errand;
    expect(e).toMatchObject({ kind: s.real.errand.kind, salvage: R.ERRANDS.salvage });
    expect(R.ERRANDS.salvage).toBe(300);
    expect(e.text).not.toMatch(/[{}]/);
    expect(e.ask).toMatch(/Fixture Port\.$/);
    const kind = e.kind;
    act(s, otherProof(kind));                        // not what was asked
    act(s, proofOf(kind, ELSEWHERE_ID));             // the right thing, at another station
    expect([s.salvage, !!s.real.errand]).toEqual([0, true]);
    act(s, { type: 'undock' });                      // it can be done after leaving and coming back
    act(s, proofOf(kind));
    expect([s.salvage, s.real.errand, s.real.errandsDone]).toEqual([300, null, 1]);
    expect(s.ledger[s.ledger.length - 1]).toMatchObject({ cur: 'salvage', delta: 300, why: `Errand: ${R.ERRANDS.kinds[kind].name}` });
    act(s, proofOf(kind));                           // the same line again: nothing more
    expect(s.salvage).toBe(300);
  });

  it('asks one a day at most, and a quick relaunch does not ask at all', () => {
    const s = withBay();
    redock(s, 1);                                    // the first dock after buying counts, whatever the clock says
    expect(s.real.errand).not.toBeNull();
    act(s, proofOf(s.real.errand.kind));
    redock(s);
    expect(view(s).real).toMatchObject({ errand: null, errandNote: 'Nothing more today. The next comes with a dock at Bay 42a after the day turns.' });
    act(s, { type: 'tick' });
    redock(s, 1);                                    // docked again inside the gate: not a dock that counts
    expect(s.real.errand).toBeNull();
    redock(s);
    expect(s.real.errand).not.toBeNull();
  });

  it('can be passed on at no cost, and the next comes after the day turns', () => {
    const s = withBay();
    expect(act(s, { type: 'passErrand' })).toBe('No errand is open.');
    redock(s);
    expect(act(s, { type: 'passErrand' })).toBeNull();
    expect([s.real.errand, s.salvage, s.coins]).toEqual([null, 0, 1]);
    redock(s);
    expect(s.real.errand).toBeNull();
    act(s, { type: 'tick' });
    redock(s);
    expect(s.real.errand).not.toBeNull();
  });

  it('says so while a trade at the bar has never registered in the run', () => {
    const s = withBay();
    redock(s);
    s.real.errand = { kind: 'bartender', reason: 0, salvage: 300, day: s.clock.day };
    expect(view(s).real.errand).toMatchObject({ kind: 'bartender', name: 'A trade at the bar', untried: true });
    expect(view(s).real.errand.text).toMatch(/with Fixture bartender at the bar/);
    // a line that names no market counts when the commander is docked at the bay
    act(s, { type: 'bartered', marketId: null });
    expect([s.salvage, s.real.proved.bartender]).toEqual([300, true]);
    s.real.errand = { kind: 'bartender', reason: 1, salvage: 300, day: s.clock.day };
    expect(view(s).real.errand.untried).toBe(false);
    act(s, { type: 'undock' });
    act(s, { type: 'bartered', marketId: null });    // away from the bay, a line with no market proves nothing
    expect(s.salvage).toBe(300);
    s.real.errand = { kind: 'pioneer', reason: 2, salvage: 300, day: s.clock.day };
    expect(view(s).real.errand).toMatchObject({ untried: false, text: 'Fixture trader at Pioneer Supplies notices who stops coming by. Buy something, and stay a regular.' });
  });

  it('speaks of the station\'s people only by their role until a name is reported', () => {
    const s = withBay();
    s.real.people = {};
    s.real.errand = { kind: 'pioneer', reason: 2, salvage: 300, day: 0 };
    expect(view(s).real.errand.text).toBe('The Pioneer Supplies trader notices who stops coming by. Buy something, and stay a regular.');
    s.real.errand = { kind: 'bartender', reason: 1, salvage: 300, day: 0 };
    expect(view(s).real.errand.text).toBe('The keeper owes the bar a favour that coins cannot settle. Do some business with the bartender and it is square.');
  });

  it('stops while the bay is dark, and goes with a bay that is found', () => {
    const s = withBay();
    act(s, { type: 'goDark' });
    redock(s);
    expect(view(s).real).toMatchObject({ errand: null, errandNote: 'Bay 42a is dark: no errands until it reopens.' });
    const t = withBay();
    redock(t);
    expect(t.real.errand).not.toBeNull();
    t.bay.exposure = R.EXPOSURE.max - 1;
    t.agents.push({ id: 'a1', name: 'Fixture Agent', status: 'held', mood: 0, heat: 0, reserve: false });
    const before = R.EXPOSURE.talkChance;
    R.EXPOSURE.talkChance = 1;
    try { act(t, { type: 'tick' }); } finally { R.EXPOSURE.talkChance = before; }
    expect(t.bay).toBeNull();
    expect([t.real.errand, t.real.contact]).toEqual([null, null]);
    expect(view(t).real).toMatchObject({ errand: null, errandNote: 'Errands come with Bay 42a.', contactNote: "The contact's work comes with Bay 42a." });
  });
});

describe("the contact's work: an on-foot job for the aligned faction, taken at the bay's station", () => {
  const saved = { chance: R.CONTACT_WORK.chance, prizes: R.CONTACT_WORK.prizes };
  beforeEach(() => { R.CONTACT_WORK.chance = 1; R.CONTACT_WORK.prizes = [['coins', 1]]; });
  afterEach(() => { Object.assign(R.CONTACT_WORK, saved); });
  const take = (s, id, faction = LEAD) => act(s, { type: 'accepted', missionId: id, faction });
  const finish = (s, id, forLead = true) => act(s, { type: 'onfoot', missionId: id, forLead });

  it('comes up by chance at a dock at the bay that counts, with what it pays', () => {
    const s = withBay();
    R.CONTACT_WORK.chance = 0;
    redock(s);
    expect(view(s).real).toMatchObject({ contact: null, contactNote: 'Now and then, with a dock at Bay 42a.' });
    R.CONTACT_WORK.chance = 1;
    redock(s, 1);                                   // inside the gate: no roll
    expect(s.real.contact).toBeNull();
    redock(s);
    const c = view(s).real.contact;
    expect(c).toMatchObject({ prize: `${R.CONTACT_WORK.coins} coins more`, daysLeft: R.CONTACT_WORK.standsDays, taken: 0 });
    expect(c.text).toMatch(/^Fixture contact, Fixture Faction's contact at Fixture Port /);
    expect(c.text).not.toMatch(/[{}]/);
    expect(s.feed.some((f) => f.text === `Fixture contact, ${LEAD}'s contact at Fixture Port has work for you. On top of the mission's own coins it pays 3 coins more.`)).toBe(true);
  });

  it('pays the prize on top of the mission\'s own coins when the job is taken at the bay and completed', () => {
    const s = withBay();
    redock(s);
    const coins = s.coins;
    take(s, '31');
    expect(view(s).real.contact.taken).toBe(1);
    act(s, { type: 'undock' });
    finish(s, '31');
    expect(s.coins).toBe(coins + R.COINS.onFootMission + R.CONTACT_WORK.coins);
    expect([s.real.contact, s.real.contactJobsDone, s.real.contactRestUntil]).toEqual([null, 1, s.clock.day + R.CONTACT_WORK.restDays]);
    expect(s.ledger[s.ledger.length - 1]).toMatchObject({ cur: 'coins', delta: R.CONTACT_WORK.coins, why: "The contact's work" });
    // and then the contact rests: nothing comes up until the rest is over
    redock(s);
    expect(view(s).real).toMatchObject({ contact: null, contactNote: `Nothing from Fixture contact, ${LEAD}'s contact for now.` });
    for (let i = 0; i < R.CONTACT_WORK.restDays; i++) act(s, { type: 'tick' });
    redock(s);
    expect(s.real.contact).not.toBeNull();
  });

  it('counts only a job for the aligned faction, taken while docked at the bay', () => {
    const s = withBay();
    redock(s);
    const coins = s.coins;
    take(s, '41', OTHER);                           // another faction's job, at the bay
    act(s, { type: 'undock' });
    take(s, '42');                                  // the aligned faction's job, taken somewhere else
    expect(view(s).real.contact.taken).toBe(0);
    finish(s, '42');
    finish(s, '41', false);
    expect(s.coins).toBe(coins + R.COINS.onFootMission);     // the mission's own coins, and no prize
    expect(s.real.contact).not.toBeNull();
  });

  it('holds a job that names no faction until its completion says who it was for', () => {
    const s = withBay();
    redock(s);
    const coins = s.coins;
    take(s, '51', '');
    take(s, '52', '');
    expect(view(s).real.contact.taken).toBe(2);
    expect(s.feed[s.feed.length - 1].text).toBe(`You have taken a mission at Fixture Port that names no faction yet. If it turns out to be for ${LEAD}, it counts.`);
    finish(s, '51', false);                         // it was for someone else
    expect([s.coins, view(s).real.contact.taken]).toEqual([coins, 1]);
    finish(s, '52', true);
    expect([s.coins, s.real.contact]).toEqual([coins + R.COINS.onFootMission + R.CONTACT_WORK.coins, null]);
  });

  it('stands while a job that fell through is tried again, lapses when nobody takes it up, and can be passed on', () => {
    const s = withBay();
    redock(s);
    take(s, '61');
    act(s, { type: 'ended', missionId: '61' });
    expect(view(s).real.contact.taken).toBe(0);
    expect(s.feed[s.feed.length - 1].text).toBe(`That mission for Fixture contact, ${LEAD}'s contact fell through. Their offer stands.`);
    take(s, '62');
    for (let i = 0; i < R.CONTACT_WORK.standsDays + 2; i++) act(s, { type: 'tick' });
    expect(s.real.contact).not.toBeNull();           // a job is in hand: the contact waits for it
    act(s, { type: 'ended', missionId: '62' });
    act(s, { type: 'tick' });
    expect(s.real.contact).toBeNull();
    expect(s.feed[s.feed.length - 1].text).toBe(`Fixture contact, ${LEAD}'s contact has stopped waiting: that work went to someone else.`);
    expect(act(s, { type: 'passContact' })).toBe('The contact has no work on offer.');
    s.real.contactRestUntil = 0;
    redock(s);
    expect(act(s, { type: 'passContact' })).toBeNull();
    expect([s.real.contact, s.real.contactRestUntil]).toEqual([null, s.clock.day + R.CONTACT_WORK.restDays]);
  });

  it('can pay a hull, its title clean, or its price in coins when the hangar has no berth for it', () => {
    R.CONTACT_WORK.prizes = [['hull', 1]];
    const s = withBay();
    redock(s);
    const prize = s.real.contact.prize;
    expect(prize.kind).toBe('hull');
    expect(R.HULLS[prize.hull].tier).toBe(0);        // with no Runner, the hangar takes the entry tier only
    expect(view(s).real.contact.prize).toMatch(/ for the hangar, its title clean$/);
    take(s, '71');
    finish(s, '71');
    expect(s.ships).toHaveLength(1);
    expect(s.ships[0]).toMatchObject({ hull: prize.hull, status: 'ready', condition: 100 });
    // the hangar fills between the offer and the job being done
    const t = withBay();
    redock(t);
    take(t, '72');
    for (let i = 0; i < R.SHIPS.bayBerths; i++) t.ships.push({ id: `x${i}`, name: `Fixture Ship ${i}`, hull: 'sidewinder', status: 'ready', condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {} });
    const coins = t.coins;
    finish(t, '72');
    expect(t.ships).toHaveLength(R.SHIPS.bayBerths);
    expect(t.coins).toBe(coins + R.COINS.onFootMission + R.COINS.hull[0]);
  });

  it('can pay a level on one of the bay\'s tracks', () => {
    R.CONTACT_WORK.prizes = [['level', 1]];
    const s = withBay();
    redock(s);
    const track = s.real.contact.prize.track;
    expect(track).not.toBe('maintenance');           // it needs a Runner first, so it is not on offer
    expect(view(s).real.contact.prize).toBe(`The next level of ${R.TRACKS[track].name}`);
    take(s, '81');
    const coins = s.coins;
    finish(s, '81');
    expect(s.bay.levels[track]).toBe(1);
    expect(s.coins).toBe(coins + R.COINS.onFootMission);
    expect(s.stats.levelsBought).toBe(0);
    // a track that reached its top in the meantime is paid in coins
    const t = withBay();
    redock(t);
    take(t, '82');
    t.bay.levels[t.real.contact.prize.track] = R.COINS.level.length;
    const before = t.coins;
    finish(t, '82');
    expect(t.coins).toBe(before + R.COINS.onFootMission + R.CONTACT_WORK.coins);
  });

  it('draws only the prizes that can be given: no hull with the hangar full, no level with every track at its top', () => {
    R.CONTACT_WORK.prizes = [['coins', 0.0001], ['hull', 1000], ['level', 1000]];
    const s = withBay();
    for (const id of R.TRACK_IDS) s.bay.levels[id] = R.COINS.level.length;
    const berths = R.SHIPS.bayBerths + 2 * R.SHIPS.runnerBerths;   // the ships track at its top: the bay's pad and two Runners
    for (let i = 0; i < berths; i++) s.ships.push({ id: `x${i}`, name: `Fixture Ship ${i}`, hull: 'sidewinder', status: 'ready', condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {} });
    redock(s);
    expect(s.real.contact.prize).toEqual({ kind: 'coins', coins: R.CONTACT_WORK.coins });
  });
});

describe('the request handler, with your run beside the simulation', () => {
  let dir;
  let pings;
  let clock;
  let api;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-real-'));
    pings = 0;
    clock = T0;
    api = createLepusApi({ dir, notify: () => { pings += 1; }, now: () => clock });
  });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  function call(method, url, body) {
    return new Promise((resolve) => {
      const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      req.method = method;
      const res = {
        status: 0,
        writeHead(s) { this.status = s; },
        end(text) { resolve({ handled: true, status: this.status, body: JSON.parse(text) }); },
      };
      if (!api.handle(req, res, new URL(url, 'http://localhost'))) resolve({ handled: false, status: 0, body: null });
    });
  }
  const state = (run) => call('GET', `/api/lepus/state?run=${run}`);
  const realFile = () => path.join(dir, RUN_FILES.real);
  const onDisk = () => JSON.parse(fs.readFileSync(realFile(), 'utf8'));
  /** The journal up to the moment the run begins: loaded, docked at the port, Allied with the fixture faction. */
  const before = () => api.journal([ev(-90, 'LoadGame', ME), ev(-80, 'Location', { Docked: true, ...PORT, Factions: standings(100) })]);
  const begin = async () => { before(); return call('POST', '/api/lepus/real', { type: 'start', leadFaction: LEAD }); };

  it('serves the simulation until a run has begun, and says what beginning one needs', async () => {
    const auto = await state('auto');
    expect(auto.body).toMatchObject({ ok: true, run: 'sim', hasReal: false, view: { mode: 'sim' } });
    const none = await state('real');
    expect(none.body).toMatchObject({ ok: true, run: 'real', hasReal: false, view: null, setup: { factions: [], heardAt: null, docked: null } });
    before();
    api.journal([ev(-70, 'FSDJump', { Factions: [{ Name: 'Recent Fixture Faction', MyReputation: 95 }, { Name: 'Friendly Fixture Faction', MyReputation: 50 }] }), ev(-60, 'Docked', PORT)]);
    const ready = await state('real');
    expect(ready.body.setup).toMatchObject({ heardAt: at(-60), inGame: true, docked: { station: 'Fixture Port', faction: LEAD } });
    // Allied first, the most recently seen first among them; then the rest
    expect(ready.body.setup.factions).toEqual([
      { name: 'Recent Fixture Faction', standing: 'Allied', allied: true, ports: [], rivals: [] },
      { name: LEAD, standing: 'Allied', allied: true, ports: [{ station: 'Fixture Port', system: null }], rivals: [] },
      { name: 'Friendly Fixture Faction', standing: 'Friendly', allied: false, ports: [], rivals: [] },
      { name: OTHER, standing: 'Cordial', allied: false, ports: [], rivals: [] },
    ]);
    expect(fs.readdirSync(dir)).toEqual([]);           // looking, and the journal going by, write nothing
    expect((await call('POST', '/api/lepus/act?run=real', { type: 'buyBay' })).body).toMatchObject({ ok: false, error: 'Your run has not begun.' });
  });

  it('begins a run with an aligned faction from the list, where the journal has the commander', async () => {
    before();
    const typo = await call('POST', '/api/lepus/real', { type: 'start', leadFaction: 'Fixture Faction Typo' });
    expect(typo.status).toBe(400);
    expect(typo.body).toMatchObject({ ok: false, hasReal: false, view: null });
    expect(typo.body.error).toMatch(/from the list/);
    const r = await call('POST', '/api/lepus/real', { type: 'start', leadFaction: LEAD.toUpperCase() });
    expect(r.body).toMatchObject({ ok: true, run: 'real', hasReal: true, view: { mode: 'real', leadFaction: LEAD, coins: 0, dock: { station: 'Fixture Port', leadControlled: true, away: false }, real: { startedAt: at(0), place: 'docked' } } });
    expect(onDisk()).toMatchObject({ mode: 'real', version: R.SAVE_VERSION, leadFaction: LEAD, real: { startedAt: at(0) } });
    expect(fs.existsSync(path.join(dir, RUN_FILES.sim))).toBe(false);
    expect((await state('auto')).body).toMatchObject({ run: 'real', hasReal: true, view: { mode: 'real' } });
    expect((await state('sim')).body).toMatchObject({ run: 'sim', hasReal: true, view: { mode: 'sim' } });
    expect((await call('GET', '/api/lepus/state')).body.view.mode).toBe('sim');   // with no run named it is the simulation, as it always was
    expect((await call('POST', '/api/lepus/real', { type: 'start', leadFaction: LEAD })).body.error).toBe('Your run has already begun.');
    // a new door on the same folder finds the run again
    const again = createLepusApi({ dir, now: () => clock });
    expect(again.peek('real')).toMatchObject({ mode: 'real', leadFaction: LEAD });
  });

  it('feeds the run from the journal: what matters is saved at once, the clock alone a little later', async () => {
    await begin();
    pings = 0;
    api.journal([ev(30, 'ReceiveText')]);
    expect(api.peek('real').clock.playSeconds).toBe(30);
    expect(onDisk().clock.playSeconds).toBe(0);       // not written yet
    expect(pings).toBe(0);                            // and not worth a refresh so soon after the last one
    clock = T0 + 20000;
    api.journal([ev(50, 'ReceiveText')]);
    expect(pings).toBe(1);                            // the page's countdowns move a few times a minute
    api.flush();
    expect(onDisk().clock.playSeconds).toBe(50);
    api.journal([ev(60, 'Undocked', PORT)]);
    expect(onDisk().dock.away).toBe(true);            // a notable change is on disk before the call returns
    expect(pings).toBe(2);
    api.journal([ev(70, 'MissionCompleted', { Name: 'Mission_OnFoot_Massacre_MB_name', MissionID: 91, Faction: LEAD })]);
    expect(onDisk().coins).toBe(R.COINS.onFootMission);
    // the simulation never hears the journal
    expect((await state('sim')).body.view).toMatchObject({ coins: 0, clock: { playSeconds: 0 } });
    api.journal([]);
    api.journal(null);
    api.journal([{ event: 'Docked' }, null, 'not a line']);
    expect(api.peek('real').stats.docks).toBe(1);
  });

  it('takes the commander\'s actions for your run, and nothing only the journal may say', async () => {
    await begin();
    const forged = await call('POST', '/api/lepus/act?run=real', { type: 'onfoot', missionId: 'x', forLead: true });
    expect(forged.status).toBe(400);
    expect(forged.body).toMatchObject({ ok: false, error: 'Unknown action.', view: { coins: 0 } });
    for (const type of ['dock', 'undock', 'foot', 'time', 'tick', 'accepted', 'ended', 'bought', 'bartered']) {
      expect((await call('POST', '/api/lepus/act?run=real', { type })).body.error).toBe('Unknown action.');
    }
    expect((await call('POST', '/api/lepus/sim?run=real', { type: 'onfoot' })).body).toMatchObject({ ok: false, error: 'The simulation panel plays the simulation only.', view: { coins: 0 } });
    const early = await call('POST', '/api/lepus/act?run=real', { type: 'namePerson', role: 'bartender', name: 'Fixture Barkeep' });
    expect(early.body.error).toMatch(/Get out at Fixture Port first/);
    api.journal([ev(10, 'Disembark', { SRV: false, OnStation: true, ...PORT })]);
    const named = await call('POST', '/api/lepus/act?run=real', { type: 'namePerson', role: 'bartender', name: 'Fixture Barkeep' });
    expect(named.body).toMatchObject({ ok: true, run: 'real', view: { real: { place: 'onFoot', people: { named: 1 } } } });
    expect(onDisk().real.people[`m${PORT_ID}`].bartender.name).toBe('Fixture Barkeep');
    // the dice stay out of sight in your run, whatever is asked for
    const peek = await call('GET', '/api/lepus/state?run=real&debug=1');
    expect(peek.body.view.debug).toBeNull();
    expect(peek.body.view.agents).toEqual([]);
    const read = await call('POST', '/api/lepus/preview?run=real&debug=1', { offer: 0, assignments: [], riskiest: null });
    expect(read.body.preview).toMatchObject({ ok: false, odds: null, phases: null });
  });

  it('turns the day when the host reports the galaxy tick', async () => {
    await begin();
    expect(api.tick(at(-3600))).toBe(false);
    expect(api.tick(at(20 * 3600))).toBe(true);
    expect(onDisk().clock.day).toBe(1);
    expect(api.tick(at(20 * 3600))).toBe(false);
    const quiet = createLepusApi({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-real-none-')), now: () => clock });
    expect(quiet.tick(at(20 * 3600))).toBe(false);    // no run: nothing to turn
  });

  it('reads the newest journals back at start-up for where things stand, and counts nothing in them', async () => {
    const jdir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-journals-'));
    const write = (name, lines) => { const p = path.join(jdir, name); fs.writeFileSync(p, lines.map((l) => JSON.stringify(l)).join('\n') + '\n'); return p; };
    const paths = [
      write('Journal.2026-01-09T100000.01.log', [ev(-9000, 'Fileheader'), ev(-8990, 'LoadGame', ME), ev(-8980, 'Location', { Docked: false, Factions: [{ Name: 'Old Fixture Faction', MyReputation: 92 }] }), ev(-8000, 'Shutdown')]),
      write('Journal.2026-01-10T110000.01.log', [
        ev(-900, 'Fileheader'), ev(-890, 'LoadGame', ME), ev(-880, 'Location', { Docked: true, ...PORT, Factions: standings(100) }),
        ev(-800, 'MissionCompleted', { Name: 'Mission_OnFoot_Collect_name', MissionID: 95, Faction: LEAD }),
        'this line is not JSON',
      ].map((l) => l)),
    ];
    fs.writeFileSync(paths[1], fs.readFileSync(paths[1], 'utf8').replace('"this line is not JSON"', 'this line is not JSON'));
    const info = api.prime([...paths, path.join(jdir, 'missing.log'), 42]);
    expect(info).toMatchObject({ files: 3, factions: 3, docked: true });
    const s = (await state('real')).body.setup;
    expect(s.factions.map((f) => f.name)).toEqual([LEAD, 'Old Fixture Faction', OTHER]);
    expect(s).toMatchObject({ inGame: true, docked: { station: 'Fixture Port' } });
    const r = await call('POST', '/api/lepus/real', { type: 'start', leadFaction: LEAD });
    expect(r.body.view).toMatchObject({ coins: 0, dock: { station: 'Fixture Port' } });   // the mission in the old lines is not paid
    // read back again with the run going: the run is not touched
    const stamp = fs.statSync(realFile()).mtimeMs;
    api.prime(paths);
    expect(fs.statSync(realFile()).mtimeMs).toBe(stamp);
    expect(api.peek('real')).toMatchObject({ coins: 0, stats: { docks: 1 }, real: { name: ME.Commander } });
    // a run begun before names were read takes its commander's from these lines, the same commander's only
    const saved = JSON.parse(fs.readFileSync(realFile(), 'utf8'));
    delete saved.real.name;
    fs.writeFileSync(realFile(), JSON.stringify(saved));
    const later = createLepusApi({ dir: path.dirname(realFile()), now: () => clock });
    later.prime(paths);
    expect(later.peek('real').real.name).toBe(ME.Commander);
    const other = JSON.parse(fs.readFileSync(realFile(), 'utf8'));
    Object.assign(other.real, { name: null, who: 'not-this-one' });
    fs.writeFileSync(realFile(), JSON.stringify(other));
    const stranger = createLepusApi({ dir: path.dirname(realFile()), now: () => clock });
    stranger.prime(paths);
    expect(stranger.peek('real').real.name).toBeNull();
    fs.rmSync(jdir, { recursive: true, force: true });
  });

  it('puts a run aside only when told twice, and keeps a copy of it', async () => {
    await begin();
    api.journal([ev(30, 'ReceiveText')]);             // play time still waiting to be written
    const unsure = await call('POST', '/api/lepus/real', { type: 'abandon' });
    expect(unsure.status).toBe(400);
    expect(unsure.body).toMatchObject({ ok: false, hasReal: true });
    const gone = await call('POST', '/api/lepus/real', { type: 'abandon', sure: true });
    expect(gone.body).toMatchObject({ ok: true, hasReal: false, view: null, setup: { docked: { station: 'Fixture Port' } } });
    expect(fs.existsSync(realFile())).toBe(false);
    const copy = JSON.parse(fs.readFileSync(path.join(dir, 'dark-lepus.abandoned-backup.json'), 'utf8'));
    expect(copy).toMatchObject({ mode: 'real', leadFaction: LEAD, clock: { playSeconds: 30 } });
    expect((await state('auto')).body.run).toBe('sim');
    expect((await call('POST', '/api/lepus/real', { type: 'abandon', sure: true })).body.error).toBe('There is no run to put aside.');
    // a second run, put aside in turn, does not write over the first copy
    await call('POST', '/api/lepus/real', { type: 'start', leadFaction: LEAD });
    await call('POST', '/api/lepus/real', { type: 'abandon', sure: true });
    expect(fs.readdirSync(dir).sort()).toEqual(['dark-lepus.abandoned-backup-2.json', 'dark-lepus.abandoned-backup.json']);
    expect((await call('POST', '/api/lepus/real', { type: 'nonsense' })).body.error).toBe('Unknown request for your run.');
  });
});
