/**
 * Server-side port of the extractor functions from src/services/journalReader.ts.
 *
 * All of these replace the browser's File System Access API path. Instead of
 * dirHandle / getFile() they take a journal directory as a string and use
 * Node fs. Output shapes MUST match the browser versions — the Zustand state
 * they feed is the same either way.
 *
 * The heavy browser versions call parseJournalLines once per file. We do the
 * same here via `parseJournalFile`. `scanAllJournalsParsed` is a memory-naive
 * accumulator that merges every file's events into one bundle; it's only
 * called by Sync All and on server startup, not on the hot watcher path.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseJournalLines } from './parser.js';
import {
  isFleetCarrier,
  isFleetCarrierCallsign,
  isEphemeralStation,
  isPermanentlyEphemeral,
  classifyFleetCarrier,
} from './util.js';
import {
  findCommodityByJournalName,
  findCommodityByDisplayName,
  bareCommoditySymbol,
} from './commodities.js';
import { listJournalFiles } from './paths.js';

// Station types known to have large pads. Used to infer pad availability when
// journal LandingPads data is missing.
export const LARGE_PAD_TYPES = new Set([
  'Coriolis', 'Orbis', 'Ocellus', 'StationDodec', 'Dodec', 'Bernal', 'AsteroidBase', // the journal writes Dodec (The Gatehouse, Cavallo Nero Corona) and Bernal for an Ocellus
  'CraterPort', 'PlanetaryPort', 'SurfaceStation',
  'FleetCarrier', 'MegaShip',
]);

export const PLANETARY_STATION_TYPES = new Set([
  'CraterOutpost', 'CraterPort', 'OnFootSettlement', 'SurfaceStation',
  'PlanetaryOutpost', 'PlanetaryPort', 'SurfaceOutpost',
  'PlanetaryConstructionDepot', 'SurfaceConstructionDepot',
]);

export function inferHasLargePads(stationType) {
  return LARGE_PAD_TYPES.has(stationType);
}

const STAR_TYPE_MAP = {
  O: 'O (Blue-White) Star', B: 'B (Blue-White) Star', A: 'A (Blue-White) Star',
  F: 'F (White) Star', G: 'G (White-Yellow) Star', K: 'K (Yellow-Orange) Star',
  M: 'M (Red dwarf) Star', L: 'L (Brown dwarf) Star', T: 'T (Brown dwarf) Star',
  Y: 'Y (Brown dwarf) Star',
  TTS: 'T Tauri Star', AeBe: 'Herbig Ae/Be Star',
  W: 'Wolf-Rayet Star', WN: 'Wolf-Rayet N Star', WNC: 'Wolf-Rayet NC Star',
  WC: 'Wolf-Rayet C Star', WO: 'Wolf-Rayet O Star',
  CS: 'CS Star', C: 'C Star', CN: 'CN Star', CJ: 'CJ Star', CH: 'CH Star',
  CHd: 'CHd Star', MS: 'MS-type Star', S: 'S-type Star',
  D: 'D (White Dwarf) Star', DA: 'DA (White Dwarf) Star', DAB: 'DAB (White Dwarf) Star',
  DAO: 'DAO (White Dwarf) Star', DAZ: 'DAZ (White Dwarf) Star', DAV: 'DAV (White Dwarf) Star',
  DB: 'DB (White Dwarf) Star', DBZ: 'DBZ (White Dwarf) Star', DBV: 'DBV (White Dwarf) Star',
  DO: 'DO (White Dwarf) Star', DOV: 'DOV (White Dwarf) Star', DQ: 'DQ (White Dwarf) Star',
  DC: 'DC (White Dwarf) Star', DCV: 'DCV (White Dwarf) Star', DX: 'DX (White Dwarf) Star',
  N: 'Neutron Star', H: 'Black Hole', SupermassiveBlackHole: 'Supermassive Black Hole',
  A_BlueWhiteSuperGiant: 'A (Blue-White super giant) Star',
  F_WhiteSuperGiant: 'F (White super giant) Star',
  M_RedSuperGiant: 'M (Red super giant) Star',
  M_RedGiant: 'M (Red giant) Star',
  K_OrangeGiant: 'K (Orange giant) Star',
  X: 'Exotic Star', RoguePlanet: 'Rogue Planet',
  Nebula: 'Nebula', StellarRemnantNebula: 'Stellar Remnant Nebula',
};
export function mapStarType(code) {
  return STAR_TYPE_MAP[code] || code;
}

// ===== Core file helpers =====

export function parseJournalFile(fullPath) {
  try {
    const text = fs.readFileSync(fullPath, 'utf-8');
    return parseJournalLines(text.split('\n'));
  } catch {
    return null;
  }
}

/**
 * parseJournalFile, skipping a file that never mentions `needle` (a system address as text): a
 * one-system refresh reads the journals that hold the system, not the whole folder.
 */
export function parseJournalFileContaining(fullPath, needle) {
  try {
    const text = fs.readFileSync(fullPath, 'utf-8');
    if (needle && !text.includes(needle)) return null;
    return parseJournalLines(text.split('\n'));
  } catch {
    return null;
  }
}

/**
 * Read every Journal.*.log in the directory and return a single parsed
 * result with events from all files concatenated.
 * Memory-heavy for huge collections — callers should treat this as a
 * Sync-All-only operation, not something to run on the hot watcher path.
 */
export function scanAllJournalsParsed(journalDir) {
  const files = listJournalFiles(journalDir);
  const combined = parseJournalLines([]); // seed with empty arrays of every key
  for (const jf of files) {
    const parsed = parseJournalFile(jf.fullPath);
    if (!parsed) continue;
    for (const key of Object.keys(combined)) {
      if (Array.isArray(parsed[key])) combined[key].push(...parsed[key]);
    }
  }
  return combined;
}

// ===== Companion file readers =====

