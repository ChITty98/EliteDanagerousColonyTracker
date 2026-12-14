// The co-pilot and a commander on foot (1.93.1). On 2026-12-14 it spoke eighteen times into a raid on foot: nine
// cockpit idle lines ("Your throttle choice is conservative"), three about the hull, and none of them held by the
// fight. The on-foot log now has the last word on "on foot"; out of the ship a shot at the commander is not hull
// damage, a fight holds every line, and the cockpit idle pools stay shut.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { awayProcess, awayState, _resetAway } from '../server/ai/copilotAway.js';
import { detectDamageSeverity } from '../server/ai/copilotContext.js';
import { runCopilot, setInGame, copilotCanSpeak } from '../server/ai/copilot.js';
import { parseJournalLines } from '../server/journal/parser.js';

const SYS = 'Fixture System';
const WALK = { kind: 'landed', place: 'Fixture Forge', inSrv: false };
const iso = (ms = Date.now()) => new Date(ms).toISOString();

describe('who says the commander is on foot', () => {
  beforeEach(() => _resetAway());

  it('takes it from the on-foot log when no Disembark was seen: a session begun on foot, the exe started mid-walk', () => {
    awayProcess({}, null, WALK);
    expect(awayState()).toMatchObject({ onFoot: true, afoot: true, away: true, inSrv: false });
  });

  it('a walk around a port is on foot, and is not "away on a surface"', () => {
    awayProcess({}, null, { kind: 'docked', place: 'Fixture Port', inSrv: false });
    expect(awayState()).toMatchObject({ afoot: true, onFoot: false, away: false });
  });

  it('driving the SRV in the middle of a visit is not walking', () => {
    awayProcess({}, null, { ...WALK, inSrv: true });
    expect(awayState().afoot).toBe(false);
    awayProcess({ launchSrvEvents: [{ timestamp: iso(), SRVType: 'testbuggy' }] }, null, WALK);
    expect(awayState()).toMatchObject({ inSrv: true, afoot: false });
  });

  it('a death on foot writes no Embark: the log closing the visit puts the commander back aboard', () => {
    awayProcess({ disembarkEvents: [{ timestamp: iso(), OnPlanet: true, SRV: false }] }, null, WALK);
    expect(awayState()).toMatchObject({ onFoot: true, afoot: true });
    awayProcess({}, null, null);
    expect(awayState()).toMatchObject({ onFoot: false, afoot: false, away: false });
  });

  it('with no on-foot log to ask, the journal events alone decide, as before', () => {
    awayProcess({ disembarkEvents: [{ timestamp: iso(), OnPlanet: true, SRV: false }] }, null);
    expect(awayState()).toMatchObject({ onFoot: true, afoot: false });
    awayProcess({ embarkEvents: [{ timestamp: iso(), SRV: false }] }, null);
    expect(awayState().onFoot).toBe(false);
  });
});

describe('a shot at the commander is not hull damage', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); });
  const at = (ms, events) => { vi.setSystemTime(ms); return { allEvents: events.map((e) => ({ timestamp: iso(ms), ...e })) }; };
  const T0 = Date.parse('2026-12-14T02:38:00Z');
  const state = { settings: { copilotPersonality: 'k2' } };

  it('on foot, being shot at or losing shields makes no hull moment', () => {
    expect(detectDamageSeverity(at(T0, [{ event: 'UnderAttack', Target: 'You' }]), state, { afoot: true })).toBeNull();
    expect(detectDamageSeverity(at(T0 + 60e3, [{ event: 'ShieldState', ShieldsUp: false }]), state, { afoot: true })).toBeNull();
  });

  it('aboard, the same two lines still do', () => {
    const shot = detectDamageSeverity(at(T0 + 10 * 60e3, [{ event: 'UnderAttack', Target: 'You' }]), state);
    expect(shot).toMatchObject({ key: 'dmg-scratched' });
    const down = detectDamageSeverity(at(T0 + 20 * 60e3, [{ event: 'ShieldState', ShieldsUp: false }]), state, { afoot: false });
    expect(down).toMatchObject({ key: 'dmg-hit' });
  });

  it('on foot, the game\'s own hull-damage line still means the hull', () => {
    const hull = detectDamageSeverity(at(T0 + 30 * 60e3, [{ event: 'HullDamage', Health: 0.5, PlayerPilot: false }, { event: 'UnderAttack', Target: 'You' }]), state, { afoot: true });
    expect(hull).toMatchObject({ key: 'dmg-serious' });
    expect(hull.detail).toMatch(/Hull at 50%/);
    expect(hull.detail).not.toMatch(/combat damage/); // the shot at the commander is not read as fire on the ship
  });
});

