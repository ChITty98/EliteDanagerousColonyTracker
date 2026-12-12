import { when, type EarlierWalk, type Here, type Mark, type TerminalCodes, type TrackPoint } from './useOnFoot';
import { bearingTo, compassWord as compass, frameWalk, metresApart, sayMetres, scaleBar } from './walkGeometry';

const MARK_STYLE: Record<Mark['kind'], { colour: string; name: string }> = {
  landing: { colour: '#a3a3a3', name: 'where you landed' }, settlement: { colour: '#737373', name: 'settlement centre' },
  kill: { colour: '#f87171', name: 'bounty kill' }, pickup: { colour: '#fbbf24', name: 'pickup' }, download: { colour: '#38bdf8', name: 'download' },
};

function MarkShape({ m, x, y, faint = false, labelLeft = false }: { m: Mark; x: number; y: number; faint?: boolean; labelLeft?: boolean }) {
  const c = MARK_STYLE[m.kind].colour;
  const o = faint ? 0.35 : 1;
  return (
    <g opacity={o}>
      <title>{`${m.label}${m.kind === 'kill' || m.kind === 'pickup' || m.kind === 'download' ? ` · ${when(m.at)}` : ''}`}</title>
      {m.kind === 'kill' && <path d={`M${x - 5},${y - 5} L${x + 5},${y + 5} M${x - 5},${y + 5} L${x + 5},${y - 5}`} stroke={c} strokeWidth="2" strokeLinecap="round" />}
      {m.kind === 'pickup' && <circle cx={x} cy={y} r={faint ? 3.5 : 4.5} fill={c} stroke="#0a0a0a" strokeWidth="1" />}
      {m.kind === 'download' && <path d={`M${x},${y - 6} L${x + 6},${y} L${x},${y + 6} L${x - 6},${y} Z`} fill={c} stroke="#0a0a0a" strokeWidth="1" />}
      {m.kind === 'landing' && <path d={`M${x},${y - 8} L${x + 7},${y + 6} L${x - 7},${y + 6} Z`} fill="none" stroke={c} strokeWidth="1.5" />}
      {/* The settlement's name goes on whichever side of its ring has the room, so that it is never cut off at the edge. */}
      {m.kind === 'settlement' && <><circle cx={x} cy={y} r="9" fill="none" stroke={c} strokeWidth="1.5" strokeDasharray="3 3" /><text x={labelLeft ? x - 13 : x + 13} y={y + 4} fontSize="11" textAnchor={labelLeft ? 'end' : 'start'} fill="#a3a3a3">{m.label}</text></>}
    </g>
  );
}

/**
 * The walked track, north up, with a mark where each thing happened. Metres when the body's size is known.
 * With `here` it is the live map (1.90.0): a dot where the commander stands, pointing the way they face, and under
 * it, fainter, the tracks and pickup spots of earlier visits to the same place.
 */
