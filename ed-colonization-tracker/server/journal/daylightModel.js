// server/journal/daylightModel.js
//
// Light or dark at a place on a body (1.95.0): the arithmetic. Nothing is read from disk and nothing is kept here.
//
// The commander's question: "could we do something like log if it's in the light or dark and use that to estimate
// over time?" The journal's Scan says how long a body takes to turn and how long each orbit above it takes. It says
// nothing about which way the body faces at a moment, which way round the game counts longitude, which star's
// light reaches the ground, or where in its year the body is. None of that is assumed. Instead:
//
//   1. From the scans, every way the light could move over the body is listed (hypothesesFor). For each orbit with
//      a star on its far side: the body turning the same way as that orbit or against it, and the lit side moving
//      toward higher longitudes or lower. A body that keeps one face to the star it circles adds "the light never
//      moves".
//   2. Under each way two things about the sun are not known: the longitude it stands over, and how far north or
//      south of the equator it stands (the season: the scan gives the size of the tilt, not the time of year).
//      Each mark the commander makes (light or dark, at a time and a place) rules out part of that: for every
//      height the sun could have, a stretch of the longitudes it could be over (fitMarks). So marks at different
//      latitudes teach the season as well as the hour. A mark that cannot be true together with the newer ones
//      counts against that way; the ways that fit the marks best are kept.
//   3. A place is called light or dark only when every way that is kept agrees, at every height and longitude
//      still open under it (judge). Otherwise it is not known.
//
// Slack is given to every mark and taken from every answer, so that what is said holds:
//   EDGE_DEG     how far the sun may stand above or below the level horizon when a place is called the other thing
//                (hills, dusk, the eye): a starting figure, not measured
//   the disc     a star close enough to look large lights the ground while its middle is still under the horizon
//   the sway     seen from a moon, a far star's direction sways as the moon goes round its planet
//   height       a mark made from above the ground sees the sun past the edge of the dark
//   the orbit    on an orbit that is not round the star's direction runs ahead of and behind its mean, and seen
//                from a tilted body it runs ahead and behind again with the seasons. Where in that swing the body
//                is, is not known; but it changes slowly, so a mark is given only as much of it as can have built
//                up between the mark and the moment asked about
//   the season   the sun's height over the equator changes through the year: a mark is held true if it was true
//                at any height the sun can have reached in the time between (so near the equator, where the season
//                hardly moves the hour of sunset, it costs little)
//
// Three rules are choices and not arithmetic.
//   1. A place seen both light and dark means the light moves. (A body that keeps one face to its star can show a
//      place near the edge of its dark both ways too: the star nods in its sky as the body goes round. So a light
//      that never moves and one that does can both hold such marks.) Once one place has been marked both ways from
//      the ground (any light mark and any dark mark there, whatever was marked between them), the ways in which the
//      light moves are taken and "the light never moves" is let go, unless it holds the marks plainly better: by
//      more than one mark and more than STILL_LEAN of them. Then it comes back.
//   2. While "the light never moves" is kept, a place that was marked is what it was marked.
//   3. The eye does not go back on itself. A light mark and then a dark one at one place, less than half a turn
//      apart, are a sunset seen, and not a dawn in which the commander first said light and then said dark. That
//      is read only from two marks between which the sun's height must have changed by more than SAME_SUN_DEG and
//      more than the height the marks were made from could account for.
//
// Units as the journal writes them: periods in seconds, OrbitalInclination in degrees, SemiMajorAxis and Radius in
// metres. AxialTilt is taken as radians (Earth's own scan gives 0.401426, its 23 degrees). Longitudes and angles
// here are degrees.

