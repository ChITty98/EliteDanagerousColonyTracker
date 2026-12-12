import { useEffect, useState } from 'react';
import type { LepusView, RegardRow, TabProps } from './types';
import { BTN_QUIET, Card, FIELD, More, Pill, count } from './ui';
import { Face, PortraitPicker, useLeaderPicture } from './Portrait';

type Tone = 'good' | 'warn' | 'bad' | 'info' | 'quiet';
export const REGARD_TONE: Record<string, Tone> = {
  approves: 'good', tolerates: 'good', 'knows of it': 'quiet', unaware: 'quiet', wary: 'warn', 'wants it stopped': 'bad',
};
const BAND_BG: Record<string, string> = {
  'wants it stopped': 'bg-rose-500/35', wary: 'bg-amber-500/35', 'knows of it': 'bg-muted', tolerates: 'bg-sky-500/30', approves: 'bg-emerald-500/35',
};
const MOVED: Record<'up' | 'down', string> = { up: 'up since the day turned', down: 'down since the day turned' };

/**
 * The regard meter (1.81.0): each word a coloured stretch, wants it stopped at the left and approves at the right, a
 * notch for each job's worth, a dot where the faction stands and a ring where it stood when the day turned. No figures.
 */
export function RegardMeter({ row, meter }: { row: RegardRow; meter: LepusView['rules']['regard'] }) {
  const cap = meter.cap;
  const at = (p: number) => ((p + cap) / (2 * cap)) * 100;
  const bands = [...meter.bands].sort((a, b) => a.from - b.from);
  const stretches = bands.map((b, i) => {
    const from = i === 0 ? -cap : b.from - 0.5;
    const to = i + 1 < bands.length ? bands[i + 1].from - 0.5 : cap;
    return { word: b.word, width: at(to) - at(from) };
  });
  const notches: number[] = [];
  for (let p = -cap + meter.step; p < cap; p += meter.step) notches.push(p);
  const said = row.position == null ? 'unaware: no dealings yet' : `${row.word}${row.moved ? `, ${MOVED[row.moved]}` : ''}`;
  return (
    <div className={`relative h-3 w-full ${row.position == null ? 'opacity-40' : ''}`} title={said} role="img" aria-label={`${row.name}: ${said}`}>
      <div className="absolute inset-0 flex overflow-hidden rounded-sm">
        {stretches.map((s) => <div key={s.word} className={BAND_BG[s.word] ?? 'bg-muted'} style={{ width: `${s.width}%` }} />)}
      </div>
      {notches.map((p) => (
        <span key={p} className={`absolute -top-0.5 h-4 w-px ${p === 0 ? 'bg-foreground/50' : 'bg-foreground/20'}`} style={{ left: `${at(p)}%` }} />
      ))}
      {row.position != null && row.dayStart != null && row.dayStart !== row.position && (
        <span className="absolute -top-0.5 h-4 w-4 -ml-2 rounded-full border-2 border-muted-foreground bg-transparent" style={{ left: `${at(row.dayStart)}%` }} />
      )}
      {row.position != null && (
        <span className="absolute -top-0.5 h-4 w-4 -ml-2 rounded-full bg-foreground border-2 border-background" style={{ left: `${at(row.position)}%` }} />
      )}
    </div>
  );
}

/** One faction: its leader's face and name (both the commander's to give), the meter, and its word. */
function RegardLine({ r, view, busy, act, picking, setPicking }: {
  r: RegardRow; view: LepusView; busy: boolean; act: TabProps['act']; picking: string | null; setPicking: (name: string | null) => void;
}) {
  const src = useLeaderPicture(r.key, view.pictures);
  const [naming, setNaming] = useState(false);
  const [draft, setDraft] = useState(r.leader ?? '');
  useEffect(() => { setDraft(r.leader ?? ''); }, [r.leader]);
  const id = `lepus-leader-${r.key}`;
  const save = () => { void act({ type: 'nameLeader', faction: r.name, name: draft }); setNaming(false); };
  return (
    <div className="py-2">
      <div className="grid items-center gap-x-3 gap-y-1.5 grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:grid-cols-[2.5rem_minmax(0,1fr)_15rem_8.5rem]">
        <button
          type="button" className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          title={src ? `Change ${r.name}'s leader's picture` : `Add a picture of ${r.name}'s leader`}
          onClick={() => setPicking(picking === r.name ? null : r.name)}
        >
          <Face src={src} name={r.leader} size={36} />
        </button>
        <div className="min-w-0">
          <div className="text-sm text-foreground flex flex-wrap items-center gap-1.5">
            <span className="truncate">{r.name}</span>
            {r.aligned && <Pill tone="info">aligned</Pill>}
          </div>
          {naming ? (
            <div className="flex gap-1.5 mt-1">
              <input
                id={id} className={`${FIELD} text-xs min-w-0 flex-1`} value={draft} maxLength={60} placeholder="the name on its services screen" aria-label={`${r.name}'s leader`}
                onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setNaming(false); }}
              />
              <button type="button" className={BTN_QUIET} disabled={busy} onClick={save}>Save</button>
              <button type="button" className={BTN_QUIET} onClick={() => setNaming(false)}>Cancel</button>
            </div>
          ) : (
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground text-left" title="Name the leader as the game shows it" onClick={() => setNaming(true)}>
              {r.leader ?? 'its leader, not named yet'}
            </button>
          )}
        </div>
        <div className="col-span-3 sm:col-span-1 sm:order-none order-last"><RegardMeter row={r} meter={view.rules.regard} /></div>
        <div className="flex items-center gap-1.5 justify-self-end">
          <Pill tone={REGARD_TONE[r.word] ?? 'quiet'}>{r.word}</Pill>
          {r.moved && (
            <span className={r.moved === 'up' ? 'text-emerald-400' : 'text-amber-400'} title={MOVED[r.moved]} aria-label={MOVED[r.moved]}>
              {r.moved === 'up' ? '▲' : '▼'}
            </span>
          )}
        </div>
      </div>
      {r.calls > 0 && <div className="text-xs text-amber-400 mt-1 ml-12">Has called in Orion{r.calls > 1 ? ` ${count(r.calls, 'time')}` : ''}.</div>}
      {picking === r.name && <PortraitPicker faction={r.name} has={!!src} onClose={() => setPicking(null)} />}
    </div>
  );
}

/**
 * What each faction makes of the organization (1.80.0), in its word and on a graded meter (1.81.0), with its leader's
 * name and face when the commander has given them. The aligned faction first, then the bay's system.
 */
export function RegardCard({ view, busy, act }: { view: LepusView; busy: boolean; act: TabProps['act'] }) {
  const [picking, setPicking] = useState<string | null>(null);
  return (
    <Card title="Regard" right="what each faction makes of Dark Lepus">
      <div className="divide-y divide-border/60">
        {view.regard.map((r) => <RegardLine key={r.key} r={r} view={view} busy={busy} act={act} picking={picking} setPicking={setPicking} />)}
      </div>
      <More>
        Every job the organization does moves a faction&rsquo;s regard: up with the faction it was for, down with the faction it
        was against. The dot is where a faction stands, the ring where it stood when the day turned, and each notch is one
        job&rsquo;s worth. Work against a faction that is wary of it, or worse, is harder and gets agents picked up more often,
        and such a faction gives it no work; one that wants it stopped may call in Orion. Name a leader as the game shows
        them on the services screen of a station their faction runs, and click a face to give it a picture.
      </More>
    </Card>
  );
}
