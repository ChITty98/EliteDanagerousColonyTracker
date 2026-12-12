import { useEffect, useState } from 'react';
import type { OnFootSnapshot, TargetOption } from './useOnFoot';
import { CHOOSER_TABS, STEPS, byNeed, gridRows, listed, needWord, shortLabel, tabOf, type ChooserTab } from './targetChooser';

/**
 * The small picker, for where there is no room for the chooser (the 2nd Screen card): one drop-down. What the
 * commander is wearing is offered first; modifications and engineer steps are sorted as the chooser sorts them
 * (1.89.0): ready first, then the fewest kinds still to find.
 */
export function TargetPicker({ data, onPick, compact = false }: { data: OnFootSnapshot; onPick: (id: string | null) => void; compact?: boolean }) {
  const current = data.target ? data.target.id : '';
  const note = (missing: number, covered: boolean) => (covered ? 'everything in hand' : `${missing} still to find`);
  const offered = data.suggestions
    .map((s) => ({ s, t: data.groups.flatMap((g) => g.targets).find((t) => t.id === s.id) }))
    .filter((x) => x.t);
  const graded = (id: string) => id === 'suit' || id === 'weapon';
  return (
    <select
      id={compact ? 'onfoot-target-compact' : 'onfoot-target'}
      aria-label="What you are working toward"
      value={current}
      onChange={(e) => onPick(e.target.value || null)}
      className={`bg-muted border border-border rounded px-2 py-1.5 text-foreground ${compact ? 'text-xs w-full' : 'text-sm min-w-[18rem] max-w-full'}`}
    >
      <option value="">{current ? 'No target' : 'Pick what you are working toward…'}</option>
      {offered.length > 0 && (
        <optgroup label="What you are wearing">
          {offered.map(({ s, t }) => (
            <option key={`worn:${s.id}`} value={s.id}>{s.label} · {note(t!.missingKinds, t!.covered)}</option>
          ))}
        </optgroup>
      )}
      {data.groups.map((g) => (
        <optgroup key={g.id} label={g.label}>
          {(graded(g.id) ? g.targets : byNeed(g.targets)).map((t) => (
            <option key={t.id} value={t.id}>{t.label} · {note(t.missingKinds, t.covered)}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

const READY = 'text-emerald-400';
const TO_FIND = 'text-amber-400';

/** One square of the grid: a grade step of one suit or one maker's weapons. */
function Square({ t, picked, here, onPick }: { t: TargetOption; picked: boolean; here: boolean; onPick: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onPick(t.id)}
      aria-pressed={picked}
      title={`${t.label}: ${t.covered ? 'everything is in hand' : `${t.missingKinds} ${t.missingKinds === 1 ? 'kind' : 'kinds'} still to find`}${here ? '. The step you are on.' : ''}`}
      className={`w-full rounded border px-2 py-1.5 text-xs font-medium transition-colors ${picked ? 'border-primary bg-primary/20' : 'border-border hover:border-primary/60'} ${here ? 'ring-2 ring-sky-400' : ''} ${t.covered ? READY : TO_FIND}`}
    >
      {needWord(t)}
    </button>
  );
}

/** Suits or weapons: a row each, a column for each grade step. The step the commander is on is outlined. */
function Grid({ targets, data, kind, onPick }: { targets: TargetOption[]; data: OnFootSnapshot; kind: 'suit' | 'weapon'; onPick: (id: string) => void }) {
  const rows = gridRows(targets, data.worn, kind);
  const picked = data.target ? data.target.id : null;
  return (
    <div className="overflow-x-auto">
      <table className="text-sm">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className="py-1 pr-4 text-left font-medium">{kind === 'suit' ? 'Suit' : 'Maker'}</th>
            {STEPS.map((from) => <th key={from} className="px-1 py-1 text-center font-medium whitespace-nowrap">Grade {from} to {from + 1}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="align-middle">
              <td className="py-1 pr-4">
                <div className="font-medium text-foreground whitespace-nowrap">{row.label}</div>
                {row.own.length > 0 && <div className="text-[11px] text-sky-400">{kind === 'weapon' ? 'yours: ' : ''}{row.own.join('; ')}</div>}
              </td>
              {row.cells.map((t, i) => (
                <td key={STEPS[i]} className="px-1 py-1 min-w-[6.5rem]">
                  {t ? <Square t={t} picked={picked === t.id} here={row.current.includes(STEPS[i])} onPick={onPick} /> : <span className="block text-center text-xs text-muted-foreground">—</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        Each square says whether everything for that step is in hand, or how many kinds are still to find.
        {rows.some((r) => r.current.length > 0) ? ' The outlined square is the step you are on, from what you are wearing.' : ''}
      </p>
    </div>
  );
}

/** Modifications or engineer steps: a button each, ready first, then the fewest kinds still to find, with a box to narrow them. */
function Buttons({ targets, data, engineer, onPick }: { targets: TargetOption[]; data: OnFootSnapshot; engineer: boolean; onPick: (id: string) => void }) {
  const [typed, setTyped] = useState('');
  const shown = listed(targets, typed);
  const picked = data.target ? data.target.id : null;
  return (
    <div>
      <input
        id="onfoot-target-filter"
        aria-label="Narrow the list by part of a name"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder={engineer ? 'Type part of a name…' : 'Type part of a name, or an engineer’s…'}
        className="mb-2 w-64 max-w-full rounded border border-border bg-muted px-2 py-1 text-sm text-foreground"
      />
      <div className="flex flex-wrap gap-1.5">
        {shown.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onPick(t.id)}
            aria-pressed={picked === t.id}
            title={t.engineers && t.engineers.length ? `Applied by ${t.engineers.join(', ')}` : undefined}
            className={`rounded border px-2.5 py-1.5 text-left text-xs transition-colors ${picked === t.id ? 'border-primary bg-primary/20' : 'border-border hover:border-primary/60'}`}
          >
            <span className="font-medium text-foreground">{engineer ? shortLabel(t.label) : t.label}</span>
            <span className={t.covered ? READY : TO_FIND}> · {needWord(t)}</span>
          </button>
        ))}
        {shown.length === 0 && <span className="text-xs text-muted-foreground">Nothing by that name.</span>}
      </div>
    </div>
  );
}

/**
 * The "working toward" chooser (1.89.0), open on the page: five tabs; suits and weapons as a grid of grade steps;
 * modifications and engineer steps as buttons. It opens on the tab of whatever is picked.
 */
export function TargetChooser({ data, onPick }: { data: OnFootSnapshot; onPick: (id: string | null) => void }) {
  const [tab, setTab] = useState<ChooserTab>(tabOf(data));
  const pickedId = data.target ? data.target.id : null;
  // A pick made somewhere else (the 2nd Screen card, another device) brings its tab forward.
  useEffect(() => { if (pickedId) setTab(tabOf(data)); }, [pickedId]);
  const targets = data.groups.find((g) => g.id === tab)?.targets ?? [];
  return (
    <div className="mb-4">
      <div className="mb-3 flex flex-wrap gap-1 border-b border-border" role="tablist" aria-label="What to work toward">
        {CHOOSER_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`border-b-2 px-3 py-1.5 text-xs font-medium transition-colors ${tab === t.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'suit' || tab === 'weapon'
          ? <Grid targets={targets} data={data} kind={tab} onPick={onPick} />
          : <Buttons key={tab} targets={targets} data={data} engineer={tab === 'engineer'} onPick={onPick} />}
      </div>
    </div>
  );
}
