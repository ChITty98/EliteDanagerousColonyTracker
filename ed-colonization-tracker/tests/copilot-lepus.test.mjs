// 1.96.0 — the add-on game's word at a landing, on the co-pilot's side: a ready-made sentence handed over at the dock,
// due a few seconds later, looked at each tick until it is really spoken, and dropped on undocking or when stale.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { offerLepusLine, cancelLepusLine, detectLepusBeat, setLepusKick, _lepusPending, _resetLepusLine } from '../server/ai/copilotLepus.js';
import { arbitrate, recordSpoken } from '../server/ai/copilotArbiter.js';
import { runCopilot, setInGame } from '../server/ai/copilot.js';
import { parseJournalLines } from '../server/journal/parser.js';

const LINE = 'Dark Lepus: the heist team is back.';
const T0 = 1_800_000_000_000;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); _resetLepusLine(); });
afterEach(() => { _resetLepusLine(); vi.useRealTimers(); });

describe('the sentence waits its turn', () => {
  it('is not due until a few seconds after the dock', () => {
    offerLepusLine(LINE, { now: T0 });
    expect(detectLepusBeat(T0)).toBeNull();
    expect(detectLepusBeat(T0 + 4999)).toBeNull();
    const beat = detectLepusBeat(T0 + 5000);
    expect(beat).toMatchObject({ key: 'lepus-landing', line: LINE, interrupt: false, live: false, mood: 'calm' });
    expect(beat.priority).toBe(58);
  });

  it('is still there after being looked at, until the co-pilot says it has spoken', () => {
    let said = 0;
    offerLepusLine(LINE, { now: T0, onSpoken: () => { said += 1; } });
    expect(detectLepusBeat(T0 + 6000)).not.toBeNull();
    expect(detectLepusBeat(T0 + 20000)).not.toBeNull();   // lost the tick twice: still offered
    expect(said).toBe(0);
    detectLepusBeat(T0 + 30000).onSpoken();
    expect(said).toBe(1);
    expect(_lepusPending()).toBeNull();
    expect(detectLepusBeat(T0 + 31000)).toBeNull();
  });

  it('is dropped when the commander undocks, and nothing is counted as said', () => {
    let said = 0;
    offerLepusLine(LINE, { now: T0, onSpoken: () => { said += 1; } });
    cancelLepusLine();
    expect(detectLepusBeat(T0 + 6000)).toBeNull();
    expect(said).toBe(0);
  });

  it('is dropped unsaid after two minutes: said late it would read as a fault', () => {
    offerLepusLine(LINE, { now: T0 });
    expect(detectLepusBeat(T0 + 120000)).not.toBeNull();
    expect(detectLepusBeat(T0 + 120001)).toBeNull();
    expect(_lepusPending()).toBeNull();
  });

  it('gives way to the sentence of a later landing', () => {
    const said = [];
    offerLepusLine(LINE, { now: T0, onSpoken: () => said.push('first') });
    const old = detectLepusBeat(T0 + 6000);
    offerLepusLine('Dark Lepus: the contact has work.', { now: T0 + 60000, onSpoken: () => said.push('second') });
    expect(detectLepusBeat(T0 + 66000).line).toBe('Dark Lepus: the contact has work.');
    old.onSpoken();                                        // the first, spoken after all: it does not take the second off
    expect(said).toEqual(['first']);
    expect(_lepusPending()).toMatchObject({ line: 'Dark Lepus: the contact has work.' });
  });

  it('takes nothing that is not a sentence', () => {
    offerLepusLine('   ', { now: T0 });
    offerLepusLine(null, { now: T0 });
    expect(_lepusPending()).toBeNull();
  });
});

describe('with no journal line to bring it, it asks for a tick', () => {
  it('a few seconds after the dock, and again every few seconds while it waits', () => {
    const kicks = [];
    setLepusKick((kind) => kicks.push([kind, Date.now() - T0]));
    offerLepusLine(LINE);
    vi.advanceTimersByTime(4999);
    expect(kicks).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(kicks).toEqual([['lepus-landing', 5000]]);
    vi.advanceTimersByTime(16000);
    expect(kicks.map((k) => k[1])).toEqual([5000, 13000, 21000]);
  });

  it('stops asking once the line is spoken', () => {
    let kicks = 0;
    setLepusKick(() => { kicks += 1; const b = detectLepusBeat(); if (b && kicks === 2) b.onSpoken(); });
    offerLepusLine(LINE);
    vi.advanceTimersByTime(60000);
    expect(kicks).toBe(2);
    expect(_lepusPending()).toBeNull();
  });

  it('stops asking when it is cancelled or has gone stale', () => {
    let kicks = 0;
    setLepusKick(() => { kicks += 1; });
    offerLepusLine(LINE);
    vi.advanceTimersByTime(5000);
    cancelLepusLine();
    vi.advanceTimersByTime(60000);
    expect(kicks).toBe(1);
    offerLepusLine(LINE);
    vi.advanceTimersByTime(10 * 60000);
    // 5 s, then every 8 s while under two minutes old: fifteen ticks, and no more after that
    expect(kicks).toBe(1 + 15);
    expect(_lepusPending()).toBeNull();
  });
});

