// 1.65.0 — the add-on game's one door for a host: the /api/lepus/* handler. It saves in the folder it is given (a
// temporary one here, never the app's own), tells the host when something changed, and keeps the dice out of sight
// unless a simulation asks for them.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createLepusApi } from '../server/lepus/api.js';
import { RUN_FILES } from '../server/lepus/store.js';

let dir;
let pings;
let api;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-test-'));
  pings = 0;
  api = createLepusApi({ dir, notify: () => { pings += 1; }, now: () => 1234567 });
});
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

/** One request through the handler; resolves with { handled, status, body }. */
function call(method, url, body, door = api) {
  return new Promise((resolve) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method;
    const res = {
      status: 0,
      writeHead(s) { this.status = s; },
      end(text) { resolve({ handled: true, status: this.status, body: JSON.parse(text) }); },
    };
    const handled = door.handle(req, res, new URL(url, 'http://localhost'));
    if (!handled) resolve({ handled: false, status: 0, body: null });
  });
}
const sim = (body, q = '') => call('POST', `/api/lepus/sim${q}`, body);
const act = (body) => call('POST', '/api/lepus/act', body);

describe('the Bay 42a request handler', () => {
  it('leaves every other path to the host', async () => {
    expect((await call('GET', '/api/state')).handled).toBe(false);
    expect((await call('GET', '/api/lepus')).handled).toBe(false);
  });

  it('answers with the simulation, and saves it in the folder it was given', async () => {
    const r = await call('GET', '/api/lepus/state');
    expect(r.status).toBe(200);
    expect(r.body.view).toMatchObject({ mode: 'sim', coins: 0, bay: null, debug: null });
    expect(r.body.view.calendar).toEqual({ day0: '1970-01-01' }); // its days dated from when it began (1.77.0)
    expect(fs.existsSync(path.join(dir, RUN_FILES.sim))).toBe(false); // a look changes nothing
    await sim({ type: 'reset', seed: 42, leadFaction: 'Fixture Faction', station: 'Fixture Port' });
    const saved = JSON.parse(fs.readFileSync(path.join(dir, RUN_FILES.sim), 'utf8'));
    expect(saved).toMatchObject({ mode: 'sim', leadFaction: 'Fixture Faction', rng: { seed: 42 } });
    expect(fs.readdirSync(dir)).toEqual([RUN_FILES.sim]); // no half-written file left behind
  });

  it('plays the panel\'s inputs and tells the host each time something changed', async () => {
    await sim({ type: 'reset', seed: 42, leadFaction: 'Fixture Faction' });
    await sim({ type: 'onfoot' });
    await sim({ type: 'onfoot', side: 'rival' });   // 1.80.0: 4 + 6 coins, as two jobs paid before
    const docked = await sim({ type: 'dock', where: 'lead' });
    expect(docked.body.view.dock).toMatchObject({ faction: 'Fixture Faction', leadControlled: true });
    const bought = await act({ type: 'buyBay' });
    expect(bought.body).toMatchObject({ ok: true });
    expect(bought.body.view.bay.station).toBe('Aligned-faction station');
    expect(bought.body.view.coins).toBe(1);
    expect(pings).toBe(5);
    const t = await sim({ type: 'time', minutes: 12 });
    expect(t.body.view.clock.playSeconds).toBe(720);
    expect((await sim({ type: 'tick' })).body.view.clock.day).toBe(1);
    expect((await sim({ type: 'dock', where: 'carrier' })).body.view.dock.faction).toBeNull();
    expect((await sim({ type: 'dock', where: 'elsewhere' })).body.view.dock.isBay).toBe(false);
  });

  it('a refused action says why and changes nothing', async () => {
    await sim({ type: 'reset', seed: 42 });
    const before = pings;
    const r = await act({ type: 'buyBay' });
    expect(r.body.ok).toBe(false);
    expect(r.body.error).toMatch(/aligned faction controls/);
    expect(pings).toBe(before);
    expect((await act({ type: 'reset' })).status).toBe(400);
    expect((await act({ type: 'decide', missionId: 'm404', choice: 'press' })).body.error).toMatch(/not waiting on an answer/);
    expect((await sim({ type: 'time', minutes: 0 })).body.error).toMatch(/1 to 600 minutes/);
    expect((await sim({ type: 'nonsense' })).body.ok).toBe(false);
    expect((await call('POST', '/api/lepus/nowhere', {})).status).toBe(404);
    // your run, before it has begun, is an answer and not an error: there is nothing to show yet (tests/lepus-real.test.mjs)
    expect((await call('GET', '/api/lepus/state?run=real')).body).toMatchObject({ ok: true, run: 'real', hasReal: false, view: null });
  });

  it('shows the dice only when asked', async () => {
    await sim({ type: 'reset', seed: 42 });
    const ff = await sim({ type: 'fastforward', docks: 40, onFootEvery: 4 }, '?debug=1');
    expect(ff.body.summary).toMatchObject({ docks: 40, onFootMissions: 10 });
    expect(ff.body.view.debug.rng.seed).toBe(42);
    expect(ff.body.view.debug.log.length).toBeGreaterThan(0);
    expect((await call('GET', '/api/lepus/state')).body.view.debug).toBeNull();
  });

  it('the board\'s preview answers without changing the run', async () => {
    await sim({ type: 'reset', seed: 42 });
    const before = pings;
    const r = await call('POST', '/api/lepus/preview', { assignments: [], riskiest: null });
    expect(r.body.preview.ok).toBe(false);
    expect(pings).toBe(before);
  });

  it('a second start picks the run up where it was left', async () => {
    await sim({ type: 'reset', seed: 42 });
    await sim({ type: 'onfoot' });
    await sim({ type: 'time', minutes: 30 });
    const again = createLepusApi({ dir, notify: () => {} });
    const r = await call('GET', '/api/lepus/state', undefined, again);
    expect(r.body.view).toMatchObject({ coins: 4, clock: { playSeconds: 1800 } });
  });

  it('plays a haul loop with one input, and turns the day by itself', async () => {
    await sim({ type: 'reset', seed: 42, leadFaction: 'Fixture Faction' });
    const first = await sim({ type: 'next', minutes: 8, tickEvery: 3 });
    expect(first.status).toBe(200);
    expect(first.body.next).toEqual({ minutes: 8, tickEvery: 3, ticked: false, day: 0, docksToTick: 2 });
    expect(first.body.view.clock).toMatchObject({ playSeconds: 480, day: 0 });
    expect(first.body.view.dock).toMatchObject({ leadControlled: true });
    expect(first.body.view.simLoop).toEqual({ docksSinceTick: 1 });
    await sim({ type: 'next', minutes: 8, tickEvery: 3 });
    const third = await sim({ type: 'next', minutes: 8, tickEvery: 3 });
    expect(third.body.next).toMatchObject({ ticked: true, day: 1, docksToTick: 3 });
    expect(third.body.view.clock).toMatchObject({ playSeconds: 1440, day: 1 });
    // a tick passed by hand starts the count again
    await sim({ type: 'next', minutes: 8, tickEvery: 3 });
    const byHand = await sim({ type: 'tick' });
    expect(byHand.body.view.simLoop).toEqual({ docksSinceTick: 0 });
    expect(byHand.body.view.clock.day).toBe(2);
  });

  it('a save from another version is not loaded', async () => {
    fs.writeFileSync(path.join(dir, RUN_FILES.sim), JSON.stringify({ version: 999, mode: 'sim', coins: 77 }));
    expect((await call('GET', '/api/lepus/state')).body.view.coins).toBe(0);
  });
});
