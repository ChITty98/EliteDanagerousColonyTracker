// 1.96.0 — the Cockpit lists the last 50 lines from the co-pilot's own record, so a line spoken while another page
// was open, or before a reload, can still be rated. recent() reads only the end of the record. Every line here is made up.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCaptureStore } from '../server/ai/copilotCapture.js';

let dir;
let file;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-capture-')); file = path.join(dir, 'captures.jsonl'); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const say = (store, n, source = 'canned') => store.capture({ source, persona: 'tars', beat: `fixture-${n}`, mood: 'calm', prose: `Fixture line ${n}.`, inputs: null });

describe('the last lines from the record', () => {
  it('are none when nothing has been recorded', () => {
    expect(createCaptureStore(file).recent()).toEqual([]);
    fs.writeFileSync(file, '');
    expect(createCaptureStore(file).recent()).toEqual([]);
  });

  it('come newest first, each with what the page shows of it', () => {
    const store = createCaptureStore(file);
    const a = say(store, 1);
    const b = say(store, 2, 'live');
    const c = say(store, 3, 'literal');
    const got = store.recent();
    expect(got.map((l) => l.id)).toEqual([c, b, a]);
    expect(got[1]).toMatchObject({ id: b, line: 'Fixture line 2.', mood: 'calm', beat: 'fixture-2', live: true, rating: null });
    expect(got[0].live).toBe(false);
    expect(Object.keys(got[0]).sort()).toEqual(['beat', 'id', 'line', 'live', 'mood', 'rating', 'ts']);   // never the inputs or the trigger
    expect(Number.isFinite(Date.parse(got[0].ts))).toBe(true);
  });

  it('carry the rating each has now: the latest one stands', () => {
    const store = createCaptureStore(file);
    const a = say(store, 1);
    const b = say(store, 2);
    const c = say(store, 3);
    store.rate(a, 1);
    store.rate(b, -1, 'repeated');
    store.rate(b, 1);
    const byId = Object.fromEntries(store.recent().map((l) => [l.id, l.rating]));
    expect(byId).toEqual({ [a]: 1, [b]: 1, [c]: null });
  });

  it('are fifty unless asked otherwise, and never more than were recorded', () => {
    const store = createCaptureStore(file);
    const ids = [];
    for (let n = 1; n <= 64; n++) ids.push(say(store, n));
    const got = store.recent();
    expect(got).toHaveLength(50);
    expect(got[0].id).toBe(ids[63]);
    expect(got[49].id).toBe(ids[14]);
    expect(store.recent(3).map((l) => l.line)).toEqual(['Fixture line 64.', 'Fixture line 63.', 'Fixture line 62.']);
    expect(store.recent(1000)).toHaveLength(64);
  });

  it('skip a record cut short and anything that is not a line', () => {
    const store = createCaptureStore(file);
    const a = say(store, 1);
    fs.appendFileSync(file, '{"kind":"line","id":"cut-short","prose":"Fixture li\n');
    fs.appendFileSync(file, 'not json at all\n');
    fs.appendFileSync(file, `${JSON.stringify({ kind: 'line', id: 'no-words', prose: '' })}\n`);
    fs.appendFileSync(file, `${JSON.stringify({ kind: 'rating', id: 'nobody', rating: 1 })}\n`);
    const b = say(store, 2);
    expect(store.recent().map((l) => l.id)).toEqual([b, a]);
  });

  it('read only the end of a long record, and read further back when the end holds too few lines', () => {
    const store = createCaptureStore(file);
    const early = [];
    for (let n = 1; n <= 40; n++) early.push(say(store, n));
    store.rate(early[39], 1);
    // 700 KB of other records after them: ratings for lines far back, each padded by a long comment
    const filler = `${JSON.stringify({ kind: 'rating', id: 'long-ago', ts: '2026-01-01T00:00:00.000Z', rating: -1, reason: null, comment: 'x'.repeat(900) })}\n`;
    fs.appendFileSync(file, filler.repeat(700));
    const late = [];
    for (let n = 41; n <= 60; n++) late.push(say(store, n));
    expect(fs.statSync(file).size).toBeGreaterThan(600 * 1024);
    // the last 256 KB holds only the twenty late lines: the read doubles back until it has fifty
    const got = store.recent();
    expect(got).toHaveLength(50);
    expect(got.slice(0, 20).map((l) => l.id)).toEqual([...late].reverse());
    expect(got.slice(20).map((l) => l.id)).toEqual(early.slice(10).reverse());
    expect(got[20]).toMatchObject({ id: early[39], rating: 1 });   // a rating written long before the end still counts
    // and twenty is answered from the end alone
    expect(store.recent(20).map((l) => l.id)).toEqual([...late].reverse());
  });

  it('keep words in other alphabets whole when the read starts mid-record', () => {
    const store = createCaptureStore(file);
    const pad = `${JSON.stringify({ kind: 'rating', id: 'long-ago', rating: 1, comment: 'é'.repeat(700) })}\n`;
    fs.appendFileSync(file, pad.repeat(400));
    const id = store.capture({ source: 'live', persona: 'tars', beat: 'fixture', mood: 'awe', prose: 'Señal — très bien, 你好.' });
    expect(store.recent(1)).toMatchObject([{ id, line: 'Señal — très bien, 你好.', mood: 'awe', live: true }]);
  });
});
