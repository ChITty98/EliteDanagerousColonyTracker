import { useEffect, useState, type ReactNode } from 'react';
import type { AgentView, BondView, GearPiece, LepusView, SkillView, TabId, TabProps } from './types';
import { AgentFace } from './AgentFace';
import { RecruitReadLine } from './KeeperFace';
import { useHost } from './host';
import { useDateOf, type DateOf } from './calendar';
import { Backdrop, BedGlyph, BTN, BTN_QUIET, Card, Coins, FIELD, FellOutPill, GearMark, HeatPill, MoodPill, Pill, RestPill, Skills, StatusPill, called, coins, count, minsLeft, rankOutOf, salvage, stanceLine } from './ui';

const ROOMS = ['bunks', 'cabins', 'quarters'] as const;

interface Props extends TabProps {
  /** The agent to open, when the commander came here through the What-needs-you list about one. */
  focus?: string | null;
  setFocus?: (id: string | null) => void;
  /** Another tab of the page: an agent's "out on a mission" opens the Board (1.77.0). */
  openTab?: (to: TabId) => void;
}

/**
 * The roster (1.73.0): one line for each agent, with the detail a click away. What shows on the line is what tells
 * them apart at a glance: their work, how they are, their gear and where they sleep, and why when they are unhappy.
 */
export function AgentsTab({ view, busy, act, focus = null, setFocus, openTab }: Props) {
  const onRoster = view.agents.filter((a) => !a.reserve);
  const reserve = view.agents.filter((a) => a.reserve);
  const atBay = !!view.bay?.docked;
  const debug = view.agents.some((a) => a.hidden);
  const [openId, setOpenId] = useState<string | null>(focus);
  useEffect(() => {
    if (!focus) return;
    setOpenId(focus);
    const el = typeof document === 'undefined' ? null : document.getElementById(`lepus-agent-${focus}`);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focus]);
  if (!view.bay) return <Card title="Agents"><p className="text-sm text-muted-foreground">The roster comes with Bay 42a.</p></Card>;
  const toggle = (id: string) => { setOpenId((cur) => (cur === id ? null : id)); setFocus?.(null); };
  const row = (a: AgentView) => <AgentRow key={a.id} a={a} view={view} busy={busy} act={act} atBay={atBay} open={openId === a.id} toggle={() => toggle(a.id)} toBoard={openTab ? () => openTab('board') : undefined} />;
  return (
    <div className="space-y-4">
      <Backdrop slot={ROOMS[Math.max(0, Math.min(2, view.bay.lodging.level))]} />
      <Card title="Agents" right={`${onRoster.length} of ${view.rules.rosterCap}${debug ? ' · debug view: amber is what a real run hides' : ''}`}>
        {onRoster.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nobody yet. A candidate may approach you on every other dock at a station with a faction, never at a carrier.
          </p>
        ) : (
          <>
            {!atBay && <p className="text-xs text-muted-foreground mb-2">Dock at Bay 42a to train, equip or settle anything here.</p>}
            {atBay && <TrainStrip view={view} busy={busy} act={act} />}
            <div className="space-y-1.5">{onRoster.map(row)}</div>
          </>
        )}
      </Card>
      {reserve.length > 0 && (
        <Card title="The reserve" right="off the roster">
          <div className="space-y-1.5">{reserve.map(row)}</div>
          <p className="text-xs text-muted-foreground mt-3">
            The 07 goes on a mission for {coins(view.rules.prices.reserveJob)}. Every bay action they sit out takes a little off each skill;
            a mission brings it back, never past what they retired with.
          </p>
        </Card>
      )}
      <CrewCard view={view} />
    </div>
  );
}

const BONDS_SHOWN = 8;
const RESULT_TONE: Record<string, string> = { won: 'text-emerald-400', failed: 'text-red-400', 'pulled out': 'text-amber-400' };

/** One name in the crew's record: plain while they are on the roster, quieter once they are the master or gone. */
function Name({ name, state }: { name: string; state: BondView['aState'] }) {
  if (state === 'here') return <span className="text-foreground">{name}</span>;
  return <span className="text-muted-foreground" title={state === 'master' ? "Now the bay's master" : 'No longer on the roster'}>{name} ({state === 'master' ? 'the master' : 'gone'})</span>;
}

