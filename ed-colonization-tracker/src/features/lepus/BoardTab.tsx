import { useEffect, useState } from 'react';
import type { AgentView, CandidateView, HullOffer, JobParts, LepusView, MissionView, MoveParts, Offer, Preview, Reason, SkillView, TabProps, Team, Verdict, Way } from './types';
import { Backdrop, BTN, BTN_QUIET, Card, Coins, EXPOSURE_TONE, FIELD, FellOutPill, HeatPill, HullArt, MoodPill, More, Pill, RestPill, RiskPill, Skills, called, coins, count, minsLeft, pct, playTime, salvage, stanceLine } from './ui';
import { PeopleFields } from './RealPanel';
import { AgentFace } from './AgentFace';
import { MemorialBlock } from './Memorial';
import { useDateOf } from './calendar';
import { firstHomeFirst, latestHomeFirst } from './order';
import { Face, useLeaderPicture } from './Portrait';
import { KeeperFace, RecruitReadLine, readerFace } from './KeeperFace';

interface Props extends TabProps { previewTeam: (team: Team) => Promise<Preview | null> }

/** The work: the bay itself, who is asking to join, the board, the teams out and the debriefs. */
export function BoardTab({ view, busy, act, previewTeam }: Props) {
  const active = view.missions.some((m) => m.status !== 'collected');
  return (
    <div className="space-y-4">
      <Backdrop slot="board" />
      {view.questions > 0 && <TeamsOutCard view={view} busy={busy} act={act} />}
      <BayCard view={view} busy={busy} act={act} />
      {view.candidate && <CandidateCard view={view} busy={busy} act={act} />}
      {view.bay && <BoardCard view={view} busy={busy} act={act} previewTeam={previewTeam} />}
      {view.questions === 0 && active && <TeamsOutCard view={view} busy={busy} act={act} />}
      {view.missions.some((m) => m.status === 'collected') && <DebriefsCard view={view} busy={busy} act={act} />}
    </div>
  );
}

// ===== the master's word: what the commander is told of a team's chances, never a figure =====

const VERDICT: Record<Verdict, (crew: boolean) => string> = {
  no: () => 'NO WAY',
  unsure: () => 'Could get lucky, I suppose',
  maybe: () => 'Yeah, maybe',
  probably: () => 'Probably',
  easy: (crew) => `Might be too easy for that ${crew ? 'crew' : 'agent'}`,
};
const WAY: Record<Way, string> = { rough: 'expect it to be rough', either: 'could go either way', clean: 'should be clean' };
/** The same word on one choice in a question. */
const CALL: Record<Verdict, string> = { no: 'no way', unsure: 'could get lucky', maybe: 'yeah, maybe', probably: 'probably', easy: 'easily' };
const whose = (by: string | null): string => (by ? `${by.replace(/^The /, 'the ')} said` : 'the word when sent');

// ===== the bay =====

function BayCard({ view, busy, act }: TabProps) {
  const { bay, canBuyBay, rules } = view;
  const dateOf = useDateOf();
  if (!bay) {
    return (
      <Card title="Bay 42a" right="not bought yet">
        <p className="text-sm text-muted-foreground mb-3">
          An off-the-books bay at a station your aligned faction controls. Agents are sent, debriefed and supplied from it,
          and only while you are docked there.
        </p>
        <ul className="space-y-1 mb-3">
          {(canBuyBay?.checks ?? []).map((c) => (
            <li key={c.label} className="text-sm flex items-baseline gap-2">
              <span className={c.ok ? 'text-emerald-400' : 'text-red-400'}>{c.ok ? '✓' : '✗'}</span>
              <span className={c.ok ? 'text-foreground' : 'text-muted-foreground'}>{c.label}</span>
            </li>
          ))}
        </ul>
        {view.real?.people && view.real.people.named < view.real.people.of && (
          <div className="mb-3 rounded border border-border/60 p-2.5">
            <div className="text-xs text-muted-foreground mb-2">The people of <span className="text-foreground">{view.real.people.station}</span>, by the names the game shows:</div>
            <PeopleFields people={view.real.people} busy={busy} act={act} wide />
          </div>
        )}
        <button type="button" className={BTN} disabled={busy || !canBuyBay?.ok} onClick={() => act({ type: 'buyBay' })}>
          Buy Bay 42a here for <Coins n={rules.prices.bay} />
        </button>
      </Card>
    );
  }
  const onRoster = view.agents.filter((a) => !a.reserve).length;
  return (
    <Card title={<>Bay 42a <span className="font-normal text-muted-foreground">at {bay.station}</span></>} right={`bought ${dateOf(bay.boughtDay)}`}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-muted-foreground">
        <span>Roster <strong className="text-foreground">{onRoster}</strong> of {rules.rosterCap}</span>
        <span>Hangar <strong className="text-foreground">{bay.berths.used}</strong> of {bay.berths.total}</span>
        <span>Exposure <Pill tone={EXPOSURE_TONE[bay.exposure.band]}>{bay.exposure.band} · {bay.exposure.value}</Pill></span>
        <span className={bay.actionOpen ? 'text-emerald-400' : ''}>{bay.actionNote}</span>
        {!bay.actionOpen && !bay.dark && bay.nextActionInSeconds > 0 && <span>The gate opens for a dock made {minsLeft(bay.nextActionInSeconds)} of play time from now.</span>}
        {bay.dark && <span className="text-amber-400">Dark for {count(bay.dark.ticksLeft, 'more daily tick')}.</span>}
      </div>
    </Card>
  );
}

// ===== a candidate =====

/** What a candidate who is not a beginner is, in a line. */
const TIER_LINE: Record<'experienced' | 'senior', string> = {
  experienced: 'They have been at this a while.',
  senior: 'A senior hand: their own skill can go all the way to the top of the ladder.',
};

