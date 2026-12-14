import { useState, useEffect, useRef, useCallback } from 'react';
import { useAppStore } from '@/store';
import { FC_MAX_CAPACITY } from '@/store/types';
import { sseSubscribe, sseBusStatus } from '@/services/sseBus';
import { SightingCard } from './SightingCard';
import { ChecklistCard } from './ChecklistCard';
import { OnFootCard } from './OnFootCard';
import { DaylightCard } from './DaylightCard';
import { ScanWatchCard } from './ScanWatchCard';
import { DomainTasksCard } from './DomainTasksCard';
import { ArrivalBriefingCard, useArrivalBriefing } from './ArrivalBriefingCard';
import { ApproachTakeover, ApproachPinned, ApproachFinishBanner, useLiveApproach } from './ApproachTakeover';
import {
  computeNeedsContent,
  computeScoreContent,
  computeHaulContent,
  computeBuyHereContent,
  computeStatusContent,
  sendContentToOverlay,
  postCompanionEvent,
  setLastSystem,
  setLastDocked,
  type CompanionContent,
} from '@/services/overlayService';
import { friendlyStarName, colonizationOutlook, type ColonizationRating } from '@/lib/starNaming';
import { type CompanionEvent, eventIcon, eventColor, eventSummary } from '@/lib/companionEvents';

// Colonization-outlook chip colors by rating.
const RATING_STYLE: Record<ColonizationRating, string> = {
  worthwhile: 'bg-green-500/25 text-green-200 border-green-500/40',
  decent: 'bg-sky-500/25 text-sky-200 border-sky-500/40',
  marginal: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  skip: 'bg-slate-600/30 text-slate-300 border-slate-600/50',
  unknown: 'bg-slate-600/20 text-slate-400 border-slate-600/40',
};

/** Surface-mining compass reading, pushed by the server on every Status tick while a target is set. */
interface SurfaceCompass { label: string; distance: number; bearing: number; turn: number | null; arrived?: boolean }

