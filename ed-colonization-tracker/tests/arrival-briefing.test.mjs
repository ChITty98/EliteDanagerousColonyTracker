// 1.64.0 — the arrival briefing: every line can be acted on here, now, in the ship being flown.
// The ship's own hold and pad, the other end of a trade nearby and fresh, loads capped by stock and demand,
// who runs each end, and nothing to act on at a station the ship cannot dock at.
import { describe, it, expect, beforeEach } from 'vitest';
import { buildArrivalBriefing, shipFacts, largestPad, usablePads, NEAR_LY, DEAL_MIN_PER_T } from '../server/journal/arrivalBriefing.js';
import { _setCommunityGoals } from '../server/journal/communityGoals.js';

const SYS = 'Test Sector AA-A a0-0';
const NEAR = 'Test Sector BB-B b1-1';   // 20 ly
const FAR = 'Test Sector CC-C c2-2';    // 80 ly
const NOW = Date.parse('2026-11-14T02:00:00Z');
const HOUR = 3600e3, DAY = 86400e3;
const ago = (msAgo) => new Date(NOW - msAgo).toISOString();
const PADS = { small: 4, medium: 8, large: 6 };

const row = (name, o = {}) => ({ commodityId: name.toLowerCase().replace(/[^a-z0-9]/g, ''), name, buyPrice: 0, stock: 0, sellPrice: 0, demand: 0, meanPrice: 0, ...o });
const sells = (name, buyPrice, stock, o = {}) => row(name, { buyPrice, stock, ...o });   // the station sells it to the commander
const buys = (name, sellPrice, demand, o = {}) => row(name, { sellPrice, demand, ...o }); // the station buys it from the commander
const snap = (marketId, stationName, systemName, stationType, updatedAt, commodities) => ({ marketId, stationName, systemName, stationType, updatedAt, commodities });