/** The crew's shared history: how the group has done, and who has worked with whom. */
function CrewCard({ view }: { view: LepusView }) {
  const [all, setAll] = useState(false);
  const dateOf = useDateOf();
  const c = view.crew;
  if (!c) return null;
  const gone = [c.killed ? `${c.killed} killed` : '', c.left ? `${c.left} left` : '', c.stoodDown ? `${c.stoodDown} stood down` : ''].filter(Boolean).join(' · ');
  const rows = all ? c.bonds : c.bonds.slice(0, BONDS_SHOWN);
  return (
    <Card title="The crew" right={`${count(c.days, 'day')} at Bay 42a`}>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground mb-3">
        <span><strong className="text-foreground">{c.sent}</strong> {c.sent === 1 ? 'team' : 'teams'} sent</span>
        <span><strong className="text-emerald-400">{c.won}</strong> won</span>
        <span><strong className="text-red-400">{c.failed}</strong> failed</span>
        {c.pulledOut > 0 && <span><strong className="text-amber-400">{c.pulledOut}</strong> pulled out</span>}
        {gone && <span>{gone}</span>}
      </div>
      {c.bonds.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nobody has been sent out together yet. A mission done alone shows on that agent&rsquo;s own record below.</p>
      ) : (
        <>
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Who has worked with whom</div>
          <table className="w-full text-sm">
            <tbody>
              {rows.map((b) => (
                <tr key={`${b.a}|${b.b}`} className="border-t border-border/50 align-baseline">
                  <td className="py-1 pr-3"><Name name={b.a} state={b.aState} /> <span className="text-muted-foreground">and</span> <Name name={b.b} state={b.bState} /></td>
                  <td className="py-1 pr-3 whitespace-nowrap text-muted-foreground">{count(b.jobs, 'mission')} together</td>
                  <td className="py-1 pr-3 whitespace-nowrap"><span className="text-emerald-400">{b.won} won</span><span className="text-muted-foreground"> · </span><span className={b.failed ? 'text-red-400' : 'text-muted-foreground'}>{b.failed} failed</span></td>
                  <td className="py-1 text-xs text-muted-foreground">
                    {b.last && <>last: {b.last.kind.toLowerCase()}, {dateOf(b.last.day)}, <span className={RESULT_TONE[b.last.result]}>{b.last.result}</span></>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {c.bonds.length > BONDS_SHOWN && (
            <button type="button" className={`${BTN_QUIET} mt-2`} onClick={() => setAll((v) => !v)}>{all ? `Show the ${BONDS_SHOWN} busiest` : `Show all ${c.bonds.length} pairings`}</button>
          )}
        </>
      )}
    </Card>
  );
}

const STORY_SHOWN = 5;

/** An agent's own record, newest first: when they joined, each job and who it was with, and what it brought them. */
function ServiceRecord({ a }: { a: AgentView }) {
  const [all, setAll] = useState(false);
  const dateOf = useDateOf();
  if (!a.story.length) return null;
  const rows = all ? a.story : a.story.slice(0, STORY_SHOWN);
  return (
    <div className="mt-2 pt-2 border-t border-border/50">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">
        Service record{a.closest ? <span className="normal-case tracking-normal"> · most with {a.closest.name}: {count(a.closest.jobs, 'mission')}, {a.closest.won} won</span> : null}
      </div>
      <div className="space-y-0.5">
        {rows.map((e, i) => (
          <div key={`${e.day}:${e.kind}:${i}`} className="text-xs">
            <span className="text-muted-foreground/70">{e.day == null ? 'earlier' : dateOf(e.day)} </span>
            <span className={e.kind === 'job' ? 'text-muted-foreground' : 'text-foreground'}>{e.text}</span>
          </div>
        ))}
      </div>
      {a.story.length > STORY_SHOWN && (
        <button type="button" className={`${BTN_QUIET} mt-1.5`} onClick={() => setAll((v) => !v)}>{all ? `Show the last ${STORY_SHOWN}` : `Show all ${a.story.length}`}</button>
      )}
    </div>
  );
}

interface CardProps extends TabProps { a: AgentView; atBay: boolean }

/** Where an agent sleeps, in a word or two. */
function sleepsIn(a: AgentView, view: LepusView): string {
  if (a.home) return `a ${a.home} address`;
  const level = view.bay ? view.bay.lodging.level : 0;
  return ['a bunk', 'a cabin', 'quarters'][Math.max(0, Math.min(2, level))];
}

const PHASE_WORDS: Record<string, string> = { in: 'getting in', job: 'on the job', out: 'getting out', low: 'lying low', done: 'on the way back' };

/**
 * Out on a mission, or back with its debrief waiting (1.77.0): which phase, the play time to go, and whether the team
 * is holding for your word. A click opens the Board, where the team is.
 */
function JobPill({ job, onOpen }: { job: NonNullable<AgentView['job']>; onOpen?: () => void }) {
  const text = job.phase === 'back'
    ? 'back · debrief waiting'
    : job.waiting
      ? 'out on a mission · needs your word'
      : `out on a mission · ${PHASE_WORDS[job.phase] ?? 'out'}${job.minutes > 0 ? ` · ${job.minutes} min to go` : ''}`;
  const tone = job.phase === 'back'
    ? 'text-sky-400 border-sky-400/40'
    : job.waiting ? 'text-amber-300 border-amber-400/70 bg-amber-400/15 font-medium' : 'text-amber-400 border-amber-400/40';
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onOpen?.(); }}
      title={`${job.kindName}.${onOpen ? ' Open the Board, where the team is.' : ''}`}
      className={`inline-block px-1.5 py-0.5 rounded border text-[11px] leading-none whitespace-nowrap ${onOpen ? 'hover:underline underline-offset-2' : 'cursor-default'} ${tone}`}
    >
      {text}
    </button>
  );
}

