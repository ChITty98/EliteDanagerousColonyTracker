// 1.64.0 — nearby market prices kept from the EDDN feed: only stations near the commander, only when the
// position is known, never a fleet carrier, newest upload wins, a week at most. Temp folders throughout.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setCenter } from '../server/radar/radarState.js';
import { initLiveMarkets, noteEddnDocked, noteEddnCommodity, getLiveMarkets, getLiveDocks, flushLiveMarkets, _resetLiveMarkets, KEEP_LY, LIVE_TTL_MS } from '../server/radar/liveMarkets.js';

const NOW = Date.parse('2026-11-14T02:00:00Z');
const dockedMsg = (o = {}) => ({ event: 'Docked', timestamp: '2026-11-14T01:00:00Z', StationName: 'Fixture Port', StationType: 'Coriolis', MarketID: 11, StarSystem: 'Test Sector AA-A a0-0', StarPos: [10, 0, 0], StationFaction: { Name: 'Alpha Combine' }, LandingPads: { Small: 4, Medium: 8, Large: 6 }, DistFromStarLS: 120, ...o });
const commodityMsg = (o = {}) => ({ systemName: 'Test Sector AA-A a0-0', stationName: 'Fixture Port', marketId: 11, timestamp: '2026-11-14T01:30:00Z', commodities: [{ name: 'gold', meanPrice: 47000, buyPrice: 0, stock: 0, sellPrice: 51348, demand: 367803 }, { name: 'silver', meanPrice: 37000, buyPrice: 34132, stock: 34279, sellPrice: 33000, demand: 0 }], ...o });

beforeEach(() => { _resetLiveMarkets(); setCenter('Home', [0, 0, 0]); });

describe('nearby markets from the feed', () => {
  it('keeps a station seen docked-at within range, with its pads and who runs it', () => {
    expect(noteEddnDocked(dockedMsg(), NOW)).toBe(true);
    expect(noteEddnDocked(dockedMsg({ MarketID: 12, StationName: 'Far Port', StarPos: [KEEP_LY + 5, 0, 0] }), NOW)).toBe(false);
    expect(getLiveDocks()[11]).toMatchObject({ stationName: 'Fixture Port', stationType: 'Coriolis', faction: 'Alpha Combine', pads: { small: 4, medium: 8, large: 6 } });
    expect(getLiveDocks()[12]).toBeUndefined();
  });

  it('keeps a price list only when it knows where the market is', () => {
    expect(noteEddnCommodity(commodityMsg(), NOW)).toBe(false); // no Docked seen, no coordinates on file
    noteEddnDocked(dockedMsg(), NOW);
    expect(noteEddnCommodity(commodityMsg(), NOW)).toBe(true);
    const m = getLiveMarkets(NOW);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ marketId: 11, stationName: 'Fixture Port', at: '2026-11-14T01:30:00Z' });
    expect(m[0].rows[0]).toEqual(['gold', 0, 51348, 0, 367803, 47000]);
  });

  it('takes the system coordinates on file when the station was never seen docked-at', () => {
    initLiveMarkets(null, { coordsOf: (name) => (name === 'Test Sector BB-B b1-1' ? [20, 0, 0] : null) });
    expect(noteEddnCommodity(commodityMsg({ marketId: 21, stationName: 'Second Port', systemName: 'Test Sector BB-B b1-1' }), NOW)).toBe(true);
    expect(noteEddnCommodity(commodityMsg({ marketId: 22, stationName: 'Unknown Port', systemName: 'Nowhere' }), NOW)).toBe(false);
  });

  it('leaves out fleet carriers and an older upload that arrives late', () => {
    noteEddnDocked(dockedMsg(), NOW);
    expect(noteEddnDocked(dockedMsg({ MarketID: 3700000101, StationName: 'K8R-M2X', StationType: 'FleetCarrier' }), NOW)).toBe(false);
    expect(noteEddnCommodity(commodityMsg({ marketId: 3700000101, stationName: 'K8R-M2X' }), NOW)).toBe(false);
    noteEddnCommodity(commodityMsg(), NOW);
    expect(noteEddnCommodity(commodityMsg({ timestamp: '2026-11-14T01:10:00Z' }), NOW)).toBe(false);
    expect(getLiveMarkets(NOW)[0].at).toBe('2026-11-14T01:30:00Z');
  });

  it('drops a reading after a week, and survives a restart until then', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edca-live-markets-'));
    initLiveMarkets(dir);
    noteEddnDocked(dockedMsg({ timestamp: new Date().toISOString() }));
    noteEddnCommodity(commodityMsg({ timestamp: new Date().toISOString() }));
    expect(flushLiveMarkets()).toBe(true);
    _resetLiveMarkets();
    expect(initLiveMarkets(dir)).toEqual({ markets: 1, stations: 1 });
    expect(getLiveMarkets(Date.now() + LIVE_TTL_MS + 60000)).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
