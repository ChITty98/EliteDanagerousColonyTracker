// 1.86.0 — the on-foot health warning (server/journal/footHealth.js). While the commander is on foot outside the social
// areas the status file is read four times a second, and three warnings go to the in-game overlay, large and
// mid-screen: amber at the first loss of health, red at 60% or less, and a red block at 35% or less (or on the game's
// own low-health flag) that is held until they heal. Each says to hit the medkit key when a medkit is held. A fight's
// changes are printed to the exe's window. The status file's credit balance is never read: every status here carries
// a balance, and none of what is sent or printed may show it.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  IDS, LEVELS, PLACE, SHOW_SECONDS, TEST_STEP_MS, TICK_MS,
  cleanKey, footHealthState, initFootHealth, levelFor, normalizeFootStatus, runFootHealthTest, setFootHealthSettings, stopFootHealth,
  tickFootHealth, warningFor, _setFootClock, _setFootStatusReader,
} from '../server/journal/footHealth.js';
import { backpackCount, _setOnFootForTest } from '../server/journal/onFoot.js';

const BALANCE = 987654321;
const B = { foot: 1 << 0, station: 1 << 3, planet: 1 << 4, aim: 1 << 5, lowHealth: 1 << 7, hangar: 1 << 13, social: 1 << 14, exterior: 1 << 15 };
const OUTSIDE = B.foot | B.planet | B.exterior;
/** A status file as the game writes it on foot, credit balance and all. */
const status = (health, flags2 = OUTSIDE, flags = 0) => ({ timestamp: '2026-11-30T05:00:00Z', event: 'Status', Flags: flags, Flags2: flags2, Health: health, Oxygen: 1, Balance: BALANCE });

let sent; let lines; let queue; let now; let medkits; let reads;
const step = (ms = TICK_MS) => { now += ms; tickFootHealth(); };
/** Hand over readings one at a time, each read by the next look that is due. */
const feed = (...readings) => {
  for (const r of readings) {
    queue.push(r);
    for (let i = 0; i < 8 && queue.length; i++) step();
  }
};
const texts = (id) => sent.filter((m) => m.id === id).map((m) => m.text);
const last = (id) => sent.filter((m) => m.id === id).pop();

beforeEach(() => {
  sent = []; lines = []; queue = []; now = 1_000_000; medkits = 3; reads = 0;
  initFootHealth(null, { sendOverlay: (m) => sent.push(m), medkits: () => medkits, log: (l) => lines.push(l), timer: false });
  setFootHealthSettings({});
  _setFootStatusReader(() => { reads += 1; return queue.length ? normalizeFootStatus(queue.shift(), now) : null; });
  _setFootClock(() => now);
});
afterEach(() => { stopFootHealth(); _setFootStatusReader(null); _setFootClock(null); vi.useRealTimers(); });

describe('the levels', () => {
  it('are any loss of health, 60% or less, and 35% or less or the game’s own low-health flag', () => {
    expect(LEVELS).toEqual({ low: 0.6, critical: 0.35 });
    const at = (health, flags2 = OUTSIDE) => levelFor(normalizeFootStatus(status(health, flags2)));
    expect([1, 0.999, 0.61, 0.6, 0.36, 0.35, 0.01].map((h) => at(h))).toEqual([null, 'damage', 'damage', 'low', 'low', 'critical', 'critical']);
    expect(at(0.8, OUTSIDE | B.lowHealth)).toBe('critical');
    expect(levelFor(normalizeFootStatus({ Flags2: OUTSIDE }))).toBeNull();   // no health figure in the file: nothing to say
    expect(levelFor(null)).toBeNull();
  });

  it('take health and the two flag fields from the status file, and never the credit balance', () => {
    const s = normalizeFootStatus(status(0.5));
    expect(Object.keys(s).sort()).toEqual(['at', 'flags', 'flags2', 'health', 'lowHealth', 'mtime', 'onFoot', 'oxygen', 'watched']);
    expect(JSON.stringify(s)).not.toContain(String(BALANCE));
    expect(s).toMatchObject({ health: 0.5, onFoot: true, watched: true, lowHealth: false });
  });
});

