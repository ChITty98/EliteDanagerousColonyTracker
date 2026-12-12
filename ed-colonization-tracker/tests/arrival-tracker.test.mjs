// 1.64.0 — which station the commander is coming in to, and how far along: the nav lock first, then the
// journal's drop, approach, docking request, clearance or denial, and the dock. A catch-up never moves it.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initArrival, currentArrival, currentBriefing, stationFromNavLock, arrivalOnNavLock, ingestArrivalEvents, flushArrival } from '../server/journal/arrival.js';

const SYS = 'Test Sector AA-A a0-0';
const makeState = () => ({
  commanderPosition: { systemName: SYS, systemAddress: 1001 },
  knownStations: {
    11: { marketId: 11, stationName: 'Fixture Port', systemName: SYS, systemAddress: 1001, stationType: 'Coriolis', nameHistory: [{ name: 'Old Fixture Name', changedAt: '2026-10-01T00:00:00Z' }] },
    12: { marketId: 12, stationName: 'Fixture Outpost', systemName: SYS, systemAddress: 1001, stationType: 'Outpost' },
    13: { marketId: 13, stationName: 'Second Port', systemName: 'Test Sector BB-B b1-1', systemAddress: 1002, stationType: 'Coriolis' },
    16: { marketId: 16, stationName: 'Orbital Construction Site: Fixture Works', systemName: SYS, systemAddress: 1001, stationType: 'SpaceConstructionDepot' },
    3700000101: { marketId: 3700000101, stationName: 'K8R-M2X', systemName: SYS, systemAddress: 1001, stationType: 'FleetCarrier' },
  },
});
const lock = (name, system = 1001) => ({ name, system });
const batch = (...evs) => ({ allEvents: evs.map((e, i) => ({ timestamp: `2026-11-14T02:00:${String(i).padStart(2, '0')}Z`, ...e })) });
const ev = {
  drop: (MarketID = 11, Type = 'Fixture Port') => ({ event: 'SupercruiseDestinationDrop', Type, MarketID }),
  approach: (MarketID, Name, owner) => ({ event: 'ApproachSettlement', Name, MarketID, SystemAddress: 1001, StationFaction: { Name: owner } }),
  request: (MarketID = 11, StationName = 'Fixture Port', StationType = 'Coriolis') => ({ event: 'DockingRequested', MarketID, StationName, StationType }),
  granted: (LandingPad, MarketID = 11, StationName = 'Fixture Port', StationType = 'Coriolis') => ({ event: 'DockingGranted', LandingPad, MarketID, StationName, StationType }),
  denied: (Reason, MarketID = 11, StationName = 'Fixture Port', StationType = 'Coriolis') => ({ event: 'DockingDenied', Reason, MarketID, StationName, StationType }),
  docked: (owner, MarketID = 11, StationName = 'Fixture Port', StationType = 'Coriolis') => ({ event: 'Docked', MarketID, StationName, StationType, StarSystem: SYS, SystemAddress: 1001, StationFaction: { Name: owner } }),
};

let sent, built;
beforeEach(() => {
  sent = []; built = [];
  initArrival({
    readState: makeState,
    broadcastEvent: (e) => sent.push(e),
    build: (t) => { built.push(t); return { builtAt: `build ${built.length}`, stage: t.stage, station: t.stationName, pad: t.pad, denied: t.deniedReason, owner: t.liveOwner ? t.liveOwner.name : null }; },
  });
});
afterEach(() => { initArrival(null); vi.useRealTimers(); });

describe('the station a nav lock names', () => {
  it('is one on file in the system the commander is in, under its name today or one it has shed', () => {
    expect(stationFromNavLock(lock('Fixture Port'), makeState())).toEqual({ marketId: 11, stationName: 'Fixture Port', systemName: SYS, systemAddress: 1001, stationType: 'Coriolis' });
    expect(stationFromNavLock(lock('old fixture name'), makeState())).toMatchObject({ marketId: 11, stationName: 'Fixture Port' });
    expect(stationFromNavLock({ name: '$station_token;', nameLocalised: 'Fixture Outpost', system: 1001 }, makeState())).toMatchObject({ marketId: 12 });
  });

  it('is not a body, a station elsewhere, a fleet carrier or a construction site', () => {
    expect(stationFromNavLock(lock(`${SYS} 2 a`), makeState())).toBe(null);
    expect(stationFromNavLock(lock('Second Port'), makeState())).toBe(null);        // on file, but in another system
    expect(stationFromNavLock(lock('Fixture Port', 1002), makeState())).toBe(null);  // the lock is for another system
    expect(stationFromNavLock(lock('K8R-M2X'), makeState())).toBe(null);
    expect(stationFromNavLock(lock('Orbital Construction Site: Fixture Works'), makeState())).toBe(null);
    expect(stationFromNavLock(null, makeState())).toBe(null);
  });
});

