import { useState } from 'react';
import type { FitLine, ShipView, TabProps } from './types';
import { BTN, BTN_QUIET, Backdrop, CONDITION_TONE, Card, Coins, FIELD, HullArt, Meter, More, Pill, StatusPill, WrenchGlyph, coins, count, salvage } from './ui';
import { useDateOf } from './calendar';

const TIERS = ['Entry tier', 'Second tier', 'Third tier', 'Top tier'];

/** How much of its lift a ship has, in the state it is in (1.78.0). */
const LIFT_WORDS: Record<'full' | 'half' | 'none', string> = {
  full: 'raises the ceiling',
  half: 'worn: half its ceiling',
  none: 'damaged: no ceiling until repaired',
};
/** What each line of fittings does, in words: the FAQ has the figures. */
const LINE_HINT: Record<FitLine, string> = {
  speed: 'Getting in and out goes cleaner, and the ship raises the ceiling on it further.',
  arms: 'A bad way out does less to the ship and everyone aboard, the ship wears less on every mission, and the two combat ship jobs go better.',
};

/**
 * Tally marks (1.79.0): a bar for every ten missions, the fifth struck across the four before it, as a tally is kept
 * by hand. They sit in a quiet chip the height of the plaudits beside it, in the muted text colour, and the chip is
 * only as wide as the marks in it (1.84.0): the strip was a fixed width for each group of five, so a ship with one
 * bar showed a bright stroke with blank space after it, which read as a stray cursor.
 */
const TALLY = { height: 11, step: 4, edge: 1.5, gap: 4, stroke: 1.5 };
function Tally({ bars, title }: { bars: number; title: string }) {
  const groups: { n: number; x: number; width: number }[] = [];
  let width = 0;
  for (let left = bars; left > 0; left -= 5) {
    const n = Math.min(5, left);
    const span = 2 * TALLY.edge + (Math.min(n, 4) - 1) * TALLY.step;
    if (groups.length) width += TALLY.gap;
    groups.push({ n, x: width, width: span });
    width += span;
  }
  const h = TALLY.height;
  return (
    <span title={title} className="inline-flex shrink-0 items-center rounded border border-border px-1.5 py-0.5 text-muted-foreground">
      <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={title} className="block">
        {groups.map((g, i) => (
          <g key={i} stroke="currentColor" strokeWidth={TALLY.stroke} strokeLinecap="round">
            {Array.from({ length: Math.min(g.n, 4) }, (_, k) => <line key={k} x1={g.x + TALLY.edge + k * TALLY.step} y1={1} x2={g.x + TALLY.edge + k * TALLY.step} y2={h - 1} />)}
            {g.n === 5 && <line x1={g.x + 0.75} y1={h - 2.5} x2={g.x + g.width - 0.75} y2={2.5} />}
          </g>
        ))}
      </svg>
    </span>
  );
}

/** Levels as small bars. */
function Pips({ level, max }: { level: number; max: number }) {
  return (
    <span className="inline-flex shrink-0 gap-1" aria-label={`Level ${level} of ${max}`}>
      {Array.from({ length: max }, (_, i) => <span key={i} className={`h-2 w-4 rounded-sm ${i < level ? 'bg-primary' : 'bg-muted'}`} />)}
    </span>
  );
}

