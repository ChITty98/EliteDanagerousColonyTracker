/**
 * Live approach on the 2nd Screen (1.97.0). The Companion page takes over with the run in progress from the server's
 * approach recorder (server/journal/approach.js) and gives the page back when the run closes. This file is the state and
 * the words; ApproachTakeover.tsx draws them.
 *
 * 1.97.1: the run keeps its trace (one fix a second, and where each mark fell) so the takeover can draw the Approach
 * page's graph, and the run is read again from the server when the port becomes known.
 *
 * Fed by GET /api/approach/live (on load and on every reconnect) and the SSE events approach_start, approach_sample,
 * approach_mark, approach_complete and approach_abandoned. Docked and Touchdown close a run on the server, so the dock or
 * the touchdown is approach_complete here.
 */

// ---- shapes (the parts of server/journal/approach.js this view reads) ---------------------------
export interface LiveTarget { key: string; name: string; kind?: 'port' | 'site'; body?: string | null }
export interface LiveShip { type: string; name: string }
/** `dist` and `alt`: where the mark fell, for its dot on the graph. Left off when the recorder had no fix yet. */
export interface LiveMark { kind: string; t: number; pad?: number | null; dist?: number | null; alt?: number | null }
/** One of the run's one-second fixes, as the graph reads it. */
export interface LiveSample { t: number; dist: number | null; alt: number | null; slope: number | null; speed: number | null }
export interface LiveFigures {
  phase: string;
  t: number;
  gateT?: number | null;
  runT?: number | null;
  dist: number | null;
  alt: number | null;
  speed: number | null;
  slope?: number | null;
  computer?: boolean;
  secondsToTarget?: number | null;
  vsShortestS?: number | null;
  vsShortestAltM?: number | null;
  lineAltM?: number | null;
  lineDeg?: number | null;
  countdownS?: number | null;
  coach?: string;
  brief?: string;
  word?: string | null;
  refShip?: { type: string; name: string; same: boolean } | null;
  at?: string;
}
export interface LiveApproach {
  runId: string;
  startedAt: string | null;
  body: string | null;
  target: LiveTarget | null;
  ship: LiveShip | null;
  marks: LiveMark[];
  /** The fixes so far, oldest first: the server's own list on load, on reconnect and when the port becomes known; one more with each sample between. */
  samples: LiveSample[];
  figures: LiveFigures | null;
  /** When this client last heard of the run (ms). A run silent for STALE_MS is let go. */
  heardAt: number;
}
export interface ApproachFinish {
  runId: string;
  name: string | null;
  endKind: string | null;
  clean: boolean;
  runS: number | null;
  newShortest: boolean;
  shortestS: number | null;
  shownAt: number;
}
export interface LiveApproachState { live: LiveApproach | null; finish: ApproachFinish | null }

type Raw = Record<string, unknown>;
export type LiveApproachAction =
  | { type: 'snapshot'; live: Raw | null; now: number }
  | { type: 'approach_start'; ev: Raw; now: number }
  | { type: 'approach_sample'; ev: Raw; now: number }
  | { type: 'approach_mark'; ev: Raw; now: number }
  | { type: 'approach_complete'; ev: Raw; now: number }
  | { type: 'approach_abandoned'; ev: Raw; now: number }
  | { type: 'tick'; now: number };

/** The recorder samples once a second; a run not heard of for this long has been lost (a dropped connection, a closed game). */
export const STALE_MS = 90_000;
/** How long the finish line stands on the page after the dock or the touchdown. */
export const FINISH_MS = 20_000;