function _readJsonSafely(filePath) {
  try {
    const text = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Read Market.json → normalized MarketSnapshot or null. */
export function readMarketJson(journalDir) {
  const data = _readJsonSafely(path.join(journalDir, 'Market.json'));
  if (!data || !Array.isArray(data.Items) || data.Items.length === 0) return null;
  const items = data.Items.filter((item) => item && item.Name).map((item) => ({
    name: item.Name,
    nameLocalised: item.Name_Localised,
    buyPrice: item.BuyPrice,
    sellPrice: item.SellPrice,
    meanPrice: item.MeanPrice, // the galactic average the in-game inventory shows
    stock: item.Stock,
    demand: item.Demand,
    category: item.Category_Localised || item.Category || '',
  }));
  return {
    marketId: data.MarketID,
    stationName: data.StationName,
    stationType: data.StationType || '',
    systemName: data.StarSystem,
    items,
    timestamp: data.timestamp,
  };
}

/** Read Cargo.json (Vessel=Ship) → ShipCargo or null. */
export function readShipCargo(journalDir) {
  const data = _readJsonSafely(path.join(journalDir, 'Cargo.json'));
  if (!data || data.Vessel !== 'Ship' || !Array.isArray(data.Inventory)) return null;
  return {
    timestamp: data.timestamp,
    items: data.Inventory.map((item) => {
      const known = findCommodityByJournalName(`$${String(item.Name || '').toLowerCase()}_name;`);
      return {
        commodityId: (known && known.id) || String(item.Name || '').toLowerCase(),
        name: item.Name_Localised || (known && known.name) || item.Name,
        count: item.Count,
      };
    }),
  };
}

/** Read NavRoute.json → {timestamp, route[]} or null. */
export function readNavRouteJson(journalDir) {
  const data = _readJsonSafely(path.join(journalDir, 'NavRoute.json'));
  if (!data || !Array.isArray(data.Route) || data.Route.length === 0) return null;
  return { timestamp: data.timestamp, route: data.Route };
}

/**
 * The rows of a stored market read, from Market.json's items (readMarketJson): everything the station sells (stock
 * and a buy price) or buys (demand and a sell price), with the galactic mean the game shows beside it. A commodity
 * the dictionary lacks keeps its row under the game's bare symbol — the id a construction depot and the cargo file
 * give it — never the raw "$..._name;" token.
 */
export function marketRowsFromRead(items) {
  const rows = [];
  for (const it of items || []) {
    if (!it) continue;
    const sells = it.stock > 0 && it.buyPrice > 0;
    const buys = it.demand > 0 && it.sellPrice > 0;
    if (!sells && !buys) continue;
    const def = findCommodityByDisplayName(it.nameLocalised || it.name)
      || findCommodityByDisplayName(it.name)
      || findCommodityByJournalName(`$${String(it.name || '').replace(/\s+/g, '').toLowerCase()}_name;`);
    const rawName = it.nameLocalised || it.name || 'unknown';
    rows.push({
      commodityId: (def && def.id) || bareCommoditySymbol(it.name || rawName),
      name: (def && def.name) || rawName,
      buyPrice: it.buyPrice,
      stock: it.stock,
      sellPrice: it.sellPrice,
      meanPrice: it.meanPrice,
      demand: it.demand,
      category: it.category || '',
    });
  }
  return rows;
}

/**
 * A stored market read, whole, from what Market.json says: the rows above, and the pad and surface flags its station
 * type implies. ONE builder for every path that saves a market read on a market change or a refresh (1.64.2). The
 * Fleet Carrier page's Refresh had a thinner one of its own — dictionary goods in stock only, no demand side, a blank
 * station type, no pad size — and replaced the watcher's full read of that station with it until the market was
 * opened again.
 */
export function marketSnapshotFromRead(market) {
  return {
    marketId: market.marketId,
    stationName: market.stationName,
    systemName: market.systemName,
    stationType: market.stationType || '',
    // From the station type Market.json names: written false for every live snapshot before 1.60.18, so a Dodec
    // wore the medium-pad badge on the needs table.
    isPlanetary: PLANETARY_STATION_TYPES.has(market.stationType || ''),
    hasLargePads: inferHasLargePads(market.stationType || ''),
    commodities: marketRowsFromRead(market.items),
    updatedAt: market.timestamp || new Date().toISOString(),
  };
}

/** Build a PersistedMarketSnapshot (every row Market.json lists + station meta from the latest Docked events). */
export function readMarketSnapshot(journalDir) {
  const market = readMarketJson(journalDir);
  if (!market || !market.items || market.items.length === 0) return null;

  const commodities = marketRowsFromRead(market.items);

  // Pull station metadata from the most recent matching Docked event across the last 3 journal files
  let stationType = '';
  let isPlanetary = false;
  let hasLargePads = false;
  const systemName = market.systemName || '';
  try {
    const files = listJournalFiles(journalDir);
    const recent = files.slice(-3);
    for (const jf of recent) {
      const parsed = parseJournalFile(jf.fullPath);
      if (!parsed) continue;
      for (const ev of parsed.dockedEvents) {
        if (ev.MarketID === market.marketId) {
          stationType = ev.StationType || '';
          isPlanetary = PLANETARY_STATION_TYPES.has(stationType);
          hasLargePads = ev.LandingPads
            ? (ev.LandingPads.Large || 0) > 0
            : inferHasLargePads(stationType);
        }
      }
    }
  } catch { /* best-effort */ }

  if (!hasLargePads && stationType) {
    hasLargePads = inferHasLargePads(stationType);
  }

  return {
    marketId: market.marketId,
    stationName: market.stationName,
    systemName,
    stationType,
    isPlanetary,
    hasLargePads,
    commodities,
    updatedAt: market.timestamp || new Date().toISOString(),
  };
}

// ===== Depot / station-info helpers =====

/** Convert a ColonisationConstructionDepot ResourcesRequired entry → ProjectCommodity. */
export function resourceToCommodity(r) {
  // The construction depot names some goods by a different internal symbol than
  // the commodity market (e.g. Land Enrichment Systems = $terrainenrichmentsystems_name;
  // in the depot vs landenrichmentsystems in the market). The journal-name lookup
  // misses those, so fall back to the localised display name — which resolves to
  // the canonical market ID and lets carrier/ship stock match the project need.
  const known = findCommodityByJournalName(r.Name) || findCommodityByDisplayName(r.Name_Localised);
  const rawName = r.Name || 'unknown';
  // Slug for unknown commodities: strip `$` prefix and `_name;` suffix (was previously
  // a broken character class that removed every n/a/m/e letter from the id).
  const fallbackId = bareCommoditySymbol(rawName);
  const fallbackName = rawName.replace(/^\$/, '').replace(/_name;?$/i, '').replace(/_/g, ' ');
  return {
    commodityId: (known && known.id) || fallbackId,
    name: r.Name_Localised || fallbackName,
    requiredQuantity: r.RequiredAmount,
    providedQuantity: r.ProvidedAmount,
  };
}

/** Build a marketId → {systemName, stationName, stationType, timestamp} map from Docked + Location events. */
function buildStationInfoMap(dockedEvents, locationEvents) {
  const map = new Map();
  for (const ev of locationEvents) {
    if (ev.MarketID && ev.Docked && ev.StationName) {
      const existing = map.get(ev.MarketID);
      if (!existing || ev.timestamp > existing.timestamp) {
        map.set(ev.MarketID, {
          systemName: ev.StarSystem,
          systemAddress: ev.SystemAddress,
          stationName: ev.StationName,
          stationType: ev.StationType || '',
          timestamp: ev.timestamp,
        });
      }
    }
  }
  for (const ev of dockedEvents) {
    const existing = map.get(ev.MarketID);
    if (!existing || ev.timestamp > existing.timestamp) {
      map.set(ev.MarketID, {
        systemName: ev.StarSystem,
        systemAddress: ev.SystemAddress,
        stationName: ev.StationName,
        stationType: ev.StationType,
        timestamp: ev.timestamp,
      });
    }
  }
  return map;
}

/**
 * Scan all journal files for ColonisationConstructionDepot events.
 * Returns one DiscoveredDepot per MarketID (the latest snapshot), enriched
 * with system/station metadata from Docked/Location events.
 */
export function scanJournalFiles(journalDir) {
  const files = listJournalFiles(journalDir);
  const allDepot = [];
  const allDocked = [];
  const allLocation = [];
  for (const jf of files) {
    const parsed = parseJournalFile(jf.fullPath);
    if (!parsed) continue;
    allDepot.push(...parsed.depotEvents);
    allDocked.push(...parsed.dockedEvents);
    allLocation.push(...parsed.locationEvents);
  }
  const stationMap = buildStationInfoMap(allDocked, allLocation);
  const latestByMarketId = new Map();
  for (const depot of allDepot) {
    const existing = latestByMarketId.get(depot.MarketID);
    if (!existing || depot.timestamp > existing.timestamp) {
      latestByMarketId.set(depot.MarketID, depot);
    }
  }
  return Array.from(latestByMarketId.values()).map((depot) => {
    const info = stationMap.get(depot.MarketID);
    return {
      marketId: depot.MarketID,
      timestamp: depot.timestamp,
      constructionProgress: depot.ConstructionProgress,
      isComplete: depot.ConstructionComplete,
      isFailed: depot.ConstructionFailed,
      commodities: (depot.ResourcesRequired || []).map(resourceToCommodity),
      systemName: info && info.systemName,
      systemAddress: info && info.systemAddress,
      stationName: info && info.stationName,
      stationType: info && info.stationType,
    };
  });
}

// ===== Position + Ship (startup backfill) =====

/**
 * Walk journals newest→oldest, return the latest FSDJump / Location /
 * CarrierJump position event. Used for startup backfill so connected
 * clients see the right system on reconnect, and for the System View
 * "Check journal" button.
 */
export function fetchLatestPositionFromJournal(journalDir) {
  const files = listJournalFiles(journalDir);
  if (files.length === 0) return null;
  for (let i = files.length - 1; i >= 0; i--) {
    const parsed = parseJournalFile(files[i].fullPath);
    if (!parsed) continue;
    const candidates = [];
    for (const ev of parsed.fsdJumpEvents) {
      candidates.push({
        ts: ev.timestamp,
        systemName: ev.StarSystem,
        systemAddress: ev.SystemAddress,
        coords: ev.StarPos ? { x: ev.StarPos[0], y: ev.StarPos[1], z: ev.StarPos[2] } : null,
      });
    }
    for (const ev of parsed.locationEvents) {
      if (!ev.StarSystem || !ev.SystemAddress) continue;
      candidates.push({
        ts: ev.timestamp,
        systemName: ev.StarSystem,
        systemAddress: ev.SystemAddress,
        coords: ev.StarPos ? { x: ev.StarPos[0], y: ev.StarPos[1], z: ev.StarPos[2] } : null,
      });
    }
    for (const ev of parsed.carrierJumpEvents) {
      if (!ev.StarSystem || !ev.SystemAddress) continue;
      candidates.push({
        ts: ev.timestamp,
        systemName: ev.StarSystem,
        systemAddress: ev.SystemAddress,
        coords: null,
      });
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.ts.localeCompare(a.ts));
      const latest = candidates[0];
      return {
        systemName: latest.systemName,
        systemAddress: latest.systemAddress,
        coordinates: latest.coords,
      };
    }
  }
  return null;
}

/**
 * One FSS signal row per system + signal name + type, carrying the latest sighting; isStation stays true once any
 * sighting said so. Every sighting since 2018 was kept before (107,627 rows, 16 MB of the state every browser
 * fetched on every change) when the pages only ask which station signals a system has (1.60.36).
 */
export function dedupeFssSignals(list) {
  const byKey = new Map();
  for (const s of Array.isArray(list) ? list : []) {
    if (!s || s.systemAddress == null || !s.signalName) continue;
    const key = `${s.systemAddress}|${String(s.signalName).toLowerCase()}|${s.signalType || ''}`;
    const cur = byKey.get(key);
    if (!cur) { byKey.set(key, { ...s }); continue; }
    if (String(s.timestamp || '') > String(cur.timestamp || '')) { cur.timestamp = s.timestamp; cur.signalName = s.signalName; }
    if (s.isStation) cur.isStation = true;
  }
  return Array.from(byKey.values());
}

/** Latest Loadout event's cargo capacity + ship name. Walks newest-first; stops at first file with a Loadout. */
export function extractLatestCargoCapacity(journalDir) {
  const files = listJournalFiles(journalDir);
  for (let i = files.length - 1; i >= 0; i--) {
    const parsed = parseJournalFile(files[i].fullPath);
    if (!parsed) continue;
    let latest = null;
    for (const ev of parsed.loadoutEvents) {
      if (ev.CargoCapacity != null && (!latest || ev.timestamp > latest.timestamp)) {
        latest = {
          cargoCapacity: ev.CargoCapacity,
          shipName: ev.ShipName || ev.Ship || 'Unknown',
          timestamp: ev.timestamp,
        };
      }
    }
    if (latest) return latest;
  }
  return null;
}

// ===== Knowledge base =====

/**
 * Build a knowledge-base result (systems / stations / FC map / body visits /
 * FSS signals / systemAddress map / claimed systems) from already-parsed events.
 * Direct port of extractKnowledgeBaseFromEvents.
 *
 * `settings` must supply { myFleetCarrier, myFleetCarrierMarketId, squadronCarrierCallsigns }.
 */
export function extractKnowledgeBaseFromEvents(parsed, settings) {
  const systemsMap = new Map(); // key: lowercase name
  const stationsMap = new Map(); // key: marketId
  const addressMap = {}; // systemAddress -> systemName
  const fssSignals = [];
  const fcMap = new Map(); // callsign -> info

  const fsdJumpEvents = parsed.fsdJumpEvents || [];
  const locationEvents = parsed.locationEvents || [];
  const dockedEvents = parsed.dockedEvents || [];
  const fssSignalEvents = parsed.fssSignalEvents || [];
  const supercruiseEntryEvents = parsed.supercruiseEntryEvents || [];
  const systemClaimEvents = parsed.systemClaimEvents || [];
  const touchdownEvents = parsed.touchdownEvents || [];
  const approachBodyEvents = parsed.approachBodyEvents || [];
  const scanOrganicEvents = parsed.scanOrganicEvents || [];

  // Visit counts
  const systemVisitCounts = new Map();
  for (const ev of fsdJumpEvents) {
    const key = ev.StarSystem.toLowerCase();
    systemVisitCounts.set(key, (systemVisitCounts.get(key) || 0) + 1);
  }
  const stationVisitCounts = new Map();
  for (const ev of dockedEvents) {
    stationVisitCounts.set(ev.MarketID, (stationVisitCounts.get(ev.MarketID) || 0) + 1);
  }

  const _sCallsigns = Array.isArray(settings && settings.squadronCarrierCallsigns)
    ? settings.squadronCarrierCallsigns : [];
  const _myCallsign = (settings && settings.myFleetCarrier) || '';
  const _myFcMid = (settings && settings.myFleetCarrierMarketId) || null;

  // FSDJump → system info + coords
  for (const ev of fsdJumpEvents) {
    const key = ev.StarSystem.toLowerCase();
    addressMap[ev.SystemAddress] = ev.StarSystem;
    const existing = systemsMap.get(key);
    if (!existing || ev.timestamp > existing.lastSeen) {
      systemsMap.set(key, {
        systemName: ev.StarSystem,
        systemAddress: ev.SystemAddress,
        population: ev.Population != null ? ev.Population : (existing ? existing.population : 0),
        economy: ev.SystemEconomy_Localised || ev.SystemEconomy || (existing && existing.economy) || 'Unknown',
        economyLocalised: ev.SystemEconomy_Localised || ev.SystemEconomy || (existing && existing.economyLocalised) || 'Unknown',
        secondEconomy: ev.SystemSecondEconomy_Localised || ev.SystemSecondEconomy || (existing && existing.secondEconomy),
        secondEconomyLocalised: ev.SystemSecondEconomy_Localised || ev.SystemSecondEconomy || (existing && existing.secondEconomyLocalised),
        coordinates: ev.StarPos ? { x: ev.StarPos[0], y: ev.StarPos[1], z: ev.StarPos[2] } : (existing && existing.coordinates),
        visitCount: systemVisitCounts.get(key),
        lastSeen: ev.timestamp,
      });
    }
  }

  // Location → may include station metadata if Docked
  for (const ev of locationEvents) {
    const key = ev.StarSystem.toLowerCase();
    addressMap[ev.SystemAddress] = ev.StarSystem;
    const existing = systemsMap.get(key);
    if (!existing || ev.timestamp > existing.lastSeen) {
      systemsMap.set(key, {
        systemName: ev.StarSystem,
        systemAddress: ev.SystemAddress,
        population: ev.Population != null ? ev.Population : (existing ? existing.population : 0),
        economy: ev.SystemEconomy_Localised || ev.SystemEconomy || (existing && existing.economy) || 'Unknown',
        economyLocalised: ev.SystemEconomy_Localised || ev.SystemEconomy || (existing && existing.economyLocalised) || 'Unknown',
        secondEconomy: ev.SystemSecondEconomy_Localised || ev.SystemSecondEconomy || (existing && existing.secondEconomy),
        secondEconomyLocalised: ev.SystemSecondEconomy_Localised || ev.SystemSecondEconomy || (existing && existing.secondEconomyLocalised),
        coordinates: ev.StarPos ? { x: ev.StarPos[0], y: ev.StarPos[1], z: ev.StarPos[2] } : (existing && existing.coordinates),
        visitCount: (existing && existing.visitCount) != null ? existing.visitCount : systemVisitCounts.get(key),
        lastSeen: ev.timestamp,
      });
    }
    if (ev.Docked && ev.MarketID && ev.StationName && ev.StationType) {
      const economies = (ev.StationEconomies || []).map((e) => ({
        name: e.Name,
        nameLocalised: e.Name_Localised || e.Name,
        proportion: e.Proportion,
      }));
      const existingSt = stationsMap.get(ev.MarketID);
      if (!existingSt || ev.timestamp > existingSt.lastSeen) {
        stationsMap.set(ev.MarketID, {
          stationName: ev.StationName,
          stationType: ev.StationType,
          marketId: ev.MarketID,
          systemName: ev.StarSystem,
          systemAddress: ev.SystemAddress,
          body: ev.Body,
          bodyType: ev.BodyType,
          distFromStarLS: ev.DistFromStarLS != null ? ev.DistFromStarLS : null,
          landingPads: ev.LandingPads
            ? { small: ev.LandingPads.Small, medium: ev.LandingPads.Medium, large: ev.LandingPads.Large }
            : null,
          economies,
          services: ev.StationServices || [],
          faction: ev.StationFaction && ev.StationFaction.Name,
          visitCount: (existingSt && existingSt.visitCount) != null ? existingSt.visitCount : stationVisitCounts.get(ev.MarketID),
          lastSeen: ev.timestamp,
        });
      }
      if (isFleetCarrier(ev.StationType, ev.MarketID) && isFleetCarrierCallsign(ev.StationName)) {
        const ownership = classifyFleetCarrier(ev.StationName, ev.MarketID, _myCallsign, _myFcMid, _sCallsigns);
        fcMap.set(ev.StationName, { callsign: ev.StationName, marketId: ev.MarketID, ownership });
      }
    }
  }

  // Docked → station metadata
  for (const ev of dockedEvents) {
    addressMap[ev.SystemAddress] = ev.StarSystem;
    const economies = (ev.StationEconomies || []).map((e) => ({
      name: e.Name,
      nameLocalised: e.Name_Localised || e.Name,
      proportion: e.Proportion,
    }));
    const existingSt = stationsMap.get(ev.MarketID);
    if (!existingSt || ev.timestamp > existingSt.lastSeen) {
      stationsMap.set(ev.MarketID, {
        stationName: ev.StationName,
        stationType: ev.StationType,
        marketId: ev.MarketID,
        systemName: ev.StarSystem,
        systemAddress: ev.SystemAddress,
        body: ev.Body,
        bodyType: ev.BodyType,
        distFromStarLS: ev.DistFromStarLS != null ? ev.DistFromStarLS : null,
        landingPads: ev.LandingPads
          ? { small: ev.LandingPads.Small, medium: ev.LandingPads.Medium, large: ev.LandingPads.Large }
          : null,
        economies,
        services: ev.StationServices || [],
        faction: ev.StationFaction && ev.StationFaction.Name,
        visitCount: stationVisitCounts.get(ev.MarketID),
        lastSeen: ev.timestamp,
      });
    }
    if (isFleetCarrier(ev.StationType, ev.MarketID) && isFleetCarrierCallsign(ev.StationName)) {
      const ownership = classifyFleetCarrier(ev.StationName, ev.MarketID, _myCallsign, _myFcMid, _sCallsigns);
      fcMap.set(ev.StationName, { callsign: ev.StationName, marketId: ev.MarketID, ownership });
    }
  }

  // SupercruiseEntry → address map only
  for (const ev of supercruiseEntryEvents) {
    addressMap[ev.SystemAddress] = ev.StarSystem;
  }

  // FSSSignalDiscovered — collapsed to one row per system + signal below (dedupeFssSignals, 1.60.36)
  for (const ev of fssSignalEvents) {
    fssSignals.push({
      signalName: ev.SignalName_Localised || ev.SignalName,
      signalType: ev.SignalType || '',
      isStation: ev.IsStation != null ? ev.IsStation : false,
      systemAddress: ev.SystemAddress,
      timestamp: ev.timestamp,
    });
  }

  // BodyID → name resolution. ScanOrganic carries only a numeric Body (= BodyID),
  // and pre-2019 Touchdowns carry no body at all; ApproachBody and Scan both pair
  // the id with the name, so they seed the lookup for everyone else.
  const bodyNameById = new Map(); // "systemAddress|bodyId" -> { name, systemName }
  for (const ev of approachBodyEvents) {
    if (ev.SystemAddress == null || ev.BodyID == null || !ev.Body) continue;
    bodyNameById.set(`${ev.SystemAddress}|${ev.BodyID}`, { name: ev.Body, systemName: ev.StarSystem });
  }
  for (const ev of (parsed.scanEvents || [])) {
    if (ev.SystemAddress == null || ev.BodyID == null || !ev.BodyName) continue;
    const k = `${ev.SystemAddress}|${ev.BodyID}`;
    if (!bodyNameById.has(k)) bodyNameById.set(k, { name: ev.BodyName, systemName: ev.StarSystem });
  }

  // Pre-2019 Touchdowns predate the Body/StarSystem/SystemAddress fields — they carry
  // only a timestamp and lat/lon, so they all collapsed into one "undefined|undefined"
  // ledger entry. Attribute each to the most recent ApproachBody before it.
  const approachesByTime = approachBodyEvents
    .filter((e) => e.Body && e.timestamp)
    .sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
  const attributeOrphan = (ts) => {
    let hit = null;
    for (const a of approachesByTime) {
      if (a.timestamp > ts) break;
      hit = a;
    }
    return hit;
  };

  // Touchdown → body visits
  const bodyVisitsMap = new Map();
  let orphanLandings = 0;
  for (const ev of touchdownEvents) {
    if (ev.PlayerControlled === false) continue;
    let body = ev.Body;
    let systemName = ev.StarSystem;
    let systemAddress = ev.SystemAddress;
    if (!body) {
      const src = attributeOrphan(ev.timestamp);
      if (src) {
        body = src.Body;
        systemName = src.StarSystem;
        systemAddress = src.SystemAddress;
      } else {
        orphanLandings++;
        continue; // unattributable — drop rather than pollute the ledger with a null key
      }
    }
    const k = `${systemAddress}|${body}`;
    const existing = bodyVisitsMap.get(k);
    if (existing) {
      existing.landingCount += 1;
      if (ev.timestamp > existing.lastLanded) {
        existing.lastLanded = ev.timestamp;
        existing.lastCoords = { lat: ev.Latitude, lon: ev.Longitude };
      }
    } else {
      bodyVisitsMap.set(k, {
        bodyName: body,
        systemName,
        systemAddress,
        landingCount: 1,
        lastLanded: ev.timestamp,
        lastCoords: { lat: ev.Latitude, lon: ev.Longitude },
      });
    }
  }
  if (orphanLandings > 0) {
    console.log(`[Journal] ${orphanLandings} legacy landing(s) had no body context — not attributed.`);
  }

  // ScanOrganic → per-body exobiology ledger (brain trees et al.). Three events per
  // organism (Log → Sample → Analyse); the ANALYSE stage is the completed scan, so
  // species are counted as "collected" only at that stage.
  const organicMap = new Map(); // "systemAddress|bodyId" -> record
  for (const ev of scanOrganicEvents) {
    if (ev.SystemAddress == null || ev.Body == null) continue;
    const k = `${ev.SystemAddress}|${ev.Body}`;
    const named = bodyNameById.get(k);
    let rec = organicMap.get(k);
    if (!rec) {
      rec = {
        systemAddress: ev.SystemAddress,
        bodyId: ev.Body,
        bodyName: named ? named.name : null,
        systemName: named ? named.systemName : null,
        genera: [],
        species: [],
        analysedSpecies: [],
        scanCount: 0,
        lastScan: ev.timestamp,
      };
      organicMap.set(k, rec);
    }
    if (!rec.bodyName && named) { rec.bodyName = named.name; rec.systemName = named.systemName; }
    rec.scanCount++;
    if (ev.timestamp > rec.lastScan) rec.lastScan = ev.timestamp;
    const genus = ev.Genus_Localised || ev.Genus;
    const species = ev.Species_Localised || ev.Species;
    if (genus && !rec.genera.includes(genus)) rec.genera.push(genus);
    if (species && !rec.species.includes(species)) rec.species.push(species);
    if (ev.ScanType === 'Analyse' && species && !rec.analysedSpecies.includes(species)) {
      rec.analysedSpecies.push(species);
    }
  }

  return {
    systems: Array.from(systemsMap.values()),
    stations: Array.from(stationsMap.values()),
    systemAddressMap: addressMap,
    fssSignals: dedupeFssSignals(fssSignals),
    fleetCarriers: Array.from(fcMap.values()),
    claimedSystems: Array.from(new Set(systemClaimEvents.map((e) => e.StarSystem))),
    bodyVisits: Array.from(bodyVisitsMap.values()),
    organicScans: Array.from(organicMap.values()),
  };
}

export function extractKnowledgeBase(journalDir, settings) {
  const parsed = scanAllJournalsParsed(journalDir);
  return extractKnowledgeBaseFromEvents(parsed, settings || {});
}

// ===== Dock history (dossier backfill) =====

export function extractDockHistory(journalDir) {
  const out = new Map();
  const files = listJournalFiles(journalDir);
  for (const jf of files) {
    const parsed = parseJournalFile(jf.fullPath);
    if (!parsed) continue;
    for (const ev of parsed.dockedEvents) {
      if (!ev.MarketID) continue;
      // Count by MarketID across the station's full lifecycle — only skip
      // truly permanent ephemerals (Fleet Carriers, Trailblazer NPCs).
      // Construction Site / Colonisation Ship docks ARE counted because the
      // MarketID becomes a real station later (Frontier reuses the MID).
      if (isPermanentlyEphemeral(ev.StationName, ev.StationType, ev.MarketID)) continue;
      const faction = ev.StationFaction && ev.StationFaction.Name;
      const state = ev.StationFaction && ev.StationFaction.FactionState;
      const existing = out.get(ev.MarketID);
      const isPlaceholder = typeof ev.StationName === 'string'
        && /\$EXT_PANEL_ColonisationShip|Construction Site/i.test(ev.StationName);
      if (!existing) {
        out.set(ev.MarketID, {
          marketId: ev.MarketID,
          // Seed with whatever name we have; later non-placeholder docks overwrite it
          stationName: ev.StationName,
          systemName: ev.StarSystem,
          systemAddress: ev.SystemAddress,
          firstDocked: ev.timestamp,
          lastDocked: ev.timestamp,
          dockedCount: 1,
          currentFaction: faction != null ? faction : null,
          currentFactionState: state != null ? state : null,
          factionHistory: [],
          stateHistory: [],
          nameHistory: [],
        });
        continue;
      }
      existing.dockedCount += 1;
      if (ev.timestamp > existing.lastDocked) {
        existing.lastDocked = ev.timestamp;
        // Only update stationName with non-placeholder names — once "Ma Gateway"
        // is known we don't want a later re-read of an old Construction Site
        // dock to revert the label.
        if (ev.StationName && !isPlaceholder) {
          // The market id is the station's identity; the name is just what it is called today.
          // Keep the ones it has shed so an old record naming it never becomes a second station:
          // Sassoon Vision → Rao Refinery → Kalian Port is one id, and only the last name is real.
          if (existing.stationName && existing.stationName !== ev.StationName
            && !existing.nameHistory.some((h) => h.name === existing.stationName)) {
            existing.nameHistory.push({ name: existing.stationName, changedAt: ev.timestamp });
            if (existing.nameHistory.length > 10) existing.nameHistory.shift();
          }
          existing.stationName = ev.StationName;
        }
      }
      if (ev.timestamp < existing.firstDocked) existing.firstDocked = ev.timestamp;
      if (faction && existing.currentFaction && faction !== existing.currentFaction) {
        existing.factionHistory.push({ name: existing.currentFaction, changedAt: ev.timestamp });
        if (existing.factionHistory.length > 5) existing.factionHistory.shift();
      }
      if (faction) existing.currentFaction = faction;
      if (state && existing.currentFactionState && state !== existing.currentFactionState) {
        existing.stateHistory.push({ state, changedAt: ev.timestamp });
        if (existing.stateHistory.length > 10) existing.stateHistory.shift();
      }
      if (state) existing.currentFactionState = state;
    }
  }
  return out;
}

// ===== Squadron + ship usage (journal scan) =====

const SHIP_NAMES = {
  adder: 'Adder', anaconda: 'Anaconda', asp: 'Asp Explorer', asp_scout: 'Asp Scout', belugaliner: 'Beluga Liner',
  cobramkiii: 'Cobra Mk III', cobramkiv: 'Cobra Mk IV', cobramkv: 'Cobra Mk V', cutter: 'Imperial Cutter',
  diamondback: 'Diamondback Scout', diamondbackxl: 'Diamondback Explorer', dolphin: 'Dolphin', eagle: 'Eagle',
  empire_courier: 'Imperial Courier', empire_eagle: 'Imperial Eagle', empire_trader: 'Imperial Clipper',
  federation_corvette: 'Federal Corvette', federation_dropship: 'Federal Dropship',
  federation_dropship_mkii: 'Federal Assault Ship', federation_gunship: 'Federal Gunship', ferdelance: 'Fer-de-Lance',
  hauler: 'Hauler', independant_trader: 'Keelback', krait_mkii: 'Krait Mk II', krait_light: 'Krait Phantom',
  mamba: 'Mamba', mandalay: 'Mandalay', orca: 'Orca', panthermkii: 'Panther Clipper Mk II', python: 'Python',
  python_nx: 'Python Mk II', sidewinder: 'Sidewinder', type6: 'Type-6 Transporter', type7: 'Type-7 Transporter',
  type8: 'Type-8 Transporter', type9: 'Type-9 Heavy', type9_military: 'Type-10 Defender', typex: 'Alliance Chieftain',
  typex_2: 'Alliance Crusader', typex_3: 'Alliance Challenger', viper: 'Viper Mk III', viper_mkiv: 'Viper Mk IV', vulture: 'Vulture',
  // 2025–2026 hulls, named exactly as the commander's own journal localises them (Ship_Localised).
  corsair: 'Corsair', explorer_nx: 'Caspian Explorer', lakonminer: 'Type-11 Prospector',
  smallcombat01_nx: 'Kestrel Mk II', mediumtransport01: 'Lynx Highliner',
  // Copperhead (update 4.5, Dec 2026): internal symbol MediumSmuggler01 per EDCD's FDevIDs shipyard.csv (id 129051870).
  // Lower-cased here as the journal writes ship types; not yet seen in one of the commander's own journals.
  mediumsmuggler01: 'Copperhead',
};
export const friendlyShip = (t) => SHIP_NAMES[t] || t;

// Landing-pad size per hull — what decides whether a signal's approach is a problem in THIS ship.
// Only hulls whose pad size is settled are listed; anything else returns null and the surface-mining
// page asks the commander once and remembers. Kestrel Mk II and Lynx Highliner take their size from
// Frontier's own internal ids ("smallcombat01", "mediumtransport01"); the Caspian Explorer and the
// Type-11 Prospector are deliberately absent — no verified data, so no guess.
const SHIP_PAD_SIZES = {
  // small
  sidewinder: 'S', eagle: 'S', empire_eagle: 'S', hauler: 'S', adder: 'S', viper: 'S', viper_mkiv: 'S',
  cobramkiii: 'S', cobramkiv: 'S', cobramkv: 'S', diamondback: 'S', diamondbackxl: 'S',
  empire_courier: 'S', vulture: 'S', dolphin: 'S', smallcombat01_nx: 'S',
  // medium
  type6: 'M', asp: 'M', asp_scout: 'M', independant_trader: 'M', federation_dropship: 'M',
  federation_dropship_mkii: 'M', federation_gunship: 'M', krait_mkii: 'M', krait_light: 'M',
  python: 'M', python_nx: 'M', ferdelance: 'M', mamba: 'M', typex: 'M', typex_2: 'M', typex_3: 'M',
  mandalay: 'M', corsair: 'M', type8: 'M', mediumtransport01: 'M',
  mediumsmuggler01: 'M', // Copperhead: a medium ship (Frontier's 4.5 notes), symbol per EDCD FDevIDs
  // large
  type7: 'L', type9: 'L', type9_military: 'L', anaconda: 'L', federation_corvette: 'L', cutter: 'L',
  orca: 'L', belugaliner: 'L', empire_trader: 'L', panthermkii: 'L',
};
export const padSizeFor = (t) => SHIP_PAD_SIZES[String(t || '').toLowerCase()] || null;
/** The pad a hull needs as Ardent counts them (1 small, 2 medium, 3 large). An unlisted hull needs large. */
export const padNeedFor = (t) => { const s = padSizeFor(t); return s === 'S' ? 1 : s === 'M' ? 2 : 3; };

// SINGLE SOURCE OF TRUTH for the co-pilot's seat situation — TWO DISTINCT attributes, do not conflate:
//   - SINGLE_SEAT (crew=1, verified from coriolis-data + INARA; see memory reference_ship_crew_seats):
//     no co-pilot seat → the persona flies from the CARGO HOLD by remote ("stuck in the hold"). This
//     INCLUDES the LARGE Type-6/7/8 haulers — roomy, but he is not up front. Crew count ≠ ship size.
//   - SMALL_COCKPIT: a physically cramped flight deck → a big frame folded in ("cramped"). Small-pad
//     ships, INCLUDING crew-2 ones (Adder/Cobra/Vulture) that are NOT single-seat.
// A small single-seater (Eagle/Sidewinder) is BOTH; the Type-8 is single-seat but NOT cramped; a
// Cobra/Vulture is cramped but NOT single-seat. The K2 grumble branches on these — one path, two
// sub-variants. (Kestrel Mk II is crew-1 but has no known journal symbol yet — add once confirmed.)
// The Copperhead (mediumsmuggler01) is in neither: three seats per a third-party first look, so not single-seat, and
// whether its flight deck is cramped is not known.
const SINGLE_SEAT_SHIPS = new Set([
  'sidewinder', 'eagle', 'empire_eagle', 'hauler', 'viper', 'viper_mkiv',
  'diamondback', 'diamondbackxl', 'type6', 'type7', 'type8', 'dolphin', 'empire_courier',
]);
const SMALL_COCKPIT_SHIPS = new Set([
  'sidewinder', 'eagle', 'empire_eagle', 'hauler', 'adder', 'viper', 'viper_mkiv',
  'cobramkiii', 'cobramkiv', 'cobramkv', 'diamondback', 'diamondbackxl',
  'empire_courier', 'vulture', 'dolphin', 'mandalay',
]);
export const isSingleSeatShip = (t) => SINGLE_SEAT_SHIPS.has(String(t || '').toLowerCase());
export const isCrampedShip = (t) => SMALL_COCKPIT_SHIPS.has(String(t || '').toLowerCase());

// Ship ROLE — what a hull is BUILT FOR. Feeds persona affinities (Wash loves nimble ships, TARS
// values explorers, K2 respects combat capability). Unknown hulls return null (fail-safe).
const SHIP_ROLES = {
  eagle: 'combat', empire_eagle: 'combat', viper: 'combat', viper_mkiv: 'combat',
  vulture: 'combat', ferdelance: 'combat', mamba: 'combat', krait_mkii: 'combat',
  federation_dropship: 'combat', federation_dropship_mkii: 'combat', federation_gunship: 'combat',
  federation_corvette: 'combat', typex: 'combat', typex_2: 'combat', typex_3: 'combat',
  type9_military: 'combat',
  hauler: 'hauler', type6: 'hauler', type7: 'hauler', type8: 'hauler',
  type9: 'hauler', independant_trader: 'hauler', panthermkii: 'hauler',
  diamondback: 'explorer', diamondbackxl: 'explorer', asp: 'explorer', asp_scout: 'explorer',
  dolphin: 'explorer', mandalay: 'explorer', krait_light: 'explorer',
  orca: 'passenger', belugaliner: 'passenger',
  sidewinder: 'multi', adder: 'multi', cobramkiii: 'multi', cobramkiv: 'multi', cobramkv: 'multi',
  python: 'multi', python_nx: 'multi', anaconda: 'multi',
  empire_trader: 'multi', empire_courier: 'multi', cutter: 'multi',
  // The Copperhead (mediumsmuggler01) is a smuggling ship, a role this table has no name for: left out, so null.
};
export const shipRole = (t) => SHIP_ROLES[String(t || '').toLowerCase()] || null;

/**
 * Walk every journal and derive (a) the latest squadron name/rank from
 * SquadronStartup, and (b) per-ship playtime/sessions from LoadGame/ShipyardSwap
 * (segments split at swaps, summed within each session — case-normalised, since
 * LoadGame.Ship and ShipyardSwap.ShipType differ in case). Persisted as
 * `journalScan` by Sync-All — data the single Statistics event doesn't carry.
 */
export function extractSquadronAndShips(journalDir) {
  const files = listJournalFiles(journalDir);
  let squadron = null;
  const shipTime = {}, shipSessions = {}, shipNames = {};
  const tms = (x) => { const t = Date.parse(x); return Number.isFinite(t) ? t : 0; };
  const norm = (t) => String(t || '').toLowerCase();
  for (const jf of files) {
    let text;
    try { text = fs.readFileSync(jf.fullPath, 'utf-8'); } catch { continue; }
    let firstTs = null, lastTs = null, loadShip = null, loadName = null;
    const swaps = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      const ti = line.indexOf('"timestamp":"');
      if (ti >= 0) { const t = tms(line.slice(ti + 13, line.indexOf('"', ti + 13))); if (t) { if (!firstTs) firstTs = t; lastTs = t; } }
      if (line.indexOf('"event":"SquadronStartup"') >= 0) {
        try { const e = JSON.parse(line); if (e.SquadronName) squadron = { name: e.SquadronName, rank: e.CurrentRank != null ? e.CurrentRank : null, at: e.timestamp }; } catch { /* skip */ }
      } else if (line.indexOf('"event":"LoadGame"') >= 0 && line.indexOf('"Ship"') >= 0) {
        // `mev_rhino` (SRV Rhino, 2026-09-02) matches none of buggy/srv/fighter/test, so without
        // it a login inside the Rhino recorded the SRV as that session's SHIP. Same defect the
        // SRV_NAMES map in copilotAway.js guards; this path uses a regex instead of that set.
        try { const e = JSON.parse(line); const sp = norm(e.Ship); if (sp && !/buggy|srv|fighter|test|mev_|rhino/i.test(sp) && !loadShip) { loadShip = sp; loadName = e.ShipName; } } catch { /* skip */ }
      } else if (line.indexOf('"event":"ShipyardSwap"') >= 0) {
        try { const e = JSON.parse(line); if (e.ShipType) swaps.push({ ts: tms(e.timestamp), ship: norm(e.ShipType) }); } catch { /* skip */ }
      }
    }
    if (!firstTs || !lastTs || !loadShip) continue;
    const segs = [{ ts: firstTs, ship: loadShip }];
    for (const sw of swaps.sort((a, b) => a.ts - b.ts)) if (sw.ts >= firstTs && sw.ts <= lastTs) segs.push(sw);
    for (let i = 0; i < segs.length; i++) {
      const end = i + 1 < segs.length ? segs[i + 1].ts : lastTs;
      shipTime[segs[i].ship] = (shipTime[segs[i].ship] || 0) + Math.max(0, end - segs[i].ts);
    }
    shipSessions[loadShip] = (shipSessions[loadShip] || 0) + 1;
    if (loadName) { (shipNames[loadShip] = shipNames[loadShip] || new Set()).add(loadName); }
  }
  const ships = {};
  for (const ship of Object.keys(shipTime)) {
    ships[ship] = { hours: Math.round(shipTime[ship] / 3600000), sessions: shipSessions[ship] || 0, friendly: friendlyShip(ship), name: shipNames[ship] ? [...shipNames[ship]][0] : undefined };
  }
  let top = null;
  for (const ship of Object.keys(ships)) if (!top || ships[ship].hours > ships[top].hours) top = ship;
  return { squadron, shipUsage: { ships, top: top ? Object.assign({ type: top }, ships[top]) : null } };
}

