// 1.94.0 — the Companion's approach takeover: which run holds the page, when it gives the page back, and the words it shows.
import { describe, it, expect } from 'vitest';
import {
  reduceLiveApproach, initialLiveApproach, STALE_MS, FINISH_MS,
  coachParts, wordTone, vsShortest, lineReading, padOf, phaseSteps, finishLine, fmtDist, fmtAlt, fmtSpeed, fmtClock,
} from '../src/lib/liveApproach.ts';

const T = { key: 'port:3228123', name: 'Ma Gateway', kind: 'port', body: 'Col 285 Sector 2 a' };
const fig = (extra = {}) => ({ runId: 'r1', target: { key: T.key, name: T.name, kind: 'port' }, phase: 'Orbital cruise', t: 40, gateT: 10, runT: 30, dist: 82000, alt: 31000, speed: 1450, slope: 21, computer: false, vsShortestS: 3, vsShortestAltM: 400, lineAltM: 30600, lineDeg: 20, countdownS: 9.4, coach: 'ON TRACK · 3 s ahead of shortest', word: 'ON TRACK', at: '2026-12-14T07:00:40Z', ...extra });
const run = (s, type, ev, now = 1000) => reduceLiveApproach(s, { type, ev, now });

describe('which run holds the page', () => {
  it('a run that starts takes the page, with no figures until the first fix', () => {
    const s = run(initialLiveApproach, 'approach_start', { runId: 'r1', body: T.body, target: T, timestamp: '2026-12-14T07:00:00Z' });
    expect(s.live.runId).toBe('r1');
    expect(s.live.target.name).toBe('Ma Gateway');
    expect(s.live.figures).toBeNull();
  });

  it('a sample updates the figures; a sample for a run never seen opens it (the page was opened mid-run)', () => {
    const s = run(initialLiveApproach, 'approach_sample', fig());
    expect(s.live.runId).toBe('r1');
    expect(s.live.target.name).toBe('Ma Gateway');
    expect(s.live.figures.dist).toBe(82000);
    const s2 = run(s, 'approach_sample', fig({ dist: 60000, t: 41 }), 2000);
    expect(s2.live.figures.dist).toBe(60000);
    expect(s2.live.heardAt).toBe(2000);
  });

  it('marks are kept once, and only for the run on the page', () => {
    let s = run(initialLiveApproach, 'approach_sample', fig());
    s = run(s, 'approach_mark', { runId: 'r1', mark: { kind: 'docking_granted', t: 120, pad: 12 } });
    s = run(s, 'approach_mark', { runId: 'r1', mark: { kind: 'docking_granted', t: 120, pad: 12 } });
    s = run(s, 'approach_mark', { runId: 'other', mark: { kind: 'glide_start', t: 60 } });
    expect(s.live.marks).toEqual([{ kind: 'docking_granted', t: 120, pad: 12 }]);
    expect(padOf(s.live.marks)).toBe(12);
  });

  it('the dock gives the page back and leaves the finish line', () => {
    let s = run(initialLiveApproach, 'approach_sample', fig());
    s = run(s, 'approach_complete', { run: { id: 'r1', target: T, endKind: 'docked', clean: true, runS: 161, totalS: 190 }, newShortest: false, summary: { shortest: { runS: 150 } } }, 5000);
    expect(s.live).toBeNull();
    expect(s.finish).toMatchObject({ runId: 'r1', name: 'Ma Gateway', endKind: 'docked', runS: 161, shortestS: 150, newShortest: false });
    expect(finishLine(s.finish)).toBe('Docked at Ma Gateway · 2:41 from 100 km · shortest 2:30');
  });

  it('a sample or a snapshot that lands after the dock does not take the page back', () => {
    let s = run(initialLiveApproach, 'approach_sample', fig());
    s = run(s, 'approach_complete', { run: { id: 'r1', target: T, endKind: 'docked', clean: true, runS: 161 }, newShortest: true });
    s = run(s, 'approach_sample', fig({ t: 200 }));
    expect(s.live).toBeNull();
    s = reduceLiveApproach(s, { type: 'snapshot', live: { runId: 'r1', target: T, marks: [], figures: fig() }, now: 1100 });
    expect(s.live).toBeNull();
  });

  it('a dropped run gives the page back', () => {
    let s = run(initialLiveApproach, 'approach_sample', fig());
    s = run(s, 'approach_abandoned', { runId: 'r1', reason: 'LeaveBody' });
    expect(s.live).toBeNull();
    expect(s.finish).toBeNull();
  });

  it('an abandon for another run leaves the page alone', () => {
    let s = run(initialLiveApproach, 'approach_sample', fig());
    s = run(s, 'approach_abandoned', { runId: 'r0' });
    expect(s.live.runId).toBe('r1');
  });

  it('the server\'s answer on load or reconnect is the truth: a run it holds takes the page, none clears it', () => {
    let s = reduceLiveApproach(initialLiveApproach, { type: 'snapshot', live: { runId: 'r2', startedAt: 'x', body: T.body, target: T, ship: { type: 'python', name: 'Python' }, marks: [{ kind: 'docking_granted', t: 5, pad: 3 }], figures: fig({ runId: 'r2' }) }, now: 10 });
    expect(s.live.runId).toBe('r2');
    expect(s.live.ship.name).toBe('Python');
    expect(padOf(s.live.marks)).toBe(3);
    s = reduceLiveApproach(s, { type: 'snapshot', live: null, now: 20 });
    expect(s.live).toBeNull();
  });

  it('a run not heard of for STALE_MS is let go; the finish line goes after FINISH_MS', () => {
    let s = run(initialLiveApproach, 'approach_sample', fig(), 0);
    s = reduceLiveApproach(s, { type: 'tick', now: STALE_MS - 1 });
    expect(s.live).not.toBeNull();
    s = reduceLiveApproach(s, { type: 'tick', now: STALE_MS + 1 });
    expect(s.live).toBeNull();
    s = run(s, 'approach_complete', { run: { id: 'r1', endKind: 'touchdown', clean: true, runS: 90 }, newShortest: false }, 100);
    s = reduceLiveApproach(s, { type: 'tick', now: 100 + FINISH_MS - 1 });
    expect(s.finish).not.toBeNull();
    s = reduceLiveApproach(s, { type: 'tick', now: 100 + FINISH_MS + 1 });
    expect(s.finish).toBeNull();
  });

  it('a new run clears the last one\'s finish line', () => {
    let s = run(initialLiveApproach, 'approach_complete', { run: { id: 'r1', endKind: 'docked', clean: true, runS: 90 }, newShortest: false });
    s = run(s, 'approach_start', { runId: 'r2', target: T });
    expect(s.finish).toBeNull();
    expect(s.live.runId).toBe('r2');
  });
});

