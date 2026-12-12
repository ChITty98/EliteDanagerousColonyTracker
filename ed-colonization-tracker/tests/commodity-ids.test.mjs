// 1.64.1 — one id per commodity, whichever file names it. A construction depot, the cargo file and a market
// read must store the same commodity under the same id, whether the dictionary carries it or not: a project
// line for "beer" has to meet a market's Beer row and the Beer in the hold. Before, a market read stored a
// commodity the dictionary lacked under the raw token ("$beer_name;"), and the two never met.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { COMMODITY_BY_ID, bareCommoditySymbol } from '../server/journal/commodities.js';
import { bareCommoditySymbol as clientBareCommoditySymbol } from '../src/data/commodities';
import { resourceToCommodity, readMarketSnapshot, readShipCargo, marketSnapshotFromRead } from '../server/journal/extractor.js';
import { backfillSnapshotCommodityIds, backfillSnapshotIdsAtStart, backfillCarrierCargoIds } from '../server/journal/processors.js';

// A commodity no building of the commander's has asked for yet, so the dictionary does not carry it.
const UNLISTED = { token: '$reactivearmour_name;', symbol: 'reactivearmour', name: 'Reactive Armour' };
const TOURISM = ['animalmeat', 'beer', 'coffee', 'fish', 'liquor', 'tea', 'wine'];

function journalDirWith(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edca-commodity-ids-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(body));
  return dir;
}
const marketItem = (Name, Name_Localised, o = {}) => ({ id: 1, Name, Name_Localised, Category: '$MARKET_category_x;', Category_Localised: 'X', BuyPrice: 100, SellPrice: 90, MeanPrice: 120, StockBracket: 2, DemandBracket: 0, Stock: 500, Demand: 1, Consumer: false, Producer: true, Rare: false, ...o });

describe('the bare symbol', () => {
  it('is the same however the game writes the commodity, on the server and in the browser', () => {
    const cases = [['$Beer_Name;', 'beer'], ['$beer_name;', 'beer'], ['beer', 'beer'], [' $animalmeat_name; ', 'animalmeat'], [UNLISTED.token, UNLISTED.symbol], ['$ai_relics_name;', 'ai_relics'], ['', ''], [null, ''], [undefined, '']];
    for (const [raw, want] of cases) {
      expect(bareCommoditySymbol(raw)).toBe(want);
      expect(clientBareCommoditySymbol(raw)).toBe(want);
    }
  });

  it('is not what the test calls unlisted, if the dictionary has since learned it', () => {
    expect(COMMODITY_BY_ID.has(UNLISTED.symbol)).toBe(false);
  });
});

describe('the goods a tourism settlement asks for', () => {
  it('are in the dictionary under the game\'s own symbols, in the Medium band', () => {
    for (const id of TOURISM) {
      expect(COMMODITY_BY_ID.get(id)).toMatchObject({ id, journalName: `$${id}_name;`, category: 'medium', planetaryOnly: false });
    }
  });
});

