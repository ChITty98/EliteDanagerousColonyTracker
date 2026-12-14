// On-foot work (server/journal/onFoot.js): the pickup list and the log of every time on the ground.
// The events below follow the shape of a real on-foot massacre from the journal, with every name replaced.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createOnFootLog, pickupList, suggestTargets, wornFrom, weaponMaker, countsFrom, whereShort, visitSummary, totalsOf, foundIndex, marksFor,
  initOnFoot, ingestOnFootBatch, tickOnFoot, setOnFootTarget, onFootSnapshot, onFootVisit, rebuildOnFoot, refreshHoldings, _setOnFootForTest,
} from '../server/journal/onFoot.js';

const T = (hms) => `2026-11-17T${hms}Z`;
const BODY = 'Fixture System 2 f';
const ORDER = 'Fixture Order'; const RING = 'Fixture Ring';
const loadout = (at) => ({
  timestamp: T(at), event: 'SuitLoadout', SuitName: 'utilitysuit_class3', SuitName_Localised: '$UtilitySuit_Class1_Name;', Modules: [
    { SlotName: 'PrimaryWeapon1', ModuleName: 'wpn_m_assaultrifle_kinetic_fauto', ModuleName_Localised: 'Karma AR-50', Class: 1 },
    { SlotName: 'SecondaryWeapon', ModuleName: 'wpn_s_pistol_kinetic_sauto', ModuleName_Localised: 'Karma P-15', Class: 3 },
  ],
});
const bounty = (at, type, payer) => ({ timestamp: T(at), event: 'Bounty', Target: type.toLowerCase(), Target_Localised: type, VictimFaction: RING, Rewards: [{ Faction: payer, Reward: 1 }], TotalReward: 1 });
const collect = (at, name, label, type, stolen = false) => [
  { timestamp: T(at), event: 'CollectItems', Name: name, Name_Localised: label, Type: type, OwnerID: 0, Count: 1, Stolen: stolen },
  { timestamp: T(at), event: 'BackpackChange', Added: [{ Name: name, Name_Localised: label, OwnerID: 0, Count: 1, Type: type }] },
];

