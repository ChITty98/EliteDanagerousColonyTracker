// 1.63.2 — where an F10 screenshot is filed, and which gallery photo is which shot.
//
// Two reports, one cause each:
//   "f10s are leaking into the body images" — an F10 no Record-this-spot claimed was filed into the pictures of
//   the nearest body the journal named (a cockpit shot of the carrier became a picture of body 2 b).
//   "what's happening with the screenshots on load?" — the start-up sweep knew a shot by its file name alone,
//   and the game reuses names: a 3 Sep deposit marker on body 1 a was paired with the file that carried its
//   name on 14 Nov, which was a 4 Sep picture of a deposit on body 2 f.
import { describe, it, expect } from 'vitest';
import {
  shotBaseName, f10RollKey, isF10RollKey, parseGalleryKey, bodyPoolKey, stationPoolKey, systemPoolKey,
  isGameShot, isSameShot, findShot, fileIsThisShot, removedShotRecord, wasRemoved,
  isClaimedBySighting, pictureKeyForShot, eventForLegacyEntry, fileShotsForRoll,
} from '../server/journal/shotFiling.js';

const SYS = 'Test Sector AA-A a0-0';
const B1A = `${SYS} 1 a`;
const B2F = `${SYS} 2 f`;
const B2B = `${SYS} 2 b`;
const K_SYS = systemPoolKey(SYS);
const K_1A = bodyPoolKey(SYS, B1A);
const K_2B = bodyPoolKey(SYS, B2B);
const K_ROLL = f10RollKey(SYS);

const shotEvent = (timestamp, file, body, extra = {}) => ({ timestamp, event: 'Screenshot', Filename: `\\ED_Pictures\\${file}`, System: SYS, ...(body ? { Body: body } : {}), ...extra });
const entry = (id, caption, addedAt, extra = {}) => ({ id, url: `/gallery-images/${id}.jpg`, caption, addedAt, ...extra });

describe('gallery keys', () => {
  it('the roll is its own pool beside the system, body and station pools', () => {
    expect(K_ROLL).toBe('system:test sector aa-a a0-0:f10');
    expect(isF10RollKey(K_ROLL)).toBe(true);
    expect(isF10RollKey(K_SYS)).toBe(false);
    expect(isF10RollKey(K_1A)).toBe(false);
    expect(isF10RollKey(bodyPoolKey(SYS, 'outpost f10'))).toBe(false);
    expect(isF10RollKey(stationPoolKey(SYS, 'dock:f10'))).toBe(false);
  });
  it('a key says which pool it is', () => {
    expect(parseGalleryKey(K_ROLL)).toEqual({ system: 'test sector aa-a a0-0', kind: 'roll', name: null });
    expect(parseGalleryKey(K_SYS)).toEqual({ system: 'test sector aa-a a0-0', kind: 'system', name: null });
    expect(parseGalleryKey(K_1A)).toEqual({ system: 'test sector aa-a a0-0', kind: 'body', name: B1A.toLowerCase() });
    expect(parseGalleryKey(stationPoolKey(SYS, 'Fixture Port'))).toEqual({ system: 'test sector aa-a a0-0', kind: 'station', name: 'fixture port' });
    expect(parseGalleryKey('nonsense')).toBeNull();
  });
  it('the file name comes out of the journal token', () => {
    expect(shotBaseName('\\ED_Pictures\\Screenshot_0027.bmp')).toBe('Screenshot_0027.bmp');
    expect(shotBaseName('')).toBe('');
  });
});

