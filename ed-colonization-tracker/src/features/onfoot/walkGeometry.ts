import type { Here, Mark, TrackPoint } from './useOnFoot';

// The arithmetic of the walk map (1.90.0), apart from the drawing so that it can be tested: where each point falls
// on the picture, north up, and what the picture frames.

export interface LatLon { lat: number; lon: number }
export interface Frame {
  /** A point's place on the picture, in its own units (the SVG's viewBox). */
  sx: (p: LatLon) => number;
  sy: (p: LatLon) => number;
  /** Picture units per metre, or per degree when the body's size is not on file. */
  scale: number;
  /** True when distances are metres. */
  metric: boolean;
  /** True when the picture is a window that follows the commander, not the whole walk. */
  window: boolean;
}

const RAD = Math.PI / 180;
/** Never zoom in past this many metres across (or this many degrees with no size on file). */
const FLOOR_M = 30;
const FLOOR_DEG = 1e-5;

/** How wide the live map can be, in metres across the picture, or the whole walk (1.94.0). */
export const MAP_WIDTHS = [50, 100, 200] as const;
export type MapWidth = (typeof MAP_WIDTHS)[number] | 'all';
/** The live map opens this wide. A starting figure: the first walk it was measured against covered 208 m by 168 m. */
export const MAP_WIDTH_DEFAULT: MapWidth = 100;

/** One step closer in (`+`) or further out (`-`) from the width shown. Null when there is no further step. */
export function stepWidth(now: MapWidth, closer: boolean): MapWidth | null {
  const order: MapWidth[] = [...MAP_WIDTHS, 'all'];
  const i = order.indexOf(now) + (closer ? -1 : 1);
  return i >= 0 && i < order.length ? order[i] : null;
}

/**
 * Frame the walk. With no `across` it is the whole walk: every point and mark of this visit, the commander's own
 * spot and anything in `also` (the pins) are inside it. Earlier visits never widen it (1.94.0: their approach paths,
 * out to 500 m, made a 208 m walk a 660 m picture); they are drawn where they fall and cut at the edge.
 *
 * With `across` (metres, and only when the body's size is on file) it is a window that many metres wide, centred on
 * the commander, or on the last point walked when their spot is not known: the live map, following them.
 * Null when there is nothing to draw.
 */
export function frameWalk(
  { points, marks, here = null, also = [], radius }: { points: TrackPoint[]; marks: Mark[]; here?: Here | null; also?: LatLon[]; radius: number | null },
  { W, H, PAD }: { W: number; H: number; PAD: number },
  { across = null }: { across?: number | null } = {},
): Frame | null {
  const own: LatLon[] = [...points, ...marks, ...(here ? [here] : [])];
  if (!own.length) return null;
  const lat0 = own.reduce((n, p) => n + p.lat, 0) / own.length;
  const lon0 = own.reduce((n, p) => n + p.lon, 0) / own.length;
  const k = radius ? radius * RAD : 1; // metres per degree of latitude, or bare degrees
  const xy = (p: LatLon) => ({ x: (p.lon - lon0) * k * Math.cos(lat0 * RAD), y: (p.lat - lat0) * k });

  if (across && radius) {
    const centre = xy(here || (points.length ? points[points.length - 1] : own[0]));
    const scale = W / Math.max(FLOOR_M, across);
    return {
      sx: (p) => W / 2 + (xy(p).x - centre.x) * scale,
      sy: (p) => H / 2 - (xy(p).y - centre.y) * scale,
      scale, metric: true, window: true,
    };
  }

  const framed = [...own, ...also].map(xy);
  const xs = framed.map((p) => p.x); const ys = framed.map((p) => p.y);
  const floor = radius ? FLOOR_M : FLOOR_DEG;
  const spanX = Math.max(floor, Math.max(...xs) - Math.min(...xs));
  const spanY = Math.max(floor, Math.max(...ys) - Math.min(...ys));
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const scale = Math.min((W - 2 * PAD) / spanX, (H - 2 * PAD) / spanY);
  return {
    sx: (p) => W / 2 + (xy(p).x - cx) * scale,
    sy: (p) => H / 2 - (xy(p).y - cy) * scale,
    scale, metric: !!radius, window: false,
  };
}

export interface LabelBox { x: number; y: number; w: number; h: number }
/**
 * Where to write each pin's label so that no two lie on top of each other (1.94.0): lockers of one room stand a few
 * metres apart, which is a few picture units. Each label goes to the right of its pin, or to the left where the right
 * would run off the picture, and is moved a line at a time, down then up by turns, to the nearest place inside the
 * picture that is clear of the labels already placed.
 * `pins` are picture positions with the label's size; the answer is each label's top-left corner, in the same order.
 * `avoid` are boxes (top-left corner and size) that no label may cover.
 */
export function spreadLabels(pins: LabelBox[], { W, H, gap = 8, avoid = [] }: { W: number; H: number; gap?: number; avoid?: LabelBox[] }): { x: number; y: number }[] {
  const placed: LabelBox[] = avoid.map((b) => ({ ...b })); // what no label may cover: the commander's own mark
  const out: { x: number; y: number }[] = new Array(pins.length);
  const order = pins.map((p, i) => ({ p, i })).sort((a, b) => a.p.y - b.p.y || a.p.x - b.p.x);
  const hits = (a: LabelBox, b: LabelBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const { p, i } of order) {
    const x = p.x + gap + p.w <= W ? p.x + gap : Math.max(0, p.x - gap - p.w);
    const floor = Math.max(0, H - p.h);
    const y0 = Math.min(Math.max(0, p.y - p.h / 2), floor);
    let y = y0;
    for (let n = 0; n < 80; n += 1) {
      const lines = n === 0 ? 0 : n % 2 ? (n + 1) / 2 : -n / 2; // 0, 1 down, 1 up, 2 down, 2 up ...
      const at = y0 + lines * (p.h + 1);
      if (at < 0 || at > floor) continue;
      if (!placed.some((q) => hits({ x, y: at, w: p.w, h: p.h }, q))) { y = at; break; }
    }
    placed.push({ x, y, w: p.w, h: p.h });
    out[i] = { x, y };
  }
  return out;
}

const NICE = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
/** The scale bar: the round length whose bar comes nearest 120 picture units. Null with no size on file. */
export function scaleBar(frame: Frame): number | null {
  if (!frame.metric) return null;
  return NICE.reduce((best, n) => (Math.abs(n * frame.scale - 120) < Math.abs(best * frame.scale - 120) ? n : best), NICE[0]);
}

/** Metres between two spots on a body of the given radius, or null with no size on file. */
export function metresApart(a: LatLon, b: LatLon, radius: number | null): number | null {
  if (!radius) return null;
  const dLat = (b.lat - a.lat) * RAD; const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The compass bearing from one spot to another, 0 to 359, north 0 and east 90. */
export function bearingTo(a: LatLon, b: LatLon): number {
  const y = Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD);
  return Math.round((Math.atan2(y, x) / RAD + 360) % 360) % 360;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/**
 * A heading as a compass word. The game gives the heading on foot from -180 to 180 (west of north is negative) and
 * in a ship or SRV from 0 to 359: both are taken.
 */
export function compassWord(deg: number): string {
  const d = ((deg % 360) + 360) % 360;
  return COMPASS[Math.round(d / 45) % 8];
}

/** A distance as it is said: metres under a kilometre, kilometres to one place past it. */
export const sayMetres = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
