import { useEffect, useState } from 'react';
import { duration, fetchVisit, listed, placeOf, useLiveWalk, useOnFoot, when, type ListRow, type MarkLocker, type OnFootSnapshot, type Tally, type TerminalCodes, type Visit, type VisitDetail } from './useOnFoot';
import { TargetChooser } from './TargetPicker';
import { KeyCodes, WalkMap } from './WalkMap';

/**
 * On Foot (1.66.0): what the upgrade you are working toward still needs, and a log of every time on the ground.
 * Everything here is read from the game's own files: the ship locker and backpack for what you hold, the journal
 * for what happened, the surface tracker's breadcrumbs for where you walked.
 */
type Tab = 'visits' | 'totals';

export function OnFootPage() {
  const { data, error, setTarget, markLocker } = useOnFoot();
  const [tab, setTab] = useState<Tab>('visits');
  if (!data) return <div className="text-sm text-muted-foreground">{error ?? 'Reading the on-foot log…'}</div>;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">On Foot</h1>
        <p className="text-sm text-muted-foreground mt-1">
          What you still need to pick up, and every time on the ground: where, the mission, the kills, what you took and used.
        </p>
      </div>

      {error && <div role="alert" className="rounded border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-400">{error}</div>}
      {data.now && <NowCard v={data.now} codes={data.codes ?? null} onMark={markLocker} />}
      <PickupListCard data={data} onPick={setTarget} />

      <div className="flex gap-2 border-b border-border">
        {(['visits', 'totals'] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t === 'visits' ? `Times on the ground (${data.visitsOnFile})` : 'Totals'}
          </button>
        ))}
      </div>
      {tab === 'visits' && <VisitsTab data={data} />}
      {tab === 'totals' && <TotalsTab data={data} />}
    </div>
  );
}

// ===== on foot now =====

const sum = (items: Tally[]): number => items.reduce((n, t) => n + t.count, 0);

/** The visit's lists as one line of counts (1.94.0): what is read in the middle of a fight is the map and the codes. */
function countsLine(v: Visit): string {
  const k = v.kills;
  const logged = k.bounty + k.bonds;
  const kills = k.atLeast > logged ? `at least ${k.atLeast} kills` : logged ? `${logged} ${logged === 1 ? 'kill' : 'kills'} logged` : 'no kills logged';
  const used = sum(v.used) + sum(v.spent) + sum(v.dropped);
  return [
    kills,
    `${sum(v.pickedUp)} picked up${v.stolen > 0 ? ` (${v.stolen} marked stolen)` : ''}`,
    `${sum(v.received)} downloaded or handed over`,
    used ? `${used} used, spent or dropped` : '',
  ].filter(Boolean).join(' · ');
}

/**
 * The visit in progress. Since 1.94.0 it reads top to bottom as it is used on the ground: the mission, the map, the
 * key codes. The lists of what was picked up, downloaded and used are one line of counts until it is tapped ("the
 * iPad UI is very hard to read while it's all kicking off": they stood between the heading and the codes).
 */
function NowCard({ v, codes, onMark }: { v: Visit; codes: TerminalCodes | null; onMark: MarkLocker }) {
  // The live map (1.90.0): only a landing has a position; a walk around a port has none.
  const live = useLiveWalk(v.kind === 'landed');
  const [lists, setLists] = useState(false);
  return (
    <section className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-sky-400">On foot now</span>
        <span className="text-lg font-bold text-foreground">{placeOf(v)}</span>
        {v.faction && <span className="text-sm text-muted-foreground">{[v.faction, v.government, v.economies.join(' / ')].filter(Boolean).join(' · ')}</span>}
        <span className="ml-auto text-xs text-muted-foreground">since {when(v.start)}</span>
      </div>
      <MissionLines v={v} />
      {live && <WalkMap detail={live} here={live.here} earlier={live.earlier} codes={codes} follow />}
      {codes && <KeyCodes codes={codes} onMark={onMark} />}
      <button
        type="button"
        aria-expanded={lists}
        onClick={() => setLists((o) => !o)}
        className="mt-4 flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 rounded border border-border px-3 py-2 text-left text-sm text-foreground hover:bg-muted/30"
      >
        <span>{countsLine(v)}</span>
        <span className="ml-auto text-xs text-muted-foreground">{lists ? 'Hide the lists' : 'Show the lists'}</span>
      </button>
      {lists && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mt-3">
          <Column title="Kills"><KillsText v={v} /></Column>
          <Column title="Picked up">{v.pickedUp.length ? listed(v.pickedUp) : 'Nothing yet'}{v.stolen > 0 && <span className="text-amber-400"> · {v.stolen} marked stolen</span>}</Column>
          <Column title="Downloaded or handed over">{v.received.length ? listed(v.received) : 'Nothing yet'}</Column>
          <Column title="Used and spent">{usedText(v) || 'Nothing yet'}</Column>
        </div>
      )}
    </section>
  );
}