export const initialLiveApproach: LiveApproachState = { live: null, finish: null };

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const target = (v: unknown): LiveTarget | null => {
  if (!v || typeof v !== 'object') return null;
  const t = v as Raw;
  if (!str(t.key) || !str(t.name)) return null;
  return { key: t.key as string, name: t.name as string, kind: t.kind === 'site' ? 'site' : t.kind === 'port' ? 'port' : undefined, body: str(t.body) };
};
const ship = (v: unknown): LiveShip | null => (v && typeof v === 'object' && str((v as Raw).type) ? { type: (v as Raw).type as string, name: str((v as Raw).name) || ((v as Raw).type as string) } : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const marks = (v: unknown): LiveMark[] => (Array.isArray(v) ? v.filter((m) => m && typeof m === 'object' && str((m as Raw).kind)).map((m) => {
  const r = m as Raw;
  const out: LiveMark = { kind: r.kind as string, t: Number(r.t) || 0, pad: r.pad == null ? null : Number(r.pad) };
  if (num(r.dist) != null) out.dist = r.dist as number;
  if (num(r.alt) != null) out.alt = r.alt as number;
  return out;
}) : []);
/** A fix from the server's list or from a sample event: both carry t, dist, alt, slope and speed. Null without a time. */
const sample = (v: unknown): LiveSample | null => {
  if (!v || typeof v !== 'object') return null;
  const r = v as Raw;
  const t = num(r.t);
  return t == null ? null : { t, dist: num(r.dist), alt: num(r.alt), slope: num(r.slope), speed: num(r.speed) };
};
const samples = (v: unknown): LiveSample[] => (Array.isArray(v) ? v.map(sample).filter((s): s is LiveSample => s != null) : []);

/**
 * The port becomes known partway through a run that opened without one (a first visit, or no destination locked):
 * the recorder marks it `target_known`. No sample carries the run's target, so the run is read again from the server,
 * which also brings every fix re-measured to the port.
 */
export function needsReread(type: string, ev: Raw): boolean {
  if (type !== 'approach_mark') return false;
  const m = ev.mark;
  return !!m && typeof m === 'object' && (m as Raw).kind === 'target_known';
}

/**
 * What the graph reads of the runs on file at the target: the shortest clean run to draw dashed, the envelope of the
 * clean runs, the corridor and where glides usually start. From the answer of GET /api/approach/runs?target=, which
 * also carries every run on file there; none of that is kept.
 */
export interface LiveReference {
  shortest: { marks: LiveMark[]; samples: LiveSample[]; totalS: number | null; startedAt: string | null } | null;
  envelope: { dist: number; min: number; max: number }[];
  corridor: [number, number] | null;
  /** False once the corridor comes from the commander's own glides; true while it is the nominal one. */
  nominalCorridor: boolean;
  glideStart: { distM: number; altM: number } | null;
}
const pair = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && num(v[0]) != null && num(v[1]) != null ? [v[0] as number, v[1] as number] : null);
export function referenceOf(answer: unknown): LiveReference | null {
  if (!answer || typeof answer !== 'object') return null;
  const s = (answer as Raw).summary;
  if (!s || typeof s !== 'object') return null;
  const sum = s as Raw;
  const sh = sum.shortest && typeof sum.shortest === 'object' ? (sum.shortest as Raw) : null;
  const rec = sum.recommendation && typeof sum.recommendation === 'object' ? (sum.recommendation as Raw) : null;
  const gs = rec && rec.glideStart && typeof rec.glideStart === 'object' ? (rec.glideStart as Raw) : null;
  const envelope = Array.isArray(sum.envelope)
    ? sum.envelope.filter((e) => e && typeof e === 'object' && num((e as Raw).dist) != null && num((e as Raw).min) != null && num((e as Raw).max) != null)
      .map((e) => ({ dist: (e as Raw).dist as number, min: (e as Raw).min as number, max: (e as Raw).max as number }))
    : [];
  return {
    shortest: sh ? { marks: marks(sh.marks), samples: samples(sh.samples), totalS: num(sh.totalS), startedAt: str(sh.startedAt) } : null,
    envelope,
    corridor: (rec ? pair(rec.corridor) : null) || pair(sum.corridor),
    nominalCorridor: !(rec && rec.nominalCorridor === false),
    glideStart: gs && num(gs.distM) != null && num(gs.altM) != null ? { distM: gs.distM as number, altM: gs.altM as number } : null,
  };
}

