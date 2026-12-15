// Cargo scans and spicy cargo (server/journal/scanWatch.js, 1.97.0). Event shapes follow the Journal Manual; every
// name below is a fixture.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  itemSymbol, cargoFromEvent, isScanText, isNoFireZoneEntry, assessCargo, summarise, createScanWatch,
  initScanWatch, ingestScanWatchBatch, rebuildScanWatch, scanWatchSnapshot, noteStatusFlags, _resetScanWatchForTest,
} from '../server/journal/scanWatch.js';
import { scanAlertLine } from '../src/features/companion/scanWords.ts';

const T = (hms) => `2026-12-13T${hms}Z`;
const SYS = 'Fixture System';
const cargoEv = (at, inventory) => ({ timestamp: T(at), event: 'Cargo', Vessel: 'Ship', Count: inventory.reduce((n, i) => n + i.Count, 0), Inventory: inventory });
const gold = (count, stolen = 0) => ({ Name: 'gold', Count: count, Stolen: stolen });
const docked = (at, station, marketId) => ({ timestamp: T(at), event: 'Docked', StationName: station, StationType: 'Coriolis', StarSystem: SYS, MarketID: marketId });
const fsdJump = (at, system) => ({ timestamp: T(at), event: 'FSDJump', StarSystem: system, SystemAddress: 1 });
const requested = (at, station) => ({ timestamp: T(at), event: 'DockingRequested', StationName: station, MarketID: 42 });
const scanned = (at, type = 'Cargo') => ({ timestamp: T(at), event: 'Scanned', ScanType: type });

describe('pure helpers', () => {
  it('reduces commodity names to the bare symbol', () => {
    expect(itemSymbol('$Gold_Name;')).toBe('gold');
    expect(itemSymbol('gold')).toBe('gold');
    expect(itemSymbol('$BasicNarcotics_name;')).toBe('basicnarcotics');
  });

  it('reads a ship cargo inventory and ignores the SRV and inventory-less events', () => {
    const items = cargoFromEvent(cargoEv('01:00:00', [gold(12, 12), { Name: 'basicnarcotics', Name_Localised: 'Narcotics', Count: 4, Stolen: 0, MissionID: 7 }]));
    expect(items).toEqual([
      { symbol: 'gold', name: 'Gold', count: 12, stolen: 12, missionId: null },
      { symbol: 'basicnarcotics', name: 'Narcotics', count: 4, stolen: 0, missionId: 7 },
    ]);
    expect(cargoFromEvent({ event: 'Cargo', Vessel: 'SRV', Inventory: [gold(2)] })).toBeNull();
    expect(cargoFromEvent({ event: 'Cargo', Vessel: 'Ship', Count: 3 })).toBeNull();
  });

  it('tells scan announcements and no-fire-zone entry apart, NPC channel only', () => {
    expect(isScanText({ Channel: 'npc', Message: '$Pirate_OnStartScanCargo07;' })).toBe(true);
    expect(isScanText({ Channel: 'player', Message: '$Pirate_OnStartScanCargo07;' })).toBe(false);
    expect(isScanText({ Channel: 'npc', Message: 'scan me' })).toBe(false); // not a game identifier
    expect(isScanText({ Channel: 'npc', Message: '$STATION_NoFireZone_entered;' })).toBe(false);
    expect(isNoFireZoneEntry({ Channel: 'npc', Message: '$STATION_NoFireZone_entered;' })).toBe(true);
  });

  it('flags stolen goods, smuggling-mission cargo and goods sold as illegal, strongest first', () => {
    const items = [
      { symbol: 'tea', name: 'Tea', count: 20, stolen: 0, missionId: null },
      { symbol: 'gold', name: 'Gold', count: 3, stolen: 1, missionId: null },
      { symbol: 'basicnarcotics', name: 'Narcotics', count: 8, stolen: 0, missionId: 7 },
      { symbol: 'tobacco', name: 'Tobacco', count: 5, stolen: 0, missionId: null },
    ];
    const know = { smuggle: new Set([7]), illegal: { tobacco: [{ system: 'Elsewhere', station: 'Other Port' }] } };
    const a = assessCargo(items, know, { system: SYS });
    expect(a.risky).toBe(true);
    expect(a.strong).toBe(true);
    expect(a.items.map((i) => [i.name, i.reasons, i.strong])).toEqual([
      ['Narcotics', ['smuggling mission'], true],
      ['Gold', ['1 t stolen'], true],
      ['Tobacco', ['sold as illegal at Other Port (Elsewhere)'], false],
    ]);
    expect(summarise(a.items)).toBe('8 t Narcotics (smuggling mission), 3 t Gold (1 t stolen) +1 more');
  });

  it('calls goods sold as illegal in this very system a strong sign, and elsewhere only a hint', () => {
    const items = [{ symbol: 'tobacco', name: 'Tobacco', count: 5, stolen: 0, missionId: null }];
    const know = { smuggle: new Set(), illegal: { tobacco: [{ system: SYS, station: 'Fixture Port' }] } };
    expect(assessCargo(items, know, { system: SYS }).strong).toBe(true);
    expect(assessCargo(items, know, { system: 'Away' }).strong).toBe(false);
    expect(assessCargo(items, know, { system: 'Away' }).risky).toBe(true);
  });

  it('finds nothing spicy in a clean hold', () => {
    const a = assessCargo([{ symbol: 'tea', name: 'Tea', count: 20, stolen: 0, missionId: null }], { smuggle: new Set(), illegal: {} }, { system: SYS });
    expect(a).toEqual({ risky: false, strong: false, items: [], summary: '' });
  });
});

