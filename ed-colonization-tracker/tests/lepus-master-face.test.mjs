// 1.88.0 — the master's pictures. An agent who holds the master's seat can be shown with one of two faces. The game
// keeps no gender for anyone, so the commander picks the picture, on the Bay 42a tab, and can change it at any time.
// It is kept with the master, and it chooses a picture and nothing else. Every name here is a fixture, and every
// file is in a temporary folder.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ACTIONS, newRun, applyInput, view } from '../server/lepus/engine.js';
import { MASTER_SLOTS, needsOf } from '../server/lepus/needs.js';
import { createLepusApi, ART_FOLDER } from '../server/lepus/api.js';
import * as R from '../server/lepus/rules.js';

R.BAY_EVENTS.chance = 0;

const LEAD = 'Fixture Faction';
const RIVAL = 'Fixture Rival';
const PORT = 'Fixture Port';
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
let nextId = 1880;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
const agent = (s, name, over = {}) => {
  const a = {
    id: `a${nextId++}`, name, spec: 'marksman', quality: 'solid', skills: { combat: 300, stealth: 0, tech: 0, piloting: 100, politics: 0 },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0, jealousy: 0, daring: 0 }, tenure: { kind: 'forGood', at: null, said: [] },
    status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0,
    tier: 'ordinary', hiredFor: 1,
    ...over,
  };
  s.agents.push(a);
  return a;
};
/** A run with Bay 42a, docked there, with coins in hand. */
const withBay = () => {
  const s = go(newRun({ seed: 7, mode: 'sim', leadFaction: LEAD, station: PORT }),
    { type: 'onfoot', forLead: true, missionId: 'f1' }, { type: 'onfoot', side: 'rival', faction: RIVAL, missionId: 'f2' }, dockLead, { type: 'buyBay' });
  s.coins = 5;
  return s;
};
/** The same, with an agent made the bay's master. */
const withMaster = () => {
  const s = withBay();
  const one = agent(s, 'Fixture One');
  go(s, { type: 'makeMaster', agentId: one.id });
  return s;
};

describe("the master's face", () => {
  it('is not for the keeper, who has a face of their own', () => {
    const s = withBay();
    expect(ACTIONS).toContain('masterFace');
    expect(applyInput(s, { type: 'masterFace', face: 'f' })).toBe("The keeper has a face of their own. This is for an agent who holds the master's seat.");
    expect(view(s).bay.master).toMatchObject({ keeper: true, face: null });
    expect(applyInput(newRun({ seed: 7 }), { type: 'masterFace', face: 'f' })).toMatch(/keeper has a face/);   // and with no bay at all
  });

  it('is the commander’s to pick, one of two, and to change at any time, from anywhere, for nothing', () => {
    const s = withMaster();
    expect(view(s).bay.master).toMatchObject({ keeper: false, name: 'Fixture One', face: null });
    expect(applyInput(s, { type: 'masterFace', face: 'x' })).toBe('Pick one of the two faces.');
    expect(applyInput(s, { type: 'masterFace' })).toBe('Pick one of the two faces.');
    const before = { coins: s.coins, actions: s.stats.bayActions, rolls: s.rng.rolls };
    go(s, { type: 'masterFace', face: 'f' });
    expect(view(s).bay.master.face).toBe('f');
    // away from the bay, later, the other one
    go(s, { type: 'time', seconds: 360 }, { type: 'dock', station: 'Fixture Elsewhere', faction: RIVAL, allied: false }, { type: 'masterFace', face: 'm' });
    expect(view(s).bay.master.face).toBe('m');
    expect({ coins: s.coins, actions: s.stats.bayActions, rolls: s.rng.rolls }).toEqual(before);
    expect(R.MASTER_FACES).toEqual(['f', 'm']);
  });

  it('is kept with the master: whoever takes the seat next starts with none picked', () => {
    const s = withMaster();
    go(s, { type: 'masterFace', face: 'f' });
    const two = agent(s, 'Fixture Two');
    go(s, { type: 'makeMaster', agentId: two.id });
    expect(view(s).bay.master).toMatchObject({ name: 'Fixture Two', face: null });
  });

  it('reads as none picked in a save from before it, and for anything that is not one of the two', () => {
    const s = withMaster();
    delete s.bay.master.face;
    expect(view(s).bay.master.face).toBeNull();
    s.bay.master.face = 'someone';
    expect(view(s).bay.master.face).toBeNull();
  });

  it('can still be picked once Dark Lepus has gone to ground', () => {
    const s = withMaster();
    s.bay.closed = { day: s.clock.day };
    expect(applyInput(s, { type: 'masterFace', face: 'm' })).toBeNull();
    expect(view(s).bay.master.face).toBe('m');
  });

  it('goes with what the master says on what needs you, once it is picked', () => {
    const s = withMaster();
    for (const name of ['Fixture Two', 'Fixture Three', 'Fixture Four']) agent(s, name);   // every seat taken: the Intel and roster track is suggested
    s.bay.suggestedAt = { dock: s.dock.seq, tracks: ['intel'] };
    const art = () => needsOf(s).find((n) => n.kind === 'suggest').art;
    expect(art()).toBe('suggest');
    go(s, { type: 'masterFace', face: 'f' });
    expect(art()).toBe('master-f');
    s.bay.master = { name: 'The keeper', keeper: true, lift: false };
    expect(art()).toBe('keeper');
  });
});

describe("the master's pictures", () => {
  it('are twelve slots: each face as it is, and saying each of the five words on a team', () => {
    expect(MASTER_SLOTS).toEqual([
      'master-f', 'master-f-easy', 'master-f-probably', 'master-f-maybe', 'master-f-unsure', 'master-f-no',
      'master-m', 'master-m-easy', 'master-m-probably', 'master-m-maybe', 'master-m-unsure', 'master-m-no',
    ]);
  });

  it('are served from the lepus-art folder like the keeper’s, and a look with no picture yet is simply not there', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-master-'));
    try {
      fs.mkdirSync(path.join(dir, ART_FOLDER));
      fs.writeFileSync(path.join(dir, ART_FOLDER, 'master-f.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
      const api = createLepusApi({ dir });
      const get = (url) => new Promise((resolve) => {
        const req = Readable.from([]);
        req.method = 'GET';
        const res = { status: 0, type: null, writeHead(st, head) { this.status = st; this.type = head && head['Content-Type']; }, end() { resolve({ status: this.status, type: this.type }); } };
        api.handle(req, res, new URL(url, 'http://localhost'));
      });
      expect(await get('/api/lepus/art/master-f')).toEqual({ status: 200, type: 'image/jpeg' });
      expect((await get('/api/lepus/art/master-f-easy')).status).toBe(404);   // not made yet: the page falls back to words
      expect((await get('/api/lepus/art/master-m')).status).toBe(404);
      expect((await get('/api/lepus/art/master-x')).status).toBe(404);        // not a slot at all
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
