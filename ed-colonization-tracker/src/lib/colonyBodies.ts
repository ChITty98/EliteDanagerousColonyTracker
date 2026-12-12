/**
 * The Materials page's "Colony bodies" tab (1.63.0) — the half with no React in it: the payload's shape, the
 * per-material overview, and the list of bodies that carry one material. The server builds the payload
 * (server/journal/colonyMaterials.js); this only arranges it. 1.63.1: distances from the commander's position, and the
 * nearest-first order ("find bodies near where I am").
 */
import type { MaterialDefinition } from '../data/engineeringMaterials';

export interface ColonyBody {
  body: string;
  system: string;
  /** 'scan' = the commander's own Scan; 'spansh' = Spansh's figure, used only where no scan exists. */
  source: 'scan' | 'spansh';
  at: string | null;
  /** material id → percent of the body's surface mix */
  materials: Record<string, number>;
  gravity: number | null;
  planetClass: string | null;
  /** a short description, 'none' for an airless body, null when it is not on file */
  atmosphere: string | null;
  icy: boolean;
  distanceLs: number | null;
  sites: string[];
}
export interface Coords { x: number; y: number; z: number }
/** `coords` (1.63.1): the system's galactic position, null when the app holds none; absent from an older server. */
export interface ColonySystemCount { name: string; bodies: number; spansh: number; unscanned: number; coords?: Coords | null }
export interface ColonyBodiesPayload {
  systems: ColonySystemCount[];
  bodies: ColonyBody[];
  unscanned: { system: string; bodies: string[] }[];
  empty: string[];
}
export interface MaterialOverviewRow {
  material: MaterialDefinition;
  held: number;
  room: number;
  /** how many of the bodies carry it */
  bodies: number;
  bestPct: number | null;
  best: ColonyBody | null;
  /** the carrying body nearest the commander, and how far its system is in light years; null with nothing to measure */
  nearest: ColonyBody | null;
  nearestLy: number | null;
}

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

const placed = (c: Coords | null | undefined): c is Coords => !!c && [c.x, c.y, c.z].every((v) => typeof v === 'number' && Number.isFinite(v));
const byNumber = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);

/**
 * Straight-line light years from the commander to each colony system, keyed by the system's lower-cased name. The
 * system the commander is in is 0 by its name alone. A system with no coordinates on file is left out, never zero.
 * Empty when there is no position to measure from.
 */
export function systemDistances(systems: ColonySystemCount[], origin: Coords | null | undefined, hereName?: string | null): Map<string, number> {
  const out = new Map<string, number>();
  const here = (hereName || '').trim().toLowerCase();
  for (const s of systems) {
    const k = s.name.toLowerCase();
    if (here && k === here) out.set(k, 0);
    else if (placed(origin) && placed(s.coords)) out.set(k, Math.hypot(s.coords.x - origin.x, s.coords.y - origin.y, s.coords.z - origin.z));
  }
  return out;
}

/** "here" in the commander's own system, "12.3 ly" up close, "634 ly" further out, "—" when it cannot be measured. */
export function formatLy(ly: number | null | undefined): string {
  if (ly == null || !Number.isFinite(ly)) return '—';
  if (ly === 0) return 'here';
  return ly < 100 ? `${ly.toFixed(1)} ly` : `${Math.round(ly).toLocaleString('en-US')} ly`;
}

/**
 * The bodies that carry a material. Icy bodies come after the others in either order: listed, never leading.
 * Without `dist`: richest first. With `dist` (systemDistances): the nearest system first, a system that cannot be
 * measured last, and the richest first within a system.
 */
export function bodiesCarrying(bodies: ColonyBody[], materialId: string, dist?: Map<string, number> | null): ColonyBody[] {
  const ly = (b: ColonyBody) => (dist ? dist.get(b.system.toLowerCase()) ?? Infinity : 0);
  return bodies
    .filter((b) => typeof b.materials[materialId] === 'number')
    .sort((a, b) => Number(a.icy) - Number(b.icy) || byNumber(ly(a), ly(b)) || b.materials[materialId] - a.materials[materialId] || natural(a.body, b.body));
}

/**
 * One row per raw material: stock and room, how many colony bodies carry it, the richest of them (the first row
 * bodiesCarrying would list) and, given distances, the nearest of them by the same rule among the systems that can be
 * measured. Highest grade first, then by best share; a material no body carries goes last.
 */
export function materialOverview(bodies: ColonyBody[], raw: MaterialDefinition[], held: Record<string, number>, dist?: Map<string, number> | null): MaterialOverviewRow[] {
  const reach = dist && dist.size ? bodies.filter((b) => dist.has(b.system.toLowerCase())) : [];
  return raw.map((material) => {
    const list = bodiesCarrying(bodies, material.id);
    const best = list[0] ?? null;
    const have = held[material.id] || 0;
    const nearest = dist && reach.length ? bodiesCarrying(reach, material.id, dist)[0] ?? null : null;
    const nearestLy = nearest && dist ? dist.get(nearest.system.toLowerCase()) ?? null : null;
    return { material, held: have, room: material.cap - have, bodies: list.length, bestPct: best ? best.materials[material.id] : null, best, nearest, nearestLy };
  }).sort((a, b) => Number(b.bodies > 0) - Number(a.bodies > 0) || b.material.grade - a.material.grade || (b.bestPct ?? -1) - (a.bestPct ?? -1) || natural(a.material.displayName, b.material.displayName));
}

/** "Col 173 Sector AX-J d9-52 2 b" in its own system is "2 b". */
export function shortBody(body: string, system: string): string {
  return system && body.toLowerCase().startsWith(`${system.toLowerCase()} `) ? body.slice(system.length + 1) : body;
}

/** A construction site by the name the port will carry. */
export function shortSite(name: string): string {
  return name.replace(/^(Planetary|Orbital) Construction Site:\s*/i, '');
}