export function reduceLiveApproach(state: LiveApproachState, action: LiveApproachAction): LiveApproachState {
  switch (action.type) {
    case 'snapshot': {
      const l = action.live;
      if (!l || !str(l.runId)) return state.live ? { ...state, live: null } : state;
      if (state.finish && state.finish.runId === l.runId) return state; // the server's answer crossed the completion
      return {
        finish: null,
        live: {
          runId: l.runId as string, startedAt: str(l.startedAt), body: str(l.body), target: target(l.target), ship: ship(l.ship),
          marks: marks(l.marks), samples: samples(l.samples), figures: (l.figures as LiveFigures | null) || null, heardAt: action.now,
        },
      };
    }
    case 'approach_start': {
      const id = str(action.ev.runId);
      if (!id) return state;
      return { finish: null, live: { runId: id, startedAt: str(action.ev.timestamp), body: str(action.ev.body), target: target(action.ev.target), ship: null, marks: [], samples: [], figures: null, heardAt: action.now } };
    }
    case 'approach_sample': {
      const id = str(action.ev.runId);
      if (!id) return state;
      if (state.finish && state.finish.runId === id) return state; // a sample sent before the dock, landing after it
      const f = action.ev as unknown as LiveFigures;
      const base: LiveApproach = state.live && state.live.runId === id
        ? state.live
        : { runId: id, startedAt: str(f.at), body: null, target: null, ship: null, marks: [], samples: [], figures: null, heardAt: action.now };
      // One fix a second; the same second twice (a reconnect, a re-read) is kept once.
      const s = sample(action.ev);
      const last = base.samples.length ? base.samples[base.samples.length - 1] : null;
      const kept = s && !(last && last.t === s.t) ? base.samples.concat([s]) : base.samples;
      return { finish: null, live: { ...base, target: base.target || target(action.ev.target), samples: kept, figures: f, heardAt: action.now } };
    }
    case 'approach_mark': {
      if (!state.live || state.live.runId !== action.ev.runId) return state;
      const m = marks([action.ev.mark])[0];
      if (!m) return state;
      if (state.live.marks.some((x) => x.kind === m.kind && x.t === m.t)) return state;
      return { ...state, live: { ...state.live, marks: state.live.marks.concat([m]), heardAt: action.now } };
    }
    case 'approach_complete': {
      const run = action.ev.run as Raw | undefined;
      const id = run ? str(run.id) : null;
      if (!run || !id) return { ...state, live: null };
      const summary = action.ev.summary as Raw | null | undefined;
      const shortest = summary && summary.shortest && typeof summary.shortest === 'object' ? (summary.shortest as Raw) : null;
      const t = target(run.target);
      return {
        live: state.live && state.live.runId !== id ? state.live : null,
        finish: {
          runId: id,
          name: t ? t.name : state.live?.target?.name ?? null,
          endKind: str(run.endKind),
          clean: !!run.clean,
          runS: num(run.runS) ?? num(run.totalS),
          newShortest: !!action.ev.newShortest,
          shortestS: shortest ? num(shortest.runS) ?? num(shortest.totalS) : null,
          shownAt: action.now,
        },
      };
    }
    case 'approach_abandoned': {
      const id = str(action.ev.runId);
      if (state.live && (id == null || state.live.runId === id)) return { ...state, live: null };
      return state;
    }
    case 'tick': {
      let next = state;
      if (next.live && action.now - next.live.heardAt > STALE_MS) next = { ...next, live: null };
      if (next.finish && action.now - next.finish.shownAt > FINISH_MS) next = { ...next, finish: null };
      return next;
    }
    default: return state;
  }
}