describe('the words', () => {
  it('the coach word stands alone, the rest of the line goes under it', () => {
    expect(coachParts(fig())).toEqual({ word: 'ON TRACK', rest: '3 s ahead of shortest' });
    expect(coachParts(fig({ word: null, coach: 'request docking in 1.2 km · 4 s behind shortest' }))).toEqual({ word: null, rest: 'request docking in 1.2 km · 4 s behind shortest' });
    expect(coachParts(null)).toEqual({ word: null, rest: '' });
  });

  it('word colours', () => {
    expect(wordTone('ON TRACK')).toBe('good');
    expect(wordTone('DECREASE SPEED')).toBe('bad');
    expect(wordTone('ENTRY HOT (early)')).toBe('bad');
    expect(wordTone('ENTRY SHARP')).toBe('warn');
    expect(wordTone('DROPPING SHORT')).toBe('warn');
    expect(wordTone('INCREASE SPEED')).toBe('info');
  });

  it('ahead, behind or level with the shortest run', () => {
    expect(vsShortest(3)).toEqual({ text: '3 s ahead', tone: 'ahead' });
    expect(vsShortest(-7)).toEqual({ text: '7 s behind', tone: 'behind' });
    expect(vsShortest(0)).toEqual({ text: 'level', tone: 'level' });
    expect(vsShortest(null).tone).toBe('none');
  });

  it('height against the shortest run\'s line', () => {
    expect(lineReading(fig())).toBe('Shortest run here: 30.6 km at 20° · you are 0.4 km high');
    expect(lineReading(fig({ vsShortestAltM: -90 }))).toBe('Shortest run here: 30.6 km at 20° · you are on the line');
    expect(lineReading(fig({ vsShortestAltM: null }))).toBeNull();
  });

  it('phases in order; a surface site has no docking phase', () => {
    expect(phaseSteps('Glide', 'port').map((p) => p.state)).toEqual(['done', 'done', 'now', 'next', 'next']);
    expect(phaseSteps('Glide', 'site').map((p) => p.phase)).toEqual(['Gravity well', 'Orbital cruise', 'Glide', 'Normal flight']);
    expect(phaseSteps(null, 'port').every((p) => p.state === 'next')).toBe(true);
  });

  it('finish lines', () => {
    const base = { runId: 'r', name: 'Ma Gateway', clean: true, runS: 125, newShortest: false, shortestS: null, shownAt: 0 };
    expect(finishLine({ ...base, endKind: 'docked', newShortest: true })).toBe('Docked at Ma Gateway · 2:05 from 100 km · new shortest run');
    expect(finishLine({ ...base, endKind: 'touchdown', clean: false })).toBe('Touched down at Ma Gateway · 2:05 from 100 km · not counted');
    expect(finishLine({ ...base, endKind: 'dropped' })).toBe('Dropped out of supercruise: too fast for the body');
  });

  it('figures', () => {
    expect(fmtDist(640)).toBe('640 m');
    expect(fmtDist(4250)).toBe('4.3 km');
    expect(fmtDist(82000)).toBe('82 km');
    expect(fmtDist(null)).toBe('—');
    expect(fmtSpeed(1480)).toBe('1.5 km/s');
    expect(fmtAlt(31000)).toBe('31.0 km');
    expect(fmtAlt(450)).toBe('450 m');
    expect(fmtSpeed(212)).toBe('212 m/s');
    expect(fmtClock(9.4)).toBe('0:09');
    expect(fmtClock(59.6)).toBe('1:00');
  });
});
