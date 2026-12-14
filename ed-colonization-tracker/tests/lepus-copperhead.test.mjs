// 1.97.0 — the Copperhead replaces the Type-8 Transporter as the second tier's smuggler hull (update 4.5). A save
// that owned a Type-8 is carried from v19 to v20: the ship becomes a Copperhead and keeps everything else. The main
// app learns the Copperhead's journal symbol (mediumsmuggler01, per EDCD's FDevIDs). Every name here is a fixture, and
// every save is in a temporary folder.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newRun, view } from '../server/lepus/engine.js';
import { fastForward } from '../server/lepus/autoplay.js';
import { newShip } from '../server/lepus/ships.js';
import { migrate } from '../server/lepus/migrate.js';
import { RUN_FILES, loadRun } from '../server/lepus/store.js';
import { HULL_SLOTS } from '../server/lepus/needs.js';
import * as R from '../server/lepus/rules.js';
import { friendlyShip, padSizeFor, isSingleSeatShip, shipRole } from '../server/journal/extractor.js';
import { hullFor } from '../src/data/ships';

R.BAY_EVENTS.chance = 0;

const played = () => {
  const s = newRun({ seed: 21, mode: 'sim', leadFaction: 'Fixture Faction', station: 'Fixture Port' });
  fastForward(s, { docks: 60, minutesPerLoop: 8, onFootEvery: 10, tickEvery: 8 });
  return s;
};

/** A current save with a well-used Copperhead in the hangar, turned back into the v19 save it would have been. */
const withOldHauler = () => {
  const s = played();
  const x = newShip(s, 'copperhead', 'Fixture Hauler');
  Object.assign(x, {
    condition: 61, repairs: 2, fit: { speed: 1, arms: 2 }, record: { missions: 9 }, nickname: 'Fixture Nick',
    plaudits: [{ id: 'hardToKill', day: 2 }], runs: { hot: 1, clean: 3, quiet: 4, loud: 0 }, story: [{ day: 3, text: 'Fixture story.' }],
    flownBy: { a1: { name: 'Fixture One', n: 9 } }, piloted: { a1: 7 }, owner: 'a1',
  });
  const debriefed = s.missions.find((m) => m.status === 'collected' && m.debrief && Array.isArray(m.debrief.team) && m.debrief.team.length);
  expect(debriefed).toBeTruthy();
  debriefed.debrief.team[0].hull = 'copperhead';
  const old = structuredClone(s);
  old.version = 19;
  old.ships.find((y) => y.id === x.id).hull = 'type_8';
  old.missions.find((m) => m.id === debriefed.id).debrief.team[0].hull = 'type_8';
  return { s, old, id: x.id, debriefedId: debriefed.id };
};

describe('the hull list', () => {
  it('has the Copperhead as the second tier smuggler hull, three seats, and no Type-8', () => {
    expect(R.HULLS.copperhead).toEqual({ name: 'Copperhead', tier: 1, role: 'smuggler', seats: 3 });
    expect(R.HULLS.type_8).toBeUndefined();
    expect(Object.keys(R.HULLS)).toHaveLength(12);
    for (const tier of [0, 1, 2, 3]) {
      const roles = Object.values(R.HULLS).filter((h) => h.tier === tier).map((h) => h.role).sort();
      expect(roles).toEqual(['battle', 'general', 'smuggler']);
    }
    expect(HULL_SLOTS).toContain('hull-copperhead');
    expect(HULL_SLOTS).not.toContain('hull-type_8');
  });
});

describe('carrying a v19 save forward', () => {
  it('turns an owned Type-8 into a Copperhead and keeps everything else about it', () => {
    const { s, old, id, debriefedId } = withOldHauler();
    const j = migrate(old);
    expect(j.version).toBe(20);
    expect(R.SAVE_VERSION).toBe(20);
    // the whole save is the current one exactly, the hull being the only thing that moved
    expect(j).toEqual({ ...s, version: 20 });
    const x = j.ships.find((y) => y.id === id);
    expect(x).toMatchObject({ hull: 'copperhead', name: 'Fixture Hauler', condition: 61, repairs: 2, fit: { speed: 1, arms: 2 }, owner: 'a1', nickname: 'Fixture Nick' });
    expect(j.missions.find((m) => m.id === debriefedId).debrief.team[0].hull).toBe('copperhead');
    // no dice were rolled for it, and a current save is left as it is
    expect(j.rng).toEqual(old.rng);
    expect(migrate(structuredClone(j))).toEqual(j);
    // the page can show it: three seats, second tier, smuggler
    expect(view(j).ships.find((y) => y.id === id)).toMatchObject({ hull: 'copperhead', hullName: 'Copperhead', seats: 3, tier: 1, role: 'smuggler' });
  });

  it("a contact's prize of a Type-8 becomes a Copperhead", () => {
    const { old } = withOldHauler();
    old.real = { contact: { prize: { kind: 'hull', hull: 'type_8' } } };
    expect(migrate(old).real.contact.prize).toEqual({ kind: 'hull', hull: 'copperhead' });
  });

  it('a save with no Type-8 is carried forward unchanged but for its version', () => {
    const s = played();
    const old = { ...structuredClone(s), version: 19 };
    expect(migrate(old)).toEqual({ ...s, version: 20 });
  });

  it('keeps a copy of the v19 file as it was, beside the save', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lepus-copperhead-'));
    try {
      const { old, id } = withOldHauler();
      const text = JSON.stringify(old);
      fs.writeFileSync(path.join(dir, RUN_FILES.sim), text);
      const j = loadRun(dir, 'sim');
      expect(j.version).toBe(20);
      expect(j.ships.find((y) => y.id === id).hull).toBe('copperhead');
      expect(fs.readdirSync(dir).sort()).toEqual(['dark-lepus-sim.json', 'dark-lepus-sim.v19-backup.json']);
      expect(fs.readFileSync(path.join(dir, 'dark-lepus-sim.v19-backup.json'), 'utf8')).toBe(text);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the main app's ship tables", () => {
  it('know the Copperhead by its journal symbol', () => {
    expect(friendlyShip('mediumsmuggler01')).toBe('Copperhead');
    expect(padSizeFor('mediumsmuggler01')).toBe('M');
    expect(padSizeFor('MediumSmuggler01')).toBe('M');
    expect(isSingleSeatShip('mediumsmuggler01')).toBe(false);
    expect(shipRole('mediumsmuggler01')).toBeNull();
  });

  it('list it as medium, with the base figures worked back from its shipyard screen', () => {
    // The Ships page had the hull before this change was merged (1.95.0): its figures are tested in ship-stats.test.mjs.
    expect(hullFor('MediumSmuggler01')).toMatchObject({ name: 'Copperhead', padClass: 2, speed: 270, boost: 400, hullMass: 280, baseShields: 220, source: 'in-game' });
  });
});
