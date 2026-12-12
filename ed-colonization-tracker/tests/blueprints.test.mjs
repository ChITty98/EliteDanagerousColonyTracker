// 1.64.3 — the Materials page's engineering recipes are Frontier's, as the coriolis-data repository publishes them
// (github.com/EDCD/coriolis-data, modifications/blueprints.json: Engine_Dirty and FSD_LongRange, read 2026-11-16).
// Pinned by the material NAMES coriolis-data uses, so a wrong material id fails here as well as a wrong recipe.
import { describe, it, expect } from 'vitest';
import { BLUEPRINTS, computeGradeCapacity } from '../src/data/blueprints.ts';
import { MATERIALS } from '../src/data/engineeringMaterials.ts';

const CORIOLIS = {
  dirty_drive_tuning: {
    1: ['Specialised Legacy Firmware'],
    2: ['Mechanical Equipment', 'Specialised Legacy Firmware'],
    3: ['Chromium', 'Mechanical Components', 'Specialised Legacy Firmware'],
    4: ['Configurable Components', 'Modified Consumer Firmware', 'Selenium'],
    5: ['Cadmium', 'Cracked Industrial Firmware', 'Pharmaceutical Isolators'],
  },
  increased_range_fsd: {
    1: ['Atypical Disrupted Wake Echoes'],
    2: ['Atypical Disrupted Wake Echoes', 'Chemical Processors'],
    3: ['Chemical Processors', 'Phosphorus', 'Strange Wake Solutions'],
    4: ['Chemical Distillery', 'Eccentric Hyperspace Trajectories', 'Manganese'],
    5: ['Arsenic', 'Chemical Manipulators', 'Datamined Wake Exceptions'],
  },
};

const nameOf = (id) => {
  const m = MATERIALS.find((x) => x.id === id);
  return m ? m.displayName : `no material with id ${id}`;
};

describe('the engineering recipes match coriolis-data', () => {
  it('the catalog holds exactly the blueprints pinned here', () => {
    expect(BLUEPRINTS.map((b) => b.id).sort()).toEqual(Object.keys(CORIOLIS).sort());
  });
  for (const [id, grades] of Object.entries(CORIOLIS)) {
    it(`${id} is marked as checked`, () => {
      expect(BLUEPRINTS.find((b) => b.id === id).verified).toBe(true);
    });
    for (const [grade, names] of Object.entries(grades)) {
      it(`${id}, grade ${grade}`, () => {
        const recipe = BLUEPRINTS.find((b) => b.id === id).grades.find((r) => r.grade === Number(grade));
        expect(recipe.ingredients.map((i) => nameOf(i.materialId)).sort()).toEqual([...names].sort());
        expect(recipe.ingredients.every((i) => i.count === 1)).toBe(true);
      });
    }
  }
});

describe('Dirty Drives with no Specialised Legacy Firmware on hand', () => {
  it('rolls nothing at grades 1 to 3, while grades 4 and 5 still roll', () => {
    const inventory = {
      raw: { chromium: 100, selenium: 40, cadmium: 60 },
      manufactured: { mechanicalequipment: 30, mechanicalcomponents: 7, configurablecomponents: 20, pharmaceuticalisolators: 50 },
      encoded: { legacyfirmware: 0, consumerfirmware: 11, industrialfirmware: 74 },
    };
    const bp = BLUEPRINTS.find((b) => b.id === 'dirty_drive_tuning');
    const caps = [1, 2, 3, 4, 5].map((g) => computeGradeCapacity(bp, g, inventory));
    expect(caps.map((c) => c.maxRolls)).toEqual([0, 0, 0, 11, 50]);
    expect(caps.slice(0, 3).map((c) => c.bottleneckMaterial)).toEqual(['legacyfirmware', 'legacyfirmware', 'legacyfirmware']);
  });
});
