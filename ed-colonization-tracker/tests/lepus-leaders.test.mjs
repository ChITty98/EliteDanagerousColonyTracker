// 1.81.0 — each faction's leader, named on the commander's word, with a picture they give; the graded regard meter.
// Every name here is a fixture.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { newRun, applyInput, view } from '../server/lepus/engine.js';
import { fastForward } from '../server/lepus/autoplay.js';
import { leaderKey, leaderName, withLeader } from '../server/lepus/leaders.js';
import { moveRegard } from '../server/lepus/regard.js';
import { migrate } from '../server/lepus/migrate.js';
import { ART_FOLDER, createLepusApi } from '../server/lepus/api.js';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const RIVAL = 'Fixture Rival';
const THIRD = 'Fixture Third';
const PORT = 'Fixture Port';
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const onFoot = (id, more = {}) => ({ type: 'onfoot', forLead: true, missionId: id, ...more });
const rivalFoot = (id, more = {}) => ({ type: 'onfoot', side: 'rival', faction: RIVAL, missionId: id, ...more });
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
const local = (s) => {
  s.local = { systemAddress: 'sim', system: 'Fixture System', factions: [LEAD, RIVAL, THIRD].map((name) => ({ name, influence: null })), day: s.clock.day };
  return s;
};
const last = (s) => s.feed[s.feed.length - 1].text;

describe("a faction's leader", () => {
  it('is named on the commander\'s word, for the aligned faction, the bay\'s system or a faction dealt with', () => {
    const s = local(run());
    expect(applyInput(s, { type: 'nameLeader', faction: LEAD, name: '  Vice   Fixture  Hall ' })).toBeNull();
    expect(leaderName(s, LEAD)).toBe('Vice Fixture Hall');
    expect(last(s)).toBe(`${LEAD} is led by Vice Fixture Hall.`);
    expect(applyInput(s, { type: 'nameLeader', faction: 'fixture rival', name: 'Proven Fixture Beck' })).toBeNull();
    expect(leaderName(s, RIVAL)).toBe('Proven Fixture Beck');
    expect(s.leaders['fixture rival'].faction).toBe(RIVAL);
    expect(applyInput(s, { type: 'nameLeader', faction: 'Far Fixture', name: 'Nobody Fixture' })).toMatch(/not a faction this run knows/);
    expect(applyInput(s, { type: 'nameLeader', faction: LEAD, name: '1234' })).toMatch(/as the game shows it/);
    go(s, { type: 'nameLeader', faction: LEAD, name: 'Vice Fixture Hale' });
    expect(last(s)).toBe(`${LEAD} is led by Vice Fixture Hale now, where it was Vice Fixture Hall.`);
    go(s, { type: 'nameLeader', faction: LEAD, name: '' });
    expect(leaderName(s, LEAD)).toBeNull();
    expect(leaderKey('HIP 104349 Ring')).toBe('hip-104349-ring');
  });

  it('is spoken of with the faction when its regard changes', () => {
    const s = local(withBay());
    go(s, { type: 'nameLeader', faction: RIVAL, name: 'Proven Fixture Beck' });
    expect([withLeader(s, RIVAL), withLeader(s, THIRD)]).toEqual([`${RIVAL} (Proven Fixture Beck)`, THIRD]);
    moveRegard(s, RIVAL, -4);   // the rival's own job in withBay left it tolerating the organization
    expect(last(s)).toBe(`${RIVAL} (Proven Fixture Beck) is wary of Dark Lepus now.`);
  });

  it('calls in Orion by name', () => {
    const saved = R.REGARD.orion.chance.low;
    try {
      R.REGARD.orion.chance.low = 1;
      const s = local(withBay());
      go(s, { type: 'nameLeader', faction: RIVAL, name: 'Proven Fixture Beck' });
      moveRegard(s, RIVAL, -12);
      go(s, { type: 'tick' });
      expect(s.feed.map((f) => f.text)).toContain(`Proven Fixture Beck has been asking after Orion. Orion's hounds have been seen around ${PORT}.`);
    } finally {
      R.REGARD.orion.chance.low = saved;
    }
  });

  it('names who a job was done for in its debrief, with their leader', () => {
    const s = local(withBay(5));
    for (const [faction, name] of [[LEAD, 'Vice Fixture Hall'], [RIVAL, 'Proven Fixture Beck'], [THIRD, 'Governor Fixture Sarg']]) go(s, { type: 'nameLeader', faction, name });
    fastForward(s, { docks: 80, minutesPerLoop: 12, onFootEvery: 0, tickEvery: 20 });
    const lines = s.missions.filter((m) => m.debrief && m.debrief.success && m.giver).flatMap((m) => m.debrief.lines).filter((l) => l.startsWith('Done for '));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => /\((Vice Fixture Hall|Proven Fixture Beck|Governor Fixture Sarg)\)/.test(l))).toBe(true);
  });

  it('shows on the board beside its faction', () => {
    const s = local(withBay(11));
    go(s, { type: 'nameLeader', faction: RIVAL, name: 'Proven Fixture Beck' });
    s.board = { drawnAtDock: s.dock.seq, offers: [{ kind: 'heist', risk: 'low', level: 0, seconds: 600, giver: RIVAL, against: THIRD, noise: { win: 0, clean: 0 } }] };
    expect(view(s).board.offers[0]).toMatchObject({ giverLeader: 'Proven Fixture Beck', againstLeader: null, giverKey: 'fixture-rival', againstKey: 'fixture-third' });
  });
});