// ===== Travel-time matrix =====

/**
 * Build a matrix of station-pair travel times keyed by
 * `${fromMarketId}:${toMarketId}:${shipId}`. Only counts sourcing-relevant
 * trips (MarketBuy / CargoTransfer / ColonisationContribution during the
 * dock window at the from-station). Outlier-trimmed at 2× median.
 *
 * Returns `{ stats, latestShip }`. latestShip is useful for startup to
 * seed the commander's current ship when no Loadout has fired yet this session.
 */
export function extractStationTravelTimes(journalDir) {
  const files = listJournalFiles(journalDir);
  const trips = new Map();
  let activeShipId = null;
  let latestShip = null;
  let currentDock = null;
  let pendingUndock = null;

  for (const jf of files) {
    let text;
    try { text = fs.readFileSync(jf.fullPath, 'utf-8'); } catch { continue; }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      switch (ev.event) {
        case 'Loadout':
          if (ev.ShipID != null) {
            activeShipId = ev.ShipID;
            latestShip = {
              shipId: ev.ShipID,
              type: ev.Ship || '',
              name: ev.ShipName,
              ident: ev.ShipIdent,
              cargoCapacity: ev.CargoCapacity,
            };
          }
          break;
        case 'ShipyardSwap':
          if (ev.ShipID != null) {
            activeShipId = ev.ShipID;
            latestShip = { shipId: ev.ShipID, type: ev.ShipType || '' };
          }
          break;
        case 'Docked':
          currentDock = {
            stationName: ev.StationName,
            marketId: ev.MarketID,
            dockedAt: ev.timestamp,
            sourcingSeen: false,
          };
          break;
        case 'MarketBuy':
        case 'CargoTransfer':
        case 'ColonisationContribution':
        case 'ColonisationFactionContribution':
          if (currentDock) currentDock.sourcingSeen = true;
          break;
        case 'Undocked':
          if (currentDock) {
            pendingUndock = Object.assign({}, currentDock, {
              shipId: activeShipId,
              undockedAt: ev.timestamp,
            });
            currentDock = null;
          }
          break;
        case 'FSDJump':
        case 'CarrierJump':
          pendingUndock = null;
          break;
        default:
          break;
      }
      // When the NEXT Docked lands, pair it with the pendingUndock
      if (ev.event === 'Docked' && currentDock && pendingUndock) {
        const h = pendingUndock;
        if (h.shipId != null && h.sourcingSeen && currentDock.marketId && h.marketId) {
          const dt = (new Date(ev.timestamp).getTime() - new Date(h.undockedAt).getTime()) / 1000;
          if (dt > 0 && dt < 3 * 3600) {
            const key = `${h.marketId}:${currentDock.marketId}:${h.shipId}`;
            const existing = trips.get(key) || { durations: [], lastTripAt: ev.timestamp, pair: key };
            existing.durations.push(dt);
            if (ev.timestamp > existing.lastTripAt) existing.lastTripAt = ev.timestamp;
            trips.set(key, existing);
          }
        }
        pendingUndock = null;
      }
    }
  }

  const stats = {};
  for (const [key, list] of trips) {
    if (list.durations.length === 0) continue;
    const sorted = list.durations.slice().sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const cap = median * 2;
    const trimmed = list.durations.filter((d) => d <= cap);
    if (trimmed.length === 0) continue;
    const avg = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
    const recent = trimmed.slice(-10);
    const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length;
    stats[key] = {
      avgSeconds: avg,
      recentAvgSeconds: recentAvg,
      tripCount: trimmed.length,
      lastTripAt: list.lastTripAt,
    };
  }
  return { stats, latestShip };
}

