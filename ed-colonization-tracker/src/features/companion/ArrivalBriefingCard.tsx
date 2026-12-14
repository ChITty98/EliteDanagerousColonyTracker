import { useEffect, useState, type ReactNode } from 'react';
import { sseSubscribe } from '@/services/sseBus';
import { briefingWords, type DaylightEstimate } from './daylightWords';

/**
 * 🛬 Arrival briefing (1.64.0) — what matters at the station the commander is coming in to, in the ship
 * being flown: who runs it and who the trade here is credited to, what the hauling session should buy,
 * what is worth carrying out and what is worth bringing in.
 *
 * Built by server/journal/arrivalBriefing.js and pushed over SSE from the moment a station is targeted
 * (server/journal/arrival.js); this file only draws it. Drawn rather than listed: the hold as a bar that
 * fills with the load, the pads lit for this ship (only when they are a problem), the commander's trade
 * in this system as a stacked meter with this station's owner picked out. Facts only, no advice.
 */

interface TradeEnd {
  marketId: number; station: string; system: string; ly: number;
  at?: string; source?: 'you' | 'eddn';
  owner: string | null; starred: boolean;
  price?: number; demand?: number; stock?: number;
}
interface Flown { perT: number; tonnes: number; days: number; lastAt: string }
interface FeedRow { faction: string; boughtT: number; spent: number; soldT: number; profit: number; boughtShare: number; profitShare: number; starred: boolean; here: boolean }
interface WorkRow { faction: string; boughtT: number; spent: number; soldT: number; profit: number; missions: number; influencePlus: number; starred: boolean; here: boolean; before?: number | null; after?: number | null; delta?: number | null }
interface PadCounts { small: number; medium: number; large: number }

export interface ArrivalBriefing {
  builtAt: string;
  stage: 'targeted' | 'dropped' | 'approach' | 'requested' | 'denied' | 'granted' | 'docked';
  pad: number | null;
  deniedReason: string | null;
  station: { marketId: number | null; name: string; system: string; visits: number; lastDocked: string | null; firstVisit: boolean };
  ship: { type: string | null; label: string | null; hold: number; holdKnown: boolean; aboard: number; free: number; need: number | null };
  landing: { pads: PadCounts | null; need: number | null; fits: boolean | null; usable: number | null; matters: boolean; gravity: number | null; body: string | null };
  owner: { name: string; starred: boolean; via: string | null; asOf: string | null; influence: number | null; delta: number | null; standing: string | null; states: string; readingAt: string | null } | null;
  war: { kind: string; status: string; against: string; againstStarred: boolean; score: [number, number]; stakeHere: boolean } | null;
  credit: { faction: string; starred: boolean; starredHere: { faction: string; stations: string[] }[] } | null;
  feed: { d30: FeedRow[]; life: FeedRow[] } | null;
  pending: { tickAt: string; rows: WorkRow[]; closed: { from: string; to: string; rows: WorkRow[] }[] } | null;
  hold: { key: string; name: string; tonnes: number; priceHere: number | null; demandHere: number | null; bestNearby: TradeEnd | null }[];
  haul: { projectId: string; project: string; lines: { key: string; name: string; toBuy: number; onCarrier: number; stock: number; price: number; starredAlso: TradeEnd | null }[]; fill: { name: string; tonnes: number }[]; free: number; hold: number } | null;
  deals: { key: string; name: string; price: number; stock: number; mean: number | null; to: TradeEnd; perT: number; load: number | null; perLoad: number | null; flown: Flown | null }[];
  wanted: { key: string; name: string; pays: number; demand: number; from: TradeEnd; perT: number; load: number | null; perLoad: number | null; flown: Flown | null }[];
  proven: { key: string; name: string; to: TradeEnd; perT: number; tonnes: number; days: number; lastAt: string }[];
  market: { at: string; source: 'you' | 'eddn' } | null;
  /** Light or dark at a surface place (1.95.0); null anywhere the journal gives no position for. */
  daylight?: (DaylightEstimate & { body: string }) | null;
}

function apiUrl(path: string): string {
  let t: string | null = null;
  try { t = sessionStorage.getItem('colony-token') || localStorage.getItem('colony-token'); } catch { /* no storage */ }
  return t ? `${path}${path.includes('?') ? '&' : '?'}token=${t}` : path;
}

