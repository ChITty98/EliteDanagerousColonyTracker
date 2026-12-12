import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { LepusPage } from '@/features/lepus/LepusPage';
import { LepusPopup } from '@/features/lepus/LepusPopup';
import type { TabId } from '@/features/lepus/types';
import { lepusHost } from './lepusHost';

/**
 * The app's side of the Dark Lepus page and its pop-up (1.71.0). The add-on game's own folders know nothing of this
 * app's router: these two wrappers are where the address bar and the page meet.
 */
const TABS: TabId[] = ['board', 'agents', 'hangar', 'bay', 'ledger', 'journal'];

/**
 * The page, on the tab the address asks for (`/dark-lepus?tab=agents&agent=a3`), which is how the pop-up opens one,
 * and on one agent when it is about them.
 */
export function LepusRoute() {
  const [params] = useSearchParams();
  const tab = params.get('tab') as TabId | null;
  const agent = params.get('agent');
  return <LepusPage host={lepusHost} tab={tab && TABS.includes(tab) ? tab : null} agent={agent && /^[a-z0-9]{1,12}$/i.test(agent) ? agent : null} />;
}

/** What needs the commander, popped up over whatever page is open. The Dark Lepus page shows the same list itself. */
export function LepusPopupMount() {
  const location = useLocation();
  const navigate = useNavigate();
  return <LepusPopup host={lepusHost} hidden={location.pathname === '/dark-lepus'} open={(tab, agentId) => navigate(`/dark-lepus?tab=${tab}${agentId ? `&agent=${encodeURIComponent(agentId)}` : ''}`)} />;
}
