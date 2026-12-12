// 1.64.2 — which ship is being flown after a swap. The journal writes ShipyardSwap and then, a second or two later, the
// new ship's Loadout. The swap used to be applied last whatever the order, which left the current-ship record with the
// id and hull only: no hold, until the next Loadout.
import { describe, it, expect } from 'vitest';
import { currentShipFromBatch } from '../server/journal/ships.js';
import { processShipEvents } from '../server/journal/processors.js';

const loadout = (timestamp, ShipID, Ship, CargoCapacity) => ({ timestamp, event: 'Loadout', Ship, ShipID, ShipName: `Fixture Ship ${ShipID}`, ShipIdent: `FX-${ShipID}`, CargoCapacity, Modules: [] });
const swap = (timestamp, ShipID, ShipType) => ({ timestamp, event: 'ShipyardSwap', ShipType, ShipID, StoreOldShip: 'other', StoreShipID: 0, MarketID: 11 });
const STABLE = {
  28: { shipId: 28, type: 'type8', name: 'Fixture Ship 28', ident: 'FX-28', cargoCapacity: 384 },
  31: { shipId: 31, type: 'panthermkii', name: 'Fixture Ship 31', ident: 'FX-31', cargoCapacity: 1304 },
};
const PANTHER = { shipId: 31, type: 'panthermkii', name: 'Fixture Ship 31', ident: 'FX-31', cargoCapacity: 1304 };
const TYPE8 = { shipId: 28, type: 'type8', name: 'Fixture Ship 28', ident: 'FX-28', cargoCapacity: 384 };

describe('the ship being flown after a batch of journal events', () => {
  it('is the Loadout that follows a swap, with its hold', () => {
    // as the journal wrote it: the swap, the new ship's Loadout two seconds later, both in one batch
    expect(currentShipFromBatch([loadout('2026-11-14T02:49:22Z', 31, 'panthermkii', 1304)], [swap('2026-11-14T02:49:20Z', 31, 'panthermkii')])).toEqual(PANTHER);
    // within the same second
    expect(currentShipFromBatch([loadout('2026-11-14T02:27:27Z', 28, 'type8', 384)], [swap('2026-11-14T02:27:27Z', 28, 'type8')])).toEqual(TYPE8);
    // a Loadout with no swap at all (a login, an outfitting change)
    expect(currentShipFromBatch([loadout('2026-11-14T00:40:37Z', 31, 'panthermkii', 1304)], [])).toEqual(PANTHER);
  });

  it('a swap seen without its Loadout takes the hold from that ship\'s own record in the stable', () => {
    expect(currentShipFromBatch([], [swap('2026-11-14T01:19:27Z', 28, 'type8')], STABLE)).toEqual(TYPE8);
    // an earlier Loadout of the ship being left does not stand against it
    expect(currentShipFromBatch([loadout('2026-11-14T00:40:37Z', 31, 'panthermkii', 1304)], [swap('2026-11-14T01:19:27Z', 28, 'type8')], STABLE)).toEqual(TYPE8);
    // the hull type as the swap event spells it still finds the record
    expect(currentShipFromBatch([], [swap('2026-11-14T01:19:27Z', 28, 'Type8')], STABLE)).toMatchObject({ shipId: 28, cargoCapacity: 384 });
  });

  it('a swap to a ship the stable has no record of leaves the id and the hull, as before', () => {
    expect(currentShipFromBatch([], [swap('2026-11-14T01:19:27Z', 40, 'python')], STABLE)).toEqual({ shipId: 40, type: 'python' });
    expect(currentShipFromBatch([], [swap('2026-11-14T01:19:27Z', 28, 'type8')])).toEqual({ shipId: 28, type: 'type8' });
    // a record of another hull under that id is not this ship
    expect(currentShipFromBatch([], [swap('2026-11-14T01:19:27Z', 28, 'python')], STABLE)).toEqual({ shipId: 28, type: 'python' });
  });

  it('a later Loadout of another ship stands over an earlier swap', () => {
    // swapped to the Type-8, then a newly bought ship was boarded: its Loadout is the last word
    expect(currentShipFromBatch([loadout('2026-11-14T03:10:00Z', 40, 'python', 96)], [swap('2026-11-14T03:00:00Z', 28, 'type8')], STABLE))
      .toEqual({ shipId: 40, type: 'python', name: 'Fixture Ship 40', ident: 'FX-40', cargoCapacity: 96 });
  });

  it('says nothing when the batch has neither', () => {
    expect(currentShipFromBatch([], [])).toBe(null);
    expect(currentShipFromBatch(undefined, undefined)).toBe(null);
    expect(currentShipFromBatch([{ timestamp: '2026-11-14T00:00:00Z', event: 'Loadout' }], [{ timestamp: '2026-11-14T00:00:01Z', event: 'ShipyardSwap' }])).toBe(null);
  });
});

describe('the watcher writes it', () => {
  const batch = (loadoutEvents, shipyardSwapEvents) => ({ loadoutEvents, shipyardSwapEvents, storedShipsEvents: [], launchSrvEvents: [], launchFighterEvents: [], launchVesselEvents: [] });

  it('a swap and its Loadout in one batch leave the current ship with its hold', () => {
    const patch = {};
    processShipEvents(batch([loadout('2026-11-14T02:27:27Z', 28, 'type8', 384)], [swap('2026-11-14T02:27:26Z', 28, 'type8')]), { settings: { cargoCapacity: 1304, cargoCapacityManual: true }, shipInventory: STABLE, currentShip: PANTHER }, patch);
    expect(patch.currentShip).toEqual(TYPE8);
    expect(patch.settings).toBeUndefined();                       // the planning figure typed by hand is left alone
    expect(Object.keys(patch.shipInventory.__upsert)).toEqual(['28']);
  });

  it('a swap alone still leaves a whole record', () => {
    const patch = {};
    processShipEvents(batch([], [swap('2026-11-14T02:49:20Z', 31, 'panthermkii')]), { settings: {}, shipInventory: STABLE, currentShip: TYPE8 }, patch);
    expect(patch.currentShip).toEqual(PANTHER);
  });

  it('a batch with neither leaves the current ship alone', () => {
    const patch = {};
    processShipEvents(batch([], []), { settings: {}, shipInventory: STABLE, currentShip: TYPE8 }, patch);
    expect('currentShip' in patch).toBe(false);
  });
});