/** One agent: a line that opens on a click. */
function AgentRow({ a, view, busy, act, atBay, open, toggle, toBoard }: CardProps & { open: boolean; toggle: () => void; toBoard?: () => void }) {
  const { rules } = view;
  const dateOf = useDateOf();
  const own = a.skills.find((k) => k.id === a.ownSkill);
  const note = a.status === 'injured'
    ? (a.healsInDocks != null ? `injured: ${count(a.healsInDocks, 'more dock')} at the bay, or the daily tick` : 'injured until the daily tick')
    : a.awayOn
      ? `away on ${a.awayOn}${a.readyInSeconds != null ? `, back in ${minsLeft(a.readyInSeconds)}` : ''}`
      : undefined;
  const alarm = a.notice || a.status === 'held' || a.status === 'veteran';
  const unhappy = !a.reserve && (a.mood === 'sour' || a.notice) && a.moodSays;
  const bed = a.reserve ? 'keeps their own arrangements' : sleepsIn(a, view);
  return (
    <div id={`lepus-agent-${a.id}`} className={`rounded border ${a.status === 'held' ? 'border-red-400/60' : alarm ? 'border-amber-400/50' : 'border-border'} ${open ? 'bg-muted/30' : 'bg-muted/10'}`}>
      {/* The whole line opens on a click; the name is the keyboard's way in, and the mission pill goes to the Board. */}
      <div onClick={toggle} className="w-full cursor-pointer px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" onClick={(e) => { e.stopPropagation(); toggle(); }} aria-expanded={open} className="flex items-center gap-3 text-left">
          <span className="text-muted-foreground text-xs w-3" aria-hidden="true">{open ? '▾' : '▸'}</span>
          <AgentFace name={a.name} spec={a.spec} face={a.face} rank={own ? own.rank : 0} size={52} title={`${a.name}, ${a.specName.toLowerCase()}${a.status === 'held' ? ', being held' : ''}`} held={a.status === 'held'} />
          <span className="font-medium text-foreground min-w-[9rem]">{called(a.name, a.nickname)}</span>
        </button>
        <span className="text-xs text-muted-foreground min-w-[11rem]">
          {a.specName}{a.reserve ? ' · the 07' : ''}{own ? <> · {own.name} <span className="text-foreground font-semibold" title={own.rankName}>{rankOutOf(own.rank)}</span></> : null}
        </span>
        <span className="flex flex-wrap gap-1 items-center">
          {a.job ? <JobPill job={a.job} onOpen={toBoard} /> : <StatusPill status={a.status} readyInSeconds={a.readyInSeconds} note={note} />}
          {!a.reserve && <MoodPill mood={a.mood} notice={a.notice} />}
          {!a.reserve && <RestPill rest={a.rest} />}
          {a.heat > 0 && <HeatPill heat={a.heat} free={rules.heat.free} hot={rules.heat.coverupAt} />}
          {a.wants && <Pill tone={a.hardened ? 'info' : 'warn'} title={wantsLine(a, dateOf)}>revenge: {a.wants.killers ?? 'a score to settle'}</Pill>}
          {a.theirShip && <Pill tone="info" title={theirShipLine(a.theirShip)}>their ship: {a.theirShip}</Pill>}
          {a.fellOutWith && <FellOutPill other={a.fellOutWith} />}
        </span>
        <span className="flex items-center gap-2.5 ml-auto">
          <GearMark piece={a.gear.weapon} kind="weapon" />
          <GearMark piece={a.gear.suit} kind="suit" />
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" title={`Sleeps in ${bed}`}><BedGlyph title={`Sleeps in ${bed}`} />{bed.replace(/^a /, '')}</span>
        </span>
        {unhappy && <span className="basis-full pl-6 text-[11px] text-amber-400">{a.moodSays}</span>}
      </div>
      {open && <div className="px-3 pb-3"><AgentDetail a={a} view={view} busy={busy} act={act} atBay={atBay} /></div>}
    </div>
  );
}