const WAY_LABEL: Record<'swap' | 'master' | 'reserve' | 'walk', (name: string) => string> = {
  swap: (name) => `In ${name}'s place`,
  master: (name) => `Make ${name} the master`,
  reserve: (name) => `Keep ${name} on as the 07`,
  walk: (name) => `Let ${name} walk`,
};
const WAY_NOTE: Record<'swap' | 'master' | 'reserve' | 'walk', string> = {
  swap: 'They are let go for good, and the candidate has their seat.',
  master: 'They leave the roster to run the bay, and lend a rank in their best skill to anyone ranked under them in it.',
  reserve: 'In reserve and off the roster, paid by the mission.',
  walk: 'They leave on good terms, with a place on the wall.',
};

/**
 * The roster is full: the ways to make room for a candidate, each priced with the recruit's own coin in it. It is
 * settled here, wherever the candidate was met, because they are gone at the next dock.
 */
function MakeRoom({ c, busy, act }: { c: CandidateView; busy: boolean; act: TabProps['act'] }) {
  const [who, setWho] = useState('');
  const room = c.room;
  if (!room) return null;
  const picked = room.agents.find((a) => a.id === who) ?? null;
  const take = (how: Record<string, unknown>) => void act({ type: 'acceptRecruit', room: how });
  return (
    <div className="space-y-2.5">
      <div className="text-xs text-amber-400">{c.reason}</div>
      {room.expand && (
        <div className="flex flex-wrap items-baseline gap-2">
          <button type="button" className={BTN} disabled={busy || !!room.expand.blocked} onClick={() => take({ how: 'expand' })}>A bigger roster · <Coins n={room.expand.total} /> in all</button>
          <span className="text-[11px] text-muted-foreground">
            {room.expand.trackName} goes to level {room.expand.level}: a roster of {room.expand.roster}, and whatever else that level brings.
            {room.expand.blocked ? ` ${room.expand.blocked}` : ''}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="lepus-room-who" className="text-xs text-muted-foreground">{room.expand ? 'Or someone gives up their seat:' : 'Someone gives up their seat:'}</label>
        <select id="lepus-room-who" className={`${FIELD} text-xs`} value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Choose who…</option>
          {room.agents.map((a) => (
            <option key={a.id} value={a.id}>{a.name} · {a.specName}{a.status === 'veteran' ? ' · standing down' : a.status === 'out' ? ' · out on a mission' : a.status === 'held' ? ' · being held' : ''}</option>
          ))}
        </select>
      </div>
      {picked && (
        <div className="space-y-1.5 rounded border border-border/60 p-2">
          {picked.ways.map((w) => (
            <div key={w.how} className="flex flex-wrap items-baseline gap-2">
              <button type="button" className={BTN_QUIET} disabled={busy || !!w.blocked} onClick={() => take({ how: w.how, agentId: picked.id })}>
                {WAY_LABEL[w.how](picked.name)} · <Coins n={w.total} /> in all
              </button>
              <span className="text-[11px] text-muted-foreground">{w.blocked ?? WAY_NOTE[w.how]}</span>
            </div>
          ))}
          {picked.ways.some((w) => w.how === 'master') && <p className="text-[11px] text-muted-foreground">As master: {stanceLine(picked.asMaster).replace(/^From/, 'from')}</p>}
        </div>
      )}
      <div><button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void act({ type: 'passRecruit' })}>Pass</button></div>
    </div>
  );
}

function CandidateCard({ view, busy, act }: TabProps) {
  const c = view.candidate;
  if (!c) return null;
  const a = /^[AEIOU]/.test(c.hullName) ? 'an' : 'a';
  const hull = view.rules.hulls.find((h) => h.id === c.hull);
  return (
    <Card
      title={<span className="inline-flex items-center gap-3"><AgentFace name={c.name} spec={c.spec} face={c.face} rank={c.skills.find((k) => k.id === c.ownSkill)?.rank ?? 0} tier={c.tier} size={64} title={`${c.name}, ${c.specName.toLowerCase()}`} /><span>{c.name} <span className="font-normal text-muted-foreground">wants in</span></span></span>}
      right={<span className="flex gap-1">{c.tier !== 'ordinary' && <Pill tone={c.tier === 'senior' ? 'good' : 'info'}>{c.tierName.toLowerCase()}</Pill>}<Pill tone="info">{c.specName}</Pill></span>}
    >
      {c.tier !== 'ordinary' && <p className={`text-sm mb-1 ${c.tier === 'senior' ? 'text-emerald-400' : 'text-foreground'}`}>{TIER_LINE[c.tier]}</p>}
      <p className="text-sm text-muted-foreground mb-2">
        <HullArt hull={c.hull} role={hull?.role} tier={hull?.tier} size={28} title={c.hullName} />{' '}
        Best at: {c.bestAt}. Flies {a} {c.hullName}{c.hangarFull ? '; the hangar has no berth for it, so they would arrive without it.' : ', which joins the hangar.'}
      </p>
      <div className="max-w-xl mb-3"><Skills skills={c.skills} ceilings={c.ceilings} ladders={view.rules.ladders} /></div>
      {c.read && <div className="mb-3"><RecruitReadLine read={c.read} label={`${c.read.by}’s read:`} size={56} master={view.bay?.master ?? null} /></div>}
      {c.assessed && <p className="text-xs text-muted-foreground mb-3">The assessor has looked them over: each skill carries how far it can go, as low, middling or high.</p>}
      {c.hidden && (
        <p className="text-xs text-amber-400 mb-3">
          Debug view: {c.hidden.quality ?? 'quality unknown'} · {Object.entries(c.hidden.traits).map(([k, v]) => `${k} ${v}`).join(', ')} · {c.hidden.tenure}.
          The amber rank is where each skill stops. A real run never shows any of it.
        </p>
      )}
      {c.full && c.room ? <MakeRoom c={c} busy={busy} act={act} /> : (
        <div className="flex flex-wrap gap-2 items-center">
          <button type="button" className={BTN} disabled={busy || !c.canAccept} onClick={() => act({ type: 'acceptRecruit' })}>Take them on for <Coins n={c.price} /></button>
          <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => act({ type: 'passRecruit' })}>Pass</button>
          {c.reason && <span className="text-xs text-amber-400">{c.reason}</span>}
        </div>
      )}
      <More>
        <p>
          Passing is free. A recruit reports to Bay 42a {view.rules.reportMinutes} min of play time after joining. The offer is gone at your next dock.
          {c.tier === 'senior'
            ? ' What shows is where they start, and their own skill can go all the way to the top; how far the rest go you learn as they work, when a skill stops and the debrief says so.'
            : ' What shows is where they start. Some stop within a rank or two and some go to the top of the ladder: you learn which as they work, when a skill stops and the debrief says so.'}
          {' '}Someone who turns out not to be worth their place can be let go, for {coins(view.rules.prices.release)}.
          {' '}Most candidates cost {coins(view.rules.prices.recruitBy.ordinary)}; an experienced one {coins(view.rules.prices.recruitBy.experienced)}, a senior one {coins(view.rules.prices.recruitBy.senior)}.
        </p>
      </More>
    </Card>
  );
}

