import { useState } from 'react';
import type { Memorial, WallRow } from './types';
// The salute is kept in the run's save (the add-on never touches the browser's storage), so it holds on every device.
import { AgentFace } from './AgentFace';
import { BTN_QUIET, Pill, called, count, rankOutOf } from './ui';
import { useDateOf, type DateOf } from './calendar';

/**
 * An agent who did not come back (1.76.0): their face in grey, who they were, how it happened, who did it, and the
 * last word a teammate said. In the debrief it leads, until the commander salutes it; on the wall it stays.
 */

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const listed = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** Their record in a line: their work, how long they were with you, the missions they went on. */
function facts(m: Memorial, specName: string, day: number): string {
  return [
    specName,
    m.joinedDay != null ? `with you ${count(Math.max(0, day - m.joinedDay), 'day')}` : '',
    m.missions != null ? `${count(m.missions, 'mission')}${m.won != null ? `, ${m.won} won` : ''}` : '',
  ].filter(Boolean).join(' · ');
}

/** Where a score stands: settled, let go, or the crew still out there. A fallen agent's, or a lost ship's (1.77.0). */
export function scoreWords(s: { killers: string; settled: { by: string[]; day: number } | null; closed: boolean }, dateOf: DateOf): [string, string] {
  if (s.settled) return [`Settled by ${listed(s.settled.by)} on ${dateOf(s.settled.day)}.`, 'text-emerald-400'];
  if (s.closed) return ['Never settled.', 'text-muted-foreground'];
  return [`${cap(s.killers)} are still out there.`, 'text-amber-400'];
}

/** What they could do (1.77.0), their best first: each skill's rank, and a mark where it had gone as far as it would. */
function SkillsLine({ m }: { m: Memorial }) {
  const skills = [...(m.skills ?? [])].sort((p, q) => q.rank - p.rank);
  if (!skills.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground" aria-label="Skills">
      {skills.map((k) => (
        <span key={k.id} title={k.peaked ? `${k.name}: as far as they would have gone.` : undefined}>
          {k.name} <span className="text-foreground">{k.rankName}</span> <span className="text-muted-foreground/70">{rankOutOf(k.rank)}{k.peaked ? ', their peak' : ''}</span>
        </span>
      ))}
    </div>
  );
}

function Words({ m }: { m: Memorial }) {
  return (
    <blockquote className="mt-2 border-l-2 border-border pl-2 text-sm text-foreground/90">
      &ldquo;{m.words.text}&rdquo; <span className="text-xs text-muted-foreground">{m.words.by}</span>
    </blockquote>
  );
}

/** The loss at the head of a debrief. o7 folds it to a line, kept in the run's own save; the wall keeps it whole. */
export function MemorialBlock({ m, day, saluted, onSalute, busy }: { m: Memorial; day: number; saluted: boolean; onSalute: () => void; busy: boolean }) {
  const dateOf = useDateOf();
  const face = (size: number) => <AgentFace name={m.name} spec={m.spec ?? 'marksman'} face={m.face} rank={m.rank ?? 0} tier={m.tier} size={size} gone />;
  if (saluted) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1.5">
        {face(28)}
        <span><span className="text-foreground">{called(m.name, m.nickname)}</span> did not come back. o7</span>
      </div>
    );
  }
  const [state, tone] = scoreWords(m, dateOf);
  return (
    <div className="mb-2 rounded border border-red-400/30 bg-red-400/5 px-3 py-2.5">
      <div className="flex items-start gap-3">
        {face(72)}
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold text-foreground">
            {called(m.name, m.nickname)} <span className="text-sm font-normal text-muted-foreground">did not come back</span>
          </div>
          <div className="text-xs text-muted-foreground">{facts(m, m.specName ?? '', day)}</div>
          <SkillsLine m={m} />
          {m.ribbons.length > 0 && <div className="mt-1 flex flex-wrap gap-1" aria-label="Ribbons">{m.ribbons.map((r) => <Pill key={r} tone="info">{r}</Pill>)}</div>}
          <div className="mt-1 text-xs text-muted-foreground">{m.how ? `${m.how} ` : ''}{cap(m.killers)} did it. <span className={tone}>{state}</span></div>
          <Words m={m} />
        </div>
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={onSalute} title="A salute. It folds this down here; the wall keeps it.">o7</button>
      </div>
    </div>
  );
}

/** One of the fallen on the wall: a line, and the whole of it on a click. */
export function MemorialRow({ w, m }: { w: WallRow; m: Memorial }) {
  const [open, setOpen] = useState(false);
  const dateOf = useDateOf();
  const [state, tone] = scoreWords(m, dateOf);
  return (
    <div className="py-1.5">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left">
        <span className="w-2 text-[10px] text-muted-foreground" aria-hidden="true">{open ? '▾' : '▸'}</span>
        {!open && <AgentFace name={w.name} spec={m.spec ?? 'marksman'} face={m.face} rank={m.rank ?? 0} tier={m.tier} size={40} gone />}
        <span className="text-sm text-foreground">{called(w.name, m.nickname)}</span>
        <span className="text-xs text-muted-foreground">{w.detail} · killed on {dateOf(w.day)}{m.missions != null ? ` · ${count(m.missions, 'mission')}` : ''}</span>
        <span className={`ml-auto text-xs ${tone}`}>{state}</span>
      </button>
      {open && (
        <div className="ml-5 mt-1.5 flex flex-wrap items-start gap-4 text-xs text-muted-foreground">
          <AgentFace name={w.name} spec={m.spec ?? 'marksman'} face={m.face} rank={m.rank ?? 0} tier={m.tier} size={96} gone />
          <div className="min-w-0 flex-1">
            <div>{facts(m, w.detail, w.day)}</div>
            <SkillsLine m={m} />
            {m.ribbons.length > 0 && <div className="mt-1 flex flex-wrap gap-1" aria-label="Ribbons">{m.ribbons.map((r) => <Pill key={r} tone="info">{r}</Pill>)}</div>}
            <div className="mt-1">{m.how ? `${m.how} ` : ''}{cap(m.killers)} did it.</div>
            <Words m={m} />
            {m.moments.length > 0 && (
              <div className="mt-2 space-y-0.5">
                {m.moments.map((x, i) => <div key={`${i}:${x.text}`}><span className="text-muted-foreground/70">{x.day == null ? '' : `${dateOf(x.day)} `}</span>{x.text}</div>)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
