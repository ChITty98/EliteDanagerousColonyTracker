import { useState, type ReactNode } from 'react';
import type { BayView, LepusView, TabProps, TrackView } from './types';
import { RegardCard } from './Regard';
import { BTN, BTN_QUIET, Backdrop, Card, Coins, EXPOSURE_TONE, Meter, More, Pill, called, coins, count, salvage } from './ui';
import { MemorialRow, scoreWords } from './Memorial';
import { KeeperFace, MasterFacePick, readerFace } from './KeeperFace';
import { LegendMeter, PastRuns } from './Reckoning';
import { useDateOf } from './calendar';

/**
 * Bay 42a itself (1.76.0 layout): its master, how exposed it is and where everyone sleeps, a line each, with the
 * explanations folded away; its eight tracks of levels, a line each; and the wall.
 */
export function BayPanelTab({ view, busy, act }: TabProps) {
  const { bay } = view;
  if (!bay) {
    return (
      <div className="space-y-4">
        <Card title="Bay 42a"><p className="text-sm text-muted-foreground">Not bought yet. The Board tab says what it takes.</p></Card>
        {view.wall.length > 0 && <WallCard view={view} />}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <Backdrop slot="training" />
      <BayCard bay={bay} view={view} busy={busy} act={act} />
      {view.regard.length > 0 && <RegardCard view={view} busy={busy} act={act} />}
      <LevelsCard bay={bay} view={view} busy={busy} act={act} />
      {view.wall.length > 0 && <WallCard view={view} />}
    </div>
  );
}

/** One labelled line of the bay's card. */
function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3 py-1">
      <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">{children}</div>
    </div>
  );
}