describe('the regard meter', () => {
  it('shows where a faction stands, where it stood when the day turned, and which way it has moved', () => {
    const s = local(run());
    go(s, rivalFoot('a'));
    const row = () => view(s).regard.find((x) => x.name === RIVAL);
    expect(row()).toMatchObject({ position: 2, dayStart: 0, moved: 'up', key: 'fixture-rival' });
    go(s, { type: 'tick' });
    expect(row()).toMatchObject({ position: 2, dayStart: 2, moved: null });
    go(s, onFoot('b', { against: RIVAL }));
    expect(row()).toMatchObject({ position: 0, dayStart: 2, moved: 'down', word: 'knows of it' });
    expect(view(s).regard.find((x) => x.name === THIRD)).toMatchObject({ position: null, dayStart: null, moved: null, word: 'unaware' });
  });

  it('gives the page each word\'s start and a notch for each job\'s worth, never a figure of its own', () => {
    expect(view(run()).rules.regard).toEqual({
      cap: 12, step: 2,
      bands: [{ word: 'approves', from: 6 }, { word: 'tolerates', from: 2 }, { word: 'knows of it', from: -1 }, { word: 'wary', from: -5 }, { word: 'wants it stopped', from: -12 }],
    });
  });
});

/** A request to an add-on API; the answer's status, content type and body (parsed when it is JSON). */
function request(api, method, url, body) {
  return new Promise((resolve) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))]);
    req.method = method;
    req.headers = {};
    const res = {
      status: 0, type: null,
      writeHead(code, head = {}) { this.status = code; this.type = head['Content-Type'] || null; },
      end(data) { resolve({ status: this.status, type: this.type, body: this.type === 'application/json' ? JSON.parse(String(data)) : data }); },
    };
    if (!api.handle(req, res, new URL(url, 'http://localhost'))) resolve({ status: 0, type: null, body: null });
  });
}

