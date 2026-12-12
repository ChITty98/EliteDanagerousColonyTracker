// 1.64.0 — the trade ledger: which faction each purchase and sale was credited to (the owner the journal named
// at THAT dock), the routes really flown, and the work done between two ticks against what the faction read after.
import { describe, it, expect, beforeEach } from 'vitest';
import {
  resetTradeLedger, ingestTradeEvent, rebuildTradeLedger, feedFor, pendingFor, provenRoutes, dockedPadNeeds, influenceAround,
} from '../server/journal/tradeLedger.js';

const SYS = 'Test Sector AA-A a0-0';
const ADDR = 1001;
const docked = (ts, name, marketId, owner, extra = {}) => ({ timestamp: ts, event: 'Docked', StationName: name, StationType: 'Coriolis', MarketID: marketId, StarSystem: SYS, SystemAddress: ADDR, StationFaction: { Name: owner }, ...extra });
const buy = (ts, marketId, type, count, price) => ({ timestamp: ts, event: 'MarketBuy', MarketID: marketId, Type: type, Count: count, BuyPrice: price, TotalCost: count * price });
const sell = (ts, marketId, type, count, price, paid) => ({ timestamp: ts, event: 'MarketSell', MarketID: marketId, Type: type, Count: count, SellPrice: price, TotalSale: count * price, AvgPricePaid: paid });
const feed = (rows, faction) => rows.find((r) => r.faction === faction);

beforeEach(() => resetTradeLedger());

describe('who the trade fed', () => {
  it('credits the faction that ran the station at that dock, not the one that runs it now', () => {
    for (const ev of [
      docked('2026-10-01T10:00:00Z', 'Fixture Port', 11, 'Alpha Combine'),
      buy('2026-10-01T10:01:00Z', 11, 'steel', 1000, 4000),
      { timestamp: '2026-10-01T10:05:00Z', event: 'Undocked', StationName: 'Fixture Port' },
      docked('2026-11-10T10:00:00Z', 'Fixture Port', 11, 'Beta League'), // it changed hands
      buy('2026-11-10T10:01:00Z', 11, 'steel', 500, 4000),
      sell('2026-11-10T10:02:00Z', 11, 'gold', 100, 50000, 44000),
    ]) ingestTradeEvent(ev);
    const f = feedFor(SYS, Date.parse('2026-11-13T00:00:00Z'));
    expect(feed(f.life, 'Alpha Combine')).toMatchObject({ boughtT: 1000, spent: 4000000 });
    expect(feed(f.life, 'Beta League')).toMatchObject({ boughtT: 500, soldT: 100, profit: 600000 });
    expect(feed(f.life, 'Alpha Combine').boughtShare).toBeCloseTo(1000 / 1500, 5);
    expect(feed(f.life, 'Beta League').profitShare).toBe(1);
    // the October purchase is outside the last 30 days
    expect(feed(f.d30, 'Alpha Combine')).toBeUndefined();
    expect(feed(f.d30, 'Beta League').boughtT).toBe(500);
  });

  it('leaves out fleet carriers, construction sites and trades with no dock to belong to', () => {
    ingestTradeEvent(buy('2026-11-10T09:00:00Z', 11, 'steel', 100, 4000)); // no dock yet
    ingestTradeEvent(docked('2026-11-10T10:00:00Z', 'K8R-M2X', 3700000101, 'FleetCarrier', { StationType: 'FleetCarrier' }));
    ingestTradeEvent(buy('2026-11-10T10:01:00Z', 3700000101, 'steel', 100, 4000));
    ingestTradeEvent(docked('2026-11-10T11:00:00Z', 'Planetary Construction Site: Fixture Works', 12, 'Alpha Combine', { StationType: 'PlanetaryConstructionDepot' }));
    ingestTradeEvent(sell('2026-11-10T11:01:00Z', 12, 'steel', 100, 5000, 4000));
    ingestTradeEvent(docked('2026-11-10T12:00:00Z', 'Fixture Port', 11, 'Alpha Combine'));
    ingestTradeEvent(buy('2026-11-10T12:01:00Z', 99, 'steel', 100, 4000)); // another market's id: not this dock
    expect(feedFor(SYS).life).toEqual([]);
  });

  it('counts a line once when the start-up pass and the watcher both read it', () => {
    const b = buy('2026-11-10T10:01:00Z', 11, 'steel', 100, 4000);
    ingestTradeEvent(docked('2026-11-10T10:00:00Z', 'Fixture Port', 11, 'Alpha Combine'));
    ingestTradeEvent(b); ingestTradeEvent({ ...b });
    expect(feed(feedFor(SYS).life, 'Alpha Combine').boughtT).toBe(100);
  });

  it('rebuilds from journal files in the order given', () => {
    const lines = (evs) => evs.map((e) => JSON.stringify(e)).join('\n');
    const files = { a: lines([docked('2026-11-10T10:00:00Z', 'Fixture Port', 11, 'Alpha Combine'), buy('2026-11-10T10:01:00Z', 11, 'steel', 300, 4000)]), b: lines([{ timestamp: '2026-11-11T08:00:00Z', event: 'Location', Docked: true, StationName: 'Fixture Port', StationType: 'Coriolis', MarketID: 11, StarSystem: SYS, StationFaction: { Name: 'Alpha Combine' } }, buy('2026-11-11T08:01:00Z', 11, 'steel', 200, 4000), 'not json']) };
    const out = rebuildTradeLedger(['a', 'b'], (p) => files[p]);
    expect(out).toMatchObject({ files: 2, buys: 2, sells: 0 });
    expect(feed(feedFor(SYS).life, 'Alpha Combine').boughtT).toBe(500);
  });
});