describe('coming in', () => {
  it('starts at the nav lock and pushes the briefing once', () => {
    arrivalOnNavLock(lock('Fixture Port'));
    expect(currentArrival()).toMatchObject({ marketId: 11, stationName: 'Fixture Port', stage: 'targeted', pad: null });
    const b = flushArrival();
    expect(b).toMatchObject({ stage: 'targeted', station: 'Fixture Port' });
    expect(currentBriefing()).toBe(b);
    expect(sent).toEqual([expect.objectContaining({ type: 'arrival_briefing', briefing: b, quiet: true })]);
    flushArrival(); flushArrival();
    expect(sent).toHaveLength(1);            // rebuilt, nothing changed, nothing pushed
    expect(built.length).toBe(3);
  });

  it('ends when the lock moves off before anything else happened', () => {
    arrivalOnNavLock(lock('Fixture Port')); flushArrival();
    arrivalOnNavLock(lock(`${SYS} 2 a`));
    expect(currentArrival()).toBe(null);
    expect(flushArrival()).toBe(null);
    expect(sent[sent.length - 1]).toMatchObject({ type: 'arrival_briefing', briefing: null });
  });

  it('follows the journal through drop, request, denial, clearance and the dock', () => {
    const stage = () => { flushArrival(); return currentBriefing(); };
    ingestArrivalEvents(batch(ev.drop()));
    expect(stage()).toMatchObject({ stage: 'dropped', station: 'Fixture Port' });
    ingestArrivalEvents(batch(ev.request()));
    expect(stage()).toMatchObject({ stage: 'requested', pad: null });
    ingestArrivalEvents(batch(ev.denied('TooLarge')));
    expect(stage()).toMatchObject({ stage: 'denied', denied: 'TooLarge' });
    ingestArrivalEvents(batch(ev.request(), ev.granted(7)));
    expect(stage()).toMatchObject({ stage: 'granted', pad: 7, denied: null });
    ingestArrivalEvents(batch(ev.docked('Alpha Combine')));
    expect(stage()).toMatchObject({ stage: 'docked', pad: 7, owner: 'Alpha Combine' });
    expect(currentArrival().liveOwner).toMatchObject({ name: 'Alpha Combine', via: 'docked' });
    ingestArrivalEvents(batch({ event: 'Undocked', StationName: 'Fixture Port', MarketID: 11 }));
    expect(stage()).toBe(null);
    expect(sent.map((s) => (s.briefing ? s.briefing.stage : null))).toEqual(['dropped', 'requested', 'denied', 'granted', 'docked', null]);
  });

  it('learns who runs a surface port on approach, and a repeated approach never steps the stage back', () => {
    ingestArrivalEvents(batch(ev.approach(12, 'Fixture Outpost', 'Beta League')));
    expect(currentArrival()).toMatchObject({ marketId: 12, stage: 'approach', liveOwner: { name: 'Beta League', via: 'approach' } });
    ingestArrivalEvents(batch(ev.request(12, 'Fixture Outpost', 'Outpost'), ev.granted(2, 12, 'Fixture Outpost', 'Outpost'), ev.approach(12, 'Fixture Outpost', 'Beta League')));
    expect(currentArrival()).toMatchObject({ stage: 'granted', pad: 2, liveOwner: { name: 'Beta League' } });
  });

  it('goes back to dropped when the request is cancelled or times out', () => {
    ingestArrivalEvents(batch(ev.request(), ev.granted(7), { event: 'DockingCancelled', MarketID: 11, StationName: 'Fixture Port' }));
    expect(currentArrival()).toMatchObject({ marketId: 11, stage: 'dropped', pad: null });
  });

  it('keeps the station being docked at when the lock wanders mid-docking', () => {
    ingestArrivalEvents(batch(ev.request()));
    arrivalOnNavLock(lock('Fixture Outpost'));
    expect(currentArrival()).toMatchObject({ marketId: 11, stage: 'requested' });
    // before a request, a new lock is a change of mind
    ingestArrivalEvents(batch({ event: 'DockingCancelled', MarketID: 11 }));
    arrivalOnNavLock(lock('Fixture Outpost'));
    expect(currentArrival()).toMatchObject({ marketId: 12, stage: 'targeted' });
  });

  it('voids the pad of an earlier clearance on a new request', () => {
    ingestArrivalEvents(batch(ev.request(), ev.granted(7)));
    ingestArrivalEvents(batch(ev.request()));
    expect(currentArrival()).toMatchObject({ stage: 'requested', pad: null });
  });

  it('does not come back as targeted while the lock still names the station just left', () => {
    arrivalOnNavLock(lock('Fixture Port'));
    ingestArrivalEvents(batch(ev.request(), ev.granted(7), ev.docked('Alpha Combine')));
    ingestArrivalEvents(batch({ event: 'Undocked', StationName: 'Fixture Port', MarketID: 11 }));
    arrivalOnNavLock(lock('Fixture Port'));          // the lock has not moved: leaving is not arriving
    expect(currentArrival()).toBe(null);
    arrivalOnNavLock(lock('Fixture Outpost'));       // the next destination
    expect(currentArrival()).toMatchObject({ marketId: 12, stage: 'targeted' });
    arrivalOnNavLock(lock('Fixture Port'));          // and back again: a choice made after leaving
    expect(currentArrival()).toMatchObject({ marketId: 11, stage: 'targeted' });
  });

  it('catches a return to the station just left when the ship drops in there again', () => {
    ingestArrivalEvents(batch(ev.docked('Alpha Combine')));
    ingestArrivalEvents(batch({ event: 'Undocked', StationName: 'Fixture Port', MarketID: 11 }));
    arrivalOnNavLock(lock('Fixture Port'));
    expect(currentArrival()).toBe(null);
    ingestArrivalEvents(batch(ev.drop()));
    expect(currentArrival()).toMatchObject({ marketId: 11, stage: 'dropped' });
    // undocking with nothing standing (the app started while docked) still marks the station as left
    initArrival({ readState: makeState, broadcastEvent: () => {}, build: () => null });
    ingestArrivalEvents(batch({ event: 'Undocked', StationName: 'Fixture Port', MarketID: 11 }));
    arrivalOnNavLock(lock('Fixture Port'));
    expect(currentArrival()).toBe(null);
  });

  it('ends at a jump, and not at a drop into supercruise', () => {
    ingestArrivalEvents(batch(ev.drop()));
    ingestArrivalEvents(batch({ event: 'StartJump', JumpType: 'Supercruise' }));
    expect(currentArrival()).toMatchObject({ marketId: 11 });
    ingestArrivalEvents(batch({ event: 'StartJump', JumpType: 'Hyperspace', StarSystem: 'Elsewhere' }));
    expect(currentArrival()).toBe(null);
  });
});