describe("a leader's picture", () => {
  let dir;
  let api;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('IHDR fixture picture bytes')]);
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-leaders-'));
    api = createLepusApi({ dir, notify: () => {}, now: () => 1234567 });
  });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const call = (method, url, body) => request(api, method, url, body);
  const file = (key) => path.join(dir, ART_FOLDER, `leader-${key}.png`);

  it('is kept beside the saves as a PNG named by its faction, listed with the view, served, and can be taken away', async () => {
    expect(await call('POST', `/api/lepus/portrait?faction=${encodeURIComponent('HIP 104349 Ring')}`, png)).toMatchObject({ status: 200, body: { ok: true } });
    expect(fs.readFileSync(file('hip-104349-ring')).equals(png)).toBe(true);
    expect((await call('GET', '/api/lepus/state?run=sim')).body.view.pictures).toEqual({ 'hip-104349-ring': expect.any(Number) });
    expect(await call('GET', '/api/lepus/art/leader-hip-104349-ring')).toMatchObject({ status: 200, type: 'image/png' });
    expect(await call('DELETE', '/api/lepus/portrait?faction=HIP%20104349%20Ring')).toMatchObject({ status: 200, body: { ok: true } });
    expect(fs.existsSync(file('hip-104349-ring'))).toBe(false);
    expect((await call('GET', '/api/lepus/state?run=sim')).body.view.pictures).toEqual({});
  });

  it('refuses what is not a PNG, what is too large, and a picture for no faction, and writes nothing', async () => {
    expect((await call('POST', '/api/lepus/portrait?faction=Fixture%20Faction', Buffer.from('GIF89a fixture'))).status).toBe(400);
    expect((await call('POST', '/api/lepus/portrait?faction=Fixture%20Faction', Buffer.concat([png, Buffer.alloc(R.LEADERS.pictureMax)]))).status).toBe(413);
    expect((await call('POST', '/api/lepus/portrait', png)).status).toBe(400);
    expect(fs.existsSync(path.join(dir, ART_FOLDER))).toBe(false);
  });

  it('serves a leader\'s picture by its key and nothing else from the folder', async () => {
    fs.mkdirSync(path.join(dir, ART_FOLDER), { recursive: true });
    fs.writeFileSync(path.join(dir, ART_FOLDER, 'fixture-other.png'), png);
    expect((await call('GET', '/api/lepus/art/fixture-other')).status).toBe(404);
    expect((await call('GET', '/api/lepus/art/leader-..%2Ffixture-other')).status).toBe(404);
  });
});