describe('through a real co-pilot tick', () => {
  let said; let foot;
  const state = {
    settings: { copilotEnabled: true, copilotBackend: 'cli', copilotPersonality: 'k2', copilotIdleGapSec: 120 },
    commanderPosition: { systemName: SYS }, currentShip: { type: 'anaconda', cargoCapacity: 500 },
    projects: [], knownStations: {}, knownSystems: {}, scoutedSystems: {},
  };
  const deps = { broadcastEvent: (e) => said.push(e), captureLine: () => 'cap', readState: () => state, footNow: () => foot };
  const tick = (events) => runCopilot(parseJournalLines(events.map((e) => JSON.stringify({ timestamp: iso(), ...e }))), state, deps);
  const lines = () => said.filter((e) => e.type === 'copilot_line');
  const T0 = Date.parse('2026-12-14T05:00:00Z');

  beforeEach(() => { said = []; foot = null; _resetAway(); vi.useFakeTimers({ toFake: ['Date'] }); setInGame(true, 'test'); });
  afterEach(() => { vi.useRealTimers(); });

  it('aboard, a quiet stretch gets an idle line; on foot it gets none', async () => {
    vi.setSystemTime(T0);
    await tick([{ event: 'TestNothing' }]);
    expect(lines().filter((e) => /^idle-/.test(e.beat))).toHaveLength(1); // the control: the pool does speak aboard

    foot = WALK;
    said = [];
    for (let i = 1; i <= 6; i += 1) { vi.setSystemTime(T0 + i * 10 * 60e3); await tick([{ event: 'TestNothing' }]); }
    expect(lines()).toHaveLength(0);
    expect(awayState().afoot).toBe(true);
  });

  it('on foot, a shot at the commander speaks no line and holds every line for two minutes', async () => {
    const t = T0 + 3 * 3600e3;
    foot = WALK;
    vi.setSystemTime(t);
    await tick([{ event: 'UnderAttack', Target: 'You' }]);
    expect(lines()).toHaveLength(0);
    expect(copilotCanSpeak()).toBe(false);
    vi.setSystemTime(t + 119e3);
    expect(copilotCanSpeak()).toBe(false);
    vi.setSystemTime(t + 121e3);
    expect(copilotCanSpeak()).toBe(true);
  });

  it('a kill renews the hold, and stepping back aboard ends it at once', async () => {
    const t = T0 + 6 * 3600e3;
    foot = WALK;
    vi.setSystemTime(t);
    await tick([{ event: 'UnderAttack', Target: 'You' }]);
    vi.setSystemTime(t + 100e3);
    await tick([{ event: 'Bounty', Target: 'assaultsuitai_class1', TotalReward: 1000 }]);
    vi.setSystemTime(t + 200e3); // 200 s after the shot, 100 s after the kill
    expect(copilotCanSpeak()).toBe(false);

    foot = null; // back in the ship
    await tick([{ event: 'TestNothing' }]);
    expect(awayState().afoot).toBe(false);
    expect(copilotCanSpeak()).toBe(true);
  });

  it('a shot at someone else, or a shot while aboard, starts no on-foot hold', async () => {
    const t = T0 + 9 * 3600e3;
    foot = WALK;
    vi.setSystemTime(t);
    await tick([{ event: 'UnderAttack', Target: 'Fighter' }]);
    expect(copilotCanSpeak()).toBe(true);
  });
});
