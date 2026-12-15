/**
 * Approach slope: altitude against distance to the target, on log axes. One drawing, shown in two places.
 *
 * The Approach page shows it whole: heading, legend, the hover box with the one-second samples, the footnotes.
 * The 2nd Screen's approach takeover shows it `compact` (1.97.1): the graph alone, with lettering large enough to read
 * at arm's length and every other tick named, so the names never run into each other.
 *
 * What it draws: the run so far coloured by phase, the shortest run dashed, the envelope of the clean runs shaded,
 * the corridor from the glide's start, a dot at each mark, and the ship at the latest fix while the run is live.
 */
import { useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';

// ---- the parts of a run the graph reads (server/journal/approach.js) -----------------------------
export interface ChartSample { t: number; dist: number | null; alt: number | null; slope?: number | null; speed?: number | null }
export interface ChartMark { kind: string; t: number; dist?: number | null; alt?: number | null }
export interface ChartRun { marks: ChartMark[]; samples: ChartSample[]; totalS?: number; startedAt?: string }
export interface ChartSummary {
  envelope?: { dist: number; min: number; max: number }[];
  corridor?: [number, number];
  recommendation?: { corridor?: [number, number]; nominalCorridor?: boolean; glideStart?: { distM: number; altM: number } | null } | null;
}

// ---- shared with the Approach page -----------------------------------------------------------------
export const PHASE_COLOR: Record<string, string> = { 'Gravity well': '#7fb3f0', 'Orbital cruise': '#3987e5', Glide: '#d95926', 'Normal flight': '#2ec48f', Docking: '#199e70' };
export const km = (m: number | null | undefined) => (m == null ? '—' : m < 1000 ? `${Math.round(m)} m` : `${Math.round(m / 1000)} km`);
export const alt = (m: number | null | undefined) => (m == null ? '—' : m >= 10000 ? `${Math.round(m / 1000)} km` : `${(m / 1000).toFixed(1)} km`);
export const fmtT = (s: number | null | undefined) => (s == null ? '—' : `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);
export const when = (iso: string | undefined) => { if (!iso) return ''; const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function phaseAt(marks: ChartMark[], t: number): string {
  const at = (k: string) => marks.find((m) => m.kind === k)?.t ?? null;
  const gs = at('glide_start'), ge = at('glide_end'), dr = at('docking_requested'), ab = at('approach_body');
  if (dr != null && t >= dr) return 'Docking';
  if (ge != null && t >= ge) return 'Normal flight';
  if (gs != null && t >= gs) return 'Glide';
  if (marks.some((m) => m.kind === 'position_fix') && (ab == null || t < ab)) return 'Gravity well';
  return 'Orbital cruise';
}
export function valueAtDistance(samples: ChartSample[], dist: number, key: 't' | 'alt'): number | null {
  const pts = samples.filter((s) => s.dist != null && s[key] != null);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (dist <= a.dist! && dist >= b.dist!) { const u = a.dist === b.dist ? 0 : (a.dist! - dist) / (a.dist! - b.dist!); return (a[key] as number) + ((b[key] as number) - (a[key] as number)) * u; }
  }
  return null;
}

// ---- slope chart --------------------------------------------------------------------------------
export function SlopeChart({ run, reference, summary, live, compact = false }: { run: ChartRun | null; reference: ChartRun | null; summary: ChartSummary | null; live: boolean; compact?: boolean }) {
  // Compact: larger lettering needs a wider left margin and a deeper foot.
  const W = 1040, H = 430, L = compact ? 86 : 64, R = 30, T = 28, B = compact ? 64 : 56, PW = W - L - R, PH = H - T - B;
  const F = compact ? 15 : 11;          // tick lettering
  const CAP = compact ? 12 : 11;        // the axis captions
  const K = compact ? 1.4 : 1;          // strokes, dots and the ship
  const samples = run?.samples || [];
  const refSamples = reference?.samples || [];
  const maxDist = Math.max(20000, ...samples.map((s) => s.dist ?? 0), ...refSamples.map((s) => s.dist ?? 0));
  const maxAlt = Math.max(5000, ...samples.map((s) => s.alt ?? 0), ...refSamples.map((s) => s.alt ?? 0));
  // Log axes: a run spans 500 km of run-up and 200 m of final, and the last few kilometres are the
  // ones that matter. log10(1 + km) keeps zero at the target and gives the last 10 km about a third of
  // the plot whatever the body. Slopes are read from the numbers, never by eye.
  const NICE = [500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000];
  const xTop = NICE.find((v) => v >= maxDist) ?? maxDist, yTop = NICE.find((v) => v >= maxAlt) ?? maxAlt;
  const lg = (m: number) => Math.log10(1 + m / 1000);
  const x = (d: number) => L + (1 - lg(Math.max(0, d)) / lg(xTop)) * PW, y = (a: number) => T + (1 - lg(Math.max(0, a)) / lg(yTop)) * PH;
  const xTicks = [0, ...NICE.filter((v) => v <= xTop)];
  const yTicks = [0, ...NICE.filter((v) => v <= yTop)];
  // Compact: every line is drawn, every other one is named (target, 1, 5, 20, 100, 500 km).
  const named = (i: number) => !compact || i % 2 === 0;
  const path = (pts: ChartSample[]) => 'M' + pts.filter((s) => s.dist != null && s.alt != null).map((s) => `${x(s.dist!).toFixed(1)},${y(s.alt!).toFixed(1)}`).join(' L');
  const marks = (run?.marks || []).filter((m) => m.dist != null && m.alt != null && m.kind !== 'target_known');
  const [hover, setHover] = useState<{ s: ChartSample; px: number; py: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const env = summary?.envelope || [];
  const corridor = summary?.recommendation?.corridor || summary?.corridor || [15, 55];
  const gs = run?.marks.find((m) => m.kind === 'glide_start') || (summary?.recommendation?.glideStart ? { dist: summary.recommendation.glideStart.distM, alt: summary.recommendation.glideStart.altM } : null);
  const wedge = (deg: number) => { if (!gs || gs.dist == null || gs.alt == null) return ''; const rad = deg * Math.PI / 180; const runM = gs.alt / Math.tan(rad); const end = runM <= gs.dist ? [gs.dist - runM, 0] : [0, gs.alt - gs.dist * Math.tan(rad)]; const pts: string[] = []; for (let i = 0; i <= 30; i++) { const u = i / 30; pts.push(`${x(gs.dist + (end[0] - gs.dist) * u).toFixed(1)},${y(gs.alt + (end[1] - gs.alt) * u).toFixed(1)}`); } return pts.join(' L'); };
  const onMove = (ev: ReactMouseEvent<SVGRectElement>) => {
    const el = svgRef.current; if (!el || !samples.length) return;
    const rect = el.getBoundingClientRect(); const px = (ev.clientX - rect.left) * (W / rect.width);
    let best: ChartSample | null = null; for (const s of samples) if (s.dist != null && (best == null || Math.abs(x(s.dist) - px) < Math.abs(x(best.dist!) - px))) best = s;
    if (best) setHover({ s: best, px: x(best.dist!), py: y(best.alt ?? 0) });
  };
  const phasePaths = useMemo(() => {
    const out: { phase: string; d: string }[] = [];
    if (!run) return out;
    for (const p of Object.keys(PHASE_COLOR)) {
      const seg = samples.filter((s) => phaseAt(run.marks, s.t) === p);
      if (seg.length < 1) continue;
      const next = samples[samples.indexOf(seg[seg.length - 1]) + 1];
      const pts = next ? seg.concat([next]) : seg;
      if (pts.length >= 2) out.push({ phase: p, d: path(pts) });
    }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, samples.length, xTop, yTop, compact]); // eslint-disable-line react-hooks/exhaustive-deps

  const svg = (
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className={compact ? 'w-full block' : 'w-full min-w-[640px] block'} role="img" aria-label="Approach profile">
      {yTicks.map((a) => <line key={`gy${a}`} x1={L} x2={W - R} y1={y(a)} y2={y(a)} stroke="rgba(148,163,184,0.14)" />)}
      {xTicks.map((d) => <line key={`gx${d}`} x1={x(d)} x2={x(d)} y1={T} y2={H - B} stroke="rgba(148,163,184,0.14)" />)}
      {yTicks.map((a, i) => (named(i) ? <text key={`ty${a}`} x={L - 10} y={y(a) + (compact ? 5 : 4)} textAnchor="end" fontSize={F} fill="#94a3b8" fontFamily="monospace">{a === 0 ? '0' : `${a / 1000} km`}</text> : null))}
      {xTicks.map((d, i) => (named(i) ? <text key={`tx${d}`} x={x(d)} y={H - B + F + 7} textAnchor="middle" fontSize={F} fill="#94a3b8" fontFamily="monospace">{d === 0 ? 'target' : `${d / 1000} km`}</text> : null))}
      <text x={(L + W - R) / 2} y={H - 8} textAnchor="middle" fontSize={CAP} fill="#64748b" letterSpacing="0.06em">DISTANCE TO THE TARGET · LOG</text>
      <text x={14} y={T + 4} textAnchor="end" fontSize={CAP} fill="#64748b" letterSpacing="0.06em" transform={`rotate(-90 14 ${T + 4})`}>ALTITUDE · LOG</text>
      {env.length > 1 ? <path d={'M' + env.map((e) => `${x(e.dist).toFixed(1)},${y(e.max).toFixed(1)}`).join(' L') + ' L' + [...env].reverse().map((e) => `${x(e.dist).toFixed(1)},${y(e.min).toFixed(1)}`).join(' L') + ' Z'} fill="rgba(148,163,184,0.16)" /> : null}
      {gs ? <>
        <path d={`M${wedge(corridor[0])} L${wedge(corridor[1]).split(' L').reverse().join(' L')} Z`} fill="rgba(148,163,184,0.05)" />
        <path d={`M${wedge(corridor[0])}`} fill="none" stroke="#64748b" strokeWidth={1.2 * K} strokeDasharray="5 4" />
        <path d={`M${wedge(corridor[1])}`} fill="none" stroke="#64748b" strokeWidth={1.2 * K} strokeDasharray="5 4" />
      </> : null}
      {refSamples.length > 1 ? <path d={path(refSamples)} fill="none" stroke="#cbd5e1" strokeWidth={1.6 * K} strokeDasharray="6 5" opacity={0.85} /> : null}
      {phasePaths.map((p) => <path key={p.phase} d={p.d} fill="none" stroke={PHASE_COLOR[p.phase]} strokeWidth={2.5 * K} strokeLinejoin="round" strokeLinecap="round" />)}
      {marks.map((m) => (
        <g key={`${m.kind}-${m.t}`}>
          <circle cx={x(m.dist!)} cy={y(m.alt!)} r={7 * K} fill="#111827" />
          <circle cx={x(m.dist!)} cy={y(m.alt!)} r={5 * K} fill={PHASE_COLOR[phaseAt(run!.marks, m.t)] || '#e2e8f0'} />
        </g>
      ))}
      {live && samples.length ? (() => { const s = samples[samples.length - 1]; return s.dist != null ? <g transform={`translate(${x(s.dist)},${y(s.alt ?? 0)})${compact ? ` scale(${K})` : ''}`}><circle r={9} fill="#111827" /><path d="M-7,6 L0,-8 L7,6 L0,3 Z" fill="#e2e8f0" /></g> : null; })() : null}
      {!compact && hover ? <g><line x1={hover.px} x2={hover.px} y1={T} y2={H - B} stroke="#64748b" strokeDasharray="3 3" /><circle cx={hover.px} cy={hover.py} r={7} fill="#111827" /><circle cx={hover.px} cy={hover.py} r={5} fill={PHASE_COLOR[phaseAt(run?.marks || [], hover.s.t)]} /></g> : null}
      {!compact ? <rect x={L} y={T} width={PW} height={PH} fill="transparent" style={{ cursor: 'crosshair' }} onMouseMove={onMove} onMouseLeave={() => setHover(null)} /> : null}
    </svg>
  );

  if (compact) return <div data-testid="approach-graph">{svg}</div>;

  return (
    <div className="bg-card border border-border rounded-lg p-4 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Approach slope — altitude against distance to the target{live ? <span className="text-primary text-xs ml-2">live</span> : null}</h2>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {Object.entries(PHASE_COLOR).map(([p, c]) => <span key={p} className="inline-flex items-center gap-1.5"><i className="inline-block w-3.5 h-[3px] rounded" style={{ background: c }}></i>{p.toLowerCase()}</span>)}
          {reference ? <span className="inline-flex items-center gap-1.5"><i className="inline-block w-3.5 h-[2px]" style={{ background: 'repeating-linear-gradient(90deg,#cbd5e1 0 5px,transparent 5px 8px)' }}></i>shortest run · {fmtT(reference.totalS)} · {when(reference.startedAt)}</span> : null}
          {env.length ? <span className="inline-flex items-center gap-1.5"><i className="inline-block w-3.5 h-2.5 rounded" style={{ background: 'rgba(148,163,184,0.25)' }}></i>envelope of your clean runs</span> : null}
          <span className="inline-flex items-center gap-1.5"><i className="inline-block w-3.5 h-[2px]" style={{ background: 'repeating-linear-gradient(90deg,#64748b 0 4px,transparent 4px 7px)' }}></i>corridor {corridor[0]}–{corridor[1]}°{summary?.recommendation?.nominalCorridor === false ? '' : ' (nominal)'}</span>
        </div>
      </div>
      <div className="relative overflow-x-auto">
        {svg}
        {hover ? (() => {
          const s = hover.s; const rt = reference ? valueAtDistance(refSamples, s.dist!, 't') : null; const ra = reference ? valueAtDistance(refSamples, s.dist!, 'alt') : null;
          return (
            <div className="absolute pointer-events-none bg-[#0b1220] border border-border rounded-lg px-3 py-2 text-xs shadow-xl" style={{ left: Math.min(hover.px / W * 100, 78) + '%', top: 12 }}>
              <div className="font-semibold mb-1" style={{ color: PHASE_COLOR[phaseAt(run?.marks || [], s.t)] }}>{phaseAt(run?.marks || [], s.t)}</div>
              <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono">
                <span className="text-muted-foreground">time</span><span className="text-right">+{fmtT(s.t)}</span>
                <span className="text-muted-foreground">to target</span><span className="text-right">{km(s.dist)}</span>
                <span className="text-muted-foreground">altitude</span><span className="text-right">{alt(s.alt)}</span>
                <span className="text-muted-foreground">slope</span><span className="text-right">{s.slope != null ? `${s.slope}° down` : '—'}</span>
                <span className="text-muted-foreground">closing</span><span className="text-right">{s.speed != null ? `${s.speed} m/s` : '—'}</span>
                <span className="text-muted-foreground">vs shortest</span><span className="text-right">{rt == null ? '—' : Math.abs(rt - s.t) < 0.5 ? 'level' : `${Math.abs(Math.round(rt - s.t))} s ${rt - s.t > 0 ? 'ahead' : 'behind'}`}</span>
                <span className="text-muted-foreground">height vs shortest</span><span className="text-right">{ra == null || s.alt == null ? '—' : `${(s.alt - ra) >= 0 ? '+' : ''}${((s.alt - ra) / 1000).toFixed(1)} km`}</span>
              </div>
            </div>
          );
        })() : null}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span>log axes: the last few kilometres get the room, so slopes are read from the numbers, not by eye</span>
        <span>hover for the one-second samples</span>
        <span>you fly left to right; the target is at zero</span>
      </div>
    </div>
  );
}
