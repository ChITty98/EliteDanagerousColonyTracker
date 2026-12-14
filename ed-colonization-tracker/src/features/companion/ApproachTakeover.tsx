import { useEffect, useReducer } from 'react';
import { Link } from 'react-router-dom';
import { sseSubscribe } from '@/services/sseBus';
import {
  reduceLiveApproach, initialLiveApproach, coachParts, wordTone, vsShortest, lineReading, padOf, phaseSteps, finishLine,
  fmtDist, fmtAlt, fmtSpeed, fmtClock,
  type LiveApproach, type LiveApproachState, type ApproachFinish, type WordTone,
} from '@/lib/liveApproach';

/**
 * 🛬 Approach takeover (1.97.0) — while a run is in progress the Companion gives its page to the approach: the coach's
 * word, the figures the Approach page's HUD shows, the pad once granted, and where the run is in its phases. Fed by the
 * same recorder and events as the Approach page; nothing is worked out here that the server has not already worked out.
 */

function apiUrl(path: string): string {
  let t: string | null = null;
  try { t = sessionStorage.getItem('colony-token') || localStorage.getItem('colony-token'); } catch { /* no storage */ }
  return t ? `${path}${path.includes('?') ? '&' : '?'}token=${t}` : path;
}

const EVENTS = ['approach_start', 'approach_sample', 'approach_mark', 'approach_complete', 'approach_abandoned'] as const;

/** The run in progress and, for a short while after it, how it finished. Kept current over SSE. */
export function useLiveApproach(): LiveApproachState {
  const [state, dispatch] = useReducer(reduceLiveApproach, initialLiveApproach);
  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch(apiUrl('/api/approach/live'))
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { live?: Record<string, unknown> | null } | null) => { if (alive && d) dispatch({ type: 'snapshot', live: d.live ?? null, now: Date.now() }); })
        .catch(() => { /* the next event carries it */ });
    };
    load();
    const offs = EVENTS.map((type) => sseSubscribe(type, (ev) => dispatch({ type, ev: ev as Record<string, unknown>, now: Date.now() })));
    offs.push(sseSubscribe('__open', load)); // a reconnect may have missed the start or the end
    const timer = setInterval(() => dispatch({ type: 'tick', now: Date.now() }), 2000);
    return () => { alive = false; offs.forEach((off) => off()); clearInterval(timer); };
  }, []);
  return state;
}

const PHASE_COLOR: Record<string, string> = { 'Gravity well': '#7fb3f0', 'Orbital cruise': '#3987e5', Glide: '#d95926', 'Normal flight': '#2ec48f', Docking: '#199e70' };
const WORD_CLASS: Record<WordTone, string> = { good: 'text-emerald-300', warn: 'text-amber-300', bad: 'text-red-400', info: 'text-sky-300' };
const VS_CLASS = { ahead: 'text-emerald-300', behind: 'text-amber-300', level: 'text-foreground', none: 'text-muted-foreground' } as const;

function Figure({ label, value, sub, valueClass = '' }: { label: string; value: string; sub?: string | null; valueClass?: string }) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 px-3 py-2 min-w-0">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`text-3xl sm:text-4xl font-bold font-mono tabular-nums leading-tight truncate ${valueClass}`}>{value}</div>
      {sub ? <div className="text-xs text-muted-foreground truncate">{sub}</div> : null}
    </div>
  );
}