export function WalkMap({ detail, here = null, earlier = [], compact = false }: {
  detail: { radius: number | null; points: TrackPoint[]; marks: Mark[] };
  here?: Here | null; earlier?: EarlierWalk[]; compact?: boolean;
}) {
  // The 2nd Screen's card is narrow (about 290 px across beside the other cards): a smaller picture there, so that
  // the dot, the marks and the words are drawn large enough to read at a glance.
  const W = compact ? 360 : 640; const H = compact ? 300 : 380; const PAD = compact ? 22 : 28;
  const frame = frameWalk({ points: detail.points, marks: detail.marks, here, earlier, radius: detail.radius }, { W, H, PAD });
  if (!frame) return null;
  const { sx, sy, scale } = frame;
  const at = (p: { lat: number; lon: number }) => `${sx(p).toFixed(1)},${sy(p).toFixed(1)}`;
  const line = detail.points.map(at).join(' ');
  const bar = scaleBar(frame);
  const counts = detail.marks.reduce<Record<string, number>>((m, x) => { m[x.kind] = (m[x.kind] || 0) + 1; return m; }, {});
  const last = detail.points.length ? detail.points[detail.points.length - 1] : null;
  const ship = detail.marks.find((m) => m.kind === 'landing') || null;
  const toShip = here && ship ? metresApart(here, ship, detail.radius) : null;
  return (
    <div className="mt-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto rounded border border-border bg-background" role="img" aria-label={here ? 'Where you are, and the walk so far' : 'The walk on this visit'}>
        {/* Earlier visits to the same place, under everything and fainter. */}
        {earlier.map((w) => (
          <g key={w.id}>
            <title>{`Walked ${when(w.start)}`}</title>
            {w.points.length > 1 && <polyline points={w.points.map(at).join(' ')} fill="none" stroke="#a3a3a3" strokeOpacity="0.28" strokeWidth="1.2" strokeLinejoin="round" />}
            {w.marks.map((m, i) => <MarkShape key={`${m.kind}:${m.at}:${i}`} m={m} x={sx(m)} y={sy(m)} faint />)}
          </g>
        ))}
        {detail.points.length > 1 && <polyline points={line} fill="none" stroke="#38bdf8" strokeOpacity="0.55" strokeWidth="1.5" strokeLinejoin="round" />}
        {detail.points.map((p) => <circle key={p.at} cx={sx(p)} cy={sy(p)} r="1.6" fill="#38bdf8" fillOpacity="0.7" />)}
        {detail.marks.map((m, i) => <MarkShape key={`${m.kind}:${m.at}:${i}`} m={m} x={sx(m)} y={sy(m)} labelLeft={sx(m) > W / 2} />)}
        {here && (
          <g>
            <title>You are here</title>
            {/* From the last point the tracker kept to where you stand now. */}
            {last && <line x1={sx(last)} y1={sy(last)} x2={sx(here)} y2={sy(here)} stroke="#38bdf8" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="3 3" />}
            {here.heading != null && (
              <path d={`M${sx(here)},${sy(here) - 17} L${sx(here) + 6},${sy(here) - 7} L${sx(here) - 6},${sy(here) - 7} Z`} fill="#4ade80" transform={`rotate(${here.heading} ${sx(here)} ${sy(here)})`} />
            )}
            <circle cx={sx(here)} cy={sy(here)} r="6" fill="#4ade80" stroke="#0a0a0a" strokeWidth="1.5" />
          </g>
        )}
        <text x={W - PAD} y={PAD - 8} fontSize="11" textAnchor="end" fill="#a3a3a3">N ↑</text>
        {bar && (
          <g>
            <line x1={PAD} y1={H - 14} x2={PAD + bar * scale} y2={H - 14} stroke="#a3a3a3" strokeWidth="2" />
            <text x={PAD + bar * scale + 6} y={H - 10} fontSize="11" fill="#a3a3a3">{bar >= 1000 ? `${bar / 1000} km` : `${bar} m`}</text>
          </g>
        )}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-[11px] text-muted-foreground">
        {here && (
          <span className="text-foreground">
            <span className="text-emerald-400">●</span> you{here.heading != null ? `, facing ${compass(here.heading)}` : ''}
            {toShip != null && ship ? ` · ship ${sayMetres(toShip)} to the ${compass(bearingTo(here, ship))}` : ''}
          </span>
        )}
        <span><span className="text-sky-400">━</span> {detail.points.length} points walked</span>
        {(['kill', 'pickup', 'download', 'landing', 'settlement'] as Mark['kind'][]).filter((kind) => counts[kind]).map((kind) => (
          <span key={kind}><span style={{ color: MARK_STYLE[kind].colour }}>●</span> {counts[kind]} {MARK_STYLE[kind].name}{counts[kind] > 1 && kind !== 'landing' && kind !== 'settlement' ? 's' : ''}</span>
        ))}
        {earlier.length > 0 && <span><span className="text-neutral-400">━</span> {earlier.length} earlier {earlier.length === 1 ? 'visit' : 'visits'} here, fainter</span>}
        {!detail.radius && <span>No scale: this body&rsquo;s size is not on file.</span>}
        {!compact && <span>A mark sits on the nearest point of the track in time; the tracker adds a point about every 15 m walked.</span>}
      </div>
    </div>
  );
}

/** A locker's name beside its room's: "Industrial Locker 3" is "Locker 3". */
const shortLocker = (name: string): string => name.replace(/^.*\b(locker\s+\S+)\s*$/i, '$1');

/**
 * The key codes read off this settlement's terminals (1.91.0), the latest room first. Read from an F10 shot of a
 * terminal's Facilities screen; each is shown with when it was read, since nothing says a code holds on a later visit.
 */
export function KeyCodes({ codes, compact = false }: { codes: TerminalCodes; compact?: boolean }) {
  const rooms = codes.rooms.filter((r) => r.lockers.length > 0);
  if (!rooms.length) return null;
  return (
    <div className={compact ? 'mt-2' : 'mt-3'}>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Key codes</div>
      <div className="space-y-1.5">
        {rooms.map((r) => (
          <div key={`${r.building}|${r.room}`}>
            <div className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{r.room ?? 'A room'}</span>
              {r.building ? ` · ${r.building}` : ''} · read {when(r.at)}
            </div>
            <div className="flex flex-wrap gap-1.5 mt-0.5">
              {r.lockers.map((l) => (
                <span
                  key={l.name}
                  title={l.code && l.at && l.at !== r.at ? `Code read ${when(l.at)}` : undefined}
                  className={`rounded border px-2 py-0.5 text-xs ${l.code ? 'border-sky-500/40 text-foreground' : 'border-border text-muted-foreground'}`}
                >
                  {shortLocker(l.name)} {l.code ? <span className="font-mono font-bold text-sky-300 tabular-nums">{l.code}</span> : <span>no code</span>}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      {!compact && <p className="mt-1 text-[11px] text-muted-foreground">Read from your F10 shots of a terminal&rsquo;s Facilities screen. Whether a code is the same on a later visit is not known.</p>}
    </div>
  );
}
