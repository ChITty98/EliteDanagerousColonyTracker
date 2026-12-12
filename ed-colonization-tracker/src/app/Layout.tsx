import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { useAppStore } from '@/store';
import { startJournalWatcher, isWatcherRunning } from '@/services/journalWatcher';
import { getJournalFolderHandle } from '@/services/journalReader';
import { TargetPopup } from '@/components/TargetPopup';
import { MiningTicker } from '@/components/MiningTicker';
import { CatchCard } from '@/components/CatchCard';
import { CopilotPopup } from '@/components/CopilotPopup';
import { LepusPopupMount } from './LepusMount';
import { UpdateBanner } from '@/features/update/UpdateBanner';

const navItems = [
  { to: '/', label: 'Dashboard', icon: '\u25C6' },
  { to: '/domain', label: "Architect's Domain", icon: '\u{1F3DB}\u{FE0F}' },
  { to: '/installations', label: 'Installations', icon: '\u{1F3ED}' },
  { to: '/factions', label: 'Factions', icon: '\u2691' },
  { to: '/ships', label: 'Ship Stable', icon: '\u{1F680}' },
  { to: '/map', label: 'Map', icon: '\u{1F30C}' },
  { to: '/system-view', label: 'System View', icon: '\u{2604}\u{FE0F}' },
  { to: '/sights', label: 'Sights', icon: '\u{1F4F8}' },
  { to: '/log', label: "Commander's Log", icon: '\u{1F4D6}' },
  { to: '/projects', label: 'Projects', icon: '\u25A3' },
  { to: '/fleet-carrier', label: 'Fleet Carrier', icon: '\u2693' },
  { to: '/scouting', label: 'Expansion', icon: '\u{1F52D}' },
  { to: '/radar', label: 'Radar', icon: '\u{1F6F0}\u{FE0F}' },
  { to: '/chains', label: 'Chain Watch', icon: '⛓️' },
  { to: '/planner', label: 'Planner', icon: '\u{1F5FA}\u{FE0F}' },
  { to: '/sources', label: 'Sources', icon: '\u2605' },
  { to: '/sell', label: 'Sell Cargo', icon: '\u{1F4B0}' },
  { to: '/threats', label: 'Threats', icon: '\u{1F6E1}\u{FE0F}' },
  { to: '/sessions', label: 'Hauling', icon: '\u25F7' },
  { to: '/second-screen', label: '2nd Screen', icon: '\u{1F4E1}' },
  { to: '/copilot', label: 'Co-pilot', icon: '\u{1F680}' },
  { to: '/war-peace', label: 'War & Peace', icon: '⚔\u{FE0F}' },
  { to: '/materials', label: 'Materials', icon: '\u{1F6E0}\u{FE0F}' },
  { to: '/rewards', label: 'Reward Info', icon: '\u{1F381}' },
  // Two separate activities, not two tabs: ring mining is rock-centric (prospect, judge, shoot),
  // surface mining is place-centric (a fixed deposit at a lat/lon, worked by rigs). The /mining
  // route keeps its path so existing links still resolve; only the label narrowed.
  { to: '/mining', label: 'Asteroid Mining', icon: '\u{26CF}\u{FE0F}' },
  { to: '/surface-mining', label: 'Surface Mining', icon: '\u{1F69C}' },
  { to: '/on-foot', label: 'On Foot', icon: '\u{1F97E}' },
  { to: '/approach', label: 'Approach', icon: '\u{1F6EC}' },
  { to: '/dark-lepus', label: 'Dark Lepus', icon: '\u{1F407}' },
  { to: '/journal-stats', label: 'Journal Stats', icon: '\u{1F4D6}' },
  { to: '/settings', label: 'Settings', icon: '\u2699' },
  { to: '/wiki', label: 'Wiki', icon: '\u{1F4DA}' },
  { to: '/faq', label: 'FAQ & Help', icon: '\u2753' },
];

// Note: Systems are accessed via /systems/:systemName from the Dashboard
// No top-level nav link needed since they're contextual per-system pages

export function Layout() {
  const activeSessionId = useAppStore((s) => s.activeSessionId);

  // Auto-start journal watcher on app load if journal folder is available
  useEffect(() => {
    if (!isWatcherRunning() && getJournalFolderHandle()) {
      startJournalWatcher();
    }
  }, []);
  const location = useLocation();
  // Full-width pages that shouldn't be constrained by max-w
  const fullWidthPages = ['/map', '/domain'];
  const isFullWidth = fullWidthPages.some((p) => location.pathname === p);
  const hideNav = location.pathname === '/system-view';
  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Sidebar — hidden on system view page */}
      <nav className={`w-56 shrink-0 border-r border-border bg-card flex flex-col h-screen sticky top-0 ${hideNav ? 'hidden' : ''}`}>
        <div className="p-4 border-b border-border">
          <h1 className="text-lg font-bold text-primary tracking-wide">
            ED Colony Architect
          </h1>
          <p className="text-xs text-muted-foreground mt-1">Colonization Progress</p>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto py-2">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                  isActive
                    ? 'bg-primary/10 text-primary border-r-2 border-primary'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                }`
              }
            >
              <span className="text-base">{item.icon}</span>
              {item.label}
              {activeSessionId && item.to === '/sessions' && (
                <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse ml-auto" />
              )}
            </NavLink>
          ))}
        </div>
        <div className="px-4 py-3 border-t border-border flex items-baseline justify-between">
          <span className="text-xs text-muted-foreground">Version</span>
          <span className="text-sm font-mono font-semibold text-foreground">v{__APP_VERSION__}</span>
        </div>
      </nav>

      {/* Main content */}
      <main className="flex-1 overflow-auto">
        {/* Update notice — hidden unless a newer release is published */}
        {!hideNav && <UpdateBanner />}
        <div className={`${isFullWidth || hideNav ? '' : 'max-w-7xl'} mx-auto ${hideNav ? 'p-0' : 'p-6'}`}>
          <Outlet />
        </div>
      </main>

      {/* Global target info pop-up — bottom-right corner card on every page */}
      <TargetPopup />
      <MiningTicker />
      <CatchCard />
      <CopilotPopup />
      <LepusPopupMount />
    </div>
  );
}