export function CompanionPage() {
  const [compass, setCompass] = useState<SurfaceCompass | null>(null);
  const clearCompass = () => {
    const tk = (() => { try { return sessionStorage.getItem('colony-token'); } catch { return null; } })();
    fetch(tk ? `/api/surface-mining/target?token=${tk}` : '/api/surface-mining/target', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clear: true }),
    }).catch(() => { /* best-effort */ });
    setCompass(null);
  };
  const overlayEnabled = useAppStore((s) => s.settings.overlayEnabled);
  const commanderPosition = useAppStore((s) => s.commanderPosition);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const sessions = useAppStore((s) => s.sessions);
  const projects = useAppStore((s) => s.projects);
  const myFleetCarrier = useAppStore((s) => s.settings.myFleetCarrier);
  const fcModulesCapacity = useAppStore((s) => s.settings.fcModulesCapacity);
  const carrierCargo = useAppStore((s) => s.carrierCargo);

  // Live FC free-space computation: 25,000 − modules − current cargo (from journal)
  const myCargo = myFleetCarrier ? carrierCargo?.[myFleetCarrier] : undefined;
  const currentCargoTons = myCargo?.items.reduce((sum, i) => sum + i.count, 0) ?? 0;
  const fcFreeSpace = FC_MAX_CAPACITY - (fcModulesCapacity || 0) - currentCargoTons;

  const [events, setEvents] = useState<CompanionEvent[]>([]);
  // Fullscreen — same approach as the Radar page: a CSS overlay always works, the
  // Fullscreen API is best-effort on top (hides browser chrome where supported).
  const [fs, setFs] = useState(false);
  const [connected, setConnected] = useState(false);
  // FC strip collapse — remembered per device.
  const [fcCollapsed, setFcCollapsed] = useState(() => {
    try { return localStorage.getItem('companion-fc-collapsed') === '1'; } catch { return false; }
  });
  const [actionResult, setActionResult] = useState<CompanionContent | null>(null);
  const [actionLabel, setActionLabel] = useState('');
  const [lastTarget, setLastTarget] = useState<CompanionEvent | null>(null);
  const [lastDockSummary, setLastDockSummary] = useState<CompanionEvent | null>(null);
  // The arrival briefing (1.64.0): stands from the moment a station is targeted until the ship leaves it.
  const briefing = useArrivalBriefing();
  // The station the briefing last covered: its Welcome banner must not come back once the briefing ends.
  const [briefedMarket, setBriefedMarket] = useState<number | null>(null);
  useEffect(() => {
    if (briefing && briefing.station.marketId != null) setBriefedMarket(briefing.station.marketId);
  }, [briefing]);
  // The approach takeover (1.97.0): a run in progress takes the page until the dock, the touchdown or the run is dropped.
  // "Show companion" looks past it for the rest of that run; the next run takes the page again.
  const approach = useLiveApproach();
  const [peekRun, setPeekRun] = useState<string | null>(null);
  const [dismissedFinish, setDismissedFinish] = useState<string | null>(null);
  const takeover = !!approach.live && peekRun !== approach.live.runId;
  const approachFinish = !approach.live && approach.finish && approach.finish.runId !== dismissedFinish ? approach.finish : null;
  const [threatAlert, setThreatAlert] = useState<CompanionEvent | null>(null);
  const threatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  // Active session info
  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const activeProject = activeSession ? projects.find((p) => p.id === activeSession.projectId) : null;

  // Subscribe to SSE bus events. The bus opens its single EventSource on first
  // subscribe — no checkServerStorage gate, no setTimeout. Same connection used
  // by the store's state-sync listener, so target alerts and project updates
  // either both work or both fail (no asymmetry).
  useEffect(() => {
    const unsubs: Array<() => void> = [];

    // Seed initial connection state from the bus. The store's state listener
    // typically subscribes first (on app load) and triggers ensureOpen, so by
    // the time CompanionPage mounts the SSE may already be open — meaning the
    // '__open' synthetic event has already fired and our handler would miss it,
    // leaving the badge stuck on "Disconnected" forever.
    setConnected(sseBusStatus().connected);
    unsubs.push(sseSubscribe('__open', () => setConnected(true)));
    unsubs.push(sseSubscribe('__error', () => setConnected(false)));

    unsubs.push(sseSubscribe('fsd_jump', (ev) => {
      const e = ev as CompanionEvent;
      if (e.systemAddress && e.system) {
        setLastSystem(e.systemAddress as number, e.system as string);
      }
      // Left the system — dock welcome is now stale, clear banner
      setLastDockSummary(null);
      setEvents((prev) => [e, ...prev].slice(0, 50));
    }));

    unsubs.push(sseSubscribe('commander_position', (ev) => {
      const e = ev as CompanionEvent;
      if (!e.systemName) return;
      useAppStore.getState().setCommanderPosition({
        systemName: e.systemName as string,
        systemAddress: e.systemAddress as number,
        coordinates: e.coordinates as { x: number; y: number; z: number },
        source: (e.source as import('@/store').PositionSource) || 'Server',
        updatedAt: e.updatedAt as string,
      });
      try {
        const tk = (() => { try { return sessionStorage.getItem('colony-token'); } catch { return null; } })();
        fetch(tk ? `/api/log?token=${tk}` : '/api/log', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tag: 'Companion', message: `Received commander_position ${e.systemName} via ${e.source}` }),
        }).catch(() => {});
      } catch { /* ignore */ }
      setEvents((prev) => [e, ...prev].slice(0, 50));
    }));

    unsubs.push(sseSubscribe('docked', (ev) => {
      const e = ev as CompanionEvent;
      if (e.marketId && e.station && e.system) {
        setLastDocked(e.marketId as number, e.station as string, e.system as string);
      }
      setEvents((prev) => [e, ...prev].slice(0, 50));
    }));

    unsubs.push(sseSubscribe('target_selected', (ev) => {
      const e = ev as CompanionEvent;
      setLastTarget(e);
      setEvents((prev) => [e, ...prev].slice(0, 50));
    }));

    unsubs.push(sseSubscribe('nav_route_cleared', (ev) => {
      setLastTarget(null);
      setEvents((prev) => [ev as CompanionEvent, ...prev].slice(0, 50));
    }));

    unsubs.push(sseSubscribe('station_dock_summary', (ev) => {
      const e = ev as CompanionEvent;
      setLastDockSummary(e);
      setEvents((prev) => [e, ...prev].slice(0, 50));
    }));

    // Surface-mining compass: the iPad on the dash shows distance, bearing and turn to the target.
    unsubs.push(sseSubscribe('surface_compass', (ev) => {
      const e = ev as Record<string, unknown>;
      if (e.cleared) { setCompass(null); return; }
      setCompass({ label: String(e.label), distance: Number(e.distance), bearing: Number(e.bearing), turn: e.turn == null ? null : Number(e.turn), arrived: !!e.arrived });
      if (e.arrived) setTimeout(() => setCompass(null), 8000);
    }));
    unsubs.push(sseSubscribe('npc_threat', (ev) => {
      const e = ev as CompanionEvent;
      setThreatAlert(e);
      if (threatTimerRef.current) clearTimeout(threatTimerRef.current);
      threatTimerRef.current = setTimeout(() => setThreatAlert(null), 15000);
      setEvents((prev) => [e, ...prev].slice(0, 50));
    }));

    // Catch-all for other event types we want in the live feed but don't
    // process specially (contribution / fc_jump_scheduled / scan_highlight / etc.)
    const FEED_ONLY_TYPES = ['contribution', 'fc_jump_scheduled', 'fc_jump_cancelled', 'fc_space_update', 'scan_highlight', 'first_footfall', 'fss_complete', 'sc_drop', 'supercruise_exit', 'companion_action', 'carrier_jump', 'carrier_cargo_updated', 'ship_cargo', 'market_snapshot_updated', 'map_worthy', 'sighting_recorded', 'screenshot_saved', 'scan_risk', 'scan_logged'];
    for (const type of FEED_ONLY_TYPES) {
      unsubs.push(sseSubscribe(type, (ev) => {
        setEvents((prev) => [ev as CompanionEvent, ...prev].slice(0, 50));
      }));
    }

    return () => { unsubs.forEach((fn) => fn()); };
  }, []);

  const toggleFs = useCallback(() => {
    setFs((cur) => {
      const next = !cur;
      try {
        if (next) void document.documentElement.requestFullscreen?.();
        else if (document.fullscreenElement) void document.exitFullscreen?.();
      } catch { /* API unavailable — CSS overlay still applies */ }
      return next;
    });
  }, []);
  useEffect(() => {
    const h = () => { if (!document.fullscreenElement) setFs((cur) => (cur ? false : cur)); };
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);

  // Auto-scroll feed
  useEffect(() => {
    if (feedRef.current) feedRef.current.scrollTop = 0;
  }, [events]);

  // Quick action handler
  const handleAction = useCallback((action: string, compute: () => CompanionContent) => {
    const content = compute();
    setActionResult(content);
    setActionLabel(action);

    // Send to in-game overlay
    if (overlayEnabled) {
      sendContentToOverlay(content);
    }

    // Broadcast to other companion clients
    postCompanionEvent({
      type: 'companion_action',
      action,
      lines: content.lines,
    });
  }, [overlayEnabled]);

  // 🚦 Traffic — async: reads centerTraffic from the radar snapshot (EDSM passages +
  // our unique-uploader count for the CURRENT system) and queues it to the overlay.
  const handleTraffic = useCallback(() => {
    const tk = (() => { try { return sessionStorage.getItem('colony-token'); } catch { return null; } })();
    fetch(tk ? `/api/radar/state?token=${tk}` : '/api/radar/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const ct = d?.centerTraffic;
        const lines: { text: string; color: string }[] = [];
        if (!ct || !ct.sys) {
          lines.push({ text: '🚦 Traffic — no position yet', color: '#94a3b8' });
        } else {
          lines.push({ text: `🚦 Traffic — ${ct.sys}`, color: '#e2e8f0' });
          lines.push({
            text: ct.edsm
              ? `EDSM: ~${ct.edsm.day} arrivals today · ${ct.edsm.week} this week`
              : 'EDSM: no traffic data for this system',
            color: '#94a3b8',
          });
          lines.push({ text: `${ct.liveVisitors} unique heard here ≤${ct.windowH} h — that I've heard of`, color: '#94a3b8' });
        }
        const content = { lines };
        setActionResult(content);
        setActionLabel('Traffic');
        if (overlayEnabled) sendContentToOverlay(content);
        postCompanionEvent({ type: 'companion_action', action: 'Traffic', lines: content.lines });
      })
      .catch(() => {
        setActionResult({ lines: [{ text: '🚦 Traffic — server unreachable', color: '#ef4444' }] });
        setActionLabel('Traffic');
      });
  }, [overlayEnabled]);

  // Colonization outlook for the current target — from the system NAME (mass
  // code) + the FSDTarget primary class. Works even for systems not in Spansh.
  const targetOutlook = lastTarget
    ? colonizationOutlook(String(lastTarget.system || ''), lastTarget.starClass ? String(lastTarget.starClass) : null)
    : null;
  // Scan completeness — "in Spansh" can be only a partial scan, so a low score
  // may be hiding gems in the unrecorded bodies. Don't let partial read as "known".
  const tScanned = lastTarget && typeof lastTarget.scannedBodyCount === 'number' ? (lastTarget.scannedBodyCount as number) : null;
  const tTotal = lastTarget && typeof lastTarget.bodyCount === 'number' ? (lastTarget.bodyCount as number) : null;
  const targetPartial = tScanned != null && tTotal != null && tTotal > tScanned;

  return (
    <div className={fs ? 'fixed inset-0 z-50 bg-background overflow-y-auto p-4 flex flex-col' : 'flex flex-col h-full'}>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-2xl font-bold">{'\u{1F4E1}'} Companion</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Remote control + live feed — designed for your second screen
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <button
            onClick={toggleFs}
            className="px-2 py-1 rounded border border-border text-muted-foreground hover:bg-muted/40"
            title={fs ? 'Exit fullscreen' : 'Fullscreen — hides browser chrome where supported'}
          >
            {fs ? '✕ Exit' : '⛶ Fullscreen'}
          </button>
          {/* Status indicators */}
          <span className="flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${connected ? 'bg-green-400' : 'bg-red-400'}`} />
            {connected ? 'Live' : 'Disconnected'}
          </span>
          {overlayEnabled && (
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="w-2 h-2 rounded-full bg-purple-400" />
              Overlay
            </span>
          )}
          {activeProject && (
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse" />
              {activeProject.name}
            </span>
          )}
        </div>
      </div>

      {approach.live && !takeover ? <ApproachPinned live={approach.live} onBack={() => setPeekRun(null)} /> : null}
      {approachFinish ? <ApproachFinishBanner finish={approachFinish} onDismiss={() => setDismissedFinish(approachFinish.runId)} /> : null}

      {/* During the approach takeover only the threat banner and the cargo-scan warning stay above it; the position and
          carrier strips wait. */}
      {!takeover && (<>
      {/* Commander Position — authoritative location + how we determined it */}
      <div className="bg-card border border-border rounded-lg px-4 py-2 mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-lg">{'\u{1F4CD}'}</span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Current System</div>
            <div className="text-base font-bold text-foreground truncate">
              {commanderPosition?.systemName || 'Unknown — no position events seen yet'}
            </div>
          </div>
        </div>
        <div className="text-right text-xs text-muted-foreground shrink-0">
          {commanderPosition?.source ? (
            <div>
              via <span className="text-foreground font-medium">{commanderPosition.source}</span>
            </div>
          ) : null}
          {commanderPosition?.updatedAt ? (
            <div className="opacity-70">
              {new Date(commanderPosition.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
          ) : null}
        </div>
      </div>

      {/* FC Free Space — collapsible; far from the carrier this is one quiet line.
          Collapsed preference is per-device (the iPad can stay minimized for a whole
          tour while the PC browser stays expanded). */}
      {myFleetCarrier && (
        <div className="bg-card border border-border rounded-lg mb-4">
          <button
            onClick={() => {
              setFcCollapsed((c) => {
                try { localStorage.setItem('companion-fc-collapsed', c ? '0' : '1'); } catch { /* private mode */ }
                return !c;
              });
            }}
            className="w-full flex items-center gap-2 px-4 py-2.5 text-left"
          >
            <span>{'\u{1F69A}'}</span>
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{myFleetCarrier}</span>
            <span
              className={`text-sm font-bold tabular-nums ${
                fcFreeSpace < 1000 ? 'text-red-400' : fcFreeSpace < 5000 ? 'text-yellow-400' : 'text-green-400'
              }`}
            >
              {fcFreeSpace.toLocaleString()}t free
            </span>
            <span className="text-muted-foreground/60 text-xs ml-auto">{fcCollapsed ? '▸' : '▾'}</span>
          </button>
          {!fcCollapsed && (
            <div className="px-4 pb-3 flex items-start justify-between">
              <div>
                <div className="text-xs text-muted-foreground font-mono">
                  = 25,000 − {(fcModulesCapacity || 0).toLocaleString()} modules − {currentCargoTons.toLocaleString()} cargo
                </div>
                {!fcModulesCapacity && (
                  <div className="text-[11px] text-yellow-400/80 mt-0.5">
                    Set Modules tonnage in Settings for accurate free space
                  </div>
                )}
              </div>
              <div className="text-right text-xs text-muted-foreground">
                <div>Modules: {(fcModulesCapacity || 0).toLocaleString()}t</div>
                <div>Cargo: {currentCargoTons.toLocaleString()}t</div>
                {myCargo && (() => {
                  const ts = (myCargo as { updatedAt?: string }).updatedAt
                    || (myCargo as { latestTransfer?: string }).latestTransfer
                    || null;
                  const d = ts ? new Date(ts) : null;
                  const label = d && !isNaN(d.getTime())
                    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : '—';
                  return (
                    <div className="text-[10px] opacity-70">
                      as of {label}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}

      </>)}

      {/* NPC Threat Alert — flashing red banner, auto-dismisses after 15s */}
      {threatAlert && (
        <div
          className="bg-red-500/20 border-2 border-red-500 rounded-lg px-4 py-3 mb-4 flex items-start justify-between gap-3 shadow-lg"
          style={{ animation: 'threat-pulse 1s ease-in-out infinite' }}
        >
          <div className="flex items-start gap-3 flex-1 min-w-0">
            <span className="text-2xl">{'\u{1F6A8}'}</span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-red-300 uppercase tracking-widest">
                {String(threatAlert.threatClass || 'threat').toUpperCase()} DETECTED
              </div>
              <div className="text-base font-bold text-red-100 truncate">
                {String(threatAlert.from)}
              </div>
              <div className="text-sm text-red-200 mt-0.5">
                {String(threatAlert.message)}
              </div>
            </div>
          </div>
          <button
            onClick={() => { setThreatAlert(null); if (threatTimerRef.current) clearTimeout(threatTimerRef.current); }}
            className="text-xs text-red-300 hover:text-red-100 shrink-0"
            aria-label="Dismiss"
          >
            {'\u2715'}
          </button>
          <style>{`@keyframes threat-pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.5); } 50% { box-shadow: 0 0 16px 4px rgba(239,68,68,0.8); } }`}</style>
        </div>
      )}

      {/* Cargo scans (1.97.0): scan-risk banner, spicy cargo aboard, recent scans. During the approach takeover the
          warning and the strip stay above it, as the NPC threat banner does; the list of scans waits. */}
      <ScanWatchCard alertsOnly={takeover} />

      {takeover && approach.live ? (
        <ApproachTakeover live={approach.live} onPeek={() => setPeekRun(approach.live ? approach.live.runId : null)} />
      ) : (<>
      {/* Target Alert — persistent banner for the most recent FSDTarget */}
      {lastTarget && (
        <div
          className={`border rounded-lg px-4 py-3 mb-4 ${
            lastTarget.visited && lastTarget.spansh === 'yes'
              ? 'bg-green-500/10 border-green-500/40'
              : (lastTarget.visited || lastTarget.spansh === 'yes')
              ? 'bg-amber-500/10 border-amber-500/40'
              : 'bg-red-500/10 border-red-500/40'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <span className="text-2xl">{'\u{1F3AF}'}</span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Target Alert
                </div>
                <div className="text-lg font-bold text-foreground truncate">
                  {String(lastTarget.system)}
                  {lastTarget.starClass ? (
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      {friendlyStarName(String(lastTarget.starClass))}
                    </span>
                  ) : null}
                </div>
                {targetOutlook && targetOutlook.code ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${RATING_STYLE[targetOutlook.rating]}`}>
                      Mass {targetOutlook.code} {'·'} {targetOutlook.label}
                    </span>
                    {typeof targetOutlook.bodies === 'number' ? (
                      <span className="text-[11px] text-slate-400">
                        ~{targetOutlook.bodies.toFixed(0)} bodies
                        {typeof targetOutlook.goodAtmo === 'number' && targetOutlook.goodAtmo > 0
                          ? `, ~${targetOutlook.goodAtmo.toFixed(2)} interesting atmo`
                          : ''}
                        {targetOutlook.basis === 'code' ? ' (by code)' : ''}
                      </span>
                    ) : null}
                    {typeof targetOutlook.pInteresting === 'number' ? (
                      <span className="text-[11px] text-slate-500">
                        odds: interesting body {targetOutlook.pInteresting.toFixed(0)}%
                        {targetOutlook.pRingedBD ? ` · ringed BD ${targetOutlook.pRingedBD.toFixed(1)}%` : ''}
                        {targetOutlook.pOxygen && targetOutlook.oxygenLift
                          ? ` · O₂ ${targetOutlook.oxygenLift >= 1.5 ? targetOutlook.oxygenLift.toFixed(1) + '× base' : targetOutlook.pOxygen.toFixed(2) + '%'}`
                          : ''}
                      </span>
                    ) : null}
                    {typeof lastTarget.starCount === 'number' && (lastTarget.starCount as number) >= 2 ? (
                      <span className="text-[11px] text-indigo-300">{'★'} {String(lastTarget.starCount)} stars</span>
                    ) : null}
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-3 mt-1 text-sm">
                  <span className={lastTarget.visited ? 'text-green-400' : 'text-slate-400'}>
                    {lastTarget.visited ? '\u2713 Visited' : '\u2717 Never been there'}
                  </span>
                  <span
                    className={
                      lastTarget.spansh === 'yes'
                        ? (targetPartial || (tScanned != null && tTotal == null) ? 'text-amber-400 font-medium' : 'text-green-400')
                        : lastTarget.spansh === 'empty'
                        ? 'text-green-300'
                        : lastTarget.spansh === 'no'
                        ? 'text-red-400'
                        : 'text-slate-400'
                    }
                  >
                    {lastTarget.spansh === 'yes'
                      ? (targetPartial
                          ? `\u26a0 Spansh partial: ${tScanned} of ${tTotal} bodies \u2014 score provisional`
                          : tTotal
                            ? `\u2713 In Spansh (${tTotal} bodies)`
                            : tScanned != null
                              ? `\u26a0 ${tScanned} on file, scan total unknown`
                              : '\u2713 In Spansh')
                      : lastTarget.spansh === 'empty'
                      ? '\u26AC In Spansh, no bodies \u2014 unclassified'
                      : lastTarget.spansh === 'no'
                      ? '\u2717 Not in Spansh'
                      : 'Spansh lookup unavailable'}
                  </span>
                  {lastTarget.wasColonised ? (
                    <span className="text-amber-400">{'\u2605 Colonised'}</span>
                  ) : null}
                  {typeof lastTarget.score === 'number' ? (
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        (lastTarget.score as number) >= 100
                          ? 'bg-amber-500/30 text-amber-200'
                          : (lastTarget.score as number) >= 60
                          ? 'bg-green-500/30 text-green-200'
                          : 'bg-sky-500/30 text-sky-200'
                      }`}
                    >
                      Score: {String(lastTarget.score)}{lastTarget.scoreSource ? ` [${String(lastTarget.scoreSource)}]` : ''}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">unscored</span>
                  )}
                  {typeof lastTarget.remainingJumps === 'number' && (lastTarget.remainingJumps as number) > 0 ? (
                    <span className="text-slate-400 text-xs">
                      {String(lastTarget.remainingJumps)} jumps remaining in route
                    </span>
                  ) : null}
                </div>
                {lastTarget.bodyString ? (
                  <div className="text-xs text-slate-300 mt-1 font-mono truncate">
                    {String(lastTarget.bodyString)}
                  </div>
                ) : null}
              </div>
            </div>
            <button
              onClick={() => setLastTarget(null)}
              className="text-xs text-muted-foreground hover:text-foreground shrink-0"
              aria-label="Dismiss"
            >
              {'\u2715'}
            </button>
          </div>
        </div>
      )}

      {/* Arrival briefing — from the nav lock to the undock. It takes the Welcome banner's place; the banner
          still shows for a dock the briefing does not cover. */}
      {briefing ? (
        <ArrivalBriefingCard briefing={briefing} dockSummary={lastDockSummary} />
      ) : lastDockSummary && lastDockSummary.marketId !== briefedMarket && (() => {
        const ord = (n: number) => {
          if (n >= 11 && n <= 13) return `${n}th`;
          const s = n % 10;
          return s === 1 ? `${n}st` : s === 2 ? `${n}nd` : s === 3 ? `${n}rd` : `${n}th`;
        };
        const milestone = lastDockSummary.milestone as number | null;
        const isMilestone = milestone && milestone >= 10;
        const isFirst = !!lastDockSummary.isFirstVisit;
        const count = lastDockSummary.dockedCount as number;
        const borderCls = isFirst || isMilestone
          ? 'bg-amber-500/10 border-amber-500/40'
          : lastDockSummary.factionChanged
          ? 'bg-red-500/10 border-red-500/40'
          : 'bg-blue-500/10 border-blue-500/40';
        return (
          <div className={`border rounded-lg px-4 py-3 mb-4 ${borderCls}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <span className="text-2xl">{'\u{1F3DB}'}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {isFirst ? 'First Visit' : isMilestone ? `${milestone}-Visit Milestone` : 'Welcome Back'}
                  </div>
                  <div className="text-lg font-bold text-foreground truncate">
                    {String(lastDockSummary.station)}
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      {isFirst ? '\u2014 first visit' : `\u2014 ${ord(count)} visit`}
                    </span>
                    {lastDockSummary.rank && !isFirst ? (
                      <span className={`ml-2 text-xs px-2 py-0.5 rounded-full font-semibold ${
                        (lastDockSummary.rank as number) <= 3
                          ? 'bg-amber-500/30 text-amber-200'
                          : 'bg-slate-500/30 text-slate-300'
                      }`}>
                        {'#'}{String(lastDockSummary.rank)}{' most-visited'}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-sm">
                    {lastDockSummary.currentFaction ? (
                      <span className="text-slate-300">
                        {String(lastDockSummary.currentFaction)}
                      </span>
                    ) : null}
                    {lastDockSummary.currentState && lastDockSummary.currentState !== 'None' ? (
                      <span className="text-slate-400">
                        {String(lastDockSummary.currentState)}
                      </span>
                    ) : null}
                    {lastDockSummary.factionChanged && lastDockSummary.previousFaction ? (
                      <span className="text-red-400">
                        {'\u26A0 Was '}{String(lastDockSummary.previousFaction)}{' last visit'}
                      </span>
                    ) : null}
                    {lastDockSummary.stateChanged && lastDockSummary.previousState ? (
                      <span className="text-amber-300">
                        {'State shifted from '}{String(lastDockSummary.previousState)}
                      </span>
                    ) : null}
                    {lastDockSummary.anniversary === 'year' ? (
                      <span className="text-amber-300">{'\u{1F382} One year anniversary'}</span>
                    ) : lastDockSummary.anniversary === 'month' ? (
                      <span className="text-purple-300">{'\u{1F4C5} Months of loyalty'}</span>
                    ) : null}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setLastDockSummary(null)}
                className="text-xs text-muted-foreground hover:text-foreground shrink-0"
                aria-label="Dismiss"
              >
                {'\u2715'}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Wide screens: two columns — content left, Live Feed pinned right.
          Narrow screens: the feed renders FIRST, directly under the banners, so
          running alerts are never below the fold. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-4 lg:items-start flex-1 min-h-0">
      <aside className="lg:order-2 lg:sticky lg:top-4 mb-4 lg:mb-0 min-w-0">
      {/* Surface-mining compass — big, for the dash */}
      {compass && (
        <div className={`mb-3 rounded-lg border px-4 py-3 ${compass.arrived ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-sky-500/50 bg-sky-500/10'}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs uppercase tracking-widest text-sky-300">{'⤴'} {compass.label}</div>
            <button onClick={clearCompass} className="text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground">clear</button>
          </div>
          {compass.arrived ? (
            <div className="mt-1 text-2xl font-bold text-emerald-300">you&rsquo;re here</div>
          ) : (
            <div className="mt-1 flex flex-wrap items-baseline gap-4 tabular-nums">
              <span className="text-3xl font-bold">{compass.distance < 1000 ? `${Math.round(compass.distance)} m` : `${(compass.distance / 1000).toFixed(1)} km`}</span>
              <span className="text-lg text-muted-foreground">brg {compass.bearing}°</span>
              {compass.turn != null && (
                <span className={`text-2xl font-semibold ${Math.abs(compass.turn) < 5 ? 'text-emerald-400' : 'text-amber-300'}`}>
                  {Math.abs(compass.turn) < 5 ? 'straight on' : `${compass.turn < 0 ? '←' : '→'} ${Math.abs(compass.turn)}°`}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {/* Live Event Feed */}
      <div className="flex-1 min-h-0">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-muted-foreground">Live Feed</h3>
          {events.length > 0 && (
            <button
              onClick={() => setEvents([])}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>

        <div
          ref={feedRef}
          className="bg-card border border-border rounded-lg overflow-y-auto max-h-[40vh] lg:max-h-[calc(100vh-140px)] min-h-[200px]"
        >
          {events.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <div className="text-3xl mb-2">{'\u{1F4E1}'}</div>
              <p className="text-sm">Waiting for events...</p>
              <p className="text-xs mt-1">
                {connected
                  ? 'Connected \u2014 events will appear when the journal watcher detects activity'
                  : 'Connecting to event stream...'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/30">
              {events.map((ev, i) => {
                const summary = eventSummary(ev);
                if (!summary) return null;
                return (
                  <div key={i} className="flex items-start gap-3 px-3 py-2 hover:bg-muted/20">
                    <span className="text-sm shrink-0 mt-0.5">{eventIcon(ev.type)}</span>
                    <div className="flex-1 min-w-0">
                      <span className={`text-sm ${eventColor(ev.type)}`}>{summary}</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground shrink-0 tabular-nums mt-0.5">
                      {new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      </aside>
      <div className="lg:order-1 min-w-0">
      {/* Light or dark — two buttons whenever the game gives a position on a body, and what the marks say */}
      <DaylightCard />

      {/* On foot — what the active target still needs, and the visit in progress */}
      <OnFootCard />

      {/* Exploration checklist — current system, self-checking */}
      <ChecklistCard />

      {/* Chores in a system you own — only shows inside the domain */}
      <DomainTasksCard />

      {/* Record-this-spot — the postcard button */}
      <SightingCard />

      {/* Quick Action Buttons */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <button
          onClick={() => handleAction('Show Needs', computeNeedsContent)}
          className="bg-card border border-purple-500/30 rounded-lg px-4 py-4 text-center hover:bg-purple-500/10 transition-colors"
        >
          <div className="text-2xl mb-1">{'\u{1F4CB}'}</div>
          <div className="text-sm font-medium text-purple-400">Show Needs</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Project progress + buy list</div>
        </button>

        <button
          onClick={() => handleAction('Show Score', computeScoreContent)}
          className="bg-card border border-sky-500/30 rounded-lg px-4 py-4 text-center hover:bg-sky-500/10 transition-colors"
        >
          <div className="text-2xl mb-1">{'\u{1F3AF}'}</div>
          <div className="text-sm font-medium text-sky-400">Show Score</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Current system score</div>
        </button>

        <button
          onClick={() => handleAction('Show Haul', computeHaulContent)}
          className="bg-card border border-cyan-500/30 rounded-lg px-4 py-4 text-center hover:bg-cyan-500/10 transition-colors"
        >
          <div className="text-2xl mb-1">{'\u{1F69A}'}</div>
          <div className="text-sm font-medium text-cyan-400">Show Haul</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Needs + FC load list</div>
        </button>

        <button
          onClick={() => handleAction('Buy Here', computeBuyHereContent)}
          className="bg-card border border-yellow-500/30 rounded-lg px-4 py-4 text-center hover:bg-yellow-500/10 transition-colors"
        >
          <div className="text-2xl mb-1">{'\u{1F6D2}'}</div>
          <div className="text-sm font-medium text-yellow-400">Buy Here</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">What to buy at this station</div>
        </button>

        <button
          onClick={() => handleAction('Show Status', computeStatusContent)}
          className="bg-card border border-green-500/30 rounded-lg px-4 py-4 text-center hover:bg-green-500/10 transition-colors"
        >
          <div className="text-2xl mb-1">{'\u{1F4CA}'}</div>
          <div className="text-sm font-medium text-green-400">Show Status</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Project overview</div>
        </button>

        <button
          onClick={handleTraffic}
          className="bg-card border border-orange-500/30 rounded-lg px-4 py-4 text-center hover:bg-orange-500/10 transition-colors"
        >
          <div className="text-2xl mb-1">{'\u{1F6A6}'}</div>
          <div className="text-sm font-medium text-orange-400">Traffic</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Local traffic to overlay</div>
        </button>
      </div>

      {/* Action Result Panel */}
      {actionResult && (
        <div className="bg-card border border-border rounded-lg p-4 mb-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{actionLabel}</span>
            <button
              onClick={() => setActionResult(null)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              {'\u2715'}
            </button>
          </div>
          <div className="space-y-1.5">
            {actionResult.lines.map((line, i) => (
              <div key={i} className="text-sm font-medium" style={{ color: line.color }}>
                {line.text}
              </div>
            ))}
          </div>
          {overlayEnabled && (
            <p className="text-[10px] text-muted-foreground mt-2">
              {'\u2713'} Sent to in-game overlay
            </p>
          )}
        </div>
      )}

      </div>
      </div>
      </>)}
    </div>
  );
}
