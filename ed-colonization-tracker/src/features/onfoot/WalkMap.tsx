import { useEffect, useState } from 'react';
import { when, type EarlierWalk, type Here, type Mark, type MarkLocker, type TerminalCodes, type TerminalLocker, type TerminalRoom, type TrackPoint } from './useOnFoot';
import { bearingTo, compassWord as compass, frameWalk, metresApart, sayMetres, scaleBar, spreadLabels, stepWidth, MAP_WIDTH_DEFAULT, MAP_WIDTHS, type MapWidth } from './walkGeometry';
import { shortNames, shortNamesWhere } from './lockerNames';

const MARK_STYLE: Record<Mark['kind'], { colour: string; name: string }> = {
  landing: { colour: '#a3a3a3', name: 'where you landed' }, settlement: { colour: '#737373', name: 'settlement centre' },
  kill: { colour: '#f87171', name: 'bounty kill' }, download: { colour: '#38bdf8', name: 'download' },
};
const LOCKER = '#fbbf24'; const TERMINAL = '#c084fc'; const DONE = '#a3a3a3';
/** Pins carry their names and key codes from this many pixels to the metre. */
const NAMES_FROM = 2;

function MarkShape({ m, x, y, faint = false, labelLeft = false }: { m: Mark; x: number; y: number; faint?: boolean; labelLeft?: boolean }) {
  const c = MARK_STYLE[m.kind].colour;
  const o = faint ? 0.35 : 1;
  return (
    <g opacity={o}>
      <title>{`${m.label}${m.kind === 'kill' || m.kind === 'download' ? ` · ${when(m.at)}` : ''}`}</title>
      {m.kind === 'kill' && <path d={`M${x - 5},${y - 5} L${x + 5},${y + 5} M${x - 5},${y + 5} L${x + 5},${y - 5}`} stroke={c} strokeWidth="2" strokeLinecap="round" />}
      {m.kind === 'download' && <path d={`M${x},${y - 6} L${x + 6},${y} L${x},${y + 6} L${x - 6},${y} Z`} fill={c} stroke="#0a0a0a" strokeWidth="1" />}
      {m.kind === 'landing' && <path d={`M${x},${y - 8} L${x + 7},${y + 6} L${x - 7},${y + 6} Z`} fill="none" stroke={c} strokeWidth="1.5" />}
      {/* The settlement's name goes on whichever side of its ring has the room, so that it is never cut off at the edge. */}
      {m.kind === 'settlement' && <><circle cx={x} cy={y} r="9" fill="none" stroke={c} strokeWidth="1.5" strokeDasharray="3 3" /><text x={labelLeft ? x - 13 : x + 13} y={y + 4} fontSize="11" textAnchor={labelLeft ? 'end' : 'start'} fill="#a3a3a3">{m.label}</text></>}
    </g>
  );
}

// ---- what the commander has pinned (1.94.0) ----
// The journal names neither the container an item came from nor the room, so the app cannot learn by itself which
// spot is LOCKER 3. A terminal is pinned where a terminal shot was taken; a locker where the commander stood when
// they ticked it off. Both stay for later visits.
interface Pin { kind: 'terminal' | 'locker'; lat: number; lon: number; label: string; done: boolean; title: string }
/** Two pinned lockers this close could be taken for each other on the map, so they are told apart by their full names. */
const SAME_SPOT_M = 25;
function pinsOf(codes: TerminalCodes | null | undefined, radius: number | null): Pin[] {
  if (!codes) return [];
  const out: Pin[] = [];
  for (const t of codes.terminals ?? []) out.push({ kind: 'terminal', lat: t.lat, lon: t.lon, label: 'TERMINAL', done: false, title: `A terminal you read${t.at ? ` · last ${when(t.at)}` : ''}` });
  const pinned = codes.rooms.flatMap((r) => r.lockers.filter((l) => l.pin).map((l) => ({ l, r })));
  // On the map a pin's place says which locker it is, so the short name will do, unless another of the same short
  // name is pinned close by (or the body's size is not on file, when how close cannot be told).
  const names = shortNamesWhere(pinned.map(({ l }) => l.name), (i, j) => {
    const a = pinned[i].l.pin; const b = pinned[j].l.pin;
    const apart = a && b ? metresApart(a, b, radius) : null;
    return apart == null || apart <= SAME_SPOT_M;
  });
  pinned.forEach(({ l, r }, i) => {
    if (!l.pin) return;
    out.push({
      kind: 'locker', lat: l.pin.lat, lon: l.pin.lon, done: !!l.doneAt,
      label: `${names[i].toUpperCase()}${l.code ? ` ${l.code}` : ''}`,
      title: `${l.name}${r.room ? ` · ${r.room}` : ''}${l.code ? ` · key code ${l.code}` : ' · no key code'}${l.pin.at ? ` · pinned ${when(l.pin.at)}` : ''}`,
    });
  });
  return out;
}