function makeState(over = {}) {
  return {
    currentShip: { type: 'type8', cargoCapacity: 400 },
    settings: { cargoCapacity: 1304, myFleetCarrier: 'K8R-M2X' },
    liveShipCargo: { items: [] },
    factionPriorities: { [SYS.toLowerCase()]: { factions: ['Alpha Combine'] } },
    knownSystems: {
      [SYS.toLowerCase()]: { coordinates: { x: 0, y: 0, z: 0 } },
      [NEAR.toLowerCase()]: { coordinates: { x: 20, y: 0, z: 0 } },
      [FAR.toLowerCase()]: { coordinates: { x: 80, y: 0, z: 0 } },
    },
    knownStations: {
      11: { marketId: 11, stationName: 'Fixture Port', systemName: SYS, systemAddress: 1001, stationType: 'Coriolis', landingPads: PADS, faction: 'Beta League', lastDocked: ago(2 * DAY), dockedCount: 7 },
      12: { marketId: 12, stationName: 'Fixture Outpost', systemName: SYS, systemAddress: 1001, stationType: 'Outpost', landingPads: { small: 2, medium: 1, large: 0 }, faction: 'Alpha Combine', lastDocked: ago(3 * DAY), dockedCount: 3, body: `${SYS} 2 a`, surface: true },
      13: { marketId: 13, stationName: 'Second Port', systemName: NEAR, systemAddress: 1002, stationType: 'Coriolis', landingPads: PADS, faction: 'Gamma Union', lastDocked: ago(5 * DAY), dockedCount: 1 },
      14: { marketId: 14, stationName: 'Far Port', systemName: FAR, systemAddress: 1003, stationType: 'Coriolis', landingPads: PADS, faction: 'Gamma Union', lastDocked: ago(DAY), dockedCount: 1 },
      15: { marketId: 15, stationName: 'Stale Port', systemName: SYS, systemAddress: 1001, stationType: 'Coriolis', landingPads: PADS, faction: 'Beta League', lastDocked: ago(40 * DAY), dockedCount: 1 },
    },
    marketSnapshots: {
      11: snap(11, 'Fixture Port', SYS, 'Coriolis', ago(3 * HOUR), [
        sells('Silver', 34000, 5000, { meanPrice: 37000 }), sells('Gold', 44000, 2000), sells('Palladium', 48000, 1000),
        sells('Steel', 4100, 9000), sells('Copper', 5000, 30), buys('Titanium', 6000, 2000), buys('Aluminium', 3100, 500),
      ]),
      12: snap(12, 'Fixture Outpost', SYS, 'Outpost', ago(2 * DAY), [buys('Silver', 40700, 900), sells('Titanium', 4900, 5000), sells('Steel', 4300, 2000)]),
      13: snap(13, 'Second Port', NEAR, 'Coriolis', ago(5 * DAY), [
        buys('Silver', 41000, 150), buys('Gold', 52000, 60), buys('Palladium', 60000, 999999), sells('Titanium', 4200, 3000), buys('Aluminium', 3900, 800),
      ]),
      14: snap(14, 'Far Port', FAR, 'Coriolis', ago(DAY), [buys('Silver', 60000, 10000)]),                              // 80 ly
      15: snap(15, 'Stale Port', SYS, 'Coriolis', ago(40 * DAY), [buys('Silver', 70000, 10000)]),                       // read 40 days ago
      16: snap(16, 'Orbital Construction Site: Fixture Works', SYS, 'SpaceConstructionDepot', ago(HOUR), [buys('Silver', 80000, 5000)]),
      17: snap(17, 'Fixture Settlement', SYS, 'OnFootSettlement', ago(HOUR), [buys('Silver', 95000, 5000)]),
      3700000101: snap(3700000101, 'K8R-M2X', SYS, 'FleetCarrier', ago(HOUR), [buys('Silver', 90000, 5000)]),
    },
    systemFactions: {
      [SYS.toLowerCase()]: {
        updatedAt: ago(4 * HOUR),
        factions: [
          { name: 'Alpha Combine', influence: 0.335, reputation: 95, active: ['Boom'] },
          { name: 'Beta League', influence: 0.162, reputation: 10, active: [] },
          { name: 'Gamma Union', influence: 0.2, reputation: 0, active: [] },
        ],
        conflicts: [],
        history: [{ at: ago(30 * HOUR), influence: { 'Alpha Combine': 0.3, 'Beta League': 0.178, 'Gamma Union': 0.2 } }],
      },
    },
    scoutedSystems: { 1001: { cachedBodies: [{ name: `${SYS} 2 a`, gravity: 0.3456 }] } },
    ...over,
  };
}
const HAUL = {
  activeSessionId: 's1',
  sessions: [{ id: 's1', projectId: 'p1' }],
  projects: [{ id: 'p1', status: 'active', name: 'Planetary Construction Site: Fixture Works', commodities: [
    { commodityId: 'steel', name: 'Steel', requiredQuantity: 1000, providedQuantity: 400 },
    { commodityId: 'copper', name: 'Copper', requiredQuantity: 200, providedQuantity: 150 },
    { commodityId: 'titanium', name: 'Titanium', requiredQuantity: 500, providedQuantity: 480 },
    { commodityId: 'aluminium', name: 'Aluminium', requiredQuantity: 300, providedQuantity: 300 },
    { commodityId: 'cmmcomposite', name: 'CMM Composite', requiredQuantity: 800, providedQuantity: 0 },
  ] }],
  carrierCargo: { 'K8R-M2X': { items: [{ commodityId: 'steel', name: 'Steel', count: 100 }] } },
  liveShipCargo: { items: [{ commodityId: 'aluminium', name: 'Aluminium', count: 120 }, { commodityId: 'steel', name: 'Steel', count: 50 }] },
};
const PORT = { marketId: 11, stationName: 'Fixture Port', systemName: SYS, systemAddress: 1001, stage: 'targeted' };
const OUTPOST = { marketId: 12, stationName: 'Fixture Outpost', systemName: SYS, systemAddress: 1001, stage: 'targeted' };
const PANTHER = { currentShip: { type: 'panthermkii', cargoCapacity: 1304 } };
const brief = (over = {}, target = PORT, extra = {}) => buildArrivalBriefing({ state: makeState(over), target, now: NOW, ...extra });

