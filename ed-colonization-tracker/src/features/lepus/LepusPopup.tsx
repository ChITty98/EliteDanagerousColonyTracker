import { useEffect, useRef, useState } from 'react';
import type { LepusHost, Need, TabId } from './types';
import { useLepus } from './useLepus';
import { NeedBanner, NeedRow, type OpenTab } from './Needs';

const HOLD_MS = 45000;

interface Props {
  host: LepusHost;
  /** True while the Dark Lepus page itself is on screen: it shows the same list at its top, so nothing pops over it. */
  hidden: boolean;
  /** Take the commander to the Dark Lepus page, on the tab that deals with an item (and the agent it is about). */
  open: OpenTab;
}
interface Seen { dockSeq: number | null; atBay: boolean; questions: string[]; candidate: string | null }

/**
 * What needs the commander, popped up on whatever page of the app is open (1.71.0). It follows your run once that
 * has begun, else the simulation. It appears when you dock at the bay with anything waiting; a team holding for your
 * word and a candidate appear at once, wherever you are, because neither can wait. The thing that brought it up
 * leads; the rest are listed under it. It goes by itself after a while, unless a team is waiting on an answer.
 */
export function LepusPopup({ host, hidden, open }: Props) {
  const game = useLepus(host, 'auto');
  const view = game.view;
  const seen = useRef<Seen | null>(null);
  const [lead, setLead] = useState<string | null>(null);   // the item that brought the panel up, while it is up
  const [up, setUp] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // How the leading item's picture went (1.87.0): up as a banner, or not (none in the slot, or not a wide one).
  const [art, setArt] = useState<{ slot: string; how: 'banner' | 'none' } | null>(null);

  useEffect(() => {
    if (!view) return;
    const atBay = !!view.dock && view.dock.isBay && !view.dock.away;
    const questions = view.needs.filter((n) => n.kind === 'question').map((n) => n.id);
    const candidate = view.needs.find((n) => n.kind === 'candidate')?.id ?? null;
    const was = seen.current;
    seen.current = { dockSeq: view.dock ? view.dock.seq : null, atBay, questions, candidate };
    let first: string | null = null;
    const asked = questions.find((id) => !was || !was.questions.includes(id));
    if (asked) first = asked;                                                         // even on first sight: a team is waiting
    else if (was && candidate && candidate !== was.candidate) first = candidate;
    else if (was && atBay && view.needs.length && (!was.atBay || was.dockSeq !== (view.dock ? view.dock.seq : null))) first = view.needs[0].id;
    if (!first) return;
    setLead(first);
    setUp(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = asked ? null : setTimeout(() => setUp(false), HOLD_MS);
  }, [view]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  if (hidden || !up || !view || !view.needs.length) return null;
  const top: Need = view.needs.find((n) => n.id === lead) ?? view.needs[0];
  const rest = view.needs.filter((n) => n !== top);
  const go = (tab: TabId, agentId?: string) => { setUp(false); open(tab, agentId); };
  return (
    <div className="fixed top-4 right-4 z-50 w-[26rem] max-w-[calc(100vw-2rem)] pointer-events-auto" role="status" aria-live="polite">
      <style>{'@keyframes lepusPopIn { 0% { opacity: 0; transform: translateY(-10px); } 100% { opacity: 1; transform: translateY(0); } }'}</style>
      <div className="rounded-lg border border-border bg-card shadow-xl p-3.5" style={{ animation: 'lepusPopIn 300ms ease-out both' }}>
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-primary">Dark Lepus{view.mode === 'sim' ? ' · simulation' : ''}</span>
          <button type="button" onClick={() => setUp(false)} className="text-xs text-muted-foreground hover:text-foreground" aria-label="Dismiss">{'✕'}</button>
        </div>
        {/* The leading item's picture as a wide banner (1.87.0). Until it is known whether there is one, nothing is
            drawn beside the words; with none, or a square one, the square shows as it always did. */}
        <NeedBanner need={top} host={host} onSettled={(slot, how) => setArt({ slot, how })} />
        <NeedRow need={top} host={host} busy={game.busy} act={game.act} open={go} size="large" showArt={art?.slot === top.art && art.how === 'none'} />
        {game.error && <div className="mt-2 text-xs text-amber-400">{game.error}</div>}
        {rest.length > 0 && (
          <div className="mt-3 pt-2 border-t border-border/60">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Also waiting</div>
            <ul className="space-y-0.5">
              {rest.slice(0, 5).map((n) => (
                <li key={n.id}>
                  <button type="button" className="text-xs text-muted-foreground hover:text-foreground text-left" onClick={() => go(n.tab, n.agentId)}>{n.title}</button>
                </li>
              ))}
              {rest.length > 5 && <li className="text-xs text-muted-foreground">and {rest.length - 5} more</li>}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