/** Set on a score: who, for whom, until when, and whether they are careful about it (1.76.0; worded as revenge, 1.77.0). */
const wantsLine = (a: AgentView, dateOf: DateOf): string => {
  const w = a.wants;
  if (!w) return '';
  return `Wants revenge on ${w.killers ?? 'the crew behind it'}${w.fallen ? `, for ${w.fallen}` : ''}, until ${dateOf(w.untilDay)}. ${a.hardened ? 'Hardened: cold about it.' : 'Not careful about it: a degree of heat on every mission until it is settled.'}`;
};

/** What a ship of their own means (1.77.0). */
const theirShipLine = (ship: string): string =>
  `${ship} is theirs: they fly it a little better and steadier, and like to. They mind someone else flying it, or bringing it home hurt.`;

/** The skills a session would teach this agent something in: below where training reaches, and short of their peak. */
const trainable = (a: AgentView, view: LepusView): SkillView[] => a.skills.filter((k) => !k.peaked && k.rank < view.rules.training.reach);

/** One session in ranks (1.76.0): its share of a rank, and how many it takes from here to the next rank. */
function sessionWords(k: SkillView, view: LepusView): string {
  const per = view.rules.training.share * 100;
  const n = Math.max(1, Math.ceil((100 - k.progress) / per - 1e-9));
  const next = view.rules.ladders?.[k.id]?.[k.rank + 1];
  return `A session is ${Math.round(per)}% of a rank · ${count(n, 'session')} to ${next ? `${next} ` : ''}(${rankOutOf(k.rank + 1)})`;
}

/** While this dock's action is unused, a free training session: one line at the top of the roster, hard to miss (1.76.0). */
function TrainStrip({ view, busy, act }: TabProps) {
  const [agentId, setAgentId] = useState('');
  const [skillId, setSkillId] = useState('');
  const ready = view.agents.filter((x) => !x.reserve && x.status === 'ready' && trainable(x, view).length > 0);
  if (!view.bay?.actionOpen || view.bay.dark || !ready.length) return null;
  const a = ready.find((x) => x.id === agentId) ?? ready[0];
  const open = trainable(a, view);
  const k = open.find((x) => x.id === skillId) ?? open.find((x) => x.id === a.ownSkill) ?? open[0];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded border border-primary/40 bg-primary/5 px-3 py-2">
      <span className="text-sm text-foreground">This dock&rsquo;s action is open: a training session is free.</span>
      <select className={`${FIELD} text-xs`} value={a.id} onChange={(e) => { setAgentId(e.target.value); setSkillId(''); }} aria-label="Agent to train">
        {ready.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <select className={`${FIELD} text-xs`} value={k.id} onChange={(e) => setSkillId(e.target.value)} aria-label={`Skill to train ${a.name} in`}>
        {open.map((x) => <option key={x.id} value={x.id}>{x.name} ({rankOutOf(x.rank)}, {x.rankName})</option>)}
      </select>
      <button type="button" className={BTN} disabled={busy} onClick={() => act({ type: 'train', agentId: a.id, skill: k.id, pay: 'action' })}>Train</button>
      <span className="text-[11px] text-muted-foreground">{sessionWords(k, view)}. Sending a team uses the same action.</span>
    </div>
  );
}

/**
 * Held (1.83.0): the top of their card, with the picture of an arrest (the held slot in the lepus-art folder, when
 * there is one), how long, and what can be done about it.
 */
function HeldBanner({ a, view, busy, act, atBay }: CardProps) {
  const host = useHost();
  const dateOf = useDateOf();
  const [noPicture, setNoPicture] = useState(false);
  if (a.status !== 'held' || !a.held) return null;
  return (
    <div className="mb-3 rounded-lg border border-red-400/50 bg-red-500/5 overflow-hidden flex flex-wrap">
      {host && !noPicture && (
        <img src={host.apiUrl('/api/lepus/art/held')} alt="" onError={() => setNoPicture(true)} className="w-full sm:w-72 aspect-video object-cover shrink-0" />
      )}
      <div className="p-3 flex-1 min-w-[14rem] space-y-2">
        <div className="text-sm font-semibold text-red-400">Being held</div>
        <div className="text-xs text-foreground">Held since {dateOf(a.held.day)}, after a {a.held.kind.toLowerCase()} mission. Every day they are held they may talk, and that exposes the bay.</div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={BTN_QUIET} disabled={busy || !atBay || view.coins < a.held.bail} onClick={() => act({ type: 'bail', agentId: a.id })}>
            {a.held.bail ? <>Pay bail · <Coins n={a.held.bail} /></> : 'Have the advocate get them out'}
          </button>
          <span className="text-[11px] text-muted-foreground">Or send a team: a breakout comes up on the board while they are held.</span>
        </div>
      </div>
    </div>
  );
}