beforeEach(() => _setCommunityGoals([]));

describe('the ship being flown', () => {
  it('uses the hold the journal reports, and the Settings figure only without one', () => {
    expect(shipFacts(makeState())).toMatchObject({ type: 'type8', label: 'Type-8 Transporter', hold: 400, aboard: 0, free: 400, need: 2 });
    expect(shipFacts(makeState({ currentShip: { type: 'type8' } })).hold).toBe(1304);
    expect(shipFacts(makeState(HAUL))).toMatchObject({ aboard: 170, free: 230 });
    expect(shipFacts({})).toMatchObject({ type: null, hold: 0, free: 0, need: null });
  });

  it("reads the hold from the ship's own Loadout record when a swap left the current-ship record bare", () => {
    const swapped = {
      currentShip: { shipId: 31, type: 'panthermkii' },
      shipInventory: { 31: { shipId: 31, type: 'panthermkii', cargoCapacity: 1304 }, 28: { shipId: 28, type: 'type8', cargoCapacity: 384 } },
      settings: { cargoCapacity: 720 },
    };
    expect(shipFacts(makeState(swapped))).toMatchObject({ type: 'panthermkii', hold: 1304, holdKnown: true, need: 3 });
    // a record for another hull under that id is not this ship's: the Settings figure stands in
    expect(shipFacts(makeState({ ...swapped, currentShip: { shipId: 28, type: 'python' } }))).toMatchObject({ hold: 720, holdKnown: true });
    expect(shipFacts({ currentShip: { shipId: 5, type: 'python' } })).toMatchObject({ hold: 0, holdKnown: false, free: 0 });
  });

  it('takes the cargo it is handed, and a ship with no racks carries nothing', () => {
    const cargo = [{ commodityId: 'aluminium', name: 'Aluminium', count: 120 }, { commodityId: 'drones', name: 'Limpet', count: 16 }, { commodityId: 'gold', name: 'Gold', count: 0 }];
    const b = buildArrivalBriefing({ state: makeState(), target: PORT, cargo, now: NOW });
    expect(b.ship).toMatchObject({ hold: 400, holdKnown: true, aboard: 136, free: 264 });
    expect(b.hold.map((h) => h.name)).toEqual(['Aluminium']);   // limpets fill the hold and are not for sale
    const routes = [{ fromMarketId: 11, toMarketId: 13, key: 'gold', name: 'Gold', tonnes: 800, profit: 4080000, days: 2, lastAt: NOW - 10 * DAY, lastPerT: 5100 }];
    expect(brief({}, PORT, { routes }).proven).toHaveLength(1);
    const noRacks = brief({ currentShip: { shipId: 9, type: 'vulture', cargoCapacity: 0 } }, PORT, { routes });
    expect(noRacks.ship).toMatchObject({ hold: 0, holdKnown: true, free: 0, need: 1 });
    expect(noRacks).toMatchObject({ deals: [], wanted: [], proven: [] });
  });

  it('counts the pads a ship can use: its own size and every larger one', () => {
    expect(largestPad(PADS)).toBe(3);
    expect(largestPad({ small: 2, medium: 1, large: 0 })).toBe(2);
    expect(largestPad(null)).toBe(null);
    expect(usablePads(PADS, 1)).toBe(18);
    expect(usablePads(PADS, 2)).toBe(14);
    expect(usablePads(PADS, 3)).toBe(6);
    expect(usablePads(null, 2)).toBe(null);
  });
});