/**
 * The width an element is shown at, in CSS pixels. The map is drawn in those units (1.94.0), so its words are the
 * size they are written at whatever the screen: drawn 640 units wide and shown in the 476 px an iPad leaves beside
 * the menu, a 13-unit label came out under 10 px.
 */
function useShownWidth(initial: number): [(el: HTMLDivElement | null) => void, number] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      if (w > 0) setWidth((old) => (Math.abs(old - w) >= 2 ? w : old));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

const WIDTH_KEY = 'onfoot.map.width';
function readWidth(): MapWidth {
  try {
    const v = localStorage.getItem(WIDTH_KEY);
    if (v === 'all') return 'all';
    const n = Number(v);
    if ((MAP_WIDTHS as readonly number[]).includes(n)) return n as MapWidth;
  } catch { /* no storage: the default */ }
  return MAP_WIDTH_DEFAULT;
}

/**
 * The walked track, north up, with a mark where each thing happened. Metres when the body's size is known.
 *
 * With `follow` it is the live map (1.90.0): a dot where the commander stands, pointing the way they face, and under
 * it, fainter, the tracks of earlier visits to the same place. Since 1.94.0 the live map is a window that follows the
 * commander (100 m across to begin with; minus and plus change it, "Whole walk" shows all of this visit), pickups are
 * not marked, and the terminals and lockers the commander has pinned are drawn with their key codes.
 */