// ---- words and figures ----------------------------------------------------------------------------
export const fmtDist = (m: number | null | undefined): string => (m == null ? '—' : m < 1000 ? `${Math.round(m)} m` : m < 10000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000).toLocaleString()} km`);
/** Height: to the tenth of a km below 100 km, where the line and the glide are read. */
export const fmtAlt = (m: number | null | undefined): string => (m == null ? '—' : m < 1000 ? `${Math.round(m)} m` : m < 100000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000).toLocaleString()} km`);
export const fmtSpeed = (v: number | null | undefined): string => (v == null ? '—' : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)} km/s` : `${Math.round(v)} m/s`);
export const fmtClock = (s: number | null | undefined): string => (s == null ? '—' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);

/** Ahead or behind the shortest run at the same distance from the target, both clocks from 100 km. */
export function vsShortest(vs: number | null | undefined): { text: string; tone: 'ahead' | 'behind' | 'level' | 'none' } {
  if (vs == null) return { text: '—', tone: 'none' };
  if (vs === 0) return { text: 'level', tone: 'level' };
  return vs > 0 ? { text: `${vs} s ahead`, tone: 'ahead' } : { text: `${-vs} s behind`, tone: 'behind' };
}

/** Height against the shortest run's at this distance. Within 150 m reads as on the line, as on the Approach page. */
export function lineReading(f: LiveFigures | null): string | null {
  if (!f || f.vsShortestAltM == null) return null;
  const d = f.vsShortestAltM;
  const where = Math.abs(d) < 150 ? 'on the line' : `${(Math.abs(d) / 1000).toFixed(1)} km ${d > 0 ? 'high' : 'low'}`;
  const line = f.lineAltM != null ? `${fmtAlt(f.lineAltM)}${f.lineDeg != null ? ` at ${f.lineDeg}°` : ''}` : null;
  return line ? `Shortest run here: ${line} · you are ${where}` : `You are ${where}`;
}

/** The pad the game gave, from the latest DockingGranted. */
export function padOf(ms: LiveMark[]): number | null {
  for (let i = ms.length - 1; i >= 0; i--) if (ms[i].kind === 'docking_granted' && ms[i].pad != null) return ms[i].pad as number;
  return null;
}

/** The coach's word, shown large, and the rest of its line under it. The server joins the parts with " · ", word first. */
export function coachParts(f: LiveFigures | null): { word: string | null; rest: string } {
  if (!f) return { word: null, rest: '' };
  const coach = f.coach || '';
  const word = f.word || null;
  if (!word) return { word: null, rest: coach };
  const parts = coach.split(' · ');
  if (parts[0] === word) parts.shift();
  return { word, rest: parts.join(' · ') };
}

export type WordTone = 'good' | 'warn' | 'bad' | 'info';
/** ON TRACK green; DECREASE SPEED and the too-sharp and hot entries red; the softer warnings amber; INCREASE SPEED blue. */
export function wordTone(word: string | null): WordTone {
  if (!word) return 'info';
  const w = word.replace(/ \(early\)$/, '');
  if (w === 'ON TRACK') return 'good';
  if (w === 'DECREASE SPEED' || w === 'ENTRY HOT' || w === 'ENTRY TOO SHARP') return 'bad';
  if (w === 'INCREASE SPEED') return 'info';
  return 'warn';
}

export const PHASES = ['Gravity well', 'Orbital cruise', 'Glide', 'Normal flight', 'Docking'] as const;
/** The phases of this run in order, each done, current or still to come. A surface site has no docking phase. */
export function phaseSteps(phase: string | null, kind: 'port' | 'site' | undefined): { phase: string; state: 'done' | 'now' | 'next' }[] {
  const list = PHASES.filter((p) => !(p === 'Docking' && kind === 'site'));
  const at = phase ? list.indexOf(phase as (typeof PHASES)[number]) : -1;
  return list.map((p, i) => ({ phase: p, state: at < 0 ? 'next' : i < at ? 'done' : i === at ? 'now' : 'next' }));
}

/** The line that stands for FINISH_MS after the run: where, how long from 100 km, and against the shortest run. */
export function finishLine(f: ApproachFinish): string {
  if (f.endKind === 'dropped') return 'Dropped out of supercruise: too fast for the body';
  const where = f.endKind === 'touchdown' ? 'Touched down' : 'Docked';
  const head = `${where}${f.name ? ` at ${f.name}` : ''} · ${fmtClock(f.runS)} from 100 km`;
  if (!f.clean) return `${head} · not counted`;
  if (f.newShortest) return `${head} · new shortest run`;
  return f.shortestS != null ? `${head} · shortest ${fmtClock(f.shortestS)}` : head;
}