// ===== Exploration data =====

export function extractExplorationData(journalDir, opts) {
  // opts.address — only the journal files that mention this system address are parsed (the
  // one-system refresh behind Rescore); the map still holds every system those files contain.
  const needle = opts && opts.address != null ? String(opts.address) : null;
  const files = listJournalFiles(journalDir);
  const systemMap = new Map();
  const addressToName = new Map();
  const addressToCoords = new Map();

  for (const jf of files) {
    const parsed = needle ? parseJournalFileContaining(jf.fullPath, needle) : parseJournalFile(jf.fullPath);
    if (!parsed) continue;
    for (const ev of parsed.fsdJumpEvents) {
      addressToName.set(ev.SystemAddress, ev.StarSystem);
      if (ev.StarPos) addressToCoords.set(ev.SystemAddress, { x: ev.StarPos[0], y: ev.StarPos[1], z: ev.StarPos[2] });
    }
    for (const ev of parsed.locationEvents) {
      addressToName.set(ev.SystemAddress, ev.StarSystem);
      if (ev.StarPos) addressToCoords.set(ev.SystemAddress, { x: ev.StarPos[0], y: ev.StarPos[1], z: ev.StarPos[2] });
    }
    for (const ev of parsed.fssDiscoveryScanEvents) {
      const name = ev.SystemName || addressToName.get(ev.SystemAddress) || `Unknown (${ev.SystemAddress})`;
      const existing = systemMap.get(ev.SystemAddress);
      if (!existing) {
        systemMap.set(ev.SystemAddress, {
          systemAddress: ev.SystemAddress,
          systemName: name,
          coordinates: addressToCoords.get(ev.SystemAddress) || null,
          bodyCount: ev.BodyCount,
          fssAllBodiesFound: false,
          scannedBodies: [],
          lastSeen: ev.timestamp,
        });
      } else {
        existing.bodyCount = ev.BodyCount;
        if (ev.timestamp > existing.lastSeen) existing.lastSeen = ev.timestamp;
        if (!existing.systemName.startsWith('Unknown')) existing.systemName = name;
      }
    }
    for (const ev of parsed.fssAllBodiesFoundEvents) {
      const existing = systemMap.get(ev.SystemAddress);
      if (existing) {
        existing.fssAllBodiesFound = true;
        if (ev.timestamp > existing.lastSeen) existing.lastSeen = ev.timestamp;
      } else {
        const name = ev.SystemName || addressToName.get(ev.SystemAddress) || `Unknown (${ev.SystemAddress})`;
        systemMap.set(ev.SystemAddress, {
          systemAddress: ev.SystemAddress,
          systemName: name,
          coordinates: addressToCoords.get(ev.SystemAddress) || null,
          bodyCount: ev.Count || 0,
          fssAllBodiesFound: true,
          scannedBodies: [],
          lastSeen: ev.timestamp,
        });
      }
    }
    for (const ev of parsed.scanEvents) {
      const addr = ev.SystemAddress;
      if (!addr) continue;
      const name = ev.StarSystem || addressToName.get(addr) || `Unknown (${addr})`;
      if (!systemMap.has(addr)) {
        systemMap.set(addr, {
          systemAddress: addr,
          systemName: name,
          coordinates: addressToCoords.get(addr) || null,
          bodyCount: 0,
          fssAllBodiesFound: false,
          scannedBodies: [],
          lastSeen: ev.timestamp,
        });
      }
      const sys = systemMap.get(addr);
      if (ev.timestamp > sys.lastSeen) sys.lastSeen = ev.timestamp;
      if (ev.PlanetClass === 'Belt Cluster') continue;
      if (!ev.PlanetClass && !ev.StarType) continue;

      const body = {
        bodyId: ev.BodyID,
        bodyName: ev.BodyName,
        type: ev.StarType ? 'Star' : 'Planet',
        subType: ev.PlanetClass || (ev.StarType ? mapStarType(ev.StarType) : 'Unknown'),
        distanceToArrival: ev.DistanceFromArrivalLS,
        starType: ev.StarType,
        stellarMass: ev.StellarMass,
        absoluteMagnitude: ev.AbsoluteMagnitude,
        luminosityClass: ev.Luminosity,
        ageMy: ev.Age_MY,
        isLandable: ev.Landable,
        earthMasses: ev.MassEM,
        gravity: ev.SurfaceGravity,
        atmosphereType: ev.AtmosphereType || ev.Atmosphere,
        volcanism: ev.Volcanism,
        surfaceTemperature: ev.SurfaceTemperature,
        surfacePressure: ev.SurfacePressure,
        radius: ev.Radius,
        semiMajorAxis: ev.SemiMajorAxis,
        terraformState: ev.TerraformState,
        rings: ev.Rings ? ev.Rings.map((r) => ({
          name: r.Name, ringClass: r.RingClass, outerRad: r.OuterRad, massKG: r.MassMT,
        })) : undefined,
        parents: ev.Parents,
        wasDiscovered: ev.WasDiscovered,
        wasMapped: ev.WasMapped,
      };
      const existingIdx = sys.scannedBodies.findIndex((b) => b.bodyId === ev.BodyID || b.bodyName === ev.BodyName);
      if (existingIdx >= 0) {
        // Re-scan replaces the record wholesale — carry attached signal counts
        // forward (FSSBodySignals may have landed before this later re-scan).
        const prev = sys.scannedBodies[existingIdx];
        if (prev.bioSignals != null && body.bioSignals == null) body.bioSignals = prev.bioSignals;
        if (prev.geoSignals != null && body.geoSignals == null) body.geoSignals = prev.geoSignals;
        sys.scannedBodies[existingIdx] = body;
      } else {
        sys.scannedBodies.push(body);
      }
    }
    // FSSBodySignals — attach bio/geo counts (the extractor previously dropped
    // these; runs after the Scan loop so same-file signals find their bodies).
    for (const ev of parsed.fssBodySignalsEvents) {
      const sys = systemMap.get(ev.SystemAddress);
      if (!sys) continue;
      if (ev.timestamp > sys.lastSeen) sys.lastSeen = ev.timestamp;
      const body = sys.scannedBodies.find((b) => b.bodyId === ev.BodyID || b.bodyName === ev.BodyName);
      const target = body || {
        bodyId: ev.BodyID,
        bodyName: ev.BodyName,
        type: 'Planet',
        subType: '',
        distanceToArrival: 0,
        bioSignals: 0,
        geoSignals: 0,
      };
      for (const sig of ev.Signals || []) {
        if (String(sig.Type).includes('Biological')) target.bioSignals = sig.Count;
        else if (String(sig.Type).includes('Geological')) target.geoSignals = sig.Count;
      }
      if (!body) sys.scannedBodies.push(target);
    }
  }

  for (const [addr, sys] of systemMap) {
    if (!sys.coordinates) sys.coordinates = addressToCoords.get(addr) || null;
    if (sys.systemName.startsWith('Unknown')) {
      const name = addressToName.get(addr);
      if (name) sys.systemName = name;
    }
  }
  return systemMap;
}

