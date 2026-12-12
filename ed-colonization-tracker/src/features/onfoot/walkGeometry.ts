import type { EarlierWalk, Here, Mark, TrackPoint } from './useOnFoot';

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
}

const RAD = Math.PI / 180;
/** Earlier walks widen the frame only this near the anchor, in metres: a landing far off does not shrink the picture. */
export const EARLIER_REACH_M = 500;
/** Never zoom in past this many metres across (or this many degrees with no size on file). */
const FLOOR_M = 30;
const FLOOR_DEG = 1e-5;

/**
 * Frame the walk: every point and mark of this visit and the commander's own spot are always inside it; earlier
 * walks widen it only within EARLIER_REACH_M of the settlement's centre (or, with none, of the landing or the
 * commander). Null when there is nothing to draw.
 */
export function frameWalk(
  { points, marks, here = null, earlier = [], radius }: { points: TrackPoint[]; marks: Mark[]; here?: Here | null; earlier?: EarlierWalk[]; radius: number | null },
  { W, H, PAD }: { W: number; H: number; PAD: number },
): Frame | null {
  const own: LatLon[] = [...points, ...marks, ...(here ? [here] : [])];
  if (!own.length) return null;
  const lat0 = own.reduce((n, p) => n + p.lat, 0) / own.length;
  const lon0 = own.reduce((n, p) => n + p.lon, 0) / own.length;
  const k = radius ? radius * RAD : 1; // metres per degree of latitude, or bare degrees
  const xy = (p: LatLon) => ({ x: (p.lon - lon0) * k * Math.cos(lat0 * RAD), y: (p.lat - lat0) * k });
  const framed = own.map(xy);
  if (radius && earlier.length) {
    const anchor = marks.find((m) => m.kind === 'settlement') || marks.find((m) => m.kind === 'landing') || here || own[0];
    const a = xy(anchor);
    for (const w of earlier) {
      for (const p of [...w.points, ...w.marks]) {
        const q = xy(p);
        if (Math.hypot(q.x - a.x, q.y - a.y) <= EARLIER_REACH_M) framed.push(q);
      }
    }
  }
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
    scale, metric: !!radius,
  };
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