describe('where it watches', () => {
  it('on foot outside the social areas: not in a concourse, not in a hangar, not in the ship', () => {
    const watched = (flags2) => normalizeFootStatus(status(0.5, flags2)).watched;
    expect(watched(OUTSIDE)).toBe(true);
    expect(watched(B.foot | B.station)).toBe(true);
    expect(watched(B.foot | B.station | B.social)).toBe(false);
    expect(watched(B.foot | B.station | B.hangar)).toBe(false);
    expect(watched(0)).toBe(false);
  });

  it('looks four times a second while on foot, and once a second otherwise', () => {
    for (let i = 0; i < 8; i++) step();
    expect(reads).toBe(2);                 // not on foot: every fourth look
    feed(status(1));
    const before = reads;
    for (let i = 0; i < 8; i++) step();
    expect(reads - before).toBe(8);        // on foot: every look
    expect(TICK_MS).toBe(250);
  });

  it('says nothing in a concourse, in a hangar or in the ship, however low health is', () => {
    feed(status(1, B.foot | B.station | B.social), status(0.2, B.foot | B.station | B.social));
    feed(status(1, B.foot | B.station | B.hangar), status(0.2, B.foot | B.station | B.hangar));
    feed(status(0.2, 0));
    expect(sent).toEqual([]);
  });

  it('says nothing when the warnings are off, or the overlay is', () => {
    setFootHealthSettings({ footHealthWarnings: false });
    feed(status(1), status(0.2));
    setFootHealthSettings({ overlayEnabled: false });
    feed(status(1), status(0.2));
    expect(sent).toEqual([]);
  });
});

