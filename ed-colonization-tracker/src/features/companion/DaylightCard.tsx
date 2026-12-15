import { useCallback, useEffect, useState } from 'react';
import { sseSubscribe } from '@/services/sseBus';
import { estimateWords, markWords, hereWords, type DaylightEstimate, type LightKind } from './daylightWords';

// Light or dark (1.95.0): two buttons on the 2nd Screen, shown whenever the game gives a position on a body. A tap
// keeps the time, the body and the position from the game's status file: nothing is typed and nothing is asked of
// anything outside the app. The shapes mirror daylightSnapshot() in server/journal/daylight.js.
//
// Light and dark belong to a place, never to a body: an installation on the lit side and one on the dark side of the
// same body are both true at once. Every line here is about the place the commander is at, and the body is named
// only as where that place is. (1.97.1: the card had read "Light or dark on 2 f", as if a body were one thing.)

interface Missing { id: number; kind: string; name: string | null }
interface Here extends DaylightEstimate {
  body: string; short: string; lat: number; lon: number; altitude: number | null; canMark: boolean;
  /** The surface place on file the commander is at; null away from every one of them. */
  place?: string | null;
  missing: Missing[]; dayHours: number | null; marksOnBody: number; marksLeftOut: number;
}
interface Place extends DaylightEstimate { marketId: number; name: string | null; body: string }
interface Snapshot { system: string | null; here: Here | null; places: Place[]; maxAltitude: number; readable: boolean }

const ASK_EVERY_MS = 30000;
const UNDO_FOR_MS = 60 * 60000;

function withToken(path: string): string {
  let t: string | null = null;
  try { t = sessionStorage.getItem('colony-token') || localStorage.getItem('colony-token'); } catch { /* no storage */ }
  return t ? `${path}${path.includes('?') ? '&' : '?'}token=${t}` : path;
}

/** Why nothing can be said of the light on this body, in the commander's terms. */
function whyWords(h: Here): string {
  const n = h.marksOnBody;
  switch (h.why) {
    case 'no-scan': return `No scan of ${h.short} is on file. A scan of it gives the estimate what it needs; marks are kept either way.`;
    case 'no-rotation':
    case 'no-parents': return `The scan of ${h.short} on file does not say how it turns. A detailed scan does.`;
    case 'no-star': return `No star is on file for ${h.short}.`;
    case 'missing-scan': {
      const named = h.missing.filter((m) => m.name).map((m) => m.name);
      const what = named.length ? named.join(', ') : h.missing.some((m) => m.kind === 'Null') ? 'a pair it belongs to' : 'a body it circles';
      return `No estimate yet: the orbit of ${what} is not on file. A full scan of the system gives it.`;
    }
    case 'pole': return 'Too near a pole to call.';
    default: return n === 0 ? `Not known here yet · no marks on ${h.short} so far.` : `Not known here yet · ${n} mark${n === 1 ? '' : 's'} on ${h.short} so far.`;
  }
}

export function DaylightCard() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(() => {
    if (typeof document !== 'undefined' && document.hidden) return; // nobody is looking
    fetch(withToken('/api/daylight'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Snapshot) => { setData(d); setNow(Date.now()); })
      .catch(() => { /* the next ask carries it */ });
  }, []);

  useEffect(() => {
    load();
    const stop = ['daylight_update', 'arrival_briefing', 'commander_position', 'onfoot_update', '__open'].map((t) => sseSubscribe(t, load));
    const timer = setInterval(load, ASK_EVERY_MS); // the position and the light both move without an event to say so
    return () => { stop.forEach((s) => s()); clearInterval(timer); };
  }, [load]);

  const send = useCallback(async (path: string, body: Record<string, unknown>, failed: string) => {
    setBusy(true);
    try {
      const r = await fetch(withToken(path), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => null);
      if (r.ok && d) { setData(d as Snapshot); setNow(Date.now()); setError(null); } else setError((d && (d as { error?: string }).error) || failed);
    } catch { setError('The app is not answering.'); }
    setBusy(false);
  }, []);
  const mark = (kind: LightKind) => { void send('/api/daylight/mark', { kind }, 'That mark could not be kept.'); };
  const undo = (id: string) => { void send('/api/daylight/undo', { id }, 'That mark could not be taken back.'); };

  if (!data || (!data.here && !data.places.length)) return null;
  const h = data.here;
  const marked = h ? markWords(h, now) : null;
  const known = h ? estimateWords(h, now) : null;
  const canUndo = !!h && !!h.last && now - Date.parse(h.last.at) < UNDO_FOR_MS;

  return (
    <div className="bg-card border border-sky-500/30 rounded-lg px-4 py-3 mb-4">
      <div className="flex items-baseline gap-2 mb-2">
        <h3 className="text-sm font-semibold text-sky-300 shrink-0">{'☀'} {h ? 'Light or dark here' : 'Light or dark'}</h3>
        <span className="text-xs text-muted-foreground truncate" data-testid="daylight-where">{h ? hereWords(h) : data.system}</span>
        {data.places.length > 0 && (
          <button onClick={() => setOpen((v) => !v)} className="ml-auto text-xs text-muted-foreground hover:text-foreground shrink-0">
            {open ? 'hide places' : `${data.places.length} place${data.places.length === 1 ? '' : 's'}`}
          </button>
        )}
      </div>

      {h && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => mark('light')} disabled={busy || !h.canMark}
              className="rounded-lg border border-amber-400/50 bg-amber-400/15 py-3 text-base font-semibold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40"
            >
              {'☀'} Light
            </button>
            <button
              onClick={() => mark('dark')} disabled={busy || !h.canMark}
              className="rounded-lg border border-indigo-400/50 bg-indigo-500/20 py-3 text-base font-semibold text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-40"
            >
              {'\u{1F319}'} Dark
            </button>
          </div>
          {!h.canMark && (
            <div className="mt-1.5 text-xs text-muted-foreground">
              {data.readable ? `Come below ${data.maxAltitude / 1000} km to mark.` : 'daylight-marks.json could not be read, so it is left alone and no marks are kept.'}
            </div>
          )}
          <div className="mt-2 space-y-0.5 text-sm">
            {marked && (
              <div className="text-muted-foreground">
                {marked}
                {canUndo && h.last && (
                  <button onClick={() => undo(h.last!.id)} disabled={busy} className="ml-2 text-xs underline decoration-dotted hover:text-foreground">undo</button>
                )}
              </div>
            )}
            {known ? <div className="text-foreground">{known}</div> : <div className="text-muted-foreground">{whyWords(h)}</div>}
            {h.marksLeftOut > 0 && (
              <div className="text-[11px] text-muted-foreground/70">
                {h.marksLeftOut} mark{h.marksLeftOut === 1 ? '' : 's'} on {h.short} cannot be true with the newer ones and {h.marksLeftOut === 1 ? 'is' : 'are'} left out.
              </div>
            )}
          </div>
        </>
      )}
      {error && <div className="mt-1.5 text-xs text-red-300">{error}</div>}

      {(open || !h) && data.places.length > 0 && (
        <div className={`${h ? 'mt-2 border-t border-border pt-2' : ''} space-y-1`}>
          {data.places.map((p) => (
            <div key={p.marketId} className="flex items-baseline gap-2 text-xs">
              <span className="font-medium text-foreground shrink-0">{p.name ?? `Market ${p.marketId}`}</span>
              <span className="text-muted-foreground shrink-0">{p.body}</span>
              <span className="truncate text-muted-foreground">{estimateWords(p, now) ?? markWords(p, now) ?? 'no marks there yet'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