/** The massacre: accepted at a port, flown to a settlement, ten faction members killed (five with a bounty), handed in. */
const MASSACRE = [
  { timestamp: T('04:37:10'), event: 'Docked', StationName: 'Fixture Port', StationType: 'CraterPort', StationFaction: { Name: ORDER } },
  { timestamp: T('04:37:56'), event: 'Disembark', SRV: false, Taxi: false, StarSystem: 'Fixture System', Body: 'Fixture System 2 a', OnStation: false, OnPlanet: true },
  loadout('04:38:00'),
  { timestamp: T('04:41:54'), event: 'MissionAccepted', Faction: ORDER, Name: 'Mission_OnFoot_Massacre_MB', LocalisedName: 'Exterminate Fixture Ring members', TargetFaction: RING, KillCount: 10, MissionID: 7001 },
  { timestamp: T('04:42:34'), event: 'Embark', SRV: false, Taxi: false, StarSystem: 'Fixture System', Body: 'Fixture System 2 a' },
  { timestamp: T('04:46:53'), event: 'Undocked', StationName: 'Fixture Port' },
  { timestamp: T('04:53:56'), event: 'ApproachSettlement', Name: 'Fixture Forge', StationFaction: { Name: RING }, StationGovernment_Localised: 'Anarchy', StationEconomies: [{ Name_Localised: 'Industrial' }], BodyName: BODY, Latitude: 59.969, Longitude: -29.128 },
  { timestamp: T('04:55:24'), event: 'Touchdown', PlayerControlled: true, Body: BODY, Latitude: 59.9733, Longitude: -29.1359, NearestDestination: 'Fixture Forge' },
  { timestamp: T('04:55:29'), event: 'Disembark', SRV: false, Taxi: false, StarSystem: 'Fixture System', Body: BODY, OnStation: false, OnPlanet: true },
  loadout('04:55:35'),
  { timestamp: T('04:56:35'), event: 'BackpackChange', Removed: [{ Name: 'amm_grenade_frag', Name_Localised: 'Frag Grenade', Count: 1, Type: 'Consumable' }] },
  { timestamp: T('04:58:01'), event: 'UnderAttack', Target: 'You' },
  { timestamp: T('04:58:59'), event: 'UseConsumable', Name: 'healthpack', Name_Localised: 'Medkit', Type: 'Consumable' },
  { timestamp: T('04:58:59'), event: 'BackpackChange', Removed: [{ Name: 'healthpack', Name_Localised: 'Medkit', Count: 1, Type: 'Consumable' }] },
  bounty('04:59:19', 'Scout', 'Fixture League'), bounty('05:00:17', 'Striker', 'Fixture Legion'), bounty('05:05:54', 'Commando', ORDER),
  ...collect('05:09:01', 'encryptedmemorychip', 'Encrypted Memory Chip', 'Component', true),
  { timestamp: T('05:10:03'), event: 'BackpackChange', Added: [{ Name: 'networkaccesshistory', Name_Localised: 'Network Access History', Count: 1, Type: 'Data' }] },
  { timestamp: T('05:10:03'), event: 'BackpackChange', Added: [{ Name: 'manufacturinginstructions', Name_Localised: 'Manufacturing Instructions', Count: 1, Type: 'Data' }] },
  bounty('05:11:13', 'Commando', 'Fixture League'), bounty('05:11:23', 'Scout', 'Fixture Legion'),
  { timestamp: T('05:15:21'), event: 'MissionRedirected', MissionID: 7001, Name: 'Mission_OnFoot_Massacre_MB', NewDestinationStation: 'Fixture Port' },
  bounty('05:15:25', 'Technician', 'Fixture Legion'),
  // picked up and used in the same second: no backpack line is written for it
  { timestamp: T('05:16:06'), event: 'CollectItems', Name: 'healthpack', Name_Localised: 'Medkit', Type: 'Consumable', Count: 1, Stolen: false },
  { timestamp: T('05:16:06'), event: 'UseConsumable', Name: 'healthpack', Name_Localised: 'Medkit', Type: 'Consumable' },
  bounty('05:25:24', 'Technician', ORDER), bounty('05:27:20', 'Technician', 'Fixture Legion'),
  { timestamp: T('05:30:19'), event: 'Embark', SRV: false, Taxi: false, StarSystem: 'Fixture System', Body: BODY },
  { timestamp: T('05:30:31'), event: 'Liftoff', PlayerControlled: true, Body: BODY },
  { timestamp: T('05:37:10'), event: 'Docked', StationName: 'Fixture Port', StationType: 'CraterPort', StationFaction: { Name: ORDER } },
  { timestamp: T('05:37:33'), event: 'MissionCompleted', Faction: ORDER, Name: 'Mission_OnFoot_Massacre_MB_name', MissionID: 7001, KillCount: 10, MaterialsReward: [{ Name: 'SuitSchematic', Name_Localised: 'Suit Schematic', Category: 'Item', Count: 10 }] },
];
const played = (events = MASSACRE, live = false) => { const log = createOnFootLog(); for (const e of events) log.feed(e, live); return log; };