describe('which photo is which shot', () => {
  it('a filed shot carries the game file name; an upload does not', () => {
    expect(isGameShot(entry('a', 'Screenshot_0027.bmp', '2026-09-03T01:27:29Z'))).toBe(true);
    expect(isGameShot(entry('b', 'HighResScreenShot_2026-09-03_01-27-29.bmp', '2026-09-03T01:27:40Z'))).toBe(true);
    expect(isGameShot(entry('c', 'Screenshot_0019', '2026-09-02T06:32:00Z'))).toBe(false); // uploaded: no extension
    expect(isGameShot(entry('d', 'My favourite view', '2026-09-02T06:32:00Z'))).toBe(false);
    expect(isGameShot(entry('e', 'My favourite view', '2026-09-02T06:32:00Z', { shotFile: 'Screenshot_0019.bmp' }))).toBe(true); // re-captioned, still the shot
  });

  it('the same name on another day is another shot', () => {
    const sep3 = entry('a', 'Screenshot_0027.bmp', '2026-09-03T01:27:29.1Z');
    expect(isSameShot(sep3, 'Screenshot_0027.bmp', '2026-09-03T01:27:28Z')).toBe(true);
    expect(isSameShot(sep3, '\\ED_Pictures\\SCREENSHOT_0027.BMP', '2026-09-03T01:27:28Z')).toBe(true);
    expect(isSameShot(sep3, 'Screenshot_0027.bmp', '2026-09-04T17:39:12Z')).toBe(false);
    expect(isSameShot(sep3, 'Screenshot_0028.bmp', '2026-09-03T01:27:28Z')).toBe(false);
  });

  it('a stamp outranks the time the entry was added', () => {
    // Adopted at a later start: added in November, but it is the September shot.
    const adopted = entry('a', 'Screenshot_0026.bmp', '2026-11-14T00:38:02Z', { shotFile: 'Screenshot_0026.bmp', shotAt: '2026-09-03T01:25:12Z' });
    expect(isSameShot(adopted, 'Screenshot_0026.bmp', '2026-09-03T01:25:12Z')).toBe(true);
    expect(isSameShot(adopted, 'Screenshot_0026.bmp', '2026-11-14T00:38:00Z')).toBe(false);
    // The caption can be edited; the stamp still names the file.
    expect(isSameShot({ ...adopted, caption: 'The big one' }, 'Screenshot_0026.bmp', '2026-09-03T01:25:12Z')).toBe(true);
  });

  it('finds a shot wherever it is filed', () => {
    const meta = {
      [K_1A]: [entry('a', 'Screenshot_0027.bmp', '2026-09-03T01:27:29Z')],
      [K_ROLL]: [entry('b', 'Screenshot_0027.bmp', '2026-09-04T17:39:13Z', { shotFile: 'Screenshot_0027.bmp', shotAt: '2026-09-04T17:39:12Z' })],
    };
    expect(findShot(meta, 'Screenshot_0027.bmp', '2026-09-04T17:39:12Z')).toMatchObject({ key: K_ROLL, entry: { id: 'b' } });
    expect(findShot(meta, 'Screenshot_0027.bmp', '2026-09-03T01:27:28Z')).toMatchObject({ key: K_1A, entry: { id: 'a' } });
    expect(findShot(meta, 'Screenshot_0027.bmp', '2026-09-03T01:27:28Z', { keys: [K_ROLL] })).toBeNull();
    expect(findShot(meta, 'Screenshot_0027.bmp', '2026-10-01T00:00:00Z')).toBeNull();
    expect(findShot({}, 'Screenshot_0027.bmp', '2026-09-03T01:27:28Z')).toBeNull();
  });

  it('the file in Pictures must date from the shot', () => {
    const written = Date.parse('2026-09-04T17:39:12.502Z'); // the file that carries the name today
    expect(fileIsThisShot(written, '2026-09-04T17:39:12Z')).toBe(true);
    expect(fileIsThisShot(written, '2026-09-03T01:27:28Z')).toBe(false); // the September event that used the name first
    expect(fileIsThisShot(NaN, '2026-09-04T17:39:12Z')).toBe(false);
    expect(fileIsThisShot(written, undefined)).toBe(false);
  });
});