describe('the scan watch log', () => {
  it('warns on a docking request while stolen goods are aboard, once per 90 seconds', () => {
    const w = createScanWatch();
    w.feed(fsdJump('01:00:00', SYS), true, 0);
    w.feed(cargoEv('01:00:05', [gold(12, 12)]), true, 0);
    w.takeEffects();
    w.feed(requested('01:01:00', 'Fixture Port'), true, 1000);
    const [e] = w.takeEffects();
    expect(e.warn.kind).toBe('approach');
    expect(e.warn.station).toBe('Fixture Port');
    expect(e.warn.assessment.summary).toBe('12 t Gold (stolen)');
    w.feed(requested('01:01:10', 'Fixture Port'), true, 30_000);
    expect(w.takeEffects()).toEqual([]);
    w.feed(requested('01:03:00', 'Fixture Port'), true, 100_000);
    expect(w.takeEffects()).toHaveLength(1);
  });

  it('stays quiet with a clean hold, an unknown hold, or a replayed (catch-up) event', () => {
    const clean = createScanWatch();
    clean.feed(cargoEv('01:00:00', [gold(5)]), true, 0); clean.takeEffects();
    clean.feed(requested('01:01:00', 'Fixture Port'), true, 1000);
    expect(clean.takeEffects()).toEqual([]);

    const unknown = createScanWatch();
    unknown.feed(requested('01:01:00', 'Fixture Port'), true, 1000);
    expect(unknown.takeEffects()).toEqual([]);

    const replay = createScanWatch();
    replay.feed(cargoEv('01:00:00', [gold(5, 5)]), false, 0);
    replay.feed(requested('01:01:00', 'Fixture Port'), false, 1000);
    expect(replay.takeEffects()).toEqual([]);
  });

  it('warns on entering the no-fire zone and on an NPC announcing a scan', () => {
    const w = createScanWatch();
    w.feed(cargoEv('01:00:00', [gold(2, 2)]), true, 0); w.takeEffects();
    w.feed({ timestamp: T('01:00:30'), event: 'ReceiveText', From: 'Fixture Port', Message: '$STATION_NoFireZone_entered;', Message_Localised: 'No fire zone entered.', Channel: 'npc' }, true, 1000);
    w.feed({ timestamp: T('01:00:40'), event: 'ReceiveText', From: '$ShipName_Pirate;', From_Localised: 'Fixture Raider', Message: '$Pirate_OnStartScanCargo07;', Message_Localised: 'Let us see what you are carrying.', Channel: 'npc' }, true, 2000);
    const eff = w.takeEffects();
    expect(eff.map((e) => e.warn.kind)).toEqual(['nfz', 'scan_text']);
    expect(eff[1].warn.from).toBe('Fixture Raider');
    expect(eff[1].warn.message).toBe('Let us see what you are carrying.');
  });

  it('asks for Cargo.json when a Cargo event carries no inventory', () => {
    const w = createScanWatch();
    w.feed({ timestamp: T('01:00:00'), event: 'Cargo', Vessel: 'Ship', Count: 4 }, true, 0);
    expect(w.takeEffects()).toEqual([{ readCargoFile: true }]);
  });

  it('records a scan with the place and the hold at that moment', () => {
    const w = createScanWatch();
    w.feed(fsdJump('01:00:00', SYS), true, 0);
    w.feed(cargoEv('01:00:05', [gold(12, 12), { Name: 'tea', Count: 8, Stolen: 0 }]), true, 0);
    w.feed(requested('01:01:00', 'Fixture Port'), true, 1000);
    w.takeEffects();
    w.feed(scanned('01:01:30'), true, 2000);
    const [e] = w.takeEffects();
    expect(e.scanned).toMatchObject({
      at: T('01:01:30'), scanType: 'Cargo', system: SYS, station: 'Fixture Port', approaching: true,
      cargoKnown: true, risky: true, strong: true, summary: '12 t Gold (stolen)', tonnes: 20,
    });
    expect(w.state.scans).toHaveLength(1);
  });

  it('keeps a replayed scan without a hold, and lets a live record of the same scan replace it', () => {
    const w = createScanWatch();
    w.feed(docked('01:00:00', 'Fixture Port', 42), false);
    w.feed(scanned('01:02:00', 'Crime'), false);
    expect(w.state.scans[0]).toMatchObject({ scanType: 'Crime', station: 'Fixture Port', cargoKnown: false });
    w.addScan({ at: T('01:02:00'), scanType: 'Crime', cargoKnown: true, risky: false, tonnes: 0 });
    expect(w.state.scans).toHaveLength(1);
    expect(w.state.scans[0].cargoKnown).toBe(true);
    w.addScan({ at: T('01:02:00'), scanType: 'Crime', cargoKnown: false });
    expect(w.state.scans[0].cargoKnown).toBe(true);
  });

  it('learns illegal goods from sales at the station they were sold at', () => {
    const w = createScanWatch();
    w.feed(docked('01:00:00', 'Fixture Port', 42), false);
    w.feed({ timestamp: T('01:01:00'), event: 'MarketSell', MarketID: 42, Type: 'tobacco', Count: 5, SellPrice: 1, TotalSale: 5, AvgPricePaid: 1, IllegalGoods: true }, false);
    w.feed({ timestamp: T('01:01:05'), event: 'MarketSell', MarketID: 42, Type: 'tea', Count: 5, SellPrice: 1, TotalSale: 5, AvgPricePaid: 1 }, false);
    expect(Object.keys(w.state.illegal)).toEqual(['tobacco']);
    expect(w.state.illegal.tobacco[0]).toMatchObject({ station: 'Fixture Port', system: SYS, marketId: 42 });
  });

  it('follows smuggling missions from the Missions list through to their end', () => {
    const w = createScanWatch();
    w.feed({ timestamp: T('01:00:00'), event: 'Missions', Active: [{ MissionID: 7, Name: 'Mission_Smuggle_name' }, { MissionID: 8, Name: 'Mission_Delivery_name' }] }, false);
    expect([...w.state.smuggle]).toEqual([7]);
    w.feed({ timestamp: T('01:00:10'), event: 'MissionAccepted', MissionID: 9, Name: 'Mission_Smuggle_Famine_name' }, false);
    w.feed({ timestamp: T('01:00:20'), event: 'MissionCompleted', MissionID: 7 }, false);
    expect([...w.state.smuggle]).toEqual([9]);
  });
});

