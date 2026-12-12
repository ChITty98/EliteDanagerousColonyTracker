/**
 * Port of src/data/commodities.ts — colonization commodity definitions
 * and lookup helpers. Used by the server-side journal reader to translate
 * journal event commodity names into stable internal IDs.
 *
 * This file is the authoritative server-side copy. Keep in sync with the
 * browser copy — they're both small enough that divergence is obvious.
 *
 * `journalName` is the game's own symbol (`$..._name;`), which is also what EDDN, Ardent and Spansh
 * call the commodity. It is NOT derived from the display name: four goods differ — Microbial Furnaces
 * is `heliostaticfurnaces`, H.E. Suits `hazardousenvironmentsuits`, Land Enrichment Systems
 * `terrainenrichmentsystems`, Muon Imager `mutomimager` — verified across every 2025–2026 journal
 * (Cargo, MarketBuy/Sell, CargoTransfer, the depot event; the display-derived symbols never occur).
 * Until 1.60.15 the dictionary carried the made-up ones, so a hold of Microbial Furnaces resolved to
 * the raw symbol and never met a project need.
 */

/**
 * @typedef {'heavy'|'medium'|'light'} CommodityCategory
 *
 * @typedef {object} CommodityDefinition
 * @property {string} id
 * @property {string} journalName
 * @property {string} name
 * @property {CommodityCategory} category
 * @property {boolean} planetaryOnly
 */