const DEG = 180 / Math.PI;
/** How far above or below the level horizon the sun may be when a place is called the other thing. A starting figure. */
export const EDGE_DEG = 2;
/** The newest marks of a body that are used. */
export const MARKS_USED = 400;
/** Marks this near each other, in degrees along the ground, are at one place. */
export const SAME_PLACE_DEG = 0.5;
/** Under a sun that moves less than this, in degrees, a place looks as it did when it was marked. */
export const SAME_SUN_DEG = 0.5;
/** The sun's height over the equator is tried in steps no finer than this, in degrees. */
export const ROW_STEP_DEG = 0.5;
const ROWS_MAX = 61;                   // and in no more steps than this, however far the body is tipped
const STEP_DEG = 0.25;                 // how far the quickest way turns between the moments looked at
const MAX_STEPS = 20000;
const HORIZON_MAX_S = 400 * 86400;
const STILL_DEG_PER_DAY = 0.2;         // slower than this, the light does not move (what it creeps is allowed for)
const SAME_TURN = 1e-4;                // a turn and an orbit this near each other in length are one figure
const DAY_AGREES = 0.02;               // day lengths within this share of each other are one day length
const PAIR_MAX_TURN_DEG = 180;         // two marks further apart than this are not one sunset or one dawn
const STILL_LEAN = 0.1;                // rule 1: the share of the marks a still light must hold better. A starting figure
const DRIFT_STEP_DEG = 0.1;            // slack that grows with time is taken in steps of this
const EPS = 1e-9;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const norm = (d) => ((d % 360) + 360) % 360;
/** An angle between two planes or axes, as 0 to 90 degrees. */
const fold90 = (deg) => { const x = Math.abs(deg || 0) % 180; return x > 90 ? 180 - x : x; };
const asinDeg = (x) => Math.asin(Math.min(1, Math.max(0, x))) * DEG;
const ms = (at) => (typeof at === 'number' ? at : Date.parse(at));
/** Slack that builds up at `rate` degrees a second over `age` seconds, and never past `cap`. */
const grown = (cap, rate, age) => (age > 0 && rate > 0 ? Math.min(cap, rate * age) : 0);

/** Degrees along the ground between two places on one body. */
export function degreesApart(a, b) {
  const dLat = (b.lat - a.lat) / DEG; const dLon = (b.lon - a.lon) / DEG;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat / DEG) * Math.cos(b.lat / DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h))) * DEG;
}

/**
 * What one Scan line says about how a body turns and travels. A later, thinner scan (a basic one leaves out the
 * tidal lock) keeps what an earlier one gave.
 */
export function figuresFromScan(ev, prev = null) {
  if (!ev || ev.BodyID == null) return prev;
  const p = prev || {};
  const keep = (v, old) => (v == null ? (old ?? null) : v);
  const parents = Array.isArray(ev.Parents)
    ? ev.Parents.map((x) => { const e = x && typeof x === 'object' ? Object.entries(x)[0] : null; return e ? { kind: e[0], id: e[1] } : null; }).filter((x) => x && x.id != null)
    : null;
  const star = ev.StarType ? true : !!p.star;
  return {
    id: ev.BodyID,
    name: ev.BodyName || p.name || null,
    star,
    // The star a system is entered at circles nothing and its Scan carries no Parents.
    parents: parents || p.parents || (star ? [] : null),
    rot: keep(num(ev.RotationPeriod), p.rot),
    tidal: ev.TidalLock == null ? !!p.tidal : (ev.TidalLock === true || ev.TidalLock === 1),
    tilt: keep(num(ev.AxialTilt), p.tilt),
    period: keep(num(ev.OrbitalPeriod), p.period),
    sma: keep(num(ev.SemiMajorAxis), p.sma),
    ecc: keep(num(ev.Eccentricity), p.ecc),
    incl: keep(num(ev.OrbitalInclination), p.incl),
    radius: keep(num(ev.Radius), p.radius),
    at: ev.timestamp || p.at || null,
  };
}

/** The orbit of a pair's shared centre, from a ScanBaryCentre line. */
export function figuresFromBary(ev) {
  if (!ev || ev.BodyID == null) return null;
  return {
    id: ev.BodyID, name: null, bary: true, star: false, parents: null, rot: null, tidal: false, tilt: null,
    period: num(ev.OrbitalPeriod), sma: num(ev.SemiMajorAxis), ecc: num(ev.Eccentricity), incl: num(ev.OrbitalInclination),
    radius: null, at: ev.timestamp || null,
  };
}

/** The most the true direction along an orbit of eccentricity e runs ahead of, or behind, its mean, in degrees. */
const leadMax = (e) => Math.min(180, (2 * e + e * e) * DEG);

/**
 * How far from noon, in degrees of the body's turn, the sun stands `alt` degrees above the level horizon at a
 * latitude, with the sun `decl` degrees north of the equator. 0 when it never gets that high there; 180 when it is
 * never lower.
 */
export function hourAngle(lat, decl, alt) {
  const phi = Math.max(-89.999, Math.min(89.999, lat)) / DEG;
  const d = Math.max(-89.999, Math.min(89.999, decl)) / DEG;
  const c = (Math.sin(alt / DEG) - Math.sin(phi) * Math.sin(d)) / (Math.cos(phi) * Math.cos(d));
  if (c >= 1) return 0;
  if (c <= -1) return 180;
  return Math.acos(c) * DEG;
}

/** How far past the edge of the dark the sun is still seen from a height above the ground, in degrees. */
export function dipOf(altitude, radius) {
  const h = num(altitude); const r = num(radius);
  return h > 0 && r > 0 ? Math.acos(r / (r + h)) * DEG : 0;
}

