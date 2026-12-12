// 1.64.1 — a project's table lists every line its depot asks for. It used to be built band by band from the
// dictionary, so a line whose commodity the dictionary did not carry was never drawn: a Large Tourism
// Settlement showed 14 of its 21 lines.
import { describe, it, expect } from 'vitest';
import { groupProjectCommodities, bandOfLine, OTHER_GROUP_LABEL } from '../src/lib/projectCommodityGroups';
import { resourceToCommodity } from '../server/journal/extractor.js';

const line = (commodityId, name, requiredQuantity = 100) => ({ commodityId, name, requiredQuantity, providedQuantity: 0 });
const names = (groups) => groups.map((g) => g.items.map((i) => i.name));

// The depot event of the Large Tourism Settlement that showed the fault: every resource it lists, as the journal names them.
const TOURISM_DEPOT = [
  ['$aluminium_name;', 'Aluminium', 1527], ['$animalmeat_name;', 'Animal Meat', 213], ['$beer_name;', 'Beer', 933],
  ['$buildingfabricators_name;', 'Building Fabricators', 87], ['$ceramiccomposites_name;', 'Ceramic Composites', 129],
  ['$coffee_name;', 'Coffee', 213], ['$computercomponents_name;', 'Computer Components', 45], ['$copper_name;', 'Copper', 66],
  ['$emergencypowercells_name;', 'Emergency Power Cells', 45], ['$evacuationshelter_name;', 'Evacuation Shelter', 66],
  ['$fish_name;', 'Fish', 108], ['$fruitandvegetables_name;', 'Fruit and Vegetables', 213], ['$liquidoxygen_name;', 'Liquid oxygen', 681],
  ['$liquor_name;', 'Liquor', 384], ['$polymers_name;', 'Polymers', 342], ['$steel_name;', 'Steel', 2121],
  ['$structuralregulators_name;', 'Structural Regulators', 171], ['$surfacestabilisers_name;', 'Surface Stabilisers', 171],
  ['$survivalequipment_name;', 'Survival Equipment', 45], ['$tea_name;', 'Tea', 510], ['$wine_name;', 'Wine', 468],
].map(([Name, Name_Localised, RequiredAmount]) => resourceToCommodity({ Name, Name_Localised, RequiredAmount, ProvidedAmount: 0 }));

describe('a project table', () => {
  it('lists every line, the dictionary\'s bands first and the commodities it does not carry last', () => {
    const lines = [
      line('aluminium', 'Aluminium'), line('reactivearmour', 'Reactive Armour'), line('steel', 'Steel'), line('beer', 'Beer'),
      line('emergencypowercells', 'Emergency Power Cells'), line('somethingnew', 'Something New'), line('cmmcomposite', 'CMM Composite'),
    ];
    const groups = groupProjectCommodities(lines);
    expect(groups.map((g) => g.key)).toEqual(['heavy', 'medium', 'light', 'other']);
    expect(names(groups)).toEqual([['Steel', 'CMM Composite'], ['Aluminium', 'Beer'], ['Emergency Power Cells'], ['Reactive Armour', 'Something New']]);
    expect(groups[3].label).toBe(OTHER_GROUP_LABEL);
    expect(groups.flatMap((g) => g.items)).toHaveLength(lines.length);
  });

  it('shows all 21 lines of the tourism settlement that showed 14', () => {
    expect(TOURISM_DEPOT).toHaveLength(21);
    const groups = groupProjectCommodities(TOURISM_DEPOT);
    const shown = groups.flatMap((g) => g.items.map((i) => i.name)).sort();
    expect(shown).toEqual(TOURISM_DEPOT.map((c) => c.name).sort());
    for (const name of ['Animal Meat', 'Beer', 'Coffee', 'Fish', 'Liquor', 'Tea', 'Wine']) expect(shown).toContain(name);
    expect(groups.map((g) => g.key)).toEqual(['heavy', 'medium', 'light']);   // with the seven in the dictionary, none is left in Other
  });

  it('never drops a line, whatever the dictionary knows', () => {
    const unknown = Array.from({ length: 5 }, (_, i) => line(`newgood${i}`, `New Good ${i}`));
    const groups = groupProjectCommodities(unknown);
    expect(groups.map((g) => g.key)).toEqual(['other']);
    expect(groups[0].items).toEqual(unknown);                  // the project's own order
    expect(groupProjectCommodities([])).toEqual([]);
    expect(groupProjectCommodities(null)).toEqual([]);
  });

  it('finds the band by name when an old project carries a mangled id', () => {
    expect(bandOfLine({ commodityId: 'vcutioshltr', name: 'Evacuation Shelter' })).toBe('light');
    expect(bandOfLine({ commodityId: 'liquidoxygen', name: 'Liquid oxygen' })).toBe('heavy');
    expect(bandOfLine({ commodityId: 'x', name: 'liquid OXYGEN' })).toBe('heavy');
    expect(bandOfLine({ commodityId: 'reactivearmour', name: 'Reactive Armour' })).toBe(null);
  });
});
