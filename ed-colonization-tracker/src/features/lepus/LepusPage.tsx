import { useEffect, useState } from 'react';
import type { LepusHost, LepusView, TabId } from './types';
import { useLepus, type Want } from './useLepus';
import { BoardTab } from './BoardTab';
import { AgentsTab } from './AgentsTab';
import { HangarTab } from './HangarTab';
import { BayPanelTab } from './BayPanelTab';
import { LedgerTab } from './LedgerTab';
import { JournalTab } from './JournalTab';
import { SimStrip } from './SimPanel';
import { StartCard } from './StartCard';
import { NeedsCard } from './Needs';
import { ReckoningCard } from './Reckoning';
import { HostContext } from './host';
import { CalendarContext, calendarFrom } from './calendar';
import { CoinGlyph, More, Pill, num } from './ui';

const TABS: { id: TabId; label: string }[] = [
  { id: 'board', label: 'Board' },
  { id: 'agents', label: 'Agents' },
  { id: 'hangar', label: 'Hangar' },
  { id: 'bay', label: 'Bay 42a' },
  { id: 'ledger', label: 'Ledger' },
  { id: 'journal', label: 'Journal' },
];
const RUNS: { id: 'real' | 'sim'; label: string; title: string }[] = [
  { id: 'real', label: 'Your run', title: "Played from your own game: the game's journal moves it" },
  { id: 'sim', label: 'Simulation', title: 'Played from its own controls, on a save of its own' },
];

/** What on each tab is waiting for the commander: a count beside its name, and why. */
function waiting(v: LepusView): Record<TabId, { n: number; why: string }> {
  const back = v.missions.filter((m) => m.status === 'back').length;
  const people = v.agents.filter((a) => a.status === 'held' || a.status === 'veteran' || a.notice).length;
  const ships = v.ships.filter((x) => x.band === 'damaged' || x.band === 'failing').length;
  const exposed = v.bay && !v.bay.closed && (v.bay.exposure.band === 'critical' || v.bay.exposure.band === 'high') ? 1 : 0;
  // Orion at the door, or through it (1.85.0): the Bay 42a tab is where a false trail is laid.
  const orion = v.bay && v.hunt && (v.hunt.stage === 'door' || v.hunt.stage === 'here') ? 1 : 0;
  const work = v.real ? (v.real.errand ? 1 : 0) + (v.real.contact ? 1 : 0) : 0;
  return {
    board: { n: v.questions + back + (v.candidate ? 1 : 0), why: 'teams holding for your word, debriefs to collect, a candidate waiting' },
    agents: { n: people, why: 'agents held, standing down, or with notice given' },
    hangar: { n: ships, why: 'ships damaged or failing' },
    bay: { n: exposed + orion, why: [exposed ? `exposure is ${v.bay?.exposure.band ?? 'low'}` : '', orion ? `Orion is ${v.hunt?.word ?? 'near'}` : ''].filter(Boolean).join('; ') },
    ledger: { n: 0, why: '' },
    journal: { n: work, why: 'an errand or the contact’s work' },
  };
}

/**
 * The add-on game's page: Dark Lepus, run from Bay 42a. It shows one of two runs, each on a save of its own: your
 * run, which the game's journal moves, and the simulation, which its own controls move. The page is handed its host
 * and asks nothing else of the app it lives in. Every tab takes the page's full width (1.73.0).
 */