describe('started while already docked', () => {
  const dockedAt = (marketId, stationName) => () => ({ ...makeState(), currentDock: { marketId, stationName, systemName: SYS, dockedAt: '2026-11-15T22:00:00Z' } });

  it('is docked, not targeted, when the lock names the station the ship is on the pad at', () => {
    // the game keeps the nav lock on the station while docked: at start-up the lock is all the tracker sees
    initArrival({ readState: dockedAt(11, 'Fixture Port'), broadcastEvent: (e) => sent.push(e), build: (t) => ({ builtAt: 'x', stage: t.stage, station: t.stationName }) });
    arrivalOnNavLock(lock('Fixture Port'));
    expect(currentArrival()).toMatchObject({ marketId: 11, stage: 'docked' });
    expect(flushArrival()).toMatchObject({ stage: 'docked', station: 'Fixture Port' });
    // the next destination, picked while still docked, is a target as before
    arrivalOnNavLock(lock('Fixture Outpost'));
    expect(currentArrival()).toMatchObject({ marketId: 12, stage: 'targeted' });
  });

  it('is targeted when the ship is docked somewhere else, or nowhere', () => {
    initArrival({ readState: dockedAt(12, 'Fixture Outpost'), broadcastEvent: () => {}, build: () => null });
    arrivalOnNavLock(lock('Fixture Port'));
    expect(currentArrival()).toMatchObject({ marketId: 11, stage: 'targeted' });
    initArrival({ readState: makeState, broadcastEvent: () => {}, build: () => null });
    arrivalOnNavLock(lock('Fixture Port'));
    expect(currentArrival()).toMatchObject({ marketId: 11, stage: 'targeted' });
  });
});

