// The combat gate: Music → Combat_* holds every co-pilot line; the next non-combat track clears it.
import { describe, it, expect } from 'vitest';
import { isCombatTrack, nextCombatState, isFootFightEvent, nextFootFightAt, footFightHolds, FOOT_FIGHT_HOLD_MS } from '../server/ai/copilotMute.js';

describe('co-pilot combat mute', () => {
  it('recognises every combat track the journal has ever written, and nothing else', () => {
    for (const t of ['Combat_SRV', 'Combat_Dogfight', 'Combat_LargeDogFight', 'Combat_Unknown', 'combat_capitalship']) expect(isCombatTrack(t), t).toBe(true);
    for (const t of ['NoTrack', 'OnFoot', 'Exploration', 'DockingComputer', 'Supercruise', 'Interdiction', '', null, undefined]) expect(isCombatTrack(t), String(t)).toBe(false);
  });

  it('raises on combat music, holds through non-music events, and clears on the next track', () => {
    let c = false;
    c = nextCombatState(c, { event: 'Music', MusicTrack: 'Combat_SRV' }); expect(c).toBe(true);
    c = nextCombatState(c, { event: 'UnderAttack', Target: 'You' });       expect(c).toBe(true);   // not music: unchanged
    c = nextCombatState(c, { event: 'ShipLocker' });                        expect(c).toBe(true);
    c = nextCombatState(c, { event: 'Music', MusicTrack: 'NoTrack' });      expect(c).toBe(false);  // the all-clear
    c = nextCombatState(c, null);                                           expect(c).toBe(false);
  });
});

// 1.93.1 — on foot there is no combat music on file to go by: being shot at, or a kill, holds every line.
describe('co-pilot mute in a fight on foot', () => {
  const T = Date.parse('2026-12-14T02:38:00Z');
  const at = (ms, e) => ({ timestamp: new Date(ms).toISOString(), ...e });

  it('counts a shot at the commander and a kill that pays, and nothing else', () => {
    expect(isFootFightEvent({ event: 'UnderAttack', Target: 'You' })).toBe(true);
    expect(isFootFightEvent({ event: 'Bounty', Target: 'assaultsuitai_class1' })).toBe(true);
    expect(isFootFightEvent({ event: 'FactionKillBond', Reward: 1000 })).toBe(true);
    for (const e of [{ event: 'UnderAttack', Target: 'Fighter' }, { event: 'UnderAttack' }, { event: 'ShieldState', ShieldsUp: false }, { event: 'CollectItems' }, { event: 'Music', MusicTrack: 'Combat_Dogfight' }, null]) {
      expect(isFootFightEvent(e), JSON.stringify(e)).toBe(false);
    }
  });

  it('keeps the latest fighting line\'s own time, only while on foot', () => {
    let last = 0;
    last = nextFootFightAt(last, at(T, { event: 'UnderAttack', Target: 'You' }), false); expect(last).toBe(0);            // aboard: the ship's fight, not this rule's
    last = nextFootFightAt(last, at(T, { event: 'UnderAttack', Target: 'You' }), true);  expect(last).toBe(T);
    last = nextFootFightAt(last, at(T + 50e3, { event: 'Bounty' }), true);               expect(last).toBe(T + 50e3);
    last = nextFootFightAt(last, at(T + 10e3, { event: 'Bounty' }), true);               expect(last).toBe(T + 50e3);     // an older line never winds it back
    last = nextFootFightAt(last, at(T + 90e3, { event: 'CollectItems' }), true);         expect(last).toBe(T + 50e3);
    last = nextFootFightAt(last, { event: 'UnderAttack', Target: 'You' }, true);         expect(last).toBe(T + 50e3);     // no time on the line
  });

  it('holds for two minutes after the latest one, and not at all once back aboard', () => {
    expect(FOOT_FIGHT_HOLD_MS).toBe(120_000);
    expect(footFightHolds(T, true, T + 1)).toBe(true);
    expect(footFightHolds(T, true, T + 119_999)).toBe(true);
    expect(footFightHolds(T, true, T + 120_000)).toBe(false);
    expect(footFightHolds(T, false, T + 1)).toBe(false);
    expect(footFightHolds(0, true, T)).toBe(false);
  });
});
