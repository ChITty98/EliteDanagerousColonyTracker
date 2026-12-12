import { useState, type ReactNode } from 'react';
import type { Band, CeilingView, ConditionBand, CrewStatus, ExposureBand, GearPiece, MasterStance, Mood, Rest, Risk, SkillView } from './types';
import { useHost } from './host';
import { useDateOf } from './calendar';

// ---- words and figures ----
export const playTime = (seconds: number): string => {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
};
export const minsLeft = (seconds: number): string => `${Math.max(1, Math.ceil(seconds / 60))} min`;
export const pct = (v: number): string => `${Math.round(v * 100)}%`;
export const num = (n: number): string => Math.round(n).toLocaleString('en-US');
export const coins = (n: number): string => `${n} coin${n === 1 ? '' : 's'}`;
export const salvage = (n: number): string => `${num(n)} salvage`;
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const ordinal = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
/** An agent's name with the nickname the bay gave them: Ada "the Ghost" Voss. */
export const called = (name: string, nickname: string | null): string => {
  if (!nickname) return name;
  const at = name.indexOf(' ');
  return at < 0 ? `${name} "${nickname}"` : `${name.slice(0, at)} "${nickname}" ${name.slice(at + 1)}`;
};

/** A moment from the game's journal, in the reader's own time: "today at 6:43 PM", "16 Nov at 6:43 PM". */
export const when = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const now = new Date();
  const today = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return today ? `today at ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${time}`;
};

/** Who would work better under an agent as master, and who worse, from the jobs each has done with them. */
export function stanceLine(m: MasterStance): string {
  const names = (list: string[]) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
  const better = m.trusts.length ? `${names(m.trusts)} would work better under them` : 'nobody would work better under them';
  const worse = m.atOdds.length ? `; ${names(m.atOdds)} would work worse` : '';
  const rest = m.neutral ? `; ${count(m.neutral, 'agent has', 'agents have')} too little history with them to matter` : '';
  return `From their missions together: ${better}${worse}${rest}.`;
}

// ---- shared looks ----
export const BTN = 'px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
export const BTN_QUIET = 'px-2.5 py-1 rounded border border-border text-muted-foreground hover:text-foreground text-xs disabled:opacity-40 disabled:cursor-not-allowed';
export const FIELD = 'bg-muted border border-border rounded px-2 py-1 text-sm text-foreground';

export function Card({ title, right, children }: { title: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h2 className="text-sm font-bold text-foreground">{title}</h2>
        {right ? <div className="text-xs text-muted-foreground">{right}</div> : null}
      </div>
      {children}
    </section>
  );
}

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'quiet';
const TONES: Record<Tone, string> = {
  good: 'text-emerald-400 border-emerald-400/40',
  warn: 'text-amber-400 border-amber-400/40',
  bad: 'text-red-400 border-red-400/40',
  info: 'text-sky-400 border-sky-400/40',
  quiet: 'text-muted-foreground border-border',
};
const FILLS: Record<Tone, string> = { good: 'bg-emerald-400/70', warn: 'bg-amber-400/70', bad: 'bg-red-400/70', info: 'bg-sky-400/70', quiet: 'bg-primary/70' };
export function Pill({ tone = 'quiet', title, children }: { tone?: Tone; title?: string; children: ReactNode }) {
  return <span title={title} className={`inline-block px-1.5 py-0.5 rounded border text-[11px] leading-none whitespace-nowrap ${TONES[tone]}`}>{children}</span>;
}

/**
 * Two who fell out and are to go out together next (1.84.1): the mark each of them carries, on the Agents tab and
 * where a team is picked, until they have gone. `other` is who they fell out with.
 */
export const FellOutPill = ({ other }: { other: string }) => (
  <Pill tone="warn" title={`Fell out with ${other}. You said they go out together next: a mission won together mends it, and one that fails makes it worse.`}>out with {other} next</Pill>
);

const RISK_TONE: Record<Risk, Tone> = { low: 'good', medium: 'warn', high: 'bad' };
export const RiskPill = ({ risk }: { risk: Risk }) => <Pill tone={RISK_TONE[risk]}>{risk} risk</Pill>;