// 1.93.0 — "Use my next F10": the host says which screenshot it filed last, and the page is handed it only when it
// was taken after the button was hit.
describe("the commander's next F10, for a leader's picture", () => {
  const T = 1_800_000_000_000;      // the host's time when the button is hit
  let dir;
  let shot;                         // what the host's latestShot() answers
  let api;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fixture screenshot bytes')]);
  const put = (name, bytes = jpeg) => { const f = path.join(dir, name); fs.writeFileSync(f, bytes); return f; };
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-shot-'));
    shot = null;
    api = createLepusApi({ dir, notify: () => {}, now: () => T, latestShot: () => shot });
  });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const call = (method, url) => request(api, method, url);

  it('is not offered by a host that files no screenshots', async () => {
    const plain = createLepusApi({ dir, notify: () => {}, now: () => T });
    expect((await request(plain, 'GET', '/api/lepus/shot')).body).toEqual({ ok: true, watch: false, now: T, shot: null });
    expect((await request(plain, 'GET', `/api/lepus/shot?since=${T - 5000}`)).body.shot).toBe(null);
    expect((await request(plain, 'GET', '/api/lepus/shot/image?id=img_fixture')).status).toBe(404);
  });

  it('tells the page the host\'s time first, and names no screenshot until asked for one since a time', async () => {
    shot = { id: 'img_fixture_1', at: T + 3000, filedAt: T + 4000, file: put('img_fixture_1.jpg') };
    expect((await call('GET', '/api/lepus/shot')).body).toEqual({ ok: true, watch: true, now: T, shot: null });
    expect((await call('GET', '/api/lepus/shot?since=0')).body.shot).toBe(null);
    expect((await call('GET', '/api/lepus/shot?since=nonsense')).body.shot).toBe(null);
  });

  it('hands over a screenshot filed after the button was hit, and its picture by its id only', async () => {
    expect((await call('GET', `/api/lepus/shot?since=${T}`)).body.shot).toBe(null);            // none taken yet
    // Taken 300 ms after the button: the game stamps it to the second, so its time is a little before the button's.
    shot = { id: 'img_fixture_2', at: T - 700, filedAt: T + 1900, file: put('img_fixture_2.jpg') };
    expect((await call('GET', `/api/lepus/shot?since=${T}`)).body).toEqual({ ok: true, watch: true, now: T, shot: { id: 'img_fixture_2', at: T - 700 } });
    const pic = await call('GET', '/api/lepus/shot/image?id=img_fixture_2');
    expect(pic).toMatchObject({ status: 200, type: 'image/jpeg' });
    expect(Buffer.from(pic.body).equals(jpeg)).toBe(true);
    expect((await call('GET', '/api/lepus/shot/image?id=img_fixture_1')).status).toBe(404);   // not the newest
    expect((await call('GET', '/api/lepus/shot/image')).status).toBe(404);
    expect((await call('GET', `/api/lepus/shot/image?id=${encodeURIComponent('../img_fixture_2')}`)).status).toBe(404);
  });

  it('never hands over one filed before the button, nor an old one the host only read afterwards', async () => {
    shot = { id: 'img_fixture_3', at: T - 4000, filedAt: T - 2500, file: put('img_fixture_3.jpg') };
    expect((await call('GET', `/api/lepus/shot?since=${T}`)).body.shot).toBe(null);            // filed before
    shot = { id: 'img_fixture_4', at: T - 60_000, filedAt: T + 500, file: put('img_fixture_4.jpg') };
    expect((await call('GET', `/api/lepus/shot?since=${T}`)).body.shot).toBe(null);            // taken a minute before
  });

  it('serves a PNG or a BMP as what it is, and nothing that is not a picture', async () => {
    shot = { id: 'img_fixture_5', at: T + 1000, filedAt: T + 2000, file: put('img_fixture_5.bmp', Buffer.from('BM fixture')) };
    expect(await call('GET', '/api/lepus/shot/image?id=img_fixture_5')).toMatchObject({ status: 200, type: 'image/bmp' });
    shot = { id: 'img_fixture_6', at: T + 1000, filedAt: T + 2000, file: put('img_fixture_6.txt', Buffer.from('not a picture')) };
    expect((await call('GET', '/api/lepus/shot/image?id=img_fixture_6')).status).toBe(404);
    shot = { id: 'img_fixture_7', at: T + 1000, filedAt: T + 2000, file: path.join(dir, 'gone.jpg') };
    expect((await call('GET', '/api/lepus/shot/image?id=img_fixture_7')).status).toBe(404);     // the file has gone
  });

  it('treats a host that answers badly, or fails, as having no screenshot', async () => {
    for (const bad of [{ id: 7, at: T + 1, filedAt: T + 2, file: 'x.jpg' }, { id: 'img_x', at: 'soon', filedAt: T + 2, file: 'x.jpg' }, { id: 'img_x', at: T + 1, filedAt: T + 2 }, 'a screenshot']) {
      shot = bad;
      expect((await call('GET', `/api/lepus/shot?since=${T}`)).body).toMatchObject({ ok: true, watch: true, shot: null });
      expect((await call('GET', '/api/lepus/shot/image?id=img_x')).status).toBe(404);
    }
    const failing = createLepusApi({ dir, notify: () => {}, now: () => T, latestShot: () => { throw new Error('fixture failure'); } });
    expect((await request(failing, 'GET', `/api/lepus/shot?since=${T}`)).body).toMatchObject({ ok: true, watch: true, shot: null });
  });

  it('answers a GET only, and writes nothing', async () => {
    expect((await request(api, 'POST', '/api/lepus/shot', {})).status).toBe(404);
    expect((await request(api, 'DELETE', '/api/lepus/shot/image?id=img_fixture_2')).status).toBe(404);
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});

describe('carrying a 1.80 save forward', () => {
  it('gives it no leaders yet, and marks where each faction stood as the day began where it stands', () => {
    const s = go(run(), rivalFoot('a'));
    const old = JSON.parse(JSON.stringify(s));
    old.version = 14;
    delete old.leaders;
    for (const e of Object.values(old.regard)) delete e.dayStart;
    const j = migrate(old);
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(j.leaders).toEqual({});
    expect(j.regard['fixture rival']).toMatchObject({ points: 2, dayStart: 2 });
  });
});