describe('the station', () => {
  it('needs a target, and carries the stage, the pad and the visit count', () => {
    expect(buildArrivalBriefing({ state: makeState(), target: null, now: NOW })).toBe(null);
    const b = brief({}, { ...PORT, stage: 'granted', pad: 7 });
    expect(b).toMatchObject({ builtAt: new Date(NOW).toISOString(), stage: 'granted', pad: 7, deniedReason: null });
    expect(b.station).toEqual({ marketId: 11, name: 'Fixture Port', system: SYS, visits: 7, lastDocked: ago(2 * DAY), firstVisit: false });
    expect(b.market).toEqual({ at: ago(3 * HOUR), source: 'you' });
    expect(brief({}, { marketId: 99, stationName: 'Unseen Port', systemName: SYS, stage: 'dropped' }).station).toMatchObject({ visits: 0, firstVisit: true });
    expect(brief({}, { ...PORT, stage: 'denied', deniedReason: 'TooLarge' }).deniedReason).toBe('TooLarge');
  });

  it('lights the pads only when they matter: no pad for this ship, or exactly one', () => {
    expect(brief().landing).toEqual({ pads: PADS, need: 2, fits: true, usable: 14, matters: false, gravity: null, body: null });
    const out = brief({}, OUTPOST).landing;
    expect(out).toMatchObject({ need: 2, fits: true, usable: 1, matters: true, gravity: 0.35, body: `${SYS} 2 a` });
    expect(brief(PANTHER, OUTPOST).landing).toMatchObject({ need: 3, fits: false, usable: 0, matters: true });
    // nothing on file about the pads: no claim either way
    expect(brief({}, { marketId: 99, stationName: 'Unseen Port', systemName: SYS, stage: 'dropped' }).landing).toMatchObject({ pads: null, fits: null, usable: null, matters: false });
  });
});

describe('who runs it', () => {
  it('takes the last dock when nothing newer says, and dates it', () => {
    const b = brief();
    expect(b.owner).toMatchObject({ name: 'Beta League', starred: false, via: 'dossier', asOf: ago(2 * DAY), influence: 0.162, standing: 'Cordial', states: '', readingAt: ago(4 * HOUR) });
    expect(b.owner.delta).toBeCloseTo(-0.016, 6);
    expect(b.war).toBe(null);
  });

  it('takes the live event over the last dock', () => {
    const b = brief({}, { ...PORT, stage: 'docked', liveOwner: { name: 'Alpha Combine', at: ago(60000), via: 'docked' } });
    expect(b.owner).toMatchObject({ name: 'Alpha Combine', starred: true, via: 'docked', asOf: null, standing: 'Allied', states: 'Boom' });
    expect(b.owner.delta).toBeCloseTo(0.035, 6);
    expect(b.credit).toEqual({ faction: 'Alpha Combine', starred: true, starredHere: [] });
  });

  it('takes the side a conflict names as holding the station, and says the war in one line', () => {
    const war = { warType: 'War', status: 'active', factions: [{ name: 'Alpha Combine', stake: 'Fixture Outpost', wonDays: 1 }, { name: 'Beta League', stake: 'Fixture Port', wonDays: 0 }] };
    const withWar = (c) => { const s = makeState(); s.systemFactions[SYS.toLowerCase()].conflicts = [c]; return s; };
    const b = buildArrivalBriefing({ state: withWar(war), target: PORT, now: NOW });
    expect(b.owner).toMatchObject({ name: 'Beta League', via: 'stake', asOf: null });
    expect(b.war).toEqual({ kind: 'war', status: 'active', against: 'Alpha Combine', againstStarred: true, score: [0, 1], stakeHere: true });
    const o = buildArrivalBriefing({ state: withWar({ ...war, warType: 'Election', status: 'pending' }), target: OUTPOST, now: NOW });
    expect(o.owner).toMatchObject({ name: 'Alpha Combine', starred: true, via: 'stake' });
    expect(o.war).toMatchObject({ kind: 'election', status: 'pending', against: 'Beta League', againstStarred: false, score: [1, 0] });
    // a conflict that is over is not a war line
    expect(buildArrivalBriefing({ state: withWar({ ...war, status: '' }), target: PORT, now: NOW }).war).toBe(null);
  });

  it('names the starred stations in the system when this one is not starred', () => {
    expect(brief().credit).toEqual({ faction: 'Beta League', starred: false, starredHere: [{ faction: 'Alpha Combine', stations: ['Fixture Outpost'] }] });
  });

  it('tags the feed and the pending rows with starred and here', () => {
    const rows = [{ faction: 'Alpha Combine', boughtT: 300, profit: 0, boughtShare: 0.25, profitShare: 0 }, { faction: 'Beta League', boughtT: 900, profit: 100, boughtShare: 0.75, profitShare: 1 }];
    const pending = { tickAt: ago(9 * HOUR), rows: [rows[1]], closed: [{ from: ago(33 * HOUR), to: ago(9 * HOUR), rows: [{ ...rows[0], before: 0.3, after: 0.335, delta: 0.035 }] }] };
    const b = brief({}, PORT, { feed: { d30: rows, life: rows }, pending });
    expect(b.feed.d30[0]).toMatchObject({ faction: 'Alpha Combine', starred: true, here: false });
    expect(b.feed.life[1]).toMatchObject({ faction: 'Beta League', starred: false, here: true });
    expect(b.pending.rows[0]).toMatchObject({ faction: 'Beta League', here: true });
    expect(b.pending.closed[0].rows[0]).toMatchObject({ faction: 'Alpha Combine', starred: true, delta: 0.035 });
    expect(brief({}, PORT, { pending: { tickAt: null, rows: [], closed: [] } }).pending).toBe(null);
    expect(brief().feed).toBe(null);
  });
});

