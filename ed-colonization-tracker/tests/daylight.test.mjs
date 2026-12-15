// Light or dark at a place (1.95.0): the marks kept beside the app, what is read from the journal, and what the
// 2nd Screen's card and the arrival briefing are handed. The arithmetic itself is tested in daylight-model.test.mjs.
// Every name here is a fixture.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  initDaylight, rebuildDaylight, ingestDaylightBatch, markDaylight, removeDaylightMark, daylightSnapshot, daylightAt,
  daylightDiagnostics, daylightHeld, MARKS_FILE, MARK_MAX_ALT_M, SLIP_MS,
} from '../server/journal/daylight.js';
import { buildArrivalBriefing } from '../server/journal/arrivalBriefing.js';
import { hereWords } from '../src/features/companion/daylightWords.ts';

const SYS = 'Fixture System';
const ADDRESS = 123456789;
const HOUR = 3600000;
const NOW = Date.parse('2026-12-10T12:00:00Z');
const line = (o) => JSON.stringify({ timestamp: '2026-12-01T00:00:00Z', ...o });

// One star; a planet that turns in 100,000 s and goes round in 5,000,000 s, with two places on it; and a moon of a
// pair whose shared centre was never scanned.
const JOURNAL = [
  line({ event: 'Location', StarSystem: 'Another System', SystemAddress: 555, Factions: [{ Name: 'Fixture Faction' }] }),
  line({ event: 'FSDJump', StarSystem: SYS, SystemAddress: ADDRESS, StarPos: [0, 0, 0], Factions: [{ Name: 'Fixture Faction' }] }),
  line({ event: 'Scan', StarSystem: SYS, SystemAddress: ADDRESS, BodyID: 0, BodyName: SYS, StarType: 'F', Radius: 7.0e8, RotationPeriod: 200000 }),
  line({ event: 'Scan', StarSystem: SYS, SystemAddress: ADDRESS, BodyID: 3, BodyName: `${SYS} 1`, Parents: [{ Star: 0 }], RotationPeriod: 100000, TidalLock: false, AxialTilt: 0, OrbitalPeriod: 5000000, SemiMajorAxis: 1.0e11, Eccentricity: 0, OrbitalInclination: 0, Radius: 2.0e6, Landable: true }),
  line({ event: 'Scan', StarSystem: SYS, SystemAddress: ADDRESS, BodyID: 9, BodyName: `${SYS} 2 a`, Parents: [{ Planet: 8 }, { Null: 7 }, { Star: 0 }], RotationPeriod: 90000, TidalLock: true, AxialTilt: 0, OrbitalPeriod: 90000, SemiMajorAxis: 4.0e8, Eccentricity: 0, OrbitalInclination: 0, Radius: 1.0e6, Landable: true }),
  line({ event: 'Scan', StarSystem: SYS, SystemAddress: ADDRESS, BodyID: 8, BodyName: `${SYS} 2`, Parents: [{ Null: 7 }, { Star: 0 }], RotationPeriod: 40000, OrbitalPeriod: 700000, SemiMajorAxis: 3.0e9, Eccentricity: 0, OrbitalInclination: 0, Radius: 6.0e7 }),
  line({ event: 'ApproachSettlement', Name: 'Fixture Forge', MarketID: 9000000001, SystemAddress: ADDRESS, BodyID: 3, BodyName: `${SYS} 1`, Latitude: 0, Longitude: 20 }),
  line({ event: 'ApproachSettlement', Name: 'Fixture Lodge', MarketID: 9000000002, SystemAddress: ADDRESS, BodyID: 3, BodyName: `${SYS} 1`, Latitude: 0, Longitude: 110 }),
  line({ event: 'ApproachSettlement', Name: 'Fixture Outpost', MarketID: 9000000003, SystemAddress: ADDRESS, BodyID: 9, BodyName: `${SYS} 2 a`, Latitude: 5, Longitude: -30 }),
  line({ event: 'ApproachSettlement', Name: '$Ancient:#index=1;', SystemAddress: ADDRESS, BodyID: 3, BodyName: `${SYS} 1`, Latitude: 1, Longitude: 2 }), // no market id: not a place to land at
].join('\n');