describe('among the other lines', () => {
  const ctx = (quietMs, idleGapSec) => ({
    now: T0 + 1_000_000, lastSpokeAt: T0 + 1_000_000 - quietMs,
    minSpacingMs: Math.max(2000, (idleGapSec - 50) * 250), chattinessMs: idleGapSec * 1000,
    chattyFactor: Math.max(0.15, Math.min(1, (idleGapSec - 60) / 180)),
  });
  const mine = () => { offerLepusLine(LINE, { now: T0 }); return { beat: detectLepusBeat(T0 + 6000), ev: null, synthetic: true, place: null }; };

  it('is held by the spacing after the docking line, then spoken at the first tick past it, at every chattiness', () => {
    for (const gap of [60, 120, 240]) {
      const spacing = Math.max(2000, (gap - 50) * 250);
      // the co-pilot has just said its own line about the dock: the bar is raised, and that place was just spoken of
      recordSpoken('docked', 'Fixture Port', ctx(spacing, gap).lastSpokeAt);
      expect(arbitrate([mine()], ctx(spacing - 1, gap))).toBeNull();
      expect(arbitrate([mine()], ctx(spacing, gap)).beat.key).toBe('lepus-landing');
    }
  });

  it('is not weighed down by what was just said of the station: it is not a remark about the place', () => {
    const c = ctx(48000, 240);
    recordSpoken('docked', 'Fixture Port', c.lastSpokeAt);
    const beat = detectLepusBeat(T0 + 6000) || mine().beat;
    expect(arbitrate([{ beat, ev: null, synthetic: true, place: null }], c)).not.toBeNull();
    // the same line, were it filed under the place, would be held at Quiet
    expect(arbitrate([{ beat, ev: null, synthetic: true, place: 'Fixture Port' }], c)).toBeNull();
  });

  it('never outranks an interrupt', () => {
    const danger = { beat: { key: 'interdiction', priority: 90, interrupt: true }, ev: null, place: null };
    expect(arbitrate([mine(), danger], ctx(60000, 120)).beat.key).toBe('interdiction');
  });
});

describe('through a real co-pilot tick', () => {
  let said; let captured; let spoken;
  const state = {
    settings: { copilotEnabled: true, copilotBackend: 'cli', copilotPersonality: 'tars', copilotIdleGapSec: 120 },
    commanderPosition: { systemName: 'Fixture System' }, currentShip: { type: 'anaconda', cargoCapacity: 500 },
    projects: [], knownStations: {}, knownSystems: {}, scoutedSystems: {},
  };
  const deps = {
    broadcastEvent: (e) => said.push(e), readState: () => state, footNow: () => null,
    captureLine: (rec) => { captured.push(rec); return `cap-${captured.length}`; },
  };
  const iso = () => new Date(Date.now()).toISOString();
  const tick = (events) => runCopilot(parseJournalLines(events.map((e) => JSON.stringify({ timestamp: iso(), ...e }))), state, deps);
  const lines = () => said.filter((e) => e.type === 'copilot_line');
  const mine = () => lines().filter((e) => e.beat === 'lepus-landing');
  const DAY = Date.parse('2026-12-14T05:00:00Z');

  beforeEach(() => { said = []; captured = []; spoken = 0; vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date'] }); _resetLepusLine(); setInGame(true, 'test'); });
  afterEach(() => { _resetLepusLine(); vi.useRealTimers(); });

  it('is said word for word once it is due and the spacing allows, free, and only then counted as said', async () => {
    vi.setSystemTime(DAY);
    offerLepusLine(LINE, { onSpoken: () => { spoken += 1; } });
    await tick([{ event: 'TestNothing' }]);                 // the tick of the dock itself: whatever is said, it is not this
    expect(mine()).toHaveLength(0);
    expect(spoken).toBe(0);
    expect(lines()).toHaveLength(1);                        // the co-pilot's own line at that tick (here, its idle pool)

    vi.setSystemTime(DAY + 6000);                           // due, but the co-pilot spoke six seconds ago: held by the spacing
    await tick([{ event: 'TestNothing' }]);
    expect(lines()).toHaveLength(1);
    expect(_lepusPending()).not.toBeNull();

    vi.setSystemTime(DAY + 30000);                          // past the spacing
    await tick([{ event: 'TestNothing' }]);
    expect(mine()).toHaveLength(1);
    expect(mine()[0]).toMatchObject({ line: LINE, mood: 'calm', usage: { costUsd: 0, canned: true } });
    expect(captured.find((r) => r.beat === 'lepus-landing')).toMatchObject({ source: 'literal', prose: LINE, inputs: null });
    expect(spoken).toBe(1);
    expect(_lepusPending()).toBeNull();

    vi.setSystemTime(DAY + 90000);                          // and it is not said twice
    await tick([{ event: 'TestNothing' }]);
    expect(mine()).toHaveLength(1);
  });

  it('is held in a fight like every other line, and said when the fight is over', async () => {
    const t = DAY + 3 * 3600e3;
    vi.setSystemTime(t);
    offerLepusLine(LINE, { onSpoken: () => { spoken += 1; } });
    await tick([{ event: 'Music', MusicTrack: 'Combat_Dogfight' }]);
    vi.setSystemTime(t + 40000);
    await tick([{ event: 'TestNothing' }]);
    expect(lines()).toHaveLength(0);
    expect(spoken).toBe(0);
    expect(_lepusPending()).not.toBeNull();

    vi.setSystemTime(t + 60000);
    await tick([{ event: 'Music', MusicTrack: 'Starport' }]);
    expect(mine()).toHaveLength(1);
    expect(spoken).toBe(1);
  });

  it('is not said with the co-pilot switched off, and nothing is counted as said', async () => {
    const t = DAY + 6 * 3600e3;
    vi.setSystemTime(t);
    state.settings.copilotEnabled = false;
    try {
      offerLepusLine(LINE, { onSpoken: () => { spoken += 1; } });
      vi.setSystemTime(t + 30000);
      await tick([{ event: 'TestNothing' }]);
      expect(lines()).toHaveLength(0);
      expect(spoken).toBe(0);
    } finally { state.settings.copilotEnabled = true; }
  });
});