describe('the module: files, hooks and the status probe', () => {
  let appDir; let journalDir; let sent; let overlays;
  const writeCargo = (inventory) => fs.writeFileSync(path.join(journalDir, 'Cargo.json'), JSON.stringify(cargoEv('00:59:00', inventory)));

  beforeEach(() => {
    _resetScanWatchForTest();
    appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanwatch-app-'));
    journalDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanwatch-jd-'));
    sent = []; overlays = [];
  });

  const init = () => initScanWatch(appDir, journalDir, { broadcastEvent: (e) => sent.push(e), sendOverlay: (m) => overlays.push(m) });

  it('reads the hold from Cargo.json at start and warns on approach from it', () => {
    writeCargo([gold(6, 6)]);
    expect(init()).toEqual({ cargoKnown: true, scans: 0 });
    ingestScanWatchBatch({ allEvents: [fsdJump('01:00:00', SYS), requested('01:01:00', 'Fixture Port')] }, 1000);
    const risk = sent.find((e) => e.type === 'scan_risk');
    expect(risk).toMatchObject({ phase: 'approach', station: 'Fixture Port', summary: '6 t Gold (stolen)' });
    expect(overlays[0].id).toBe('edcolony_scan_risk');
    expect(overlays[0].text).toContain('6 t Gold (stolen)');
    expect(sent.some((e) => e.type === 'scan_watch_state' && e.risky)).toBe(true);
  });

  it('re-reads Cargo.json when the hold changes, so goods bought after start count', () => {
    writeCargo([]);
    init();
    writeCargo([gold(3, 3)]);
    ingestScanWatchBatch({ allEvents: [{ timestamp: T('01:00:00'), event: 'Cargo', Vessel: 'Ship', Count: 3 }] }, 1000);
    expect(scanWatchSnapshot()).toMatchObject({ cargoKnown: true, risky: true, summary: '3 t Gold (stolen)' });
  });

  it('warns of nothing in a catch-up batch', () => {
    writeCargo([gold(6, 6)]);
    init();
    ingestScanWatchBatch({ catchUp: true, allEvents: [requested('01:01:00', 'Fixture Port'), scanned('01:01:30')] }, 1000);
    expect(sent.filter((e) => e.type === 'scan_risk')).toEqual([]);
    expect(fs.existsSync(path.join(appDir, 'scan-log.jsonl'))).toBe(false);
  });

  it('logs a live cargo scan with the hold to scan-log.jsonl, alerts when it caught spicy cargo, and reloads it at start', () => {
    writeCargo([gold(6, 6)]);
    init();
    ingestScanWatchBatch({ allEvents: [fsdJump('01:00:00', SYS), scanned('01:02:00')] }, Date.parse(T('01:02:00')));
    expect(sent.find((e) => e.type === 'scan_risk' && e.phase === 'scanned')).toMatchObject({ summary: '6 t Gold (stolen)', system: SYS });
    const lines = fs.readFileSync(path.join(appDir, 'scan-log.jsonl'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ scanType: 'Cargo', risky: true, tonnes: 6 });

    _resetScanWatchForTest();
    expect(init().scans).toBe(1);
    expect(scanWatchSnapshot().scans[0]).toMatchObject({ scanType: 'Cargo', cargoKnown: true, risky: true });
  });

  it('sends a clean scan to the feed only', () => {
    writeCargo([gold(6)]);
    init();
    ingestScanWatchBatch({ allEvents: [scanned('01:02:00')] }, 1000);
    expect(sent.some((e) => e.type === 'scan_risk')).toBe(false);
    expect(sent.find((e) => e.type === 'scan_logged')).toMatchObject({ scanType: 'Cargo', risky: false, cargoKnown: true });
  });

  it('rebuilds illegal sales, missions and past scans from the journals and keeps the live records', () => {
    writeCargo([{ Name: 'tobacco', Count: 5, Stolen: 0 }]);
    init();
    ingestScanWatchBatch({ allEvents: [scanned('03:00:00')] }, 1000); // a live record, kept on file
    const journal = path.join(journalDir, 'Journal.2026-12-13T010000.01.log');
    const lines = [
      fsdJump('01:00:00', SYS), docked('01:05:00', 'Fixture Port', 42),
      { timestamp: T('01:06:00'), event: 'MarketSell', MarketID: 42, Type: 'tobacco', Count: 5, IllegalGoods: true },
      { timestamp: T('01:07:00'), event: 'Undocked', StationName: 'Fixture Port' },
      scanned('01:08:00', 'Crime'),
      { timestamp: T('01:09:00'), event: 'MissionAccepted', MissionID: 9, Name: 'Mission_Smuggle_name' },
      { timestamp: T('01:09:30'), event: 'Music', MusicTrack: 'Exploration' },
    ];
    fs.writeFileSync(journal, lines.map((l) => JSON.stringify(l)).join('\n'));
    const out = rebuildScanWatch([{ fullPath: journal }]);
    expect(out).toMatchObject({ files: 1, lines: 6, scans: 2, illegal: 1, smuggle: 1 });
    const snap = scanWatchSnapshot();
    expect(snap.scans.map((s) => [s.scanType, s.cargoKnown])).toEqual([['Cargo', true], ['Crime', false]]);
    // The hold survives the rebuild, and tobacco now reads as sold illegal in this system.
    expect(snap).toMatchObject({ cargoKnown: true, risky: true, strong: true });
    expect(snap.items[0].reasons).toEqual(['sold as illegal in this system before']);
  });

  it('records undocumented Flags2 bits and lists the ones that changed in the minute before a scan', () => {
    writeCargo([]);
    init();
    const at = Date.parse(T('01:02:00'));
    noteStatusFlags(0, 0, at - 40_000); // baseline
    noteStatusFlags(0, (1 << 20) | (1 << 3), at - 30_000); // documented and known bits: ignored
    noteStatusFlags(0, (1 << 20) | (1 << 23), at - 20_000); // bit 23 comes on
    noteStatusFlags(0, (1 << 20), at + 80_000); // and goes off well after the scan: not part of its window
    ingestScanWatchBatch({ allEvents: [scanned('01:02:00')] }, at);
    const rec = scanWatchSnapshot().scans[0];
    expect(rec.probe).toEqual([{ bit: 23, on: true, at: new Date(at - 20_000).toISOString() }]);
    expect(scanWatchSnapshot().probe.map((p) => [p.bit, p.on])).toEqual([[23, false], [23, true]]);
  });
});