/** The hangar: every ship, the state it is in, and the yard. */
export function HangarTab({ view, busy, act }: TabProps) {
  const { bay, rules } = view;
  const [hull, setHull] = useState(rules.hulls[0]?.id ?? '');
  const [name, setName] = useState('');
  if (!bay) return <Card title="Hangar"><p className="text-sm text-muted-foreground">The hangar comes with Bay 42a.</p></Card>;
  const chosen = rules.hulls.find((h) => h.id === hull);
  const atBay = bay.docked;
  const short = !!chosen && view.coins < chosen.price;
  const buy = async () => { await act({ type: 'buyShip', hull, name }); setName(''); };
  const b = bay.berths;
  return (
    <div className="space-y-4">
      <Backdrop slot="hangar" />
      <Card title="Hangar" right={`${b.used} of ${b.total} berths`}>
        {view.ships.length === 0
          ? <p className="text-sm text-muted-foreground">No ships yet. A recruit brings the hull that fits their work.</p>
          : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{view.ships.map((x) => <ShipCard key={x.id} ship={x} view={view} busy={busy} act={act} />)}</div>}
        {/* What the hangar holds and how ships wear, behind a click (1.77.0). */}
        <More>
          <p>
            The bay&rsquo;s own pad holds {b.bayBerths} hulls of the entry tier.{' '}
            {b.runners
              ? `${b.runners === 1 ? 'The Operation Runner adds' : 'The two Operation Runners add'} ${b.runnerBerths} berths for a hull of any tier; ${b.higher} of them hold one above the entry tier.`
              : 'Anything bigger needs an Operation Runner: the first level of the ships track, on the Bay 42a tab.'}
            {' '}A mission wears every ship it takes, three times over when the mission fails, and a way out that goes wrong can damage one. A ship in poor condition can still be sent, at worse odds.
          </p>
          <p className="mt-1.5">
            A ship one agent has flown on six missions becomes theirs. They fly it a little better and steadier, and like to; they mind someone else
            flying it or bringing it home hurt, and if it is destroyed they want revenge on whoever did it.
          </p>
          <p className="mt-1.5">
            A higher tier, kept in good shape, raises the best a team can hope for getting in and out, and on ship work the job itself; worn, it raises
            half as much, and damaged nothing until it is repaired. A higher tier is also harder to destroy.
          </p>
          <p className="mt-1.5">
            Fittings tailor a ship to its work, two levels in all. Heat sinks and thrusters get a team in and out cleaner, and raise that ceiling further.
            Shields and weapons soften a bad way out for the ship and everyone aboard, wear the ship less on every mission, and help on the two combat
            ship jobs. A level taken out gets nothing back.
          </p>
        </More>
      </Card>

      <Card title="The yard" right="a hull costs coins">
        {atBay ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {chosen && <HullArt hull={chosen.id} role={chosen.role} tier={chosen.tier} size={44} title={chosen.name} />}
              <select className={FIELD} value={hull} onChange={(e) => setHull(e.target.value)} aria-label="Hull to buy">
                {TIERS.map((label, tier) => (
                  <optgroup key={label} label={`${label} · ${coins(rules.hulls.find((h) => h.tier === tier)?.price ?? 0)}`}>
                    {rules.hulls.filter((h) => h.tier === tier).map((h) => <option key={h.id} value={h.id}>{h.name} · {h.roleLabel}, {count(h.seats, 'seat')}</option>)}
                  </optgroup>
                ))}
              </select>
              <input className={`${FIELD} w-44`} placeholder="name (or leave it to the yard)" value={name} maxLength={28} onChange={(e) => setName(e.target.value)} aria-label="Name for the new ship" />
              <button type="button" className={BTN} disabled={busy || short || !chosen || !!chosen.blocked} onClick={() => void buy()}>Buy for <Coins n={chosen?.price ?? 0} /></button>
              {chosen?.blocked && <span className="text-xs text-amber-400">{chosen.blocked}</span>}
              {!chosen?.blocked && short && <span className="text-xs text-amber-400">Not enough coins.</span>}
            </div>
            {chosen && (
              <p className="text-xs text-muted-foreground mt-2">
                {chosen.cleanTicks
                  ? `A ${chosen.tierName}-tier hull waits ${count(chosen.cleanTicks, 'daily tick')} while its title is cleaned; a coin or ${salvage(rules.prices.rushCleanSalvage)} takes a tick off.`
                  : 'An entry-tier hull is ready at once.'}
                {' '}{chosen.tier > 0 ? 'Its tier adds to the odds wherever it is flown: on the way in and out when it suits the approach, and on a mission that wants its kind of hull.' : ''}
                {chosen.flashy ? ' A hull this fine draws attention: a degree of heat for whoever flies it, and a little exposure for the bay, every mission.' : ''}
              </p>
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">Hulls are bought while docked at Bay 42a.</p>
        )}
      </Card>
    </div>
  );
}

function ShipCard({ ship, view, busy, act }: TabProps & { ship: ShipView }) {
  const [name, setName] = useState<string | null>(null); // null while not renaming
  const [sure, setSure] = useState(false);
  const [record, setRecord] = useState(false);
  const dateOf = useDateOf();
  const [taking, setTaking] = useState<FitLine | null>(null); // a level of a fitting to take out, asked for twice
  const atBay = !!view.bay?.docked;
  const { prices } = view.rules;
  const save = () => {
    const next = (name ?? '').trim();
    setName(null);
    if (next && next !== ship.name) void act({ type: 'renameShip', shipId: ship.id, name: next });
  };
  const idle = ship.status === 'ready';
  return (
    <div className={`rounded border bg-muted/20 p-3 ${ship.band === 'damaged' || ship.band === 'failing' ? 'border-red-400/40' : 'border-border'}`}>
      <div className="flex items-center gap-3">
        <HullArt hull={ship.hull} role={ship.role} tier={ship.tier} size={56} title={ship.hullName} />
        <div className="min-w-0 flex-1 flex flex-wrap items-baseline justify-between gap-2">
          {name === null
            ? <span className="font-medium text-foreground">{ship.name}{ship.nickname ? <span className="font-normal text-muted-foreground">, &ldquo;{ship.nickname}&rdquo;</span> : null}</span>
            : <input autoFocus className={`${FIELD} w-40`} value={name} maxLength={28} aria-label={`New name for ${ship.name}`} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setName(null); }} />}
          <span className="flex flex-wrap gap-1">
            {ship.owner && <Pill tone="info" title={`${ship.owner} has flown it on enough missions that it is theirs.`}>{ship.owner}&rsquo;s ship</Pill>}
            <StatusPill status={ship.status} readyInSeconds={ship.readyInSeconds} ship note={ship.status === 'cleaning' ? `title clean in ${count(ship.cleanTicks, 'daily tick')}` : undefined} />
          </span>
        </div>
      </div>
      <div className="text-xs text-muted-foreground">
        {ship.hullName} · {ship.tierName} tier · {ship.roleLabel} · {count(ship.seats, 'seat')}{ship.flashy ? ' · draws attention' : ''}
      </div>
      <div className="mt-2">
        <div className="flex items-baseline justify-between text-xs mb-1">
          <span className="text-muted-foreground">Condition</span>
          <Pill tone={CONDITION_TONE[ship.band]}>{ship.band} · {ship.condition}%</Pill>
        </div>
        <Meter value={ship.condition} max={100} tone={CONDITION_TONE[ship.band]} label={`${ship.name} condition`} />
      </div>
      <div className="text-[11px] text-muted-foreground mt-2">
        {count(ship.missions, 'mission')} flown{ship.flownMostBy ? ` · most by ${ship.flownMostBy.name}` : ''}{ship.broughtBy ? ` · came with ${ship.broughtBy}` : ''}
        {ship.repairs ? ` · repaired ${ship.repairs === 1 ? 'once' : `${ship.repairs} times`}` : ''}
      </div>
      {(ship.tally > 0 || ship.plaudits.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 mt-1.5">
          {ship.tally > 0 && <Tally bars={ship.tally} title={`${count(ship.missions, 'mission')} flown: a bar for every ten`} />}
          {ship.plaudits.map((p) => <Pill key={p.id} tone="info" title={`${p.text} ${dateOf(p.day)}.`}>{p.name}</Pill>)}
        </div>
      )}
      {ship.story.length > 0 && (
        <div className="mt-1.5">
          <button type="button" aria-expanded={record} onClick={() => setRecord((v) => !v)} className="text-[11px] text-muted-foreground hover:text-foreground hover:underline underline-offset-2">
            {record ? '▾' : '▸'} Its record ({ship.story.length})
          </button>
          {record && (
            <div className="mt-1 max-h-48 space-y-0.5 overflow-y-auto pr-1">
              {ship.story.map((e, i) => (
                <div key={`${i}:${e.day}`} className="text-xs">
                  <span className="text-muted-foreground/70">{dateOf(e.day)} </span>
                  <span className="text-muted-foreground">{e.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="mt-2 pt-2 border-t border-border/50 space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="uppercase tracking-wide">Fittings</span>
          <span>
            {ship.fit.speed + ship.fit.arms} of {view.rules.fittings.capacity} levels
            {ship.lift ? <> · <span className={ship.lift === 'full' ? 'text-emerald-400' : 'text-amber-400'}>{LIFT_WORDS[ship.lift]}</span></> : null}
          </span>
        </div>
        {view.rules.fittings.lines.map((line) => {
          const level = ship.fit[line.id];
          const next = ship.fitting[line.id];
          return (
            <div key={line.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-40 shrink-0 text-muted-foreground" title={LINE_HINT[line.id]}>{line.name}</span>
              <Pips level={level} max={view.rules.fittings.max} />
              {atBay && idle && next.price != null && (
                // The two ways to pay for a level stay side by side (1.84.0): "or 1 coin" no longer wraps to a line of its own.
                <span className="inline-flex shrink-0 flex-nowrap items-center gap-2 whitespace-nowrap">
                  <button type="button" className={BTN_QUIET} disabled={busy || view.salvage < next.price} onClick={() => act({ type: 'fitShip', shipId: ship.id, line: line.id })}>Level {level + 1} · {salvage(next.price)}</button>
                  <button type="button" className={BTN_QUIET} disabled={busy || view.coins < prices.inPlaceOfSalvage} title="A coin in place of the salvage." onClick={() => act({ type: 'fitShip', shipId: ship.id, line: line.id, with: 'coin' })}>or <Coins n={prices.inPlaceOfSalvage} /></button>
                </span>
              )}
              {atBay && idle && level > 0 && (taking === line.id
                ? (
                  <>
                    <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => { setTaking(null); void act({ type: 'unfitShip', shipId: ship.id, line: line.id }); }}>Take a level out: nothing comes back</button>
                    <button type="button" className={BTN_QUIET} onClick={() => setTaking(null)}>Keep it</button>
                  </>
                )
                : <button type="button" className={`${BTN_QUIET} opacity-70`} disabled={busy} onClick={() => setTaking(line.id)}>Take one out</button>)}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {name === null && <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => setName(ship.name)}>Rename</button>}
        {atBay && idle && ship.repairCost > 0 && (
          <>
            <button type="button" className={`${BTN_QUIET} inline-flex items-center gap-1.5`} disabled={busy || view.salvage < ship.repairCost} onClick={() => act({ type: 'repairShip', shipId: ship.id })}><WrenchGlyph /> Repair · {salvage(ship.repairCost)}</button>
            <button type="button" className={`${BTN_QUIET} inline-flex items-center gap-1.5`} disabled={busy || view.coins < prices.inPlaceOfSalvage} title="A coin in place of the salvage." onClick={() => act({ type: 'repairShip', shipId: ship.id, with: 'coin' })}><WrenchGlyph /> or <Coins n={prices.inPlaceOfSalvage} /></button>
          </>
        )}
        {atBay && ship.status === 'cleaning' && (
          <>
            <button type="button" className={BTN_QUIET} disabled={busy || view.salvage < prices.rushCleanSalvage} onClick={() => act({ type: 'rushClean', shipId: ship.id, with: 'salvage' })}>A tick sooner · {salvage(prices.rushCleanSalvage)}</button>
            <button type="button" className={BTN_QUIET} disabled={busy || view.coins < prices.inPlaceOfSalvage} title="A coin in place of the salvage." onClick={() => act({ type: 'rushClean', shipId: ship.id, with: 'coin' })}>or <Coins n={prices.inPlaceOfSalvage} /></button>
          </>
        )}
        {atBay && (idle || ship.status === 'cleaning') && (sure
          ? (
            <>
              <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => { setSure(false); void act({ type: 'scrapShip', shipId: ship.id }); }}>Scrap {ship.name} for {salvage(ship.scrapValue)}</button>
              <button type="button" className={BTN_QUIET} onClick={() => setSure(false)}>Keep it</button>
            </>
          )
          : <button type="button" className={`${BTN_QUIET} opacity-70`} disabled={busy} onClick={() => setSure(true)}>Scrap</button>)}
      </div>
    </div>
  );
}
