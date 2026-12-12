import { Fragment, useEffect, useMemo, useState } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { useAppStore } from '@/store';
import { cleanProjectName, stripConstructionPrefix, inferStationTypeFromSignal } from '@/lib/utils';
import { StationTypeIcon } from '@/components/StationTypeIcon';
import { resolveStationType, getStationTypeInfo } from '@/data/stationTypes';
import { NOTABLE_STATION_LABELS } from '@/features/domain/domainHelpers';
import { INSTALLATION_TYPE_OPTIONS } from '@/data/installationTypes';
import { isFleetCarrier, isColonisationShip, isConstructionStationName, isEphemeralStation, getJournalFolderHandle, extractExplorationData, journalBodiesToSpanshFormat } from '@/services/journalReader';
import { fetchSystemDump } from '@/services/spanshApi';
import { getSystemTier, getTierProgress, formatPopulation } from '@/features/dashboard/tierUtils';
import { estimateFacilityPopulations, formatEstimatedPopulation, effectiveSystemPopulation, applyPopulationFloors } from '@/lib/populationEstimate';
import type { PopulationEstimateResult } from '@/lib/populationEstimate';
import { influenceTrend, formatInfluence, factionStatesLabel, reputationBand } from '@/lib/factions';

const NO_STARS: string[] = [];
import { SystemBodiesTab } from './SystemBodiesTab';
import { NearbyExpansionTab } from './NearbyExpansionTab';
import { CommodityRecommendationModal } from './CommodityRecommendationModal';
import { ImageGallery } from '@/components/ImageGallery';
import { galleryKey, f10RollKey, useGalleryStore } from '@/store/galleryStore';
import type { KnownStation, FSSSignal, StationEconomy } from '@/store/types';

// Extended station type for merged installations list
type DisplayStation = KnownStation & {
  _isFromCompletedProject?: boolean;
  _isManualInstallation?: boolean;
  _manualInstallationId?: string;
  _isFromFSS?: boolean;
  _projectId?: string;
};


const FSS_STATION_TYPES = new Set([
  'Outpost', 'Coriolis', 'Orbis', 'Ocellus', 'CraterPort', 'CraterOutpost',
  'AsteroidBase', 'MegaShip', 'StationDodec', 'SurfaceStation', 'Installation',
  // FSS journal uses "Station*" prefixed variants
  'StationCoriolis', 'StationOrbis', 'StationOcellus', 'StationOutpost',
  'OnFootSettlement', 'PlanetaryOutpost', 'PlanetaryPort', 'SurfaceOutpost',
]);
const FSS_CARRIER_TYPES = new Set(['FleetCarrier', 'Squadron', 'SquadronCarrier']);
const FC_NAME_PATTERN = /^[A-Z0-9]{3}-[A-Z0-9]{3}$|^.+\s*\|\s*.+$/;

// The station-category chips that used to sit in the hero (Orbital Station / Surface Port /
// Installation / \u2026) were REMOVED 2026-08-28. They counted how a station is CLASSIFIED, not that the
// commander built it \u2014 a system holding seventeen stations displayed "3 Installations", which is
// both meaningless and, worse, looks like an achievement figure. The hero now states what was built
// and what is still going up. Nothing else belongs there.

/** Format raw journal service names: "techBroker" → "Tech Broker", "facilitator/contacts" → "Facilitator" */
const SERVICE_RENAMES: Record<string, string> = {
  techbroker: 'Tech Broker',
  materialtrader: 'Material Trader',
  stationmenu: 'Station Menu',
  socialspace: 'Social Space',
  bartender: 'Bartender',
  vistagenomics: 'Vista Genomics',
  pioneersupplies: 'Pioneer Supplies',
  frontlinesolutions: 'Frontline Solutions',
  blackmarket: 'Black Market',
  searchrescue: 'Search & Rescue',
  flightcontroller: 'Flight Controller',
  crewlounge: 'Crew Lounge',
  stationoperations: 'Station Ops',
  liverystore: 'Livery',
  apexinterstellar: 'Apex Interstellar',
  'facilitator/contacts': 'Facilitator',
  missionsgenerated: 'Missions',
  missions: 'Missions',
  contacts: 'Contacts',
  commodities: 'Commodities',
  exploration: 'Cartographics',
  refuel: 'Refuel',
  repair: 'Repair',
  rearm: 'Rearm',
  tuning: 'Tuning',
  outfitting: 'Outfitting',
  shipyard: 'Shipyard',
  dock: 'Dock',
  engineer: 'Engineer',
  shop: 'Shop',
  modulepacks: 'Module Packs',
  registeringcolonisation: 'Colonisation',
  powerplay: 'Powerplay',
  autodock: 'Autodock',
  'workshop': 'Workshop',
  'humanoidlocker': 'Personal Locker',
  'missionsgenerator': 'Missions',
};

function formatServiceName(raw: string): string {
  const lookup = SERVICE_RENAMES[raw.toLowerCase()];
  if (lookup) return lookup;
  // camelCase → Title Case: "techBroker" → "Tech Broker"
  return raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
}

/** Capitalize trailing planet letter: "HIP 47126 ABCD 1 g" → "HIP 47126 ABCD 1 G" */
function capitalizeBodyName(name: string): string {
  return name.replace(/ ([a-z])$/, (_, letter) => ` ${letter.toUpperCase()}`);
}

/** Strip system name prefix from body name: "HIP 47126 ABCD 1 G" → "ABCD 1 G" */
function shortenBodyForDropdown(fullName: string, systemName: string): string {
  if (fullName.toLowerCase().startsWith(systemName.toLowerCase())) {
    const suffix = fullName.slice(systemName.length).trim();
    if (suffix) return suffix.toUpperCase();
  }
  return fullName;
}

/** Sort body names: single letters first (A < B < C < D), then compound (ABCD), then numeric (1 < 2) */
function sortBodyNames(names: string[], systemName: string): string[] {
  return [...names].sort((a, b) => {
    const aShort = shortenBodyForDropdown(a, systemName);
    const bShort = shortenBodyForDropdown(b, systemName);
    const aParts = aShort.split(/\s+/);
    const bParts = bShort.split(/\s+/);
    for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
      const ap = aParts[i] ?? '';
      const bp = bParts[i] ?? '';
      if (ap === bp) continue;
      const aNum = parseInt(ap, 10);
      const bNum = parseInt(bp, 10);
      if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
      if (!isNaN(aNum)) return -1;
      if (!isNaN(bNum)) return 1;
      // Shorter letter designations first (A before ABCD)
      const aIsLetters = /^[A-Z]+$/.test(ap);
      const bIsLetters = /^[A-Z]+$/.test(bp);
      if (aIsLetters && bIsLetters && ap.length !== bp.length) {
        return ap.length - bp.length;
      }
      return ap.localeCompare(bp);
    }
    return 0;
  });
}

function scoreColorClass(score: number): string {
  if (score >= 100) return 'text-yellow-300';
  if (score >= 60) return 'text-progress-complete';
  if (score >= 30) return 'text-sky-400';
  return 'text-muted-foreground';
}

/**
 * Map an unambiguous journal stationType to its InstallationType id.
 * Ambiguous types (Outpost, Installation, OnFootSettlement) return undefined
 * so the recommender falls back to journal-reported economies instead of
 * guessing the spec.
 */
function journalTypeToInstallationId(journalType: string): string | undefined {
  switch (journalType) {
    case 'Coriolis': return 'coriolis_starport';
    case 'Orbis': return 'orbis_starport';
    case 'Ocellus': return 'ocellus_starport';
    case 'StationDodec': return 'dodec_starport';
    case 'AsteroidBase': return 'asteroid_starport';
    case 'CraterPort':
    case 'PlanetaryPort':
    case 'SurfaceStation': return 'large_planetary_port';
    case 'CraterOutpost':
    case 'PlanetaryOutpost':
    case 'SurfaceOutpost': return 'civilian_surface_outpost';
    default: return undefined;
  }
}

type TabKey = 'installations' | 'bodies' | 'expansion';

/**
 * A montage of everything photographed in this system, shown ONLY when the system itself has no
 * screenshot of its own.
 *
 * The images are already on file — one per body, one per station — but the system page only ever
 * looked at the system-level key, so a system with a dozen body shots and no system portrait
 * appeared to have no pictures at all.
 */