describe('deals: bought here, sold nearby', () => {
  it('picks the buyer that pays most for the load this ship can carry, not the best price per tonne', () => {
    const b = brief();
    expect(b.deals).toHaveLength(1);
    expect(b.deals[0]).toMatchObject({ name: 'Silver', price: 34000, stock: 5000, mean: 37000, perT: 6700, load: 400, perLoad: 2680000, flown: null });
    expect(b.deals[0].to).toEqual({ marketId: 12, station: 'Fixture Outpost', system: SYS, ly: 0, at: ago(2 * DAY), source: 'you', owner: 'Alpha Combine', starred: true, price: 40700, demand: 900 });
    expect(b.deals[0].perT).toBeGreaterThanOrEqual(DEAL_MIN_PER_T);
  });

  it('leaves out a buyer that is far, stale, a carrier, a construction dock, a settlement, placeholder demand or a token load', () => {
    const names = brief().deals.map((d) => `${d.name}→${d.to.station}`);
    expect(names).toEqual(['Silver→Fixture Outpost']);   // not Far Port (80 ly), Stale Port (40 d), the carrier, the depot or the settlement
    expect(NEAR_LY).toBeLessThan(80);
    // Gold: the only buyer wants 60 t, under a quarter of the hold. Palladium: 999,999 is the game's stand-in.
  });

  it('skips a goal market as a buyer and takes the next one', () => {
    _setCommunityGoals([{ system: SYS, market: 'Fixture Outpost', expiry: '2099-01-01T00:00:00Z' }]);
    const d = brief().deals[0];
    expect(d).toMatchObject({ name: 'Silver', perT: 7000, load: 150, perLoad: 1050000 });
    expect(d.to).toMatchObject({ station: 'Second Port', system: NEAR, ly: 20, owner: 'Gamma Union', starred: false });
  });

  it("quotes another pilot's upload when it is newer than the commander's own read", () => {
    const liveMarkets = [{ marketId: 12, stationName: 'Fixture Outpost', systemName: SYS, at: ago(HOUR), rows: [['silver', 0, 43000, 0, 900, 37000]] }];
    const d = brief({}, PORT, { liveMarkets }).deals[0];
    expect(d).toMatchObject({ perT: 9000, perLoad: 3600000 });
    expect(d.to).toMatchObject({ station: 'Fixture Outpost', price: 43000, source: 'eddn', at: ago(HOUR) });
    // an upload older than the commander's read changes nothing
    const older = [{ ...liveMarkets[0], at: ago(4 * DAY) }];
    expect(brief({}, PORT, { liveMarkets: older }).deals[0].to).toMatchObject({ price: 40700, source: 'you' });
  });

  it('takes a station only heard over the feed, with who runs it and where it is', () => {
    const liveMarkets = [{ marketId: 21, stationName: 'Heard Port', systemName: 'Test Sector DD-D d3-3', at: ago(2 * HOUR), rows: [['silver', 0, 45000, 0, 2000, 37000]] }];
    const liveDocks = { 21: { marketId: 21, stationName: 'Heard Port', systemName: 'Test Sector DD-D d3-3', stationType: 'Coriolis', pads: PADS, faction: 'Alpha Combine', pos: [0, 30, 0], at: ago(2 * HOUR) } };
    const coords = (name) => (name === 'Test Sector DD-D d3-3' ? [0, 30, 0] : null);
    const d = brief({}, PORT, { liveMarkets, liveDocks, coords }).deals[0];
    expect(d).toMatchObject({ name: 'Silver', perT: 11000, load: 400 });
    expect(d.to).toMatchObject({ marketId: 21, station: 'Heard Port', ly: 30, source: 'eddn', owner: 'Alpha Combine', starred: true });
    // no position for its system: it cannot be called nearby
    expect(brief({}, PORT, { liveMarkets, liveDocks }).deals[0].to.station).toBe('Fixture Outpost');
  });

  it('fails an unknown pad only when the ship needs a large one', () => {
    const liveMarkets = [{ marketId: 22, stationName: 'Dark Port', systemName: NEAR, at: ago(HOUR), rows: [['silver', 0, 50000, 0, 3000, 37000]] }];
    expect(brief({}, PORT, { liveMarkets }).deals[0].to.station).toBe('Dark Port');                 // Type-8: medium
    expect(brief(PANTHER, PORT, { liveMarkets }).deals).toEqual([]);                                  // the outpost has no large pad either
    const d = brief(PANTHER, PORT, { liveMarkets, dockedNeed: { 22: 3 } }).deals[0];                  // a large hull has landed there
    expect(d).toMatchObject({ perT: 16000, load: 1304 });
    expect(d.to.station).toBe('Dark Port');
  });

  it('marks a line the journal shows was flown, and lists other routes flown from here', () => {
    const route = (toMarketId, key, name, lastPerT, tonnes, days, lastAgo, fromMarketId = 11) => ({ fromMarketId, toMarketId, key, name, tonnes, profit: lastPerT * tonnes, days, lastAt: NOW - lastAgo, lastPerT });
    const routes = [
      route(12, 'silver', 'Silver', 6500, 1152, 3, 2 * DAY),
      route(13, 'gold', 'Gold', 5100, 800, 2, 10 * DAY),
      route(13, 'palladium', 'Palladium', 7000, 400, 1, 90 * DAY),          // flown too long ago
      route(14, 'gold', 'Gold', 9000, 400, 1, DAY),                          // its buyer is not nearby
      route(13, 'steel', 'Steel', -200, 400, 1, DAY),                        // lost money last time
      route(13, 'gold', 'Gold', 8000, 400, 1, DAY, 12),                      // flown from another station
    ];
    const b = brief({}, PORT, { routes });
    expect(b.deals[0].flown).toEqual({ perT: 6500, tonnes: 1152, days: 3, lastAt: ago(2 * DAY) });
    expect(b.proven).toEqual([{ key: 'gold', name: 'Gold', to: { marketId: 13, station: 'Second Port', system: NEAR, ly: 20, owner: 'Gamma Union', starred: false }, perT: 5100, tonnes: 800, days: 2, lastAt: ago(10 * DAY) }]);
  });
});