/** @type {CommodityDefinition[]} */
export const COMMODITIES = [
  // Heavy (typically 1000+ tons needed)
  { id: 'steel', journalName: '$steel_name;', name: 'Steel', category: 'heavy', planetaryOnly: false },
  { id: 'titanium', journalName: '$titanium_name;', name: 'Titanium', category: 'heavy', planetaryOnly: false },
  { id: 'cmmcomposite', journalName: '$cmmcomposite_name;', name: 'CMM Composite', category: 'heavy', planetaryOnly: true },
  { id: 'liquidoxygen', journalName: '$liquidoxygen_name;', name: 'Liquid Oxygen', category: 'heavy', planetaryOnly: false },
  // Medium (100-999 tons)
  { id: 'water', journalName: '$water_name;', name: 'Water', category: 'medium', planetaryOnly: false },
  { id: 'ceramiccomposites', journalName: '$ceramiccomposites_name;', name: 'Ceramic Composites', category: 'medium', planetaryOnly: true },
  { id: 'polymers', journalName: '$polymers_name;', name: 'Polymers', category: 'medium', planetaryOnly: false },
  { id: 'aluminium', journalName: '$aluminium_name;', name: 'Aluminium', category: 'medium', planetaryOnly: false },
  { id: 'insulatingmembrane', journalName: '$insulatingmembrane_name;', name: 'Insulating Membrane', category: 'medium', planetaryOnly: false },
  { id: 'copper', journalName: '$copper_name;', name: 'Copper', category: 'medium', planetaryOnly: false },
  // Medium construction materials (added 2026-04-22)
  { id: 'buildingfabricators', journalName: '$buildingfabricators_name;', name: 'Building Fabricators', category: 'medium', planetaryOnly: false },
  { id: 'surfacestabilisers', journalName: '$surfacestabilisers_name;', name: 'Surface Stabilisers', category: 'medium', planetaryOnly: false },
  { id: 'structuralregulators', journalName: '$structuralregulators_name;', name: 'Structural Regulators', category: 'medium', planetaryOnly: false },
  { id: 'robotics', journalName: '$robotics_name;', name: 'Robotics', category: 'medium', planetaryOnly: false },
  { id: 'mineralextractors', journalName: '$mineralextractors_name;', name: 'Mineral Extractors', category: 'medium', planetaryOnly: false },
  { id: 'cropharvesters', journalName: '$cropharvesters_name;', name: 'Crop Harvesters', category: 'medium', planetaryOnly: false },
  { id: 'autofabricators', journalName: '$autofabricators_name;', name: 'Auto-Fabricators', category: 'medium', planetaryOnly: false },
  { id: 'geologicalequipment', journalName: '$geologicalequipment_name;', name: 'Geological Equipment', category: 'medium', planetaryOnly: false },
  // Medium — the consumer goods a tourism settlement asks for (added 2026-11-15 from the depot event of a
  // Large Tourism Settlement: 108 to 933 t of each). None is surface-only: the commander's own market reads
  // show each for sale at orbital stations.
  { id: 'animalmeat', journalName: '$animalmeat_name;', name: 'Animal Meat', category: 'medium', planetaryOnly: false },
  { id: 'beer', journalName: '$beer_name;', name: 'Beer', category: 'medium', planetaryOnly: false },
  { id: 'coffee', journalName: '$coffee_name;', name: 'Coffee', category: 'medium', planetaryOnly: false },
  { id: 'fish', journalName: '$fish_name;', name: 'Fish', category: 'medium', planetaryOnly: false },
  { id: 'liquor', journalName: '$liquor_name;', name: 'Liquor', category: 'medium', planetaryOnly: false },
  { id: 'tea', journalName: '$tea_name;', name: 'Tea', category: 'medium', planetaryOnly: false },
  { id: 'wine', journalName: '$wine_name;', name: 'Wine', category: 'medium', planetaryOnly: false },
  // Light (under 100 tons)
  { id: 'superconductors', journalName: '$superconductors_name;', name: 'Superconductors', category: 'light', planetaryOnly: false },
  { id: 'computercomponents', journalName: '$computercomponents_name;', name: 'Computer Components', category: 'light', planetaryOnly: false },
  { id: 'foodcartridges', journalName: '$foodcartridges_name;', name: 'Food Cartridges', category: 'light', planetaryOnly: false },
  { id: 'fruitandvegetables', journalName: '$fruitandvegetables_name;', name: 'Fruit and Vegetables', category: 'light', planetaryOnly: false },
  { id: 'semiconductors', journalName: '$semiconductors_name;', name: 'Semiconductors', category: 'light', planetaryOnly: false },
  { id: 'waterpurifiers', journalName: '$waterpurifiers_name;', name: 'Water Purifiers', category: 'light', planetaryOnly: false },
  { id: 'medicaldiagnosticequipment', journalName: '$medicaldiagnosticequipment_name;', name: 'Medical Diagnostic Equipment', category: 'light', planetaryOnly: false },
  { id: 'nonlethalweapons', journalName: '$nonlethalweapons_name;', name: 'Non-Lethal Weapons', category: 'light', planetaryOnly: false },
  { id: 'powergenerators', journalName: '$powergenerators_name;', name: 'Power Generators', category: 'light', planetaryOnly: false },
  // Light — added 2026-04-22 from observed depot + market data
  { id: 'emergencypowercells', journalName: '$emergencypowercells_name;', name: 'Emergency Power Cells', category: 'light', planetaryOnly: false },
  { id: 'evacuationshelter', journalName: '$evacuationshelter_name;', name: 'Evacuation Shelter', category: 'light', planetaryOnly: false },
  { id: 'survivalequipment', journalName: '$survivalequipment_name;', name: 'Survival Equipment', category: 'light', planetaryOnly: false },
  { id: 'landenrichmentsystems', journalName: '$terrainenrichmentsystems_name;', name: 'Land Enrichment Systems', category: 'light', planetaryOnly: false },
  { id: 'hesuits', journalName: '$hazardousenvironmentsuits_name;', name: 'H.E. Suits', category: 'light', planetaryOnly: false },
  { id: 'combatstabilisers', journalName: '$combatstabilisers_name;', name: 'Combat Stabilisers', category: 'light', planetaryOnly: false },
  { id: 'microcontrollers', journalName: '$microcontrollers_name;', name: 'Micro Controllers', category: 'light', planetaryOnly: false },
  { id: 'battleweapons', journalName: '$battleweapons_name;', name: 'Battle Weapons', category: 'light', planetaryOnly: false },
  { id: 'militarygradefabrics', journalName: '$militarygradefabrics_name;', name: 'Military Grade Fabrics', category: 'light', planetaryOnly: false },
  { id: 'advancedcatalysers', journalName: '$advancedcatalysers_name;', name: 'Advanced Catalysers', category: 'light', planetaryOnly: false },
  { id: 'microbialfurnaces', journalName: '$heliostaticfurnaces_name;', name: 'Microbial Furnaces', category: 'light', planetaryOnly: false },
  { id: 'resonatingseparators', journalName: '$resonatingseparators_name;', name: 'Resonating Separators', category: 'light', planetaryOnly: false },
  { id: 'thermalcoolingunits', journalName: '$thermalcoolingunits_name;', name: 'Thermal Cooling Units', category: 'light', planetaryOnly: false },
  { id: 'basicmedicines', journalName: '$basicmedicines_name;', name: 'Basic Medicines', category: 'light', planetaryOnly: false },
  { id: 'bioreducinglichen', journalName: '$bioreducinglichen_name;', name: 'Bioreducing Lichen', category: 'light', planetaryOnly: false },
  { id: 'muonimager', journalName: '$mutomimager_name;', name: 'Muon Imager', category: 'light', planetaryOnly: false },
  { id: 'biowaste', journalName: '$biowaste_name;', name: 'Biowaste', category: 'light', planetaryOnly: false },
  { id: 'grain', journalName: '$grain_name;', name: 'Grain', category: 'light', planetaryOnly: false },
  { id: 'pesticides', journalName: '$pesticides_name;', name: 'Pesticides', category: 'light', planetaryOnly: false },
  { id: 'agriculturalmedicines', journalName: '$agriculturalmedicines_name;', name: 'Agri-Medicines', category: 'medium', planetaryOnly: false },
];