describe('the pickup list', () => {
  const held = { locker: { suitschematic: 10, manufacturinginstructions: 1, carbonfibreplating: 5, graphene: 20 }, backpack: {} };
  it('is what the target needs less what is in the locker and the backpack', () => {
    const l = pickupList('maverick_suit_grade_3_4', held);
    expect(l.target).toMatchObject({ id: 'maverick_suit_grade_3_4', label: 'Maverick Suit, grade 3 to 4', group: 'suit' });
    expect(Object.fromEntries(l.rows.map((r) => [r.label, [r.need, r.have, r.missing]]))).toEqual({
      'Suit Schematic': [4, 10, 0], 'Health Monitor': [4, 0, 4], 'Manufacturing Instructions': [4, 1, 3], 'Carbon Fibre Plating': [9, 5, 4], Graphene: [9, 20, 0],
    });
    expect(l.covered).toBe(false);
    expect(l.missingKinds).toBe(3);
  });
  it('counts what is in the backpack too, and says how much of it is there', () => {
    const l = pickupList('maverick_suit_grade_3_4', { locker: held.locker, backpack: { healthmonitor: 3, manufacturinginstructions: 3 } });
    expect(l.rows.find((r) => r.name === 'healthmonitor')).toMatchObject({ have: 3, inPack: 3, missing: 1 });
    expect(l.rows.find((r) => r.name === 'manufacturinginstructions')).toMatchObject({ have: 4, inPack: 3, missing: 0 });
  });
  it('is covered once nothing is missing, and null for a target that does not exist', () => {
    expect(pickupList('maverick_suit_grade_3_4', { locker: { ...held.locker, healthmonitor: 4, manufacturinginstructions: 9, carbonfibreplating: 9 }, backpack: {} }).covered).toBe(true);
    expect(pickupList('no_such_thing', held)).toBeNull();
  });
  it('says where each item turns up, by the codes on the buildings', () => {
    const rows = Object.fromEntries(pickupList('maverick_suit_grade_3_4', held).rows.map((r) => [r.name, r]));
    expect(rows.healthmonitor.where.lockers).toEqual(['CMD', 'HAB', 'MED']);
    expect(rows.healthmonitor.where.other).toEqual(['a mission reward']);
    expect(rows.manufacturinginstructions.where.ports).toEqual(['CMD', 'IND', 'LAB']);
    expect(whereShort('healthmonitor')).toBe('lockers CMD HAB MED');
    expect(whereShort('manufacturinginstructions')).toBe('data ports CMD IND LAB');
    expect(whereShort('push')).toBe('skimmers · abandoned SRVs');
    expect(whereShort('nothing_by_that_name')).toBe('');
  });
  it('adds up a locker file by name and leaves a mission\'s items out', () => {
    expect(countsFrom({
      Items: [{ Name: 'SuitSchematic', Count: 4 }, { Name: 'suitschematic', Count: 6 }, { Name: 'largecapacitypowerregulator', Count: 2, MissionID: 99 }],
      Components: [{ Name: 'graphene', Count: 20 }], Consumables: [{ Name: 'healthpack', Count: 3 }], Data: [],
    })).toEqual({ suitschematic: 10, graphene: 20, healthpack: 3 });
    expect(countsFrom(null)).toEqual({});
  });
});

describe('what is worn', () => {
  it('reads the suit, its grade and each weapon with its maker and grade', () => {
    const w = wornFrom(loadout('04:38:00'));
    expect(w.suit).toEqual({ key: 'utilitysuit', grade: 3, label: 'Maverick Suit' });
    expect(w.weapons.map((x) => [x.label, x.grade, x.maker])).toEqual([['Karma AR-50', 1, 'karma'], ['Karma P-15', 3, 'karma']]);
  });
  it('knows the three makers, by the game\'s name or by the module', () => {
    expect(weaponMaker('wpn_m_assaultrifle_plasma_fauto', 'Manticore Oppressor')).toBe('manticore');
    expect(weaponMaker('wpn_m_assaultrifle_laser_fauto', 'TK Aphelion')).toBe('tk');
    expect(weaponMaker('wpn_m_launcher_rocket_sauto', null)).toBe('karma');
    expect(weaponMaker('wpn_s_pistol_laser_sauto', '')).toBe('tk');
    expect(weaponMaker('something_else', 'Unknown Thing')).toBeNull();
  });
  it('offers the next grade of the suit and of each weapon, once each', () => {
    const s = suggestTargets(wornFrom(loadout('04:38:00')));
    expect(s.map((x) => x.id)).toEqual(['maverick_suit_grade_3_4', 'karma_1_2', 'karma_3_4']);
    expect(s[0].why).toBe('the Maverick Suit you are wearing');
    expect(s[1].why).toBe('your Karma AR-50');
    expect(suggestTargets(null)).toEqual([]);
    expect(suggestTargets(wornFrom({ SuitName: 'utilitysuit_class5', Modules: [] }))).toEqual([]); // nothing above grade 5
  });
});