describe('the three warnings', () => {
  it('first loss of health: large amber TAKING DAMAGE, with the medkit key and how many are held', () => {
    feed(status(1));
    expect(sent).toEqual([]);              // full health: nothing
    feed(status(0.9));
    expect(last(IDS.main)).toEqual({ id: IDS.main, text: 'TAKING DAMAGE 90%', color: '#ffb000', size: 'large', x: PLACE.x, y: PLACE.y, ttl: SHOW_SECONDS.damage, quiet: true });
    expect(last(IDS.hint)).toMatchObject({ text: 'H: MEDKIT - 3 MEDKITS HELD', color: '#ffb000', size: 'large', x: PLACE.x, y: PLACE.y + PLACE.line });
    expect(sent.some((m) => m.shape)).toBe(false);
    // each further loss says it again, with the figure as it stands
    feed(status(0.74));
    expect(last(IDS.main).text).toBe('TAKING DAMAGE 74%');
    // and a reading with no loss in it says nothing new
    const n = sent.length;
    feed(status(0.74, OUTSIDE | B.aim), status(0.8));
    expect(sent.length).toBe(n);
  });

  it('60% or less: large red HEALTH, HIT the key', () => {
    feed(status(1), status(0.55));
    expect(last(IDS.main)).toMatchObject({ text: 'HEALTH 55%: HIT H', color: '#ff2a2a', size: 'large', ttl: SHOW_SECONDS.low });
    expect(last(IDS.hint).text).toBe('3 MEDKITS HELD');
  });

  it('35% or less: a red block and CRITICAL, held until healed', () => {
    feed(status(1), status(0.3));
    expect(last(IDS.box)).toMatchObject({ id: IDS.box, shape: 'rect', x: PLACE.box.x, y: PLACE.box.y, w: PLACE.box.w, h: PLACE.box.h, color: '#ff2a2a', ttl: SHOW_SECONDS.critical });
    expect(last(IDS.box).fill).toMatch(/^#[0-9a-f]{8}$/);
    expect(last(IDS.main)).toMatchObject({ text: 'CRITICAL: HIT H NOW', color: '#ffffff', size: 'large' });
    expect(last(IDS.hint).text).toBe('HEALTH 30% - 3 MEDKITS HELD');
    expect(footHealthState().shown.level).toBe('critical');
    // held: with nothing new in the file it is sent again every second
    const count = () => texts(IDS.main).filter((t) => t === 'CRITICAL: HIT H NOW').length;
    const before = count();
    for (let i = 0; i < 12; i++) step();   // three seconds
    expect(count() - before).toBe(3);
    // healed: it comes down at once
    feed(status(0.9));
    expect(last(IDS.main).text).toBe('');
    expect(last(IDS.hint).text).toBe('');
    expect(last(IDS.box)).toEqual({ id: IDS.box });
    expect(footHealthState().shown).toBeNull();
    const n = sent.length;
    for (let i = 0; i < 12; i++) step();
    expect(sent.length).toBe(n);
  });

  it('the game’s own low-health flag is critical whatever the figure, and with no figure at all', () => {
    feed(status(1), status(0.8, OUTSIDE | B.lowHealth));
    expect(last(IDS.main).text).toBe('CRITICAL: HIT H NOW');
    expect(last(IDS.hint).text).toBe('HEALTH 80% - 3 MEDKITS HELD');
    expect(warningFor('critical', null, 2, 'H')).toMatchObject({ main: 'CRITICAL: HIT H NOW', hint: '2 MEDKITS HELD', box: true });
  });

  it('says NO MEDKITS when none is held, the key alone when the backpack has not been read, and one medkit as one', () => {
    medkits = 0;
    feed(status(1), status(0.9));
    expect(last(IDS.hint).text).toBe('NO MEDKITS');
    feed(status(0.5));
    expect([last(IDS.main).text, last(IDS.hint).text]).toEqual(['HEALTH 50%', 'NO MEDKITS']);
    feed(status(0.2));
    expect([last(IDS.main).text, last(IDS.hint).text]).toEqual(['CRITICAL', 'HEALTH 20% - NO MEDKITS']);
    expect(warningFor('damage', 0.9, null, 'H').hint).toBe('H: MEDKIT');
    expect(warningFor('low', 0.5, null, 'H')).toMatchObject({ main: 'HEALTH 50%: HIT H', hint: '' });
    expect(warningFor('critical', 0.2, null, 'H').hint).toBe('HEALTH 20%');
    expect(warningFor('low', 0.5, 1, 'H').hint).toBe('1 MEDKIT HELD');
  });

  it('uses the medkit key the commander typed, and H when they typed none', () => {
    expect(setFootHealthSettings({ medkitKey: ' m ' })).toEqual({ enabled: true, overlay: true, key: 'M' });
    feed(status(1), status(0.5));
    expect(last(IDS.main).text).toBe('HEALTH 50%: HIT M');
    expect([cleanKey(''), cleanKey(null), cleanKey('mouse 4'), cleanKey('a\u0007b'), cleanKey('x'.repeat(40)).length]).toEqual(['H', 'H', 'MOUSE 4', 'AB', 12]);
  });

  it('does not flash for health that was already down on walking out, but critical still goes up', () => {
    feed(status(0.7, B.foot | B.station | B.social), status(0.7));
    expect(sent).toEqual([]);
    feed(status(0.3, B.foot | B.station | B.social), status(0.3));
    expect(last(IDS.main).text).toBe('CRITICAL: HIT H NOW');
  });

  it('comes down when the warnings are switched off while one is up', () => {
    feed(status(1), status(0.3));
    setFootHealthSettings({ footHealthWarnings: false });
    step();
    expect(last(IDS.main).text).toBe('');
    expect(footHealthState().shown).toBeNull();
  });
});

describe('the fight log', () => {
  it('prints every change of health and of either flag field during a fight, with what led up to it', () => {
    feed(status(1));
    feed(status(1, OUTSIDE | B.aim));                 // before the first hit: a flag changes
    feed(status(1, OUTSIDE | B.aim, 1 << 22));        // and one in the other field
    expect(lines).toEqual([]);                        // nothing is printed until there is a fight
    feed(status(0.8, OUTSIDE | B.aim, 1 << 22));
    expect(lines[0]).toBe('[FootHealth] a fight has opened. What changed in the 30 s before the first hit:');
    expect(lines[1]).toMatch(/^\[FootHealth\] \d\d:\d\d:\d\d\.\d{3} {2}health 100% {2}flags2 \+AimDownSight {2}\[flags 0x00000000 flags2 0x00008031 oxygen 100%\]/);
    expect(lines[2]).toContain('flags +IsInDanger');
    expect(lines[3]).toBe('[FootHealth] from the first hit:');
    expect(lines[4]).toContain('health 80% (was 100%)');
    expect(lines[4]).toContain('file 05:00:00');
    feed(status(0.8, OUTSIDE, 1 << 22));              // a flag clears mid-fight: printed
    expect(lines[5]).toContain('flags2 -AimDownSight');
    feed(status(0.3, OUTSIDE | B.lowHealth, 1 << 22));
    expect(lines[6]).toContain('health 30% (was 80%)');
    expect(lines[6]).toContain('flags2 +LowHealth');
    expect(footHealthState().fight).toMatchObject({ lowest: 0.3 });
    // over once health has not changed for half a minute
    for (let i = 0; i < 4 * 31; i++) step();
    expect(lines[lines.length - 1]).toBe('[FootHealth] the fight is over: health went as low as 30%, and has not changed for 30 s.');
    expect(footHealthState().fight).toBeNull();
  });

  it('never prints or sends the credit balance', () => {
    feed(status(1), status(0.9), status(0.5), status(0.2), status(1));
    expect(lines.length).toBeGreaterThan(3);
    expect(JSON.stringify([lines, sent])).not.toContain(String(BALANCE));
    expect(JSON.stringify([lines, sent])).not.toMatch(/balance/i);
  });
});

describe('the test button', () => {
  it('shows the three warnings one after another, wherever the commander is, then takes them down', () => {
    vi.useFakeTimers();
    expect(runFootHealthTest()).toEqual({ steps: 3, seconds: 12 });
    vi.advanceTimersByTime(1);
    expect(last(IDS.main)).toMatchObject({ text: 'TAKING DAMAGE 90%', ttl: TEST_STEP_MS / 1000, size: 'large' });
    vi.advanceTimersByTime(TEST_STEP_MS);
    expect(last(IDS.main).text).toBe('HEALTH 55%: HIT H');
    vi.advanceTimersByTime(TEST_STEP_MS);
    expect(last(IDS.main).text).toBe('CRITICAL: HIT H NOW');
    expect(last(IDS.box)).toMatchObject({ shape: 'rect' });
    // a look that falls during the test changes nothing on the overlay
    const n = sent.length;
    queue.push(status(1));
    for (let i = 0; i < 4; i++) step();
    expect(sent.length).toBe(n);
    vi.advanceTimersByTime(TEST_STEP_MS);
    expect(last(IDS.main).text).toBe('');
    expect(last(IDS.box)).toEqual({ id: IDS.box });
  });
});

describe('how many medkits are held', () => {
  it('comes from the backpack the on-foot page already keeps, and is not known until that has been read', () => {
    _setOnFootForTest({ held: { backpack: {} } });
    expect(backpackCount('healthpack')).toBeNull();
    _setOnFootForTest({ held: { backpack: { healthpack: 2, energycell: 1 } } });
    expect([backpackCount('healthpack'), backpackCount('HealthPack'), backpackCount('amm_grenade_frag')]).toEqual([2, 2, 0]);
  });
});