/** Everything about an agent and everything the bay can do for them, shown when their line is opened. */
function AgentDetail({ a, view, busy, act, atBay }: CardProps) {
  const { rules } = view;
  const dateOf = useDateOf();
  const own = a.skills.find((k) => k.id === a.ownSkill);
  const here = a.status !== 'out' && a.status !== 'debrief' && a.status !== 'held';
  // Training sits under the skills it teaches, and the chosen skill's ladder shows what one session adds.
  const [trainId, setTrainId] = useState('');
  const open = atBay && a.status === 'ready' && !a.reserve ? trainable(a, view) : [];
  const chosen = open.find((k) => k.id === trainId) ?? open.find((k) => k.id === a.ownSkill) ?? open[0] ?? null;
  return (
    <div className="border-t border-border/50 pt-2">
      <HeldBanner a={a} view={view} busy={busy} act={act} atBay={atBay} />
      <div className="flex flex-wrap items-start gap-4">
        <AgentFace name={a.name} spec={a.spec} face={a.face} rank={own ? own.rank : 0} size={128} title={`${a.name}, ${a.specName.toLowerCase()}${a.status === 'held' ? ', being held' : ''}`} held={a.status === 'held'} />
        <div className="min-w-0 flex-1">
          {a.moodSays && !(a.mood === 'sour' || a.notice) && <div className="text-[11px] mb-1 text-muted-foreground">{a.moodSays}</div>}
          {a.wants && <div className={`text-[11px] mb-1 ${a.hardened ? 'text-sky-400' : 'text-amber-400'}`}>{wantsLine(a, dateOf)}</div>}
          {a.theirShip && <div className="text-[11px] mb-1 text-sky-400">{theirShipLine(a.theirShip)}</div>}
          {a.fellOutWith && <div className="text-[11px] mb-1 text-amber-400">Fell out with {a.fellOutWith}. They go out together next: a mission won together mends it, and one that fails makes it worse.</div>}
          <div className="text-xs text-muted-foreground mb-2" title={a.bestAt}>Best at: {a.bestAt}</div>
          {a.read && <div className="mb-2"><RecruitReadLine read={a.read} label={`${a.read.by} said, when they approached:`} size={36} master={view.bay?.master ?? null} /></div>}
          <div className="max-w-xl">
            <Skills skills={a.skills} ceilings={a.ceilings} ladders={view.rules.ladders} preview={chosen ? { id: chosen.id, gain: rules.training.share * 100, cap: rules.training.reach } : null} />
          </div>
          {a.allPeaked && <div className="text-[11px] text-muted-foreground mt-1">Nothing left to learn: what they are now is what they will be.</div>}
          {a.hidden && (
            <div className="text-[11px] text-amber-400 mt-1">
              {a.hidden.quality ?? 'quality unknown'} · {Object.entries(a.hidden.traits).map(([k, v]) => `${k} ${v}`).join(', ')} · {a.hidden.tenure} · mood {a.hidden.mood}{a.hidden.sourFor ? `, sour for ${a.hidden.sourFor} actions` : ''} · {a.hidden.company} · weariness {a.hidden.load}
            </div>
          )}
        </div>
      </div>
      {chosen && <Training a={a} view={view} busy={busy} act={act} chosen={chosen} open={open} setSkill={setTrainId} />}

      <div className="grid sm:grid-cols-2 gap-2 mt-2 max-w-xl">
        <Gear label="Weapon" hint="Adds to on-foot work when this agent takes the riskiest job." piece={a.gear.weapon} agent={a} id="weapon" busy={busy} act={act} can={atBay && here} have={view.salvage} coin={rules.prices.inPlaceOfSalvage} purse={view.coins} />
        <Gear label="Suit" hint="Cuts this agent's chance of injury. It does not change the odds." piece={a.gear.suit} agent={a} id="suit" busy={busy} act={act} can={atBay && here} have={view.salvage} coin={rules.prices.inPlaceOfSalvage} purse={view.coins} />
      </div>
      {!a.reserve && <Lodging a={a} view={view} busy={busy} act={act} can={atBay && here} />}

      <div className="text-[11px] text-muted-foreground mt-2">
        {count(a.record.missions, 'mission')} · {a.record.successes} won · {a.record.riskiest} on the riskiest job · {count(a.record.injuries, 'injury', 'injuries')}
        {a.record.arrests ? ` · picked up ${a.record.arrests === 1 ? 'once' : `${a.record.arrests} times`}` : ''}
        {a.flownMost ? ` · flies ${a.flownMost.name} most` : ''} · joined {dateOf(a.joinedDay)}
        {a.losses > 0 ? ` · ${a.losses === 1 ? 'has lost one of the crew' : `has lost ${a.losses} of the crew`}${a.hardened ? ', hardened' : ''}` : a.hardened ? ' · hardened' : ''}
      </div>
      {a.ribbons.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1.5" aria-label="Ribbons">
          {a.ribbons.map((r) => <Pill key={r.id} tone="info" title={r.text}>{r.name}</Pill>)}
        </div>
      )}

      <ServiceRecord a={a} />

      {a.status === 'veteran' && <VeteranChoice a={a} view={view} busy={busy} act={act} atBay={atBay} />}
      {a.status === 'injured' && atBay && (
        <Row>
          <button type="button" className={BTN_QUIET} disabled={busy || view.coins < rules.prices.doctor} onClick={() => act({ type: 'doctor', agentId: a.id })}>The doctor: back on their feet now · <Coins n={rules.prices.doctor} /></button>
        </Row>
      )}

      {atBay && (a.checkPrice != null || a.canBuyRank.length > 0) && (
        <Row>
          {a.checkPrice != null && (
            <>
              <button type="button" className={BTN_QUIET} disabled={busy || view.salvage < a.checkPrice} title="The assessor reports how far each skill can go, as low, middling or high. Never a number." onClick={() => act({ type: 'check', agentId: a.id })}>
                Potential check · {salvage(a.checkPrice)}
              </button>
              <button type="button" className={BTN_QUIET} disabled={busy || view.coins < rules.prices.inPlaceOfSalvage} title="A coin in place of the salvage." onClick={() => act({ type: 'check', agentId: a.id, with: 'coin' })}>
                or <Coins n={rules.prices.inPlaceOfSalvage} />
              </button>
            </>
          )}
          {a.canBuyRank.map((skill) => {
            const k = a.skills.find((x) => x.id === skill);
            return (
              <button key={skill} type="button" className={BTN_QUIET} disabled={busy || view.coins < rules.prices.eliteIII} title="The rank above the ladder. One skill for each agent, once." onClick={() => act({ type: 'buyRank', agentId: a.id, skill })}>
                Elite III in {k?.name ?? skill} · <Coins n={rules.prices.eliteIII} />
              </button>
            );
          })}
        </Row>
      )}
      {a.master && a.status !== 'veteran' && a.status !== 'out' && a.status !== 'debrief' && <MakeMaster a={a} view={view} busy={busy} act={act} atBay={atBay} />}
      {atBay && a.status !== 'out' && a.status !== 'debrief' && a.status !== 'veteran' && !a.reserve && <LetGo a={a} busy={busy} act={act} price={rules.prices.release} have={view.coins} />}
    </div>
  );
}