describe('the log of a time on the ground', () => {
  it('keeps a landing as a visit, and a walk around a port with nothing done as a quiet walk', () => {
    const s = played().state;
    expect(s.visits).toHaveLength(1);
    expect(s.quiet).toBe(1);
    expect(s.open).toBeNull();
    expect(s.visits[0]).toMatchObject({
      kind: 'landed', place: 'Fixture Forge', faction: RING, government: 'Anarchy', economies: ['Industrial'], body: BODY, system: 'Fixture System',
      start: T('04:55:29'), end: T('05:30:19'), seconds: 2090, landing: { lat: 59.9733, lon: -29.1359 }, settlement: { lat: 59.969, lon: -29.128 },
    });
    expect(s.visits[0].suit).toMatchObject({ label: 'Maverick Suit', grade: 3 });
  });
  it('counts the kills that paid a bounty, by type, and who paid', () => {
    const v = played().state.visits[0];
    expect(v.kills).toHaveLength(8);
    expect(v.kills[0]).toMatchObject({ type: 'Scout', faction: RING, paidBy: ['Fixture League'] });
    const sum = visitSummary(v, played().state.missions);
    expect(sum.kills.bounty).toBe(8);
    expect(sum.kills.byType).toEqual([{ label: 'Technician', count: 3 }, { label: 'Commando', count: 2 }, { label: 'Scout', count: 2 }, { label: 'Striker', count: 1 }]);
    expect(sum.attacked).toBe(1);
  });
  it('gives a floor for the kills from the mission\'s own count, never a total', () => {
    const log = played();
    const sum = visitSummary(log.state.visits[0], log.state.missions);
    expect(sum.missions).toHaveLength(1);
    // ten faction members when the game called the target met (five of them with a bounty), then three more bounties
    expect(sum.missions[0]).toMatchObject({ title: 'Exterminate Fixture Ring members', faction: ORDER, targetFaction: RING, killCount: 10, targetMetHere: true, returnTo: 'Fixture Port', status: 'completed', atLeastKills: 13 });
    expect(sum.missions[0].materials).toEqual([{ name: 'suitschematic', label: 'Suit Schematic', count: 10 }]);
    expect(sum.kills.atLeast).toBe(13);
  });
  it('tells a pickup from a download, a use from a throw', () => {
    const sum = visitSummary(played().state.visits[0], new Map());
    expect(sum.pickedUp).toEqual([{ label: 'Encrypted Memory Chip', count: 1 }, { label: 'Medkit', count: 1 }]);
    expect(sum.stolen).toBe(1);
    expect(sum.received).toEqual([{ label: 'Manufacturing Instructions', count: 1 }, { label: 'Network Access History', count: 1 }]);
    expect(sum.used).toEqual([{ label: 'Medkit', count: 2 }]);
    expect(sum.spent).toEqual([{ label: 'Frag Grenade', count: 1 }]); // thrown: it left the backpack with no "used" line
  });
  it('treats getting into the SRV and back out as the same outing', () => {
    const log = played([
      { timestamp: T('01:00:00'), event: 'Touchdown', Body: BODY, Latitude: 1, Longitude: 2 },
      { timestamp: T('01:00:10'), event: 'Disembark', SRV: false, Body: BODY, StarSystem: 'Fixture System' },
      { timestamp: T('01:05:00'), event: 'Embark', SRV: true, Body: BODY },
      { timestamp: T('01:20:00'), event: 'Disembark', SRV: true, Body: BODY },
      { timestamp: T('01:30:00'), event: 'Embark', SRV: false, Body: BODY },
    ]);
    expect(log.state.visits).toHaveLength(1);
    expect(log.state.visits[0]).toMatchObject({ start: T('01:00:10'), end: T('01:30:00'), usedSrv: true, place: null });
  });
  it('ends a visit at a death, and where the log stopped when the game was closed on the ground', () => {
    const died = played([
      { timestamp: T('01:00:00'), event: 'Touchdown', Body: BODY, Latitude: 1, Longitude: 2 },
      { timestamp: T('01:00:10'), event: 'Disembark', SRV: false, Body: BODY },
      { timestamp: T('01:04:00'), event: 'Died' },
    ]).state;
    expect(died.visits[0]).toMatchObject({ died: true, end: T('01:04:00') });
    const cut = played([
      { timestamp: T('01:00:00'), event: 'Touchdown', Body: BODY, Latitude: 1, Longitude: 2 },
      { timestamp: T('01:00:10'), event: 'Disembark', SRV: false, Body: BODY },
      { timestamp: T('01:09:00'), event: 'UnderAttack', Target: 'You' },
      { timestamp: T('02:00:00'), event: 'Fileheader' },
    ]).state;
    expect(cut.visits[0]).toMatchObject({ cut: true, end: T('01:09:00') });
    expect(cut.open).toBeNull();
  });
  it('lists a walk around a port once something happened on it', () => {
    const s = played([
      { timestamp: T('01:00:00'), event: 'Docked', StationName: 'Fixture Port', StationFaction: { Name: ORDER } },
      { timestamp: T('01:01:00'), event: 'Disembark', SRV: false, Body: 'Fixture System 2 a' },
      ...collect('01:02:00', 'healthmonitor', 'Health Monitor', 'Item'),
      { timestamp: T('01:03:00'), event: 'Embark', SRV: false },
    ]).state;
    expect(s.visits).toHaveLength(1);
    expect(s.visits[0]).toMatchObject({ kind: 'docked', place: 'Fixture Port', faction: ORDER });
    expect(s.quiet).toBe(0);
  });
  it('files a settlement with a pad of its own as a settlement, not a port', () => {
    const s = played([
      { timestamp: T('06:06:38'), event: 'MissionAccepted', Faction: ORDER, Name: 'Mission_OnFoot_Collect', LocalisedName: 'Fetch the Fixture Papers from a settlement', DestinationSettlement: 'Fixture Drilling Complex', MissionID: 7002 },
      { timestamp: T('06:18:12'), event: 'ApproachSettlement', Name: 'Fixture Drilling Complex', StationFaction: { Name: ORDER }, BodyName: BODY, Latitude: 10.5, Longitude: 20.5 },
      { timestamp: T('06:19:45'), event: 'Docked', StationName: 'Fixture Drilling Complex', StationType: 'OnFootSettlement', StationFaction: { Name: ORDER }, StationGovernment_Localised: 'Confederacy', StationEconomies: [{ Name_Localised: 'Extraction' }] },
      { timestamp: T('06:19:59'), event: 'Disembark', SRV: false, Body: BODY, StarSystem: 'Fixture System' },
      { timestamp: T('06:21:51'), event: 'CollectItems', Name: 'personaldocuments', Name_Localised: 'Personal Documents', Type: 'Item', Count: 1, Stolen: false },
      { timestamp: T('06:21:51'), event: 'MissionRedirected', MissionID: 7002, Name: 'Mission_OnFoot_Collect', NewDestinationStation: 'Fixture Port' },
      { timestamp: T('06:23:24'), event: 'Embark', SRV: false, Body: BODY },
    ]);
    expect(s.state.visits).toHaveLength(1);
    expect(s.state.visits[0]).toMatchObject({ kind: 'landed', onPad: true, place: 'Fixture Drilling Complex', faction: ORDER, government: 'Confederacy', economies: ['Extraction'], settlement: { lat: 10.5, lon: 20.5 }, landing: null });
    const sum = visitSummary(s.state.visits[0], s.state.missions);
    expect(sum).toMatchObject({ onPad: true, pickedUp: [{ label: 'Personal Documents', count: 1 }] });
    expect(sum.missions[0]).toMatchObject({ title: 'Fetch the Fixture Papers from a settlement', targetMetHere: true, returnTo: 'Fixture Port', status: 'active', atLeastKills: null });
  });
  it('ignores a mission that is not on foot', () => {
    const s = played([{ timestamp: T('01:00:00'), event: 'MissionAccepted', Name: 'Mission_Delivery', MissionID: 1 }]).state;
    expect(s.missions.size).toBe(0);
  });
});