// 1.97.1 — the line under the warning's summary on the 2nd Screen (src/features/companion/scanWords.ts).
describe('the warning\'s second line', () => {
  it('what set it off, then the station', () => {
    expect(scanAlertLine({ phase: 'approach', trigger: 'docking request: scans can start on the approach', station: 'Fixture Forge' }))
      .toBe('docking request: scans can start on the approach · Fixture Forge');
    expect(scanAlertLine({ phase: 'nfz', trigger: 'entering the no-fire zone: scans can start here', station: null }))
      .toBe('entering the no-fire zone: scans can start here');
  });

  it('a finished scan carries no trigger: the station stands alone, with no dot before it', () => {
    expect(scanAlertLine({ phase: 'scanned', station: 'Fixture Forge' })).toBe('Fixture Forge');
    expect(scanAlertLine({ phase: 'scanned', station: null })).toBe('');
    expect(scanAlertLine({ phase: 'scanned', trigger: '  ', station: 'Fixture Forge' })).toBe('Fixture Forge');
  });

  it('an NPC announcing a scan is quoted in place of the trigger', () => {
    expect(scanAlertLine({ phase: 'scan_text', trigger: 'an NPC is announcing a scan', from: 'Fixture Patrol', message: 'Prepare to be scanned.', station: null }))
      .toBe('Fixture Patrol: "Prepare to be scanned."');
    expect(scanAlertLine({ phase: 'scan_text', trigger: 'an NPC is announcing a scan', from: null, message: null, station: 'Fixture Forge' }))
      .toBe('an NPC is announcing a scan · Fixture Forge');
  });
});
