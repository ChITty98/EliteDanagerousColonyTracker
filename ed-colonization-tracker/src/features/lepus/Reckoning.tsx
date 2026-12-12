import type { FinalView, LegendView, LepusView, PastRun, ScorePart } from './types';
import { Card, More, Pill, num } from './ui';
import { useDateOf } from './calendar';

/**
 * Dark Lepus's legend as a graded meter (1.85.0): it runs to the top tier, with a notch where each tier starts and a
 * dot where the name stands. No figures.
 */
export function LegendMeter({ legend }: { legend: LegendView }) {
  const at = (share: number) => Math.max(0, Math.min(1, share)) * 100;
  return (
    <div className="relative h-3 w-full" role="img" aria-label={`Dark Lepus's legend: ${legend.name}`} title={legend.name}>
      <div className="absolute inset-0 overflow-hidden rounded-sm bg-muted">
        <div className="h-full bg-primary/40" style={{ width: `${at(legend.share)}%` }} />
      </div>
      {legend.tiers.slice(1).map((t) => (
        <span key={t.id} title={t.name} className="absolute -top-0.5 h-4 w-px bg-foreground/40" style={{ left: `${at(t.from)}%` }} />
      ))}
      <span className="absolute -top-0.5 h-4 w-4 -ml-2 rounded-full bg-foreground border-2 border-background" style={{ left: `${at(legend.share)}%` }} />
    </div>
  );
}

const ENDING: Record<FinalView['ending'], { title: string; text: string; tone: 'good' | 'warn' }> = {
  untouchable: {
    title: 'Dark Lepus is untouchable', tone: 'good',
    text: 'Orion’s hounds came to the door of Bay 42a and were called off. The hunt is over, and the bay carries on. Nobody in the light knows whose it is.',
  },
  ground: {
    title: 'Dark Lepus has gone to ground', tone: 'warn',
    text: 'Orion’s hounds found an empty pad. Bay 42a is closed, and Dark Lepus is a legend people allude to. Nobody in the light knows whose it was.',
  },
};

/** What a score counted: each part, how many, what one is worth, and what it came to. */
function ScoreTable({ parts, total }: { parts: ScorePart[]; total: number }) {
  return (
    <table className="w-full max-w-xl text-xs">
      <tbody>
        {parts.filter((p) => p.n !== 0).map((p) => (
          <tr key={p.id} className="border-t border-border/40">
            <td className="py-0.5 pr-3 text-muted-foreground">{p.label}</td>
            <td className="py-0.5 pr-3 text-right font-mono text-muted-foreground">{p.id === 'secrecy' ? `${p.n} of 100` : p.each === 1 ? num(p.n) : `${num(p.n)} × ${p.each}`}</td>
            <td className={`py-0.5 text-right font-mono ${p.points < 0 ? 'text-red-400' : 'text-foreground'}`}>{num(p.points)}</td>
          </tr>
        ))}
        <tr className="border-t border-border">
          <td className="py-0.5 pr-3 text-foreground" colSpan={2}>The score</td>
          <td className="py-0.5 text-right font-mono font-bold text-primary">{num(total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Past runs' scores, best first: how each ended, on which of its days, and what it scored. */
export function PastRuns({ runs }: { runs: PastRun[] }) {
  if (!runs.length) return null;
  const best = [...runs].sort((a, b) => b.score - a.score);
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Past runs</div>
      <ul className="space-y-0.5 text-xs">
        {best.slice(0, 10).map((r) => (
          <li key={r.id} className="text-muted-foreground">
            <span className="font-mono text-foreground">{num(r.score)}</span>
            {' · '}{r.endingName} on its day {r.day}{' · '}{r.tierName}{r.mode === 'sim' ? ' · simulation' : ''}
          </li>
        ))}
        {best.length > 10 && <li className="text-muted-foreground">and {best.length - 10} more</li>}
      </ul>
    </div>
  );
}

/**
 * The run's end (1.85.0): how the reckoning went, and the score, counted once and locked. What it counted and past
 * runs' scores are folded away under it.
 */
export function ReckoningCard({ view }: { view: LepusView }) {
  const dateOf = useDateOf();
  const f = view.final;
  if (!f) return null;
  const e = ENDING[f.ending];
  const others = (view.past ?? []).filter((p) => p.id !== f.id);
  const best = others.reduce((m, p) => Math.max(m, p.score), Number.NEGATIVE_INFINITY);
  const next = f.ending === 'untouchable'
    ? 'Nothing from here on changes the score.'
    : view.mode === 'sim'
      ? 'A fresh simulation starts from Reset on the Journal tab. This run is copied aside first.'
      : 'A fresh run starts once this one is put aside, on the Journal tab. A copy of it is kept.';
  return (
    <Card title="The reckoning" right={`${dateOf(f.day)} · the score is locked`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold text-foreground">{e.title}</span>
            <Pill tone={e.tone}>{f.tierName}</Pill>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{e.text}</p>
          <p className="mt-1 text-xs text-muted-foreground">{next}</p>
        </div>
        <div className="text-right">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Score</div>
          <div className="text-3xl font-bold leading-tight text-primary">{num(f.score)}</div>
          {others.length > 0 && <div className="text-xs text-muted-foreground">{f.score > best ? 'your best yet' : `your best is ${num(best)}`}</div>}
        </div>
      </div>
      <More label="What it counted">
        <div className="space-y-3">
          <ScoreTable parts={f.parts} total={f.score} />
          <PastRuns runs={others} />
        </div>
      </More>
    </Card>
  );
}