// ===== the board =====

/**
 * Mission opportunities (1.74.0): folded away to one line until opened. They come and go: new ones at every dock here
 * that counts (1.97.2; by chance before), and what nobody took up lapses when the day turns. The picker is kept while
 * the same ones are up.
 */
function BoardCard({ view, busy, act, previewTeam }: Props) {
  const { offers, reason } = view.board;
  const [open, setOpen] = useState(false);
  const drawn = offers.map((o) => `${o.kind}:${o.risk}:${o.level}`).join('|');
  const ready = view.agents.filter((a) => a.status === 'ready').length;
  if (!offers.length) {
    return (
      <section className="rounded-lg border border-border bg-card">
        <div className="px-4 py-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-foreground">Mission opportunities</h2>
          <span className="text-xs text-muted-foreground">{reason}</span>
        </div>
        <NoWorkLine view={view} />
      </section>
    );
  }
  const teams = view.board.sending ? ' · more teams can go while you are here' : view.bay && view.bay.actionsLeft > 1 ? ` · ${view.bay.actionsLeft} actions this dock` : '';
  return (
    <section className="rounded-lg border border-border bg-card">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="w-full text-left px-4 py-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-foreground">{open ? '▾' : '▸'} Mission opportunities</h2>
        <span className="text-xs text-muted-foreground">
          {count(offers.length, 'mission')}: {offers.map((o) => o.kindName).join(', ')}
          {offers.some((o) => o.longOdds) ? ' · long odds among them' : ''}{teams}
          {ready ? '' : <span className="text-amber-400"> · nobody ready</span>}
        </span>
      </button>
      <NoWorkLine view={view} />
      {open && <div className="px-4 pb-4"><TeamPicker key={drawn} view={view} offers={offers} busy={busy} act={act} previewTeam={previewTeam} /></div>}
    </section>
  );
}

/**
 * The factions of the bay's system that give the organization no work now (1.84.2): one that is wary of it, or
 * worse. Said on the Board, where their work would have been; amber when the commander's own aligned faction is one.
 */
function NoWorkLine({ view }: { view: LepusView }) {
  const silent = view.regard.filter((r) => r.local && !r.givesWork);
  if (!silent.length) return null;
  const names = silent.map((r) => `${r.name} (${r.word})`);
  const said = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return (
    <div
      className={`px-4 pb-2.5 -mt-1 text-xs ${silent.some((r) => r.aligned) ? 'text-amber-400' : 'text-muted-foreground'}`}
      title="A faction that is wary of Dark Lepus, or worse, gives it no work. On-foot missions you do for it bring it round, and it eases by itself as the days pass."
    >
      No work from {said}.
    </div>
  );
}

/** Long odds on the board: the master's word on the roster's best team, and what a win pays for certain. */
/** A faction on an offer (1.81.0): its leader's face and name, when the commander has given them. */
function Side({ name, leader, pictureKey, pictures }: { name: string; leader: string | null; pictureKey: string | null; pictures: Record<string, number> | undefined }) {
  const src = useLeaderPicture(pictureKey, pictures);
  return (
    <span className="inline-flex items-center gap-1">
      {(src || leader) && <Face src={src} name={leader} size={16} />}
      <span className="text-foreground">{name}</span>
      {leader && <span>({leader})</span>}
    </span>
  );
}

const longOddsLine = (o: Offer): string | null => (o.longOdds
  ? `Long odds, even for your best ready team: “${VERDICT[o.longOdds.word](true)}”. Pull it off and it pays ${coins(o.longOdds.coins)} for certain.`
  : null);

