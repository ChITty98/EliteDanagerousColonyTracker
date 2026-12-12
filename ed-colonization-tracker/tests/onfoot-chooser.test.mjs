// 1.89.0 — the "working toward" chooser on the On Foot page. The drop-down of every target was hard to find anything
// in, so the page lays them out: suits and weapons as a grid of grade steps, modifications and engineer steps as
// buttons with the ready ones first. The server says where each target sits, so the page does not read it off labels.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initOnFoot, onFootSnapshot, targetPlace } from '../server/journal/onFoot.js';
import { TARGETS } from '../server/journal/onFootData.js';
import { CHOOSER_TABS, STEPS, byNeed, gridRows, listed, needWord, shortLabel, tabOf } from '../src/features/onfoot/targetChooser.ts';

const byId = (id) => TARGETS.find((t) => t.id === id);

describe('where a target sits', () => {
  it('a suit grade names its suit and its step', () => {
    expect(targetPlace(byId('maverick_suit_grade_3_4'))).toEqual({ row: 'utilitysuit', rowLabel: 'Maverick Suit', from: 3, to: 4 });
    expect(targetPlace(byId('artemis_suit_grade_1_2'))).toMatchObject({ row: 'explorationsuit', rowLabel: 'Artemis Suit', from: 1, to: 2 });
  });
  it('a weapon grade names its maker and its step', () => {
    expect(targetPlace(byId('karma_1_2'))).toEqual({ row: 'karma', rowLabel: 'Kinematic Armaments', from: 1, to: 2 });
    expect(targetPlace(byId('tk_4_5'))).toEqual({ row: 'tk', rowLabel: 'Takada', from: 4, to: 5 });
    expect(targetPlace(byId('manticore_2_3')).rowLabel).toBe('Manticore');
  });
  it('a modification or an engineer step names who applies it', () => {
    expect(targetPlace(byId('audio_masking'))).toEqual({ engineers: ['Yarden Bond', 'Yi Shen'] });
    expect(targetPlace(byId('engineer_a2'))).toEqual({ engineers: ['Domino Green'] });
  });

  describe('in what the page is sent', () => {
    let dir; let journals;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onfoot-chooser-')); journals = fs.mkdtempSync(path.join(os.tmpdir(), 'onfoot-chooser-j-'));
      initOnFoot(dir, journals, {});
    });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(journals, { recursive: true, force: true }); });

    it('every suit and weapon grade carries its row and step, and the grid they make is whole', () => {
      const snap = onFootSnapshot();
      const suits = snap.groups.find((g) => g.id === 'suit').targets;
      const weapons = snap.groups.find((g) => g.id === 'weapon').targets;
      expect([...suits, ...weapons].every((t) => t.row && t.rowLabel && STEPS.includes(t.from) && t.to === t.from + 1)).toBe(true);
      const suitRows = gridRows(suits, null, 'suit');
      expect(suitRows.map((r) => r.label)).toEqual(['Maverick Suit', 'Dominator Suit', 'Artemis Suit']);
      expect(suitRows.every((r) => r.cells.every((c) => c !== null) && r.cells.length === 4)).toBe(true);
      expect(gridRows(weapons, null, 'weapon').map((r) => r.label)).toEqual(['Kinematic Armaments', 'Takada', 'Manticore']);
      expect(snap.groups.find((g) => g.id === 'suitMod').targets.every((t) => Array.isArray(t.engineers) && t.row === undefined)).toBe(true);
    });
  });
});

