import { describe, it, expect } from 'vitest';
import {
  figuresFromScan, figuresFromBary, hypothesesFor, fitMarks, judge, estimate, hourAngle, dipOf, degreesApart, sunOf, EDGE_DEG,
} from '../server/journal/daylightModel.js';

// Light or dark at a place (1.95.0). The arithmetic is tested against worlds made here: a body turns, a star goes
// round, and each mark is what the sky really was at that place and time. Whatever the model then says of any
// place, it must be right or say it does not know.

const DEG = 180 / Math.PI;
const DAY = 86400000;
const T0 = Date.parse('2026-12-01T00:00:00Z');

/** A seeded dice, so a failing world can be made again. */
function dice(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** How far the star's true direction runs ahead of its mean, in degrees, on an orbit of eccentricity e at mean anomaly M (radians). */
function leadOf(e, M) {
  if (!e) return 0;
  let E = M;
  for (let i = 0; i < 30; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  let d = (nu - M) * DEG; d = ((d + 180) % 360 + 360) % 360 - 180;
  return d;
}

/**
 * A world, worked out as it would really be: the body turns once in `turn` seconds about an axis tipped `tilt`
 * degrees from the path the star takes round it; the star goes round that path once in `T` seconds, on an orbit of
 * eccentricity `ecc`, the same way the body turns (sense 1) or against it (-1). The game counts longitude whichever
 * way makes the lit side run toward higher longitudes (dir 1) or lower (-1). `season` is where on its path the star
 * is at the start, in radians from where it crosses the equator.
 */
function world({ turn, T, sense, dir, phase = 0, tilt = 0, ecc = 0, season = 0.7 }) {
  const flip = sense === 1 ? -dir : dir;
  const tip = tilt / DEG;
  const sun = (t) => {
    const s = (t - T0) / 1000;
    const M = (2 * Math.PI * s) / T + 1.1;
    const L = M + leadOf(ecc, M % (2 * Math.PI)) / DEG + season;                 // where the star is along its path
    const decl = Math.asin(Math.sin(tip) * Math.sin(L)) * DEG;                    // how far north of the equator
    const ra = Math.atan2(Math.sin(L) * Math.cos(tip), Math.cos(L)) * DEG;        // and how far round it
    return { lon: phase + flip * (ra - sense * (360 * s) / turn), decl };
  };
  const altitude = (lat, lon, t) => {
    const at = sun(t);
    const p = lat / DEG; const d = at.decl / DEG; const h = (lon - at.lon) / DEG;
    return Math.asin(Math.max(-1, Math.min(1, Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h)))) * DEG;
  };
  const mark = (place, t) => ({ at: t, lat: place.lat, lon: place.lon, kind: altitude(place.lat, place.lon, t) > 0 ? 'light' : 'dark' });
  /** The next moment after `t` that the light changes at a place. */
  const nextChange = (place, t, stepMs = 20000) => { const was = altitude(place.lat, place.lon, t) > 0; let x = t; while ((altitude(place.lat, place.lon, x) > 0) === was) x += stepMs; return x; };
  return { altitude, mark, sun, nextChange };
}

const scan = (o) => figuresFromScan({ event: 'Scan', timestamp: '2026-12-01T00:00:00Z', ...o });
const system = (...list) => new Map(list.map((f) => [f.id, f]));

// Fixture System: one star, a planet that turns in 100,000 s and goes round in 5,000,000 s, tilted 0.2 radians.
const STAR = scan({ BodyID: 0, BodyName: 'Fixture System', StarType: 'F', Radius: 7.0e8, RotationPeriod: 200000 });
const PLANET = scan({ BodyID: 3, BodyName: 'Fixture System 1', Parents: [{ Star: 0 }], RotationPeriod: 100000, TidalLock: false, AxialTilt: 0.2, OrbitalPeriod: 5000000, SemiMajorAxis: 1.0e11, Eccentricity: 0, OrbitalInclination: 1.5, Radius: 2.0e6 });
// A moon that keeps one face to a small star, which shares a centre (id 21) that goes round the main star.
const DWARF = scan({ BodyID: 22, BodyName: 'Fixture System 2', StarType: 'Y', Parents: [{ Null: 21 }, { Star: 0 }], Radius: 6.0e7, RotationPeriod: 90000, OrbitalPeriod: 900000, SemiMajorAxis: 6.0e8, Eccentricity: 0, OrbitalInclination: 0 });
const MOON = scan({ BodyID: 30, BodyName: 'Fixture System 2 f', Parents: [{ Star: 22 }, { Null: 21 }, { Star: 0 }], RotationPeriod: 1388500, TidalLock: true, AxialTilt: 0, OrbitalPeriod: 1388430, SemiMajorAxis: 4.86e9, Eccentricity: 0, OrbitalInclination: 0, Radius: 2.9e6 });
const PAIR = figuresFromBary({ event: 'ScanBaryCentre', BodyID: 21, OrbitalPeriod: 3.2e8, SemiMajorAxis: 8.4e11, Eccentricity: 0, OrbitalInclination: 0 });

describe('what a scan says', () => {
  it('reads the turn, the orbit and what the body circles, nearest first', () => {
    expect(MOON.parents).toEqual([{ kind: 'Star', id: 22 }, { kind: 'Null', id: 21 }, { kind: 'Star', id: 0 }]);
    expect(MOON).toMatchObject({ id: 30, rot: 1388500, tidal: true, period: 1388430, sma: 4.86e9, star: false });
    expect(STAR).toMatchObject({ star: true, parents: [] });
  });

  it('a later, thinner scan keeps what the fuller one gave', () => {
    const again = figuresFromScan({ event: 'Scan', BodyID: 30, BodyName: 'Fixture System 2 f', RotationPeriod: 1388500 }, MOON);
    expect(again.tidal).toBe(true);
    expect(again.parents).toEqual(MOON.parents);
    expect(again.period).toBe(1388430);
  });
});

describe('the ways the light could move', () => {
  it('a planet of one star: with its orbit or against it, toward higher longitudes or lower', () => {
    const { hyps, why } = hypothesesFor(PLANET, system(STAR, PLANET));
    expect(why).toBeNull();
    expect(hyps).toHaveLength(4);
    const days = [...new Set(hyps.map((h) => Math.round(360 / Math.abs(h.rate))))].sort((a, b) => a - b);
    expect(days).toEqual([Math.round(1 / (1 / 100000 + 1 / 5000000)), Math.round(1 / (1 / 100000 - 1 / 5000000))]);
    expect(hyps.every((h) => h.level === 1 && !h.still)).toBe(true);
    expect(hyps[0].dmax).toBeCloseTo(0.2 * DEG, 5);          // the tilt, and nothing else for the star it circles
    expect(hyps[0].extra).toBeCloseTo(Math.asin(7.0e8 / 1.0e11) * DEG, 5); // the star's disc
    // On a round orbit the star still runs ahead of and behind its mean, seen from a tilted body: by the tilt alone.
    expect(hyps[0].lead).toBeCloseTo(Math.asin(Math.tan(0.1) ** 2) * DEG, 6);
    expect(hyps[0].drate).toBeCloseTo(Math.sin(0.2) * (360 / 5000000), 12); // and its height changes this fast at most
    expect(hyps[0].creep).toBe(0);
  });

  it('a turn and an orbit that differ by a hair: the light is still, and what it creeps is kept', () => {
    // As the game gives a locked moon: its turn a twenty-thousandth longer than its orbit.
    const moon = scan({ BodyID: 25, BodyName: 'Fixture System 2 a', Parents: [{ Star: 22 }, { Null: 21 }, { Star: 0 }], RotationPeriod: 65963.35, TidalLock: true, AxialTilt: -0.1166, OrbitalPeriod: 65960.09, SemiMajorAxis: 6.375e8, Eccentricity: 0.00006, OrbitalInclination: -0.0086, Radius: 2.96e6 });
    const { hyps } = hypothesesFor(moon, system(STAR, DWARF, moon, PAIR));
    const still = hyps.filter((h) => h.still);
    expect(still).toHaveLength(1);
    expect(still[0].rate).toBe(0);
    expect(still[0].creep * 86400).toBeCloseTo(360 * 86400 * (1 / 65960.09 - 1 / 65963.35), 6); // about a fiftieth of a degree a day
    expect(hyps.filter((h) => !h.still)).toHaveLength(4);
  });

  it('a planet that keeps one face to its only star: the light never moves', () => {
    const locked = scan({ BodyID: 4, BodyName: 'Fixture System 2', Parents: [{ Star: 0 }], RotationPeriod: 300000, TidalLock: true, AxialTilt: 0, OrbitalPeriod: 300000, SemiMajorAxis: 2.0e10, Eccentricity: 0, Radius: 1.0e6 });
    const { hyps } = hypothesesFor(locked, system(STAR, locked));
    expect(hyps).toHaveLength(1);
    expect(hyps[0]).toMatchObject({ rate: 0, still: true, level: 1 });
  });

  it('a moon locked to a small star in a pair: never moving, or the far star going round four ways', () => {
    const { hyps } = hypothesesFor(MOON, system(STAR, DWARF, MOON, PAIR));
    expect(hyps.filter((h) => h.still)).toHaveLength(1);
    const far = hyps.filter((h) => h.level === 3);
    expect(far).toHaveLength(4);
    expect(hyps).toHaveLength(5);
    // The far star's direction sways by the size of the orbits below it, seen from that far.
    expect(far[0].extra).toBeGreaterThan(Math.asin((4.86e9 + 6.0e8) / 8.4e11) * DEG);
    expect(far[0].extra).toBeLessThan(1);
  });

  it('says which orbit is not on file when a pair\'s shared centre was never scanned', () => {
    const r = hypothesesFor(MOON, system(STAR, DWARF, MOON));
    expect(r.hyps).toEqual([]);
    expect(r.why).toBe('missing-scan');
    expect(r.missing).toEqual([{ id: 21, kind: 'Null', name: null }]);
  });

  it('says why when the scan cannot carry an estimate at all', () => {
    expect(hypothesesFor(null, system()).why).toBe('no-scan');
    expect(hypothesesFor(scan({ BodyID: 9, Parents: [{ Star: 0 }] }), system(STAR)).why).toBe('no-rotation');
    expect(hypothesesFor(scan({ BodyID: 9, RotationPeriod: 5000 }), system(STAR)).why).toBe('no-parents');
    expect(hypothesesFor(scan({ BodyID: 9, RotationPeriod: 5000, Parents: [{ Null: 1 }], OrbitalPeriod: 9000, SemiMajorAxis: 1e9 }), system()).why).toBe('no-star');
  });

  it('a body said to be locked whose turn and orbit differ in length is tried both ways', () => {
    const planet = scan({ BodyID: 6, BodyName: 'Fixture System 3', Parents: [{ Star: 0 }], RotationPeriod: 80000, OrbitalPeriod: 9000000, SemiMajorAxis: 2.0e11, Eccentricity: 0, Radius: 6.0e7 });
    const moon = scan({ BodyID: 7, BodyName: 'Fixture System 3 a', Parents: [{ Planet: 6 }, { Star: 0 }], RotationPeriod: 352425.46875, TidalLock: true, AxialTilt: 0.479157, OrbitalPeriod: 344902.9375, SemiMajorAxis: 89655728, Eccentricity: 0, OrbitalInclination: 4.566576, Radius: 2011975.25 });
    const { hyps } = hypothesesFor(moon, system(STAR, planet, moon));
    expect([...new Set(hyps.map((h) => h.turn))].sort((a, b) => a - b)).toEqual([344902.9375, 352425.46875]);
    expect(hyps).toHaveLength(8);
  });
});

describe('the arithmetic of the horizon', () => {
  it('how far from noon the sun stands at a height: by the latitude and the season', () => {
    expect(hourAngle(0, 0, 0)).toBeCloseTo(90, 6);
    expect(hourAngle(0, 0, 2)).toBeCloseTo(88, 6);
    expect(hourAngle(60, 0, 2)).toBeCloseTo(Math.acos(Math.sin(2 / DEG) / Math.cos(60 / DEG)) * DEG, 6);
    expect(hourAngle(45, -23, 0)).toBeCloseTo(Math.acos(Math.tan(45 / DEG) * Math.tan(23 / DEG)) * DEG, 6); // the short day
    expect(hourAngle(45, 23, 0)).toBeCloseTo(180 - Math.acos(Math.tan(45 / DEG) * Math.tan(23 / DEG)) * DEG, 6); // the long one
    expect(hourAngle(80, -23, 0)).toBe(0);   // the sun does not rise there in that season
    expect(hourAngle(80, 23, 0)).toBe(180);  // and does not set in the other
  });

  it('from a height the sun is seen past the edge of the dark', () => {
    expect(dipOf(0, 1e6)).toBe(0);
    expect(dipOf(1000, 1e6)).toBeCloseTo(Math.acos(1e6 / 1.001e6) * DEG, 9);
    expect(dipOf(null, null)).toBe(0);
  });

  it('measures the ground between two places', () => {
    expect(degreesApart({ lat: 0, lon: 0 }, { lat: 0, lon: 90 })).toBeCloseTo(90, 6);
    expect(degreesApart({ lat: 10, lon: 20 }, { lat: 10, lon: 20 })).toBe(0);
  });
});

describe('light or dark from marks', () => {
  const planetWays = () => hypothesesFor(PLANET, system(STAR, PLANET)).hyps;
  const A = { lat: 10, lon: 20 }; const B = { lat: -35, lon: 140 }; const C = { lat: 50, lon: -100 };

  it('with no marks, or no way to go on, nothing is said', () => {
    expect(estimate({ hyps: planetWays(), marks: [], lat: 0, lon: 0, at: T0 })).toMatchObject({ state: 'unknown', why: 'no-marks' });
    expect(estimate({ hyps: [], marks: [{ at: T0, lat: 0, lon: 0, kind: 'dark' }], lat: 0, lon: 0, at: T0 })).toMatchObject({ state: 'unknown', why: 'no-marks' });
  });

  it('one mark alone says nothing of later: the sun may have been at the edge', () => {
    const w = world({ turn: 100000, T: 5000000, sense: 1, dir: 1, tilt: 11 });
    const r = estimate({ hyps: planetWays(), marks: [w.mark(A, T0)], lat: A.lat, lon: A.lon, at: T0 + 3600000 });
    expect(r.state).toBe('unknown');
    expect(r.ways).toBe(4);
  });

  it('a light mark and a dark mark close together fix the cycle at that place', () => {
    const w = world({ turn: 100000, T: 5000000, sense: 1, dir: 1, phase: 20 }); // no tilt: the sun rides the equator
    const E = { lat: 0, lon: 20 };
    // Find the next sunset at E, then mark ten minutes either side of it.
    let ts = T0; while (!(w.altitude(E.lat, E.lon, ts) > 0 && w.altitude(E.lat, E.lon, ts + 60000) <= 0)) ts += 60000;
    const ways = hypothesesFor({ ...PLANET, tilt: 0 }, system(STAR, PLANET)).hyps;
    const fitted = fitMarks(ways, [w.mark(E, ts - 600000), w.mark(E, ts + 660000)]);
    expect(fitted.flipped).toBe(true);
    const night = judge(fitted, E.lat, E.lon, ts + 20000000);
    expect(night.state).toBe('dark');
    expect(night.change.to).toBe('light');
    // The real sunrise falls between "may begin" and "has begun by".
    let rise = ts + 120000; while (!(w.altitude(E.lat, E.lon, rise) > 0)) rise += 60000;
    expect(Date.parse(night.change.from)).toBeLessThanOrEqual(rise);
    expect(Date.parse(night.change.by)).toBeGreaterThanOrEqual(rise);
    expect(Date.parse(night.change.by) - Date.parse(night.change.from)).toBeLessThan(0.2 * 102041 * 1000);
    // A day there is one of two lengths, 4% apart: not said until the marks choose.
    expect(night.dayHours).toBeNull();
  });

  for (const [name, cfg, seed] of [
    ['with its orbit, lit side toward higher longitudes', { sense: 1, dir: 1, phase: 77 }, 11],
    ['against its orbit, lit side toward lower longitudes', { sense: -1, dir: -1, phase: 301 }, 12],
    ['a tilted body on an orbit that is not round', { sense: 1, dir: -1, phase: 5, tilt: 11, ecc: 0.05 }, 13],
  ]) {
    it(`never calls a place wrong, and comes to know the marked places (${name})`, () => {
      const rnd = dice(seed);
      const w = world({ turn: 100000, T: 5000000, ...cfg });
      const body = { ...PLANET, ecc: cfg.ecc || 0 };
      const ways = hypothesesFor(body, system(STAR, body)).hyps;
      const marks = [];
      for (const place of [A, B, C]) for (let i = 0; i < 40; i++) marks.push(w.mark(place, T0 + rnd() * 10 * DAY));
      const fitted = fitMarks(ways, marks);
      expect(fitted.marksLeftOut).toBe(0);
      let sure = 0; let asked = 0;
      for (let i = 0; i < 600; i++) {
        const place = i % 2 ? [A, B, C][i % 3] : { lat: -60 + rnd() * 120, lon: -180 + rnd() * 360 };
        const t = T0 + 10 * DAY + rnd() * 3 * DAY;
        const r = judge(fitted, place.lat, place.lon, t);
        const alt = w.altitude(place.lat, place.lon, t);
        asked += 1;
        if (r.state === 'unknown') continue;
        sure += 1;
        expect(r.state === 'light' ? alt > 0 : alt < 0, `${r.state} at ${JSON.stringify(place)} with the sun at ${alt.toFixed(2)}`).toBe(true);
      }
      expect(sure / asked).toBeGreaterThan(0.5);
    });
  }

  it('marks at one place cannot say which way round the light runs, so another longitude stays unknown', () => {
    const rnd = dice(21);
    const w = world({ turn: 100000, T: 5000000, sense: 1, dir: 1, phase: 40 });
    const ways = hypothesesFor({ ...PLANET, tilt: 0 }, system(STAR, PLANET)).hyps;
    const E = { lat: 0, lon: 20 };
    const marks = []; for (let i = 0; i < 60; i++) marks.push(w.mark(E, T0 + rnd() * 6 * DAY));
    const fitted = fitMarks(ways, marks);
    expect(fitted.kept.length).toBeGreaterThanOrEqual(2);
    let sureHere = 0; let sureThere = 0;
    for (let i = 0; i < 200; i++) {
      const t = T0 + 6 * DAY + rnd() * DAY;
      const here = judge(fitted, E.lat, E.lon, t);
      if (here.state !== 'unknown') { sureHere += 1; expect(here.state === 'light').toBe(w.altitude(E.lat, E.lon, t) > 0); }
      const there = judge(fitted, 0, 110, t);
      if (there.state !== 'unknown') { sureThere += 1; expect(there.state === 'light').toBe(w.altitude(0, 110, t) > 0); }
    }
    expect(sureHere).toBeGreaterThan(100);
    expect(sureThere).toBeLessThan(sureHere);
  });

  it('a moon locked to a small star: the far star lights it, and one place marked both ways settles that', () => {
    const rnd = dice(31);
    const ways = hypothesesFor(MOON, system(STAR, DWARF, MOON, PAIR)).hyps;
    const w = world({ turn: 1388500, T: 3.2e8, sense: 1, dir: 1, phase: 200 });
    const port = { lat: 12, lon: -48 };
    // One mark: "never moves" is still open, and under it the place stays what it was marked.
    const first = fitMarks(ways, [w.mark(port, T0)]);
    expect(first.kept.some((f) => f.h.still)).toBe(true);
    expect(judge(first, port.lat, port.lon, T0 + 40 * DAY).state).toBe('unknown');
    // Marks at each landing over forty days: both light and dark have been seen there.
    const marks = []; for (let i = 0; i < 50; i++) marks.push(w.mark(port, T0 + rnd() * 40 * DAY));
    const fitted = fitMarks(ways, marks);
    expect(fitted.flipped).toBe(true);
    expect(fitted.kept.every((f) => !f.h.still)).toBe(true);
    let sure = 0;
    for (let i = 0; i < 300; i++) {
      const t = T0 + 40 * DAY + rnd() * 20 * DAY;
      const r = judge(fitted, port.lat, port.lon, t);
      if (r.state === 'unknown') continue;
      sure += 1;
      expect(r.state === 'light').toBe(w.altitude(port.lat, port.lon, t) > 0);
    }
    expect(sure).toBeGreaterThan(180);
    // All four ways left give a day within a fraction of one length: it can be said.
    expect(judge(fitted, port.lat, port.lon, T0 + 41 * DAY).dayHours).toBeCloseTo(1388500 / 3600, -1);
  });

  it('where the light never moves, a marked place is what it was marked, and the rest follows from several places', () => {
    const locked = scan({ BodyID: 4, BodyName: 'Fixture System 2', Parents: [{ Star: 0 }], RotationPeriod: 300000, TidalLock: true, AxialTilt: 0, OrbitalPeriod: 300000, SemiMajorAxis: 2.0e11, Eccentricity: 0, Radius: 1.0e6 });
    const ways = hypothesesFor(locked, system(STAR, locked)).hyps;
    const sunAt = 30; // the sun stands over longitude 30 for good
    const kindAt = (lon) => (Math.cos((lon - sunAt) / DEG) > 0 ? 'light' : 'dark');
    const one = fitMarks(ways, [{ at: T0, lat: 0, lon: 0, kind: 'light' }]);
    expect(judge(one, 0, 0, T0 + 300 * DAY)).toMatchObject({ state: 'light', still: true, change: null });
    expect(judge(one, 0, 80, T0).state).toBe('unknown');
    const many = fitMarks(ways, [0, 60, 150, -90].map((lon, i) => ({ at: T0 + i * 1000, lat: 0, lon, kind: kindAt(lon) })));
    expect(judge(many, 0, 30, T0 + DAY).state).toBe('light');
    expect(judge(many, 0, -150, T0 + DAY).state).toBe('dark');
    expect(judge(many, 0, 118, T0 + DAY).state).toBe('unknown'); // too near the edge of the light to call
  });

  it('a mark that cannot be true with the newer ones is left out and counted', () => {
    const w = world({ turn: 100000, T: 5000000, sense: 1, dir: 1, phase: 20 });
    const ways = hypothesesFor({ ...PLANET, tilt: 0 }, system(STAR, PLANET)).hyps;
    const E = { lat: 0, lon: 20 };
    const rnd = dice(41);
    const marks = []; for (let i = 0; i < 40; i++) marks.push(w.mark(E, T0 + DAY + rnd() * 5 * DAY));
    // An old mark made the wrong way round at local noon or midnight.
    let noon = T0; while (w.altitude(E.lat, E.lon, noon) < 80) noon += 60000;
    marks.push({ at: noon, lat: E.lat, lon: E.lon, kind: 'dark' });
    expect(fitMarks(ways, marks).marksLeftOut).toBe(1);
  });

  it('too near a pole for the body\'s tilt, nothing is said', () => {
    const w = world({ turn: 100000, T: 5000000, sense: 1, dir: 1, tilt: 11 });
    const marks = [w.mark(A, T0), w.mark(A, T0 + 30000000), w.mark(A, T0 + 55000000)];
    expect(estimate({ hyps: planetWays(), marks, lat: 85, lon: 0, at: T0 + DAY })).toMatchObject({ state: 'unknown', why: 'pole' });
  });

  it('gives the slack it promises: a place is not called light with the sun under the edge', () => {
    expect(EDGE_DEG).toBe(2);
  });
});

describe('the season, marks from up high, and a light that never moves', () => {
  // A body tipped 14.6 degrees that turns in 66,000 s; its year is long, so the season does not change in a week.
  const TIPPED = scan({ BodyID: 5, BodyName: 'Fixture System 3', Parents: [{ Star: 0 }], RotationPeriod: 66000, TidalLock: false, AxialTilt: 0.2548, OrbitalPeriod: 3.0e8, SemiMajorAxis: 3.0e11, Eccentricity: 0.05, OrbitalInclination: 0, Radius: 2.96e6 });
  const tippedWays = () => hypothesesFor(TIPPED, system(STAR, TIPPED)).hyps;
  const PORT = { lat: 55, lon: 133 }; const LODGE = { lat: -7, lon: -161 };

  it('far from the equator a sunset caught at a port gives a forecast there, and what is said holds', () => {
    const w = world({ turn: 66000, T: 3.0e8, sense: 1, dir: 1, phase: 250, tilt: 14.6, ecc: 0.05, season: 0.65 });
    // The next sunset at the port, marked half an hour before and half an hour after.
    let set = T0; while (!(w.altitude(PORT.lat, PORT.lon, set) > 0 && w.altitude(PORT.lat, PORT.lon, set + 60000) <= 0)) set += 60000;
    const fitted = fitMarks(tippedWays(), [w.mark(PORT, set - 1800000), w.mark(PORT, set + 1800000)]);
    let called = 0; const N = 220;
    for (let i = 1; i <= N; i++) {
      const t = set + 1800000 + (i / N) * 66000 * 1000;
      const r = judge(fitted, PORT.lat, PORT.lon, t);
      if (r.state === 'unknown') continue;
      called += 1;
      expect(r.state === 'light', `${r.state} with the sun at ${w.altitude(PORT.lat, PORT.lon, t).toFixed(2)}`).toBe(w.altitude(PORT.lat, PORT.lon, t) > 0);
    }
    // The season is not known from one sunset, and the port is said for more than two fifths of the turn all the same.
    expect(called / N).toBeGreaterThan(0.4);
    // Two hours into the night: dark, and the real dawn falls in the window given for it.
    const night = judge(fitted, PORT.lat, PORT.lon, set + 2 * 3600000);
    expect(night.state).toBe('dark');
    const dawn = w.nextChange(PORT, set + 2 * 3600000);
    expect(Date.parse(night.change.from)).toBeLessThanOrEqual(dawn);
    expect(Date.parse(night.change.by)).toBeGreaterThanOrEqual(dawn);
  });

  it('marks at a second latitude teach the season: the window for the port narrows', () => {
    const w = world({ turn: 66000, T: 3.0e8, sense: 1, dir: 1, phase: 250, tilt: 14.6, ecc: 0.05, season: 0.65 });
    let set = T0; while (!(w.altitude(PORT.lat, PORT.lon, set) > 0 && w.altitude(PORT.lat, PORT.lon, set + 60000) <= 0)) set += 60000;
    const port = [w.mark(PORT, set - 1800000), w.mark(PORT, set + 1800000)];
    // A sunset caught at the lodge too, where the season hardly moves the hour of it.
    let set2 = set; while (!(w.altitude(LODGE.lat, LODGE.lon, set2) > 0 && w.altitude(LODGE.lat, LODGE.lon, set2 + 60000) <= 0)) set2 += 60000;
    const lodge = [w.mark(LODGE, set2 - 900000), w.mark(LODGE, set2 + 900000)];
    const at = set2 + 3600000;
    const wide = sunOf(fitMarks(tippedWays(), port).kept[0]);
    const both = fitMarks(tippedWays(), [...port, ...lodge]);
    const narrow = sunOf(both.kept[0]);
    expect(narrow.latTo - narrow.latFrom).toBeLessThan(wide.latTo - wide.latFrom);
    // The true height of the sun is inside what is left.
    const truly = w.sun(both.ref).decl;
    expect(narrow.latFrom).toBeLessThanOrEqual(truly);
    expect(narrow.latTo).toBeGreaterThanOrEqual(truly);
    const one = judge(fitMarks(tippedWays(), port), PORT.lat, PORT.lon, at);
    const two = judge(both, PORT.lat, PORT.lon, at);
    expect(two.state).toBe(w.altitude(PORT.lat, PORT.lon, at) > 0 ? 'light' : 'dark');
    const span = (r) => Date.parse(r.change.by) - Date.parse(r.change.from);
    if (one.state !== 'unknown' && one.change && one.change.by) expect(span(two)).toBeLessThanOrEqual(span(one));
    const change = w.nextChange(PORT, at);
    expect(Date.parse(two.change.from)).toBeLessThanOrEqual(change);
    expect(Date.parse(two.change.by)).toBeGreaterThanOrEqual(change);
  });

  it('a short year and a strong tilt: never calls a place wrong', () => {
    // Four turns to the year, tipped 34 degrees, on an orbit that is not round: the sun's path shifts by the hour.
    const quick = scan({ BodyID: 6, BodyName: 'Fixture System 4', Parents: [{ Star: 0 }], RotationPeriod: 100000, TidalLock: false, AxialTilt: 0.6, OrbitalPeriod: 400000, SemiMajorAxis: 2.0e10, Eccentricity: 0.1, OrbitalInclination: 0, Radius: 2.0e6 });
    const ways = hypothesesFor(quick, system(STAR, quick)).hyps;
    for (const [cfg, seed] of [[{ sense: 1, dir: 1, phase: 12 }, 51], [{ sense: -1, dir: 1, phase: 190 }, 52]]) {
      const rnd = dice(seed);
      const w = world({ turn: 100000, T: 400000, tilt: 34.4, ecc: 0.1, ...cfg });
      const places = [{ lat: 10, lon: 20 }, { lat: -35, lon: 140 }, { lat: 50, lon: -100 }];
      const marks = [];
      for (const p of places) for (let i = 0; i < 40; i++) marks.push(w.mark(p, T0 + rnd() * 10 * DAY));
      const fitted = fitMarks(ways, marks);
      expect(fitted.marksLeftOut).toBe(0);
      for (let i = 0; i < 400; i++) {
        const p = i % 2 ? places[i % 3] : { lat: -60 + rnd() * 120, lon: -180 + rnd() * 360 };
        const t = T0 + 10 * DAY + rnd() * 2 * DAY;
        const r = judge(fitted, p.lat, p.lon, t);
        if (r.state === 'unknown') continue;
        const alt = w.altitude(p.lat, p.lon, t);
        expect(r.state === 'light' ? alt > 0 : alt < 0, `${r.state} at ${JSON.stringify(p)} with the sun at ${alt.toFixed(2)}`).toBe(true);
      }
    }
  });

  it('dark said by the ground and then light said from up high, as the sun goes down, is not read as a dawn', () => {
    const w = world({ turn: 100000, T: 5000000, sense: 1, dir: 1, phase: 20 });
    const ways = hypothesesFor({ ...PLANET, tilt: 0 }, system(STAR, PLANET)).hyps;
    const E = { lat: 0, lon: 20 };
    let set = T0; while (!(w.altitude(E.lat, E.lon, set) > 0 && w.altitude(E.lat, E.lon, set + 60000) <= 0)) set += 60000;
    // Two minutes after sunset the ground is dark. Eight minutes later, from 4 km up, the sun is still in sight.
    const marks = [
      { at: set + 180000, lat: E.lat, lon: E.lon, kind: 'dark', altitude: 0, radius: 2.0e6 },
      { at: set + 660000, lat: E.lat, lon: E.lon, kind: 'light', altitude: 4000, radius: 2.0e6 },
    ];
    expect(w.altitude(E.lat, E.lon, set + 660000)).toBeGreaterThan(-dipOf(4000, 2.0e6));
    const fitted = fitMarks(ways, marks);
    expect(fitted.flipped).toBe(false); // not a place seen both ways: the height alone could account for it
    // Deep in the night that follows, the place is not called light.
    for (const hours of [2, 5, 8, 11]) {
      const t = set + hours * 3600000;
      expect(w.altitude(E.lat, E.lon, t)).toBeLessThan(0);
      expect(judge(fitted, E.lat, E.lon, t).state).not.toBe('light');
    }
  });

  it('too near the same sun, two marks at one place do not say which way it was going', () => {
    const w = world({ turn: 100000, T: 5000000, sense: 1, dir: 1, phase: 20 });
    const ways = hypothesesFor({ ...PLANET, tilt: 0 }, system(STAR, PLANET)).hyps;
    const E = { lat: 0, lon: 20 };
    let set = T0; while (!(w.altitude(E.lat, E.lon, set) > 0 && w.altitude(E.lat, E.lon, set + 60000) <= 0)) set += 60000;
    // Forty seconds apart the sun has moved a seventh of a degree: light and then dark there says the sun is at the
    // edge, and not that it is going down.
    const close = fitMarks(ways, [{ at: set - 20000, lat: 0, lon: 20, kind: 'light' }, { at: set + 20000, lat: 0, lon: 20, kind: 'dark' }]);
    const apart = fitMarks(ways, [{ at: set - 600000, lat: 0, lon: 20, kind: 'light' }, { at: set + 600000, lat: 0, lon: 20, kind: 'dark' }]);
    const stretches = (f) => Math.max(...f.kept.map((k) => sunOf(k).lon.length));
    expect(stretches(apart)).toBe(1); // a sunset seen: the sun is on its way out
    expect(stretches(close)).toBe(2); // the sun at the edge, coming or going
  });

  it('the pole is given as the reason only where the season decides', () => {
    const w = world({ turn: 100000, T: 5000000, sense: 1, dir: 1, tilt: 11 });
    const ways = hypothesesFor(PLANET, system(STAR, PLANET)).hyps;
    const marks = [w.mark({ lat: 10, lon: 20 }, T0)];
    expect(estimate({ hyps: ways, marks, lat: 40, lon: 100, at: T0 + DAY })).toMatchObject({ state: 'unknown', why: null });
    expect(estimate({ hyps: ways, marks, lat: 85, lon: 100, at: T0 + DAY })).toMatchObject({ state: 'unknown', why: 'pole' });
  });

  describe('a moon that keeps one face to a small star and nods to it', () => {
    // Tipped 12 degrees: seen from the ground, the small star nods 12 degrees north and south each time round.
    const NODDER = scan({ BodyID: 31, BodyName: 'Fixture System 2 g', Parents: [{ Star: 22 }, { Null: 21 }, { Star: 0 }], RotationPeriod: 1388430, TidalLock: true, AxialTilt: 0.2094, OrbitalPeriod: 1388430, SemiMajorAxis: 4.86e9, Eccentricity: 0, OrbitalInclination: 0, Radius: 2.9e6 });
    const ways = () => hypothesesFor(NODDER, system(STAR, DWARF, NODDER, PAIR)).hyps;
    // The truth here: the small star lights the ground. It stands over longitude 30 for good and nods.
    const P = 1388430;
    const alt = (place, t) => {
      const d = (12 * Math.sin((2 * Math.PI * (t - T0)) / 1000 / P)) / DEG; const p = place.lat / DEG; const h = (place.lon - 30) / DEG;
      return Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h)) * DEG;
    };
    const mark = (place, t) => ({ at: t, lat: place.lat, lon: place.lon, kind: alt(place, t) > 0 ? 'light' : 'dark' });
    const EDGE = { lat: 50, lon: 120 };  // on the edge of the dark: light for half of each time round
    const NOON = { lat: 0, lon: 30 };    // under the small star: always light
    const FAR = { lat: 0, lon: -150 };   // behind the moon: always dark

    it('one way is "the light never moves", four have the far star going round', () => {
      const list = ways();
      expect(list.filter((h) => h.still)).toHaveLength(1);
      expect(list.filter((h) => !h.still)).toHaveLength(4);
    });

    it('a place on the edge seen both ways is first taken as the light moving', () => {
      const rnd = dice(61);
      const marks = []; for (let i = 0; i < 12; i++) marks.push(mark(EDGE, T0 + rnd() * 2 * P * 1000));
      expect(new Set(marks.map((m) => m.kind)).size).toBe(2);
      const fitted = fitMarks(ways(), marks);
      expect(fitted.flipped).toBe(true);
      expect(fitted.kept.every((f) => !f.h.still)).toBe(true);
    });

    it('marks at places that never change bring "the light never moves" back, and it is then said right', () => {
      const rnd = dice(62);
      const marks = []; const span = 3 * P * 1000;
      for (let i = 0; i < 12; i++) marks.push(mark(EDGE, T0 + rnd() * span));
      for (let i = 0; i < 16; i++) { marks.push(mark(NOON, T0 + rnd() * span)); marks.push(mark(FAR, T0 + rnd() * span)); }
      const fitted = fitMarks(ways(), marks);
      expect(fitted.flipped).toBe(true);
      expect(fitted.kept.map((f) => f.h.still)).toEqual([true]);
      const later = T0 + span + 5 * DAY;
      expect(judge(fitted, NOON.lat, NOON.lon, later)).toMatchObject({ state: 'light', still: true });
      expect(judge(fitted, FAR.lat, FAR.lon, later)).toMatchObject({ state: 'dark', still: true });
      // On the edge it turns on the nod: not said.
      expect(judge(fitted, EDGE.lat, EDGE.lon, later).state).toBe('unknown');
    });

    it('two marks from up high at one place are not a place seen both ways', () => {
      const high = (kind, t) => ({ at: t, lat: EDGE.lat, lon: EDGE.lon, kind, altitude: 3000, radius: 2.9e6 });
      const fitted = fitMarks(ways(), [high('dark', T0), high('light', T0 + 600000)]);
      expect(fitted.flipped).toBe(false);
      expect(fitted.kept.some((f) => f.h.still)).toBe(true);
    });

    // 1.97.1, from the commander's own marks at one place: light on the ground, then half a day later dark from
    // 2,900 m on the way down and dark twice on the ground. Only marks next to each other in time were compared, so the
    // one pair of opposite kinds was ground against height, and height alone can make that difference.
    it('a mark from up high between a light and a dark mark on the ground does not hide the place seen both ways', () => {
      const HOUR = 3600000;
      const ground = (kind, t) => ({ at: t, lat: EDGE.lat, lon: EDGE.lon, kind });
      const high = (kind, t) => ({ at: t, lat: EDGE.lat, lon: EDGE.lon, kind, altitude: 2900, radius: 2.9e6 });
      const marks = [ground('light', T0), high('dark', T0 + 12.5 * HOUR), ground('dark', T0 + 12.5 * HOUR + 120000), ground('dark', T0 + 14.4 * HOUR)];
      const fitted = fitMarks(ways(), marks);
      expect(fitted.flipped).toBe(true);
      expect(fitted.kept.length).toBeGreaterThan(0);
      expect(fitted.kept.every((f) => !f.h.still)).toBe(true);
      // The light mark and the tap from up high alone are still not a place seen both ways.
      const two = fitMarks(ways(), marks.slice(0, 2));
      expect(two.flipped).toBe(false);
      expect(two.kept.some((f) => f.h.still)).toBe(true);
    });

    it('light at one place and dark at another on the same body is not a place seen both ways', () => {
      // One side of a body is lit while the other is not: two places, one of each, say nothing of the light moving.
      const fitted = fitMarks(ways(), [{ at: T0, lat: NOON.lat, lon: NOON.lon, kind: 'light' }, { at: T0 + 60000, lat: FAR.lat, lon: FAR.lon, kind: 'dark' }]);
      expect(fitted.flipped).toBe(false);
      expect(fitted.kept.some((f) => f.h.still)).toBe(true);
    });
  });
});