/**
 * Every way the light could move over a body, from its scan and the scans of what it circles. `byId` holds the
 * figures of every body and shared centre of the same system, by BodyID.
 *
 * Returns { hyps, why, missing }. `hyps` is empty when the scans on file cannot say: `why` is then 'no-scan',
 * 'no-rotation' (the scan gives no rotation), 'no-parents' (it does not say what the body circles), 'no-star' (no
 * star ties to the body) or 'missing-scan' (an orbit between the body and a star is not on file; `missing` lists
 * each as { id, kind, name }).
 *
 * A way is { rate, level, sense, turn, T, lead, lrate, dmax, drate, extra, still, creep }:
 *   rate    degrees a second the lit side moves along the body's longitudes, signed
 *   level   how many orbits up the star sits (1: the body circles it)
 *   sense   1 the body turns the way that orbit goes, -1 against it
 *   turn    the length of one turn of the body, in seconds
 *   lead    the most the star's direction runs ahead of or behind its mean, in degrees: from an orbit that is not
 *           round, and from the body's tilt
 *   lrate   the most that can change, in degrees a second
 *   dmax    the most the sun can stand north or south of the equator, in degrees
 *   drate   the most that height can change, in degrees a second
 *   extra   the star's disc and its sway, in degrees of height above the horizon
 *   still   the light does not move: the body keeps one face to that star
 *   creep   how fast it creeps all the same, in degrees a second (a turn and an orbit that differ by a hair)
 */