describe('routes flown', () => {
  it('pairs what was bought at one station with its sale at another, at the prices paid and got', () => {
    for (const ev of [
      docked('2026-11-10T10:00:00Z', 'Fixture Port', 11, 'Alpha Combine'),
      buy('2026-11-10T10:01:00Z', 11, 'silver', 384, 34000),
      { timestamp: '2026-11-10T10:03:00Z', event: 'Undocked' },
      docked('2026-11-10T10:10:00Z', 'Fixture Outpost', 12, 'Beta League'),
      sell('2026-11-10T10:11:00Z', 12, 'silver', 384, 40700, 34000),
    ]) ingestTradeEvent(ev);
    const r = provenRoutes();
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ fromMarketId: 11, toMarketId: 12, fromStation: 'Fixture Port', toStation: 'Fixture Outpost', name: 'Silver', tonnes: 384, profit: 384 * 6700, lastPerT: 6700, days: 1 });
  });

  it('is not a route when it was sold where it was bought, too long after, or across a death', () => {
    for (const ev of [
      docked('2026-11-10T10:00:00Z', 'Fixture Port', 11, 'Alpha Combine'),
      buy('2026-11-10T10:01:00Z', 11, 'silver', 100, 34000),
      sell('2026-11-10T10:02:00Z', 11, 'silver', 100, 33000, 34000),          // same station
      buy('2026-11-10T10:03:00Z', 11, 'gold', 100, 44000),
      docked('2026-11-10T18:00:00Z', 'Fixture Outpost', 12, 'Beta League'),
      sell('2026-11-10T18:01:00Z', 12, 'gold', 100, 51000, 44000),            // eight hours later
      docked('2026-11-11T10:00:00Z', 'Fixture Port', 11, 'Alpha Combine'),
      buy('2026-11-11T10:01:00Z', 11, 'palladium', 100, 48000),
      { timestamp: '2026-11-11T10:20:00Z', event: 'Died' },
      docked('2026-11-11T10:30:00Z', 'Fixture Outpost', 12, 'Beta League'),
      sell('2026-11-11T10:31:00Z', 12, 'palladium', 100, 53000, 48000),       // the hold was lost in between
    ]) ingestTradeEvent(ev);
    expect(provenRoutes()).toEqual([]);
  });

  it('remembers the largest hull that has docked at a station', () => {
    ingestTradeEvent({ timestamp: '2026-11-10T09:00:00Z', event: 'Loadout', Ship: 'Type8' });
    ingestTradeEvent(docked('2026-11-10T10:00:00Z', 'Fixture Outpost', 12, 'Beta League'));
    ingestTradeEvent({ timestamp: '2026-11-10T11:00:00Z', event: 'Loadout', Ship: 'PantherMkII' });
    ingestTradeEvent(docked('2026-11-10T12:00:00Z', 'Fixture Port', 11, 'Alpha Combine'));
    ingestTradeEvent({ timestamp: '2026-11-10T13:00:00Z', event: 'Loadout', Ship: 'Type8' });
    ingestTradeEvent(docked('2026-11-10T14:00:00Z', 'Fixture Port', 11, 'Alpha Combine'));
    expect(dockedPadNeeds()).toEqual({ 11: 3, 12: 2 });
  });
});