describe('one id from every reader', () => {
  it('a depot line, a market row and the hold agree — for a listed and an unlisted commodity', () => {
    const need = (Name, Name_Localised) => resourceToCommodity({ Name, Name_Localised, RequiredAmount: 100, ProvidedAmount: 0 }).commodityId;
    const dir = journalDirWith({
      'Market.json': { timestamp: '2026-11-15T22:00:00Z', event: 'Market', MarketID: 11, StationName: 'Fixture Port', StationType: 'Coriolis', StarSystem: 'Test Sector AA-A a0-0', Items: [
        marketItem('$beer_name;', 'Beer'),
        marketItem(UNLISTED.token, UNLISTED.name),
        marketItem('$heliostaticfurnaces_name;', 'Microbial Furnaces'),
        marketItem('$gold_name;', 'Gold', { BuyPrice: 0, Stock: 0, SellPrice: 50000, Demand: 800 }),   // bought here, not sold
        marketItem('$tea_name;', 'Tea', { Stock: 0, Demand: 0 }),                                        // neither: not kept
      ] },
      'Cargo.json': { timestamp: '2026-11-15T22:00:00Z', event: 'Cargo', Vessel: 'Ship', Count: 3, Inventory: [
        { Name: 'beer', Name_Localised: 'Beer', Count: 100, Stolen: 0 },
        { Name: UNLISTED.symbol, Name_Localised: UNLISTED.name, Count: 5, Stolen: 0 },
        { Name: 'heliostaticfurnaces', Name_Localised: 'Microbial Furnaces', Count: 7, Stolen: 0 },
      ] },
    });
    try {
      const market = readMarketSnapshot(dir).commodities.map((c) => c.commodityId);
      const hold = readShipCargo(dir).items.map((i) => i.commodityId);
      expect(market).toEqual(['beer', UNLISTED.symbol, 'microbialfurnaces', 'gold']);
      expect(hold).toEqual(['beer', UNLISTED.symbol, 'microbialfurnaces']);
      expect(need('$beer_name;', 'Beer')).toBe('beer');
      expect(need(UNLISTED.token, UNLISTED.name)).toBe(UNLISTED.symbol);
      expect(need('$heliostaticfurnaces_name;', 'Microbial Furnaces')).toBe('microbialfurnaces');
      // the depot's own symbol for a few goods differs from the market's: the display name joins them
      expect(need('$terrainenrichmentsystems_name;', 'Land Enrichment Systems')).toBe('landenrichmentsystems');
      expect(market.concat(hold).some((id) => id.startsWith('$'))).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('keeps the name the game shows when the dictionary lacks the commodity', () => {
    expect(resourceToCommodity({ Name: UNLISTED.token, Name_Localised: UNLISTED.name, RequiredAmount: 19, ProvidedAmount: 4 }))
      .toEqual({ commodityId: UNLISTED.symbol, name: UNLISTED.name, requiredQuantity: 19, providedQuantity: 4 });
  });
});

describe('a stored market read has one builder (1.64.2)', () => {
  // as readMarketJson hands a market on
  const market = { marketId: 11, stationName: 'Fixture Port', stationType: 'Coriolis', systemName: 'Test Sector AA-A a0-0', timestamp: '2026-11-15T22:00:00Z', items: [
    { name: '$steel_name;', nameLocalised: 'Steel', buyPrice: 4000, sellPrice: 3900, meanPrice: 4500, stock: 9000, demand: 1, category: 'Metals' },
    { name: '$gold_name;', nameLocalised: 'Gold', buyPrice: 0, sellPrice: 50000, meanPrice: 47000, stock: 0, demand: 800, category: 'Metals' },
    { name: '$tea_name;', nameLocalised: 'Tea', buyPrice: 0, sellPrice: 0, meanPrice: 1500, stock: 0, demand: 0, category: 'Foods' },
  ] };

  it('keeps both sides of the market, the galactic mean, and the flags of the station type', () => {
    const snap = marketSnapshotFromRead(market);
    expect(snap).toMatchObject({ marketId: 11, stationName: 'Fixture Port', systemName: 'Test Sector AA-A a0-0', stationType: 'Coriolis', isPlanetary: false, hasLargePads: true, updatedAt: '2026-11-15T22:00:00Z' });
    expect(snap.commodities).toEqual([
      { commodityId: 'steel', name: 'Steel', buyPrice: 4000, stock: 9000, sellPrice: 3900, meanPrice: 4500, demand: 1, category: 'Metals' },
      // what the station BUYS, a commodity the dictionary lacks: the Fleet Carrier page's Refresh used to drop this row
      { commodityId: 'gold', name: 'Gold', buyPrice: 0, stock: 0, sellPrice: 50000, meanPrice: 47000, demand: 800, category: 'Metals' },
    ]);
  });

  it('reads the surface and the pad size off the station type, and saves a read with no rows', () => {
    expect(marketSnapshotFromRead({ ...market, stationType: 'CraterOutpost' })).toMatchObject({ stationType: 'CraterOutpost', isPlanetary: true, hasLargePads: false });
    expect(marketSnapshotFromRead({ ...market, stationType: 'CraterPort' })).toMatchObject({ isPlanetary: true, hasLargePads: true });
    expect(marketSnapshotFromRead({ ...market, stationType: undefined, items: [] })).toMatchObject({ marketId: 11, stationType: '', isPlanetary: false, hasLargePads: false, commodities: [] });
  });
});

describe('rows already on file', () => {
  const snapshots = () => ({
    11: { marketId: 11, stationName: 'Fixture Port', updatedAt: '2026-11-01T00:00:00Z', commodities: [
      { commodityId: '$beer_name;', name: 'Beer', buyPrice: 120, stock: 250, sellPrice: 0, demand: 0 },
      { commodityId: UNLISTED.token, name: UNLISTED.name, buyPrice: 2000, stock: 40 },
      { commodityId: '$heliostaticfurnaces_name;', name: 'Microbial Furnaces', buyPrice: 150, stock: 900 },
      { commodityId: 'steel', name: 'Steel', buyPrice: 4000, stock: 9000 },
    ] },
    12: { marketId: 12, stationName: 'Fixture Outpost', commodities: [{ commodityId: 'steel', name: 'Steel', buyPrice: 4100, stock: 10 }] },
    13: { marketId: 13, stationName: 'No Market' },
    14: null,
  });

  it('move off the raw token: to the dictionary id when it carries the commodity, to the bare symbol otherwise', () => {
    const before = snapshots();
    const fix = backfillSnapshotCommodityIds(before);
    expect(fix).toMatchObject({ changed: true, rows: 3 });
    expect(Object.keys(fix.upserts)).toEqual(['11']);                    // snapshots without a raw token are not rewritten
    expect(fix.upserts[11].commodities.map((c) => c.commodityId)).toEqual(['beer', UNLISTED.symbol, 'microbialfurnaces', 'steel']);
    expect(fix.upserts[11].commodities[0]).toEqual({ commodityId: 'beer', name: 'Beer', buyPrice: 120, stock: 250, sellPrice: 0, demand: 0 });
    expect(fix.upserts[11]).toMatchObject({ marketId: 11, stationName: 'Fixture Port', updatedAt: '2026-11-01T00:00:00Z' });
    expect(before[11].commodities[0].commodityId).toBe('$beer_name;');   // the input is not touched
  });

  it('are left alone on a second pass', () => {
    const once = backfillSnapshotCommodityIds(snapshots());
    expect(backfillSnapshotCommodityIds({ ...snapshots(), ...once.upserts })).toEqual({ changed: false, upserts: {}, rows: 0 });
    expect(backfillSnapshotCommodityIds(null)).toEqual({ changed: false, upserts: {}, rows: 0 });
  });

  it('are moved once at start-up, without waiting for the game to rewrite a file', () => {
    let state = { marketSnapshots: snapshots() };
    const patches = [];
    const deps = { readState: () => state, applyStatePatch: (p) => { patches.push(p); state = { ...state, marketSnapshots: { ...state.marketSnapshots, ...p.marketSnapshots.__upsert } }; } };
    expect(backfillSnapshotIdsAtStart(deps)).toBe(3);
    expect(patches).toHaveLength(1);
    expect(Object.keys(patches[0])).toEqual(['marketSnapshots']);
    expect(Object.keys(patches[0].marketSnapshots.__upsert)).toEqual(['11']);
    expect(state.marketSnapshots[11].commodities.map((c) => c.commodityId)).toEqual(['beer', UNLISTED.symbol, 'microbialfurnaces', 'steel']);
    expect(state.marketSnapshots[12].commodities).toHaveLength(1);        // untouched snapshots stay as they were
    // the next start finds nothing to do and writes nothing
    expect(backfillSnapshotIdsAtStart(deps)).toBe(0);
    expect(patches).toHaveLength(1);
    expect(backfillSnapshotIdsAtStart({ readState: () => ({}), applyStatePatch: () => { throw new Error('nothing to write'); } })).toBe(0);
  });

  it('carrier cargo follows the same rule', () => {
    const fix = backfillCarrierCargoIds({
      'K8R-M2X': { items: [{ commodityId: '$beer_name;', name: 'Beer', count: 5 }, { commodityId: UNLISTED.token, name: UNLISTED.name, count: 2 }, { commodityId: 'steel', name: 'Steel', count: 9 }] },
      'V3C-1LK': { items: [{ commodityId: 'steel', name: 'Steel', count: 1 }] },
    });
    expect(fix).toMatchObject({ changed: true, itemsFixed: 2 });
    expect(Object.keys(fix.upserts)).toEqual(['K8R-M2X']);
    expect(fix.upserts['K8R-M2X'].items).toEqual([{ commodityId: 'beer', name: 'Beer', count: 5 }, { commodityId: UNLISTED.symbol, name: UNLISTED.name, count: 2 }, { commodityId: 'steel', name: 'Steel', count: 9 }]);
  });
});
