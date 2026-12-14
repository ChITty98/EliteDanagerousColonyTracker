import { useCallback, useEffect, useState } from 'react';
import { sseSubscribe } from '@/services/sseBus';

// On-foot work as the server holds it (server/journal/onFoot.js): the pickup list, the visit in progress, the log
// of every time on the ground and the lifetime figures. The shapes mirror onFootSnapshot() and onFootVisit().

export interface Tally { label: string; count: number }
export interface Where { lockers: string[]; ports: string[]; devices: string[]; planet: string[]; other: string[] }
export interface FoundAt { place: string; count: number; last: string; economies: string[] }
export interface ListRow {
  name: string; label: string; kind: string | null; need: number; have: number; inPack: number; missing: number;
  where: Where; whereShort: string; foundAt: FoundAt[];
}
export interface TargetRef { id: string; label: string; group: string; engineers: string[] }
export interface PickupList { target: TargetRef; rows: ListRow[]; covered: boolean; missingKinds: number }
/**
 * One thing that can be worked toward. A suit or weapon grade says where it sits in the chooser's grid (1.89.0): its
 * row (the suit, or the weapon's maker) and the step it is. A modification or an engineer step says who applies it.
 */
export interface TargetOption {
  id: string; label: string; missingKinds: number; covered: boolean;
  row?: string; rowLabel?: string; from?: number; to?: number; engineers?: string[];
}
export interface TargetGroup { id: string; label: string; targets: TargetOption[] }
export interface Suggestion { id: string; label: string; why: string }
export interface Suit { key: string; grade: number | null; label: string }
export interface Weapon { slot: string | null; name: string; label: string; grade: number | null; maker: string | null }
export interface Worn { suit: Suit; weapons: Weapon[]; at: string | null }
export interface VisitMission {
  id: number; title: string; faction: string | null; targetFaction: string | null; killCount: number | null; status: string;
  targetMetHere: boolean; returnTo: string | null; materials: { name: string; label: string; count: number }[]; atLeastKills: number | null;
}
export interface Visit {
  id: string; start: string; end: string | null; seconds: number | null; system: string | null; body: string | null; place: string | null;
  kind: 'landed' | 'docked'; faction: string | null; government: string | null; economies: string[];
  taxi: boolean; usedSrv: boolean; died: boolean; cut: boolean; onPad: boolean; suit: Suit | null; weapons: Weapon[];
  kills: { bounty: number; byType: Tally[]; bonds: number; atLeast: number }; attacked: number; missions: VisitMission[];
  pickedUp: Tally[]; stolen: number; received: Tally[]; used: Tally[]; spent: Tally[]; dropped: Tally[]; hasPosition: boolean;
}
export interface Totals {
  visits: number; landings: number; places: number; seconds: number; bountyKills: number; killsByType: Tally[]; bonds: number;
  missions: { accepted: number; completed: number; failed: number }; pickedUp: Tally[]; received: Tally[]; used: Tally[]; deaths: number;
}
/** A spot on the body the commander is on. */
export interface Spot { lat: number; lon: number; at: string | null }
/**
 * A locker as a settlement terminal printed it (1.91.0): its key code, or none, and when that code was read. Since
 * 1.94.0 also when the commander ticked it off as done, and where they stood when they did (its place on the map).
 */
export interface TerminalLocker { name: string; code: string | null; at: string | null; doneAt?: string | null; pin?: Spot | null }
export interface TerminalRoom { building: string | null; room: string | null; at: string; lockers: TerminalLocker[] }
/** `terminals` (1.94.0): where each terminal shot was taken. One terminal lists every room, so it places the terminal. */
export interface TerminalCodes { name: string; system: string | null; rooms: TerminalRoom[]; terminals?: Spot[] }
export interface OnFootSnapshot {
  target: TargetRef | null; list: PickupList | null; suggestions: Suggestion[]; groups: TargetGroup[]; worn: Worn | null;
  holdings: { lockerAt: string | null; backpackAt: string | null; kinds: number; inBackpack: number };
  now: Visit | null; codes?: TerminalCodes | null; visits: Visit[]; visitsOnFile: number; quietWalks: number; totals: Totals;
  source: { recipes: string; names: string };
}
export interface Mark { kind: 'landing' | 'settlement' | 'kill' | 'download'; label: string; lat: number; lon: number; at: string; offBy?: number }
export interface TrackPoint { at: string; lat: number; lon: number }
export interface VisitDetail { visit: Visit; radius: number | null; points: TrackPoint[]; marks: Mark[] }
/** Where the commander stands right now (1.90.0): from the game's status file, with the way they face. */
export interface Here { lat: number; lon: number; heading: number | null; inSrv: boolean }
export interface EarlierWalk { id: string; start: string; points: TrackPoint[]; marks: Mark[] }
/** The walk in progress: the visit's track and marks so far, the commander's spot, and earlier walks at the same place. */
export interface LiveWalk extends VisitDetail { here: Here | null; earlier: EarlierWalk[] }