describe('a photo deleted on purpose stays deleted', () => {
  it('remembers the shot, not just the name', () => {
    const rec = removedShotRecord(entry('a', 'Screenshot_0027.bmp', '2026-11-14T00:38:02Z', { shotFile: 'Screenshot_0027.bmp', shotAt: '2026-09-04T17:39:12Z' }), '2026-11-14T02:00:00Z');
    expect(rec).toEqual({ file: 'screenshot_0027.bmp', at: '2026-09-04T17:39:12.000Z', removedAt: '2026-11-14T02:00:00Z' });
    expect(wasRemoved([rec], 'Screenshot_0027.bmp', '2026-09-04T17:39:12Z')).toBe(true);
    expect(wasRemoved([rec], 'Screenshot_0027.bmp', '2026-09-03T01:27:28Z')).toBe(false); // the other shot of that name
    expect(wasRemoved([], 'Screenshot_0027.bmp', '2026-09-04T17:39:12Z')).toBe(false);
    expect(wasRemoved(null, 'Screenshot_0027.bmp', '2026-09-04T17:39:12Z')).toBe(false);
  });
  it('keeps nothing for a picture that is not a game shot', () => {
    expect(removedShotRecord(entry('u', 'Screenshot_0019', '2026-09-02T06:32:00Z'), '2026-11-14T02:00:00Z')).toBeNull();
    expect(removedShotRecord(null, '2026-11-14T02:00:00Z')).toBeNull();
  });
});

describe('claimed by Record this spot', () => {
  const press = [{ id: 's1', galleryKey: K_SYS, recordedAt: '2026-11-02T03:53:33.805Z' }];
  it('a shot taken within three minutes of the press, in that pool', () => {
    const e = entry('a', 'Screenshot_0048.bmp', '2026-11-02T03:52:10Z', { shotAt: '2026-11-02T03:52:09Z' });
    expect(isClaimedBySighting(e, K_SYS, press)).toBe(true);
    expect(isClaimedBySighting(e, K_2B, press)).toBe(false); // another pool
  });
  it('a picture attached by hand right after the press, though taken earlier', () => {
    const e = entry('a', 'Screenshot_0048.bmp', '2026-11-02T03:53:54.082Z', { shotAt: '2026-11-02T03:49:12Z' });
    expect(isClaimedBySighting(e, K_SYS, press)).toBe(true);
  });
  it('anything else is unclaimed', () => {
    const e = entry('a', 'Screenshot_0049.bmp', '2026-11-02T04:54:49Z', { shotAt: '2026-11-02T04:54:48Z' });
    expect(isClaimedBySighting(e, K_SYS, press)).toBe(false);
    expect(isClaimedBySighting(e, K_SYS, [])).toBe(false);
  });
});

describe('make it a picture of …', () => {
  const stations = new Set(['fixture port']);
  it('goes to the body, the station or the system the journal named', () => {
    expect(pictureKeyForShot('test sector aa-a a0-0', B2B, stations)).toBe(K_2B);
    expect(pictureKeyForShot('test sector aa-a a0-0', 'Fixture Port', stations)).toBe(stationPoolKey(SYS, 'Fixture Port'));
    expect(pictureKeyForShot('test sector aa-a a0-0', null, stations)).toBe(K_SYS);
    expect(pictureKeyForShot('test sector aa-a a0-0', 'Fixture Port', null)).toBe(bodyPoolKey(SYS, 'Fixture Port'));
  });
});