describe('wanted here', () => {
  it('names what the station buys and the nearby source that fills the hold for most', () => {
    const b = brief();
    expect(b.wanted).toHaveLength(1);
    expect(b.wanted[0]).toMatchObject({ name: 'Titanium', pays: 6000, demand: 2000, perT: 1800, load: 400, perLoad: 720000, flown: null });
    expect(b.wanted[0].from).toMatchObject({ marketId: 13, station: 'Second Port', system: NEAR, ly: 20, price: 4200, stock: 3000, source: 'you', owner: 'Gamma Union' });
  });
});

describe('the hauling session', () => {
  it('says nothing about hauling without a session', () => {
    expect(brief().haul).toBe(null);
    expect(brief({ ...HAUL, activeSessionId: null }).haul).toBe(null);
  });

  it('lists what this station stocks that still has to be bought, closest to done first, and one fill of the free hold', () => {
    const h = brief(HAUL).haul;
    expect(h).toMatchObject({ projectId: 'p1', project: 'Fixture Works', free: 230, hold: 400 });
    expect(h.lines.map((l) => [l.name, l.toBuy, l.onCarrier, l.stock, l.price])).toEqual([['Copper', 50, 0, 30, 5000], ['Steel', 450, 100, 9000, 4100]]);
    expect(h.fill).toEqual([{ name: 'Copper', tonnes: 30 }, { name: 'Steel', tonnes: 200 }]);
  });

  it('says where a starred station nearby stocks the same thing, when this one is not starred', () => {
    const steel = brief(HAUL).haul.lines.find((l) => l.name === 'Steel');
    expect(steel.starredAlso).toMatchObject({ station: 'Fixture Outpost', owner: 'Alpha Combine', starred: true, stock: 2000, price: 4300, ly: 0 });
    expect(brief(HAUL).haul.lines.find((l) => l.name === 'Copper').starredAlso).toBe(null);
    const starredHere = brief(HAUL, { ...PORT, liveOwner: { name: 'Alpha Combine', at: ago(60000), via: 'docked' } }).haul.lines.find((l) => l.name === 'Steel');
    expect(starredHere.starredAlso).toBe(null);
  });

  it('prices what is aboard here and at the best nearby buyer, leaving the cargo for the build out', () => {
    const b = brief(HAUL);
    expect(b.hold).toHaveLength(1);
    expect(b.hold[0]).toMatchObject({ name: 'Aluminium', tonnes: 120, priceHere: 3100, demandHere: 500 });
    expect(b.hold[0].bestNearby).toMatchObject({ station: 'Second Port', price: 3900, demand: 800, ly: 20 });
  });
});

describe('a station the ship cannot dock at', () => {
  it('has a landing line and nothing to act on', () => {
    const routes = [{ fromMarketId: 12, toMarketId: 13, key: 'titanium', name: 'Titanium', tonnes: 400, profit: 400000, days: 1, lastAt: NOW - DAY, lastPerT: 1000 }];
    const b = brief({ ...HAUL, ...PANTHER }, OUTPOST, { routes });
    expect(b.landing).toMatchObject({ fits: false, matters: true });
    expect(b).toMatchObject({ haul: null, deals: [], wanted: [], hold: [], proven: [] });
    expect(b.owner.name).toBe('Alpha Combine');
    // the same station in a ship that fits has its lines back
    const ok = brief(HAUL, OUTPOST, { routes });
    expect(ok.haul.lines.map((l) => l.name)).toEqual(['Titanium', 'Steel']);
    expect(ok.proven.map((p) => p.name)).toEqual(['Titanium']);
  });
});