export function LepusPage({ host, tab: asked = null, agent: askedAgent = null }: { host: LepusHost; tab?: TabId | null; agent?: string | null }) {
  // Your run once it has begun, else the simulation, until the commander picks one.
  const [want, setWant] = useState<Want>('auto');
  const game = useLepus(host, want);
  const [tab, setTab] = useState<TabId>(asked ?? 'board');
  const [focus, setFocus] = useState<string | null>(askedAgent);
  // The host can ask for a tab and an agent (the pop-up's "Open ..." does): taken when they change, the commander's after that.
  useEffect(() => { if (asked) setTab(asked); }, [asked]);
  useEffect(() => { if (askedAgent) setFocus(askedAgent); }, [askedAgent]);
  const shown = want === 'auto' ? game.served : want;
  useEffect(() => { if (want === 'auto' && game.served) setWant(game.served); }, [want, game.served]);
  const v = game.view;
  const open = (to: TabId, agentId?: string) => { setTab(to); if (agentId) setFocus(agentId); };
  // The game's calendar (1.77.0): a day of the run as the date the game shows.
  const day0 = v?.calendar?.day0 ?? null;
  const dateOf = calendarFrom(day0);

  const head = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex flex-wrap items-center gap-3">
          Dark Lepus
          {shown === 'sim' && <Pill tone="warn">simulation</Pill>}
          {shown === 'real' && <Pill tone="info">your run{v?.real?.commander ? ` · CMDR ${v.real.commander}` : ''}</Pill>}
        </h1>
        <div className="mt-2 inline-flex rounded-lg border border-border overflow-hidden" role="group" aria-label="Which run to show">
          {RUNS.map((r) => (
            <button
              key={r.id}
              type="button"
              title={r.title}
              aria-pressed={shown === r.id}
              onClick={() => setWant(r.id)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors ${shown === r.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {r.label}{r.id === 'real' && !game.hasReal ? ' (not begun)' : ''}
            </button>
          ))}
        </div>
        <More label="What is Dark Lepus?">
          <div className="max-w-2xl space-y-1.5">
            <p>
              A game played alongside Elite Dangerous. You run a crew of agents from Bay 42a, an off-the-books bay at a station your
              aligned faction controls. Docking there is what moves it: each dock at the bay opens an action, to send a team on a
              mission or to train someone.
            </p>
            <p>
              A mission takes play time: the team gets in, does the job and gets out, and the debrief waits for you at the bay.
              Your own on-foot missions for the aligned faction earn the void coins that pay for the bay, recruits and ships.
              Agents learn, tire, fall out with each other, and now and then one does not come back.
            </p>
            <p>Your run follows the game&rsquo;s journal. The simulation plays the same game from its own controls, on a save of its own.</p>
          </div>
        </More>
      </div>
      {v && (
        <div className="flex gap-6 items-start">
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Void coins</div>
            <div className="text-2xl font-bold text-primary leading-tight inline-flex items-center gap-1.5">{v.coins}<CoinGlyph size={20} /></div>
          </div>
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Salvage</div>
            <div className="text-2xl font-bold text-foreground leading-tight">{num(v.salvage)}</div>
          </div>
          <div className="text-right" title={day0 ? `Day ${v.clock.day} of this run` : undefined}>
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{day0 ? 'Date' : 'Day'}</div>
            <div className="text-2xl font-bold text-foreground leading-tight">{day0 ? dateOf(v.clock.day) : v.clock.day}</div>
          </div>
        </div>
      )}
    </div>
  );
  const problem = game.error && (
    <div role="alert" className="rounded border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-400 flex items-center justify-between gap-3">
      <span>{game.error}</span>
      <button type="button" className="text-xs underline" onClick={game.clearError}>dismiss</button>
    </div>
  );

  if (!shown) return <div className="text-sm text-muted-foreground">{game.error ?? 'Opening Dark Lepus…'}</div>;
  if (!v) {
    return (
      <div className="space-y-4">
        {head}
        {problem}
        {shown === 'real' && game.setup
          ? <StartCard setup={game.setup} busy={game.busy} start={(leadFaction) => void game.real({ type: 'start', leadFaction })} />
          : <div className="text-sm text-muted-foreground">Opening {shown === 'real' ? 'your run' : 'the simulation'}…</div>}
      </div>
    );
  }

  const wait = waiting(v);
  const part = { view: v, busy: game.busy, act: game.act };
  return (
    <HostContext.Provider value={host}>
      <CalendarContext.Provider value={dateOf}>
      <div className="space-y-4">
        {head}
        {problem}
        {v.mode === 'sim' && <SimStrip view={v} busy={game.busy} sim={game.sim} />}
        {v.final && <ReckoningCard view={v} />}
        <NeedsCard needs={v.needs} host={host} busy={game.busy} act={game.act} open={open} />

        <div className="flex flex-wrap gap-1 border-b border-border" role="tablist" aria-label="Dark Lepus">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === t.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
            >
              {t.label}
              {wait[t.id].n > 0 && <span className="ml-1.5 inline-block min-w-[1.1rem] rounded-full bg-amber-400/20 px-1 text-[11px] text-amber-400" title={wait[t.id].why}>{wait[t.id].n}</span>}
            </button>
          ))}
        </div>

        <div className="min-w-0" role="tabpanel">
          {tab === 'board' && <BoardTab {...part} previewTeam={game.previewTeam} />}
          {tab === 'agents' && <AgentsTab {...part} focus={focus} setFocus={setFocus} openTab={(to) => setTab(to)} />}
          {tab === 'hangar' && <HangarTab {...part} />}
          {tab === 'bay' && <BayPanelTab {...part} />}
          {tab === 'ledger' && <LedgerTab {...part} />}
          {tab === 'journal' && <JournalTab {...part} real={game.real} sim={game.sim} summary={game.summary} debug={game.debug} setDebug={game.setDebug} />}
        </div>
      </div>
      </CalendarContext.Provider>
    </HostContext.Provider>
  );
}