describe('what is not an arrival', () => {
  it('ignores a journal catch-up: a docking replayed at start-up is not one', () => {
    ingestArrivalEvents({ catchUp: true, allEvents: batch(ev.request(), ev.granted(7), ev.docked('Alpha Combine')).allEvents });
    expect(currentArrival()).toBe(null);
    flushArrival();
    expect(sent).toEqual([]);
    expect(built).toEqual([]);
  });

  it('does not brief fleet carriers or construction sites, and docking at one ends a standing briefing', () => {
    ingestArrivalEvents(batch(ev.request(3700000101, 'K8R-M2X', 'FleetCarrier')));
    ingestArrivalEvents(batch(ev.request(16, 'Orbital Construction Site: Fixture Works', 'SpaceConstructionDepot')));
    ingestArrivalEvents(batch(ev.drop(3700000101, 'K8R-M2X')));
    expect(currentArrival()).toBe(null);
    ingestArrivalEvents(batch(ev.drop()));
    expect(currentArrival()).toMatchObject({ marketId: 11 });
    ingestArrivalEvents(batch(ev.docked('FleetCarrier', 3700000101, 'K8R-M2X', 'FleetCarrier')));
    expect(currentArrival()).toBe(null);
  });

  it('does nothing before it is initialised', () => {
    initArrival(null);
    arrivalOnNavLock(lock('Fixture Port'));
    ingestArrivalEvents(batch(ev.drop()));
    expect(currentArrival()).toBe(null);
    expect(flushArrival()).toBe(null);
  });
});

describe('keeping it current', () => {
  it('rebuilds a moment after a market read, a change in the hold or a change of ship', () => {
    vi.useFakeTimers();
    ingestArrivalEvents(batch(ev.docked('Alpha Combine')));
    vi.advanceTimersByTime(500);
    expect(built).toHaveLength(1);
    ingestArrivalEvents(batch({ event: 'Market', MarketID: 11, StationName: 'Fixture Port' }));
    vi.advanceTimersByTime(500);
    expect(built).toHaveLength(2);
    ingestArrivalEvents(batch({ event: 'Music', MusicTrack: 'Starport' }));
    vi.advanceTimersByTime(500);
    expect(built).toHaveLength(2);
    // a swap at the shipyard: another hold, another pad to fit (1.64.2 — a swap alone used to wait for the minute's rebuild)
    ingestArrivalEvents(batch({ event: 'ShipyardSwap', ShipType: 'type8', ShipID: 28 }));
    vi.advanceTimersByTime(500);
    expect(built).toHaveLength(3);
    expect(sent).toHaveLength(1);
  });

  it('rebuilds at least once a minute while a target stands', () => {
    vi.useFakeTimers();
    arrivalOnNavLock(lock('Fixture Port'));
    vi.advanceTimersByTime(500);
    expect(built).toHaveLength(1);
    arrivalOnNavLock(lock('Fixture Port'), Date.now() + 30000);
    vi.advanceTimersByTime(500);
    expect(built).toHaveLength(1);
    arrivalOnNavLock(lock('Fixture Port'), Date.now() + 61000);
    vi.advanceTimersByTime(500);
    expect(built).toHaveLength(2);
  });

  it('survives a builder that throws', () => {
    initArrival({ readState: makeState, broadcastEvent: (e) => sent.push(e), build: () => { throw new Error('no state'); } });
    ingestArrivalEvents(batch(ev.drop()));
    expect(flushArrival()).toBe(null);
    expect(sent).toEqual([]);
  });
});