const HOME: Record<'quiet' | 'fine', string> = { quiet: 'a quiet address', fine: 'a fine address' };

/** Where an agent sleeps, how they stand with the master, and the two residences that can be arranged for them. */
function Lodging({ a, view, busy, act, can }: { a: AgentView; view: LepusView; busy: boolean; act: TabProps['act']; can: boolean }) {
  const bay = view.bay;
  if (!bay) return null;
  const price = view.rules.prices.residence;
  const short = view.coins < price;
  const rooms = bay.lodging.rooms[bay.lodging.level];
  const master = bay.master;
  return (
    <div className="text-xs mt-2">
      <div className="text-muted-foreground">
        Sleeps in <span className="text-foreground">{a.home ? `${HOME[a.home]} on the station` : rooms.name.replace(/^[A-Z]/, (ch) => ch.toLowerCase())}</span>
        {!master.keeper && a.stance !== 'neutral' && (
          <span className={a.stance === 'trusts' ? 'text-emerald-400' : 'text-amber-400'}> · {a.stance === 'trusts' ? `works well under ${master.name}` : `at odds with ${master.name}`}</span>
        )}
      </div>
      {can && (
        <div className="flex flex-wrap gap-1 mt-1">
          {a.home !== 'quiet' && (
            <button type="button" className={BTN_QUIET} disabled={busy || short} title="A residence of their own on the station. A night there takes all their weariness off; they cool two degrees a night, and their heat stays off the bay." onClick={() => act({ type: 'house', agentId: a.id, kind: 'quiet' })}>A quiet address · <Coins n={price} /></button>
          )}
          {a.home !== 'fine' && (
            <button type="button" className={BTN_QUIET} disabled={busy || short} title="A residence of their own on the station. A night there takes all their weariness off; their mood rises every day and notice is withdrawn. It draws attention: a point of exposure a day." onClick={() => act({ type: 'house', agentId: a.id, kind: 'fine' })}>A fine address · <Coins n={price} /></button>
          )}
        </div>
      )}
    </div>
  );
}