describe('lifetime figures and where things were found', () => {
  it('adds every visit up', () => {
    const s = played().state;
    const t = totalsOf(s.visits, s.missions);
    expect(t).toMatchObject({ visits: 1, landings: 1, places: 1, seconds: 2090, bountyKills: 8, bonds: 0, deaths: 0, missions: { accepted: 1, completed: 1, failed: 0 } });
    expect(t.killsByType[0]).toEqual({ label: 'Technician', count: 3 });
    expect(t.used).toEqual([{ label: 'Medkit', count: 2 }]);
  });
  it('remembers where each item was picked up or downloaded', () => {
    const f = foundIndex(played().state.visits);
    expect(f.manufacturinginstructions).toEqual([{ place: 'Fixture Forge', count: 1, last: T('04:55:29'), economies: ['Industrial'] }]);
    expect(f.encryptedmemorychip[0].place).toBe('Fixture Forge');
    expect(pickupList('maverick_suit_grade_3_4', { locker: {}, backpack: {} }, f).rows.find((r) => r.name === 'manufacturinginstructions').foundAt[0].place).toBe('Fixture Forge');
  });
  it('puts a mark on the track for each kill and download, by time, and none for a pickup', () => {
    const v = played().state.visits[0];
    const points = [{ at: T('04:59:00'), lat: 59.97, lon: -29.13 }, { at: T('05:09:00'), lat: 59.971, lon: -29.131 }, { at: T('05:27:00'), lat: 59.972, lon: -29.132 }];
    const m = marksFor(v, points);
    expect(m.filter((x) => x.kind === 'kill')).toHaveLength(8);
    expect(m.find((x) => x.kind === 'landing')).toMatchObject({ lat: 59.9733, lon: -29.1359 });
    expect(m.find((x) => x.kind === 'settlement')).toMatchObject({ label: 'Fixture Forge', lat: 59.969 });
    // 1.94.0: 68 pickup marks on one walk sat on 24 track points, up to four minutes from the place. Not marked.
    expect(v.pickups.length).toBeGreaterThan(0);
    expect(m.some((x) => x.kind === 'pickup')).toBe(false);
    expect(m.find((x) => x.kind === 'download')).toMatchObject({ lat: 59.971 });
    expect(marksFor(v, []).map((x) => x.kind)).toEqual(['landing', 'settlement']); // no track: only the two fixed points
  });
});

