import { useState } from 'react';
import type { LepusHost, Need, Send, TabId, Verdict } from './types';
import { BTN, BTN_QUIET, Card, coins, salvage } from './ui';

/** The word on one answer to a team's question, as the master gives it. */
const CALL: Record<Verdict, string> = { no: 'no way', unsure: 'could get lucky', maybe: 'yeah, maybe', probably: 'probably', easy: 'easily' };
const TAB_LABEL: Record<TabId, string> = { board: 'the Board', agents: 'Agents', hangar: 'the Hangar', bay: 'Bay 42a', ledger: 'the Ledger', journal: 'the Journal' };

/** A plain emblem for each kind of thing, shown until a picture of that name is put in the lepus-art folder. */
const EMBLEM: Record<Need['kind'], { mark: string; tone: string }> = {
  question: { mark: '?', tone: 'text-amber-400 border-amber-400/60 bg-amber-400/10' },
  exposed: { mark: '!', tone: 'text-red-400 border-red-400/60 bg-red-400/10' },
  back: { mark: '↩', tone: 'text-sky-400 border-sky-400/60 bg-sky-400/10' },
  candidate: { mark: '+', tone: 'text-emerald-400 border-emerald-400/60 bg-emerald-400/10' },
  event: { mark: '✶', tone: 'text-amber-400 border-amber-400/60 bg-amber-400/10' },
  errand: { mark: '✓', tone: 'text-sky-400 border-sky-400/60 bg-sky-400/10' },
  contact: { mark: '◆', tone: 'text-primary border-primary/60 bg-primary/10' },
  veteran: { mark: '★', tone: 'text-sky-400 border-sky-400/60 bg-sky-400/10' },
  notice: { mark: '→', tone: 'text-red-400 border-red-400/60 bg-red-400/10' },
  held: { mark: '#', tone: 'text-red-400 border-red-400/60 bg-red-400/10' },
  sour: { mark: '≈', tone: 'text-amber-400 border-amber-400/60 bg-amber-400/10' },
  repair: { mark: '⚙', tone: 'text-muted-foreground border-border bg-muted/30' },
  train: { mark: '▲', tone: 'text-primary border-primary/60 bg-primary/10' },
  suggest: { mark: '↑', tone: 'text-primary border-primary/60 bg-primary/10' },
  hunt: { mark: '◎', tone: 'text-red-400 border-red-400/60 bg-red-400/10' },
  reckoning: { mark: '⚖', tone: 'text-primary border-primary/60 bg-primary/10' },
};

/**
 * The picture for one item: the image of that slot's name from the lepus-art folder, or the plain emblem when there
 * is none (the request simply fails, and the emblem stays).
 */
export function NeedArt({ need, host, size }: { need: Need; host: LepusHost; size: 'small' | 'large' }) {
  const [missing, setMissing] = useState<string | null>(null);
  const box = size === 'large' ? 'h-24 w-24 text-4xl' : 'h-9 w-9 text-lg';
  const e = EMBLEM[need.kind];
  if (missing === need.art) {
    return <div aria-hidden="true" className={`${box} shrink-0 rounded-lg border flex items-center justify-center font-bold ${e.tone}`}>{e.mark}</div>;
  }
  return <img src={host.apiUrl(`/api/lepus/art/${need.art}`)} alt="" onError={() => setMissing(need.art)} className={`${box} shrink-0 rounded-lg border border-border object-cover bg-card`} />;
}

/** A picture goes up as a banner when it is at least this much wider than it is tall. A squarer one stays a square. */
const BANNER_FROM = 1.3;

/**
 * The picture of the item that leads the pop-up, as a wide banner across its top (1.87.0): a mission scene, not a
 * thumbnail. Only a wide picture is shown this way. `onSettled` says how it went, so the pop-up knows whether the
 * square beside the words is still wanted: 'banner' when this is showing, 'none' when there is no picture in the slot
 * or the one there is not wide.
 */