function BayCard({ bay, view, busy, act }: TabProps & { bay: BayView }) {
  const [sure, setSure] = useState(false);
  const e = bay.exposure;
  const m = bay.master;
  const r = bay.read;
  const l = bay.lodging;
  const now = l.rooms[l.level];
  const next = l.rooms[l.level + 1];
  const coin = view.rules.prices.inPlaceOfSalvage;
  const housed = view.agents.filter((a) => a.home).length;
  const hot = view.agents.filter((a) => a.heat >= view.rules.heat.coverupAt).length;
  const legend = view.legend;
  const hunt = view.hunt;
  const pressing = hunt && (hunt.stage === 'door' || hunt.stage === 'here');
  return (
    <Card title="The bay">
      {bay.closed && <p className="mb-2 text-sm text-amber-400">Dark Lepus has gone to ground: Bay 42a is closed. Everything here is as it stood.</p>}
      <div className="divide-y divide-border/60">
        {/* Dark Lepus's name, and Orion's hunt for it (1.85.0): a meter with no figures, and the keeper's word. */}
        <Line label="Legend">
          <span className="w-36 sm:w-56"><LegendMeter legend={legend} /></span>
          <span className="text-foreground">Dark Lepus is {legend.name}</span>
        </Line>
        {hunt && (
          <Line label="Orion">
            <span className="inline-flex items-center gap-2">
              <KeeperFace look={null} words="The keeper" size={32} fallback={null} />
              <Pill tone={pressing ? 'bad' : hunt.stage === 'close' ? 'warn' : 'quiet'}>{hunt.word}</Pill>
            </span>
            <span className="text-xs text-foreground/90">&ldquo;{hunt.says}&rdquo;</span>
            {hunt.trail && (
              <button type="button" className={BTN_QUIET} disabled={busy || !hunt.trail.can} title={hunt.trail.blocked ?? 'The keeper lays a false trail. Each one buys less than the last.'} onClick={() => act({ type: 'falseTrail' })}>
                Lay a false trail · <Coins n={hunt.trail.coins} />
              </button>
            )}
            {hunt.trail && hunt.trail.laid > 0 && <span className="text-xs text-muted-foreground">{count(hunt.trail.laid, 'false trail')} laid</span>}
          </Line>
        )}
        <Line label="Master">
          {m.keeper ? (
            <span className="inline-flex items-center gap-2">
              <KeeperFace look={null} words="The keeper" size={32} fallback={null} />
              <span className="text-foreground">The keeper <span className="text-muted-foreground">· no lift</span></span>
            </span>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-2">
              {/* The master's two faces (1.88.0): the game keeps no gender for anyone, so the commander picks the picture. */}
              <MasterFacePick master={m} busy={busy} act={act} size={32} />
              <span className="text-foreground">
                {called(m.name, m.nickname)}, {m.rankName} in {m.skillName}
                <span className="text-muted-foreground"> · everyone works a rank higher in {m.skillName}</span>
              </span>
              {!m.face && <span className="text-xs text-muted-foreground">tap a face to show {m.name} with it</span>}
            </span>
          )}
          <span className="text-xs text-muted-foreground">reads a team: <span className="text-foreground">{r.grade}</span></span>
        </Line>
        {bay.shut && (
          <Line label="Dark">
            <span className="text-xs text-amber-400">{bay.shut}</span>
          </Line>
        )}
        <Line label="Exposure">
          <span className="w-36 sm:w-56"><Meter value={e.value} max={100} tone={EXPOSURE_TONE[e.band]} label="Bay 42a's exposure" /></span>
          <Pill tone={EXPOSURE_TONE[e.band]}>{e.band} · {e.value} of 100</Pill>
          {bay.dark ? (
            <span className="text-xs text-amber-400">Dark for {count(bay.dark.ticksLeft, 'more daily tick')}</span>
          ) : sure ? (
            <>
              <button type="button" className={BTN} disabled={busy || !bay.canGoDark} onClick={() => { setSure(false); void act({ type: 'goDark' }); }}>Go dark now</button>
              <button type="button" className={BTN_QUIET} onClick={() => setSure(false)}>Stay open</button>
              <span className="text-xs text-muted-foreground">Down to {Math.round(e.value * (1 - bay.darkCut / 100))}, shut for {count(bay.darkTicks, 'daily tick')}.</span>
            </>
          ) : (
            <button type="button" className={BTN_QUIET} disabled={busy || !bay.canGoDark} onClick={() => setSure(true)}>Go dark</button>
          )}
        </Line>
        <Line label="Lodging">
          <span className="text-foreground">{now.name} <span className="text-muted-foreground">· rest {now.rest} a night</span></span>
          {next ? (
            <>
              <button type="button" className={BTN_QUIET} disabled={busy || !bay.docked || bay.closed || view.salvage < next.price} onClick={() => act({ type: 'fitOut' })}>Fit out {next.name.toLowerCase()} · {salvage(next.price)}</button>
              <button type="button" className={BTN_QUIET} disabled={busy || !bay.docked || bay.closed || view.coins < coin} title="A coin in place of the salvage." onClick={() => act({ type: 'fitOut', with: 'coin' })}>or <Coins n={coin} /></button>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">as good as they get</span>
          )}
          {housed > 0 && <span className="text-xs text-muted-foreground">{count(housed, 'residence')}</span>}
        </Line>
      </div>
      {e.band === 'critical' && <p className="text-sm text-red-400 mt-2">Bay 42a is close to being found. Go dark, or get a cover-up done, before it is.</p>}
      {(e.value >= e.coverupAt || hot > 0) && (
        <p className="text-xs text-amber-400 mt-2">
          A cover-up is on the board{hot > 0 ? ` (${count(hot, 'agent is', 'agents are')} running hot)` : ''}: winning it cools every agent and takes a good piece off the bay&rsquo;s exposure.
        </p>
      )}
      {!bay.docked && <p className="text-xs text-muted-foreground mt-2">Going dark and fitting out are done while docked at Bay 42a.</p>}
      <More>
        <div className="space-y-2">
          <p>
            <span className="text-foreground">The legend</span> is Dark Lepus&rsquo;s name, and it only grows: every mission your agents win adds to it, a riskier or
            higher one more, a cover-up nothing. It climbs from {legend.tiers.map((t) => t.name).join(', to ')}.
          </p>
          <p>
            <span className="text-foreground">Orion&rsquo;s hunt</span> closes in with every bay action, slowest while the bay&rsquo;s exposure is low, and when a faction
            calls Orion in. Only the keeper says how near it is. Once Orion is on the trail the keeper can lay a false trail for a coin, each buying less than the last.
            When the hounds find the door, the reckoning comes at your next dock here: at the legend&rsquo;s top Dark Lepus is untouchable and the bay carries on;
            below it, Dark Lepus goes to ground and the bay closes. Either way the run&rsquo;s score is counted then, once.
          </p>
          {!view.final && (view.past ?? []).length > 0 && <PastRuns runs={view.past ?? []} />}
          <p>
            <span className="text-foreground">Exposure</span> is how close Bay 42a is to being found. A failed mission raises it most, and more when the work was high profile;
            an agent who is picked up, one who talks while held, and a hull that draws attention all add to it. It eases a little each daily tick.
            At 100 the bay is found: the roster scatters and the hangar is seized. Your coins and your salvage stay yours.
          </p>
          <p>
            <span className="text-foreground">Going dark</span> shuts the bay for {count(bay.darkTicks, 'daily tick')} and takes {bay.darkCut}% off its exposure:
            no board, no teams sent and no training until it reopens. Teams already out still come home.
          </p>
          <p>
            <span className="text-foreground">Lodging.</span> A mission tires whoever goes, and only a night&rsquo;s sleep (the daily tick) takes it off. A day with no mission counts as
            {l.dayOff === 2 ? ' two nights' : ` ${l.dayOff} nights`}. A tired agent works a rank below themselves; a worn-out one, two. An ambitious agent also expects lodging
            to match their record, and sours when it does not. What a night takes off: {l.rooms.map((x) => `${x.name.toLowerCase()} ${x.rest}`).join(', ')}, and a residence all of it.
            A fit-out is for everyone, once.
          </p>
          <p>
            <span className="text-foreground">A residence</span> on the station is for one agent at a time, for {coins(view.rules.prices.residence)}, on their card in the Agents tab.
            A quiet address cools them two degrees a night and keeps their heat off the bay: an agent still running at five degrees or more after the night, asleep in the den&rsquo;s
            own rooms, adds a point to its exposure. A fine address lifts their mood every day and withdraws notice, and adds a point of exposure a day itself.
          </p>
          <p>
            <span className="text-foreground">The master.</span>{' '}
            {m.keeper
              ? 'The keeper holds the role for now, and lends no lift. A veteran who stands down can be made master: every agent then works a rank higher in the master’s best skill.'
              : `Every agent works a rank higher in ${m.skillName} while ${m.name} holds the role.`}{' '}
            What you are told of a team&rsquo;s chances is the master&rsquo;s word on it, never a figure, and the word can be wrong. It goes from rough to fair, good and sharp:
            a veteran as master reads better than the keeper, and each level of the Intel and roster track sharpens it. The read of a mission is set when it goes on the board
            and does not change while it is there.
          </p>
        </div>
      </More>
    </Card>
  );
}

