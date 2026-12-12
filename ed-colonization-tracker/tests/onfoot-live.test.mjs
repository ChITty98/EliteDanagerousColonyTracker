// The live walk map (1.90.0) and the key codes on the on-foot picture (1.91.0): what the server hands the cards, and
// the arithmetic the map is framed with. Every name here is a fixture.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initOnFoot, ingestOnFootBatch, onFootSnapshot, onFootLive, touchOnFoot } from '../server/journal/onFoot.js';
import { frameWalk, scaleBar, metresApart, bearingTo, sayMetres, compassWord, EARLIER_REACH_M } from '../src/features/onfoot/walkGeometry.ts';

const BODY = 'Fixture System 2 f';
const day = (d) => (hms) => `2026-11-${d}T${hms}Z`;
/** One landing beside the settlement: out of the ship, one pickup, and (when `back`) back aboard and away. */
const landing = (T, { back = true } = {}) => [
  { timestamp: T('04:50:00'), event: 'Location', StarSystem: 'Fixture System', Docked: false },
  { timestamp: T('04:53:56'), event: 'ApproachSettlement', Name: 'Fixture Forge', StationFaction: { Name: 'Fixture Ring' }, StationGovernment_Localised: 'Anarchy', StationEconomies: [{ Name_Localised: 'Industrial' }], BodyName: BODY, Latitude: 59.969, Longitude: -29.128 },
  { timestamp: T('04:55:24'), event: 'Touchdown', PlayerControlled: true, Body: BODY, Latitude: 59.9733, Longitude: -29.1359, NearestDestination: 'Fixture Forge' },
  { timestamp: T('04:55:29'), event: 'Disembark', SRV: false, Taxi: false, StarSystem: 'Fixture System', Body: BODY, OnStation: false, OnPlanet: true },
  { timestamp: T('05:09:01'), event: 'CollectItems', Name: 'encryptedmemorychip', Name_Localised: 'Encrypted Memory Chip', Type: 'Component', OwnerID: 0, Count: 1, Stolen: true },
  { timestamp: T('05:09:01'), event: 'BackpackChange', Added: [{ Name: 'encryptedmemorychip', Name_Localised: 'Encrypted Memory Chip', OwnerID: 0, Count: 1, Type: 'Component' }] },
  ...(back ? [
    { timestamp: T('05:30:19'), event: 'Embark', SRV: false, Taxi: false, StarSystem: 'Fixture System', Body: BODY },
    { timestamp: T('05:30:31'), event: 'Liftoff', PlayerControlled: true, Body: BODY },
  ] : []),
];