describe('light or dark: the store', () => {
  let dir; let pos; let told;
  const start = () => initDaylight(dir, { position: () => pos, broadcastEvent: (e) => told.push(e.type), changed: () => told.push('changed') });
  const read = () => rebuildDaylight(['Journal.fixture.log'], () => JOURNAL);
  const onFile = () => JSON.parse(fs.readFileSync(path.join(dir, MARKS_FILE), 'utf8'));
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daylight-')); pos = null; told = []; start(); });

  it('starts with nothing, and writes no file until a mark is made', () => {
    expect(start()).toEqual({ marks: 0, readable: true });
    expect(fs.existsSync(path.join(dir, MARKS_FILE))).toBe(false);
    expect(daylightSnapshot(NOW)).toMatchObject({ system: null, here: null, places: [] });
  });

  it('reads how bodies turn, where surface places are and the system the commander is in from the journals', () => {
    expect(read()).toEqual({ files: 1, systems: 1, bodies: 4, places: 3 });
    expect(daylightHeld().system).toEqual({ name: SYS, address: ADDRESS });
    const d = daylightDiagnostics(`${SYS} 1`);
    expect(d.figures).toMatchObject({ id: 3, rot: 100000, period: 5000000 });
    expect(d.ways).toHaveLength(4);
    expect(d.placesOnBody.map((p) => p.name)).toEqual(['Fixture Forge', 'Fixture Lodge']);
  });

  it('a tap keeps the time, the body and the position, and nothing else', () => {
    read();
    pos = { lat: 0.01, lon: 20.02, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    const r = markDaylight({ kind: 'dark' }, NOW);
    expect(r.mark).toMatchObject({ kind: 'dark', at: '2026-12-10T12:00:00.000Z', system: SYS, systemAddress: ADDRESS, body: `${SYS} 1`, lat: 0.01, lon: 20.02, altitude: 0, radius: 2.0e6, how: 'here' });
    expect(Object.keys(r.mark).sort()).toEqual(['altitude', 'at', 'body', 'how', 'id', 'kind', 'lat', 'lon', 'marketId', 'radius', 'system', 'systemAddress']);
    expect(onFile()).toMatchObject({ version: 1, marks: [{ kind: 'dark' }] });
    expect(told).toEqual(['daylight_update', 'changed']);
    // and it is there again after a restart
    expect(start()).toEqual({ marks: 1, readable: true });
  });

  it('refuses a mark it cannot place', () => {
    read();
    expect(markDaylight({ kind: 'dusk' }, NOW).error).toBe('A mark is light or dark.');
    expect(markDaylight({ kind: 'light' }, NOW).error).toBe('The game gives no position on a body right now.');
    pos = { lat: 0, lon: 20, body: `${SYS} 1`, radius: 2.0e6, altitude: MARK_MAX_ALT_M + 1 };
    expect(markDaylight({ kind: 'light' }, NOW).error).toMatch(/^Too high to mark/);
    expect(markDaylight({ kind: 'light', marketId: 42 }, NOW).error).toBe('The journal gives no position for that place.');
    expect(markDaylight({ kind: 'light', marketId: 9000000001, at: '2026-12-10T13:00:00Z' }, NOW).error).toBe('That time cannot be used.');
    expect(markDaylight({ kind: 'light', at: '2026-12-10T11:00:00Z' }, NOW).error).toBe('A mark for an earlier time needs the place it was made at.');
    expect(daylightHeld().marks).toEqual([]);
    expect(fs.existsSync(path.join(dir, MARKS_FILE))).toBe(false);
  });

  it('with no system known yet, a tap is refused and says so', () => {
    pos = { lat: 0, lon: 20, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    expect(markDaylight({ kind: 'light' }, NOW).error).toBe('The system the commander is in is not known yet.');
    ingestDaylightBatch({ allEvents: [{ event: 'Location', StarSystem: SYS, SystemAddress: ADDRESS }] });
    expect(markDaylight({ kind: 'light' }, NOW).mark).toMatchObject({ system: SYS });
  });

  it('a landing told of afterwards is marked at the place the journal gives, at the time it happened', () => {
    read();
    const r = markDaylight({ kind: 'dark', marketId: 9000000001, at: '2026-12-10T04:37:18Z' }, NOW);
    expect(r.mark).toMatchObject({ kind: 'dark', at: '2026-12-10T04:37:18.000Z', body: `${SYS} 1`, lat: 0, lon: 20, marketId: 9000000001, how: 'place', altitude: null });
    // Marks stay in the order they happened, whenever they were entered.
    markDaylight({ kind: 'light', marketId: 9000000002, at: '2026-12-10T01:00:00Z' }, NOW);
    expect(daylightHeld().marks.map((m) => m.at)).toEqual(['2026-12-10T01:00:00.000Z', '2026-12-10T04:37:18.000Z']);
  });

  it('a mark can be taken back', () => {
    read();
    const { mark } = markDaylight({ kind: 'dark', marketId: 9000000001 }, NOW);
    told.length = 0;
    expect(removeDaylightMark('nothing')).toBe(false);
    expect(removeDaylightMark(mark.id)).toBe(true);
    expect(onFile().marks).toEqual([]);
    expect(told).toEqual(['daylight_update', 'changed']);
  });

  it('the card: one mark is shown as what was seen, with nothing claimed of the light yet', () => {
    read();
    pos = { lat: 0, lon: 20, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    markDaylight({ kind: 'dark' }, NOW);
    const s = daylightSnapshot(NOW + HOUR);
    expect(s).toMatchObject({ system: SYS, maxAltitude: MARK_MAX_ALT_M, readable: true });
    expect(s.here).toMatchObject({ body: `${SYS} 1`, short: '1', canMark: true, state: 'unknown', why: null, marksOnBody: 1, last: { kind: 'dark', at: '2026-12-10T12:00:00.000Z' } });
    // The places of this system on a body with a mark, by name: the moon has none, so its outpost is not listed.
    expect(s.places.map((p) => p.name)).toEqual(['Fixture Forge', 'Fixture Lodge']);
    expect(s.places[0]).toMatchObject({ marketId: 9000000001, body: '1', state: 'unknown', last: { kind: 'dark' } });
    expect(s.places[1].last).toBeNull();
  });

  // 1.97.1. Light and dark belong to a place, never to a body: one side of a body is lit while the other is not.
  it('the card is told which place the commander is at, on which body; away from every place it is told none', () => {
    read();
    // Within half a degree of Fixture Forge (0, 20).
    pos = { lat: 0.2, lon: 20.3, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    expect(daylightSnapshot(NOW).here).toMatchObject({ short: '1', place: 'Fixture Forge' });
    expect(hereWords(daylightSnapshot(NOW).here)).toBe('Fixture Forge · 1');
    // The other place on the same body, a quarter of the way round it: its own name.
    pos = { ...pos, lat: 0, lon: 110 };
    expect(daylightSnapshot(NOW).here.place).toBe('Fixture Lodge');
    // Away from every place on file.
    pos = { ...pos, lat: 30, lon: 60 };
    expect(daylightSnapshot(NOW).here.place).toBeNull();
    expect(hereWords(daylightSnapshot(NOW).here)).toBe('your position on 1');
    // Another body, at the latitude and longitude of a place on the first: not that place.
    pos = { lat: 0, lon: 20, body: `${SYS} 2 a`, radius: 1.0e6, altitude: 0 };
    expect(daylightSnapshot(NOW).here.place).toBeNull();
    pos = { ...pos, lat: 5, lon: -30 };
    expect(hereWords(daylightSnapshot(NOW).here)).toBe('Fixture Outpost · 2 a');
  });

  it('between two places on file, the nearer one is named', () => {
    read();
    ingestDaylightBatch({ allEvents: [{ event: 'ApproachSettlement', Name: 'Fixture Annex', MarketID: 9000000004, SystemAddress: ADDRESS, BodyID: 3, BodyName: `${SYS} 1`, Latitude: 0, Longitude: 20.6 }] });
    pos = { lat: 0, lon: 20.2, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    expect(daylightSnapshot(NOW).here.place).toBe('Fixture Forge');
    pos = { ...pos, lon: 20.5 };
    expect(daylightSnapshot(NOW).here.place).toBe('Fixture Annex');
  });

  it('too high above the ground, the card says a mark cannot be made', () => {
    read();
    pos = { lat: 0, lon: 20, body: `${SYS} 1`, radius: 2.0e6, altitude: 20000 };
    expect(daylightSnapshot(NOW).here.canMark).toBe(false);
  });

  it('light seen and then dark at one place: dark is certain afterwards, and the next light has a window', () => {
    read();
    // Sunset at Fixture Forge between 11:40 and 12:00. The body turns once in about 28 hours.
    markDaylight({ kind: 'light', marketId: 9000000001, at: '2026-12-10T11:40:00Z' }, NOW);
    markDaylight({ kind: 'dark', marketId: 9000000001, at: '2026-12-10T12:00:00Z' }, NOW);
    const later = daylightAt(9000000001, NOW + 5 * HOUR);
    expect(later).toMatchObject({ body: '1', state: 'dark', marksOnBody: 2, last: { kind: 'dark' } });
    expect(later.change.to).toBe('light');
    const from = Date.parse(later.change.from); const by = Date.parse(later.change.by);
    // Night there is about half of 27.2 or 28.3 hours: light comes back 13 to 15 hours after the sunset.
    expect(from).toBeGreaterThan(NOW + 12 * HOUR);
    expect(by).toBeLessThan(NOW + 16 * HOUR);
    expect(by).toBeGreaterThan(from);
    // A quarter of the way round the body, which way the light runs is not known from marks at one place.
    expect(daylightAt(9000000002, NOW + 5 * HOUR).state).toBe('unknown');
  });

  it('says why when the scans on file cannot carry an estimate', () => {
    read();
    pos = { lat: 5, lon: -30, body: `${SYS} 2 a`, radius: 1.0e6, altitude: 0 };
    markDaylight({ kind: 'light' }, NOW);
    expect(daylightSnapshot(NOW).here).toMatchObject({ state: 'unknown', why: 'missing-scan', missing: [{ id: 7, kind: 'Null', name: null }], marksOnBody: 1 });
    // The pair's shared centre is scanned: the estimate has what it needs.
    ingestDaylightBatch({ allEvents: [{ event: 'ScanBaryCentre', StarSystem: SYS, SystemAddress: ADDRESS, BodyID: 7, OrbitalPeriod: 9000000, SemiMajorAxis: 2.0e11, Eccentricity: 0, OrbitalInclination: 0 }] });
    expect(daylightSnapshot(NOW).here).toMatchObject({ why: null, missing: [] });
    pos = { lat: 5, lon: -30, body: 'Fixture Hangar', radius: null, altitude: null };
    expect(daylightSnapshot(NOW).here).toMatchObject({ why: 'no-scan', marksOnBody: 0 });
  });

  it('a marks file it cannot read is copied aside and never written over', () => {
    fs.writeFileSync(path.join(dir, MARKS_FILE), 'not json at all');
    expect(start()).toEqual({ marks: 0, readable: false });
    expect(fs.readFileSync(path.join(dir, MARKS_FILE.replace(/\.json$/, '.unreadable-backup.json')), 'utf8')).toBe('not json at all');
    read();
    pos = { lat: 0, lon: 20, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    expect(markDaylight({ kind: 'dark' }, NOW).error).toMatch(/could not be read/);
    expect(fs.readFileSync(path.join(dir, MARKS_FILE), 'utf8')).toBe('not json at all');
    expect(daylightSnapshot(NOW)).toMatchObject({ readable: false, here: { canMark: false } });
  });

  it('a mark that is not one (a hand-edited file) is passed over, the rest are kept', () => {
    fs.writeFileSync(path.join(dir, MARKS_FILE), JSON.stringify({ version: 1, marks: [
      { id: 'a', at: '2026-12-10T01:00:00.000Z', kind: 'light', systemAddress: ADDRESS, system: SYS, body: `${SYS} 1`, lat: 0, lon: 20 },
      { id: 'b', at: 'yesterday', kind: 'light', systemAddress: ADDRESS, body: `${SYS} 1`, lat: 0, lon: 20 },
      { id: 'c', at: '2026-12-10T01:00:00.000Z', kind: 'dim', systemAddress: ADDRESS, body: `${SYS} 1`, lat: 0, lon: 20 },
    ] }));
    expect(start()).toEqual({ marks: 1, readable: true });
  });

  it('the arrival briefing carries the estimate for a surface place, and nothing for anywhere else', () => {
    read();
    markDaylight({ kind: 'dark', marketId: 9000000001, at: '2026-12-10T12:00:00Z' }, NOW);
    expect(daylightAt(42, NOW)).toBeNull();
    expect(daylightAt(null, NOW)).toBeNull();
    const target = { marketId: 9000000001, stationName: 'Fixture Forge', systemName: SYS };
    const b = buildArrivalBriefing({ state: {}, target, daylight: daylightAt(9000000001, NOW), now: NOW });
    expect(b.daylight).toMatchObject({ body: '1', state: 'unknown', last: { kind: 'dark', at: '2026-12-10T12:00:00.000Z' } });
    expect(buildArrivalBriefing({ state: {}, target, now: NOW }).daylight).toBeNull();
  });

  it('the other button a moment later at the same place takes the first tap\'s place: a slip of the finger', () => {
    read();
    pos = { lat: 0, lon: 20, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    const first = markDaylight({ kind: 'light' }, NOW);
    expect(first.replaced).toBeNull();
    const second = markDaylight({ kind: 'dark' }, NOW + 40000);
    expect(second.replaced).toMatchObject({ id: first.mark.id, kind: 'light' });
    expect(second.mark).toMatchObject({ kind: 'dark', replaced: 'light' });
    expect(daylightHeld().marks.map((m) => m.kind)).toEqual(['dark']);
    expect(onFile().marks).toHaveLength(1);
    // The card says so, and the place is not read as one seen both ways.
    expect(daylightSnapshot(NOW + 60000).here.last).toMatchObject({ kind: 'dark', replaced: 'light' });
    expect(daylightDiagnostics(`${SYS} 1`).onePlaceSeenBothWays).toBe(false);
  });

  it('after that moment, or at another place, or told of afterwards, both marks stand', () => {
    read();
    pos = { lat: 0, lon: 20, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    markDaylight({ kind: 'light' }, NOW);
    // The same button again changes nothing about the first.
    expect(markDaylight({ kind: 'light' }, NOW + 20000).replaced).toBeNull();
    // Another place on the body, the other button, a moment later.
    pos = { lat: 0, lon: 110, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    expect(markDaylight({ kind: 'dark' }, NOW + 30000).replaced).toBeNull();
    // The first place again, once the moment has passed: the light has changed there.
    pos = { lat: 0, lon: 20, body: `${SYS} 1`, radius: 2.0e6, altitude: 0 };
    expect(markDaylight({ kind: 'dark' }, NOW + 20000 + SLIP_MS + 1000).replaced).toBeNull();
    // A landing told of afterwards never takes a tap's place, however near in time.
    expect(markDaylight({ kind: 'light', marketId: 9000000001, at: new Date(NOW + 20000 + SLIP_MS + 2000).toISOString() }, NOW + 10 * HOUR).replaced).toBeNull();
    expect(daylightHeld().marks.map((m) => m.kind)).toEqual(['light', 'light', 'dark', 'dark', 'light']);
    expect(daylightDiagnostics(`${SYS} 1`).onePlaceSeenBothWays).toBe(true);
  });

  it('for checking: every way the light could move, and where each kept way puts the sun', () => {
    read();
    markDaylight({ kind: 'light', marketId: 9000000001, at: '2026-12-10T11:40:00Z' }, NOW);
    markDaylight({ kind: 'dark', marketId: 9000000001, at: '2026-12-10T12:00:00Z' }, NOW);
    const d = daylightDiagnostics(`${SYS} 1`);
    expect(d.ways).toHaveLength(4);
    expect(d.ways[0]).toMatchObject({ level: 1, still: false, tiltDeg: 0, creepDegPerDay: 0 });
    expect(d.kept.length).toBeGreaterThanOrEqual(2);
    for (const k of d.kept) {
      expect(k).toMatchObject({ still: false, used: 2, leftOut: 0 });
      // A sunset seen at longitude 20 on the equator: the sun is a quarter turn away, on one side or the other.
      expect(k.sun.lon).toHaveLength(1);
      const off = Math.abs(((k.sun.lon[0].mid - 20 + 540) % 360) - 180);
      expect(off).toBeGreaterThan(80);
      expect(off).toBeLessThan(100);
      expect(k.sun.lon[0].half).toBeLessThan(10);
    }
    expect(d.marksOnBody).toHaveLength(2);
  });
});