const Row = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-border/50">{children}</div>;

/** One piece of gear. Its repair and its next grade are priced in salvage; a coin can always be paid in its place. */
function Gear({ label, hint, piece, agent, id, busy, act, can, have, coin, purse }: { label: string; hint: string; piece: GearPiece; agent: AgentView; id: 'weapon' | 'suit'; busy: boolean; act: TabProps['act']; can: boolean; have: number; coin: number; purse: number }) {
  const pair = (type: 'repairGear' | 'buyGear', text: string, price: number) => (
    <div className="flex flex-wrap gap-1 mt-1">
      <button type="button" className={BTN_QUIET} disabled={busy || have < price} onClick={() => act({ type, agentId: agent.id, piece: id })}>{text} · {salvage(price)}</button>
      <button type="button" className={BTN_QUIET} disabled={busy || purse < coin} title="A coin in place of the salvage." onClick={() => act({ type, agentId: agent.id, piece: id, with: 'coin' })}>or <Coins n={coin} /></button>
    </div>
  );
  return (
    <div className="text-xs" title={hint}>
      <div className="text-muted-foreground">
        {label} <span className="text-foreground">grade {piece.grade}</span> of {piece.max}
        {piece.damaged && <span className="text-red-400"> · damaged</span>}
      </div>
      {can && piece.repairPrice != null && pair('repairGear', 'Repair', piece.repairPrice)}
      {can && piece.nextPrice != null && pair('buyGear', `Grade ${piece.grade + 1}`, piece.nextPrice)}
    </div>
  );
}

/** A training session for one agent: free as this dock's action, or for a coin; in ranks, with the ladder above showing it. */
function Training({ a, view, busy, act, chosen, open, setSkill }: { a: AgentView; view: LepusView; busy: boolean; act: TabProps['act']; chosen: SkillView; open: SkillView[]; setSkill: (id: string) => void }) {
  const { prices } = view.rules;
  const dark = !!view.bay?.dark;
  return (
    <div className="flex flex-wrap items-center gap-2 mt-2">
      <label className="text-xs text-muted-foreground flex items-center gap-1">
        Train
        <select className={`${FIELD} text-xs`} value={chosen.id} onChange={(e) => setSkill(e.target.value)} aria-label={`Skill to train ${a.name} in`}>
          {open.map((k) => <option key={k.id} value={k.id}>{k.name} ({rankOutOf(k.rank)}, {k.rankName})</option>)}
        </select>
      </label>
      <button type="button" className={BTN_QUIET} disabled={busy || dark || !view.bay?.actionOpen} title="Uses this dock's action, as sending a team would." onClick={() => act({ type: 'train', agentId: a.id, skill: chosen.id, pay: 'action' })}>Free · this dock&rsquo;s action</button>
      <button type="button" className={BTN_QUIET} disabled={busy || dark || view.coins < prices.training} onClick={() => act({ type: 'train', agentId: a.id, skill: chosen.id, pay: 'coin' })}>for <Coins n={prices.training} /></button>
      <span className="text-[11px] text-muted-foreground">{sessionWords(chosen, view)}</span>
    </div>
  );
}

