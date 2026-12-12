import type { LepusView, Send, Summary } from './types';
import { RealJournal } from './RealPanel';
import { SimJournal } from './SimPanel';

interface Props {
  view: LepusView; busy: boolean; act: Send; real: Send; sim: Send;
  summary: Summary | null; debug: boolean; setDebug: (on: boolean) => void;
}

/**
 * The Journal tab (1.73.0): what used to sit in the page's second column. Your run: where the game has you, the
 * station's people, your own work there, and what happened. The simulation: what happened, fast-forward, starting
 * over, and the dice.
 */
export function JournalTab({ view, busy, act, real, sim, summary, debug, setDebug }: Props) {
  return view.mode === 'real'
    ? <RealJournal view={view} busy={busy} act={act} real={real} />
    : <SimJournal view={view} busy={busy} sim={sim} summary={summary} debug={debug} setDebug={setDebug} />;
}