describe('pending and closed days', () => {
  const T1 = Date.parse('2026-11-11T17:00:00Z'), T2 = Date.parse('2026-11-12T17:30:00Z');
  const entry = {
    updatedAt: '2026-11-13T02:00:00Z',
    factions: [{ name: 'Alpha Combine', influence: 0.128 }, { name: 'Beta League', influence: 0.162 }],
    history: [{ at: '2026-11-11T05:00:00Z', influence: { 'Alpha Combine': 0.093, 'Beta League': 0.178 } }, { at: '2026-11-12T03:00:00Z', influence: { 'Alpha Combine': 0.093, 'Beta League': 0.178 } }],
  };
  beforeEach(() => {
    for (const ev of [
      docked('2026-11-11T10:00:00Z', 'Fixture Port', 11, 'Alpha Combine'),
      buy('2026-11-11T10:01:00Z', 11, 'steel', 111, 4000),                       // before the first tick
      docked('2026-11-12T01:00:00Z', 'Fixture Port', 11, 'Alpha Combine'),
      buy('2026-11-12T01:01:00Z', 11, 'steel', 2304, 4000),                      // inside the closed day
      sell('2026-11-12T01:02:00Z', 11, 'gold', 100, 50000, 44000),
      { timestamp: '2026-11-12T02:00:00Z', event: 'MissionCompleted', MissionID: 7, Faction: 'Alpha Combine', FactionEffects: [{ Faction: 'Alpha Combine', Influence: [{ SystemAddress: ADDR, Trend: 'UpGood', Influence: '++' }] }, { Faction: 'Beta League', Influence: [{ SystemAddress: 9999, Trend: 'UpGood', Influence: '+' }] }] },
      docked('2026-11-12T20:00:00Z', 'Fixture Port', 11, 'Alpha Combine'),
      buy('2026-11-12T20:01:00Z', 11, 'steel', 384, 4000),                       // since the last tick
    ]) ingestTradeEvent(ev);
  });

  it('holds what was done since the last tick as not scored yet', () => {
    const p = pendingFor({ systemName: SYS, systemAddress: ADDR, ticks: [T1, T2], entry, now: Date.parse('2026-11-13T03:00:00Z') });
    expect(p.tickAt).toBe('2026-11-12T17:30:00.000Z');
    expect(p.rows).toEqual([expect.objectContaining({ faction: 'Alpha Combine', boughtT: 384, profit: 0, missions: 0 })]);
  });

  it('closes the day before against the reading before and after the tick that scored it', () => {
    const p = pendingFor({ systemName: SYS, systemAddress: ADDR, ticks: [T1, T2], entry, now: Date.parse('2026-11-13T03:00:00Z') });
    expect(p.closed).toHaveLength(1);
    const row = p.closed[0].rows.find((r) => r.faction === 'Alpha Combine');
    expect(row).toMatchObject({ boughtT: 2304, profit: 600000, missions: 1, influencePlus: 2, before: 0.093, after: 0.128 });
    expect(row.delta).toBeCloseTo(0.035, 6);
    expect(p.closed[0].rows.some((r) => r.faction === 'Beta League')).toBe(false); // its mission was for another system
  });

  it('says nothing without a tick, and no "after" before the next reading', () => {
    expect(pendingFor({ systemName: SYS, ticks: [], entry })).toEqual({ tickAt: null, rows: [], closed: [] });
    expect(influenceAround(entry, 'Alpha Combine', Date.parse('2026-11-13T05:00:00Z'))).toMatchObject({ before: 0.128, after: null });
    expect(influenceAround(null, 'Alpha Combine', T2)).toEqual({ before: null, after: null, afterAt: null });
  });
});