const signed = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 1000) / 10)}`;
/** "65 medium risk · +8 specialization · −10 the wrong hull": the first part is the base, the rest only when they move it. */
const breakdown = (parts: [string, number][]): string =>
  parts.filter(([label, v], i) => label && (i === 0 || v !== 0)).map(([label, v], i) => `${i === 0 ? Math.round(v * 100) : signed(v)} ${label}`).join(' · ');

function TeamPicker({ view, offers, busy, act, previewTeam }: Props & { offers: Offer[] }) {
  const ready = view.agents.filter((x) => x.status === 'ready');
  const ships = view.ships.filter((x) => x.status === 'ready');
  const [chosen, setChosen] = useState(0); // which of the board's missions the team is being picked for
  const [picked, setPicked] = useState<Record<string, string>>({}); // agent id -> ship id, '' while none is chosen
  const [riskiest, setRiskiest] = useState<string | null>(null);
  const [flies, setFlies] = useState<Record<string, string>>({}); // ship id -> agent id, where the commander chose who flies
  const [preview, setPreview] = useState<Preview | null>(null);

  const at = chosen < offers.length ? chosen : 0;
  const offer = offers[at];
  const shipWork = offer.mainId === 'piloting';
  const ids = ready.map((x) => x.id).filter((id) => picked[id] !== undefined);
  const lead = riskiest && ids.includes(riskiest) ? riskiest : ids.length === 1 ? ids[0] : null;
  // Who flies each ship, where chosen: only picks that still stand (the agent picked, and aboard that ship) are sent.
  const pilots = Object.fromEntries(Object.entries(flies).filter(([shipId, agentId]) => ids.includes(agentId) && picked[agentId] === shipId));
  // The same team can be tried against each mission: changing the mission keeps who is picked and asks the board again.
  const teamKey = JSON.stringify({ offer: at, assignments: ids.map((id) => ({ agentId: id, shipId: picked[id] || null })), riskiest: lead, pilots });
  /** Who flies a ship: as chosen, or the best pilot aboard, as the board works it out. */
  const flyerOf = (shipId: string): string | null => pilots[shipId] ?? preview?.flyers?.[shipId] ?? null;

  useEffect(() => {
    const team = JSON.parse(teamKey) as Team;
    if (!team.assignments.length) { setPreview(null); return; }
    let alive = true;
    void previewTeam(team).then((p) => { if (alive) setPreview(p); });
    return () => { alive = false; };
  }, [teamKey, previewTeam]);

  const aboard = (shipId: string, except?: string) => ids.filter((id) => id !== except && picked[id] === shipId).length;
  const toggle = (agent: AgentView) => {
    setPicked((p) => {
      const next = { ...p };
      if (next[agent.id] !== undefined) { delete next[agent.id]; return next; }
      const free = ships.filter((x) => aboard(x.id) < x.seats);
      // Their own ship first, when it is ready and has a seat (1.77.0); then the hull the work wants.
      const best = free.find((x) => x.ownerId === agent.id) ?? free.find((x) => x.role === offer.wantsRole) ?? free.find((x) => x.role === offer.approachRole) ?? free[0];
      next[agent.id] = best ? best.id : '';
      return next;
    });
  };
  // An agent's rank in one of the job's skills, with where that puts them against the job's level.
  // An agent against the job in one of its skills: how far over or under its level they are, nothing more.
  const rankIn = (agent: AgentView, skillId: string | null): string => {
    const k = skillId ? agent.skills.find((x) => x.id === skillId) : undefined;
    if (!k) return '';
    const gap = k.rank + k.lift - offer.level;
    return gap === 0 ? 'at the job' : `${Math.abs(gap)} ${gap > 0 ? 'above' : 'below'}`;
  };
  // Where the best ready agent stands in a mission's main skill, against that mission's level: what tells the missions apart.
  const standing = (o: Offer): string => {
    const best = ready.map((a) => a.skills.find((k) => k.id === o.mainId)).filter((k): k is SkillView => !!k).sort((x, y) => y.rank + y.lift - x.rank - x.lift)[0];
    if (!best) return 'nobody is ready';
    const gap = best.rank + best.lift - o.level;
    return `your best ready is ${best.rankName}, ${gap === 0 ? 'at the job' : `${Math.abs(gap)} ${gap > 0 ? 'above' : 'below'} it`}`;
  };
  // The mission in one line: its skills, how it is flown in and out, who has the edge, what the job wants.
  const facts = [
    `${offer.main}${offer.second ? `, then ${offer.second}` : ''}`,
    `${offer.approach} approach: a ${offer.approachHull} hull, ${/^[AEIOU]/.test(offer.approachPilot) ? 'an' : 'a'} ${offer.approachPilot}`,
    `edge: ${offer.edge.join(' or ')}`,
    offer.wantsRole === 'battle' ? 'the job wants a battle hull' : offer.wantsRole === 'smuggler' ? 'the job wants a smuggler hull' : '',
    offer.wing ? 'more guns help' : '',
    offer.profile === 'high' ? 'high profile' : '',
  ].filter(Boolean).join(' · ');
  const send = () => act({ type: 'sendTeam', ...(JSON.parse(teamKey) as Team) });

  const job = (p: JobParts, fit: string): [string, number][] => [
    [`${offer.risk} risk`, p.base],
    [`${offer.main} against the job`, p.main],
    [offer.second ? `${offer.second} against the job` : '', p.second],
    ['team size', p.team],
    ['specialization', p.edge],
    [fit === 'good' ? 'the right hull' : fit === 'poor' ? 'the wrong hull' : '', p.fit],
    ['weapon', p.gear],
    ["the hull's tier", p.tier],
    ['more than one ship', p.wing],
    ['shields and weapons', p.arms],
    ['someone who wants them', p.wants],
    ["the ship's condition", p.condition],
  ];
  const move = (p: MoveParts, fit: string): [string, number][] => [
    [`${offer.risk} risk`, p.base],
    ['Piloting against the job', p.pilot],
    [offer.approachPilot, p.edge],
    [fit === 'good' ? `the right hull for a ${offer.approach} approach` : fit === 'poor' ? `the wrong hull for a ${offer.approach} approach` : '', p.fit],
    ["the hull's tier", p.tier],
    ["the ship's condition", p.condition],
    ['heat on the team', p.heat],
    ['a ship they know', p.trusty],
    ['heat sinks and thrusters', p.speed],
  ];
  const heat = view.rules.heat;
  // What is for the team and what is against it, in words: [when it helps, when it costs] for each part of the odds.
  const an = /^[AEIOU]/.test(offer.approachPilot) ? 'an' : 'a';
  const jobWords: Record<string, [string, string]> = {
    main: [`${offer.main} on the riskiest job is above the job`, `${offer.main} on the riskiest job is under the job`],
    second: [`${offer.second} is above the job`, `${offer.second} is under the job`],
    team: ['the size of the team', ''],
    edge: ['a specialist for this work', ''],
    fit: ['the hull the job wants', 'no hull of the kind the job wants'],
    gear: ['a better weapon', ''],
    tier: ['a better hull', ''],
    wing: ['more than one ship', ''],
    arms: ['a ship fitted with shields and weapons', ''],
    wants: ['someone on the team wants them', ''],
    regard: ['', `${offer.against ?? 'the target'} is watching for your people`],
    condition: ['', 'a ship in poor condition'],
  };
  const moveWords: Record<string, [string, string]> = {
    pilot: ['Piloting is above the job', 'Piloting is under the job'],
    edge: [`${an} ${offer.approachPilot} flying`, ''],
    fit: [`the right hull for a ${offer.approach} approach`, `the wrong hull for a ${offer.approach} approach`],
    tier: ['a better hull', ''],
    condition: ['', 'a ship in poor condition'],
    heat: ['', 'heat on the team'],
    trusty: ['a ship they know', ''],
    speed: ['a ship fitted with heat sinks and thrusters', ''],
  };
  const SIZE: Record<Reason['size'], string> = { slight: ' (a little)', plain: '', strong: ' (a lot)' };
  const said = (list: Reason[], words: Record<string, [string, string]>, side: Reason['side']): string =>
    list.filter((r) => r.side === side).map((r) => { const w = words[r.key]?.[side === 'for' ? 0 : 1]; return w ? `${w}${SIZE[r.size]}` : ''; }).filter(Boolean).join(', ') || 'nothing in particular';
  const pays = (o: Offer): string => (o.special === 'revenge' ? 'pays nothing: it settles the score' : o.special === 'breakout'
    ? `brings ${o.target ?? 'them'} home`
    : o.special === 'coverup'
      ? 'cools every agent, and the bay'
      : `a win brings ${salvage(o.salvage)}; ${coins(o.coins)} at ${pct(o.coinChance)}`);

  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-3 mb-3" role="radiogroup" aria-label="Missions on the board">
        {offers.map((o, i) => (
          <button
            key={`${i}:${o.kind}`}
            type="button"
            role="radio"
            aria-checked={i === at}
            onClick={() => setChosen(i)}
            className={`text-left rounded border px-3 py-2 transition-colors ${i === at ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/40'}`}
          >
            <div className="text-sm font-semibold text-foreground">{o.kindName}{(o.special === 'breakout' || o.special === 'revenge') && o.target ? `: ${o.target}` : ''}</div>
            <div className="flex flex-wrap gap-1 mt-1.5">
              <Pill tone="info">{o.levelName} level</Pill>
              <RiskPill risk={o.risk} />
              <Pill>{o.approach} approach</Pill>
              {o.profile === 'high' && <Pill tone="warn" title="Loud work and high-risk work draw attention: heat on everyone who goes, and exposure for the bay.">high profile</Pill>}
              {o.longOdds && <Pill tone={o.longOdds.word === 'no' ? 'bad' : 'warn'} title={longOddsLine(o) ?? undefined}>long odds</Pill>}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1.5">
              {o.main}{o.second ? `, then ${o.second}` : ''} · {o.minutes} min of play time
            </div>
            <div className="text-[11px] text-muted-foreground">In {o.main}, {standing(o)}.</div>
            <div className="text-[11px] text-muted-foreground">{pays(o)}</div>
            {o.giver && (
              <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-1 gap-y-0.5">
                For <Side name={o.giver} leader={o.giverLeader} pictureKey={o.giverKey} pictures={view.pictures} />
                {o.against && <>, against <Side name={o.against} leader={o.againstLeader} pictureKey={o.againstKey} pictures={view.pictures} /></>}
                {o.againstWord && <span className="text-amber-400">({o.againstWord})</span>}
                {o.againstLead && <span className="text-amber-400">(your aligned faction)</span>}
                {o.rival && <span>· a rival: pays 150%</span>}
              </div>
            )}
            {o.longOdds && <div className="text-[11px] text-amber-400">{longOddsLine(o)}</div>}
          </button>
        ))}
      </div>
      <div className="text-sm font-semibold text-foreground mb-0.5">{offer.kindName}</div>
      <p className="text-xs text-muted-foreground mb-3">{facts}</p>

      {/* Two who fell out and are to go out together next (1.84.1): said where the team is picked, until they have gone. */}
      {view.feud && <p className="text-xs text-amber-400 mb-2">{view.feud.a.name} and {view.feud.b.name} have fallen out. You said they go out together next.</p>}
      {ready.length === 0 && <p className="text-sm text-muted-foreground mb-3">Nobody is ready to go.</p>}
      {ready.length > 0 && ships.length === 0 && <p className="text-sm text-amber-400 mb-3">No ship is ready. A hull can be bought in the hangar.</p>}
      {ready.length > 0 && (
        <div className="space-y-1.5 mb-3">
          {ready.map((agent) => {
            const on = picked[agent.id] !== undefined;
            return (
              <div key={agent.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded border px-2 py-1.5 text-sm ${on ? 'border-primary/50 bg-primary/5' : 'border-border'}`}>
                <label className="flex items-center gap-2 min-w-[11rem]">
                  <input type="checkbox" checked={on} onChange={() => toggle(agent)} />
                  <AgentFace name={agent.name} spec={agent.spec} face={agent.face} rank={agent.skills.find((k) => k.id === agent.ownSkill)?.rank ?? 0} size={32} />
                  <span className="text-foreground">{called(agent.name, agent.nickname)}</span>
                </label>
                <span className="flex flex-wrap items-center gap-1">
                  {agent.reserve && <Pill tone="info" title={`In reserve: ${coins(view.rules.prices.reserveJob)} a mission.`}>the 07 · <Coins n={view.rules.prices.reserveJob} /></Pill>}
                  {!agent.reserve && <RestPill rest={agent.rest} />}
                  {agent.heat > 0 && <HeatPill heat={agent.heat} free={heat.free} hot={heat.coverupAt} />}
                  {!agent.reserve && (agent.mood !== 'content' || agent.notice) && <MoodPill mood={agent.mood} notice={agent.notice} />}
                  {agent.fellOutWith && <FellOutPill other={agent.fellOutWith} />}
                </span>
                <span className="text-xs text-muted-foreground min-w-[14rem]">
                  {agent.specName} · {offer.main} {rankIn(agent, offer.mainId)}{offer.second ? ` · ${offer.second} ${rankIn(agent, offer.secondId)}` : ''}
                  {offer.mainId !== 'piloting' && offer.secondId !== 'piloting' ? ` · Piloting ${rankIn(agent, 'piloting')}` : ''}
                </span>
                {on && (
                  <>
                    <select className={FIELD} value={picked[agent.id]} onChange={(e) => setPicked((p) => ({ ...p, [agent.id]: e.target.value }))} aria-label={`Ship for ${agent.name}`}>
                      <option value="">no ship</option>
                      {ships.map((x) => (
                        <option key={x.id} value={x.id} disabled={aboard(x.id, agent.id) >= x.seats}>
                          {x.name}{x.nickname ? ` "${x.nickname}"` : ''} · {x.hullName}, {count(x.seats, 'seat')}{x.band !== 'sound' ? ` · ${x.band} ${x.condition}%` : ''}{x.fit.speed ? ` · heat sinks ${x.fit.speed}` : ''}{x.fit.arms ? ` · shields ${x.fit.arms}` : ''}{x.ownerId === agent.id ? ' · theirs' : x.owner ? ` · ${x.owner}'s` : ''}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1 text-xs text-muted-foreground" title={`The ${offer.main} work itself. Whoever takes it is measured against the job${offer.mainId !== 'piloting' ? ' and theirs is the weapon that counts' : ''}; they learn 50% more, are 50% likelier to be hurt if the way out goes wrong, and are the likeliest not to come back when someone does not.`}>
                      <input
                        type="radio" name="riskiest" checked={lead === agent.id}
                        onChange={() => {
                          setRiskiest(agent.id);
                          // A pick of who flies that the new riskiest job rules out is dropped: on ship work they fly their own ship, on foot they leave it.
                          setFlies((f) => Object.fromEntries(Object.entries(f).filter(([shipId, agentId]) => (shipWork ? shipId !== picked[agent.id] : agentId !== agent.id))));
                        }}
                      /> riskiest job
                    </label>
                    {picked[agent.id] && (() => {
                      const shipId = picked[agent.id];
                      const inLeadShip = lead != null && picked[lead] === shipId;
                      const barred = shipWork ? inLeadShip && lead !== agent.id : lead === agent.id && aboard(shipId) > 1;
                      const why = barred
                        ? (shipWork ? 'On ship work the riskiest job is flying the lead ship: whoever takes it flies it.' : 'Whoever takes the riskiest job goes in on foot: someone else aboard flies the ship.')
                        : 'Flies this ship in and out. Getting in and getting out are measured on whoever flies the ship the riskiest job rides in.';
                      return (
                        <label className={`flex items-center gap-1 text-xs ${barred ? 'text-muted-foreground/50' : 'text-muted-foreground'}`} title={why}>
                          <input type="radio" name={`flies-${shipId}`} checked={flyerOf(shipId) === agent.id} disabled={barred} onChange={() => setFlies((f) => ({ ...f, [shipId]: agent.id }))} /> flies
                        </label>
                      );
                    })()}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}


      {preview && preview.read && preview.reasons && (
        <div className="mb-3">
          <div className="text-xs text-muted-foreground">{preview.read.by}&rsquo;s read of this team</div>
          <div className="text-sm text-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
            {/* The face of whoever reads: the keeper's, or the master's once one is picked for them (1.88.0). */}
            {readerFace(preview.read.by, view.bay?.master)
              ? (
                <KeeperFace
                  who={readerFace(preview.read.by, view.bay?.master) ?? 'keeper'}
                  look={preview.read.verdict} words={`${VERDICT[preview.read.verdict](ids.length > 1)}.`} size={72} reveal
                  fallback={<strong className="text-lg">{VERDICT[preview.read.verdict](ids.length > 1)}.</strong>}
                />
              )
              : <strong className="text-lg">{VERDICT[preview.read.verdict](ids.length > 1)}.</strong>}
            <span className="text-muted-foreground">The way out {WAY[preview.read.way]}.</span>
          </div>
          <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
            <div><span className="text-foreground">In and out</span> · for: {said(preview.reasons.move, moveWords, 'for')} · against: {said(preview.reasons.move, moveWords, 'against')}</div>
            <div><span className="text-foreground">The job</span> · for: {said(preview.reasons.job, jobWords, 'for')} · against: {said(preview.reasons.job, jobWords, 'against')}</div>
            {preview.phases && preview.odds != null && (
              <div className="text-amber-400">
                Debug view. The read behind the word: {pct(preview.read.win ?? 0)} to succeed, {pct(preview.read.clean ?? 0)} out clean, off by up to {Math.round((preview.read.margin ?? 0) * 100)} points.
                The true figures: the job succeeds {pct(preview.odds)}, everyone out clean {pct(preview.clean ?? 0)}.
                Getting in {pct(preview.phases.in.odds)} · {breakdown(move(preview.phases.in.parts, preview.phases.in.fit))}.
                The job {pct(preview.phases.job.odds)} · {breakdown(job(preview.phases.job.parts, preview.phases.job.fit))}.
                Getting out {pct(preview.phases.out.odds)}, the same test as getting in. A real run never shows any of it.
              </div>
            )}

            {preview.fee > 0 && <div className="text-amber-400">The 07 charges {coins(preview.fee)} for this mission.</div>}
            {offer.longOdds && <div className="text-amber-400">Long odds: whoever goes, a win pays {coins(offer.longOdds.coins)} for certain, on top of the rest.</div>}
          </div>
          {preview.problems.map((p) => <div key={p} className="text-xs text-amber-400 mt-1">{p}</div>)}
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center">
        <button type="button" className={BTN} disabled={busy || !preview?.ok} onClick={send}>Send the team: {offer.kindName}</button>
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => act({ type: 'passMission' })}>{view.board.sending ? 'Let the rest go' : offers.length > 1 ? 'Pass on all of them' : 'Pass on it'}</button>
        <span className="text-xs text-muted-foreground">
          {view.board.sending
            ? 'This dock’s action went on sending teams: more can go on what is left while you are here. What is not taken goes when you leave.'
            : 'Sending teams, or passing, is this dock’s action. Once one team has gone, more can go on the rest while you are here.'}
        </span>
      </div>
    </div>
  );
}

// ===== teams out: the phase each is in, the questions they hold on, and the debriefs waiting =====

/** Who went, and in what: each agent with their ship's icon. */
function TeamLine({ m, hulls }: { m: MissionView; hulls: HullOffer[] }) {
  return (
    <span className="text-xs text-muted-foreground inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
      {m.team.map((t, i) => {
        const h = t.hull ? hulls.find((x) => x.id === t.hull) : undefined;
        return (
          <span key={`${t.agent}:${i}`} className="inline-flex items-center gap-1">
            {t.agent ?? 'someone'}{t.riskiest || t.pilot ? ` (${[t.riskiest ? 'riskiest job' : '', t.pilot ? 'flying' : ''].filter(Boolean).join(', ')})` : ''}
            {t.ship && <> in <HullArt hull={t.hull} role={h?.role} tier={h?.tier} size={18} title={h?.name ?? t.ship} /> {t.ship}</>}
            {i < m.team.length - 1 ? ',' : ''}
          </span>
        );
      })}
    </span>
  );
}

const STEP_WORDS: Record<string, [string, string]> = {
  clean: ['clean', 'text-emerald-400'], seen: ['seen', 'text-red-400'],
  won: ['won', 'text-emerald-400'], failed: ['failed', 'text-red-400'], dropped: ['dropped', 'text-amber-400'],
  hot: ['hot', 'text-red-400'], bought: ['bought out', 'text-emerald-400'], low: ['lying low', 'text-amber-400'], cooled: ['waited out', 'text-amber-400'],
};
const STEPS: { key: 'in' | 'job' | 'out'; name: string }[] = [{ key: 'in', name: 'Getting in' }, { key: 'job', name: 'The job' }, { key: 'out', name: 'Getting out' }];

/** The three phases of one mission: which one the team is in, the play time left in it, and how each one went. */
function Track({ m }: { m: MissionView }) {
  const current = m.status === 'out' ? (m.phase === 'low' ? 'out' : m.phase) : null;
  return (
    <div className="grid grid-cols-3 gap-1.5 mt-2" role="list" aria-label="Mission phases">
      {STEPS.map((st) => {
        const word = m.track[st.key] ? STEP_WORDS[m.track[st.key] as string] : null;
        const now = current === st.key;
        return (
          <div key={st.key} role="listitem" className={`rounded border px-2 py-1 ${now ? 'border-primary bg-primary/10' : 'border-border'}`}>
            <div className={`text-xs ${now ? 'text-primary font-medium' : 'text-muted-foreground'}`}>{st.name}</div>
            <div className="text-[11px] min-h-[1rem]">
              {word && <span className={word[1]}>{word[0]}</span>}
              {now && m.question && <span className="text-amber-400">{word ? ' · ' : ''}holding for your word</span>}
              {now && !m.question && m.remainingSeconds != null && <span className="text-muted-foreground">{word ? ' · ' : ''}{minsLeft(m.remainingSeconds)} left</span>}
              {!word && !now && <span className="text-muted-foreground/50">{m.status === 'out' ? 'to come' : '—'}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A team's question. It can be answered from anywhere; the team holds until it is. */
function QuestionBox({ m, busy, act }: { m: MissionView; busy: boolean; act: TabProps['act'] }) {
  const q = m.question;
  if (!q) return null;
  return (
    <div className="mt-2 rounded border border-amber-400/50 bg-amber-400/5 p-2">
      <div className="text-sm font-medium text-foreground">{q.title}</div>
      <div className="text-xs text-muted-foreground mb-2">
        {q.text} They are holding for your word{q.heldSeconds >= 60 ? `, ${playTime(q.heldSeconds)} of play time so far` : ''}.
      </div>
      <div className="space-y-1.5">
        {q.choices.map((c) => (
          <div key={c.id} className="flex flex-wrap items-baseline gap-2">
            <button type="button" className={BTN_QUIET} disabled={busy || !c.canAfford} onClick={() => act({ type: 'decide', missionId: m.id, choice: c.id })}>
              <span className="text-foreground">{c.label}</span>
              {c.call != null ? ` · ${CALL[c.call]}` : ''}{c.coins != null ? <> · <Coins n={c.coins} /></> : ''}{c.minutes != null ? ` · +${c.minutes} min` : ''}
            </button>
            <span className="text-xs text-muted-foreground">{c.note}{c.canAfford ? '' : ' Not enough coins.'}</span>
            {c.truth != null && <span className="text-xs text-amber-400">true chance {pct(c.truth)}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

const list = (label: string, names: (string | null)[]): string => (names.length ? `, ${label} ${names.map((n) => n ?? 'someone').join(', ')}` : '');

function TeamsOutCard({ view, busy, act }: TabProps) {
  const out = view.missions.filter((m) => m.status === 'out');
  const asking = out.filter((m) => m.question);
  const flying = out.filter((m) => !m.question);
  // Debriefs waiting, in the order the teams came home: the first home first (1.84.0; it was the order sent).
  const back = firstHomeFirst(view.missions.filter((m) => m.status === 'back'));
  const atBay = !!view.bay?.docked;
  const head = (m: MissionView) => (
    <>
      <span className="text-sm font-medium text-foreground">{m.kindName}</span>
      <Pill>{m.levelName} level</Pill>
      <RiskPill risk={m.risk} />
      {m.profile === 'high' && <Pill tone="warn">high profile</Pill>}
      {m.longOdds && <Pill tone="warn" title="Sent on long odds: a win pays for certain.">long odds</Pill>}
      <TeamLine m={m} hulls={view.rules.hulls} />
    </>
  );
  return (
    <Card title="Teams out" right={`${out.length} out${asking.length ? ` · ${asking.length} holding for your word` : ''} · ${back.length} back`}>
      <div className="space-y-2">
        {asking.map((m) => (
          <div key={m.id} className="rounded border border-amber-400/50 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">{head(m)}</div>
            <Track m={m} />
            <QuestionBox m={m} busy={busy} act={act} />
          </div>
        ))}
        {back.map((m) => (
          <div key={m.id} className="rounded border border-sky-400/40 bg-sky-400/5 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              {head(m)}
              <button type="button" className={`${BTN} ml-auto`} disabled={busy || !atBay} title={atBay ? '' : 'Debriefs are collected at Bay 42a'} onClick={() => act({ type: 'collect', missionId: m.id })}>
                {atBay ? 'Collect the debrief' : 'Debrief waiting at Bay 42a'}
              </button>
            </div>
            <Track m={m} />
            {m.sealed && (
              <div className="text-xs text-amber-400 mt-1">
                Sealed: {m.sealed.aborted ? 'pulled out' : m.sealed.success ? 'won' : 'failed'}, brings {salvage(m.sealed.salvage)} and {coins(m.sealed.coins)}, exposure +{m.sealed.exposure}
                {list('injured', m.sealed.injured)}{list('picked up', m.sealed.arrested)}{m.sealed.dead ? `, ${m.sealed.dead} dead` : ''}
                {list('destroyed', m.sealed.shipsLost)}{list('damaged', m.sealed.shipsDamaged)}{m.sealed.gear.length ? `, gear: ${m.sealed.gear.join(', ')}` : ''}
              </div>
            )}
          </div>
        ))}
        {flying.map((m) => (
          <div key={m.id} className="rounded border border-border px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              {head(m)}
              <span className="text-xs text-muted-foreground ml-auto inline-flex flex-wrap items-center gap-1.5">
                {readerFace(m.read.by, view.bay?.master) && <KeeperFace who={readerFace(m.read.by, view.bay?.master) ?? 'keeper'} look={m.read.verdict} words={VERDICT[m.read.verdict](m.team.length > 1)} size={24} fallback={null} />}
                {whose(m.read.by)}: {VERDICT[m.read.verdict](m.team.length > 1)}; the way out {WAY[m.read.way]}
                {m.truth && <span className="text-amber-400"> · true {pct(m.truth.odds)} to succeed, {pct(m.truth.clean)} out clean</span>}
              </span>
            </div>
            <Track m={m} />
          </div>
        ))}
      </div>
    </Card>
  );
}

/**
 * The debriefs already collected, in the order the teams came home, the latest home first (1.84.0). It went by the
 * time of collection (1.77.0), but the play clock stands still at a dock, so debriefs collected at one dock tied and
 * fell back to the order sent. The latest shows; the older ones are a click away.
 */
function DebriefsCard({ view, busy, act }: { view: LepusView; busy: boolean; act: TabProps['act'] }) {
  const done = latestHomeFirst(view.missions.filter((m) => m.status === 'collected'));
  const [all, setAll] = useState(false);
  const dateOf = useDateOf();
  const won = done.filter((m) => m.debrief?.success).length;
  const pulled = done.filter((m) => m.debrief?.aborted).length;
  return (
    <Card title="Debriefs" right={`${won} won · ${done.length - won - pulled} failed${pulled ? ` · ${pulled} pulled out` : ''}, of the last ${done.length}`}>
      <div className="space-y-2">
        {(all ? done : done.slice(0, 1)).map((m) => (
          <div key={m.id} className="rounded border border-border px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="text-sm font-medium text-foreground">{m.kindName}</span>
              <Pill tone={m.debrief?.aborted ? 'warn' : m.debrief?.success ? 'good' : 'bad'}>{m.debrief?.aborted ? 'pulled out' : m.debrief?.success ? 'won' : 'failed'}</Pill>
              <Pill>{m.levelName} level</Pill>
              <RiskPill risk={m.risk} />
              {m.longOdds && <Pill tone="warn" title="Sent on long odds: a win paid for certain.">long odds</Pill>}
              <TeamLine m={m} hulls={view.rules.hulls} />
              <span className="text-xs text-muted-foreground ml-auto inline-flex flex-wrap items-center gap-1.5">
                {readerFace(m.read.by, view.bay?.master) && <KeeperFace who={readerFace(m.read.by, view.bay?.master) ?? 'keeper'} look={m.read.verdict} words={VERDICT[m.read.verdict](m.team.length > 1)} size={24} fallback={null} />}
                {m.debrief ? `${dateOf(m.debrief.day)} · ` : ''}{whose(m.read.by)}: {VERDICT[m.read.verdict](m.team.length > 1)}
                {m.truth && <span className="text-amber-400"> · true {pct(m.truth.odds)}</span>}
              </span>
            </div>
            {m.debrief?.lost && <MemorialBlock m={m.debrief.lost} day={m.debrief.day} saluted={!!m.debrief.saluted} busy={busy} onSalute={() => act({ type: 'salute', missionId: m.id })} />}
            {(m.debrief?.lines ?? []).map((line, i) => <div key={`${i}:${line}`} className="text-sm text-muted-foreground">{line}</div>)}
            {(m.debrief?.counted ?? []).length > 0 && (
              <div className="mt-1.5 pt-1.5 border-t border-border/50">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">What counted</div>
                {(m.debrief?.counted ?? []).map((line, i) => <div key={`${i}:${line}`} className="text-sm text-foreground/90">{line}</div>)}
              </div>
            )}
          </div>
        ))}
      </div>
      {done.length > 1 && (
        <button type="button" className={`${BTN_QUIET} mt-2`} onClick={() => setAll((v) => !v)}>{all ? 'Show the latest only' : `Older debriefs (${done.length - 1})`}</button>
      )}
    </Card>
  );
}