/** The briefing the server holds now, kept current over SSE. Null when no station is being come in to. */
export function useArrivalBriefing(): ArrivalBriefing | null {
  const [briefing, setBriefing] = useState<ArrivalBriefing | null>(null);
  useEffect(() => {
    let alive = true;
    let pushes = 0; // a push that lands while a fetch is in flight is the newer of the two
    const load = () => {
      const mine = pushes;
      fetch(apiUrl('/api/arrival-briefing'))
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { briefing?: ArrivalBriefing | null } | null) => { if (alive && d && pushes === mine) setBriefing(d.briefing ?? null); })
        .catch(() => { /* the next push carries it */ });
    };
    load();
    const offs = [
      sseSubscribe('arrival_briefing', (ev) => { pushes += 1; setBriefing((ev as { briefing?: ArrivalBriefing | null }).briefing ?? null); }),
      sseSubscribe('__open', load), // a reconnect may have missed one
    ];
    return () => { alive = false; offs.forEach((off) => off()); };
  }, []);
  return briefing;
}

// ---- words and figures ----
const n0 = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? '—' : Math.round(v).toLocaleString());
const money = (v: number): string => {
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a >= 1e9) return `${sign}${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2)}M`;
  if (a >= 1e4) return `${sign}${Math.round(a / 1e3).toLocaleString()}k`;
  return `${sign}${Math.round(a).toLocaleString()}`;
};
const share = (v: number): string => `${(v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0)}%`;
const infl = (v: number): string => `${(v * 100).toFixed(1)}%`;
const points = (d: number): string => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d * 100).toFixed(1)}`;
function ago(iso: string | null | undefined, now: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, (now - t) / 60000);
  if (m < 2) return 'just now';
  if (m < 90) return `${Math.round(m)} min ago`;
  const h = m / 60;
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
const zTime = (iso: string): string => `${iso.slice(11, 16)}Z`;
const zDay = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const ord = (n: number): string => {
  if (n % 100 >= 11 && n % 100 <= 13) return `${n}th`;
  const s = n % 10;
  return s === 1 ? `${n}st` : s === 2 ? `${n}nd` : s === 3 ? `${n}rd` : `${n}th`;
};
/** "TooLarge" → "too large": the journal's own word for it, spaced. */
const spaced = (camel: string): string => camel.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const where = (ly: number): string => (ly === 0 ? 'same system' : `${ly.toLocaleString()} ly`);
const SOURCE: Record<string, string> = { you: 'your read', eddn: 'another pilot’s upload' };

const STAGE: Record<ArrivalBriefing['stage'], string> = {
  targeted: 'Targeted', dropped: 'Dropped in', approach: 'On approach', requested: 'Docking requested',
  denied: 'Docking denied', granted: 'Cleared', docked: 'Docked',
};
const FRAME: Record<ArrivalBriefing['stage'], string> = {
  targeted: 'border-sky-500/40 bg-sky-500/5', dropped: 'border-sky-500/40 bg-sky-500/5', approach: 'border-sky-500/40 bg-sky-500/5',
  requested: 'border-sky-500/50 bg-sky-500/5', denied: 'border-red-500/60 bg-red-500/10',
  granted: 'border-emerald-500/50 bg-emerald-500/5', docked: 'border-emerald-500/40 bg-emerald-500/5',
};

// ---- small pieces ----
function Faction({ name, starred }: { name: string | null; starred: boolean }) {
  if (!name) return <span className="text-muted-foreground/60">owner not on file</span>;
  return <span className={starred ? 'text-amber-300' : 'text-slate-300'}>{starred ? '★ ' : ''}{name}</span>;
}

function End({ end, now }: { end: TradeEnd; now: number }) {
  return (
    <span>
      <span className="text-foreground">{end.station}</span>
      <span className="text-muted-foreground"> · </span>
      <Faction name={end.owner} starred={end.starred} />
      <span className="text-muted-foreground"> · {where(end.ly)}{end.source ? ` · ${SOURCE[end.source] ?? end.source} ${ago(end.at, now)}` : ''}</span>
    </span>
  );
}

function Heading({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 mb-1">
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</h4>
      {note ? <span className="text-[11px] text-muted-foreground/70">{note}</span> : null}
    </div>
  );
}

/** The pads, drawn. Lit where this ship can land. */
function Pads({ pads, need }: { pads: PadCounts; need: number | null }) {
  const sizes: Array<{ label: string; word: string; count: number; size: number; box: string }> = [
    { label: 'S', word: 'small', count: pads.small, size: 1, box: 'h-2 w-2' },
    { label: 'M', word: 'medium', count: pads.medium, size: 2, box: 'h-3 w-3' },
    { label: 'L', word: 'large', count: pads.large, size: 3, box: 'h-4 w-4' },
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {sizes.map((s) => {
        const lit = need != null && s.size >= need && s.count > 0;
        return (
          <div key={s.label} className="flex items-center gap-1.5" title={`${s.count} ${s.word} pad${s.count === 1 ? '' : 's'}`}>
            <span className={`text-[11px] font-semibold ${lit ? 'text-emerald-300' : 'text-muted-foreground/60'}`}>{s.label}</span>
            {s.count === 0 ? (
              <span className="text-[11px] text-muted-foreground/50">none</span>
            ) : (
              <div className="flex items-center gap-0.5">
                {Array.from({ length: Math.min(s.count, 12) }, (_, i) => (
                  <span key={i} className={`${s.box} rounded-sm ${lit ? 'bg-emerald-400' : 'bg-muted-foreground/25'}`} />
                ))}
                {s.count > 12 ? <span className="ml-0.5 text-[10px] text-muted-foreground/60">+{s.count - 12}</span> : null}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// One colour per faction, by name, so a faction keeps its colour whichever rows are shown. Starred is always amber.
const SEGMENT = ['bg-sky-400', 'bg-violet-400', 'bg-teal-400', 'bg-rose-400', 'bg-lime-400', 'bg-fuchsia-400'];
function factionColours(rows: FeedRow[]): Map<string, string> {
  const out = new Map<string, string>();
  let i = 0;
  for (const name of [...new Set(rows.map((r) => r.faction))].sort()) {
    const starred = rows.some((r) => r.faction === name && r.starred);
    out.set(name, starred ? 'bg-amber-400' : SEGMENT[i++ % SEGMENT.length]);
  }
  return out;
}

function ShareBar({ label, rows, value, colours }: { label: string; rows: FeedRow[]; value: (r: FeedRow) => number; colours: Map<string, string> }) {
  const segs = rows.map((r) => ({ r, v: value(r) })).filter((s) => s.v > 0.004);
  if (!segs.length) return null;
  return (
    <div className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <div className="flex h-4 flex-1 gap-0.5 overflow-hidden rounded">
        {segs.map(({ r, v }) => (
          <div
            key={r.faction}
            className={`flex min-w-[3px] items-center justify-center ${colours.get(r.faction) ?? 'bg-slate-400'} ${r.here ? 'ring-2 ring-inset ring-white/90' : 'opacity-55'}`}
            style={{ width: `${v * 100}%` }}
            title={`${r.faction}: ${share(v)}`}
          >
            {v >= 0.14 ? <span className="text-[10px] font-bold tabular-nums text-slate-950">{share(v)}</span> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Who the commander's trade in this system has fed, with this station's owner picked out. */
function FeedMeter({ b }: { b: ArrivalBriefing }) {
  const owner = b.owner;
  const feed = b.feed;
  const recent = !!feed && feed.d30.length > 0;
  const rows = feed ? (recent ? feed.d30 : feed.life) : [];
  const span = recent ? 'the last 30 days' : 'all time';
  const colours = factionColours(feed ? [...feed.life, ...feed.d30] : []);
  const total = rows.reduce((n, r) => n + r.boughtT, 0);
  const here = rows.find((r) => r.here) ?? null;
  const ever = feed ? feed.life.find((r) => r.here) ?? null : null;
  const starredHere = b.credit ? b.credit.starredHere : [];
  if (!owner && !rows.length) return null;
  return (
    <div>
      <Heading>{owner ? <>Buying here feeds <Faction name={owner.name} starred={owner.starred} /></> : 'Your trade in this system'}</Heading>
      {rows.length > 0 ? (
        <div className="space-y-1">
          <ShareBar label="bought" rows={rows} value={(r) => r.boughtShare} colours={colours} />
          <ShareBar label="profit sold" rows={rows} value={(r) => r.profitShare} colours={colours} />
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
            {rows.map((r) => (
              <span key={r.faction} className="inline-flex items-center gap-1">
                <span className={`inline-block h-2 w-2 rounded-sm ${colours.get(r.faction) ?? 'bg-slate-400'}`} />
                <Faction name={r.faction} starred={r.starred} />
                <span className="tabular-nums text-muted-foreground">{share(r.boughtShare)}{r.here ? ' · here' : ''}</span>
              </span>
            ))}
          </div>
          {owner ? (
            <div className="text-[11px] text-muted-foreground">
              {here
                ? <>{share(here.boughtShare)} of the {n0(total)} t you bought in this system over {span} went through its stations</>
                : <>None of the {n0(total)} t you bought in this system over {span} went through its stations</>}
              {recent && ever ? <> · {share(ever.boughtShare)} ever</> : null}
              {here && here.profitShare > 0 ? <> · {share(here.profitShare)} of the profit you sold</> : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="text-[11px] text-muted-foreground">No purchase or sale of yours in this system is in the journal yet.</div>
      )}
      {starredHere.length > 0 ? (
        <div className="mt-1 text-[11px] text-muted-foreground">
          {starredHere.map((s) => (
            <div key={s.faction}>
              <Faction name={s.faction} starred /> runs {s.stations.slice(0, 4).join(', ')}{s.stations.length > 4 ? ` and ${s.stations.length - 4} more` : ''} here
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function workWords(r: WorkRow): string {
  const parts: string[] = [];
  if (r.boughtT > 0) parts.push(`${n0(r.boughtT)} t bought`);
  if (r.soldT > 0) parts.push(`${money(r.profit)} profit on ${n0(r.soldT)} t sold`);
  if (r.missions > 0) parts.push(`${r.missions} mission${r.missions === 1 ? '' : 's'}`);
  return parts.join(' · ');
}
const worked = (r: WorkRow): boolean => r.boughtT > 0 || r.soldT > 0 || r.missions > 0;
const firstOwn = (a: WorkRow, b: WorkRow): number => Number(b.starred) - Number(a.starred) || Number(b.here) - Number(a.here);

/** What has been done in this system since the last tick (not scored yet), and what the days before it moved. */
function Pending({ b }: { b: ArrivalBriefing }) {
  const p = b.pending;
  if (!p) return null;
  const rows = p.rows.filter(worked).sort(firstOwn).slice(0, 3);
  const closed = p.closed.map((c) => ({ ...c, rows: c.rows.filter(worked).sort(firstOwn).slice(0, 2) })).filter((c) => c.rows.length > 0);
  if (!rows.length && !closed.length) return null;
  return (
    <div>
      <Heading note={`in this system since the ${zTime(p.tickAt)} tick`}>Not scored yet</Heading>
      {rows.length > 0 ? (
        <div className="space-y-0.5 text-xs">
          {rows.map((r) => (
            <div key={r.faction} className="flex flex-wrap gap-x-2">
              <Faction name={r.faction} starred={r.starred} />
              <span className="tabular-nums text-muted-foreground">{workWords(r)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[11px] text-muted-foreground">Nothing yet.</div>
      )}
      {closed.map((c) => (
        <div key={c.to} className="mt-1.5 space-y-0.5 text-xs">
          <div className="text-[11px] text-muted-foreground/70">Scored at the {zDay(c.to)} {zTime(c.to)} tick</div>
          {c.rows.map((r) => (
            <div key={r.faction} className="flex flex-wrap gap-x-2">
              <Faction name={r.faction} starred={r.starred} />
              <span className="tabular-nums text-muted-foreground">{workWords(r)}</span>
              {r.before != null && r.after != null ? (
                <span className="tabular-nums text-foreground">
                  {infl(r.before)} → {infl(r.after)}
                  {r.delta != null ? <span className={r.delta > 0 ? ' text-emerald-400' : r.delta < 0 ? ' text-red-400' : ' text-muted-foreground'}> ({points(r.delta)})</span> : null}
                </span>
              ) : (
                <span className="text-muted-foreground/70">no reading since</span>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const FILL = ['bg-orange-400', 'bg-cyan-400', 'bg-pink-400', 'bg-lime-400', 'bg-indigo-400', 'bg-yellow-300', 'bg-teal-400', 'bg-rose-400'];

/** The hold, drawn: what is aboard, what one fill here adds, what stays free. The table under it is its legend. */
function HoldBar({ hold, aboard, fill }: { hold: number; aboard: number; fill: { name: string; tonnes: number }[] }) {
  if (!(hold > 0)) return null;
  const w = (t: number) => `${Math.max(0, Math.min(100, (t / hold) * 100))}%`;
  const added = fill.reduce((n, f) => n + f.tonnes, 0);
  const left = Math.max(0, hold - aboard - added);
  return (
    <div>
      <div className="flex h-6 gap-0.5 overflow-hidden rounded border border-border/70 bg-background/40">
        {aboard > 0 ? (
          <div className="flex items-center justify-center overflow-hidden bg-slate-500/60" style={{ width: w(aboard) }} title={`${n0(aboard)} t aboard`}>
            {aboard / hold >= 0.16 ? <span className="truncate px-1 text-[10px] font-semibold text-slate-100">{n0(aboard)} t aboard</span> : null}
          </div>
        ) : null}
        {fill.map((f, i) => (
          <div key={f.name} className={`flex items-center justify-center overflow-hidden ${FILL[i % FILL.length]}`} style={{ width: w(f.tonnes) }} title={`${n0(f.tonnes)} t ${f.name}`}>
            {f.tonnes / hold >= 0.16 ? <span className="truncate px-1 text-[10px] font-bold text-slate-950">{n0(f.tonnes)} t {f.name}</span> : null}
          </div>
        ))}
        {left > 0 ? <div className="flex-1" title={`${n0(left)} t free`} /> : null}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-muted-foreground">
        {aboard > 0 ? <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-sm bg-slate-500/60" />{n0(aboard)} t aboard</span> : null}
        <span>{n0(added)} t this load</span>
        <span>{left > 0 ? `${n0(left)} t free after` : 'hold full'}</span>
        <span>{n0(hold)} t hold</span>
      </div>
    </div>
  );
}

function Haul({ b, now }: { b: ArrivalBriefing; now: number }) {
  const [all, setAll] = useState(false);
  const h = b.haul;
  if (!h) return null;
  const load = new Map(h.fill.map((f, i) => [f.name, { tonnes: f.tonnes, colour: FILL[i % FILL.length] }]));
  // The table is the hold bar's legend: this load's lines always show; the rest of what the build needs here is one click away.
  const later = h.lines.filter((l) => !load.has(l.name));
  const rows = all || load.size === 0 ? h.lines : h.lines.filter((l) => load.has(l.name));
  return (
    <div>
      <Heading note={h.project}>For the build</Heading>
      {h.lines.length === 0 ? (
        <div className="text-xs text-muted-foreground">
          {b.market ? 'Nothing the build still needs is sold here.' : 'No market read here yet: what it stocks for the build shows once you open the market.'}
        </div>
      ) : (
        <>
          <HoldBar hold={h.hold} aboard={b.ship.aboard} fill={h.fill} />
          <table className="mt-1.5 w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-muted-foreground/70">
                <th className="py-0.5 pr-2 text-left font-medium">Sold here</th>
                <th className="py-0.5 pr-2 text-right font-medium">Still to buy</th>
                <th className="py-0.5 pr-2 text-right font-medium">This load</th>
                <th className="py-0.5 pr-2 text-right font-medium">Stock</th>
                <th className="py-0.5 text-right font-medium">Price</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const mine = load.get(l.name);
                const also = l.starredAlso;
                return (
                  <tr key={l.key} className="border-t border-border/40 align-baseline">
                    <td className="py-1 pr-2">
                      <span className={`mr-1.5 inline-block h-2 w-2 rounded-sm ${mine ? mine.colour : 'bg-transparent'}`} />
                      <span className="text-foreground">{l.name}</span>
                      {also ? (
                        <div className="ml-3.5 text-[11px] text-muted-foreground" title={also.owner ? `Run by ${also.owner}` : undefined}>
                          also at <span className="text-amber-300">{'★'} {also.station}</span> · {where(also.ly)} · {n0(also.price)} cr · stock {n0(also.stock)}
                          {also.source ? ` · ${SOURCE[also.source] ?? also.source} ${ago(also.at, now)}` : ''}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums text-muted-foreground">{n0(l.toBuy)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums font-semibold text-foreground">{mine ? n0(mine.tonnes) : '—'}</td>
                    <td className={`py-1 pr-2 text-right tabular-nums ${l.stock < l.toBuy ? 'text-amber-300' : 'text-muted-foreground'}`}>{n0(l.stock)}</td>
                    <td className="py-1 text-right tabular-nums text-muted-foreground">{n0(l.price)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {load.size > 0 && later.length > 0 ? (
            <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 text-[11px] text-sky-300 hover:underline">
              {all ? 'Show this load only' : `${later.length} more sold here for the build, not in this load`}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}

function FlownTag({ flown }: { flown: Flown }) {
  return (
    <span className="rounded bg-emerald-500/15 px-1.5 py-px text-emerald-300" title={`${n0(flown.tonnes)} t over ${flown.days} day${flown.days === 1 ? '' : 's'} in your journal`}>
      flown {zDay(flown.lastAt)} · {flown.perT >= 0 ? '+' : ''}{n0(flown.perT)}/t
    </span>
  );
}

/** Why a load is smaller than the hold. */
function capWord(load: number | null, hold: number, stock: number | undefined, demand: number | undefined, stockWord: string, demandWord: string): string {
  if (load == null || !(hold > 0) || load >= hold) return '';
  if (stock != null && load === stock) return ` (${stockWord})`;
  if (demand != null && load === demand) return ` (${demandWord})`;
  return '';
}

function Aboard({ b, now }: { b: ArrivalBriefing; now: number }) {
  if (!b.hold.length) return null;
  return (
    <div>
      <Heading>Aboard</Heading>
      <div className="space-y-0.5 text-xs">
        {b.hold.map((h) => (
          <div key={h.key} className="flex flex-wrap gap-x-2">
            <span className="text-foreground">{n0(h.tonnes)} t {h.name}</span>
            <span className="text-muted-foreground">
              {h.priceHere != null ? <>sells here for <span className="tabular-nums text-foreground">{n0(h.priceHere)}</span> (wants {n0(h.demandHere)})</> : 'not bought here'}
            </span>
            {h.bestNearby ? (
              <span className="text-muted-foreground">
                · <span className="tabular-nums text-foreground">{n0(h.bestNearby.price)}</span> at <End end={h.bestNearby} now={now} />
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/** One trade lane: the commodity, the price at each end with an arrow in the direction the cargo moves, and what a load makes. */
function Lane({ name, left, arrow, arrowClass, right, end, perT, detail, flown, now }: {
  name: string; left: ReactNode; arrow: string; arrowClass: string; right: ReactNode; end: TradeEnd; perT: number; detail: ReactNode; flown: Flown | null; now: number;
}) {
  return (
    <div className="rounded border border-border/50 bg-background/30 px-2.5 py-1.5 text-xs">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-semibold text-foreground">{name}</span>
        {left}
        <span className={arrowClass} aria-hidden="true">{arrow}</span>
        {right}
        <End end={end} now={now} />
        <span className="ml-auto whitespace-nowrap font-bold tabular-nums text-emerald-300">+{n0(perT)}/t</span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-muted-foreground">
        {detail}
        {flown ? <FlownTag flown={flown} /> : null}
      </div>
    </div>
  );
}

function CarryOut({ b, now }: { b: ArrivalBriefing; now: number }) {
  if (!b.deals.length) return null;
  const hold = b.ship.hold;
  return (
    <div>
      <Heading note="bought here, sold nearby">Carry out</Heading>
      <div className="space-y-1.5">
        {b.deals.map((d) => (
          <Lane
            key={d.key} name={d.name} now={now} end={d.to} perT={d.perT} flown={d.flown}
            left={<span className="tabular-nums text-muted-foreground">{n0(d.price)} here</span>}
            arrow="━━▶" arrowClass="text-emerald-400"
            right={<span className="tabular-nums font-semibold text-foreground">{n0(d.to.price)}</span>}
            detail={<>
              {d.perLoad != null && d.load != null ? <span>+{money(d.perLoad)} for {n0(d.load)} t{capWord(d.load, hold, d.stock, d.to.demand, 'all the stock here', 'all it wants')}</span> : null}
              <span>stock {n0(d.stock)} · it wants {n0(d.to.demand)}</span>
            </>}
          />
        ))}
      </div>
    </div>
  );
}

function WantedHere({ b, now }: { b: ArrivalBriefing; now: number }) {
  if (!b.wanted.length) return null;
  const hold = b.ship.hold;
  return (
    <div>
      <Heading note="bought nearby, sold here">Wanted here</Heading>
      <div className="space-y-1.5">
        {b.wanted.map((w) => (
          <Lane
            key={w.key} name={w.name} now={now} end={w.from} perT={w.perT} flown={w.flown}
            left={<span className="tabular-nums font-semibold text-foreground">pays {n0(w.pays)}</span>}
            arrow="◀━━" arrowClass="text-sky-400"
            right={<span className="tabular-nums text-muted-foreground">{n0(w.from.price)}</span>}
            detail={<>
              {w.perLoad != null && w.load != null ? <span>+{money(w.perLoad)} for {n0(w.load)} t{capWord(w.load, hold, w.from.stock, w.demand, 'all its stock', 'all this station wants')}</span> : null}
              <span>wants {n0(w.demand)} · its stock {n0(w.from.stock)}</span>
            </>}
          />
        ))}
      </div>
    </div>
  );
}

function FlownFromHere({ b, now }: { b: ArrivalBriefing; now: number }) {
  if (!b.proven.length) return null;
  return (
    <div>
      <Heading note="from your journal">Flown from here</Heading>
      <div className="space-y-0.5 text-xs">
        {b.proven.map((p) => (
          <div key={`${p.to.marketId}|${p.key}`} className="flex flex-wrap gap-x-2">
            <span className="text-foreground">{p.name}</span>
            <span className="text-emerald-400" aria-hidden="true">━━▶</span>
            <End end={p.to} now={now} />
            <span className="tabular-nums text-muted-foreground">
              · <span className="text-emerald-300">+{n0(p.perT)}/t</span> last time, {zDay(p.lastAt)} · {n0(p.tonnes)} t over {p.days} day{p.days === 1 ? '' : 's'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ArrivalBriefingCard({ briefing: b, dockSummary }: { briefing: ArrivalBriefing; dockSummary?: Record<string, unknown> | null }) {
  const [now, setNow] = useState(() => Date.now());
  const [hidden, setHidden] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000); // the ages on the card keep moving between pushes
    return () => clearInterval(t);
  }, []);

  const id = `${b.station.marketId ?? ''}|${b.station.name}`;
  if (hidden === id) return null;

  const shipName = b.ship.label || b.ship.type || 'this ship';
  const visit = b.stage === 'docked' ? Math.max(1, b.station.visits) : b.station.visits + 1;
  const mine = dockSummary && dockSummary.marketId === b.station.marketId ? dockSummary : null;
  const rank = mine && typeof mine.rank === 'number' ? mine.rank : null;
  const milestone = mine && typeof mine.milestone === 'number' && mine.milestone >= 10 ? mine.milestone : null;
  const body = b.landing.body && b.landing.body.toLowerCase().startsWith(b.station.system.toLowerCase())
    ? b.landing.body.slice(b.station.system.length).trim() || b.landing.body
    : b.landing.body;
  const stageWords = b.stage === 'denied' && b.deniedReason ? `${STAGE.denied}: ${spaced(b.deniedReason)}` : STAGE[b.stage];
  const noPad = b.landing.fits === false;
  const o = b.owner;
  const ownerNote = !o ? '' : o.via === 'dossier' ? `as of your last dock${o.asOf ? `, ${ago(o.asOf, now)}` : ''}`
    : o.via === 'stake' ? `as of the system reading${o.readingAt ? `, ${ago(o.readingAt, now)}` : ''}` : '';
  // The owner's state already says "War"; with the war line under it the word would be there twice.
  const states = o && b.war ? o.states.split(' · ').filter((x) => !/^(war|civil ?war|election)$/i.test(x)).join(' · ') : o ? o.states : '';
  // Light or dark at the pad: what every way the light could move there agrees on, else what was last marked there.
  const light = b.daylight ? briefingWords(b.daylight, now) : null;

  return (
    <div className={`mb-4 rounded-lg border px-4 py-3 ${FRAME[b.stage]}`}>
      {/* ---- where, in what, how far along ---- */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {b.stage === 'granted' && b.pad != null ? (
              <span className="rounded bg-emerald-500/25 px-2 py-0.5 text-lg font-bold leading-tight tabular-nums text-emerald-200">PAD {String(b.pad).padStart(2, '0')}</span>
            ) : (
              <span className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${b.stage === 'denied' ? 'bg-red-500/30 text-red-100' : b.stage === 'docked' ? 'bg-emerald-500/20 text-emerald-200' : 'bg-sky-500/20 text-sky-200'}`}>
                {stageWords}{b.stage === 'docked' && b.pad != null ? ` · pad ${b.pad}` : ''}
              </span>
            )}
            <span className="truncate text-lg font-bold text-foreground">{b.station.name}</span>
            <span className="text-sm text-muted-foreground">
              {b.station.firstVisit && b.stage !== 'docked' ? 'first visit' : `${ord(visit)} visit`}
            </span>
            {milestone ? <span className="rounded-full bg-amber-500/30 px-2 py-0.5 text-xs font-semibold text-amber-200">{milestone}-visit milestone</span> : null}
            {rank && !b.station.firstVisit ? (
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${rank <= 3 ? 'bg-amber-500/30 text-amber-200' : 'bg-slate-500/30 text-slate-300'}`}>#{rank} most-visited</span>
            ) : null}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span>{b.station.system}</span>
            {b.landing.gravity != null ? <span className="tabular-nums">{b.landing.gravity} g{body ? ` on ${body}` : ''}</span> : null}
            {light && b.daylight ? (
              <span className={b.daylight.state === 'light' ? 'text-amber-200' : b.daylight.state === 'dark' ? 'text-indigo-200' : undefined}>
                {b.daylight.state === 'light' ? '\u2600 ' : b.daylight.state === 'dark' ? '\u{1F319} ' : ''}{light}
              </span>
            ) : null}
            <span className="tabular-nums">
              {shipName}{!b.ship.holdKnown ? ' · hold not on file' : b.ship.hold > 0 ? ` · ${n0(b.ship.hold)} t hold, ${n0(b.ship.free)} t free` : ' · no cargo racks'}
            </span>
          </div>
        </div>
        <button onClick={() => setHidden(id)} className="shrink-0 text-xs text-muted-foreground hover:text-foreground" aria-label="Dismiss" title="Hide until the next station">
          {'✕'}
        </button>
      </div>

      {/* ---- the pads, only when they are a problem ---- */}
      {b.landing.matters || b.stage === 'denied' ? (
        <div className={`mt-2 rounded border px-3 py-2 ${noPad ? 'border-red-500/50 bg-red-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}>
          <div className={`text-sm font-semibold ${noPad ? 'text-red-200' : 'text-amber-200'}`}>
            {noPad ? `No pad here takes the ${shipName}.`
              : b.landing.usable === 1 ? `One pad here takes the ${shipName}.`
              : b.landing.usable != null ? `${b.landing.usable} pads here take the ${shipName}.`
              : 'The pads here are not on file.'}
          </div>
          {b.landing.pads ? <div className="mt-1"><Pads pads={b.landing.pads} need={b.landing.need} /></div> : null}
        </div>
      ) : null}

      {/* ---- who runs it, and the war in one line ---- */}
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
        {o ? (
          <>
            <span><Faction name={o.name} starred={o.starred} /> <span className="text-muted-foreground">runs it</span></span>
            {o.influence != null ? (
              <span className="tabular-nums text-foreground" title={o.readingAt ? `System reading ${ago(o.readingAt, now)}` : undefined}>
                {infl(o.influence)}
                {o.delta != null && o.delta !== 0 ? <span className={o.delta > 0 ? 'text-emerald-400' : 'text-red-400'}> {o.delta > 0 ? '▲' : '▼'} {Math.abs(o.delta * 100).toFixed(1)}</span> : null}
              </span>
            ) : null}
            {o.standing ? <span className="text-muted-foreground">{o.standing}</span> : null}
            {states ? <span className="text-muted-foreground">{states}</span> : null}
            {ownerNote ? <span className="text-[11px] text-muted-foreground/70">{ownerNote}</span> : null}
          </>
        ) : (
          <span className="text-muted-foreground">Who runs it is not on file yet.</span>
        )}
      </div>
      {b.war ? (
        <div className="mt-0.5 text-sm text-muted-foreground">
          <span className="capitalize">{b.war.kind}</span> with <Faction name={b.war.against} starred={b.war.againstStarred} /> · {b.war.status.toLowerCase()} · <span className="tabular-nums text-foreground">{b.war.score[0]}–{b.war.score[1]}</span>
        </div>
      ) : null}

      {/* ---- the trade: who it feeds on the left, what to load on the right ---- */}
      {/* Blocks flow into two balanced columns on a wide screen; a block is never split across them. */}
      <div className="mt-3 gap-x-6 lg:columns-2 [&>*]:mb-3 [&>*]:break-inside-avoid">
        <Haul b={b} now={now} />
        <Aboard b={b} now={now} />
        <FeedMeter b={b} />
        <Pending b={b} />
        <CarryOut b={b} now={now} />
        <WantedHere b={b} now={now} />
        <FlownFromHere b={b} now={now} />
      </div>

      <div className="mt-2 text-[11px] text-muted-foreground/70">
        {noPad ? null
          : b.market ? <>Prices here: {SOURCE[b.market.source] ?? b.market.source}, {ago(b.market.at, now)}.</>
          : <>No market read for this station yet. Its prices show once you open the market.</>}
      </div>
    </div>
  );
}