describe('how the chooser lays targets out', () => {
  const opt = (id, label, missingKinds, extra = {}) => ({ id, label, missingKinds, covered: missingKinds === 0, ...extra });

  it('has five tabs, and opens on the tab of whatever is picked, or on Suits', () => {
    expect(CHOOSER_TABS.map((t) => t.label)).toEqual(['Suits', 'Weapons', 'Suit mods', 'Weapon mods', 'Engineers']);
    const groups = [
      { id: 'suit', label: 'Suit grades', targets: [opt('s1', 'A suit step', 2)] },
      { id: 'weaponMod', label: 'Weapon modifications', targets: [opt('w1', 'Audio Masking', 1)] },
    ];
    expect(tabOf({ target: null, groups })).toBe('suit');
    expect(tabOf({ target: { id: 'w1' }, groups })).toBe('weaponMod');
    expect(tabOf({ target: { id: 'gone' }, groups })).toBe('suit');
  });

  it('says ready, or how many kinds are still to find', () => {
    expect([needWord(opt('a', 'A', 0)), needWord(opt('b', 'B', 1)), needWord(opt('c', 'C', 4))]).toEqual(['ready', '1 to find', '4 to find']);
  });

  it('sorts modifications and engineer steps with the ready ones first, then the fewest still to find, then by name', () => {
    const list = [opt('a', 'Zeta', 3), opt('b', 'Alpha', 0), opt('c', 'Mid', 1), opt('d', 'Beta', 3), opt('e', 'Omega', 0)];
    expect(byNeed(list).map((t) => t.label)).toEqual(['Alpha', 'Omega', 'Mid', 'Beta', 'Zeta']);
    expect(list.map((t) => t.label)).toEqual(['Zeta', 'Alpha', 'Mid', 'Beta', 'Omega']);   // the list given is left as it was
  });

  it('narrows the buttons to part of a name, or of an engineer’s', () => {
    const list = [opt('a', 'Audio Masking', 2, { engineers: ['Fixture Bond'] }), opt('b', 'Stowed Reloading', 0, { engineers: ['Fixture Shen'] }), opt('c', 'Noise Suppressor', 1, { engineers: ['Fixture Bond'] })];
    expect(listed(list, '').map((t) => t.id)).toEqual(['b', 'c', 'a']);
    expect(listed(list, ' mask ').map((t) => t.id)).toEqual(['a']);
    expect(listed(list, 'bond').map((t) => t.id)).toEqual(['c', 'a']);
    expect(listed(list, 'nothing like it')).toEqual([]);
    expect(shortLabel('Engineer: referral to Fixture Fowler')).toBe('referral to Fixture Fowler');
    expect(shortLabel('Audio Masking')).toBe('Audio Masking');
  });

  it('outlines the step the commander is on, from the suit they are wearing', () => {
    const suits = [1, 2, 3, 4].flatMap((from) => [
      opt(`m${from}`, `Maverick ${from}`, from, { row: 'utilitysuit', rowLabel: 'Maverick Suit', from, to: from + 1 }),
      opt(`d${from}`, `Dominator ${from}`, 0, { row: 'tacticalsuit', rowLabel: 'Dominator Suit', from, to: from + 1 }),
    ]);
    const worn = { suit: { key: 'tacticalsuit', grade: 3, label: 'Dominator Suit' }, weapons: [], at: null };
    const rows = gridRows(suits, worn, 'suit');
    expect(rows.map((r) => [r.key, r.current, r.own])).toEqual([['utilitysuit', [], []], ['tacticalsuit', [3], ['wearing it, grade 3']]]);
    expect(rows[0].cells.map((c) => c.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(gridRows(suits, null, 'suit').every((r) => r.current.length === 0 && r.own.length === 0)).toBe(true);
  });

  it('names the commander’s own weapons on their maker’s row, and outlines the step each is on', () => {
    const weapons = [1, 2, 3, 4].flatMap((from) => [
      opt(`k${from}`, `Karma ${from}`, 1, { row: 'karma', rowLabel: 'Kinematic Armaments', from, to: from + 1 }),
      opt(`t${from}`, `Takada ${from}`, 1, { row: 'tk', rowLabel: 'Takada', from, to: from + 1 }),
    ]);
    const worn = {
      suit: { key: 'utilitysuit', grade: 1, label: 'Maverick Suit' }, at: null,
      weapons: [
        { slot: 'PrimaryWeapon1', name: 'fixture_rifle', label: 'Fixture AR-50', grade: 1, maker: 'karma' },
        { slot: 'SecondaryWeapon', name: 'fixture_pistol', label: 'Fixture P-15', grade: 3, maker: 'karma' },
        { slot: 'Tool', name: 'fixture_tool', label: 'Fixture Tool', grade: null, maker: null },
      ],
    };
    const rows = gridRows(weapons, worn, 'weapon');
    expect(rows[0]).toMatchObject({ key: 'karma', own: ['Fixture AR-50, grade 1', 'Fixture P-15, grade 3'], current: [1, 3] });
    expect(rows[1]).toMatchObject({ key: 'tk', own: [], current: [] });
  });
});