function Pips({ level, max }: { level: number; max: number }) {
  return (
    <span className="inline-flex shrink-0 gap-1" aria-label={`Level ${level} of ${max}`}>
      {Array.from({ length: max }, (_, i) => <span key={i} className={`h-2 w-4 rounded-sm ${i < level ? 'bg-primary' : 'bg-muted'}`} />)}
    </span>
  );
}

/** One track on one line: what it does now and the next level's price. A click opens what the next level does, and who runs it. */
function TrackRow({ t, master, busy, act }: { t: TrackView; master: BayView['master']; busy: boolean; act: TabProps['act'] }) {
  const who = readerFace(t.suggestsBy, master);   // the keeper's face, or the master's once one is picked (1.88.0)
  const [open, setOpen] = useState(false);
  const next = t.price != null ? t.lines[t.level + 1] : null;
  return (
    <div className="py-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-3 text-left hover:text-foreground">
          <span className="w-2 text-[10px] text-muted-foreground" aria-hidden="true">{open ? '▾' : '▸'}</span>
          <span className="w-28 shrink-0 text-sm font-medium text-foreground sm:w-36">{t.name}</span>
          <Pips level={t.level} max={t.max} />
          <span className="min-w-0 flex-1 text-xs text-foreground/90">{t.lines[t.level]}</span>
        </button>
        {t.price != null ? (
          <button type="button" className={BTN_QUIET} disabled={busy || !t.canBuy} title={next ? `Next: ${next}` : undefined} onClick={() => act({ type: 'buyLevel', track: t.id })}>
            Level {t.level + 1} · <Coins n={t.price} />
          </button>
        ) : (
          <span className="text-[11px] text-muted-foreground">top level</span>
        )}
        {t.reason && <span className="text-[11px] text-amber-400">{t.reason}</span>}
      </div>
      {/* Whoever is master suggests this track while the bay is running into what it can do (1.84.2): said in their own words. */}
      {t.suggests && (
        <div className="ml-5 mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          {who && <KeeperFace who={who} look={null} words={t.suggestsBy ?? 'The keeper'} size={22} fallback={null} />}
          <span>{t.suggestsBy}: <span className="text-foreground/90">&ldquo;{t.suggests}&rdquo;</span></span>
        </div>
      )}
      {open && (
        <div className="ml-5 mt-1 space-y-0.5 text-xs text-muted-foreground">
          <div>{next ? <>Next: <span className="text-foreground/90">{next}</span></> : 'At its top level.'}</div>
          <div>Run by {t.runBy}.</div>
        </div>
      )}
    </div>
  );
}