describe('the photos already on file', () => {
  const journal = [
    shotEvent('2026-09-03T01:11:01Z', 'Screenshot_0024.bmp', B1A, { Latitude: -30.1, Longitude: 128.6 }),
    shotEvent('2026-09-03T01:25:12Z', 'Screenshot_0026.bmp', B1A, { Latitude: -30.2, Longitude: 128.6, Altitude: 0.37 }),
    shotEvent('2026-09-03T01:27:28Z', 'Screenshot_0027.bmp', B1A, { Latitude: -30.2, Longitude: 128.6, Altitude: 0.19 }),
    shotEvent('2026-09-04T17:39:00Z', 'Screenshot_0026.bmp', B2F, { Latitude: -10.1, Longitude: -163.9 }), // the names come round again
    shotEvent('2026-09-04T17:39:12Z', 'Screenshot_0027.bmp', B2F, { Latitude: -10.1, Longitude: -163.9 }),
    shotEvent('2026-11-02T03:49:12Z', 'Screenshot_0048.bmp', `${SYS} 2`),
    shotEvent('2026-11-02T04:54:48Z', 'Screenshot_0049.bmp', B2B),
    shotEvent('2026-11-02T02:28:08Z', 'Screenshot_0041.bmp', 'Fixture Port'), // docked: the journal's "body" is the station
  ];

  it('a shot filed live is its own event; one adopted later is whatever the name held then', () => {
    const named = (n) => journal.filter((e) => shotBaseName(e.Filename) === n);
    // Filed live on 3 Sep.
    expect(eventForLegacyEntry(entry('a', 'Screenshot_0024.bmp', '2026-09-03T01:11:00.616Z'), named('Screenshot_0024.bmp')).timestamp).toBe('2026-09-03T01:11:01Z');
    // Adopted four hours later, before the name was used again: still the 3 Sep shot.
    expect(eventForLegacyEntry(entry('b', 'Screenshot_0026.bmp', '2026-09-03T05:38:32.650Z'), named('Screenshot_0026.bmp')).timestamp).toBe('2026-09-03T01:25:12Z');
    // Adopted in November, after the name was used again: it is the 4 Sep picture, whatever it was filed against.
    expect(eventForLegacyEntry(entry('c', 'Screenshot_0027.bmp', '2026-11-14T00:38:02.233Z'), named('Screenshot_0027.bmp')).timestamp).toBe('2026-09-04T17:39:12Z');
    expect(eventForLegacyEntry(entry('d', 'Screenshot_0027.bmp', '2026-09-01T00:00:00Z'), named('Screenshot_0027.bmp'))).toBeNull(); // added before any such shot
    expect(eventForLegacyEntry(entry('e', 'Screenshot_0099.bmp', '2026-09-03T01:11:00Z'), [])).toBeNull();
  });

  const gallery = () => ({
    [K_SYS]: [
      entry('up1', 'arrival', '2026-06-01T00:00:00Z'),                                   // the commander's own upload
      entry('hand', 'Screenshot_0048.bmp', '2026-11-02T03:53:54.082Z'),                  // attached by hand after a Record press
    ],
    [K_1A]: [
      entry('up2', '20260607223346_1', '2026-06-08T03:54:00Z'),
      entry('live', 'Screenshot_0024.bmp', '2026-09-03T01:11:00.616Z'),                  // unclaimed, filed live
      entry('dep', 'Screenshot_0026.bmp', '2026-09-03T05:38:32.650Z', { utility: true }), // a deposit record of 1 a
      entry('wrong', 'Screenshot_0027.bmp', '2026-11-14T00:38:02.233Z'),                 // the 2 f picture the sweep filed under 1 a
    ],
    [`${K_SYS}:body:${`${SYS} 2`.toLowerCase()}`]: [entry('live2', 'Screenshot_0048.bmp', '2026-11-02T03:49:13.146Z')],
    [K_2B]: [entry('cockpit', 'Screenshot_0049.bmp', '2026-11-02T04:54:49.657Z', { vision: { kind: 'vista', description: 'Cockpit view.', tags: [], at: '2026-11-02T04:55:00Z' } })],
    [bodyPoolKey(SYS, 'Fixture Port')]: [entry('docked', 'Screenshot_0041.bmp', '2026-11-02T02:28:09.105Z')],
    [stationPoolKey(SYS, 'Fixture Port')]: [entry('up3', 'Screenshot_0046', '2026-11-02T03:42:56Z')],
  });
  const sightings = [{ id: 's1', galleryKey: K_SYS, recordedAt: '2026-11-02T03:53:33.805Z' }];
  const run = (meta) => fileShotsForRoll(meta, { screenshotEvents: journal, sightings });
  const idsIn = (meta, key) => (meta[key] || []).map((e) => e.id);

  it('moves every unclaimed game shot out of the picture pools into the roll, and nothing else', () => {
    const { meta, report } = run(gallery());
    expect(idsIn(meta, K_SYS)).toEqual(['up1', 'hand']);
    expect(idsIn(meta, K_1A)).toEqual(['up2', 'dep']);
    expect(meta[K_2B]).toBeUndefined();                              // emptied pools go
    expect(meta[bodyPoolKey(SYS, 'Fixture Port')]).toBeUndefined(); // the "body" that was a station's name
    expect(idsIn(meta, stationPoolKey(SYS, 'Fixture Port'))).toEqual(['up3']);
    expect(idsIn(meta, K_ROLL).sort()).toEqual(['cockpit', 'docked', 'live', 'live2', 'wrong']);
    expect(report).toMatchObject({ stamped: 7, unstamped: 0, moved: 5, misfiled: 1 });
  });

  it('stamps each shot with what it is, and keeps everything else on the entry', () => {
    const { meta } = run(gallery());
    const roll = Object.fromEntries(meta[K_ROLL].map((e) => [e.id, e]));
    expect(roll.cockpit).toMatchObject({ shotFile: 'Screenshot_0049.bmp', shotAt: '2026-11-02T04:54:48Z', shotBody: B2B, caption: 'Screenshot_0049.bmp', vision: { kind: 'vista' } });
    expect(roll.docked).toMatchObject({ shotAt: '2026-11-02T02:28:08Z', shotBody: 'Fixture Port' });
    // The picture under 1 a is the 4 Sep shot of 2 f, and now says so.
    expect(roll.wrong).toMatchObject({ shotAt: '2026-09-04T17:39:12Z', shotBody: B2F });
    // The deposit record stays under 1 a, stamped as the 3 Sep shot it is.
    expect(meta[K_1A].find((e) => e.id === 'dep')).toMatchObject({ shotAt: '2026-09-03T01:25:12Z', shotBody: B1A, utility: true });
    // An upload is left exactly as it was.
    expect(meta[K_SYS][0]).toEqual(entry('up1', 'arrival', '2026-06-01T00:00:00Z'));
  });

  it('loses nothing and changes nothing on a second run', () => {
    const before = gallery();
    const ids = (m) => Object.values(m).flat().map((e) => e.id).sort();
    const first = run(before);
    expect(ids(first.meta)).toEqual(ids(before));
    const second = run(first.meta);
    expect(second.meta).toEqual(first.meta);
    expect(second.report).toMatchObject({ stamped: 0, moved: 0 });
  });

  it('never moves back a shot the commander picked out of the roll', () => {
    const meta = { [K_2B]: [entry('pick', 'Screenshot_0049.bmp', '2026-11-02T04:54:49Z', { shotFile: 'Screenshot_0049.bmp', shotAt: '2026-11-02T04:54:48Z', shotBody: B2B, picked: true })] };
    expect(run(meta).meta).toEqual(meta);
  });

  it('a shot with no journal event keeps the pool it sat in as where it was taken', () => {
    const meta = { [K_2B]: [entry('orphan', 'Screenshot_0090.bmp', '2026-10-01T00:00:00Z')] };
    const { meta: out, report } = run(meta);
    expect(out[K_ROLL][0]).toMatchObject({ id: 'orphan', shotBody: B2B.toLowerCase() });
    expect(out[K_ROLL][0].shotAt).toBeUndefined();
    expect(report).toMatchObject({ stamped: 0, unstamped: 1, moved: 1, misfiled: 0 });
  });
});