// ===== Visited markets =====

export function scanForVisitedMarkets(journalDir) {
  const allDocked = [];
  const allMarketBuy = [];
  const files = listJournalFiles(journalDir);
  for (const jf of files) {
    const parsed = parseJournalFile(jf.fullPath);
    if (!parsed) continue;
    allDocked.push(...parsed.dockedEvents);
    allMarketBuy.push(...parsed.marketBuyEvents);
  }

  const stationMap = new Map();
  for (const ev of allDocked) {
    const existing = stationMap.get(ev.MarketID);
    if (!existing || ev.timestamp > existing.timestamp) stationMap.set(ev.MarketID, ev);
  }

  const commodityMap = new Map();
  for (const buy of allMarketBuy) {
    const journalName = buy.Type.startsWith('$')
      ? buy.Type.toLowerCase()
      : `$${buy.Type.replace(/\s+/g, '').toLowerCase()}_name;`;
    const def = findCommodityByJournalName(journalName) || findCommodityByDisplayName(buy.Type);
    if (!def) continue;
    let entry = commodityMap.get(buy.MarketID);
    if (!entry) {
      entry = { commodities: new Set(), lastBuy: buy.timestamp, prices: {} };
      commodityMap.set(buy.MarketID, entry);
    }
    entry.commodities.add(def.id);
    if (buy.timestamp > entry.lastBuy) entry.lastBuy = buy.timestamp;
    const existing = entry.prices[def.id];
    if (!existing || buy.timestamp > existing.lastSeen) {
      entry.prices[def.id] = { buyPrice: buy.BuyPrice, lastSeen: buy.timestamp };
    }
  }

  // Also fold in current Market.json (colonisation commodities actually for sale)
  try {
    const market = readMarketJson(journalDir);
    if (market && market.items) {
      for (const item of market.items) {
        if (item.stock <= 0 || item.buyPrice <= 0) continue;
        const def = findCommodityByDisplayName(item.nameLocalised || item.name)
          || findCommodityByDisplayName(item.name)
          || findCommodityByJournalName(`$${String(item.name || '').replace(/\s+/g, '').toLowerCase()}_name;`);
        if (!def) continue;
        let entry = commodityMap.get(market.marketId);
        if (!entry) {
          entry = { commodities: new Set(), lastBuy: market.timestamp, prices: {} };
          commodityMap.set(market.marketId, entry);
        }
        entry.commodities.add(def.id);
        if (!entry.prices[def.id]) {
          entry.prices[def.id] = { buyPrice: item.buyPrice, lastSeen: market.timestamp };
        }
      }
      if (!stationMap.has(market.marketId) && market.stationName && market.systemName) {
        stationMap.set(market.marketId, {
          timestamp: market.timestamp,
          event: 'Docked',
          StationName: market.stationName,
          StarSystem: market.systemName,
          StationType: '',
          MarketID: market.marketId,
          Docked: true,
        });
      }
    }
  } catch { /* optional */ }

  const results = [];
  for (const [marketId, buyData] of commodityMap) {
    const station = stationMap.get(marketId);
    if (!station) continue;
    results.push({
      marketId,
      stationName: station.StationName,
      systemName: station.StarSystem,
      stationType: station.StationType,
      isPlanetary: PLANETARY_STATION_TYPES.has(station.StationType),
      hasLargePads: station.LandingPads
        ? (station.LandingPads.Large || 0) > 0
        : inferHasLargePads(station.StationType),
      commodities: Array.from(buyData.commodities),
      commodityPrices: buyData.prices,
      lastVisited: buyData.lastBuy,
    });
  }
  return results.sort((a, b) => b.lastVisited.localeCompare(a.lastVisited));
}