const STATUS_TONE: Record<CrewStatus, Tone> = { ready: 'good', reporting: 'info', out: 'warn', debrief: 'info', injured: 'bad', held: 'bad', veteran: 'info', cleaning: 'info' };
export function StatusPill({ status, readyInSeconds, ship = false, note }: { status: CrewStatus; readyInSeconds?: number | null; ship?: boolean; note?: string }) {
  const words: Record<CrewStatus, string> = {
    ready: 'ready',
    reporting: readyInSeconds != null ? `${ship ? 'arrives' : 'reports'} in ${minsLeft(readyInSeconds)}` : 'on the way',
    out: 'out on a mission',
    debrief: 'back, debrief waiting',
    injured: 'injured',
    held: 'being held',
    veteran: 'standing down',
    cleaning: 'title being cleaned',
  };
  return <Pill tone={STATUS_TONE[status]} title={note}>{note ?? words[status]}</Pill>;
}

const MOOD_TONE: Record<Mood, Tone> = { pleased: 'good', content: 'quiet', sour: 'warn' };
export const MoodPill = ({ mood, notice }: { mood: Mood; notice: boolean }) => (notice
  ? <Pill tone="bad" title="They have been sour for a long while, and will go their own way unless that changes.">has given notice</Pill>
  : <Pill tone={MOOD_TONE[mood]}>{mood}</Pill>);

/** Rested or worn. Nothing shows for someone who is simply fresh. */
export function RestPill({ rest }: { rest: Rest }) {
  if (rest === 'fresh') return null;
  if (rest === 'sharp') return <Pill tone="good" title="Worked within the last day and not tired: they work half a rank above themselves.">sharp</Pill>;
  return rest === 'tired'
    ? <Pill tone="warn" title="Tired: they work a rank below themselves until a night's sleep takes it off.">tired</Pill>
    : <Pill tone="bad" title="Worn out: they work two ranks below themselves, and are likelier to be hurt. Only sleep takes it off.">worn out</Pill>;
}

/** Heat, 0 to 10: free up to a couple of degrees, a cost past that, and a cover-up's business from five. */
export function HeatPill({ heat, free, hot }: { heat: number; free: number; hot: number }) {
  const tone: Tone = heat >= hot ? 'bad' : heat > free ? 'warn' : 'quiet';
  const shown = Number.isInteger(heat) ? String(heat) : heat.toFixed(1);
  return <Pill tone={tone} title={`Heat ${shown} of 10. Past ${free} it costs the team on the way in and out, and the hotter an agent runs the likelier they are picked up when a way out goes wrong. It cools when they sit a bay action out, and when the day turns.`}>heat {shown}</Pill>;
}

export const CONDITION_TONE: Record<ConditionBand, Tone> = { sound: 'good', worn: 'warn', damaged: 'bad', failing: 'bad' };
export const EXPOSURE_TONE: Record<ExposureBand, Tone> = { low: 'good', rising: 'warn', high: 'bad', critical: 'bad' };

/** A bar from 0 to `max`. */
export function Meter({ value, max, tone = 'quiet', label }: { value: number; max: number; tone?: Tone; label: string }) {
  const width = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <span className="block h-1.5 rounded bg-muted overflow-hidden" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      <span className={`block h-full ${FILLS[tone]}`} style={{ width: `${width}%` }} />
    </span>
  );
}

const BAND_TONE: Record<Band, string> = { low: 'text-muted-foreground', middling: 'text-sky-400', high: 'text-emerald-400' };

/** A rank as a place on the ladder: 0 to 10, and Elite III, above the ladder, as 11 of 10. */
export const rankOutOf = (rank: number): string => `${Math.min(rank, 11)}/10`;

/**
 * A skill's place on its ladder: ten segments for ranks 1 to 10, filled up to the rank, the next part-filled by the
 * progress toward it; and a gold eleventh, set apart, for Elite III, which is bought above the ladder. `gain` shows,
 * in a paler fill, what one training session would add (in hundredths of a rank), stopping where training stops.
 */