function LevelsCard({ bay, busy, act }: TabProps & { bay: BayView }) {
  const bought = bay.tracks.reduce((n, t) => n + t.level, 0);
  return (
    <Card title="Levels" right={`${bought} of ${bay.tracks.length * 3} bought · paid in coins${bay.docked ? '' : ' · bought while docked at Bay 42a'}`}>
      <div className="divide-y divide-border/60">
        {bay.tracks.map((t) => <TrackRow key={t.id} t={t} master={bay.master} busy={busy} act={act} />)}
      </div>
    </Card>
  );
}

const WALL_WORD: Record<string, string> = { agent: 'killed', ship: 'destroyed', left: 'left', retired: 'stood down', bay: 'found' };

function WallCard({ view }: { view: LepusView }) {
  const dateOf = useDateOf();
  return (
    <Card title="The wall" right="who and what is gone, and how">
      <div className="space-y-1 divide-y divide-border/40">
        {view.wall.map((w, i) => {
          if (w.kind === 'agent' && w.memorial) return <MemorialRow key={`${w.kind}:${w.name}:${w.day}:${i}`} w={w} m={w.memorial} />;
          // Someone's own ship carries a score (1.77.0): who did it, and whether it was settled.
          const score = w.killers ? scoreWords({ killers: w.killers, settled: w.settled ?? null, closed: !!w.closed }, dateOf) : null;
          return (
            <div key={`${w.kind}:${w.name}:${w.day}:${i}`} className="py-1 text-sm">
              <span className="text-foreground">{w.name}</span>
              <span className="text-muted-foreground"> · {w.detail} · {WALL_WORD[w.kind] ?? w.kind} on {dateOf(w.day)} · {w.text}</span>
              {score && w.killers && <span className="text-muted-foreground"> {w.killers.charAt(0).toUpperCase() + w.killers.slice(1)} did it. <span className={score[1]}>{score[0]}</span></span>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
