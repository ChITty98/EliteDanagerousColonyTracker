import { useEffect, useRef, useState } from 'react';
import { sseSubscribe } from '@/services/sseBus';

/**
 * Cargo scans and spicy cargo (1.97.0) on the 2nd Screen (server/journal/scanWatch.js).
 *
 * - A pulsing red banner when a scan may be starting while the hold carries something spicy (docking request,
 *   no-fire zone, an NPC announcing a scan), and after a cargo scan that caught it.
 * - A standing strip while spicy cargo is aboard, so it is in view before any approach.
 * - The last few scans on record, with the hold at the time where it was known.
 *
 * The journal writes `Scanned` only when a scan has finished, so the banner before a scan comes from the moments a
 * scan tends to start, not from the scan itself.
 */

interface SpicyItem { name: string; count: number; stolen: number; reasons: string[]; strong: boolean }
interface ScanRecord {
  at: string; scanType: string; system: string | null; station: string | null; body: string | null;
  cargoKnown: boolean; risky?: boolean; summary?: string; tonnes?: number;
}
interface Snapshot { cargoKnown: boolean; risky: boolean; strong: boolean; items: SpicyItem[]; summary: string; scans: ScanRecord[] }
interface RiskEvent { phase: string; strong: boolean; items: SpicyItem[]; summary: string; trigger?: string; station?: string | null; system?: string | null; from?: string | null; message?: string | null }

const token = () => { try { return sessionStorage.getItem('colony-token'); } catch { return null; } };

/** `alertsOnly`: the warning and the standing strip, without the list of scans (the approach takeover has the page). */
export function ScanWatchCard({ alertsOnly = false }: { alertsOnly?: boolean } = {}) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [alert, setAlert] = useState<RiskEvent | null>(null);
  const [showLog, setShowLog] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let dead = false;
    const load = () => {
      const tk = token();
      fetch(tk ? `/api/scan-watch?token=${tk}` : '/api/scan-watch')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (!dead && d) setSnap(d as Snapshot); })
        .catch(() => { /* server-side only; an older exe has no such route */ });
    };
    load();
    const unsubs = [
      sseSubscribe('scan_risk', (ev) => {
        const e = ev as unknown as RiskEvent;
        setAlert(e);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setAlert(null), e.phase === 'scanned' ? 30000 : 20000);
        if (e.phase === 'scanned') load();
      }),
      sseSubscribe('scan_logged', () => load()),
      sseSubscribe('scan_watch_state', (ev) => {
        const e = ev as unknown as Pick<Snapshot, 'risky' | 'strong' | 'items' | 'summary' | 'cargoKnown'>;
        setSnap((cur) => ({ scans: cur ? cur.scans : [], ...e }));
      }),
    ];
    return () => { dead = true; unsubs.forEach((u) => u()); if (timer.current) clearTimeout(timer.current); };
  }, []);

  const scans = snap && !alertsOnly ? snap.scans.slice(0, 5) : [];
  if (!alert && !(snap && snap.risky) && !scans.length) return null;

  return (
    <div className="mb-4 space-y-2">
      {alert && (
        <div
          className="bg-red-500/20 border-2 border-red-500 rounded-lg px-4 py-3 flex items-start justify-between gap-3 shadow-lg"
          style={{ animation: 'scan-pulse 1s ease-in-out infinite' }}
        >
          <div className="flex items-start gap-3 flex-1 min-w-0">
            <span className="text-2xl">{'\u{1F6A8}'}</span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-red-300 uppercase tracking-widest">
                {alert.phase === 'scanned' ? 'Cargo scanned with spicy cargo aboard'
                  : alert.phase === 'scan_text' ? 'Scan may be starting'
                  : 'Spicy cargo aboard'}
              </div>
              <div className="text-base font-bold text-red-100">{alert.summary}</div>
              <div className="text-sm text-red-200 mt-0.5">
                {alert.phase === 'scan_text' && alert.from ? `${alert.from}: "${alert.message}"` : alert.trigger}
                {alert.station ? ` · ${alert.station}` : ''}
              </div>
              {alert.items.length > 2 && (
                <div className="text-xs text-red-200/80 mt-1">{alert.items.map((i) => `${i.count} t ${i.name}`).join(', ')}</div>
              )}
            </div>
          </div>
          <button
            onClick={() => { setAlert(null); if (timer.current) clearTimeout(timer.current); }}
            className="text-xs text-red-300 hover:text-red-100 shrink-0"
            aria-label="Dismiss"
          >
            {'✕'}
          </button>
          <style>{`@keyframes scan-pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.5); } 50% { box-shadow: 0 0 16px 4px rgba(239,68,68,0.8); } }`}</style>
        </div>
      )}

      {snap && snap.risky && !alert && (
        <div className={`rounded-lg px-4 py-2 border text-sm ${snap.strong ? 'bg-red-500/10 border-red-500/40 text-red-200' : 'bg-amber-500/10 border-amber-500/40 text-amber-200'}`}>
          <span className="font-semibold">{'⚠'} Spicy cargo aboard:</span>{' '}
          {snap.items.map((i) => `${i.count} t ${i.name} (${i.reasons.join(', ')})`).join(' · ')}
        </div>
      )}

      {scans.length > 0 && (
        <div className="bg-card border border-border rounded-lg px-4 py-2">
          <button onClick={() => setShowLog((v) => !v)} className="text-xs text-muted-foreground hover:text-foreground">
            {showLog ? '▾' : '▸'} Scans of your ship ({scans.length} most recent)
          </button>
          {showLog && (
            <div className="mt-1.5 space-y-0.5">
              {scans.map((s) => (
                <div key={`${s.at}|${s.scanType}`} className="flex items-baseline gap-2 text-xs">
                  <span className="tabular-nums text-muted-foreground shrink-0">{new Date(s.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="font-medium text-foreground shrink-0">{s.scanType}</span>
                  <span className="truncate text-muted-foreground">{[s.station || s.body, s.system].filter(Boolean).join(', ')}</span>
                  <span className={`ml-auto shrink-0 ${s.risky ? 'text-red-400' : 'text-muted-foreground'}`}>
                    {!s.cargoKnown ? 'hold not recorded' : s.risky ? s.summary : s.tonnes ? `${s.tonnes} t, nothing flagged` : 'hold empty'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