function Ladder({ rank, progress, peaked, label, gain = 0, cap = 10 }: { rank: number; progress: number; peaked: boolean; label: string; gain?: number; cap?: number }) {
  const now = rank * 100 + (peaked ? 0 : progress);
  const then = gain > 0 && !peaked ? Math.max(now, Math.min(now + gain, cap * 100)) : now;
  return (
    <span className="flex items-center gap-[2px]" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={11} aria-valuenow={rank}>
      {Array.from({ length: 10 }, (_, i) => {
        const fill = rank > i ? 100 : rank === i && !peaked ? progress : 0;
        const ahead = Math.max(0, Math.min(100, then - i * 100) - fill);
        return (
          <span key={i} className="relative h-2 flex-1 rounded-[2px] bg-muted overflow-hidden">
            {fill > 0 && <span className="absolute inset-y-0 left-0 bg-primary/80" style={{ width: `${fill}%` }} />}
            {ahead > 0 && <span className="absolute inset-y-0 bg-primary/35" style={{ left: `${fill}%`, width: `${ahead}%` }} />}
          </span>
        );
      })}
      <span className={`ml-1 h-2 w-2.5 shrink-0 rounded-[2px] ${rank > 10 ? 'bg-amber-400' : 'bg-muted/50'}`} />
    </span>
  );
}

/**
 * The five skills: the skill, its place on the ladder out of 10, the ladder itself, and the rank's own name in small
 * print (hover the ladder for every rank on it). A skill that has stopped is marked as peaked; a rank lent by the
 * bay's master shows as +1; once the assessor has looked, each skill carries its ceiling as low, middling or high.
 * `ceilings` is the simulation's debug view: where each skill stops, in amber. A real run is never handed it.
 * `preview` paints what one training session would add to one skill's ladder.
 */