function withToken(path: string): string {
  let t: string | null = null;
  try { t = sessionStorage.getItem('colony-token') || localStorage.getItem('colony-token'); } catch { /* no storage */ }
  return t ? `${path}${path.includes('?') ? '&' : '?'}token=${t}` : path;
}

/** The on-foot picture, kept fresh: the server says when it changed and this asks again. */
export function useOnFoot() {
  const [data, setData] = useState<OnFootSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch(withToken('/api/onfoot'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: OnFootSnapshot) => { setData(d); setError(null); })
      .catch(() => setError('The app is not answering.'));
  }, []);

  useEffect(() => {
    load();
    const stop = [sseSubscribe('onfoot_update', load), sseSubscribe('__open', load)];
    return () => stop.forEach((s) => s());
  }, [load]);

  const setTarget = useCallback(async (id: string | null) => {
    try {
      const r = await fetch(withToken('/api/onfoot/target'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
      if (r.ok) setData((await r.json()) as OnFootSnapshot);
      else setError('That target could not be set.');
    } catch { setError('The app is not answering.'); }
  }, []);

  // Tick a locker off as done or untick it (1.94.0); with `name` null, untick the whole settlement.
  const markLocker = useCallback(async (codes: TerminalCodes, room: TerminalRoom | null, name: string | null, done: boolean) => {
    const body = name == null || !room
      ? { settlement: codes.name, system: codes.system, clear: true }
      : { settlement: codes.name, system: codes.system, building: room.building, room: room.room, name, done };
    try {
      const r = await fetch(withToken('/api/onfoot/locker'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.ok) { setData((await r.json()) as OnFootSnapshot); setError(null); }
      else setError('That mark could not be kept.');
    } catch { setError('The app is not answering.'); }
  }, []);

  return { data, error, setTarget, markLocker };
}

/** What the key-code list calls when a locker is tapped (room and name), or with nulls for "Clear marks". */
export type MarkLocker = (codes: TerminalCodes, room: TerminalRoom | null, name: string | null, done: boolean) => void;

/** One visit with its walked track and a mark for each thing that happened on it. */
export async function fetchVisit(id: string): Promise<VisitDetail | null> {
  try {
    const r = await fetch(withToken(`/api/onfoot/visit?id=${encodeURIComponent(id)}`));
    return r.ok ? ((await r.json()) as VisitDetail) : null;
  } catch { return null; }
}

const LIVE_EVERY_MS = 3000;

/**
 * The walk in progress, asked for again every few seconds while `on` (the commander is on the ground) and whenever
 * the server says the on-foot picture changed. Null when nobody is on the ground, or before the first answer.
 */
export function useLiveWalk(on: boolean): LiveWalk | null {
  const [live, setLive] = useState<LiveWalk | null>(null);
  useEffect(() => {
    if (!on) { setLive(null); return undefined; }
    let alive = true;
    const load = () => {
      if (typeof document !== 'undefined' && document.hidden) return; // nobody is looking
      fetch(withToken('/api/onfoot/live'))
        .then((r) => (r.ok ? r.json() : null))
        .then((d: LiveWalk | { visit: null } | null) => { if (alive) setLive(d && d.visit ? (d as LiveWalk) : null); })
        .catch(() => { /* the next look asks again */ });
    };
    load();
    const timer = setInterval(load, LIVE_EVERY_MS);
    const stop = sseSubscribe('onfoot_update', load);
    return () => { alive = false; clearInterval(timer); stop(); };
  }, [on]);
  return live;
}

// ---- words shared by the page and the 2nd Screen card ----
export const duration = (seconds: number | null): string => {
  if (seconds == null) return 'in progress';
  const m = Math.round(seconds / 60);
  if (m < 1) return 'under a minute';
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 60)} h`;
};
export const when = (iso: string): string => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export const listed = (items: Tally[]): string => items.map((t) => (t.count > 1 ? `${t.count} × ${t.label}` : t.label)).join(', ');
export const placeOf = (v: Visit): string => v.place || (v.body ? `the surface of ${v.body}` : 'an unnamed place');