export function hypothesesFor(body, byId) {
  const fail = (why, missing = []) => ({ hyps: [], why, missing });
  if (!body) return fail('no-scan');
  const R = Math.abs(num(body.rot) || 0);
  if (!(R > 0)) return fail('no-rotation');
  const chain = Array.isArray(body.parents) ? body.parents : null;
  if (!chain || !chain.length) return fail('no-parents');

  // The orbit across which each star lies. A star the body circles, directly or not, is named by the body's own
  // Parents, scanned or not. Any other star lies across the first thing the body circles that the star circles too.
  const levels = new Map();
  const put = (k, X) => { if (!levels.has(k)) levels.set(k, []); if (X) levels.get(k).push(X); };
  chain.forEach((n, i) => { if (n.kind === 'Star') put(i + 1, byId.get(n.id) || null); });
  for (const X of byId.values()) {
    if (!X || !X.star || X.id === body.id || !Array.isArray(X.parents) || chain.some((n) => n.id === X.id)) continue;
    const i = chain.findIndex((n) => X.parents.some((q) => q.id === n.id));
    if (i >= 0) put(i + 1, X);
  }
  if (!levels.size) return fail('no-star');

  const tilt = fold90((num(body.tilt) || 0) * DEG);
  const P = Math.abs(num(body.period) || 0);
  // A body said to keep one face to what it circles is tried both ways when its turn and its orbit differ in length.
  const turns = body.tidal && P > 0 && Math.abs(R - P) / P > SAME_TURN ? [R, P] : [R];
  const hyps = [];
  const missing = [];
  const seen = new Set();
  const lacks = (n) => { if (!missing.some((m) => m.id === n.id)) missing.push({ id: n.id, kind: n.kind, name: (byId.get(n.id) || {}).name || null }); };

  for (const k of [...levels.keys()].sort((a, b) => a - b)) {
    // What travels round on that orbit: the body itself, or the thing it circles one step below the star.
    const ref = k === 1 ? { id: body.id, kind: 'Body' } : chain[k - 2];
    const node = k === 1 ? body : byId.get(ref.id);
    const T = node ? Math.abs(num(node.period) || 0) : 0;
    const a = node ? num(node.sma) : null;
    if (!(T > 0) || !(a > 0)) { lacks(ref); continue; }
    const ecc = Math.min(0.95, Math.max(0, num(node.ecc) || 0));
    const near = a * (1 - ecc); // the nearest that orbit brings the star

    // The orbits below that one: they carry the body from side to side as seen from the star, and their planes
    // may lean away from the plane the star goes round in.
    let inner = 0; let lean = 0; let known = true;
    if (k > 1) {
      for (const m of [{ id: body.id, kind: 'Body', f: body }, ...chain.slice(0, k - 2).map((n) => ({ ...n, f: byId.get(n.id) }))]) {
        if (!m.f || !(num(m.f.sma) > 0)) { lacks(m); known = false; continue; }
        inner += m.f.sma * (1 + Math.min(0.95, Math.max(0, num(m.f.ecc) || 0)));
        lean += fold90(num(m.f.incl) || 0);
      }
      lean += fold90(num(node.incl) || 0);
    }
    if (!known) continue;
    const sway = k > 1 ? asinDeg(inner / near) : 0;
    let disc = 0;
    for (const X of levels.get(k)) if (num(X.radius) > 0) disc = Math.max(disc, asinDeg(X.radius / near));
    const dmax = Math.min(90, tilt + lean);
    const locked = k === 1 && body.tidal && chain[0].kind === 'Star';

    // How the star's direction strays from an even march round the body's sky, and how fast that can change.
    const along = 360 / T;                                  // degrees a second along that orbit, on average
    const quick = (1 + ecc) ** 2 / (1 - ecc * ecc) ** 1.5;  // how many times faster than that at its nearest
    const tip = dmax / DEG;
    const lead = Math.min(180, leadMax(ecc) + asinDeg(Math.tan(tip / 2) ** 2));
    const lrate = dmax >= 89 ? 1e9 : along * ((quick - 1) + quick * (1 / Math.cos(tip) - 1));
    const drate = Math.sin(tip) * along * quick;

    for (const turn of turns) {
      for (const sense of locked ? [1] : [1, -1]) {
        const mag = 360 * (1 / turn - sense / T);
        const still = Math.abs(mag) * 86400 < STILL_DEG_PER_DAY;
        for (const dir of still ? [1] : [1, -1]) {
          const rate = still ? 0 : dir * mag;
          const key = `${k}|${still ? `still${Math.abs(mag).toPrecision(9)}` : rate.toPrecision(12)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          hyps.push({ rate, level: k, sense, turn, T, lead, lrate, dmax, drate, extra: sway + disc, still, creep: still ? Math.abs(mag) : 0 });
        }
      }
    }
  }
  if (missing.length) return fail('missing-scan', missing);
  return { hyps, why: null, missing: [] };
}

// ---- stretches of a ring ----
// A stretch is { a, w }: where it starts, in degrees, and how wide it is. The whole ring is { a: 0, w: 360 }.

const RING = () => [{ a: 0, w: 360 }];

/** What is left of `runs` within `half` degrees of `centre`. */
function within(runs, centre, half) {
  if (half >= 180) return runs;
  if (!(half > 0)) return [];
  const b = norm(centre - half); const v = 2 * half;
  const out = [];
  for (const r of runs) {
    if (r.w >= 360) { out.push({ a: b, w: v }); continue; }
    const s = norm(b - r.a); // where the arc starts, measured from the start of the stretch
    const hi = Math.min(r.w, s + v);
    const over = Math.min(r.w, s + v - 360); // an arc that runs on past the start of the stretch comes in again there
    if (over > EPS) out.push({ a: r.a, w: over });
    if (hi - s > EPS) out.push({ a: norm(r.a + s), w: hi - s });
  }
  return out;
}

const holds = (runs, x) => runs.some((r) => norm(x - r.a) <= r.w);

/** The heights the sun could have under a way at the fit's moment, in degrees north of the equator. */
function heightsOf(h) {
  const n = h.dmax < 0.05 ? 1 : Math.min(ROWS_MAX, Math.ceil((2 * h.dmax) / ROW_STEP_DEG) + 1);
  const step = n > 1 ? (2 * h.dmax) / (n - 1) : 0;
  const decl = new Float64Array(n);
  for (let i = 0; i < n; i++) decl[i] = n > 1 ? -h.dmax + i * step : 0;
  return { n, pad: n > 1 ? step / 2 : h.dmax, decl }; // pad: how far the true height can be from the one tried
}

/**
 * The heights the sun can have had `drift` degrees of season away from one of the heights tried: [from, to], never
 * past what the body's tilt allows.
 */
const reach = (h, H, i, drift) => [Math.max(-h.dmax, H.decl[i] - H.pad - drift), Math.min(h.dmax, H.decl[i] + H.pad + drift)];

/**
 * At a latitude (sp, cp: its sine and cosine), the cosine of how far from noon the sun is when it stands at the
 * height above the level horizon whose sine is `sinAlt`: the least and the most that comes to over every height of
 * the sun north of the equator from `from` to `to` degrees.
 */
function cosRange(sinAlt, sp, cp, from, to) {
  const at = (d) => { const r = d / DEG; return (sinAlt - sp * Math.sin(r)) / (cp * Math.max(1e-6, Math.cos(r))); };
  let min = at(from); let max = min;
  const b = at(to); if (b < min) min = b; if (b > max) max = b;
  // Between the two ends it turns only where the sine of the sun's height is sp / sinAlt.
  if (sinAlt !== 0 && Math.abs(sp) < Math.abs(sinAlt)) {
    const d = Math.asin(sp / sinAlt) * DEG;
    if (d > from && d < to) { const c = at(d); if (c < min) min = c; if (c > max) max = c; }
  }
  return { min, max };
}

/**
 * Marks of opposite kinds made one after the other at one place: the light changed there between them. Newest first.
 */
function pairsOf(list) {
  const places = [];
  for (const m of list) {
    let g = places.find((x) => degreesApart(x[0], m) <= SAME_PLACE_DEG);
    if (!g) { g = []; places.push(g); }
    g.push(m);
  }
  const pairs = [];
  for (const g of places) {
    g.sort((a, b) => a.t - b.t);
    // loose: how far apart in the sun's height the two could be without the sun having moved: the ground between
    // them, and the height each was made from (from up high the sun is seen over ground that is already dark).
    for (let i = 1; i < g.length; i++) if (g[i].light !== g[i - 1].light) pairs.push({ a: g[i - 1], b: g[i], loose: degreesApart(g[i - 1], g[i]) + g[i - 1].dip + g[i].dip });
  }
  return pairs.sort((x, y) => y.b.t - x.b.t);
}

/**
 * Rule 1's question: has one place been marked both light and dark from the ground? Any light mark and any dark mark
 * there count, whatever was marked between them: two marks made from up high can differ by their height alone, so the
 * ground between the two and the height each was made from must together stay under SAME_SUN_DEG.
 *
 * (1.97.1. Before, only marks next to each other in time were compared. A tap from 2,900 m between a light mark and
 * two dark marks made on the ground hid that the place had been seen both ways.)
 */
function seenBothWays(list) {
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.dip >= SAME_SUN_DEG) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (a.light === b.light || a.dip + b.dip >= SAME_SUN_DEG) continue;
      if (Math.abs(a.lat - b.lat) >= SAME_SUN_DEG) continue; // further apart than that along the ground whatever the longitudes
      if (degreesApart(a, b) + a.dip + b.dip < SAME_SUN_DEG) return true;
    }
  }
  return false;
}

/**
 * Under one way: for each height the sun could have, the longitudes it can be over at `ref`, given the marks,
 * newest first. A mark that would leave nothing at any height is left out and counted.
 */
function fit(h, marks, pairs, ref) {
  const H = heightsOf(h);
  let rows = Array.from({ length: H.n }, RING);
  const alive = (rs) => rs.some((r) => r.length);
  const out = new Set();
  let used = 0; let skipped = 0;

  for (const m of marks) {
    const age = (ref - m.t) / 1000;
    const dl = Math.min(180, grown(2 * h.lead, h.lrate, age) + h.creep * Math.max(0, age));
    const drift = grown(2 * h.dmax, h.drate, age);
    const sm = Math.sin(Math.min(90, EDGE_DEG + h.extra + m.dip) / DEG);
    const lon = m.lon + h.rate * age;
    let said = false;
    const next = rows.map((runs, i) => {
      if (!runs.length) return runs;
      const [from, to] = reach(h, H, i, drift);
      if (m.light) { // the sun was no more than the slack under the horizon, at some height it can have had
        const c = cosRange(-sm, m.sp, m.cp, from, to).min;
        if (c >= 1) { said = true; return []; }
        if (c <= -1) return runs;
        const half = Math.acos(c) * DEG + dl;
        if (half >= 180) return runs;
        said = true;
        return within(runs, lon, half);
      }
      const c = cosRange(sm, m.sp, m.cp, from, to).max; // dark: the sun was no more than the slack above it
      if (c > 1) return runs;
      if (c <= -1) { said = true; return []; }
      const half = 180 - Math.acos(c) * DEG + dl;
      if (half >= 180) return runs;
      said = true;
      return within(runs, lon + 180, half);
    });
    if (!said) continue; // this mark says nothing under this way
    if (alive(next)) { rows = next; used += 1; } else { skipped += 1; out.add(m); } // left out: cannot be true together with the newer marks
  }

  if (h.rate !== 0) {
    // Along the way the sun travels, measured from the place, it comes up at minus the half day and goes down at
    // plus it. A light mark and then a dark one are a sunset: the sun was on its way out, and the nearer in time the
    // two marks are, the nearer to the edge it was. A dark mark and then a light one are a dawn.
    const speed = Math.abs(h.rate); const along = Math.sign(h.rate);
    for (const p of pairs) {
      if (out.has(p.a) || out.has(p.b)) continue;
      const between = (p.b.t - p.a.t) / 1000;
      const turned = speed * between;
      if (turned >= PAIR_MAX_TURN_DEG) continue;
      const age = (ref - p.a.t) / 1000;
      const slip = grown(2 * h.lead, h.lrate, between);  // how far off `turned` can be
      const least = turned - slip;
      if (!(least > 0)) continue;
      // The sun's height must have changed by more than this between the two for them to say which way it went.
      const need = (SAME_SUN_DEG + p.loose + grown(2 * h.dmax, h.drate, between)) / DEG;
      const pad = Math.min(180, grown(2 * h.lead, h.lrate, age) + slip) + degreesApart(p.a, p.b) / Math.max(0.2, p.a.cp);
      const drift = grown(2 * h.dmax, h.drate, age);
      const sm = Math.sin(Math.min(90, EDGE_DEG + h.extra + Math.max(p.a.dip, p.b.dip)) / DEG);
      const lon = p.a.lon + h.rate * age;
      let said = false;
      const next = rows.map((runs, i) => {
        if (!runs.length) return runs;
        const [from, to] = reach(h, H, i, drift);
        const cl = cosRange(-sm, p.a.sp, p.a.cp, from, to).min; const cdk = cosRange(sm, p.a.sp, p.a.cp, from, to).max;
        if (cl >= 1 || cdk <= -1) { said = true; return []; } // at these heights the sun never shows there, or never leaves
        const A = cl <= -1 ? 180 : Math.acos(cl) * DEG;        // called light out to this far from noon
        const B = cdk > 1 ? 0 : Math.acos(cdk) * DEG;          // called dark from this far from noon
        if (A - B - least > 0) {
          // Both marks could lie in the one dusk, or the one dawn, with the sun going the other way. That is ruled
          // out only if, anywhere in it, the sun's height would have changed by more than `need` against them.
          const kLow = p.a.cp * Math.cos(Math.max(Math.abs(from), Math.abs(to)) / DEG);
          const change = 2 * kLow * Math.sin(least / 2 / DEG) * Math.min(Math.sin((B + least / 2) / DEG), Math.sin((A - least / 2) / DEG));
          if (!(change > need)) return runs; // too near the same sun to tell: the two marks stand as they are
        }
        const lo = p.a.light ? Math.max(-A, B - turned) : Math.max(B, 360 - A - turned);
        const hi = p.a.light ? Math.min(A, 360 - B - turned) : Math.min(360 - B, 360 + A - turned);
        if (!(hi > lo)) { said = true; return []; }
        const half = (hi - lo) / 2 + pad;
        if (half >= 180) return runs;
        said = true;
        return within(runs, lon + along * ((lo + hi) / 2), half);
      });
      if (!said) continue;
      if (alive(next)) rows = next; else skipped += 1;
    }
  }
  return { h, H, rows, used, skipped };
}

/**
 * Where the sun can be under one kept way, for looking at: how far north or south of the equator, and the stretches
 * of longitude it can be over at the moment of the newest mark, each as its middle and half its width.
 */
export function sunOf(f) {
  const live = []; for (let i = 0; i < f.H.n; i++) if (f.rows[i].length) live.push(i);
  if (!live.length) return { latFrom: null, latTo: null, lon: [] };
  const BINS = 720; const ring = new Uint8Array(BINS);
  for (const i of live) for (const r of f.rows[i]) { const n = Math.ceil(r.w / 0.5); const b0 = Math.floor(r.a / 0.5); for (let k = 0; k < Math.min(BINS, n + 1); k++) ring[(b0 + k) % BINS] = 1; }
  const lon = [];
  const start = ring.indexOf(0);
  if (start < 0) lon.push({ mid: 0, half: 180 });
  else {
    let from = -1; let n = 0;
    for (let k = 1; k <= BINS; k++) {
      const b = (start + k) % BINS;
      if (ring[b]) { if (from < 0) from = start + k; n += 1; } else if (from >= 0) { lon.push({ mid: norm((from + n / 2) * 0.5), half: (n * 0.5) / 2 }); from = -1; n = 0; }
    }
  }
  return { latFrom: f.H.decl[live[0]] - f.H.pad, latTo: f.H.decl[live[live.length - 1]] + f.H.pad, lon };
}

/**
 * Set a body's marks against every way its light could move, and keep the ways that fit them best.
 *
 *   hyps    from hypothesesFor
 *   marks   the body's marks: { at (ISO or ms), lat, lon, kind: 'light' | 'dark', altitude?, radius? }
 *
 * Returns null with no way or no mark to go on; otherwise { ref, kept, marks, marksUsed, marksLeftOut, flipped } for judge.
 * `flipped` says one place has been marked both light and dark from the ground.
 */
export function fitMarks(hyps, marks) {
  if (!Array.isArray(hyps) || !hyps.length) return null;
  const list = (marks || [])
    .map((m) => ({ t: ms(m.at), lat: num(m.lat), lon: num(m.lon), light: m.kind === 'light', dark: m.kind === 'dark', dip: dipOf(m.altitude, m.radius) }))
    .filter((m) => Number.isFinite(m.t) && m.lat != null && m.lon != null && (m.light || m.dark))
    .sort((a, b) => b.t - a.t)
    .slice(0, MARKS_USED);
  if (!list.length) return null;
  for (const m of list) { const phi = Math.max(-89.999, Math.min(89.999, m.lat)) / DEG; m.sp = Math.sin(phi); m.cp = Math.cos(phi); }
  const pairs = pairsOf(list);
  const flipped = seenBothWays(list);
  const ref = list[0].t;
  const fits = hyps.map((h) => fit(h, list, pairs, ref));
  const least = Math.min(...fits.map((f) => f.skipped));
  let kept = fits.filter((f) => f.skipped === least);
  // Rule 1: a place seen both ways means the light moves, unless a light that never moves holds the marks plainly better.
  const moving = fits.filter((f) => !f.h.still);
  if (flipped && moving.length && kept.some((f) => f.h.still)) {
    const best = Math.min(...moving.map((f) => f.skipped));
    if (best - least <= Math.max(1, Math.round(STILL_LEAN * list.length))) kept = moving.filter((f) => f.skipped === best);
  }
  return { ref, kept, marks: list, marksUsed: Math.max(...kept.map((f) => f.used)), marksLeftOut: Math.min(...kept.map((f) => f.skipped)), flipped };
}

/**
 * Light or dark at a place at a moment, from fitMarks' answer.
 *
 * Returns {
 *   state    'light' | 'dark' | 'unknown'
 *   why      why nothing can be said at all: 'no-marks', or 'pole' (so near a pole that light or dark there turns on
 *            the season, which the marks have not yet settled); else null
 *   change   when state is light or dark: { to, from, by }: the other may begin at `from` and has begun by `by`
 *            (ISO; `by` null when it cannot be said; `change` null when no change is in sight)
 *   sure     when state is unknown: { state, from }: the next moment something is certain, or null
 *   still    true when every way that is kept says the light does not move
 *   dayHours the length of a day there in hours, when the ways that are kept agree on it
 *   marksUsed, marksLeftOut   marks that shaped the answer, and marks that cannot be true with the rest
 *   ways     how many ways are kept
 * }
 */
export function judge(fitted, lat, lon, at) {
  const out = { state: 'unknown', why: null, change: null, sure: null, still: false, dayHours: null, marksUsed: 0, marksLeftOut: 0, ways: 0 };
  const t0 = ms(at);
  if (!fitted || !Number.isFinite(t0) || num(lat) == null || num(lon) == null) { out.why = 'no-marks'; return out; }
  const phi = Math.max(-89.999, Math.min(89.999, lat)) / DEG; const sp = Math.sin(phi); const cp = Math.cos(phi);
  // Where the light does not move, a place that was marked is what it was marked: unless it was marked both ways,
  // or the sun sways there (an orbit that is not round, a tilted body away from its equator), or has crept since.
  const here = fitted.marks.filter((m) => degreesApart(m, { lat, lon }) <= SAME_PLACE_DEG);
  const seen = here.length && here.every((m) => m.light === here[0].light) ? (here[0].light ? 'light' : 'dark') : null;
  const seenAt = here.length ? Math.max(...here.map((m) => m.t)) : null;
  const sway = (h) => 2 * h.lead + 2 * h.dmax * Math.abs(sp);

  const ways = fitted.kept.map((f) => {
    const live = []; for (let i = 0; i < f.H.n; i++) if (f.rows[i].length) live.push(i);
    return {
      h: f.h, H: f.H, rows: f.rows, live, key: '', light: [], dark: [],
      fixed: f.h.rate === 0 && seen && sway(f.h) <= SAME_SUN_DEG ? seen : null,
    };
  });
  out.ways = ways.length;
  out.marksUsed = fitted.marksUsed;
  out.marksLeftOut = fitted.marksLeftOut;
  const moving = ways.filter((w) => w.h.rate !== 0);
  out.still = !moving.length;
  if (moving.length === ways.length) {
    const days = moving.map((w) => 360 / Math.abs(w.h.rate));
    const lo = Math.min(...days); const hi = Math.max(...days);
    if ((hi - lo) / lo <= DAY_AGREES) out.dayHours = Math.round(((lo + hi) / 2 / 3600) * 100) / 100;
  }

  /**
   * Under one way, with `dl` degrees of slack along the longitudes and `dd` in the sun's height: how far its ring
   * may have turned since the fit's moment for the place to be light whatever is still open, and for it to be dark.
   */
  const settle = (w, dl, dd) => {
    const key = `${dl}|${dd}`;
    if (w.key === key) return;
    w.key = key;
    const sm = Math.sin(Math.min(90, EDGE_DEG + w.h.extra) / DEG);
    let light = RING(); let dark = RING();
    for (const i of w.live) {
      const [from, to] = reach(w.h, w.H, i, dd);
      const cs = cosRange(sm, sp, cp, from, to).max;  // light for sure while the cosine of the sun's distance from noon is above this, at every height it can have
      const cn = cosRange(-sm, sp, cp, from, to).min; // dark for sure while it is below this
      const hs = cs >= 1 ? 0 : cs <= -1 ? 999 : Math.acos(cs) * DEG;
      const hd = cn >= 1 ? -1 : cn <= -1 ? 999 : Math.acos(cn) * DEG;
      for (const r of w.rows[i]) {
        const half = r.w / 2 + dl; const mid = r.a + r.w / 2;
        if (light.length && hs !== 999) light = within(light, lon - mid, hs - half);
        if (dark.length && hd !== -1) dark = hd === 999 ? [] : within(dark, lon - mid + 180, 180 - hd - half);
      }
      if (!light.length && !dark.length) break;
    }
    w.light = light; w.dark = dark;
  };
  const up = (x) => Math.ceil(x / DRIFT_STEP_DEG - 1e-9) * DRIFT_STEP_DEG;
  const wayVerdict = (w, dt, tAbs) => {
    if (w.fixed && (w.h.creep * Math.max(0, (tAbs - seenAt) / 1000)) <= SAME_SUN_DEG) return w.fixed;
    if (!w.live.length) return 'unknown';
    const age = Math.abs(dt);
    const dl = up(Math.min(180, grown(2 * w.h.lead, w.h.lrate, age) + w.h.creep * age)) + STEP_DEG;
    settle(w, dl, up(grown(2 * w.h.dmax, w.h.drate, age)));
    const shift = w.h.rate * dt;
    if (holds(w.light, shift)) return 'light';
    if (holds(w.dark, shift)) return 'dark';
    return 'unknown';
  };
  const verdictAt = (seconds) => {
    const dt = (t0 - fitted.ref) / 1000 + seconds;
    let verdict = null;
    for (const w of ways) {
      const v = wayVerdict(w, dt, t0 + seconds * 1000);
      if (v === 'unknown' || (verdict && v !== verdict)) return 'unknown';
      verdict = v;
    }
    return verdict || 'unknown';
  };

  out.state = verdictAt(0);
  if (out.state === 'unknown') {
    // Could anything be said of this place even with the sun's longitude known to the degree? Not while, under
    // every way, the heights still open include one at which the sun does not rise there and one at which it does
    // not set: then neither its noon nor its midnight is sure.
    const never = ways.every((w) => {
      if (w.fixed) return false;
      const sm = Math.sin(Math.min(90, EDGE_DEG + w.h.extra) / DEG);
      const noon = w.live.every((i) => cosRange(sm, sp, cp, ...reach(w.h, w.H, i, 0)).max < 1);
      const midnight = w.live.every((i) => cosRange(-sm, sp, cp, ...reach(w.h, w.H, i, 0)).min > -1);
      return !noon && !midnight;
    });
    if (never) { out.why = 'pole'; return out; }
  }
  if (!moving.length) return out; // nothing that is kept moves

  const fast = Math.max(...moving.map((w) => Math.abs(w.h.rate)));
  const slow = Math.min(...moving.map((w) => Math.abs(w.h.rate)));
  const step = STEP_DEG / fast;
  const steps = Math.min(MAX_STEPS, Math.ceil(Math.min(HORIZON_MAX_S, (1.25 * 360) / slow) / step));
  const iso = (s) => new Date(t0 + s * 1000).toISOString();
  if (out.state !== 'unknown') {
    const other = out.state === 'light' ? 'dark' : 'light';
    let from = null; let by = null;
    for (let i = 1; i <= steps; i++) {
      const v = verdictAt(i * step);
      if (from == null) { if (v === out.state) continue; from = i * step; }
      if (v === other) { by = i * step; break; }
    }
    if (from != null) out.change = { to: other, from: iso(from), by: by == null ? null : iso(by) };
  } else {
    for (let i = 1; i <= steps; i++) {
      const v = verdictAt(i * step);
      if (v !== 'unknown') { out.sure = { state: v, from: iso(i * step) }; break; }
    }
  }
  return out;
}

/** fitMarks and judge in one call. */
export function estimate({ hyps, marks, lat, lon, at }) {
  return judge(fitMarks(hyps, marks), lat, lon, at);
}
