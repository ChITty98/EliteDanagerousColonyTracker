import { useState, useCallback, useRef, useEffect } from 'react';
import { useAppStore } from '@/store';
import { selectJournalFolder, isFileSystemAccessSupported, getJournalFolderHandle } from '@/services/journalReader';
import { ensureAudio } from '@/services/copilotVoice';
import { CopilotApiPanel } from './CopilotApiPanel';
import {
  ALL_STAR_TYPES,
  ALL_ATMO_TYPES,
  ALL_STATION_TYPES,
  DEFAULT_HIGHLIGHT_STARS,
  DEFAULT_HIGHLIGHT_ATMOS,
  DEFAULT_HIGHLIGHT_STATIONS,
  atmoStyle,
  STAR_SORT_ORDER,
  ATMO_SORT_ORDER,
  STATION_SORT_ORDER,
} from '@/features/domain/domainHelpers';

const STORAGE_KEY = 'ed-colonization-tracker';

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const fleetCarriers = useAppStore((s) => s.fleetCarriers);
  const [journalStatus, setJournalStatus] = useState<string>(
    getJournalFolderHandle() ? 'Journal folder connected \u2713' : 'No folder selected'
  );
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-save the detected carrier Market ID. The app already knows it (fleetCarriers,
  // populated when you dock at your carrier) and only showed it as a hint — write it
  // into settings so the co-pilot / sourcing / chat all see it without making the user
  // hand-copy a number we already have.
  useEffect(() => {
    if (!settings.myFleetCarrier || settings.myFleetCarrierMarketId != null) return;
    const detected = fleetCarriers.find((fc) => fc.callsign === settings.myFleetCarrier);
    if (detected && detected.marketId != null) {
      updateSettings({ myFleetCarrierMarketId: detected.marketId });
    }
  }, [settings.myFleetCarrier, settings.myFleetCarrierMarketId, fleetCarriers, updateSettings]);

  const handleResetData = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    window.location.reload();
  }, []);

  const handleExport = useCallback(async () => {
    // Try server storage first, fall back to localStorage
    let raw: string | null = null;
    try {
      const token = sessionStorage.getItem('colony-token');
      const url = token ? `/api/state?token=${token}` : '/api/state';
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data && Object.keys(data).length > 0) {
          raw = JSON.stringify({ state: data, version: 18 });
        }
      }
    } catch { /* fall through */ }
    if (!raw) raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) { alert('No data to export'); return; }
    const blob = new Blob([raw], { type: 'application/json' });
    const defaultName = `ed-colony-architect-backup-${new Date().toISOString().slice(0, 10)}.json`;

    // Use File System Access API save dialog if available
    if ('showSaveFilePicker' in window) {
      try {
        const handle = await (window as unknown as { showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle> }).showSaveFilePicker({
          suggestedName: defaultName,
          types: [{ description: 'JSON Backup', accept: { 'application/json': ['.json'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return;
      } catch {
        // User cancelled or API unavailable — fall through to download
      }
    }

    // Fallback: trigger browser download
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleImport = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result as string);
        // Basic validation — must have state with projects
        if (!data.state || !Array.isArray(data.state.projects)) {
          setImportStatus('Invalid backup file — missing project data');
          return;
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        setImportStatus('Imported successfully — reloading...');
        setTimeout(() => window.location.reload(), 1000);
      } catch {
        setImportStatus('Failed to parse backup file');
      }
    };
    reader.readAsText(file);
    // Reset the file input so the same file can be re-imported
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const handleSelectFolder = async () => {
    const handle = await selectJournalFolder();
    if (handle) {
      setJournalStatus(`Connected: ${handle.name} \u2713`);
    }
  };

  // Parse squadron callsigns from comma-separated input. Defensive `?? []` —
  // brand-new users whose settings haven't been initialized with this field
  // would otherwise crash here with "Cannot read properties of undefined".
  const squadronCallsignsStr = (settings.squadronCarrierCallsigns ?? []).join(', ');

  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <h2 className="text-2xl font-bold">Settings</h2>
        <span className="text-xs text-muted-foreground bg-muted px-2 py-1 rounded">Auto-saved</span>
      </div>
      <div className="max-w-lg space-y-6">
        {/* Version & updates */}
        <VersionSection />

        {/* Commander */}
        <div>
          <label className="block text-sm text-muted-foreground mb-1">Commander Name</label>
          <input
            value={settings.commanderName}
            onChange={(e) => updateSettings({ commanderName: e.target.value })}
            className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary"
            placeholder="CMDR Name"
          />
        </div>

        {/* Cargo */}
        <div>
          <label className="block text-sm text-muted-foreground mb-1">Ship Cargo Capacity (tons)</label>
          <input
            type="number"
            min="1"
            value={settings.cargoCapacity}
            onChange={(e) => updateSettings({ cargoCapacity: parseInt(e.target.value) || 794, cargoCapacityManual: true })}
            className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary"
          />
          <div className="flex items-center justify-between mt-1">
            <p className="text-xs text-muted-foreground">
              Used to estimate remaining trips.
              {settings.cargoCapacityManual
                ? <span className="text-yellow-400 ml-1">Manual override — journal won't change this</span>
                : <span className="ml-1">Auto-updated from journal Loadout events</span>
              }
            </p>
            {settings.cargoCapacityManual && (
              <button
                onClick={() => updateSettings({ cargoCapacityManual: false })}
                className="text-xs text-sky-400 hover:text-sky-300 transition-colors whitespace-nowrap ml-2"
              >
                Re-enable auto-detect
              </button>
            )}
          </div>
        </div>

        {/* Home System */}
        <div>
          <label className="block text-sm text-muted-foreground mb-1">Home System</label>
          <input
            value={settings.homeSystem}
            onChange={(e) => updateSettings({ homeSystem: e.target.value })}
            className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary"
            placeholder="e.g. Sol, HIP 47126"
          />
        </div>

        {/* Fleet Carrier section */}
        <div className="border-t border-border pt-6">
          <h3 className="text-sm font-semibold text-foreground mb-4">{'\u2693'} Fleet Carrier</h3>

          <div className="space-y-4">
            <div>
              <label className="block text-sm text-muted-foreground mb-1">My Fleet Carrier Callsign</label>
              <input
                value={settings.myFleetCarrier}
                onChange={(e) => updateSettings({ myFleetCarrier: e.target.value.toUpperCase() })}
                className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono"
                placeholder="e.g. K7X-2QT"
                maxLength={7}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Your FC callsign (XXX-XXX format). Used to identify your carrier in journal data.
              </p>
            </div>

            <div>
              <label className="block text-sm text-muted-foreground mb-1">My Fleet Carrier Market ID</label>
              <input
                type="number"
                value={settings.myFleetCarrierMarketId ?? ''}
                onChange={(e) => updateSettings({ myFleetCarrierMarketId: e.target.value ? parseInt(e.target.value) : null })}
                className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono"
                placeholder="Auto-detected from journal"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Optional — auto-detected when you dock at your carrier.
                {settings.myFleetCarrier && fleetCarriers.find((fc) => fc.callsign === settings.myFleetCarrier) && (
                  <span className="text-progress-complete ml-1">
                    {'\u2713'} Detected: {fleetCarriers.find((fc) => fc.callsign === settings.myFleetCarrier)?.marketId}
                  </span>
                )}
              </p>
            </div>

            {/* FC Capacity configuration */}
            {settings.myFleetCarrier && (
              <div className="bg-muted/30 border border-border rounded-lg p-3">
                <label className="block text-sm font-semibold text-foreground mb-2">
                  {'\u{1F69A}'} FC Capacity
                </label>
                <p className="text-xs text-muted-foreground mb-3">
                  Max capacity is fixed at <span className="text-foreground font-mono">25,000t</span>. Free cargo is computed live as <code className="text-foreground">25,000 − Modules − Current Cargo</code>, where current cargo is tracked from your journal.
                </p>
                <div>
                  <label className="block text-[10px] uppercase text-muted-foreground mb-1">Modules (t)</label>
                  <input
                    type="number"
                    value={settings.fcModulesCapacity}
                    onChange={(e) => updateSettings({ fcModulesCapacity: e.target.value ? parseInt(e.target.value) : 0 })}
                    className="w-full bg-muted border border-border rounded px-2 py-1 text-sm text-foreground font-mono"
                    placeholder="0"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground mt-2">
                  Modules (t) = total tons used by installed services. You can read this off Carrier Management → Cargo tab.
                </p>
              </div>
            )}

            <div>
              <label className="block text-sm text-muted-foreground mb-1">Squadron Carrier Callsigns</label>
              <input
                value={squadronCallsignsStr}
                onChange={(e) => {
                  const callsigns = e.target.value
                    .split(',')
                    .map((s) => s.trim().toUpperCase())
                    .filter((s) => s.length > 0);
                  updateSettings({ squadronCarrierCallsigns: callsigns });
                }}
                className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono"
                placeholder="e.g. A1B-C2D, X3Y-Z4W"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Comma-separated callsigns. Squadron carriers will be labeled differently from unknown FCs.
              </p>
            </div>
          </div>
        </div>

        {/* Domain Highlights */}
        <DomainHighlightsSection settings={settings} updateSettings={updateSettings} />

        {/* Overlay */}
        <OverlaySection settings={settings} updateSettings={updateSettings} />

        {/* Journal Folder */}
        {isFileSystemAccessSupported() && (
          <div className="border-t border-border pt-6">
            <label className="block text-sm text-muted-foreground mb-1">ED Journal Folder</label>
            <div className="flex gap-3 items-center">
              <button
                onClick={handleSelectFolder}
                className="px-4 py-2 bg-secondary/20 text-secondary rounded-lg text-sm hover:bg-secondary/30 transition-colors"
              >
                Select Folder
              </button>
              <span className="text-sm text-muted-foreground">{journalStatus}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Usually at: C:\Users\YourName\Saved Games\Frontier Developments\Elite Dangerous
            </p>
          </div>
        )}

        {/* Data Backup */}
        <div className="border-t border-border pt-6">
          <h3 className="text-sm font-semibold text-foreground mb-2">{'\uD83D\uDCBE'} Data Backup</h3>
          <p className="text-xs text-muted-foreground mb-3">
            Export your data as a JSON file for safekeeping, or import a previous backup.
            This includes all projects, colonized systems, installations, and settings.
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={handleExport}
              className="px-4 py-2 bg-secondary/20 text-secondary rounded-lg text-sm hover:bg-secondary/30 transition-colors"
            >
              Export Backup
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 bg-muted text-muted-foreground rounded-lg text-sm hover:bg-muted/80 transition-colors"
            >
              Import Backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImport}
              className="hidden"
            />
          </div>
          {importStatus && (
            <p className={`text-xs mt-2 ${importStatus.includes('success') ? 'text-progress-complete' : 'text-red-400'}`}>
              {importStatus}
            </p>
          )}
        </div>

        {/* Danger Zone */}
        <div className="border-t border-red-500/30 pt-6">
          <h3 className="text-sm font-semibold text-red-400 mb-2">{'\u26A0'} Danger Zone</h3>
          <p className="text-xs text-muted-foreground mb-3">
            Permanently delete all stored data including projects, settings, sessions, and custom sources.
            Journal files on disk are not affected.
          </p>
          {!showResetConfirm ? (
            <button
              onClick={() => setShowResetConfirm(true)}
              className="px-4 py-2 bg-red-500/15 text-red-400 border border-red-500/30 rounded-lg text-sm hover:bg-red-500/25 transition-colors"
            >
              Reset All Data
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <button
                onClick={handleResetData}
                className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors"
              >
                Yes, delete everything
              </button>
              <button
                onClick={() => setShowResetConfirm(false)}
                className="px-4 py-2 bg-muted text-muted-foreground rounded-lg text-sm hover:bg-muted/80 transition-colors"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// --- Version & update section ---

function VersionSection() {
  const [info, setInfo] = useState<{
    current: string | null; latest: string | null; updateAvailable: boolean;
    releaseUrl: string | null; lastChecked: string | null; lastError: string | null;
  } | null>(null);
  const [checking, setChecking] = useState(false);

  const url = useCallback((p: string) => {
    let t: string | null = null;
    try { t = sessionStorage.getItem('colony-token'); } catch { /* no storage */ }
    return t ? `${p}${p.includes('?') ? '&' : '?'}token=${t}` : p;
  }, []);

  const load = useCallback(() => {
    fetch(url('/api/version')).then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => {});
  }, [url]);

  useEffect(load, [load]);

  const checkNow = () => {
    setChecking(true);
    fetch(url('/api/update/check'), { method: 'POST' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setInfo(d); })
      .catch(() => {})
      .finally(() => setChecking(false));
  };

  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">Version</span>
        <span className="font-mono text-sm font-semibold">v{__APP_VERSION__}</span>
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs">
        {info?.updateAvailable ? (
          <span className="text-amber-300">
            {'⬆'} {info.latest} available
            {info.releaseUrl && (
              <> {'—'} <a className="underline" href={info.releaseUrl} target="_blank" rel="noreferrer">what&apos;s new</a></>
            )}
          </span>
        ) : (
          <span className="text-muted-foreground">
            {info?.lastError ? `Update check failed: ${info.lastError}` : 'Up to date'}
          </span>
        )}
        <button
          onClick={checkNow}
          disabled={checking}
          className="ml-auto rounded border border-border px-2 py-0.5 hover:bg-muted disabled:opacity-50"
        >
          {checking ? 'Checking…' : 'Check now'}
        </button>
      </div>
      {info?.lastChecked && (
        <div className="mt-1 text-[11px] text-muted-foreground/70">
          Last checked {new Date(info.lastChecked).toLocaleString()}
        </div>
      )}
      {info?.updateAvailable && (
        <div className="mt-1 text-[11px] text-muted-foreground/70">
          Use the banner at the top of the page to download it.
        </div>
      )}
    </div>
  );
}

// --- Domain Highlights configuration section ---

import type { AppSettings } from '@/store/types';

function HighlightChip({ label, active, icon, colorClass, onToggle }: {
  label: string; active: boolean; icon?: string; colorClass?: string; onToggle: () => void;
}) {
  return (
    <button
      onClick={onToggle}
      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs border transition-colors ${
        active
          ? `${colorClass || 'text-yellow-400'} border-current bg-current/10`
          : 'text-muted-foreground/50 border-border/50 bg-transparent hover:border-border'
      }`}
    >
      {icon && <span>{icon}</span>}
      {label}
    </button>
  );
}

function DomainHighlightsSection({
  settings,
  updateSettings,
}: {
  settings: AppSettings;
  updateSettings: (updates: Partial<AppSettings>) => void;
}) {
  const hlStars = settings.domainHighlightStars ?? DEFAULT_HIGHLIGHT_STARS;
  const hlAtmos = settings.domainHighlightAtmos ?? DEFAULT_HIGHLIGHT_ATMOS;
  const hlStations = settings.domainHighlightStations ?? DEFAULT_HIGHLIGHT_STATIONS;

  const toggleStar = (type: string) => {
    const set = new Set(hlStars);
    set.has(type) ? set.delete(type) : set.add(type);
    updateSettings({ domainHighlightStars: [...set] });
  };
  const toggleAtmo = (type: string) => {
    const set = new Set(hlAtmos);
    set.has(type) ? set.delete(type) : set.add(type);
    updateSettings({ domainHighlightAtmos: [...set] });
  };
  const toggleStation = (type: string) => {
    const set = new Set(hlStations);
    set.has(type) ? set.delete(type) : set.add(type);
    updateSettings({ domainHighlightStations: [...set] });
  };

  const resetAll = () => {
    updateSettings({
      domainHighlightStars: [...DEFAULT_HIGHLIGHT_STARS],
      domainHighlightAtmos: [...DEFAULT_HIGHLIGHT_ATMOS],
      domainHighlightStations: [...DEFAULT_HIGHLIGHT_STATIONS],
    });
  };

  // Sort types by their defined order
  const sortedStarTypes = [...ALL_STAR_TYPES].sort((a, b) => (STAR_SORT_ORDER[a] ?? 99) - (STAR_SORT_ORDER[b] ?? 99));
  const sortedAtmoTypes = [...ALL_ATMO_TYPES].sort((a, b) => (ATMO_SORT_ORDER[a] ?? 99) - (ATMO_SORT_ORDER[b] ?? 99));
  const sortedStationTypes = [...ALL_STATION_TYPES].sort((a, b) => (STATION_SORT_ORDER[a] ?? 99) - (STATION_SORT_ORDER[b] ?? 99));

  return (
    <div className="border-t border-border pt-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-foreground">{'\u{1F3DB}\u{FE0F}'} Domain Highlights</h3>
        <button
          onClick={resetAll}
          className="text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          Reset to defaults
        </button>
      </div>
      <p className="text-xs text-muted-foreground mb-4">
        Choose which types appear as highlights on the Architect's Domain page. Toggled types get showcased at the top.
      </p>

      {/* Stars */}
      <div className="mb-4">
        <div className="text-xs font-medium text-muted-foreground mb-2">{'\u2B50'} Star Types</div>
        <div className="flex flex-wrap gap-1.5">
          {sortedStarTypes.map((type) => (
            <HighlightChip
              key={type}
              label={type}
              active={hlStars.includes(type)}
              colorClass="text-purple-400"
              onToggle={() => toggleStar(type)}
            />
          ))}
        </div>
      </div>

      {/* Atmospheres */}
      <div className="mb-4">
        <div className="text-xs font-medium text-muted-foreground mb-2">{'\u{1F30D}'} Landable Atmosphere Types</div>
        <div className="flex flex-wrap gap-1.5">
          {sortedAtmoTypes.map((type) => {
            const style = atmoStyle(type);
            return (
              <HighlightChip
                key={type}
                label={type}
                active={hlAtmos.includes(type)}
                icon={style.icon}
                colorClass={style.color}
                onToggle={() => toggleAtmo(type)}
              />
            );
          })}
        </div>
      </div>

      {/* Stations */}
      <div>
        <div className="text-xs font-medium text-muted-foreground mb-2">{'\u{1F6F0}\u{FE0F}'} Station & Installation Types</div>
        <div className="flex flex-wrap gap-1.5">
          {sortedStationTypes.map((type) => (
            <HighlightChip
              key={type}
              label={type}
              active={hlStations.includes(type)}
              colorClass="text-orange-400"
              onToggle={() => toggleStation(type)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// --- Overlay connection & test section ---

function OverlaySection({
  settings,
  updateSettings,
}: {
  settings: AppSettings;
  updateSettings: (updates: Partial<AppSettings>) => void;
}) {
  const [overlayStatus, setOverlayStatus] = useState<'unknown' | 'connected' | 'disconnected'>('unknown');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  // Poll overlay connection status every 5s while enabled
  useEffect(() => {
    if (settings.overlayEnabled === false) {
      setOverlayStatus('unknown');
      return;
    }

    let cancelled = false;

    const check = async () => {
      try {
        const res = await fetch('/overlay/status');
        const data = await res.json();
        if (!cancelled) setOverlayStatus(data.connected ? 'connected' : 'disconnected');
      } catch {
        if (!cancelled) setOverlayStatus('disconnected');
      }
    };

    check();
    const interval = setInterval(check, 5000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [settings.overlayEnabled]);

  const handleTest = useCallback(async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/overlay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'overlay-test',
          text: 'Colony Architect overlay is working!',
          color: '#00ff88',
          x: 40,
          y: 40,
          ttl: 8,
          type: 'message',
        }),
      });
      const data = await res.json();
      if (data.connected) {
        setTestResult('Message sent to overlay');
      } else {
        setTestResult('Server reached but overlay not connected — is EDMCModernOverlay running?');
      }
    } catch {
      setTestResult('Could not reach server — is the app running via the exe/bat launcher?');
    } finally {
      setTesting(false);
    }
  }, []);

  // On-foot health warnings (1.86.0): the medkit key is typed here, and a button shows the three warnings in the game.
  const [medkitKey, setMedkitKey] = useState(settings.medkitKey ?? 'H');
  useEffect(() => { setMedkitKey(settings.medkitKey ?? 'H'); }, [settings.medkitKey]);
  const saveMedkitKey = useCallback(() => {
    const key = medkitKey.trim().toUpperCase().slice(0, 12) || 'H';
    setMedkitKey(key);
    if (key !== (settings.medkitKey ?? 'H')) updateSettings({ medkitKey: key });
  }, [medkitKey, settings.medkitKey, updateSettings]);
  const [healthTesting, setHealthTesting] = useState(false);
  const [healthResult, setHealthResult] = useState<string | null>(null);
  const handleHealthTest = useCallback(async () => {
    setHealthTesting(true);
    setHealthResult(null);
    try {
      const res = await fetch('/overlay/foot-health-test', { method: 'POST' });
      const data = await res.json();
      setHealthResult(data.connected
        ? `Showing the three warnings in the game, one after another, for ${data.seconds} seconds.`
        : 'Server reached but overlay not connected \u2014 is EDMCModernOverlay running?');
    } catch {
      setHealthResult('Could not reach server \u2014 is the app running via the exe/bat launcher?');
    } finally {
      setHealthTesting(false);
    }
  }, []);

  const statusIcon =
    overlayStatus === 'connected' ? '\u2705' :
    overlayStatus === 'disconnected' ? '\u{1F534}' :
    '\u26AA';

  const statusText =
    overlayStatus === 'connected' ? 'Connected to EDMCModernOverlay' :
    overlayStatus === 'disconnected' ? 'Not connected' :
    'Status unknown';

  return (
    <div className="border-t border-border pt-6">
      {/* Proximity radar — the one feed that costs real bandwidth. Default on; a flip reaches the
          exe within a minute (it re-reads the setting) and stops the EDDN socket and chain watch. */}
      <h3 className="text-sm font-semibold text-foreground mb-4">{'\u{1F4E1}'} Proximity Radar</h3>
      <div className="space-y-2 mb-8">
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.radarEnabled !== false}
            onChange={(e) => updateSettings({ radarEnabled: e.target.checked })}
            className="w-4 h-4 accent-primary"
          />
          <span className="text-sm text-foreground">Proximity radar and chain watch (EDDN live feed)</span>
        </label>
        <p className="text-xs text-muted-foreground ml-7">
          Subscribes to the EDDN firehose the whole time the exe runs — about 1.8 GB a day inbound, whether or not the Radar page is open. Turn it off on a metered connection; the exe notices within a minute, and everything else keeps working. The log reports the hourly volume while it is on.
        </p>
      </div>

      <h3 className="text-sm font-semibold text-foreground mb-4">{'\u{1F3AE}'} In-Game Overlay</h3>

      <div className="space-y-4">
        {/* Enable toggle */}
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.overlayEnabled !== false}
            onChange={(e) => updateSettings({ overlayEnabled: e.target.checked })}
            className="w-4 h-4 accent-primary"
          />
          <span className="text-sm text-foreground">Enable overlay notifications</span>
        </label>

        {/* Worth-mapping callouts — credits, not colony value */}
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.overlayMapAlerts !== false}
            onChange={(e) => updateSettings({ overlayMapAlerts: e.target.checked })}
            className="w-4 h-4 accent-primary"
          />
          <span className="text-sm text-foreground">
            {'\u{1F6F0}\u{FE0F}'} &ldquo;Map this&rdquo; callouts on scan
            <span className="block text-xs text-muted-foreground">
              Earth-like / water / ammonia worlds and terraformable bodies — worth the probes for credits.
              Fires on ~6% of scans. Also appears in the 2nd Screen feed.
            </span>
          </span>
        </label>

        {/* On-foot health warnings (1.86.0): large, mid-screen, before health is critical. The medkit key is typed
            here; the game's bindings are never read. */}
        <div>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.footHealthWarnings !== false}
              onChange={(e) => updateSettings({ footHealthWarnings: e.target.checked })}
              className="w-4 h-4 accent-primary"
            />
            <span className="text-sm text-foreground">
              On-foot health warnings
              <span className="block text-xs text-muted-foreground">
                Large and mid-screen while you are on foot outside the social areas: amber at the first loss of health,
                red at 60% or less, and a red block at 35% or less that stays until you heal. Each says to hit your
                medkit key when you hold a medkit, or that you hold none.
              </span>
            </span>
          </label>
          <div className="ml-7 mt-2 flex flex-wrap items-center gap-2">
            <label htmlFor="medkit-key" className="text-xs text-muted-foreground">Medkit key</label>
            <input
              id="medkit-key"
              value={medkitKey}
              maxLength={12}
              onChange={(e) => setMedkitKey(e.target.value)}
              onBlur={saveMedkitKey}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              className="w-24 bg-muted border border-border rounded px-2 py-1 text-sm text-foreground"
            />
            <button
              onClick={handleHealthTest}
              disabled={healthTesting || settings.overlayEnabled === false}
              className="px-3 py-1 bg-secondary/20 text-secondary rounded text-xs hover:bg-secondary/30 transition-colors disabled:opacity-50"
            >
              {healthTesting ? 'Sending...' : 'Test health warnings'}
            </button>
          </div>
          <p className="ml-7 mt-1 text-xs text-muted-foreground">
            Type the key you use a medkit with: it is shown in the warning, and your bindings are never read. The three
            levels are first settings, to be tuned from a real fight.
          </p>
          {healthResult && (
            <p className={`ml-7 mt-1 text-xs ${healthResult.startsWith('Showing') ? 'text-green-400' : 'text-yellow-400'}`}>{healthResult}</p>
          )}
        </div>

        {/* Target pop-up toggle — global corner card on any tab */}
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.targetPopupEnabled !== false}
            onChange={(e) => updateSettings({ targetPopupEnabled: e.target.checked })}
            className="w-4 h-4 accent-primary"
          />
          <span className="text-sm text-foreground">Event pop-ups (target, first-footfall, jump score, threats, dock milestones)</span>
        </label>

        {/* Co-pilot pop-up — portrait + line anywhere in the app, since the Cockpit page
            usually isn't the one on screen while flying/mining */}
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.copilotPopupEnabled !== false}
            onChange={(e) => updateSettings({ copilotPopupEnabled: e.target.checked })}
            className="w-4 h-4 accent-primary"
          />
          <span className="text-sm text-foreground">Co-pilot pop-up (portrait + line on any tab when they speak)</span>
        </label>

        {/* Live generation on/off. ON by default. Off runs the co-pilot from the canned +
            promoted pools alone — instant and free. It is also the way back when the `claude`
            CLI wedges: a blocked credential read makes it HANG rather than fail, so every beat
            sits out the 60-second timeout and the co-pilot reads as dead. */}
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.copilotLiveEnabled !== false}
            onChange={(e) => updateSettings({ copilotLiveEnabled: e.target.checked })}
            className="w-4 h-4 accent-primary"
          />
          <span className="text-sm text-foreground">
            Co-pilot live generation (uses the local <code className="text-xs">claude</code> CLI)
            <span className="text-muted-foreground"> — off = canned lines only, instant and free</span>
          </span>
        </label>

        {/* Which engine writes the live lines (1.61.0): the local `claude` CLI on the Max login, or the
            Anthropic API on the commander's own credits. The key is a FILE beside the exe — never typed
            here and never stored in the synced state; the panel only shows whether the server found it. */}
        <CopilotApiPanel settings={settings} updateSettings={updateSettings} />

        {/* Spoken lines. Off by default. ensureAudio() rides THIS click because it is a real
            user gesture — browsers refuse to start an AudioContext without one, and if the
            commander only ever enables voice from here the Cockpit toggle may never be pressed. */}
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.copilotVoiceEnabled === true}
            onChange={(e) => { ensureAudio(); updateSettings({ copilotVoiceEnabled: e.target.checked }); }}
            className="w-4 h-4 accent-primary"
          />
          <span className="text-sm text-foreground">
            Co-pilot voice (speak lines aloud)
            <span className="text-muted-foreground"> — Windows only; silent on other machines</span>
          </span>
        </label>

        {/* Connection status */}
        {settings.overlayEnabled !== false && (
          <div className="bg-muted/50 border border-border rounded-lg p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm">{statusIcon}</span>
                <span className={`text-sm ${
                  overlayStatus === 'connected' ? 'text-green-400' :
                  overlayStatus === 'disconnected' ? 'text-red-400' :
                  'text-muted-foreground'
                }`}>
                  {statusText}
                </span>
              </div>
              <button
                onClick={handleTest}
                disabled={testing}
                className="px-3 py-1 bg-secondary/20 text-secondary rounded text-xs hover:bg-secondary/30 transition-colors disabled:opacity-50"
              >
                {testing ? 'Sending...' : 'Test Overlay'}
              </button>
            </div>
            {testResult && (
              <p className={`text-xs mt-2 ${testResult.includes('working') || testResult.includes('sent') ? 'text-green-400' : 'text-yellow-400'}`}>
                {testResult}
              </p>
            )}
          </div>
        )}

        {/* What overlay shows */}
        <div className="text-xs text-muted-foreground space-y-1">
          <p className="font-medium text-foreground text-sm mb-1">Overlay shows:</p>
          <p>{'\u2022'} Scouting scores when jumping to scored/new systems</p>
          <p>{'\u2022'} Needed commodities when docking at stations (active session)</p>
          <p>{'\u2022'} Fleet carrier load list when docking at your FC</p>
          <p>{'\u2022'} Image reminders for installations missing screenshots</p>
          <p>{'\u2022'} Welcome-back message when entering home system</p>
          <p>{'\u2022'} Health warnings on foot, before you are critical</p>
        </div>

        {/* Setup instructions */}
        {settings.overlayEnabled !== false && overlayStatus === 'disconnected' && (
          <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-3">
            <p className="text-xs font-medium text-yellow-400 mb-1">Setup required:</p>
            <ol className="text-xs text-muted-foreground space-y-1 list-decimal list-inside">
              <li>Install <span className="text-foreground">EDMCModernOverlay</span> from GitHub</li>
              <li>Launch it — it listens on TCP port 5010</li>
              <li>Launch Elite Dangerous — overlay attaches to the game window</li>
              <li>This app auto-connects to the overlay when detected</li>
            </ol>
            <p className="text-xs text-muted-foreground mt-2">
              The overlay runs independently — this app sends messages to it. An active journal watcher session is required for triggers.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