function EntityMontage({ systemName, id64 }: { systemName: string; id64?: number | null }) {
  const images = useGalleryStore((s) => s.images);
  const knownStations = useAppStore((s) => s.knownStations);
  const scoutedSystems = useAppStore((s) => s.scoutedSystems);

  const tiles = useMemo(() => {
    const base = galleryKey(systemName);
    if ((images[base] ?? []).length > 0) return []; // a real system shot exists — leave it alone

    // Station name -> display label, so a station's importance can be judged from its type.
    const stationLabel = new Map<string, string>();
    for (const st of Object.values(knownStations)) {
      if (!st || String(st.systemName || '').toLowerCase() !== systemName.toLowerCase()) continue;
      stationLabel.set(String(st.stationName || '').toLowerCase(), getStationTypeInfo(st.stationType).label);
    }

    // Per-body detail, from the scouted record's cached bodies — the same source the Bodies tab
    // reads, which is why it can say "Atmosphere: Thin Oxygen" on a body this montage was
    // otherwise treating as interchangeable with every other rock.
    const bodyInfo = new Map<string, { atmo: string; sub: string }>();
    const cached = id64 != null ? scoutedSystems[id64]?.cachedBodies : undefined;
    for (const b of cached ?? []) {
      if (!b?.name) continue;
      bodyInfo.set(String(b.name).toLowerCase(), {
        atmo: String(b.atmosphereType || '').toLowerCase(),
        sub: String(b.subType || '').toLowerCase(),
      });
    }

    // THE ORDER, as the commander specified it:
    //   stars first — it is the first thing you see arriving in a system;
    //   then atmospheric worlds worth noting, oxygen ahead of the rest;
    //   then the significant builds;
    //   then everything else.
    // Icy bodies are excluded from "of note" even when they carry an atmosphere — the standing
    // no-ice-balls rule. Insertion order previously decided all of this, which is to say nothing did.
    // An airless rock is in none of those tiers, so it sorts to the very bottom — below even a
    // minor outpost. "1 A is not important — no atmo" was exactly right: it is a 0.024 M⊕ bare
    // moon, and it was leading the montage purely because "1" sorts before "2".
    const RANK = { star: 0, oxygen: 1, atmo: 2, build: 3, other: 4, body: 5 };
    const rank = (kind: string, name: string): number => {
      if (kind === 'body') {
        const info = bodyInfo.get(name.toLowerCase());
        if (!info) return RANK.body;
        if (/star|dwarf/.test(info.sub)) return RANK.star;
        if (info.atmo.includes('oxygen')) return RANK.oxygen;
        const real = info.atmo && !/^(no atmosphere|none|no)$/.test(info.atmo);
        if (real && !info.sub.includes('icy')) return RANK.atmo;
        return RANK.body;
      }
      const label = stationLabel.get(name.toLowerCase());
      return label && NOTABLE_STATION_LABELS.has(label) ? RANK.build : RANK.other;
    };

    const out: { id: string; url: string; label: string; kind: string; rank: number }[] = [];
    for (const [key, imgs] of Object.entries(images)) {
      if (!key.startsWith(`${base}:`) || !imgs?.length) continue;
      const m = /:(body|station):(.+)$/.exec(key);
      if (!m) continue;
      // Utility shots — an F10 taken to document a mining deposit — are not portraits of the place.
      // Every other view skips them; a body with nothing else gets no tile (2026-09-08).
      const img = imgs.find((i) => !i.utility);
      if (!img) continue;
      out.push({
        id: img.id,
        url: img.url || `/api/images/${img.id}`,
        // Strip the system prefix off body names — "AX-J d9-52 2 a" reads better than the full name.
        label: m[2].toLowerCase().startsWith(systemName.toLowerCase())
          ? m[2].slice(systemName.length).trim() || m[2]
          : m[2],
        kind: m[1],
        rank: rank(m[1], m[2]),
      });
    }
    // Alphabetical within a rank keeps sibling bodies adjacent and in order — 2 a before 2 b.
    return out.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [images, systemName, knownStations, scoutedSystems, id64]);

  if (tiles.length === 0) return null;

  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold text-foreground mb-2">
        {'\u{1F5BC}\u{FE0F}'} Photographed here
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          {tiles.length} {tiles.length === 1 ? 'subject' : 'subjects'} · no system shot yet
        </span>
      </h3>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {tiles.map((t) => (
          <div key={t.id} className="relative rounded-lg overflow-hidden border border-border/60 aspect-video group">
            <img src={t.url} alt={t.label} loading="lazy" className="w-full h-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2 py-1">
              <span className="text-[11px] text-white/90 capitalize truncate block">
                {t.kind === 'station' ? '\u{1F6F0}\u{FE0F} ' : ''}{t.label}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EditablePopulation({ systemName, journalPopulation }: { systemName: string; journalPopulation: number }) {
  const overrideEntry = useAppStore((s) => s.populationOverrides[systemName.toLowerCase()]);
  const setOverride = useAppStore((s) => s.setPopulationOverride);
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');

  const population = overrideEntry?.population ?? journalPopulation;

  // Commit ONLY a real edit. This used to save on every blur, which meant clicking the figure
  // just to read it — then clicking away — re-saved the SAME number with a fresh updatedAt.
  // That is not harmless: the store only lets journal data reclaim an override when
  // `system.lastSeen > override.updatedAt` (store/index.ts), so each glance pushed the
  // override's timestamp past the game's own reading and pinned a stale population forever.
  // HIP 47126 sat at 269,128,294 while the journal held 312,243,355 for exactly this reason.
  const commit = () => {
    const num = parseInt(input.replace(/[,\s]/g, ''), 10);
    if (!isNaN(num) && num >= 0 && num !== population) setOverride(systemName, num);
    setEditing(false);
  };

  if (editing) {
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1">
        Population:{' '}
        <input
          type="text"
          autoFocus
          className="w-28 bg-muted border border-border rounded px-1.5 py-0.5 text-xs text-foreground focus:outline-none focus:border-primary"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') setEditing(false);
          }}
          onBlur={commit}
          placeholder="e.g. 150000"
        />
      </span>
    );
  }

  return (
    <span
      className="text-muted-foreground cursor-pointer hover:text-foreground transition-colors"
      onClick={() => { setInput(population > 0 ? population.toString() : ''); setEditing(true); }}
      title="Click to update population"
    >
      Population: <span className="text-foreground font-medium">{population > 0 ? formatPopulation(population) : 'Unknown'}</span>
      {overrideEntry != null && (
        <span className="text-xs text-muted-foreground/50 ml-1">
          (manual{overrideEntry.updatedAt ? ` · ${new Date(overrideEntry.updatedAt).toLocaleDateString()}` : ''})
        </span>
      )}
    </span>
  );
}

export function SystemDetailPage() {
  const { systemName: rawSystemName } = useParams<{ systemName: string }>();
  const systemName = rawSystemName ? decodeURIComponent(rawSystemName) : '';

  const knownSystems = useAppStore((s) => s.knownSystems);
  const knownStations = useAppStore((s) => s.knownStations);
  const visitedMarkets = useAppStore((s) => s.visitedMarkets);
  const allProjects = useAppStore((s) => s.projects);
  const fssSignals = useAppStore((s) => s.fssSignals);
  const systemAddressMap = useAppStore((s) => s.systemAddressMap);
  const settings = useAppStore((s) => s.settings);
  const updateProject = useAppStore((s) => s.updateProject);
  const manualInstallations = useAppStore((s) => s.manualInstallations);
  const addManualInstallation = useAppStore((s) => s.addManualInstallation);
  const updateManualInstallation = useAppStore((s) => s.updateManualInstallation);
  const removeManualInstallation = useAppStore((s) => s.removeManualInstallation);
  const hiddenInstallations = useAppStore((s) => s.hiddenInstallations);
  const hideInstallation = useAppStore((s) => s.hideInstallation);
  const scoutedSystems = useAppStore((s) => s.scoutedSystems);
  const journalExplorationCache = useAppStore((s) => s.journalExplorationCache);
  const updateStationBody = useAppStore((s) => s.updateStationBody);
  const updateStationType = useAppStore((s) => s.updateStationType);
  const stationBodyOverrides = useAppStore((s) => s.stationBodyOverrides);
  const setStationBodyOverride = useAppStore((s) => s.setStationBodyOverride);

  // Replaced the hide-settlements toggle 2026-08-28. Hiding a settlement answers nothing; the real
  // question at a glance is "can I bring the big ship here", so the filter is on landing pads.
  const [largePadsOnly, setLargePadsOnly] = useState(false);
  const [renamingStation, setRenamingStation] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingType, setEditingType] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as TabKey) || 'installations';
  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);
  const [showDataSources, setShowDataSources] = useState(false);
  const [showRecommender, setShowRecommender] = useState(false);
  const commanderPosition = useAppStore((s) => s.commanderPosition);
  // Body names for the selector dropdown — merge journal-known bodies with Spansh
  // Journal bodies come from station.body fields; Spansh adds any the journal doesn't know

  const system = knownSystems[systemName.toLowerCase()];
  // The journal's reading unless the commander's override is newer than it (shared rule, 1.60.21).
  const populationOverride = useAppStore((st) => st.populationOverrides[systemName.toLowerCase()]);
  const effectivePopulation = effectiveSystemPopulation(system, populationOverride);
  const systemFactionsEntry = useAppStore((st) => st.systemFactions[systemName.toLowerCase()]);
  // Select the stored entry (a stable reference or undefined), never a fresh [] — a selector that returns a new
  // array on every call re-renders the page without end (1.60.33 "can't click into systems").
  const starredEntry = useAppStore((st) => st.factionPriorities[systemName.toLowerCase()]);
  const starredFactions = starredEntry?.factions ?? NO_STARS;
  const setFactionPriorities = useAppStore((st) => st.setFactionPriorities);
  const facilityPopulationFloor = useAppStore((st) => st.facilityPopulationFloor);

  // Find projects in this system
  const systemProjects = useMemo(
    () => allProjects.filter((p) => p.systemName?.toLowerCase() === systemName.toLowerCase()),
    [allProjects, systemName]
  );
  const activeProjects = systemProjects.filter((p) => p.status === 'active');
  const completedProjects = systemProjects.filter((p) => p.status === 'completed');

  // Resolve id64/systemAddress — try knownSystems first, then projects, then systemAddressMap
  const systemAddress = useMemo(() => {
    if (system?.systemAddress) return system.systemAddress;
    // Check projects
    const fromProject = systemProjects.find((p) => p.systemAddress);
    if (fromProject?.systemAddress) return fromProject.systemAddress;
    // Check address map (reverse lookup)
    for (const [addr, name] of Object.entries(systemAddressMap)) {
      if (name.toLowerCase() === systemName.toLowerCase()) return Number(addr);
    }
    return null;
  }, [system, systemProjects, systemAddressMap, systemName]);

  const id64 = systemAddress;
  const scoutData = id64 ? scoutedSystems[id64] : undefined;

  // Build body names from journal-known stations first, then supplement from Spansh
  const [stationBodyMap, setStationBodyMap] = useState<Record<string, string>>({});
  const [spanshBodyNames, setSpanshBodyNames] = useState<string[]>([]);
  const [spanshStations, setSpanshStations] = useState<{ name: string; type: string }[]>([]);
  const [journalScannedBodyNames, setJournalScannedBodyNames] = useState<string[]>([]);

  // Phase 1: Extract body→station mapping from journal data (knownStations already has body field)
  const journalBodyMap = useMemo(() => {
    const mapping: Record<string, string> = {};
    for (const st of Object.values(knownStations)) {
      if (st.systemName.toLowerCase() === systemName.toLowerCase() && st.body) {
        mapping[st.stationName.toLowerCase()] = st.body;
      }
    }
    return mapping;
  }, [knownStations, systemName]);

  // Phase 2: Fetch body names — journal scans first, Spansh supplements
  useEffect(() => {
    let cancelled = false;
    setSpanshStations([]);

    async function fetchBodyData() {

      // 2a: Try journal exploration data first
      try {
        const handle = getJournalFolderHandle();
        if (handle) {
          const explorationData = await extractExplorationData(handle);
          const addr = systemAddress || id64;
          const journalSystem = addr ? explorationData.get(addr) : undefined;

          if (journalSystem && journalSystem.scannedBodies.length > 0) {
            const converted = journalBodiesToSpanshFormat(journalSystem.scannedBodies, systemName);
            if (!cancelled) {
              const names = converted
                .filter((b) => b.type === 'Planet' || b.type === 'Star')
                .sort((a, b) => a.distanceToArrival - b.distanceToArrival)
                .map((b) => b.name);
              setJournalScannedBodyNames(names);

              // Also build station→body mapping from journal data
              const mapping: Record<string, string> = {};
              for (const body of converted) {
                if (body.stations) {
                  for (const st of body.stations) {
                    mapping[st.name.toLowerCase()] = body.name;
                  }
                }
              }
              // Merge with any Spansh mapping we get later (journal takes priority via spread order)
              setStationBodyMap((prev) => ({ ...prev, ...mapping }));
            }
          }
        }
      } catch { /* journal unavailable */ }

      // 2b: Fetch Spansh — supplements if it has more bodies
      if (id64 && !cancelled) {
        try {
          const dump = await fetchSystemDump(id64);
          if (!cancelled && dump?.bodies?.length > 0) {
            // Only use Spansh body names if they add beyond what journal has
            const names = dump.bodies
              .filter((b) => b.type === 'Planet' || b.type === 'Star')
              .sort((a, b) => a.distanceToArrival - b.distanceToArrival)
              .map((b) => b.name);
            setSpanshBodyNames(names);
            // Station list for the population split (1.60.20): orbital under the system, surface under bodies.
            const stationList: { name: string; type: string }[] = [];
            for (const st of dump.stations ?? []) if (st?.name) stationList.push({ name: st.name, type: st.type ?? '' });
            for (const body of dump.bodies) for (const st of body.stations ?? []) if (st?.name) stationList.push({ name: st.name, type: st.type ?? '' });
            setSpanshStations(stationList);

            // Build station→body mapping from Spansh (only fills gaps — doesn't overwrite journal)
            const mapping: Record<string, string> = {};
            for (const body of dump.bodies) {
              if (body.stations) {
                for (const st of body.stations) {
                  const key = st.name.toLowerCase();
                  mapping[key] = body.name;
                  const prefixes = ['planetary construction site: ', 'orbital construction site: ', 'surface construction site: ', 'space construction site: '];
                  for (const prefix of prefixes) {
                    if (key.startsWith(prefix)) {
                      mapping[key.slice(prefix.length)] = body.name;
                    }
                  }
                }
              }
            }
            // Spansh mapping goes in first, journal overwrites on top (journal wins)
            setStationBodyMap((prev) => ({ ...mapping, ...prev }));
          }
        } catch { /* Spansh unavailable */ }
      }
    }

    fetchBodyData();
    return () => { cancelled = true; };
  }, [id64, systemAddress, systemName]);

  // Merge body names: journal docked bodies + journal scanned bodies + Spansh bodies
  const bodyNames = useMemo(() => {
    const nameSet = new Set<string>();
    // Journal station bodies (from docking)
    for (const body of Object.values(journalBodyMap)) {
      nameSet.add(body);
    }
    // Journal scanned bodies (from exploration)
    for (const name of journalScannedBodyNames) {
      nameSet.add(name);
    }
    // Spansh bodies supplement
    for (const name of spanshBodyNames) {
      nameSet.add(name);
    }
    // Filter out barycentres and belt clusters — not assignable bodies
    const filtered = Array.from(nameSet).filter((n) => {
      const lower = n.toLowerCase();
      return !lower.includes('barycentre') && !lower.includes('belt cluster');
    });
    return sortBodyNames(filtered, systemName);
  }, [journalBodyMap, journalScannedBodyNames, spanshBodyNames]);

  // Manual installations for this system
  const systemManualInstallations = useMemo(
    () => manualInstallations.filter((mi) => mi.systemName.toLowerCase() === systemName.toLowerCase()),
    [manualInstallations, systemName]
  );

  // FSS signals
  const systemSignals = useMemo(() => {
    if (!system) return [];
    return fssSignals.filter((s) => {
      if (s.systemAddress === system.systemAddress) return true;
      const mappedName = systemAddressMap[s.systemAddress];
      return mappedName?.toLowerCase() === systemName.toLowerCase();
    });
  }, [fssSignals, system, systemAddressMap, systemName]);

  // Merged installations list
  const systemStations = useMemo(() => {
    const allForSystem = Object.values(knownStations)
      .filter((s) => s.systemName.toLowerCase() === systemName.toLowerCase());
    const afterColShipFilter = allForSystem
      .filter((s) => !isColonisationShip(s.stationName, s.stationType));
    const afterConstructionFilter = afterColShipFilter
      .filter((s) => !isConstructionStationName(s.stationName));
    const stationsFromKB: DisplayStation[] = afterConstructionFilter
      .map((s) => ({ ...s, economies: s.economies ?? [], services: s.services ?? [] }));

    const existingMarketIds = new Set(stationsFromKB.map((s) => s.marketId));
    // Every name a station in this system answers to — the one it carries now AND the ones it has
    // shed. A rename keeps the market id, but an FSS signal records only a name, so without the
    // history one station stands up as several rows (Sassoon Vision, Rao Refinery, Kalian Port).
    const existingNames = new Set<string>();
    for (const s of stationsFromKB) {
      existingNames.add(s.stationName.toLowerCase());
      for (const h of s.nameHistory ?? []) if (h?.name) existingNames.add(h.name.toLowerCase());
    }

    // Fallback: also pull from visitedMarkets (persisted, reliable)
    // These are stations where the user has bought commodities
    const fromVisited: DisplayStation[] = visitedMarkets
      .filter((vm) => vm.systemName.toLowerCase() === systemName.toLowerCase())
      .filter((vm) => !existingMarketIds.has(vm.marketId))
      .filter((vm) => !isColonisationShip(vm.stationName, vm.stationType))
      .filter((vm) => !isConstructionStationName(vm.stationName))
      .map((vm) => ({
        stationName: vm.stationName,
        stationType: vm.stationType,
        marketId: vm.marketId,
        systemName: vm.systemName,
        systemAddress: 0,
        distFromStarLS: null,
        landingPads: null,
        economies: [] as StationEconomy[],
        services: [] as string[],
        lastSeen: vm.lastVisited,
      }));
    for (const s of fromVisited) {
      existingMarketIds.add(s.marketId);
      existingNames.add(s.stationName.toLowerCase());
    }

    const fromCompleted: DisplayStation[] = completedProjects
      .filter((p) => p.stationName || p.name || p.completedStationName)
      .filter((p) => !p.marketId || !existingMarketIds.has(p.marketId))
      .map((p) => {
        const name = p.completedStationName || stripConstructionPrefix(cleanProjectName(p.stationName || p.name));
        // Pull body/distFromStarLS/landingPads from knownStations if the construction-site
        // entry still exists there (its marketId won't appear in stationsFromKB because
        // construction-prefixed names are filtered out)
        const knownEntry = p.marketId ? knownStations[p.marketId] : undefined;
        return {
          stationName: name,
          stationType: resolveStationType(p.completedStationType, p.stationType),
          marketId: p.marketId || 0,
          systemName: p.systemName,
          systemAddress: p.systemAddress || 0,
          distFromStarLS: knownEntry?.distFromStarLS ?? null,
          landingPads: knownEntry?.landingPads ?? null,
          economies: knownEntry?.economies ?? ([] as StationEconomy[]),
          services: knownEntry?.services ?? ([] as string[]),
          body: knownEntry?.body,
          lastSeen: p.completedAt || p.lastUpdatedAt,
          _isFromCompletedProject: true,
          _projectId: p.id,
        };
      })
      // Skip entries that still look like colonisation ships — the real station
      // will appear via knownStations once the player docks at it
      .filter((s) => !isColonisationShip(s.stationName, s.stationType))
      .filter((s) => !existingNames.has(s.stationName.toLowerCase()));

    for (const s of fromCompleted) {
      existingNames.add(s.stationName.toLowerCase());
      if (s.marketId) existingMarketIds.add(s.marketId);
    }

    const fromManual: DisplayStation[] = systemManualInstallations
      .filter((mi) => !existingNames.has(mi.stationName.toLowerCase()))
      .map((mi) => ({
        stationName: mi.stationName,
        stationType: mi.stationType || 'Unknown',
        marketId: 0,
        systemName: mi.systemName,
        systemAddress: mi.systemAddress,
        distFromStarLS: null,
        landingPads: null,
        economies: [] as StationEconomy[],
        services: [] as string[],
        lastSeen: mi.createdAt,
        _isManualInstallation: true,
        _manualInstallationId: mi.id,
      }));

    for (const s of fromManual) {
      existingNames.add(s.stationName.toLowerCase());
    }

    const hiddenSet = new Set(hiddenInstallations);
    const fssStationsByName = new Map<string, FSSSignal>();
    for (const sig of systemSignals) {
      if (FSS_CARRIER_TYPES.has(sig.signalType)) continue;
      if (FC_NAME_PATTERN.test(sig.signalName)) continue;
      if (isConstructionStationName(sig.signalName)) continue;
      if (isColonisationShip(sig.signalName, '')) continue;
      if (!sig.isStation && !FSS_STATION_TYPES.has(sig.signalType)) continue;
      if (hiddenSet.has(`${systemName.toLowerCase()}|${sig.signalName.toLowerCase()}`)) continue;
      const key = sig.signalName.toLowerCase();
      const existing = fssStationsByName.get(key);
      if (!existing || sig.timestamp > existing.timestamp) {
        fssStationsByName.set(key, sig);
      }
    }
    const fromFSS: DisplayStation[] = Array.from(fssStationsByName.values())
      .filter((sig) => !existingNames.has(sig.signalName.toLowerCase()))
      .map((sig) => ({
        stationName: sig.signalName,
        stationType: sig.signalType || 'Unknown',
        marketId: 0,
        systemName: systemName,
        systemAddress: sig.systemAddress,
        distFromStarLS: null,
        landingPads: null,
        economies: [] as StationEconomy[],
        services: [] as string[],
        lastSeen: sig.timestamp,
        _isFromFSS: true,
      }));

    return [...stationsFromKB, ...fromVisited, ...fromCompleted, ...fromManual, ...fromFSS].sort((a, b) => {
      const aIsFC = isFleetCarrier(a.stationType, a.marketId) ? 1 : 0;
      const bIsFC = isFleetCarrier(b.stationType, b.marketId) ? 1 : 0;
      if (aIsFC !== bIsFC) return aIsFC - bIsFC;
      return (a.distFromStarLS ?? 999999) - (b.distFromStarLS ?? 999999);
    });
  }, [knownStations, visitedMarkets, systemName, completedProjects, systemManualInstallations, systemSignals, hiddenInstallations]);

  // Proportional population split (1.60.20): every facility the page knows plus Spansh's station
  // list sets the shares; only the rows on the table show a figure. Shed names dedupe renames.
  const populationEstimate = useMemo(() => {
    const seen = new Set<string>();
    const facilities: { key: string; stationType: string; openedAt: string | null }[] = [];
    for (const s of systemStations) {
      const key = s.stationName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      for (const h of s.nameHistory ?? []) if (h?.name) seen.add(h.name.toLowerCase());
      // the project's completion date ramps a new facility's weight in over its first days (1.60.29)
      const opened = completedProjects.find((p) => (p.marketId != null && p.marketId === s.marketId) || (p.completedStationName ?? '').toLowerCase() === key)?.completedAt ?? null;
      facilities.push({ key, stationType: s.stationType, openedAt: opened });
    }
    let fromSpansh = 0;
    for (const st of spanshStations) {
      const key = st.name.toLowerCase();
      if (seen.has(key) || isConstructionStationName(st.name)) continue;
      seen.add(key);
      facilities.push({ key, stationType: st.type, openedAt: null });
      fromSpansh++;
    }
    // "A facility's population never goes down" (1.60.26): the remembered floor carries a figure the split has fallen below.
    const { result } = applyPopulationFloors(estimateFacilityPopulations(effectivePopulation, facilities), systemName, facilityPopulationFloor);
    return { result, fromSpansh };
  }, [systemStations, spanshStations, effectivePopulation, systemName, facilityPopulationFloor, completedProjects]);

  const totalInstalled = useMemo(
    () => systemStations.filter((s) => !isFleetCarrier(s.stationType, s.marketId)).length,
    [systemStations]
  );

  // What this system has PAID. Attributed by MissionCompleted.DestinationSystem — where the mission
  // was delivered, which for the mining and collection contracts that dominate here is the same
  // station it was accepted at. The lifetime total on the dashboard hid this entirely: one system
  // had quietly paid out 1.91 billion across 43 missions.
  const [missionIncome, setMissionIncome] = useState<{ credits: number; missions: number } | null>(null);
  useEffect(() => {
    if (!systemName) return;
    let t: string | null = null;
    try { t = sessionStorage.getItem('colony-token') || localStorage.getItem('colony-token'); } catch { /* no storage */ }
    fetch(t ? `/api/journal-stats?token=${t}` : '/api/journal-stats')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const rows = d?.stats?.missionEarningsBySystem;
        if (!Array.isArray(rows)) return;
        const hit = rows.find((r) => String(r.name).toLowerCase() === systemName.toLowerCase());
        if (hit) setMissionIncome({ credits: hit.credits, missions: hit.missions });
      })
      .catch(() => { /* the figure just stays absent */ });
  }, [systemName]);

  // THINGS YOU ACTUALLY BUILT — the number worth leading with.
  //
  // totalInstalled counts everything standing in the system, which includes scaffolding: HIP 47126
  // has 17 stations, but 7 are construction depots and 1 is the colonisation ship. Nine are real.
  // The old hero led with a taxonomy of station CATEGORIES ("3 Installations"), which answers a
  // question nobody asked — it names what a thing is classified as, not that you raised it.
  const builtCount = useMemo(
    () => systemStations.filter((s) => !isEphemeralStation(s.stationName, s.stationType, s.marketId)).length,
    [systemStations]
  );

  const visibleStations = useMemo(() => {
    let filtered = systemStations;
    // Pads unknown counts as "cannot land the big ship" — an on-foot settlement records none at
    // all, and guessing yes on missing data would send you somewhere you cannot set down.
    if (largePadsOnly) filtered = filtered.filter((s) => (s.landingPads?.large ?? 0) > 0);
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter((s) => s.stationName.toLowerCase().includes(q));
    }
    return filtered;
  }, [systemStations, largePadsOnly, searchQuery]);

  const largePadCount = useMemo(
    () => systemStations.filter((s) => (s.landingPads?.large ?? 0) > 0).length,
    [systemStations]
  );

  // Construction signals
  const constructionSignals = useMemo(() => {
    const relevant = systemSignals.filter(
      (s) => s.signalName.includes('Construction') || s.signalType === 'Installation'
    );
    const byName = new Map<string, { signal: FSSSignal; count: number }>();
    for (const sig of relevant) {
      const existing = byName.get(sig.signalName);
      if (!existing) {
        byName.set(sig.signalName, { signal: sig, count: 1 });
      } else {
        existing.count++;
        if (sig.timestamp > existing.signal.timestamp) existing.signal = sig;
      }
    }
    return Array.from(byName.values());
  }, [systemSignals]);

  const knownInstallationNames = useMemo(() => {
    const names = new Set<string>();
    for (const s of systemStations) names.add(s.stationName.toLowerCase());
    return names;
  }, [systemStations]);

  const signalResolution = useMemo(() => {
    const resolutions = new Map<string, { type: 'manual'; installationName: string; installationId: string } | { type: 'auto'; installationName: string }>();
    for (const mi of systemManualInstallations) {
      if (mi.sourceSignalName) {
        resolutions.set(mi.sourceSignalName, { type: 'manual', installationName: mi.stationName, installationId: mi.id });
      }
    }
    for (const { signal } of constructionSignals) {
      if (resolutions.has(signal.signalName)) continue;
      const stripped = stripConstructionPrefix(signal.signalName);
      if (stripped && knownInstallationNames.has(stripped.toLowerCase())) {
        resolutions.set(signal.signalName, { type: 'auto', installationName: stripped });
      }
    }
    return resolutions;
  }, [systemManualInstallations, constructionSignals, knownInstallationNames]);

  const [expandedStation, setExpandedStation] = useState<number | null>(null);

  // --- Handlers ---
  const handleAddAsInstallation = (signal: FSSSignal) => {
    const cleanName = stripConstructionPrefix(signal.signalName);
    const stationType = inferStationTypeFromSignal(signal.signalName);
    addManualInstallation({
      stationName: cleanName,
      systemName: systemName,
      systemAddress: signal.systemAddress,
      stationType,
      sourceSignalName: signal.signalName,
    });
  };

  const handleRemoveManualInstallation = (id: string) => removeManualInstallation(id);

  const handleChangeType = (station: DisplayStation, newType: string) => {
    if (station._isManualInstallation && station._manualInstallationId) {
      updateManualInstallation(station._manualInstallationId, { stationType: newType });
    } else if (station._isFromCompletedProject && station._projectId) {
      updateProject(station._projectId, { completedStationType: newType });
    } else if (station._isFromFSS) {
      addManualInstallation({
        stationName: station.stationName,
        systemName: systemName,
        systemAddress: station.systemAddress,
        stationType: newType,
        sourceSignalName: null,
      });
      hideInstallation(systemName, station.stationName);
    } else if (station.marketId && station.marketId !== 0) {
      // Real known station from journal — update type override
      updateStationType(station.marketId, newType, {
        stationName: station.stationName,
        systemName: systemName,
        systemAddress: station.systemAddress,
      });
    }
    setEditingType(null);
  };

  const handleHideFSSInstallation = (stationName: string) => hideInstallation(systemName, stationName);

  const handleSetBody = (station: DisplayStation, body: string) => {
    // Try knownStations first (by marketId), fall back to name-based overrides
    if (station.marketId && station.marketId !== 0) {
      const exists = knownStations[station.marketId];
      if (exists) {
        updateStationBody(station.marketId, body);
        return;
      }
    }
    // Fallback for stations not in knownStations (completed projects, FSS, manual, etc.)
    setStationBodyOverride(systemName, station.stationName, body);
  };

  const handleStartRename = (station: DisplayStation) => {
    setRenamingStation(station.stationName);
    setRenameValue(station.stationName);
  };

  const handleConfirmRename = (station: DisplayStation) => {
    const newName = renameValue.trim();
    if (!newName || newName === station.stationName) { setRenamingStation(null); return; }
    if (station._isManualInstallation && station._manualInstallationId) {
      updateManualInstallation(station._manualInstallationId, { stationName: newName });
    } else if (station._isFromCompletedProject && station._projectId) {
      updateProject(station._projectId, { completedStationName: newName });
    } else if (station._isFromFSS) {
      addManualInstallation({ stationName: newName, systemName, systemAddress: station.systemAddress, stationType: station.stationType, sourceSignalName: null });
      hideInstallation(systemName, station.stationName);
    }
    setRenamingStation(null);
  };

  if (!systemName) {
    return (
      <div className="py-10 text-center">
        <p className="text-muted-foreground">No system specified.</p>
        <Link to="/" className="text-primary hover:underline mt-2 inline-block">{'\u2190'} Back to Dashboard</Link>
      </div>
    );
  }

  // --- Hero data ---
  const tier = getSystemTier(totalInstalled);
  const progress = getTierProgress(totalInstalled);
  const scoutScore = scoutData?.score?.total ?? null;
  const bodyString = scoutData?.bodyString;
  const bodyCount = system?.bodyCount || scoutData?.score?.bodyCount;

  return (
    <div>
      {/* Hero Header */}
      <div className={`mb-6 rounded-xl border-2 ${tier.borderClass} ${tier.bgGradient} p-6`}>
        <div className="flex items-center gap-3 mb-3">
          <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">{'\u2190'} Dashboard</Link>
          <Link to={`/system-view?system=${encodeURIComponent(systemName)}`} className="text-sm text-cyan-400 hover:text-cyan-300">{'\u2604\uFE0F'} System View</Link>
        </div>

        {/* Top row: tier badge + name + score */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <span className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-bold ${tier.badgeBg} ${tier.badgeText}`}>
              <span>{tier.icon}</span>
              <span>{tier.label}</span>
            </span>
            <div>
              <h2 className="text-2xl font-bold text-foreground">{systemName}</h2>
              {system && (
                <div className="flex items-center gap-3 mt-1 text-sm">
                  {system.economy && system.economy !== 'Unknown' && (
                    <span className="text-primary">
                      {system.economy}
                      {system.secondEconomy && <span className="text-muted-foreground"> / {system.secondEconomy}</span>}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          {scoutScore !== null ? (
            <div className="text-right">
              <span className={`text-3xl font-bold ${scoutScore === 0 ? 'text-muted-foreground' : scoreColorClass(scoutScore)}`}>{scoutScore}</span>
              <div className="text-xs text-muted-foreground">{scoutScore === 0 ? 'No qualifying bodies' : 'Scout Score'}</div>
            </div>
          ) : (
            <div className="text-right">
              <span className="text-3xl font-bold text-muted-foreground" title="Not scored yet — click Score Colonies on dashboard">?</span>
              <div className="text-xs text-muted-foreground">Not scored</div>
            </div>
          )}
        </div>

        {/* Stats row */}
        <div className="flex flex-wrap items-center gap-4 text-sm mb-3">
          <EditablePopulation systemName={systemName} journalPopulation={system?.population ?? 0} />
          {system?.visitCount != null && system.visitCount > 0 && (
            <span className="text-muted-foreground" title={`Jumped into this system ${system.visitCount} time${system.visitCount !== 1 ? 's' : ''}`}>
              {'\u{1F6EC}'} <span className="text-foreground font-medium">{system.visitCount} visits</span>
            </span>
          )}
          {bodyCount != null && bodyCount > 0 && (
            <span className="text-muted-foreground">
              Bodies: <span className="text-foreground font-medium">{bodyCount}</span>
            </span>
          )}
          {missionIncome != null && missionIncome.credits > 0 && (
            <span
              className="text-muted-foreground"
              title={`${missionIncome.missions} completed mission${missionIncome.missions === 1 ? '' : 's'} delivered here`}
            >
              {'\u{1F4B0}'}{' '}
              <span className="text-amber-400 font-medium">
                {missionIncome.credits >= 1_000_000_000
                  ? `${(missionIncome.credits / 1e9).toFixed(2)}B`
                  : missionIncome.credits >= 1_000_000
                  ? `${Math.round(missionIncome.credits / 1e6)}M`
                  : `${Math.round(missionIncome.credits / 1e3)}K`}
              </span>
              <span className="text-xs text-muted-foreground/60 ml-1">
                from {missionIncome.missions} mission{missionIncome.missions === 1 ? '' : 's'}
              </span>
            </span>
          )}
          {system?.coordinates && (
            <span className="text-muted-foreground/60 text-xs">
              ({system.coordinates.x.toFixed(1)}, {system.coordinates.y.toFixed(1)}, {system.coordinates.z.toFixed(1)})
            </span>
          )}
          {/* Data source indicator */}
          <button
            onClick={() => setShowDataSources((v) => !v)}
            className="text-muted-foreground/40 text-xs hover:text-muted-foreground transition-colors ml-auto"
            title="Show data sources"
          >
            {'\u{1F50D}'} data
          </button>
        </div>
        {/* Data source debug panel */}
        {showDataSources && (
          <div className="mb-3 text-[11px] bg-black/30 rounded-lg px-3 py-2 font-mono text-muted-foreground/70 space-y-0.5">
            <div><span className="text-muted-foreground">knownSystem:</span> addr={system?.systemAddress ?? 'none'} coords={system?.coordinates ? 'yes' : 'NO'} pop={system?.population ?? '?'} econ={system?.economy ?? '?'} body#={system?.bodyCount ?? '?'} visits={system?.visitCount ?? '?'} seen={system?.lastSeen?.slice(0, 10) ?? '?'}</div>
            <div><span className="text-muted-foreground">scoutedSystem:</span> {scoutData ? `score=${scoutData.score.total} bodies=${scoutData.score.bodyCount} fromJournal=${scoutData.fromJournal ?? false} coords=${scoutData.coordinates ? 'yes' : 'no'} cachedBodies=${scoutData.cachedBodies?.length ?? 0}` : 'none'}</div>
            <div><span className="text-muted-foreground">commanderPos:</span> {commanderPosition ? `${commanderPosition.systemName} (${commanderPosition.coordinates.x.toFixed(1)}, ${commanderPosition.coordinates.y.toFixed(1)}, ${commanderPosition.coordinates.z.toFixed(1)})` : 'unknown'}</div>
          </div>
        )}

        {/* Body string (scouting compact view) — hide if it's just dashes (no qualifying bodies) */}
        {bodyString && !/^\S+:\s*\u2014$/.test(bodyString.trim()) && bodyString.trim() !== '\u2014' && (
          <div className="mb-3 text-sm bg-black/20 rounded-lg px-3 py-2 font-mono">
            {bodyString}
          </div>
        )}

        {/* What you built here — the headline. Category detail sits beneath it, smaller. */}
        <div className="flex flex-wrap gap-4 items-baseline mb-2">
          {builtCount > 0 && (
            <span className="inline-flex items-baseline gap-2">
              <span className="text-3xl font-bold text-amber-400 tabular-nums leading-none">{builtCount}</span>
              <span className="text-sm text-foreground">built</span>
            </span>
          )}
          {activeProjects.length > 0 && (
            <span className="inline-flex items-baseline gap-2" title="Construction sites still standing">
              <span className="text-2xl font-bold text-primary tabular-nums leading-none">{activeProjects.length}</span>
              <span className="text-sm text-muted-foreground">under construction</span>
            </span>
          )}
        </div>


        {/* Build planner toolbar */}
        <div className="flex flex-wrap gap-2 items-center mb-3">
          <button
            onClick={() => setShowRecommender(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-secondary/30 hover:bg-secondary/50 text-secondary-foreground text-xs font-medium transition-colors"
            title="Find an installation that produces a specific commodity for this system"
          >
            <span>{'\u{1F50E}'}</span>
            <span>Find installation for commodity…</span>
          </button>
        </div>

        {/* Tier progress bar */}
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-muted-foreground">
              {progress.isMaxTier ? (
                <span className="text-amber-400 font-medium">{tier.icon} Max Tier</span>
              ) : (
                <>{totalInstalled}/{progress.nextThreshold} installations to {progress.nextLabel}</>
              )}
            </span>
            <span className="text-muted-foreground font-medium">Tier {tier.tier}: {tier.label}</span>
          </div>
          <div className="w-full bg-black/30 rounded-full h-2">
            <div
              className="h-2 rounded-full transition-all"
              style={{
                width: `${Math.min(progress.progress * 100, 100)}%`,
                background: progress.isMaxTier
                  ? 'linear-gradient(90deg, #f59e0b, #f97316)'
                  : 'var(--color-secondary)',
              }}
            />
          </div>
        </div>

        {/* System gallery */}
        <div className="mt-4">
          <ImageGallery galleryKey={galleryKey(systemName)} title={`${'\u{1F4F7}'} System Screenshots`} />
        </div>

        {/* F10 shots no Record-this-spot claimed (1.63.2). They used to be filed into the pictures of the
            nearest body the journal named; now they wait here, one click from being a picture of the place. */}
        <ImageGallery galleryKey={f10RollKey(systemName)} title="F10 shots taken here" roll systemName={systemName} />

        {/* No portrait of the system itself — so show what WAS photographed here. The pictures
            already exist against individual bodies and stations; without this they are invisible
            from the system page and it reads as though nothing was ever shot here. */}
        <EntityMontage systemName={systemName} id64={id64} />

        {!system && (
          <p className="text-sm text-muted-foreground mt-3">
            No journal data available for this system yet. Sync from journal to populate.
          </p>
        )}
      </div>

      {/* Tab Navigation */}
      <div className="flex items-center gap-1 mb-6 border-b border-border">
        <button
          onClick={() => setActiveTab('installations')}
          className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
            activeTab === 'installations'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          {'\u{1F6F0}'} Installations ({systemStations.length})
        </button>
        <button
          onClick={() => setActiveTab('bodies')}
          className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
            activeTab === 'bodies'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          {'\u{1F30D}'} Bodies {bodyCount ? `(${bodyCount})` : ''}
        </button>
        <button
          onClick={() => setActiveTab('expansion')}
          className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
            activeTab === 'expansion'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          {'\u{1F52D}'} Nearby Candidates
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'expansion' ? (
        <NearbyExpansionTab
          systemName={systemName}
          refCoords={system?.coordinates ?? scoutData?.coordinates ?? (id64 ? journalExplorationCache[id64]?.coordinates : null) ?? systemProjects.find(p => p.systemInfo?.coordinates)?.systemInfo?.coordinates ?? null}
        />
      ) : activeTab === 'installations' ? (
        <InstallationsTab
          systemName={systemName}
          visibleStations={visibleStations}
          systemStations={systemStations}
          largePadCount={largePadCount}
          largePadsOnly={largePadsOnly}
          setLargePadsOnly={setLargePadsOnly}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          expandedStation={expandedStation}
          setExpandedStation={setExpandedStation}
          renamingStation={renamingStation}
          renameValue={renameValue}
          setRenameValue={setRenameValue}
          editingType={editingType}
          setEditingType={setEditingType}
          settings={settings}
          activeProjects={activeProjects}
          constructionSignals={constructionSignals}
          signalResolution={signalResolution}
          onStartRename={handleStartRename}
          onConfirmRename={handleConfirmRename}
          onChangeType={handleChangeType}
          onHideFSS={handleHideFSSInstallation}
          onAddAsInstallation={handleAddAsInstallation}
          onRemoveManual={handleRemoveManualInstallation}
          setRenamingStation={setRenamingStation}
          bodyNames={bodyNames}
          onSetBody={handleSetBody}
          stationBodyMap={stationBodyMap}
          journalBodyMap={journalBodyMap}
          stationBodyOverrides={stationBodyOverrides}
          populationEstimate={populationEstimate}
        />
      ) : (
        <SystemBodiesTab
          systemName={systemName}
          id64={id64}
          systemAddress={systemAddress}
        />
      )}

      {/* Factions — below the installations (1.60.35); the guide is its own page */}
      {systemFactionsEntry && systemFactionsEntry.factions.length > 0 && (
        <div className="mb-3 bg-card border border-border rounded-lg px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
            <div className="text-sm font-semibold text-foreground">
              Factions
              <Link to={`/factions?system=${encodeURIComponent(systemName)}`} className="ml-2 text-xs font-normal text-primary hover:underline" title="Sell here, buy here, loops, mining and mined-sale evidence per faction">faction guide {'\u2192'}</Link>
              {systemFactionsEntry.controlling && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {systemFactionsEntry.controlling.name} controls the system{systemFactionsEntry.controlling.state ? ` \u00b7 ${systemFactionsEntry.controlling.state}` : ''}
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground/70">
              as of {systemFactionsEntry.updatedAt.slice(0, 10)}{systemFactionsEntry.security ? ` \u00b7 ${systemFactionsEntry.security}` : ''}
            </div>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {systemFactionsEntry.factions.map((fx) => {
                const trend = influenceTrend(systemFactionsEntry, fx.name);
                const band = reputationBand(fx.reputation);
                const stateLabel = factionStatesLabel(fx);
                const pending = fx.pending.length ? `pending ${fx.pending.join(', ')}` : '';
                const recovering = fx.recovering.length ? `recovering ${fx.recovering.join(', ')}` : '';
                return (
                  <tr key={fx.name} className="border-t border-border/40">
                    <td className="py-1.5 pr-3">
                      <button
                        type="button"
                        onClick={() => setFactionPriorities(systemName, starredFactions.includes(fx.name) ? starredFactions.filter((n) => n !== fx.name) : [...starredFactions, fx.name])}
                        className={`mr-1.5 text-base leading-none ${starredFactions.includes(fx.name) ? 'text-amber-400' : 'text-muted-foreground/50 hover:text-amber-300'}`}
                        title={starredFactions.includes(fx.name) ? 'Starred — project sourcing in this system prefers its stations. Click to unstar.' : 'Star — project sourcing in this system will prefer its stations'}
                      >{starredFactions.includes(fx.name) ? '\u2605' : '\u2606'}</button>
                      <span className="text-foreground">{fx.name}</span>
                      {fx.squadron && <span className="ml-1.5 text-[10px] uppercase tracking-wide bg-primary/20 text-primary px-1 py-0.5 rounded">squadron</span>}
                      <div className="text-xs text-muted-foreground/70">{[fx.government, fx.allegiance].filter(Boolean).join(' \u00b7 ')}</div>
                    </td>
                    <td
                      className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap"
                      title={trend && trend.previous != null ? `${formatInfluence(trend.previous)} on ${(trend.previousAt ?? '').slice(0, 10)}` : 'No earlier reading to compare with'}
                    >
                      {formatInfluence(fx.influence)}
                      {trend && trend.arrow && <span className={`ml-1 ${trend.arrow === '\u25B2' ? 'text-emerald-400' : 'text-red-400'}`}>{trend.arrow}</span>}
                    </td>
                    <td className="py-1.5 pr-3 text-xs text-muted-foreground">{[stateLabel, pending, recovering].filter(Boolean).join(' \u00b7 ') || '\u2014'}</td>
                    <td className="py-1.5 text-right text-xs text-muted-foreground whitespace-nowrap">{band ?? ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}


      {showRecommender && (
        <CommodityRecommendationModal
          systemName={systemName}
          id64={id64}
          stations={systemStations.map((s) => ({
            stationName: s.stationName,
            stationType: s.stationType,
            installationTypeId: journalTypeToInstallationId(s.stationType),
            body: s.body || journalBodyMap[s.stationName.toLowerCase()] || stationBodyMap[s.stationName.toLowerCase()] || stationBodyOverrides[`${systemName.toLowerCase()}|${s.stationName.toLowerCase()}`] || null,
            economies: s.economies?.map((e) => ({
              name: e.name,
              nameLocalised: e.nameLocalised,
              proportion: e.proportion,
            })),
          }))}
          onClose={() => setShowRecommender(false)}
        />
      )}
    </div>
  );
}

// --- Installations Tab (extracted from original page) ---
interface InstallationsTabProps {
  systemName: string;
  visibleStations: DisplayStation[];
  systemStations: DisplayStation[];
  largePadCount: number;
  largePadsOnly: boolean;
  setLargePadsOnly: (v: boolean) => void;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  expandedStation: number | null;
  setExpandedStation: (v: number | null) => void;
  renamingStation: string | null;
  renameValue: string;
  setRenameValue: (v: string) => void;
  editingType: string | null;
  setEditingType: (v: string | null) => void;
  settings: { myFleetCarrier: string; squadronCarrierCallsigns: string[] };
  activeProjects: { id: string; name: string; stationName: string; stationType: string; commodities: { requiredQuantity: number; providedQuantity: number }[] }[];
  constructionSignals: { signal: FSSSignal; count: number }[];
  signalResolution: Map<string, { type: 'manual'; installationName: string; installationId: string } | { type: 'auto'; installationName: string }>;
  onStartRename: (station: DisplayStation) => void;
  onConfirmRename: (station: DisplayStation) => void;
  onChangeType: (station: DisplayStation, newType: string) => void;
  onHideFSS: (stationName: string) => void;
  onAddAsInstallation: (signal: FSSSignal) => void;
  onRemoveManual: (id: string) => void;
  setRenamingStation: (v: string | null) => void;
  bodyNames: string[];
  onSetBody: (station: DisplayStation, body: string) => void;
  stationBodyMap: Record<string, string>;
  journalBodyMap: Record<string, string>;
  stationBodyOverrides: Record<string, string>;
  populationEstimate: { result: PopulationEstimateResult; fromSpansh: number };
}

type SortKey = 'name' | 'type' | 'body' | 'dist' | 'pop' | 'pads' | 'economy' | 'visits' | 'lastSeen';
type SortDir = 'asc' | 'desc';

function InstallationsTab({
  systemName,
  visibleStations,
  systemStations,
  largePadCount,
  largePadsOnly,
  setLargePadsOnly,
  searchQuery,
  setSearchQuery,
  expandedStation,
  setExpandedStation,
  renamingStation,
  renameValue,
  setRenameValue,
  editingType,
  setEditingType,
  settings,
  activeProjects,
  constructionSignals,
  signalResolution,
  onStartRename,
  onConfirmRename,
  onChangeType,
  onHideFSS,
  onAddAsInstallation,
  onRemoveManual,
  setRenamingStation,
  bodyNames,
  onSetBody,
  stationBodyMap,
  journalBodyMap,
  stationBodyOverrides,
  populationEstimate,
}: InstallationsTabProps) {
  const [editingBody, setEditingBody] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const resolveBody = (station: DisplayStation) => {
    const overrideKey = `${systemName.toLowerCase()}|${station.stationName.toLowerCase()}`;
    return station.body || journalBodyMap[station.stationName.toLowerCase()] || stationBodyMap[station.stationName.toLowerCase()] || stationBodyOverrides[overrideKey] || '';
  };

  const sortedStations = useMemo(() => {
    const arr = [...visibleStations];
    const dir = sortDir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      switch (sortKey) {
        case 'name': return dir * a.stationName.localeCompare(b.stationName);
        case 'type': return dir * a.stationType.localeCompare(b.stationType);
        case 'body': return dir * resolveBody(a).localeCompare(resolveBody(b));
        case 'dist': {
          const aDist = a.distFromStarLS ?? 9999999;
          const bDist = b.distFromStarLS ?? 9999999;
          return dir * (aDist - bDist);
        }
        case 'pop': {
          const aP = populationEstimate.result.byKey[a.stationName.toLowerCase()]?.estimate ?? -1;
          const bP = populationEstimate.result.byKey[b.stationName.toLowerCase()]?.estimate ?? -1;
          return dir * (aP - bP);
        }
        case 'pads': {
          const aL = a.landingPads?.large ?? 0;
          const bL = b.landingPads?.large ?? 0;
          return dir * (aL - bL || (a.landingPads?.medium ?? 0) - (b.landingPads?.medium ?? 0));
        }
        case 'economy': {
          const aE = a.economies?.[0]?.nameLocalised ?? '';
          const bE = b.economies?.[0]?.nameLocalised ?? '';
          return dir * aE.localeCompare(bE);
        }
        case 'visits': return dir * ((a.visitCount ?? 0) - (b.visitCount ?? 0));
        case 'lastSeen': return dir * (a.lastSeen || '').localeCompare(b.lastSeen || '');
        default: return 0;
      }
    });
    return arr;
  }, [visibleStations, sortKey, sortDir, systemName, journalBodyMap, stationBodyMap, stationBodyOverrides, populationEstimate]);

  const SortHeader = ({ label, sortId, align = 'left' }: { label: string; sortId: SortKey; align?: 'left' | 'right' | 'center' }) => (
    <th
      className={`text-${align} px-4 py-3 cursor-pointer select-none hover:text-foreground transition-colors`}
      onClick={() => toggleSort(sortId)}
    >
      {label} {sortKey === sortId ? (sortDir === 'asc' ? '\u25B2' : '\u25BC') : ''}
    </th>
  );

  return (
    <>
      {/* Installations Table */}
      <div className="mb-8">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <h3 className="text-lg font-semibold text-muted-foreground">
              Known Installations ({systemStations.length})
            </h3>
            {systemStations.length > 5 && (
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search..."
                className="bg-muted border border-border rounded px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary w-36"
              />
            )}
          </div>
          <button
            onClick={() => setLargePadsOnly(!largePadsOnly)}
            className={`text-xs rounded border px-2 py-1 transition-colors ${
              largePadsOnly
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border text-muted-foreground hover:text-foreground'
            }`}
            title="Show only places a large ship can actually set down"
          >
            {'\u{1F6EC}'} Large pads only
            <span className="ml-1.5 tabular-nums opacity-70">{largePadCount}</span>
          </button>
        </div>
        {visibleStations.length > 0 ? (
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border text-sm text-muted-foreground">
                  <SortHeader label="Installation" sortId="name" />
                  <SortHeader label="Type" sortId="type" />
                  <SortHeader label="Body" sortId="body" />
                  <SortHeader label="Dist (Ls)" sortId="dist" align="right" />
                  <SortHeader label="Est. pop" sortId="pop" align="right" />
                  <SortHeader label="Pad" sortId="pads" align="center" />
                  <SortHeader label="Economy" sortId="economy" />
                  <SortHeader label="Visits" sortId="visits" align="center" />
                  <SortHeader label="Last Visit" sortId="lastSeen" align="right" />
                  <th className="text-right px-4 py-3 w-10"></th>
                </tr>
              </thead>
              <tbody>
                {sortedStations.map((station, idx) => {
                  const isExpanded = expandedStation === station.marketId && station.marketId !== 0;
                  const canExpand = station.marketId !== 0 && !station._isFromFSS;
                  const fcOwnership = isFleetCarrier(station.stationType, station.marketId)
                    ? (settings.myFleetCarrier && station.stationName === settings.myFleetCarrier ? 'mine'
                      : settings.squadronCarrierCallsigns.includes(station.stationName) ? 'squadron'
                      : 'other')
                    : null;

                  return (
                    <Fragment key={station.marketId || `synthetic-${idx}`}>
                      {/* Summary row */}
                      <tr
                        className={`border-t border-border/50 hover:bg-muted/30 cursor-pointer ${isExpanded ? 'bg-muted/20' : ''}`}
                        onClick={() => canExpand && setExpandedStation(isExpanded ? null : station.marketId)}
                      >
                        <td className="px-4 py-3 text-sm">
                          <div className="flex items-center gap-2">
                            {renamingStation === station.stationName ? (
                              <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); onConfirmRename(station); }}>
                                <input type="text" value={renameValue} onChange={(e) => setRenameValue(e.target.value)}
                                  className="bg-muted border border-border rounded px-2 py-0.5 text-sm text-foreground w-48" autoFocus
                                  onBlur={() => setRenamingStation(null)}
                                  onKeyDown={(e) => { if (e.key === 'Escape') setRenamingStation(null); }} />
                                <button type="submit" className="text-xs text-progress-complete hover:underline" onMouseDown={(e) => e.preventDefault()}>{'\u2713'}</button>
                              </form>
                            ) : (
                              <span className="font-medium text-foreground">{station.stationName}</span>
                            )}
                            {fcOwnership === 'mine' && <span className="text-xs bg-primary/20 text-primary px-1.5 py-0.5 rounded">My FC</span>}
                            {fcOwnership === 'squadron' && <span className="text-xs bg-secondary/20 text-secondary px-1.5 py-0.5 rounded">Squadron</span>}
                          </div>
                          {station.faction && <div className="text-xs text-muted-foreground mt-0.5">{station.faction}</div>}
                        </td>
                        <td className="px-4 py-3 text-sm">
                          {editingType === station.stationName ? (
                            <select value={station.stationType} onChange={(e) => onChangeType(station, e.target.value)}
                              onBlur={() => setEditingType(null)} autoFocus
                              className="bg-muted border border-border rounded px-1 py-0.5 text-xs text-foreground focus:outline-none focus:border-primary">
                              <optgroup label="Orbital">
                                {INSTALLATION_TYPE_OPTIONS.filter((t) => t.group === 'Orbital').map((t) => (<option key={t.value} value={t.value}>{t.label}</option>))}
                              </optgroup>
                              <optgroup label="Surface">
                                {INSTALLATION_TYPE_OPTIONS.filter((t) => t.group === 'Surface').map((t) => (<option key={t.value} value={t.value}>{t.label}</option>))}
                              </optgroup>
                            </select>
                          ) : (
                            <span className="cursor-pointer hover:text-primary"
                              onClick={(e) => { e.stopPropagation(); setEditingType(station.stationName); }}
                              title="Click to change type">
                              <StationTypeIcon stationType={station.stationType} showLabel />
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm">
                          {(() => {
                            const isFC = isFleetCarrier(station.stationType, station.marketId);
                            // Fleet carriers move around — don't show body assignment
                            if (isFC) return <span className="text-muted-foreground/40 text-xs">—</span>;
                            const resolvedBody = resolveBody(station);
                            if (editingBody === station.stationName && bodyNames.length > 0) {
                              return (
                                <select
                                  value={resolvedBody}
                                  onChange={(e) => { e.stopPropagation(); if (e.target.value) onSetBody(station, e.target.value); setEditingBody(null); }}
                                  onBlur={() => setEditingBody(null)}
                                  onClick={(e) => e.stopPropagation()}
                                  autoFocus
                                  className="bg-muted border border-border rounded px-1 py-0.5 text-xs text-foreground focus:outline-none focus:border-primary max-w-[140px]"
                                >
                                  <option value="">Assign body...</option>
                                  {bodyNames.map((name) => (
                                    <option key={name} value={name}>{shortenBodyForDropdown(name, systemName)}</option>
                                  ))}
                                </select>
                              );
                            }
                            if (resolvedBody) {
                              return (
                                <span
                                  className={`font-medium cursor-pointer hover:text-primary ${station.body ? 'text-foreground' : 'text-primary/70'}`}
                                  onClick={(e) => { e.stopPropagation(); setEditingBody(station.stationName); }}
                                  title={`${capitalizeBodyName(resolvedBody)} — click to change body`}
                                >
                                  {/* System name stripped: it is the context of the entire page, so
                                      repeating it on every row is noise. Full name is in the tooltip. */}
                                  {capitalizeBodyName(shortenBodyForDropdown(resolvedBody, systemName))}
                                </span>
                              );
                            }
                            if (bodyNames.length > 0) {
                              return (
                                <span
                                  className="text-muted-foreground/60 cursor-pointer hover:text-primary text-xs"
                                  onClick={(e) => { e.stopPropagation(); setEditingBody(station.stationName); }}
                                >Assign...</span>
                              );
                            }
                            return <span className="text-muted-foreground/40">-</span>;
                          })()}
                        </td>
                        <td className="px-4 py-3 text-sm text-right tabular-nums">
                          {station.distFromStarLS !== null
                            ? station.distFromStarLS >= 1000
                              ? `${(station.distFromStarLS / 1000).toFixed(1)}k`
                              : Math.round(station.distFromStarLS).toLocaleString()
                            : <span className="text-muted-foreground">-</span>}
                        </td>
                        <td className="px-4 py-3 text-sm text-right tabular-nums">
                          {(() => {
                            // Proportional estimate (1.60.20) — the facility mix applied to the system total; never a game figure.
                            const est = populationEstimate.result.byKey[station.stationName.toLowerCase()];
                            if (!est || est.estimate == null) return <span className="text-muted-foreground/40">{'\u2014'}</span>;
                            const r = populationEstimate.result;
                            const heldNote = est.held ? ` Held at its highest figure${est.held.at ? ` (${new Date(est.held.at).toLocaleDateString()})` : ''}; the current share would give ${formatEstimatedPopulation(est.split)}.` : '';
                            const title = `Share of the system's ${formatEstimatedPopulation(r.population)}: ${est.basis}. ${r.counted} ${r.counted === 1 ? 'facility' : 'facilities'} counted${populationEstimate.fromSpansh ? ` (${populationEstimate.fromSpansh} from Spansh)` : ''}.${heldNote} Proportional estimate from the facility mix, not a game figure; a figure never goes down.`;
                            return <span title={title}>{formatEstimatedPopulation(est.estimate)}</span>;
                          })()}
                        </td>
                        <td className="px-4 py-3 text-sm text-center">
                          {station.landingPads ? (() => {
                            // Largest pad is the answer to the only question usually being asked —
                            // can the big ship land. The full breakdown stays in the tooltip.
                            // Counts are deliberately not shown — small pads are irrelevant to this
                            // commander and the number of large ones changes no decision. Only the
                            // largest pad matters: can the big ship set down here or not.
                            const { large, medium, small } = station.landingPads;
                            const biggest = large > 0 ? 'L' : medium > 0 ? 'M' : small > 0 ? 'S' : null;
                            return (
                              <span
                                className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded border ${
                                  biggest === 'L' ? 'text-primary border-primary/40 bg-primary/10'
                                  : biggest === 'M' ? 'text-amber-400 border-amber-500/30'
                                  : biggest === 'S' ? 'text-muted-foreground border-border'
                                  : 'text-muted-foreground border-transparent'
                                }`}
                                title={biggest ? `Largest pad: ${biggest}` : 'No landing pads'}
                              >
                                {biggest ?? '-'}
                              </span>
                            );
                          })() : <span className="text-muted-foreground" title="No landing pads recorded">-</span>}
                        </td>
                        <td className="px-4 py-3 text-sm">
                          {station.economies.length > 0 ? (
                            <span>
                              {station.stationType === 'OnFootSettlement' && (
                                <span className="text-primary/70 text-xs mr-1">
                                  {(station.economies[0].nameLocalised || station.economies[0].name).replace(/\$economy_|\;/g, '')}
                                </span>
                              )}
                              {station.stationType !== 'OnFootSettlement' && (station.economies[0].nameLocalised || station.economies[0].name)}
                              {station.stationType === 'OnFootSettlement' && 'Settlement'}
                            </span>
                          ) : <span className="text-muted-foreground">-</span>}
                        </td>
                        <td className="px-4 py-3 text-sm text-center">
                          {station.visitCount && station.visitCount > 0 ? (
                            <span className="text-foreground font-medium">{station.visitCount}</span>
                          ) : <span className="text-muted-foreground">-</span>}
                        </td>
                        <td className="px-4 py-3 text-sm text-right text-muted-foreground tabular-nums">
                          {station.lastSeen ? (() => {
                            // Months since, not a date. "14 mo" says a station has gone cold; a
                            // date makes you do the arithmetic yourself every time you read it.
                            const then = new Date(station.lastSeen).getTime();
                            if (!Number.isFinite(then)) return '-';
                            const months = Math.floor((Date.now() - then) / 2_629_800_000); // avg month
                            const label = months < 1 ? 'this month' : `${months} mo`;
                            return (
                              <span
                                className={months >= 12 ? 'text-amber-500/80' : undefined}
                                title={new Date(station.lastSeen).toLocaleDateString()}
                              >
                                {label}
                              </span>
                            );
                          })() : '-'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {(station._isFromFSS || station._isManualInstallation || station._isFromCompletedProject) && (
                              <button onClick={(e) => { e.stopPropagation(); onStartRename(station); }}
                                className="text-xs text-muted-foreground hover:text-foreground transition-colors" title="Rename installation">
                                {'\u270E'}
                              </button>
                            )}
                            {station._isManualInstallation && station._manualInstallationId && (
                              <button onClick={(e) => { e.stopPropagation(); if (confirm('Remove this installation?')) onRemoveManual(station._manualInstallationId!); }}
                                className="text-xs text-destructive/50 hover:text-destructive transition-colors" title="Remove installation">
                                {'\u2715'}
                              </button>
                            )}
                            {station._isFromFSS && (
                              <button onClick={(e) => { e.stopPropagation(); if (confirm('Hide this installation?')) onHideFSS(station.stationName); }}
                                className="text-xs text-destructive/50 hover:text-destructive transition-colors" title="Hide this installation">
                                {'\u2715'}
                              </button>
                            )}
                            {canExpand && (
                              <span className="text-xs text-muted-foreground/50">{isExpanded ? '\u25B2' : '\u25BC'}</span>
                            )}
                          </div>
                        </td>
                      </tr>
                      {/* Expanded detail row */}
                      {isExpanded && (
                        <tr className="bg-muted/10 border-t-0" onClick={(e) => e.stopPropagation()}>
                          <td colSpan={10} className="px-0 py-0">
                            <div className="border-t border-primary/20 mx-4" />
                            <div className="px-6 py-5">
                              {/* Station header + location bar */}
                              <div className="flex flex-wrap items-start gap-4 mb-4">
                                <div className="flex items-center gap-3 flex-1 min-w-0">
                                  <StationTypeIcon stationType={station.stationType} className="text-xl" />
                                  <div>
                                    <h4 className="text-base font-bold text-foreground">{station.stationName}</h4>
                                    {station.faction && <div className="text-xs text-muted-foreground">{station.faction}</div>}
                                    {station.representative?.name && (
                                      <div className="text-xs text-muted-foreground mt-0.5">
                                        Representative: <span className="text-foreground">{[station.representative.title, station.representative.name].filter(Boolean).join(' ')}</span>
                                        {station.representative.greeting && <span className="italic"> — “{station.representative.greeting}”</span>}
                                        <span className="text-muted-foreground/60"> · from your screenshot, {new Date(station.representative.seenAt).toLocaleDateString()}</span>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Location info — prominent */}
                                <div className="flex flex-wrap items-center gap-3">
                                  {(() => {
                                    const detailBody = resolveBody(station);
                                    if (!detailBody) return null;
                                    const isFromSpansh = !station.body && !journalBodyMap[station.stationName.toLowerCase()] && !stationBodyOverrides[`${systemName.toLowerCase()}|${station.stationName.toLowerCase()}`];
                                    return (
                                      <div className="bg-primary/10 border border-primary/30 rounded-lg px-3 py-1.5 text-sm">
                                        <span className="text-muted-foreground text-xs">Body </span>
                                        <span className="text-primary font-bold">{capitalizeBodyName(detailBody)}</span>
                                        {isFromSpansh && <span className="text-muted-foreground/50 text-xs ml-1">(Spansh)</span>}
                                      </div>
                                    );
                                  })()}
                                  {(() => {
                                    const dist = station.distFromStarLS;
                                    if (dist === null) return null;
                                    return (
                                      <div className="bg-card border border-border rounded-lg px-3 py-1.5 text-sm">
                                        <span className="text-foreground font-bold">{dist.toFixed(1)}</span>
                                        <span className="text-muted-foreground text-xs"> Ls</span>
                                      </div>
                                    );
                                  })()}
                                  {station.landingPads && (
                                    <div className="bg-card border border-border rounded-lg px-3 py-1.5 font-mono text-sm">
                                      <span className="text-primary font-bold">{station.landingPads.large}L</span>
                                      {' '}<span className="text-foreground">{station.landingPads.medium}M</span>
                                      {' '}<span className="text-muted-foreground">{station.landingPads.small}S</span>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {(() => {
                                const resolved = resolveBody(station);
                                if (resolved && bodyNames.length === 0) return null;
                                if (!resolved && bodyNames.length === 0) return null;
                                return (
                                  <div className="mb-4 flex items-center gap-3">
                                    {!resolved && <span className="text-xs text-muted-foreground/60 italic">Body unknown</span>}
                                    {bodyNames.length > 0 && (
                                      <select
                                        value={resolved}
                                        onChange={(e) => { if (e.target.value) onSetBody(station, e.target.value); }}
                                        className="bg-muted border border-border rounded px-2 py-1 text-xs text-foreground focus:outline-none focus:border-primary"
                                      >
                                        <option value="">Assign body...</option>
                                        {bodyNames.map((name) => (
                                          <option key={name} value={name}>{shortenBodyForDropdown(name, systemName)}</option>
                                        ))}
                                      </select>
                                    )}
                                  </div>
                                );
                              })()}

                              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                                {/* Gallery — takes most of the space */}
                                <div className="md:col-span-7">
                                  <ImageGallery galleryKey={galleryKey(systemName, 'station', station.stationName)} />
                                </div>

                                {/* Economy + Services — condensed sidebar */}
                                <div className="md:col-span-5 space-y-3">
                                  {station.economies.length > 0 && (() => {
                                    const totalProportion = station.economies.reduce((s, e) => s + e.proportion, 0);
                                    const scale = totalProportion > 0 ? 1 / totalProportion : 1;
                                    return (
                                      <div>
                                        <div className="text-xs font-semibold text-muted-foreground mb-1.5">Economy</div>
                                        <div className="space-y-1">
                                          {station.economies.map((econ, i) => {
                                            const pct = econ.proportion * scale * 100;
                                            return (
                                              <div key={i} className="flex items-center gap-2">
                                                <span className="text-xs text-foreground flex-1 truncate">{econ.nameLocalised || econ.name}</span>
                                                <div className="w-16 bg-muted rounded-full h-1">
                                                  <div className="h-1 rounded-full bg-primary transition-all" style={{ width: `${Math.min(pct, 100)}%` }} />
                                                </div>
                                                <span className="text-xs text-muted-foreground w-7 text-right">{pct.toFixed(0)}%</span>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {station.services.length > 0 && (
                                    <div>
                                      <div className="text-xs font-semibold text-muted-foreground mb-1.5">
                                        Services ({station.services.length})
                                      </div>
                                      <div className="flex flex-wrap gap-1">
                                        {station.services.map((svc) => (
                                          <span key={svc} className="text-[10px] bg-card border border-border/50 px-1.5 py-0.5 rounded text-muted-foreground">
                                            {formatServiceName(svc)}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  <div className="text-xs text-muted-foreground/60">
                                    Market ID: <span className="font-mono">{station.marketId}</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="bg-card border border-border rounded-lg p-6 text-center text-sm text-muted-foreground">
            No installations discovered yet. Dock at installations in this system and sync from journal.
          </div>
        )}
      </div>

      {/* Active Construction Projects */}
      {activeProjects.length > 0 && (
        <div className="mb-8">
          <h3 className="text-lg font-semibold text-muted-foreground mb-3">
            Active Construction ({activeProjects.length})
          </h3>
          <div className="space-y-2">
            {activeProjects.map((project) => {
              const totalReq = project.commodities.reduce((s, c) => s + c.requiredQuantity, 0);
              const totalProv = project.commodities.reduce((s, c) => s + c.providedQuantity, 0);
              const pct = totalReq > 0 ? totalProv / totalReq : 0;
              return (
                <Link key={project.id} to={`/projects/${project.id}`}
                  className="flex items-center justify-between bg-card border border-border rounded-lg px-4 py-3 hover:border-primary/50 transition-colors">
                  <div className="flex items-center gap-3">
                    {project.stationType && <StationTypeIcon stationType={project.stationType} />}
                    <div>
                      <span className="text-sm font-medium text-foreground">{cleanProjectName(project.name)}</span>
                      <span className="text-xs text-primary ml-2">{'\u{1F6A7}'} Active</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-32 bg-muted rounded-full h-2">
                      <div className="h-2 rounded-full" style={{
                        width: `${Math.min(pct * 100, 100)}%`,
                        backgroundColor: pct >= 1 ? 'var(--color-progress-complete)' : pct >= 0.75 ? 'var(--color-progress-high)' : pct >= 0.25 ? 'var(--color-progress-mid)' : 'var(--color-progress-low)',
                      }} />
                    </div>
                    <span className="text-xs text-muted-foreground w-12 text-right">{(pct * 100).toFixed(0)}%</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Construction Signals */}
      {constructionSignals.length > 0 && (
        <div className="mb-8">
          <h3 className="text-lg font-semibold text-muted-foreground mb-3">
            Construction Signals ({constructionSignals.length})
          </h3>
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border text-sm text-muted-foreground">
                  <th className="text-left px-4 py-3">Signal</th>
                  <th className="text-left px-4 py-3">Type</th>
                  <th className="text-right px-4 py-3">Last Seen</th>
                  <th className="text-right px-4 py-3 w-40">Actions</th>
                </tr>
              </thead>
              <tbody>
                {constructionSignals.map(({ signal, count }, i) => {
                  const resolution = signalResolution.get(signal.signalName);
                  const isResolved = !!resolution;
                  return (
                    <tr key={i} className={`border-t border-border/50 ${isResolved ? 'opacity-50' : ''}`}>
                      <td className="px-4 py-2 text-sm">
                        <span className="text-primary mr-1">{'\u{1F6E0}'}</span>
                        {signal.signalName}
                        {count > 1 && <span className="text-xs text-muted-foreground ml-2">({count} scans)</span>}
                        {resolution && (
                          <span className="text-xs text-progress-complete ml-2">
                            {'\u2192'} {resolution.installationName}
                            {resolution.type === 'auto' && <span className="text-muted-foreground ml-1">(auto)</span>}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-sm text-muted-foreground">{signal.signalType || '-'}</td>
                      <td className="px-4 py-2 text-sm text-right text-muted-foreground">{new Date(signal.timestamp).toLocaleDateString()}</td>
                      <td className="px-4 py-2 text-sm text-right">
                        {resolution?.type === 'manual' ? (
                          <button onClick={() => { if (confirm('Remove this mapping?')) onRemoveManual(resolution.installationId); }}
                            className="text-xs text-destructive/50 hover:text-destructive transition-colors" title="Remove mapping">
                            {'\u2715'} Remove
                          </button>
                        ) : resolution?.type === 'auto' ? (
                          <span className="text-xs text-progress-complete">{'\u2713'} Matched</span>
                        ) : (
                          <button onClick={() => onAddAsInstallation(signal)} className="text-xs text-primary hover:underline">+ Add as Installation</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