export function NeedBanner({ need, host, onSettled }: { need: Need; host: LepusHost; onSettled: (slot: string, how: 'banner' | 'none') => void }) {
  const [wide, setWide] = useState<string | null>(null);
  return (
    <img
      key={need.art}
      src={host.apiUrl(`/api/lepus/art/${need.art}`)}
      alt=""
      onLoad={(e) => {
        const img = e.currentTarget;
        const isWide = img.naturalHeight > 0 && img.naturalWidth / img.naturalHeight >= BANNER_FROM;
        if (isWide) setWide(need.art);
        onSettled(need.art, isWide ? 'banner' : 'none');
      }}
      onError={() => onSettled(need.art, 'none')}
      className={wide === need.art ? 'mb-2.5 block max-h-56 w-full rounded-md border border-border bg-card object-cover' : 'hidden'}
    />
  );
}

/** Takes the commander to a tab, and to one agent on it when the item is about one. */
export type OpenTab = (tab: TabId, agentId?: string) => void;
interface RowProps {
  need: Need; host: LepusHost; busy: boolean; act: Send; open: OpenTab; size: 'small' | 'large';
  /** False where the picture is shown some other way (the pop-up's banner): no square, and no emblem either. */
  showArt?: boolean;
}

type Answer = NonNullable<Need['choices']>[number];
/** What an answer costs, after its label: the master's word on a gamble, coins, salvage. */
const priced = (c: Answer): string => `${c.call ? ` · ${CALL[c.call]}` : ''}${c.coins != null ? ` · ${coins(c.coins)}` : ''}${c.salvage != null ? ` · ${salvage(c.salvage)}` : ''}`;

/**
 * One thing that needs the commander: its picture, what it is, and what to do about it. A team's question and
 * something that has come up at the bay are answered on the spot; anything else is one button to the tab for it.
 */
export function NeedRow({ need, host, busy, act, open, size, showArt = true }: RowProps) {
  const give = (c: Answer) => void act(need.answer === 'decide' ? { type: 'decide', missionId: need.missionId, choice: c.id } : { type: 'answerEvent', choice: c.id });
  const answers = need.choices && need.answer && (need.answer !== 'decide' || need.missionId) ? need.choices : null;
  return (
    <div className="flex gap-3 items-start">
      {showArt && <NeedArt need={need} host={host} size={size} />}
      <div className="min-w-0 flex-1">
        <div className={`${size === 'large' ? 'text-base' : 'text-sm'} font-medium text-foreground`}>{need.title}</div>
        <div className="text-xs text-muted-foreground">{need.text}</div>
        {answers && need.answer === 'answerEvent' ? (
          // What has come up: each answer with what it does, since that is the whole of the choice.
          <div className="space-y-1 mt-1.5">
            {answers.map((c) => (
              <div key={c.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <button type="button" className={size === 'large' ? BTN : BTN_QUIET} disabled={busy || !c.canAfford} onClick={() => give(c)}>{c.label}{priced(c)}</button>
                <span className={`text-[11px] ${c.blocked ? 'text-amber-400' : 'text-muted-foreground'}`}>{c.blocked ?? c.note}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {answers ? answers.map((c) => (
              <button key={c.id} type="button" className={size === 'large' ? BTN : BTN_QUIET} disabled={busy || !c.canAfford} title={c.blocked ?? c.note} onClick={() => give(c)}>
                {c.label}{priced(c)}
              </button>
            )) : (
              <button type="button" className={BTN_QUIET} onClick={() => open(need.tab, need.agentId)}>Open {TAB_LABEL[need.tab]}</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The whole list as a card: what needs the commander, most pressing first. Nothing is drawn when nothing does. */
export function NeedsCard({ needs, host, busy, act, open }: { needs: Need[]; host: LepusHost; busy: boolean; act: Send; open: OpenTab }) {
  if (!needs.length) return null;
  return (
    <Card title="What needs you" right={needs.length === 1 ? 'one thing' : `${needs.length} things, the most pressing first`}>
      <div className="grid gap-3 md:grid-cols-2">
        {needs.map((n) => <NeedRow key={n.id} need={n} host={host} busy={busy} act={act} open={open} size="small" />)}
      </div>
    </Card>
  );
}