export const COMMODITY_BY_ID = new Map(COMMODITIES.map((c) => [c.id, c]));
export const COMMODITY_BY_JOURNAL_NAME = new Map(COMMODITIES.map((c) => [c.journalName.toLowerCase(), c]));
export const COMMODITY_BY_DISPLAY_NAME = new Map(COMMODITIES.map((c) => [c.name.toLowerCase(), c]));

export function findCommodityByJournalName(journalName) {
  if (!journalName) return undefined;
  return COMMODITY_BY_JOURNAL_NAME.get(String(journalName).toLowerCase());
}

export function findCommodityByDisplayName(displayName) {
  if (!displayName) return undefined;
  return COMMODITY_BY_DISPLAY_NAME.get(String(displayName).toLowerCase());
}

/**
 * The game's bare symbol for a commodity however it is written: "$Beer_Name;" and "beer" both give "beer".
 *
 * It is the id a commodity the dictionary LACKS is stored under, by every reader (1.64.1). The construction
 * depot and the cargo file always produced it; a market read produced the raw token, so a project line for
 * "beer" never met a market's "$beer_name;" — no source on the project page, nothing on the Sources page,
 * never offered by Buy Here. One rule, one id: the dictionary's id when it carries the commodity, else this.
 */
export function bareCommoditySymbol(raw) {
  return String(raw || '').trim().toLowerCase().replace(/^\$/, '').replace(/_name;?$/, '').replace(/\s+/g, '');
}

/**
 * The game's own symbol for a commodity — journalName without the `$`/`_name;` — which is also what
 * EDDN, Ardent and Spansh call it. For all but four goods it equals the id; unknown ids pass through.
 */
export function commoditySymbol(id) {
  const def = COMMODITY_BY_ID.get(String(id || '').toLowerCase());
  return def ? def.journalName.replace(/^\$/, '').replace(/_name;$/, '') : String(id || '');
}

/**
 * A `{commodityId: count}` map with any key that is a raw game symbol (bare or `$..._name;`) moved
 * to the dictionary id, counts summed if both exist. Hauling session snapshots taken before 1.60.15
 * stored `heliostaticfurnaces` beside `microbialfurnaces` needs. Returns the same object when
 * nothing changes, so callers can test identity.
 */
export function canonicaliseCommodityKeys(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return map;
  let out = null;
  for (const [k, v] of Object.entries(map)) {
    if (COMMODITY_BY_ID.has(k)) continue;
    const def = findCommodityByJournalName(/^\$/.test(k) ? k : `$${String(k).toLowerCase()}_name;`);
    if (!def || def.id === k) continue;
    if (!out) out = { ...map };
    out[def.id] = (Number(out[def.id]) || 0) + (Number(v) || 0);
    delete out[k];
  }
  return out || map;
}

export function getCommoditiesByCategory(category) {
  return COMMODITIES.filter((c) => c.category === category);
}

export const CATEGORY_ORDER = ['heavy', 'medium', 'light'];
export const CATEGORY_LABELS = {
  heavy: 'Heavy (1000+ tons)',
  medium: 'Medium (100-999 tons)',
  light: 'Light (<100 tons)',
};
