// 1.63.0 — how the Materials page's "Colony bodies" tab arranges what the server sends: the per-material overview and the
// bodies that carry one material. Icy bodies are listed, never leading (the commander's standing rule).
import { describe, it, expect } from 'vitest';
import { bodiesCarrying, materialOverview, systemDistances, formatLy, shortBody, shortSite } from '../src/lib/colonyBodies.ts';

const SYS = 'Col 173 Sector AX-J d9-52';
const b = (name, materials, extra = {}) => ({ body: `${SYS} ${name}`, system: SYS, source: 'scan', at: null, materials, gravity: 0.4, planetClass: 'Rocky body', atmosphere: 'none', icy: false, distanceLs: 10, sites: [], ...extra });
const bodies = [
  b('2 b', { tungsten: 1.2, iron: 20 }),
  b('10 a', { tungsten: 1.2, iron: 12 }),
  b('3 a', { tungsten: 2.4, sulphur: 30 }, { icy: true, planetClass: 'Icy body' }),
  b('1 a', { iron: 22, nickel: 15 }),
];
const mat = (id, displayName, grade, cap) => ({ id, displayName, category: 'raw', grade, line: 'x', cap });
const RAW = [mat('iron', 'Iron', 1, 300), mat('nickel', 'Nickel', 1, 300), mat('tungsten', 'Tungsten', 3, 200), mat('tellurium', 'Tellurium', 4, 150), mat('sulphur', 'Sulphur', 1, 300)];

describe('the bodies that carry a material', () => {
  it('lists the richest first, an icy body after the others whatever its share, ties in natural order', () => {
    expect(bodiesCarrying(bodies, 'tungsten').map((x) => shortBody(x.body, x.system))).toEqual(['2 b', '10 a', '3 a']);
    expect(bodiesCarrying(bodies, 'iron').map((x) => shortBody(x.body, x.system))).toEqual(['1 a', '2 b', '10 a']);
    expect(bodiesCarrying(bodies, 'tellurium')).toEqual([]);
  });
  it('does not reorder the list it was given', () => {
    const before = bodies.map((x) => x.body);
    bodiesCarrying(bodies, 'tungsten');
    expect(bodies.map((x) => x.body)).toEqual(before);
  });
});

describe('the overview, one row per raw material', () => {
  const rows = materialOverview(bodies, RAW, { tungsten: 9, iron: 300, nickel: 292 });
  const row = (id) => rows.find((r) => r.material.id === id);

  it('gives stock, room, how many bodies carry it and the richest of them', () => {
    expect(row('tungsten')).toMatchObject({ held: 9, room: 191, bodies: 3, bestPct: 1.2 });
    expect(shortBody(row('tungsten').best.body, SYS)).toBe('2 b');       // the 2.4% body is icy: listed, not leading
    expect(row('iron')).toMatchObject({ held: 300, room: 0, bodies: 3, bestPct: 22 });
    expect(row('sulphur')).toMatchObject({ held: 0, room: 300, bodies: 1, bestPct: 30 });
    expect(row('sulphur').best.icy).toBe(true);                           // only an icy body carries it, so that is the richest
  });
  it('puts a material no colony body carries last, with no figure', () => {
    expect(row('tellurium')).toMatchObject({ bodies: 0, bestPct: null, best: null, room: 150 });
    expect(rows[rows.length - 1].material.id).toBe('tellurium');
  });
  it('orders by grade, then by best share', () => {
    expect(rows.map((r) => r.material.id)).toEqual(['tungsten', 'sulphur', 'iron', 'nickel', 'tellurium']);
  });
});