describe('the running module', () => {
  let dir; let journals; let sent; let pushed;
  const hooks = () => ({ sendOverlay: (m) => sent.push(m), broadcastEvent: (e) => pushed.push(e), track: () => [{ at: T('05:09:00'), lat: 59.971, lon: -29.131 }] });
  const writeLocker = (items, backpack = {}) => {
    const shape = (o, at) => ({ timestamp: at, event: 'x', Items: Object.entries(o).map(([Name, Count]) => ({ Name, Count })), Components: [], Consumables: [], Data: [] });
    fs.writeFileSync(path.join(journals, 'ShipLocker.json'), JSON.stringify(shape(items, T('04:00:00'))));
    fs.writeFileSync(path.join(journals, 'Backpack.json'), JSON.stringify(shape(backpack, T('04:00:01'))));
  };
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onfoot-app-')); journals = fs.mkdtempSync(path.join(os.tmpdir(), 'onfoot-journals-'));
    sent = []; pushed = [];
    writeLocker({ suitschematic: 10, graphene: 20, carbonfibreplating: 9, healthmonitor: 4, manufacturinginstructions: 3 });
    initOnFoot(dir, journals, hooks());
  });

  it('reads what is held from the game\'s two files', () => {
    const snap = onFootSnapshot();
    expect(snap.target).toBeNull();
    expect(snap.list).toBeNull();
    expect(snap.holdings).toMatchObject({ kinds: 5, inBackpack: 0, lockerAt: T('04:00:00') });
    expect(snap.groups.map((g) => [g.id, g.targets.length])).toEqual([['suit', 12], ['weapon', 12], ['suitMod', 14], ['weaponMod', 17], ['engineer', 13]]);
    expect(snap.groups[0].targets.find((t) => t.id === 'maverick_suit_grade_3_4')).toMatchObject({ covered: false, missingKinds: 1 });
  });
  it('keeps the chosen target across a restart, and refuses one that does not exist', () => {
    expect(setOnFootTarget('maverick_suit_grade_3_4')).toBe('maverick_suit_grade_3_4');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'onfoot.json'), 'utf8'))).toEqual({ target: 'maverick_suit_grade_3_4' });
    expect(initOnFoot(dir, journals, hooks()).target).toBe('maverick_suit_grade_3_4');
    expect(onFootSnapshot().list.rows.find((r) => r.name === 'manufacturinginstructions')).toMatchObject({ need: 4, have: 3, missing: 1 });
    expect(() => setOnFootTarget('nope')).toThrow(/No such target/);
    expect(setOnFootTarget(null)).toBeNull();
    expect(initOnFoot(dir, journals, hooks()).target).toBeNull();
  });
  it('shows the missing items on the overlay when the commander steps out after a landing, and not at a port', () => {
    setOnFootTarget('maverick_suit_grade_3_4');
    ingestOnFootBatch({ allEvents: MASSACRE.slice(0, 3) }); // out of the ship at the port
    expect(sent).toEqual([]);
    ingestOnFootBatch({ allEvents: MASSACRE.slice(3, 9) }); // accepted, flown, landed, out at the settlement
    expect(sent.map((m) => m.text)).toEqual(['ON FOOT · Maverick Suit, grade 3 to 4', 'Manufacturing Instructions 3/4 · data ports CMD IND LAB']);
    expect(sent.every((m) => m.x === 40 && m.ttl === 20 && m.id.startsWith('edcolony_onfoot_'))).toBe(true);
  });
  it('ticks the list down the moment a needed item goes into the backpack', () => {
    setOnFootTarget('maverick_suit_grade_3_4');
    ingestOnFootBatch({ allEvents: MASSACRE.slice(0, 18) }); // up to and including the stolen chip: nothing on the list yet
    sent.length = 0;
    ingestOnFootBatch({ allEvents: MASSACRE.slice(18, 21) }); // two downloads, one of them Manufacturing Instructions
    expect(sent.map((m) => m.text)).toEqual(['Manufacturing Instructions 4/4 ✓', 'Everything for Maverick Suit, grade 3 to 4 is in hand']);
    expect(onFootSnapshot().list).toMatchObject({ covered: true, missingKinds: 0 });
    expect(onFootSnapshot().list.rows.find((r) => r.name === 'manufacturinginstructions')).toMatchObject({ have: 4, inPack: 1 });
  });
  it('says when a mission\'s target is met and where to go back to', () => {
    ingestOnFootBatch({ allEvents: MASSACRE.slice(0, 24) });
    expect(sent.find((m) => m.id === 'edcolony_onfoot_mission')).toMatchObject({ text: 'Mission target met · return to Fixture Port', ttl: 12 });
    expect(onFootSnapshot().now.missions[0]).toMatchObject({ targetMetHere: true, atLeastKills: 10 });
  });
  it('records a catch-up batch and shows nothing for it', () => {
    setOnFootTarget('maverick_suit_grade_3_4'); pushed.length = 0;
    ingestOnFootBatch({ allEvents: MASSACRE, catchUp: true });
    expect(sent).toEqual([]);
    expect(onFootSnapshot().visits).toHaveLength(1);
    expect(onFootSnapshot().list.rows.find((r) => r.name === 'manufacturinginstructions').have).toBe(3); // the backpack is not replayed
  });
  it('picks up a rewritten locker on the tick', async () => {
    setOnFootTarget('maverick_suit_grade_3_4');
    expect(onFootSnapshot().list.missingKinds).toBe(1);
    await new Promise((r) => setTimeout(r, 20));
    writeLocker({ suitschematic: 10, graphene: 20, carbonfibreplating: 9, healthmonitor: 4, manufacturinginstructions: 4 });
    const later = new Date(Date.now() + 5000); fs.utimesSync(path.join(journals, 'ShipLocker.json'), later, later);
    tickOnFoot();
    expect(onFootSnapshot().list.covered).toBe(true);
    expect(refreshHoldings()).toBe(false); // nothing rewritten since
  });
  it('serves the whole picture and one visit with its track', () => {
    ingestOnFootBatch({ allEvents: MASSACRE, catchUp: true });
    const snap = onFootSnapshot();
    expect(snap.visits[0]).toMatchObject({ place: 'Fixture Forge', kind: 'landed', seconds: 2090 });
    expect(snap.totals.bountyKills).toBe(8);
    expect(snap.quietWalks).toBe(1);
    expect(snap.suggestions.map((s) => s.id)).toEqual(['maverick_suit_grade_3_4', 'karma_1_2', 'karma_3_4']);
    expect(snap.now).toBeNull();
    const one = onFootVisit(snap.visits[0].id);
    expect(one.points).toEqual([{ at: T('05:09:00'), lat: 59.971, lon: -29.131 }]);
    expect(one.marks.filter((m) => m.kind === 'kill')).toHaveLength(8);
    expect(onFootVisit('no such visit')).toBeNull();
  });
  it('rebuilds the log from journal files, reading only the lines it needs', () => {
    const file = path.join(journals, 'Journal.2026-11-17T000000.01.log');
    const noise = { timestamp: T('04:00:00'), event: 'Music', MusicTrack: 'Exploration' };
    const scan = { timestamp: T('04:00:01'), event: 'Scan', BodyName: BODY, Radius: 1234567, Landable: true };
    fs.writeFileSync(file, [noise, scan, ...MASSACRE].map((e) => JSON.stringify(e).replace(/"event":/, ' "event":').replace(' "event":', '"event":')).join('\n'));
    const r = rebuildOnFoot([{ fullPath: file, name: path.basename(file) }]);
    expect(r).toMatchObject({ files: 1, visits: 1, quiet: 1, missions: 1, open: false });
    expect(r.lines).toBe(MASSACRE.length + 1); // the Scan of a landable body counts, the music does not
    expect(onFootVisit(onFootSnapshot().visits[0].id).radius).toBe(1234567);
  });
  it('tells the page something changed, once, for a burst of live events', async () => {
    pushed.length = 0;
    ingestOnFootBatch({ allEvents: MASSACRE.slice(0, 12) });
    ingestOnFootBatch({ allEvents: MASSACRE.slice(12, 16) });
    await new Promise((r) => setTimeout(r, 500));
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toMatchObject({ type: 'onfoot_update', quiet: true });
  });
  it('lets a test set the module\'s own state', () => {
    _setOnFootForTest({ logInstance: played(), held: { locker: { healthmonitor: 1 } }, target: 'maverick_suit_grade_3_4' });
    expect(onFootSnapshot().list.rows.find((r) => r.name === 'healthmonitor')).toMatchObject({ have: 1, missing: 3, foundAt: [] });
    expect(onFootSnapshot().list.rows.find((r) => r.name === 'manufacturinginstructions').foundAt[0].place).toBe('Fixture Forge');
  });
});