export function ApproachTakeover({ live, onPeek }: { live: LiveApproach; onPeek: () => void }) {
  const f = live.figures;
  const phase = f?.phase ?? null;
  const { word, rest } = coachParts(f);
  const vs = vsShortest(f?.vsShortestS);
  const line = lineReading(f);
  const pad = padOf(live.marks);
  const steps = phaseSteps(phase, live.target?.kind);
  const where = live.target ? `${live.target.name}${live.target.body ? ` · ${live.target.body}` : ''}` : live.body || 'Approach';
  const clock = f ? (f.runT == null ? fmtClock(f.t) : fmtClock(f.runT)) : '—';
  const countdown = f?.countdownS != null ? fmtClock(f.countdownS) : f?.secondsToTarget != null ? fmtClock(f.secondsToTarget) : '—';
  const refOther = f?.refShip && !f.refShip.same ? f.refShip.name : null;

  return (
    <div className="rounded-lg border-2 px-4 py-3 mb-4 bg-card" style={{ borderColor: phase ? PHASE_COLOR[phase] || '#64748b' : '#64748b' }} data-testid="approach-takeover">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-2xl">{'\u{1F6EC}'}</span>
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: phase ? PHASE_COLOR[phase] || '#64748b' : '#64748b', color: '#0a0e1a' }}>
          {phase || 'Approach opening'}
        </span>
        <span className="text-lg font-bold text-foreground truncate min-w-0 flex-1">{where}</span>
        {pad != null ? (
          <span className="text-xl font-bold px-3 py-0.5 rounded border border-emerald-500/50 bg-emerald-500/15 text-emerald-200 tabular-nums">PAD {pad}</span>
        ) : null}
        <button onClick={onPeek} className="text-xs px-2 py-1 rounded border border-border text-muted-foreground hover:bg-muted/40" title="Show the usual Companion cards; the approach stays pinned at the top">
          Show companion {'▸'}
        </button>
      </div>

      {!f ? (
        <div className="mt-3 text-sm text-muted-foreground">Waiting for the first position fix. Figures start once the game gives a position, from orbital cruise on.</div>
      ) : (
        <>
          <div className="mt-3 min-h-[2.5rem]">
            {word ? <div className={`text-4xl sm:text-5xl font-extrabold tracking-wide ${WORD_CLASS[wordTone(word)]}`}>{word}</div> : null}
            {rest ? <div className={`${word ? 'text-base' : 'text-xl font-semibold'} text-primary mt-1`}>{rest}</div> : null}
          </div>

          <div className="mt-3 grid grid-cols-2 md:grid-cols-3 gap-2">
            <Figure label="To target" value={fmtDist(f.dist)} />
            <Figure label="Altitude" value={fmtAlt(f.alt)} sub={f.slope != null ? `${f.slope}° down` : null} />
            <Figure label="Closing" value={fmtSpeed(f.speed)} sub={f.computer ? 'docking computer flying' : null} />
            <Figure label="Countdown" value={countdown} sub={f.countdownS == null && f.secondsToTarget != null ? 'at this speed' : null} />
            <Figure label={f.runT == null ? 'Run-up' : 'From 100 km'} value={clock} />
            <Figure label="vs shortest" value={vs.text} valueClass={VS_CLASS[vs.tone]} sub={refOther ? `set in the ${refOther}` : f.vsShortestS == null ? 'no reference here yet' : null} />
          </div>

          {line ? <div className="mt-2 text-sm text-muted-foreground">{line}</div> : null}
        </>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
        {steps.map((s) => (
          <span
            key={s.phase}
            className={`px-2 py-0.5 rounded-full border ${s.state === 'now' ? 'font-semibold' : s.state === 'done' ? 'opacity-60' : 'opacity-35'}`}
            style={s.state === 'now' ? { background: PHASE_COLOR[s.phase], color: '#0a0e1a', borderColor: PHASE_COLOR[s.phase] } : { borderColor: PHASE_COLOR[s.phase] }}
          >
            {s.state === 'done' ? '✓ ' : ''}{s.phase}
          </span>
        ))}
        <Link to="/approach" className="ml-auto text-muted-foreground hover:text-foreground underline-offset-2 hover:underline">Approach page {'→'}</Link>
      </div>
    </div>
  );
}

/** One line at the top while the commander looks at the usual cards during a run. */
export function ApproachPinned({ live, onBack }: { live: LiveApproach; onBack: () => void }) {
  const f = live.figures;
  const { word } = coachParts(f);
  const pad = padOf(live.marks);
  const phase = f?.phase ?? null;
  return (
    <button onClick={onBack} className="w-full mb-4 rounded-lg border px-4 py-2 flex flex-wrap items-center gap-3 text-left bg-card hover:bg-muted/30" style={{ borderColor: phase ? PHASE_COLOR[phase] || '#64748b' : '#64748b' }}>
      <span>{'\u{1F6EC}'}</span>
      <span className="text-xs font-semibold">{phase || 'Approach opening'}</span>
      <span className="font-mono tabular-nums text-sm">{fmtDist(f?.dist)} · {fmtAlt(f?.alt)} up · {fmtSpeed(f?.speed)}</span>
      {word ? <span className={`text-sm font-bold ${WORD_CLASS[wordTone(word)]}`}>{word}</span> : null}
      {pad != null ? <span className="text-sm font-bold text-emerald-300">PAD {pad}</span> : null}
      <span className="ml-auto text-xs text-muted-foreground">Back to the approach {'▸'}</span>
    </button>
  );
}

/** How the run finished, for FINISH_MS after the dock or the touchdown. */
export function ApproachFinishBanner({ finish, onDismiss }: { finish: ApproachFinish; onDismiss: () => void }) {
  const tone = finish.endKind === 'dropped' ? 'border-amber-500/40 bg-amber-500/10' : finish.newShortest ? 'border-yellow-400/60 bg-yellow-400/10' : 'border-emerald-500/40 bg-emerald-500/10';
  return (
    <div className={`mb-4 rounded-lg border px-4 py-2 flex items-center gap-3 ${tone}`}>
      <span>{'\u{1F6EC}'}</span>
      <span className="text-sm font-semibold text-foreground flex-1 min-w-0">{finishLine(finish)}</span>
      <button onClick={onDismiss} className="text-xs text-muted-foreground hover:text-foreground shrink-0" aria-label="Dismiss">{'✕'}</button>
    </div>
  );
}