// 1.63.1 — "the materials page for colony bodies should allow me to find bodies near where I am": distances from the
// commander's position, and the list nearest first. Icy bodies still never lead.
describe('nearest first', () => {
  const FAR = 'Wregoe MF-T a113-0';
  const NOWHERE = 'Unplaced System';
  const systems = [
    { name: SYS, bodies: 4, spansh: 0, unscanned: 0, coords: { x: 0, y: 0, z: 0 } },
    { name: FAR, bodies: 2, spansh: 2, unscanned: 0, coords: { x: 30, y: 40, z: 0 } },
    { name: NOWHERE, bodies: 1, spansh: 0, unscanned: 0, coords: null },
  ];
  const at = (system, name, materials, extra = {}) => ({ ...b(name, materials, extra), body: `${system} ${name}`, system });
  const all = [...bodies, at(FAR, '1', { tungsten: 3.1 }), at(FAR, '2', { tungsten: 0.5 }, { icy: true }), at(NOWHERE, '9', { tungsten: 4, polonium: 1 })];
  const names = (list) => list.map((x) => shortBody(x.body, x.system));
  const fromHome = systemDistances(systems, { x: 0, y: 0, z: 0 }, SYS.toUpperCase());
  const fromFar = systemDistances(systems, { x: 30, y: 40, z: 0 }, FAR);

  it('measures each colony system from the commander, the system they are in as zero', () => {
    expect(fromHome.get(SYS.toLowerCase())).toBe(0);
    expect(fromHome.get(FAR.toLowerCase())).toBe(50);
    expect(fromHome.has(NOWHERE.toLowerCase())).toBe(false);                       // no coordinates on file: not measured, never zero
    expect(systemDistances(systems, { x: 3, y: 4, z: 0 }).get(SYS.toLowerCase())).toBe(5);
  });
  it('has nothing to measure from without a position, except the system the commander is named in', () => {
    expect(systemDistances(systems, null).size).toBe(0);
    expect(systemDistances(systems, { x: 1, y: NaN, z: 0 }).size).toBe(0);
    expect([...systemDistances(systems, null, NOWHERE)]).toEqual([[NOWHERE.toLowerCase(), 0]]);
  });
  it('lists the nearest system first, the richest first within it, the unmeasured last, icy bodies after all of those', () => {
    expect(names(bodiesCarrying(all, 'tungsten', fromHome))).toEqual(['2 b', '10 a', '1', '9', '3 a', '2']);
    expect(names(bodiesCarrying(all, 'tungsten', fromFar))).toEqual(['1', '2 b', '10 a', '9', '2', '3 a']);
  });
  it('is richest first without distances, as before', () => {
    expect(names(bodiesCarrying(all, 'tungsten'))).toEqual(['9', '1', '2 b', '10 a', '3 a', '2']);
    expect(names(bodiesCarrying(all, 'tungsten', null))).toEqual(['9', '1', '2 b', '10 a', '3 a', '2']);
    expect(names(bodiesCarrying(all, 'tungsten', new Map()))).toEqual(['9', '1', '2 b', '10 a', '3 a', '2']);
  });
  it('names the nearest carrier per material beside the richest', () => {
    const RAW2 = [...RAW, mat('polonium', 'Polonium', 4, 150)];
    const row = (rows, id) => rows.find((r) => r.material.id === id);
    const home = materialOverview(all, RAW2, {}, fromHome);
    expect(shortBody(row(home, 'tungsten').best.body, NOWHERE)).toBe('9');          // richest: 4%, in a system that cannot be measured
    expect(shortBody(row(home, 'tungsten').nearest.body, SYS)).toBe('2 b');
    expect(row(home, 'tungsten').nearestLy).toBe(0);
    const far = materialOverview(all, RAW2, {}, fromFar);
    expect(shortBody(row(far, 'tungsten').nearest.body, FAR)).toBe('1');
    expect(row(far, 'iron')).toMatchObject({ nearestLy: 50 });
    expect(shortBody(row(far, 'iron').nearest.body, SYS)).toBe('1 a');               // 50 ly away, the richest of that system
    expect(row(far, 'sulphur').nearest.icy).toBe(true);                              // only an icy body carries it
    expect(row(far, 'polonium')).toMatchObject({ bodies: 1, nearest: null, nearestLy: null });   // carried only where nothing can be measured
    expect(row(far, 'tellurium')).toMatchObject({ bodies: 0, nearest: null, nearestLy: null });
    expect(row(materialOverview(all, RAW2, {}), 'tungsten')).toMatchObject({ nearest: null, nearestLy: null });   // no position: no nearest
  });
  it('writes a distance the way the page shows it', () => {
    expect(formatLy(0)).toBe('here');
    expect(formatLy(12.34)).toBe('12.3 ly');
    expect(formatLy(634.4)).toBe('634 ly');
    expect(formatLy(22000.2)).toBe('22,000 ly');
    for (const v of [null, undefined, NaN, Infinity]) expect(formatLy(v)).toBe('—');
  });
});

describe('short names', () => {
  it('drops the system from a body in its own system, and only then', () => {
    expect(shortBody(`${SYS} 2 b`, SYS)).toBe('2 b');
    expect(shortBody(`${SYS.toUpperCase()} 2 b`, SYS)).toBe('2 b');
    expect(shortBody('HIP 52629 A 2 a', SYS)).toBe('HIP 52629 A 2 a');
  });
  it('names a construction site by the port it will be', () => {
    expect(shortSite('Planetary Construction Site: Russo Expedition')).toBe('Russo Expedition');
    expect(shortSite('Orbital Construction Site: Rankin Legacy')).toBe('Rankin Legacy');
    expect(shortSite('Deshpande Plant')).toBe('Deshpande Plant');
  });
});