// ===== the pickup list =====

function PickupListCard({ data, onPick }: { data: OnFootSnapshot; onPick: (id: string | null) => void }) {
  const list = data.list;
  const worn = data.worn;
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      {/* The pick, above the chooser, with a way to clear it (1.89.0): the chooser replaced a drop-down of 68 lines. */}
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h2 className="text-sm font-bold text-foreground">Pickup list</h2>
        <span className="text-xs text-muted-foreground">Working toward</span>
        {list ? (
          <>
            <span className="text-sm font-medium text-foreground">{list.target.label}</span>
            <button type="button" onClick={() => onPick(null)} className="rounded border border-border px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground">Clear</button>
            <span className={`text-xs ${list.covered ? 'text-emerald-400' : 'text-amber-400'}`}>
              {list.covered ? 'Everything is in hand' : `${list.missingKinds} of ${list.rows.length} still to find`}
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">nothing picked yet</span>
        )}
      </div>
      <TargetChooser data={data} onPick={onPick} />

      {!list && (
        <div className="text-sm text-muted-foreground">
          <p>Pick an upgrade, a modification or an engineer step, and this lists what it still needs against your ship locker and backpack.</p>
          {data.suggestions.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-3">
              {data.suggestions.map((s) => (
                <button key={s.id} type="button" onClick={() => onPick(s.id)} className="rounded border border-border px-2.5 py-1.5 text-xs text-foreground hover:border-primary/60 text-left">
                  <span className="font-medium">{s.label}</span>
                  <span className="text-muted-foreground"> · {s.why}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {list && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="py-1 pr-3 font-medium">Item</th>
                <th className="py-1 pr-3 font-medium text-right">Need</th>
                <th className="py-1 pr-3 font-medium text-right">Have</th>
                <th className="py-1 pr-3 font-medium text-right">To find</th>
                <th className="py-1 pr-3 font-medium">Where it turns up</th>
                <th className="py-1 font-medium">Where you found it before</th>
              </tr>
            </thead>
            <tbody>
              {list.rows.map((r) => <ListLine key={r.name} r={r} />)}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-muted-foreground mt-3">
        {worn ? <>Wearing: {worn.suit.label}{worn.suit.grade != null ? ` grade ${worn.suit.grade}` : ''}{worn.weapons.length ? `, ${worn.weapons.map((w) => `${w.label}${w.grade != null ? ` grade ${w.grade}` : ''}`).join(', ')}` : ''}. </> : null}
        {data.holdings.kinds} kinds of item held{data.holdings.inBackpack ? `, ${data.holdings.inBackpack} of them in the backpack right now` : ''}
        {data.holdings.lockerAt ? `; ship locker as of ${when(data.holdings.lockerAt)}` : ''}.
        {list && list.target.engineers.length > 0 && <> Applied by {list.target.engineers.join(', ')}.</>}
        {' '}The building codes (CMD, HAB, IND and so on) are the ones on a settlement&rsquo;s buildings.
      </p>
    </section>
  );
}

const CHIP = 'inline-block rounded border border-border px-1.5 py-0.5 text-[11px] leading-none text-foreground';

function ListLine({ r }: { r: ListRow }) {
  const done = r.missing === 0;
  const w = r.where;
  const nothing = !w.lockers.length && !w.ports.length && !w.devices.length && !w.planet.length && !w.other.length;
  return (
    <tr className="border-t border-border/50 align-top">
      <td className="py-1.5 pr-3">
        <span className={done ? 'text-muted-foreground' : 'text-foreground font-medium'}>{r.label}</span>
        {r.kind && <span className="text-[11px] text-muted-foreground"> · {r.kind}</span>}
      </td>
      <td className="py-1.5 pr-3 text-right tabular-nums text-muted-foreground">{r.need}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums text-foreground">
        {r.have}{r.inPack > 0 && <span className="text-[11px] text-sky-400"> ({r.inPack} in backpack)</span>}
      </td>
      <td className={`py-1.5 pr-3 text-right tabular-nums font-semibold ${done ? 'text-emerald-400' : 'text-amber-400'}`}>{done ? '✓' : r.missing}</td>
      <td className="py-1.5 pr-3">
        <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          {w.lockers.length > 0 && <><span>Lockers</span>{w.lockers.map((c) => <span key={`l${c}`} className={CHIP}>{c}</span>)}</>}
          {w.ports.length > 0 && <><span>Data ports</span>{w.ports.map((c) => <span key={`p${c}`} className={CHIP}>{c}</span>)}</>}
          {w.devices.length > 0 && <><span>Devices</span>{w.devices.map((c) => <span key={`d${c}`} className={CHIP}>{c}</span>)}</>}
          {[...w.planet, ...w.other].length > 0 && <span>{[...w.planet, ...w.other].join(', ')}</span>}
          {nothing && <span>no place on file</span>}
        </div>
      </td>
      <td className="py-1.5 text-xs text-muted-foreground">
        {r.foundAt.length ? r.foundAt.map((f) => `${f.place}${f.count > 1 ? ` (${f.count})` : ''}`).join(', ') : '—'}
      </td>
    </tr>
  );
}

// ===== the log =====

function Column({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-0.5">{title}</div>
      <div className="text-sm text-foreground">{children}</div>
    </div>
  );
}

function KillsText({ v }: { v: Visit }) {
  const k = v.kills;
  if (!k.bounty && !k.bonds && !k.atLeast) return <>None logged</>;
  return (
    <>
      {k.bounty > 0 && <span>{k.bounty} with a bounty: {listed(k.byType)}</span>}
      {k.bonds > 0 && <span>{k.bounty > 0 ? ' · ' : ''}{k.bonds} combat {k.bonds === 1 ? 'bond' : 'bonds'}</span>}
      {k.atLeast > k.bounty + k.bonds && <span className="block text-xs text-muted-foreground">At least {k.atLeast} in all: the mission counted its own before the target was met.</span>}
    </>
  );
}

const usedText = (v: Visit): string => [v.used.length ? `Used ${listed(v.used)}` : '', v.spent.length ? `spent ${listed(v.spent)}` : '', v.dropped.length ? `dropped ${listed(v.dropped)}` : ''].filter(Boolean).join(' · ');

function MissionLines({ v }: { v: Visit }) {
  if (!v.missions.length) return null;
  return (
    <div className="mt-2 space-y-0.5">
      {v.missions.map((m) => (
        <div key={m.id} className="text-sm">
          <span className="text-foreground">{m.title}</span>
          <span className="text-muted-foreground"> · for {m.faction ?? 'an unnamed faction'}</span>
          {m.targetMetHere && <span className="text-emerald-400"> · target met here{m.returnTo ? `, return to ${m.returnTo}` : ''}</span>}
          <span className="text-muted-foreground"> · {m.status}</span>
          {m.materials.length > 0 && <span className="text-muted-foreground"> · paid {m.materials.map((x) => `${x.count} × ${x.label}`).join(', ')}</span>}
        </div>
      ))}
    </div>
  );
}

function VisitsTab({ data }: { data: OnFootSnapshot }) {
  if (!data.visits.length) {
    return <p className="text-sm text-muted-foreground">Nothing on file yet. A landing beside a settlement, or anything done on foot at a port, shows here.</p>;
  }
  return (
    <div className="space-y-3">
      {data.visits.map((v) => <VisitCard key={v.id} v={v} />)}
      <p className="text-xs text-muted-foreground">
        {data.visitsOnFile > data.visits.length ? `Showing the latest ${data.visits.length} of ${data.visitsOnFile}. ` : ''}
        {data.quietWalks > 0 ? `${data.quietWalks} walks around a port where nothing was taken or shot at are left out. ` : ''}
        A kill that pays no bounty leaves nothing in the journal, so kill counts are a floor, never a total.
      </p>
    </div>
  );
}

function VisitCard({ v }: { v: Visit }) {
  const [open, setOpen] = useState(false);
  const flags = [v.kind === 'docked' ? 'at a port' : v.onPad ? 'on the settlement’s pad' : 'landed', v.taxi ? 'by taxi' : '', v.usedSrv ? 'used the SRV' : '', v.died ? 'died here' : '', v.cut ? 'game closed on the ground' : ''].filter(Boolean);
  return (
    <article className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold text-foreground">{placeOf(v)}</h3>
        {v.faction && <span className="text-sm text-muted-foreground">{[v.faction, v.government, v.economies.join(' / ')].filter(Boolean).join(' · ')}</span>}
        <span className="ml-auto text-xs text-muted-foreground">{when(v.start)} · {duration(v.seconds)}</span>
      </div>
      <div className="text-xs text-muted-foreground mt-0.5">
        {[v.body, ...flags].filter(Boolean).join(' · ')}
        {v.suit && <> · {v.suit.label}{v.weapons.length ? `, ${v.weapons.map((w) => w.label).join(', ')}` : ''}</>}
      </div>
      <MissionLines v={v} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mt-3">
        <Column title="Kills"><KillsText v={v} /></Column>
        <Column title="Picked up">{v.pickedUp.length ? listed(v.pickedUp) : 'Nothing'}{v.stolen > 0 && <span className="text-amber-400"> · {v.stolen} marked stolen</span>}</Column>
        <Column title="Downloaded or handed over">{v.received.length ? listed(v.received) : 'Nothing'}</Column>
        <Column title="Used and spent">{usedText(v) || 'Nothing'}</Column>
      </div>
      {v.kind === 'landed' && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen((o) => !o)} className="rounded border border-border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground">
            {open ? 'Hide the walk' : 'Show the walk'}
          </button>
          {open && <VisitWalk id={v.id} />}
        </div>
      )}
    </article>
  );
}

// ===== the walk =====

function VisitWalk({ id }: { id: string }) {
  const [detail, setDetail] = useState<VisitDetail | null | 'loading'>('loading');
  useEffect(() => {
    let alive = true;
    void fetchVisit(id).then((d) => { if (alive) setDetail(d); });
    return () => { alive = false; };
  }, [id]);
  if (detail === 'loading') return <p className="text-xs text-muted-foreground mt-2">Reading the track…</p>;
  if (!detail || (!detail.points.length && !detail.marks.length)) return <p className="text-xs text-muted-foreground mt-2">No position was recorded for this visit.</p>;
  return <WalkMap detail={detail} />;
}

// ===== totals =====

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/20 p-3 text-center">
      <div className="text-2xl font-bold text-foreground tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground mt-1">{label}</div>
    </div>
  );
}

function TallyList({ title, items, empty }: { title: string; items: Tally[]; empty: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <h3 className="text-sm font-bold text-foreground mb-2">{title}</h3>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
        <ul className="space-y-0.5 text-sm">
          {items.slice(0, 14).map((t) => (
            <li key={t.label} className="flex justify-between gap-3">
              <span className="text-foreground truncate">{t.label}</span>
              <span className="tabular-nums text-muted-foreground">{t.count}</span>
            </li>
          ))}
          {items.length > 14 && <li className="text-xs text-muted-foreground">and {items.length - 14} more</li>}
        </ul>
      )}
    </div>
  );
}

function TotalsTab({ data }: { data: OnFootSnapshot }) {
  const t = data.totals;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Tile label="Landings on foot" value={String(t.landings)} />
        <Tile label="Places walked" value={String(t.places)} />
        <Tile label="Time on the ground" value={duration(t.seconds)} />
        <Tile label="Kills with a bounty" value={String(t.bountyKills)} />
        <Tile label="On-foot missions completed" value={`${t.missions.completed} of ${t.missions.accepted}`} />
        <Tile label="Deaths on foot" value={String(t.deaths)} />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <TallyList title="Bounty kills by type" items={t.killsByType} empty="None logged." />
        <TallyList title="Picked up" items={t.pickedUp} empty="Nothing yet." />
        <TallyList title="Downloaded or handed over" items={t.received} empty="Nothing yet." />
        <TallyList title="Consumables used" items={t.used} empty="Nothing yet." />
      </div>
      <p className="text-xs text-muted-foreground">
        Counted from every journal the app can read. Kills are the ones that paid a bounty{t.bonds ? `, plus ${t.bonds} combat bonds` : ''}: the game logs nothing for the rest.
        Recipes: {data.source.recipes}. Item names: {data.source.names}.
      </p>
    </div>
  );
}