describe('the walk in progress', () => {
  let dir; let journals; let pushed; let where; let codes; let asked;
  // The tracker's breadcrumbs: two points on each day a walk was made.
  const track = (body, from, to) => [
    { at: '2026-11-17T05:00:00Z', lat: 59.9720, lon: -29.1340 }, { at: '2026-11-17T05:09:00Z', lat: 59.9700, lon: -29.1300 },
    { at: '2026-11-20T05:00:00Z', lat: 59.9725, lon: -29.1345 }, { at: '2026-11-20T05:09:00Z', lat: 59.9695, lon: -29.1290 },
  ].filter((p) => body === BODY && p.at >= from && p.at <= to);
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onfoot-live-app-')); journals = fs.mkdtempSync(path.join(os.tmpdir(), 'onfoot-live-journals-'));
    pushed = []; asked = [];
    where = { lat: 59.9697, lon: -29.1287, heading: 135, body: BODY, onFoot: true, inSrv: false };
    codes = null;
    initOnFoot(dir, journals, { broadcastEvent: (e) => pushed.push(e), track, liveRadius: () => 1_500_000, position: () => where, codes: (place, system) => { asked.push([place, system]); return codes; } });
  });

  it('nobody on the ground: nothing', () => {
    expect(onFootLive()).toBeNull();
    ingestOnFootBatch({ allEvents: landing(day('17')), catchUp: true }); // a whole visit, finished
    expect(onFootLive()).toBeNull();
    expect(onFootSnapshot().codes).toBeNull();
  });

  it('on the ground: the track so far, the marks, and where the commander stands with the way they face', () => {
    ingestOnFootBatch({ allEvents: landing(day('20'), { back: false }), catchUp: true });
    const live = onFootLive();
    expect(live.visit).toMatchObject({ place: 'Fixture Forge', body: BODY, end: null });
    expect(live.points).toEqual([{ at: '2026-11-20T05:00:00Z', lat: 59.9725, lon: -29.1345 }, { at: '2026-11-20T05:09:00Z', lat: 59.9695, lon: -29.1290 }]);
    expect(live.marks.map((m) => m.kind)).toEqual(['landing', 'settlement', 'pickup']);
    expect(live.here).toEqual({ lat: 59.9697, lon: -29.1287, heading: 135, inSrv: false });
    expect(live.earlier).toEqual([]);
  });

  it('earlier visits to the same settlement come with their tracks and pickup spots, and nothing else of theirs', () => {
    ingestOnFootBatch({ allEvents: [...landing(day('17')), ...landing(day('20'), { back: false })], catchUp: true });
    const live = onFootLive();
    expect(live.earlier).toHaveLength(1);
    expect(live.earlier[0].start).toBe('2026-11-17T04:55:29Z');
    expect(live.earlier[0].points).toEqual([{ at: '2026-11-17T05:00:00Z', lat: 59.9720, lon: -29.1340 }, { at: '2026-11-17T05:09:00Z', lat: 59.9700, lon: -29.1300 }]);
    expect(live.earlier[0].marks.map((m) => m.kind)).toEqual(['pickup']); // not where the ship stood that day, nor the centre again
    expect(live.points.every((p) => p.at.startsWith('2026-11-20'))).toBe(true);
  });

  it('a position on another body, or of the ship in flight, is not the walk', () => {
    ingestOnFootBatch({ allEvents: landing(day('20'), { back: false }), catchUp: true });
    where = { ...where, body: 'Fixture System 3' };
    expect(onFootLive().here).toBeNull();
    where = { lat: 59.97, lon: -29.13, heading: 10, body: BODY, onFoot: false, inSrv: false };
    expect(onFootLive().here).toBeNull();
    where = { lat: 59.97, lon: -29.13, heading: null, body: BODY, onFoot: false, inSrv: true };
    expect(onFootLive().here).toEqual({ lat: 59.97, lon: -29.13, heading: null, inSrv: true });
    where = null;
    expect(onFootLive().here).toBeNull();
  });

  it('the key codes on file for the settlement ride on the picture, and a new reading is told to the page', async () => {
    ingestOnFootBatch({ allEvents: landing(day('20'), { back: false }), catchUp: true });
    expect(onFootSnapshot().codes).toBeNull();
    expect(asked[asked.length - 1]).toEqual(['Fixture Forge', 'Fixture System']);
    codes = { name: 'Fixture Forge', system: 'Fixture System', rooms: [{ building: 'INDUSTRIAL PRODUCTION', room: 'PROCESSING', at: '2026-11-20T05:10:00Z', lockers: [{ name: 'INDUSTRIAL LOCKER 3', code: '5402', at: '2026-11-20T05:10:00Z' }] }] };
    expect(onFootSnapshot().codes).toBeNull(); // the picture is kept until something says it changed
    pushed.length = 0;
    touchOnFoot();
    expect(onFootSnapshot().codes.rooms[0].lockers[0].code).toBe('5402');
    await new Promise((r) => setTimeout(r, 500));
    expect(pushed).toEqual([expect.objectContaining({ type: 'onfoot_update' })]);
  });
});