function VeteranChoice({ a, view, busy, act, atBay }: CardProps) {
  const { prices } = view.rules;
  const hasReserve = view.agents.some((x) => x.reserve);
  const best = [...a.skills].sort((x, y) => y.rank - x.rank || y.progress - x.progress)[0];
  const master = view.bay?.master;
  return (
    <div className="mt-2 pt-2 border-t border-border/50">
      <div className="text-xs text-amber-400 mb-1.5">Their time is done, and they are standing down. What they do next is yours to settle{atBay ? '' : ', at Bay 42a'}.</div>
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-baseline gap-2">
          <button type="button" className={BTN_QUIET} disabled={busy || !atBay || hasReserve || view.coins < prices.reserve} onClick={() => act({ type: 'veteran', agentId: a.id, choice: 'reserve' })}>Keep them on as the 07 · <Coins n={prices.reserve} /></button>
          <span className="text-[11px] text-muted-foreground">{hasReserve ? 'The reserve already has its 07.' : `In reserve and off the roster: ${coins(prices.reserveJob)} a mission, and their edge fades without work.`}</span>
        </div>
        <div className="flex flex-wrap items-baseline gap-2">
          <button type="button" className={BTN_QUIET} disabled={busy || !atBay} onClick={() => act({ type: 'veteran', agentId: a.id, choice: 'master' })}>Make them the bay&rsquo;s master</button>
          <span className="text-[11px] text-muted-foreground">
            Anyone ranked under them in {best?.name ?? 'their best skill'} works a rank higher in it.
            {master && !master.keeper ? ` ${master.name}, master of ${master.skillName}, hands the role on and goes to the wall.` : ' The keeper, who lends no lift, steps aside.'}
            {a.asMaster && (
              <>
                {' '}From their missions together: {a.asMaster.trusts.length ? `${a.asMaster.trusts.join(', ')} would work better under them` : 'nobody would work better under them'}
                {a.asMaster.atOdds.length ? `; ${a.asMaster.atOdds.join(', ')} would work worse` : ''}
                {a.asMaster.neutral ? `; ${count(a.asMaster.neutral, 'agent has', 'agents have')} too little history with them to matter` : ''}.
              </>
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-baseline gap-2">
          <button type="button" className={BTN_QUIET} disabled={busy || !atBay} onClick={() => act({ type: 'veteran', agentId: a.id, choice: 'walk' })}>Let them walk</button>
          <span className="text-[11px] text-muted-foreground">They leave on good terms, with a place on the wall.</span>
        </div>
      </div>
    </div>
  );
}

const MASTER_READ: Record<'full' | 'half' | 'none', string> = {
  full: 'They would read a team as well as any veteran.',
  half: 'Their read of a team would be half-way to a veteran’s: their record is still short.',
  none: 'Their read of a team would be no better than the keeper’s: they have not flown enough to judge one.',
};
/** Making an agent the bay's master before their time is up: asked for twice, with what it would mean. */
function MakeMaster({ a, view, busy, act, atBay }: CardProps) {
  const [sure, setSure] = useState(false);
  const m = a.master;
  if (!m) return null;
  const now = view.bay?.master;
  if (!sure) {
    return (
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <button type="button" className={`${BTN_QUIET} opacity-70`} disabled={busy || !atBay} title={atBay ? undefined : 'Settled at Bay 42a.'} onClick={() => setSure(true)}>Make master · <Coins n={m.price} /></button>
      </div>
    );
  }
  return (
    <div className="mt-2 pt-2 border-t border-border/50 space-y-1.5">
      <p className="text-[11px] text-muted-foreground">
        {a.name} leaves the roster for good to run the bay. Anyone ranked under {m.rankName} in {m.skillName} works a rank higher in it. {MASTER_READ[m.read]}
        {now && !now.keeper ? ` ${now.name}, master of ${now.skillName}, hands the role on and goes to the wall.` : ' The keeper steps aside.'}
        {' '}{stanceLine(m)}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BTN_QUIET} disabled={busy || !!m.blocked} onClick={() => { setSure(false); void act({ type: 'makeMaster', agentId: a.id }); }}>Make {a.name} the master · <Coins n={m.price} /></button>
        <button type="button" className={BTN_QUIET} onClick={() => setSure(false)}>Not now</button>
        {m.blocked && <span className="text-[11px] text-amber-400">{m.blocked}</span>}
      </div>
    </div>
  );
}
function LetGo({ a, busy, act, price, have }: { a: AgentView; busy: boolean; act: TabProps['act']; price: number; have: number }) {
  const [sure, setSure] = useState(false);
  const short = have < price;
  return (
    <div className="flex flex-wrap items-center gap-2 mt-2">
      {sure ? (
        <>
          <button type="button" className={BTN_QUIET} disabled={busy || short} onClick={() => { setSure(false); void act({ type: 'dismiss', agentId: a.id }); }}>Let {a.name} go for good · <Coins n={price} /></button>
          <button type="button" className={BTN_QUIET} onClick={() => setSure(false)}>Keep them</button>
        </>
      ) : (
        <button type="button" className={`${BTN_QUIET} opacity-70`} disabled={busy || short} title={short ? `Letting an agent go costs ${coins(price)}.` : undefined} onClick={() => setSure(true)}>Let go · <Coins n={price} /></button>
      )}
    </div>
  );
}