export function WalkMap({ detail, here = null, earlier = [], compact = false, follow = false, codes = null }: {
  detail: { radius: number | null; points: TrackPoint[]; marks: Mark[] };
  here?: Here | null; earlier?: EarlierWalk[]; compact?: boolean; follow?: boolean; codes?: TerminalCodes | null;
}) {
  const [width, setWidth] = useState<MapWidth>(readWidth);
  const choose = (w: MapWidth | null) => {
    if (w == null) return;
    setWidth(w);
    try { localStorage.setItem(WIDTH_KEY, String(w)); } catch { /* not kept: it still applies now */ }
  };
  // One unit of the picture is one pixel on the screen, whatever the screen: the 2nd Screen's card is about 290 px
  // across, the page beside the menu on an iPad about 476, a desk far more.
  const [box, shown] = useShownWidth(compact ? 320 : 640);
  const W = Math.max(260, Math.min(shown, 1100)); const H = Math.round(Math.min(W * (compact ? 0.84 : 0.66), 560)); const PAD = compact ? 20 : 28;
  const pins = pinsOf(codes, detail.radius);
  const canZoom = follow && !!detail.radius;
  const across = canZoom && width !== 'all' ? width : null;
  const frame = frameWalk({ points: detail.points, marks: detail.marks, here, also: pins, radius: detail.radius }, { W, H, PAD }, { across });
  if (!frame) return null;
  const { sx, sy, scale } = frame;
  const at = (p: { lat: number; lon: number }) => `${sx(p).toFixed(1)},${sy(p).toFixed(1)}`;
  const inside = (p: { lat: number; lon: number }) => sx(p) >= 0 && sx(p) <= W && sy(p) >= 0 && sy(p) <= H;
  const line = detail.points.map(at).join(' ');
  const bar = scaleBar(frame);
  const counts = detail.marks.reduce<Record<string, number>>((m, x) => { m[x.kind] = (m[x.kind] || 0) + 1; return m; }, {});
  const last = detail.points.length ? detail.points[detail.points.length - 1] : null;
  const ship = detail.marks.find((m) => m.kind === 'landing') || null;
  const toShip = here && ship ? metresApart(here, ship, detail.radius) : null;

  // The pins in the picture, each with its label set clear of the others. Names and codes are written only where the
  // picture is close enough to tell the pins apart (two pixels to the metre or more): further out, six lockers of one
  // building are six labels on one spot, and they covered a whole-walk picture on the 2nd Screen's card.
  const FONT = compact ? 13 : 14;
  const named = !frame.metric || scale >= NAMES_FROM;
  const drawn = pins.filter(inside);
  const boxes = drawn.map((p) => ({ x: sx(p), y: sy(p), w: (p.label.length + (p.done ? 2 : 0)) * FONT * 0.68 + 8, h: FONT + 6 }));
  // No label covers the commander's own mark, nor another pin's.
  const spots = spreadLabels(boxes, { W, H, avoid: [...(here ? [{ x: sx(here) - 16, y: sy(here) - 16, w: 32, h: 32 }] : []), ...boxes.map((b) => ({ x: b.x - 7, y: b.y - 7, w: 14, h: 14 }))] });
  const terminals = pins.filter((p) => p.kind === 'terminal').length;
  const lockers = pins.filter((p) => p.kind === 'locker').length;
  const big = 'rounded border border-border bg-card text-foreground disabled:opacity-30 hover:bg-muted/40';

  return (
    <div className="mt-3" ref={box}>
      {canZoom && (
        <div className="flex flex-wrap items-center gap-2 mb-1.5">
          <button type="button" aria-label="Show more ground" disabled={!stepWidth(width, false)} onClick={() => choose(stepWidth(width, false))} className={`${big} h-11 ${compact ? 'w-11' : 'w-12'} text-2xl leading-none`}>−</button>
          <button type="button" aria-label="Closer in" disabled={!stepWidth(width, true)} onClick={() => choose(stepWidth(width, true))} className={`${big} h-11 ${compact ? 'w-11' : 'w-12'} text-2xl leading-none`}>+</button>
          <span className={`${compact ? 'text-sm' : 'text-base'} text-foreground tabular-nums`}>{width === 'all' ? 'Whole walk' : compact ? `${width} m across` : `${width} m across, following you`}</span>
          {width !== 'all' && <button type="button" onClick={() => choose('all')} className={`${big} ml-auto h-11 ${compact ? 'px-2' : 'px-3'} text-sm`}>Whole walk</button>}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto rounded border border-border bg-background" role="img" aria-label={follow ? 'Where you are, and the walk so far' : 'The walk on this visit'}>
        {/* Earlier visits to the same place, under everything and fainter: where the ground has been walked before. */}
        {earlier.map((w) => (
          <g key={w.id}>
            <title>{`Walked ${when(w.start)}`}</title>
            {w.points.length > 1 && <polyline points={w.points.map(at).join(' ')} fill="none" stroke="#a3a3a3" strokeOpacity="0.28" strokeWidth="1.2" strokeLinejoin="round" />}
            {w.marks.filter(inside).map((m, i) => <MarkShape key={`${m.kind}:${m.at}:${i}`} m={m} x={sx(m)} y={sy(m)} faint />)}
          </g>
        ))}
        {detail.points.length > 1 && <polyline points={line} fill="none" stroke="#38bdf8" strokeOpacity="0.55" strokeWidth="1.5" strokeLinejoin="round" />}
        {detail.points.filter(inside).map((p) => <circle key={p.at} cx={sx(p)} cy={sy(p)} r="1.6" fill="#38bdf8" fillOpacity="0.7" />)}
        {detail.marks.filter(inside).map((m, i) => <MarkShape key={`${m.kind}:${m.at}:${i}`} m={m} x={sx(m)} y={sy(m)} labelLeft={sx(m) > W / 2} />)}
        {drawn.map((p, i) => {
          const x = boxes[i].x; const y = boxes[i].y; const l = spots[i];
          const colour = p.kind === 'terminal' ? TERMINAL : p.done ? DONE : LOCKER;
          const moved = Math.abs(l.y + boxes[i].h / 2 - y) > boxes[i].h;
          return (
            <g key={`pin:${p.kind}:${p.label}:${i}`}>
              <title>{p.title}</title>
              {named && moved && <line x1={x} y1={y} x2={l.x > x ? l.x : l.x + boxes[i].w} y2={l.y + boxes[i].h / 2} stroke={colour} strokeOpacity="0.6" strokeWidth="1" />}
              {p.kind === 'terminal'
                ? <rect x={x - 5} y={y - 5} width="10" height="10" fill={colour} stroke="#0a0a0a" strokeWidth="1" />
                : <circle cx={x} cy={y} r="5" fill={p.done ? '#0a0a0a' : colour} stroke={colour} strokeWidth="2" />}
            </g>
          );
        })}
        {named && drawn.map((p, i) => {
          const l = spots[i];
          const colour = p.kind === 'terminal' ? TERMINAL : p.done ? DONE : LOCKER;
          return (
            <g key={`name:${p.kind}:${p.label}:${i}`}>
              <title>{p.title}</title>
              <rect x={l.x} y={l.y} width={boxes[i].w} height={boxes[i].h} rx="2" fill="#0a0a0a" fillOpacity="0.8" />
              <text x={l.x + 4} y={l.y + FONT + 1} fontSize={FONT} fontWeight="700" fill={colour} style={{ fontVariantNumeric: 'tabular-nums' }}>{p.done ? '✓ ' : ''}{p.label}</text>
            </g>
          );
        })}
        {here && (
          <g>
            <title>You are here</title>
            {/* From the last point the tracker kept to where you stand now. */}
            {last && <line x1={sx(last)} y1={sy(last)} x2={sx(here)} y2={sy(here)} stroke="#38bdf8" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="3 3" />}
            {here.heading != null && (
              <path d={`M${sx(here)},${sy(here) - 29} L${sx(here) + 7},${sy(here) - 12} L${sx(here) - 7},${sy(here) - 12} Z`} fill="#4ade80" stroke="#0a0a0a" strokeWidth="1" transform={`rotate(${here.heading} ${sx(here)} ${sy(here)})`} />
            )}
            <circle cx={sx(here)} cy={sy(here)} r="9" fill="#4ade80" stroke="#0a0a0a" strokeWidth="2" />
          </g>
        )}
        <text x={W - PAD} y={PAD - 8} fontSize="12" textAnchor="end" fill="#a3a3a3">N ↑</text>
        {bar && (
          <g>
            <line x1={PAD} y1={H - 14} x2={PAD + bar * scale} y2={H - 14} stroke="#a3a3a3" strokeWidth="2" />
            <text x={PAD + bar * scale + 6} y={H - 10} fontSize="12" fill="#a3a3a3">{bar >= 1000 ? `${bar / 1000} km` : `${bar} m`}</text>
          </g>
        )}
      </svg>
      {here && (
        <div className={`mt-1.5 ${compact ? 'text-sm' : 'text-base'} text-foreground`}>
          <span className="text-emerald-400">●</span> you{here.heading != null ? `, facing ${compass(here.heading)}` : ''}
          {toShip != null && ship ? ` · ship ${sayMetres(toShip)} to the ${compass(bearingTo(here, ship))}` : ''}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-xs text-muted-foreground">
        {!follow && <span><span className="text-sky-400">━</span> {detail.points.length} points walked</span>}
        {(['kill', 'download', 'landing', 'settlement'] as Mark['kind'][]).filter((kind) => counts[kind] && !(follow && (kind === 'settlement' || kind === 'landing'))).map((kind) => (
          <span key={kind}><span style={{ color: MARK_STYLE[kind].colour }}>●</span> {counts[kind]} {MARK_STYLE[kind].name}{counts[kind] > 1 && kind !== 'landing' && kind !== 'settlement' ? 's' : ''}</span>
        ))}
        {terminals > 0 && <span><span style={{ color: TERMINAL }}>■</span> {terminals} {terminals === 1 ? 'terminal' : 'terminals'} you read</span>}
        {lockers > 0 && <span><span style={{ color: LOCKER }}>●</span> {lockers} {lockers === 1 ? 'locker' : 'lockers'} pinned</span>}
        {!named && drawn.length > 0 && canZoom && <span>Names and key codes show closer in: press +.</span>}
        {earlier.length > 0 && !(follow && compact) && <span><span className="text-neutral-400">━</span> {earlier.length} earlier {earlier.length === 1 ? 'visit' : 'visits'} here, fainter</span>}
        {!detail.radius && <span>No scale: this body&rsquo;s size is not on file.</span>}
        {!compact && !follow && <span>A kill or download sits on the nearest point of the track in time; the tracker adds a point about every 15 m walked.</span>}
      </div>
    </div>
  );
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/** When a locker was ticked: the time alone today, the day with it otherwise. */
const tickedAt = (iso: string): string => {
  const d = new Date(iso);
  return sameDay(d, new Date()) ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : when(iso);
};

function LockerRow({ l, r, shown, codes, compact, onMark }: { l: TerminalLocker; r: TerminalRoom; shown: string; codes: TerminalCodes; compact: boolean; onMark?: MarkLocker }) {
  const done = !!l.doneAt;
  const look = done ? 'border-emerald-500/40 bg-emerald-500/10 text-muted-foreground' : l.code ? 'border-sky-500/50 bg-sky-500/5 text-foreground' : 'border-border text-muted-foreground';
  const inner = (
    <>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className={`block leading-tight ${compact ? 'text-sm' : 'text-base'} font-medium ${done ? 'line-through' : ''}`}>{shown}</span>
        {done && l.doneAt && <span className="block text-[11px] text-emerald-400/90">done {tickedAt(l.doneAt)}{l.pin ? ' · on the map' : ''}</span>}
      </span>
      <span className="flex items-center gap-2 shrink-0">
        {l.code
          ? <span className={`font-mono font-bold tabular-nums ${compact ? 'text-xl' : 'text-2xl'} ${done ? 'line-through' : 'text-sky-300'}`}>{l.code}</span>
          : <span className="text-xs whitespace-nowrap">no code</span>}
        {onMark && <span aria-hidden className={`${compact ? 'text-lg' : 'text-xl'} ${done ? 'text-emerald-400' : 'text-muted-foreground/40'}`}>{done ? '✓' : '○'}</span>}
      </span>
    </>
  );
  const box = `flex items-center justify-between gap-2 rounded-md border px-3 text-left w-full ${compact ? 'min-h-[44px] py-1' : 'min-h-[56px] py-1.5'} ${look}`;
  const title = l.code && l.at && l.at !== r.at ? `Code read ${when(l.at)}` : undefined;
  if (!onMark) return <div className={box} title={title}>{inner}</div>;
  return (
    <button type="button" aria-pressed={done} title={title} onClick={() => onMark(codes, r, l.name, !done)} className={`${box} active:scale-[0.98] transition-transform`}>
      {inner}
    </button>
  );
}

/** One room's rows. As many columns as fit the space the card really has: beside the menu an iPad leaves about 490 px. */
function RoomRows({ r, codes, compact, onMark }: { r: TerminalRoom; codes: TerminalCodes; compact: boolean; onMark?: MarkLocker }) {
  const shown = shortNames(r.lockers.map((l) => l.name)); // full names where two in the room would read alike
  return (
    <div className={`grid gap-2 mt-1 ${compact ? 'grid-cols-1' : 'grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))]'}`}>
      {r.lockers.map((l, i) => <LockerRow key={l.name} l={l} r={r} shown={shown[i]} codes={codes} compact={compact} onMark={onMark} />)}
    </div>
  );
}

/**
 * The key codes read off this settlement's terminals (1.91.0), the latest room first. Read from an F10 shot of a
 * terminal's Facilities screen; each is shown with when it was read, since nothing says a code holds on a later visit.
 *
 * Since 1.94.0 they are drawn large enough to read in the middle of a fight, and with `onMark` each row is a button:
 * a tap ticks the locker off as done (and, made on foot there, pins it on the map); a second tap unticks it.
 */
export function KeyCodes({ codes, compact = false, onMark }: { codes: TerminalCodes; compact?: boolean; onMark?: MarkLocker }) {
  const rooms = codes.rooms.filter((r) => r.lockers.length > 0);
  if (!rooms.length) return null;
  const ticked = rooms.reduce((n, r) => n + r.lockers.filter((l) => l.doneAt).length, 0);
  return (
    <div className={compact ? 'mt-2' : 'mt-4'}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Key codes</span>
        {onMark && <span className="text-xs text-muted-foreground">tap a row when it is done</span>}
        {onMark && ticked > 0 && (
          <button type="button" onClick={() => onMark(codes, null, null, false)} className="ml-auto rounded border border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">
            Clear {ticked} {ticked === 1 ? 'mark' : 'marks'}
          </button>
        )}
      </div>
      <div className={compact ? 'space-y-2' : 'space-y-3'}>
        {rooms.map((r) => (
          <div key={`${r.building}|${r.room}`}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className={`${compact ? 'text-sm' : 'text-lg'} font-bold text-foreground`}>{r.room ?? 'A room'}</span>
              <span className="text-xs text-muted-foreground">{r.building ? `${r.building} · ` : ''}read {when(r.at)}</span>
            </div>
            <RoomRows r={r} codes={codes} compact={compact} onMark={onMark} />
          </div>
        ))}
      </div>
      {!compact && (
        <p className="mt-2 text-xs text-muted-foreground">
          Read from your F10 shots of a terminal&rsquo;s Facilities screen. Whether a code is the same on a later visit is not known.
          {onMark ? ' A tick stays until you tap the row again or clear the marks; one made on foot here pins that locker on the map where you stand.' : ''}
        </p>
      )}
    </div>
  );
}