describe('framing the walk', () => {
  const BOX = { W: 640, H: 380, PAD: 28 };
  const R = 1_500_000; // metres
  const m2deg = (m) => m / (R * Math.PI / 180);
  const at = (north, east) => ({ lat: north === 0 ? 0 : m2deg(north), lon: east === 0 ? 0 : m2deg(east) }); // on the equator: a metre east is a metre of longitude
  const pt = (north, east, t = '2026-11-20T05:00:00Z') => ({ at: t, ...at(north, east) });
  const mark = (kind, north, east) => ({ kind, label: kind, at: '2026-11-20T05:00:00Z', ...at(north, east) });

  it('nothing to draw: no frame', () => {
    expect(frameWalk({ points: [], marks: [], radius: R }, BOX)).toBeNull();
  });

  it('north is up and east is right, and everything of this visit is inside the picture', () => {
    const f = frameWalk({ points: [pt(0, 0), pt(100, 0), pt(100, 200)], marks: [mark('landing', -50, -50)], here: { ...at(120, 220), heading: 90, inSrv: false }, radius: R }, BOX);
    expect(f.metric).toBe(true);
    expect(f.sy(at(100, 0))).toBeLessThan(f.sy(at(0, 0)));   // further north is higher up
    expect(f.sx(at(0, 200))).toBeGreaterThan(f.sx(at(0, 0))); // further east is further right
    for (const p of [at(0, 0), at(100, 200), at(-50, -50), at(120, 220)]) {
      expect(f.sx(p)).toBeGreaterThanOrEqual(BOX.PAD - 0.01); expect(f.sx(p)).toBeLessThanOrEqual(BOX.W - BOX.PAD + 0.01);
      expect(f.sy(p)).toBeGreaterThanOrEqual(BOX.PAD - 0.01); expect(f.sy(p)).toBeLessThanOrEqual(BOX.H - BOX.PAD + 0.01);
    }
    // one scale both ways: 100 m north is as long on the picture as 100 m east
    expect(Math.abs((f.sy(at(0, 0)) - f.sy(at(100, 0))) - (f.sx(at(0, 100)) - f.sx(at(0, 0))))).toBeLessThan(0.01);
  });

  it('a single spot is not blown up past a few paces', () => {
    const f = frameWalk({ points: [], marks: [], here: { ...at(0, 0), heading: null, inSrv: false }, radius: R }, BOX);
    expect(f.scale).toBeCloseTo((BOX.H - 2 * BOX.PAD) / 30, 5); // 30 m across the shorter side
    expect(f.sx(at(0, 0))).toBeCloseTo(BOX.W / 2, 5);
  });

  it('an earlier walk widens the picture only near the settlement', () => {
    const own = { points: [pt(0, 0), pt(40, 0)], marks: [mark('settlement', 0, 0)], radius: R };
    const alone = frameWalk(own, BOX);
    const near = frameWalk({ ...own, earlier: [{ id: 'a', start: 'x', points: [pt(0, 300)], marks: [] }] }, BOX);
    const far = frameWalk({ ...own, earlier: [{ id: 'b', start: 'x', points: [pt(0, EARLIER_REACH_M + 1500)], marks: [] }] }, BOX);
    expect(near.scale).toBeLessThan(alone.scale);       // 300 m off: drawn inside the picture
    expect(far.scale).toBeCloseTo(alone.scale, 8);      // 2 km off: the picture is not shrunk for it
  });

  it('with no size on file there is no scale bar, and the picture still frames the walk', () => {
    const f = frameWalk({ points: [{ at: 'a', lat: 10, lon: 20 }, { at: 'b', lat: 10.001, lon: 20.002 }], marks: [], radius: null }, BOX);
    expect(f.metric).toBe(false);
    expect(scaleBar(f)).toBeNull();
    expect(f.sx({ lat: 10, lon: 20.002 })).toBeGreaterThan(f.sx({ lat: 10, lon: 20 }));
  });

  it('the scale bar is the round length nearest 120 units of the picture', () => {
    const f = frameWalk({ points: [pt(0, 0), pt(0, 584)], marks: [], radius: R }, BOX); // 584 m across 584 units: 1 unit a metre
    expect(f.scale).toBeCloseTo(1, 5);
    expect(scaleBar(f)).toBe(100);
  });

  it('how far, and which way', () => {
    expect(metresApart(at(0, 0), at(300, 400), R)).toBeCloseTo(500, 0);
    expect(metresApart(at(0, 0), at(300, 400), null)).toBeNull();
    expect(bearingTo(at(0, 0), at(100, 0))).toBe(0);
    expect(bearingTo(at(0, 0), at(0, 100))).toBe(90);
    expect(bearingTo(at(0, 0), at(-100, 0))).toBe(180);
    expect(bearingTo(at(0, 0), at(0, -100))).toBe(270);
    expect(sayMetres(84.4)).toBe('84 m');
    expect(sayMetres(1260)).toBe('1.3 km');
  });

  it('a heading as a compass word, whether the game gives it from 0 to 359 or, on foot, from -180 to 180', () => {
    expect([0, 44, 90, 135, 180, 225, 270, 315, 359].map(compassWord)).toEqual(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'N']);
    expect([-58, -90, -135, -180, -1, -45].map(compassWord)).toEqual(['NW', 'W', 'SW', 'S', 'N', 'NW']); // -58 was read off a real walk
    expect(compassWord(360)).toBe('N');
  });
});
