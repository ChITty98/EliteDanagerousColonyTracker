import { createBrowserRouter, Navigate } from 'react-router-dom';
import { Layout } from './Layout';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { ProjectListPage } from '@/features/projects/ProjectListPage';
import { ProjectDetailPage } from '@/features/projects/ProjectDetailPage';
import { ProjectCreatePage } from '@/features/projects/ProjectCreatePage';
import { SystemDetailPage } from '@/features/systems/SystemDetailPage';
import { SourcesPage } from '@/features/sources/SourcesPage';
import { SessionsPage } from '@/features/sessions/SessionsPage';
import { ThreatsPage } from '@/features/threats/ThreatsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { FaqPage } from '@/features/faq/FaqPage';
import { WikiPage } from '@/features/wiki/WikiPage';
import { FleetCarrierPage } from '@/features/carrier/FleetCarrierPage';
import { ScoutingPage } from '@/features/scouting/ScoutingPage';
import { ChainPlannerPage } from '@/features/planner/ChainPlannerPage';
import { JournalStatsPage } from '@/features/journal-stats/JournalStatsPage';
import { CompanionPage } from '@/features/companion/CompanionPage';
import { ArchitectDomainPage } from '@/features/domain/ArchitectDomainPage';
import { InstallationsPage } from '@/features/installations/InstallationsPage';
import { ShipsPage } from '@/features/ships/ShipsPage';
import { FactionsPage } from '@/features/factions/FactionsPage';
import { ColonyMapPage } from '@/features/map/ColonyMapPage';
import { SightsPage } from '@/features/sights/SightsPage';
import { SystemViewPage } from '@/features/system-view/SystemViewPage';
import { WarPeacePage } from '@/features/war-peace/WarPeacePage';
import { MaterialsPage } from '@/features/materials/MaterialsPage';
import { RewardsPage } from '@/features/rewards/RewardsPage';
import { CopilotPage } from '@/features/copilot/CopilotPage';
import { MiningPage } from '@/features/mining/MiningPage';
import { SurfaceMiningPage } from '@/features/surface-mining/SurfaceMiningPage';
import { OnFootPage } from '@/features/onfoot/OnFootPage';
import { ApproachPage } from '@/features/approach/ApproachPage';
import { SellPage } from '@/features/sell/SellPage';
import { CommanderLogPage } from '@/features/log/CommanderLogPage';
import { RadarPage } from '@/features/radar/RadarPage';
import { ScoutMapPage } from '@/features/scouting/ScoutMapPage';
import { ChainWatchPage } from '@/features/chains/ChainWatchPage';
import { LepusRoute } from './LepusMount';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'projects', element: <ProjectListPage /> },
      { path: 'projects/new', element: <ProjectCreatePage /> },
      { path: 'projects/:id', element: <ProjectDetailPage /> },
      { path: 'systems/:systemName', element: <SystemDetailPage /> },
      { path: 'fleet-carrier', element: <FleetCarrierPage /> },
      { path: 'scouting', element: <ScoutingPage /> },
      { path: 'planner', element: <ChainPlannerPage /> },
      { path: 'sources', element: <SourcesPage /> },
      { path: 'sessions', element: <SessionsPage /> },
      { path: 'threats', element: <ThreatsPage /> },
      { path: 'domain', element: <ArchitectDomainPage /> },
      { path: 'installations', element: <InstallationsPage /> },
      { path: 'ships', element: <ShipsPage /> },
      { path: 'factions', element: <FactionsPage /> },
      { path: 'map', element: <ColonyMapPage /> },
      { path: 'system-view', element: <SystemViewPage /> },
      { path: 'sights', element: <SightsPage /> },
      { path: 'second-screen', element: <CompanionPage /> },
      { path: 'copilot', element: <CopilotPage /> },
      { path: 'war-peace', element: <WarPeacePage /> },
      { path: 'materials', element: <MaterialsPage /> },
      { path: 'rewards', element: <RewardsPage /> },
      { path: 'mining', element: <MiningPage /> },
      { path: 'surface-mining', element: <SurfaceMiningPage /> },
      { path: 'on-foot', element: <OnFootPage /> },
      { path: 'approach', element: <ApproachPage /> },
      { path: 'sell', element: <SellPage /> },
      { path: 'log', element: <CommanderLogPage /> },
      { path: 'radar', element: <RadarPage /> },
      { path: 'scout-map', element: <ScoutMapPage /> },
      { path: 'chains', element: <ChainWatchPage /> },
      { path: 'journal-stats', element: <JournalStatsPage /> },
      { path: 'dark-lepus', element: <LepusRoute /> },
      // The page's first address (1.65.0 to 1.66.2) still opens it.
      { path: 'bay-42a', element: <Navigate to="/dark-lepus" replace /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'wiki', element: <WikiPage /> },
      { path: 'faq', element: <FaqPage /> },
    ],
  },
]);
