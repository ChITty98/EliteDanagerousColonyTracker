import { useCallback, useEffect, useRef, useState } from 'react';
import type { Body, LepusHost, LepusView, Preview, Setup, Summary, Team } from './types';

const QUIET = 'The app is not answering.';

/** Which run the page asks for: your own, the simulation, or whichever there is (your run once it has begun). */
export type Want = 'auto' | 'real' | 'sim';
type Run = 'real' | 'sim';
interface Answer { view?: LepusView | null; setup?: Setup; run?: Run; hasReal?: boolean; error?: string; summary?: Summary }

/**
 * A run as the server holds it, and the ways to change it. Every answer from the server carries the fresh view and
 * says which run it is, so an action shows at once; a change made on another device, or by the game's journal,
 * arrives through the host's onChange.
 */
export function useLepus(host: LepusHost, want: Want) {
  const [view, setView] = useState<LepusView | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [served, setServed] = useState<Run | null>(null);
  const [hasReal, setHasReal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [debug, setDebug] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const q = `?run=${want}${debug ? '&debug=1' : ''}`;
  const seq = useRef(0); // the newest answer wins, whichever request it belongs to

  const take = useCallback((d: Answer, mine: number) => {
    if (mine !== seq.current) return;
    if (d.run) {
      setServed(d.run);
      setView(d.view ?? null);
      setSetup(d.setup ?? null);
    } else if (d.view) setView(d.view);
    if (typeof d.hasReal === 'boolean') setHasReal(d.hasReal);
  }, []);

  const load = useCallback(() => {
    const mine = ++seq.current;
    fetch(host.apiUrl(`/api/lepus/state${q}`))
      .then((r) => r.json())
      .then((d: Answer) => take(d, mine))
      .catch(() => { if (mine === seq.current) setError(QUIET); });
  }, [host, q, take]);

  useEffect(() => {
    load();
    return host.onChange(load);
  }, [host, load]);

  const post = useCallback(async (path: 'act' | 'sim' | 'real', body: Body) => {
    const mine = ++seq.current;
    setBusy(true);
    try {
      const r = await fetch(host.apiUrl(`/api/lepus/${path}${q}`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = (await r.json()) as Answer;
      take(d, mine);
      setError(d.error ?? null);
      if (d.summary) setSummary(d.summary);
    } catch {
      setError(QUIET);
    } finally {
      setBusy(false);
    }
  }, [host, q, take]);

  const act = useCallback((body: Body) => post('act', body), [post]);
  const sim = useCallback((body: Body) => post('sim', body), [post]);
  /** Beginning your run, or putting it aside. */
  const real = useCallback((body: Body) => post('real', body), [post]);

  const previewTeam = useCallback(async (team: Team): Promise<Preview | null> => {
    try {
      const r = await fetch(host.apiUrl(`/api/lepus/preview${q}`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(team) });
      const d = (await r.json()) as { preview?: Preview };
      return d.preview ?? null;
    } catch {
      return null;
    }
  }, [host, q]);

  // What was last served may be the other run, while the one just asked for is on its way: that is never shown.
  const fits = want === 'auto' || served === want;
  return {
    view: fits ? view : null, setup: fits ? setup : null, served: fits ? served : null, hasReal,
    error, busy, debug, setDebug, summary, act, sim, real, previewTeam, clearError: () => setError(null),
  };
}