export function Skills({ skills, mark = [], ceilings = null, ladders = null, preview = null }: { skills: SkillView[]; mark?: (string | null)[]; ceilings?: CeilingView[] | null; ladders?: Record<string, string[]> | null; preview?: { id: string; gain: number; cap: number } | null }) {
  return (
    <div className="space-y-1">
      {skills.map((k) => {
        const top = ceilings?.find((c) => c.id === k.id);
        const where = k.peaked ? 'as far as it goes' : `${k.progress}% of the way to the next rank`;
        const extra = [
          k.lift ? `works a rank higher: the master's lift` : '',
          k.band ? `the assessor reads the ceiling as ${k.band}` : '',
          k.standing ? `${ordinal(k.standing.place)} of ${k.standing.of} on the roster for how far it can go` : '',
        ].filter(Boolean).join('; ');
        const names = ladders?.[k.id];
        const ladderText = names ? ` The ${k.ladder} ladder: ${names.map((n, i) => `${i === k.rank ? '▶ ' : ''}${i} ${n}`).join(' · ')}.` : '';
        return (
          <div key={k.id} className="grid grid-cols-[4.75rem_2.75rem_minmax(5rem,8.5rem)_minmax(0,1fr)] items-center gap-2 text-xs" title={`${k.name} ${rankOutOf(k.rank)}: ${k.rankName}, ${where}${extra ? `; ${extra}` : ''}.${ladderText}`}>
            <span className={`font-medium ${mark.includes(k.id) ? 'text-primary' : 'text-foreground'}`}>{k.name}</span>
            <span className="font-bold text-foreground tabular-nums">
              {rankOutOf(k.rank)}
              {k.lift > 0 && <span className="text-emerald-400 font-normal"> +{k.lift}</span>}
            </span>
            <Ladder rank={k.rank} progress={k.progress} peaked={k.peaked} label={`${k.name}: ${rankOutOf(k.rank)}`} gain={preview?.id === k.id ? preview.gain : 0} cap={preview?.cap} />
            <span className="text-muted-foreground truncate">
              {k.rankName}
              {k.peaked && ' · peak'}
              {k.band && <span className={BAND_TONE[k.band]}> · {k.band}{k.standing ? ` (${ordinal(k.standing.place)})` : ''}</span>}
              {top && <span className="text-amber-400">{top.rank > k.rank ? ` → ${top.rank}/10 ${top.rankName}` : ' · at the ceiling'}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** An explanation folded away under a "Tell me more" that opens it in place. */
export function More({ label = 'Tell me more', children }: { label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="text-[11px] text-muted-foreground hover:text-foreground hover:underline underline-offset-2">
        {open ? '▾' : '▸'} {label}
      </button>
      {open && <div className="mt-1 text-xs text-muted-foreground">{children}</div>}
    </div>
  );
}

/** A small label and value, stacked. */
export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
    <div className="text-sm text-foreground">{children}</div>
  </div>
);

/** What happened, newest first: the run's own record of itself. */
export function Feed({ feed, shown = 40 }: { feed: { at: number; day: number; text: string }[]; shown?: number }) {
  const dateOf = useDateOf();
  if (!feed.length) return <p className="text-xs text-muted-foreground">Nothing yet.</p>;
  return (
    <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
      {feed.slice(0, shown).map((f, i) => (
        <div key={`${f.at}:${i}`} className="text-xs">
          <span className="text-muted-foreground/70" title={`Day ${f.day}, ${playTime(f.at)} of play time`}>{dateOf(f.day)} </span>
          <span className="text-muted-foreground">{f.text}</span>
        </div>
      ))}
    </div>
  );
}

// ---- icons: drawn here, since the add-on's page uses nothing but React ----

function Glyph({ size = 14, title, children }: { size?: number; title?: string; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="inline-block shrink-0" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}
export const WeaponGlyph = (p: { size?: number; title?: string }) => (
  <Glyph {...p}><path d="M3 8h13l2-1.5h3V11h-3.5l-1 1H10" /><path d="M10 12l-1.5 7h-3L7 12" /><path d="M10.5 12c.5 2 2 2.5 3.5 2" /></Glyph>
);
export const SuitGlyph = (p: { size?: number; title?: string }) => (
  <Glyph {...p}><circle cx="12" cy="7" r="4" /><path d="M9.5 7.5h5" /><path d="M5 21v-3.5A5.5 5.5 0 0 1 10.5 12h3a5.5 5.5 0 0 1 5.5 5.5V21" /></Glyph>
);
/** A spanner, for a repair (1.83.0). */
export const WrenchGlyph = (p: { size?: number; title?: string }) => (
  <Glyph {...p}><path d="M15.2 3.6a5 5 0 0 0-5 6.6l-6.4 6.4a2.1 2.1 0 0 0 3 3l6.4-6.4a5 5 0 0 0 6.6-5l-2.9 2.9-2.6-.4-.4-2.6z" /></Glyph>
);
export const BedGlyph = (p: { size?: number; title?: string }) => (
  <Glyph {...p}><path d="M3 6v13" /><path d="M3 15h18v4" /><path d="M21 15v-2.5A2.5 2.5 0 0 0 18.5 10H10v5" /><circle cx="6.5" cy="12" r="1.6" /></Glyph>
);

/** A void coin: gold, milled at the edge, with the dark hole at its heart that gives it its name. Drawn in its own colours. */
export function CoinGlyph({ size = 13, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="inline-block shrink-0" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {title ? <title>{title}</title> : null}
      <circle cx="12" cy="12" r="10.5" fill="#d97706" stroke="#92400e" strokeWidth="1.2" />
      <circle cx="12" cy="12" r="7.4" fill="#fbbf24" />
      <circle cx="12" cy="12" r="7.4" fill="none" stroke="#b45309" strokeWidth="0.9" strokeDasharray="1.1 1.5" />
      <circle cx="12" cy="12" r="3.3" fill="#0b1020" stroke="#78350f" strokeWidth="0.9" />
    </svg>
  );
}
/** An amount of coins as the figure and the coin, for buttons, pills and tallies. Sentences keep the word. */
export function Coins({ n, size }: { n: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap tabular-nums align-middle" title={coins(n)}>
      <span aria-hidden="true">{n}</span>
      <CoinGlyph size={size} />
      <span className="sr-only">{coins(n)}</span>
    </span>
  );
}

/** A weapon or suit at a glance: its grade, marked when damaged. */
export function GearMark({ piece, kind }: { piece: GearPiece; kind: 'weapon' | 'suit' }) {
  const what = kind === 'weapon' ? 'Weapon: adds to on-foot work when they take the riskiest job' : 'Suit: cuts their chance of injury; it does not change the odds';
  const tip = `${what}. Grade ${piece.grade} of ${piece.max}${piece.damaged ? ', damaged: it counts for nothing until repaired' : ''}.`;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] ${piece.damaged ? 'text-red-400' : 'text-muted-foreground'}`} title={tip}>
      {kind === 'weapon' ? <WeaponGlyph title={tip} /> : <SuitGlyph title={tip} />}
      {piece.grade}{piece.damaged ? '!' : ''}
    </span>
  );
}

/** A hull drawn by what it is for and how big it is: a wedge for a general hull, a fighter, or a hauler. */
export function ShipGlyph({ role = 'general', tier = 0, size = 28, title }: { role?: string; tier?: number; size?: number; title?: string }) {
  const scale = 0.72 + 0.09 * Math.max(0, Math.min(3, tier));
  const d = role === 'battle'
    ? 'M16 2 L19 13 L29 19 L19.5 21 L17.5 29 H14.5 L12.5 21 L3 19 L13 13 Z'
    : role === 'smuggler'
      ? 'M11 3 H21 L24.5 10 V24.5 L20.5 29 H11.5 L7.5 24.5 V10 Z'
      : 'M16 3 L27.5 26 L16 21.5 L4.5 26 Z';
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className="inline-block shrink-0 text-muted-foreground" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {title ? <title>{title}</title> : null}
      <g transform={`translate(16 16) scale(${scale}) translate(-16 -16)`}>
        <path d={d} fill="currentColor" fillOpacity={0.25} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
        {Array.from({ length: Math.max(0, Math.min(3, tier)) + 1 }, (_, i) => <circle key={i} cx={16} cy={9 + i * 4.2} r={1.2} fill="currentColor" />)}
      </g>
    </svg>
  );
}

/**
 * A hull's picture: hull-<id> from the lepus-art folder when there is one, else the drawn icon. A missing picture
 * costs one quiet request.
 */
export function HullArt({ hull, role, tier, size = 28, title }: { hull: string | null | undefined; role?: string; tier?: number; size?: number; title?: string }) {
  const host = useHost();
  const [missing, setMissing] = useState<string | null>(null);
  if (!hull) return null;
  if (!host || missing === hull) return <ShipGlyph role={role} tier={tier} size={size} title={title} />;
  return (
    <img
      src={host.apiUrl(`/api/lepus/art/hull-${hull}`)} alt={title ?? ''} title={title} onError={() => setMissing(hull)}
      className="inline-block shrink-0 object-contain" style={{ width: size, height: size }}
    />
  );
}

/**
 * A picture across the top of a tab, from the lepus-art folder. A tab without its own picture shows the hangar's
 * until it has one, and with neither, nothing at all: the tab looks as it always did.
 */
export function Backdrop({ slot, height = 168 }: { slot: string; height?: number }) {
  const host = useHost();
  const tries = slot === 'hangar' ? ['hangar'] : [slot, 'hangar'];
  const [state, setState] = useState<{ slot: string; at: number; ok: boolean }>({ slot, at: 0, ok: false });
  const at = state.slot === slot ? state.at : 0;
  const ok = state.slot === slot && state.ok;
  if (!host || at >= tries.length) return null;
  return (
    <div className="relative rounded-lg overflow-hidden border border-border" style={{ height, display: ok ? 'block' : 'none' }} aria-hidden="true">
      <img
        key={tries[at]} src={host.apiUrl(`/api/lepus/art/${tries[at]}`)} alt="" className="absolute inset-0 h-full w-full object-cover"
        style={{ objectPosition: 'center 58%' }}
        onLoad={() => setState({ slot, at, ok: true })} onError={() => setState({ slot, at: at + 1, ok: false })}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/50" />
    </div>
  );
}
