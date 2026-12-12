import { useEffect, useState } from 'react';
import type { LepusView, PersonRole, RealView, Send } from './types';
import { BTN, BTN_QUIET, Card, FIELD, Feed, count, playTime, salvage, when } from './ui';
import { useDateOf } from './calendar';

interface Props { view: LepusView; busy: boolean; act: Send; real: Send }

/**
 * Your run's Journal tab (1.73.0): where the game's journal has you, your own work at the bay's station, and what
 * happened. Nothing here stands in for the game: only the game moves a real run.
 */
export function RealJournal({ view, busy, act, real }: Props) {
  const r = view.real;
  if (!r) return null;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <FromTheGame view={view} r={r} />
        {r.people && <PeopleCard people={r.people} busy={busy} act={act} />}
        <ErrandCard r={r} busy={busy} act={act} />
        <ContactCard view={view} r={r} busy={busy} act={act} />
      </div>
      <Card title="What happened"><Feed feed={view.feed} /></Card>
      <PutAside busy={busy} real={real} />
    </div>
  );
}

function FromTheGame({ view, r }: { view: LepusView; r: RealView }) {
  const d = view.dock;
  const dateOf = useDateOf();
  return (
    <Card title="From the game" right={r.inGame ? 'in the game' : 'not in the game'}>
      <div className="space-y-1 text-xs text-muted-foreground">
        <div>{r.commander ? <>This run follows <span className="text-foreground">CMDR {r.commander}</span>.</> : 'The journal has not named this run’s commander yet.'}</div>
        {r.otherCommander && <div className="text-amber-400">Your other commander is in the game: this run waits until you are back.</div>}
        <div>
          {!d || r.place === 'unknown' ? 'The journal has not shown a dock since your run began.'
            : r.place === 'away' ? <>In flight. Last docked at <span className="text-foreground">{d.station}</span>.</>
              : <>{r.place === 'onFoot' ? 'On foot at ' : 'Docked at '}<span className="text-foreground">{d.station}</span>{d.faction ? `, run by ${d.faction}` : ', no faction'}.</>}
        </div>
        <div>
          Play time <span className="text-foreground">{playTime(view.clock.playSeconds)}</span> · day <span className="text-foreground">{view.clock.day}</span>
          {view.calendar?.day0 ? <>, <span className="text-foreground">{dateOf(view.clock.day)}</span></> : null}.
        </div>
        <div>{r.heardAt ? `Last line from the game: ${when(r.heardAt)}.` : 'No line from the game has been read since your run began.'}</div>
        <div>
          {r.dayTurnedAt && r.dayTurnedAt !== r.startedAt ? `The day last turned ${when(r.dayTurnedAt)}.` : 'The day has not turned since your run began.'}
          {' '}It turns with the galaxy&rsquo;s daily tick{r.tickSeen ? '' : ' (none seen yet)'}, or {r.dayHours} hours after it last did.
        </div>
        <div>Play time counts while the game is writing its journal; a quiet stretch counts for {r.quietGapMinutes} minutes at most.</div>
        {r.startedAt && <div>Your run began {when(r.startedAt)}.</div>}
      </div>
    </Card>
  );
}

function PersonRow({ role, canName, busy, act }: { role: PersonRole; canName: boolean; busy: boolean; act: Send }) {
  const [draft, setDraft] = useState(role.name ?? '');
  useEffect(() => { setDraft(role.name ?? ''); }, [role.name]);
  const changed = draft.trim() !== '' && draft.trim() !== (role.name ?? '');
  const id = `lepus-person-${role.id}`;
  return (
    <div>
      <label htmlFor={id} className="block text-[11px] uppercase tracking-wide text-muted-foreground mb-1">{role.label}</label>
      <div className="flex gap-1.5">
        <input
          id={id} className={`${FIELD} min-w-0 flex-1 text-xs`} value={draft} maxLength={40} disabled={!canName}
          placeholder={canName ? 'the name the game shows' : 'not on foot there yet'}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="button" className={BTN_QUIET} disabled={busy || !canName || !changed} onClick={() => void act({ type: 'namePerson', role: role.id, name: draft })}>
          {role.name ? 'Change' : 'Save'}
        </button>
      </div>
    </div>
  );
}

/** The aligned faction's leader (1.81.0): named from the services screen of a station it runs, with no walk needed. */
function LeaderRow({ leader, busy, act }: { leader: { faction: string; name: string | null }; busy: boolean; act: Send }) {
  const [draft, setDraft] = useState(leader.name ?? '');
  useEffect(() => { setDraft(leader.name ?? ''); }, [leader.name]);
  const changed = draft.trim() !== '' && draft.trim() !== (leader.name ?? '');
  const id = 'lepus-person-leader';
  return (
    <div>
      <label htmlFor={id} className="block text-[11px] uppercase tracking-wide text-muted-foreground mb-1">{leader.faction}&rsquo;s leader</label>
      <div className="flex gap-1.5">
        <input
          id={id} className={`${FIELD} min-w-0 flex-1 text-xs`} value={draft} maxLength={60} placeholder="the name on its services screen"
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="button" className={BTN_QUIET} disabled={busy || !changed} onClick={() => void act({ type: 'nameLeader', faction: leader.faction, name: draft })}>
          {leader.name ? 'Change' : 'Save'}
        </button>
      </div>
    </div>
  );
}

/** The station's three people's name fields and the faction's leader, and a line on how a name is taken. Also used on its own in the Bay 42a card. */
export function PeopleFields({ people, busy, act, wide = false }: { people: NonNullable<RealView['people']>; busy: boolean; act: Send; wide?: boolean }) {
  return (
    <div>
      <div className={`grid gap-2.5 ${wide ? 'sm:grid-cols-2 xl:grid-cols-4' : ''}`}>
        {people.roles.map((role) => <PersonRow key={role.id} role={role} canName={people.canName} busy={busy} act={act} />)}
        {people.leader && <LeaderRow leader={people.leader} busy={busy} act={act} />}
      </div>
      <p className="text-[11px] text-muted-foreground mt-2">
        {people.canName
          ? 'Type each name as the game shows it: it is taken on your word, since the game writes no names to its journal.'
          : `Get out at ${people.station} first: a name is taken once the journal has had you on foot there.`}
        {' '}The leader&rsquo;s name is on the services screen of any station their faction runs, so it needs no walk.
      </p>
    </div>
  );
}

function PeopleCard({ people, busy, act }: { people: NonNullable<RealView['people']>; busy: boolean; act: Send }) {
  return (
    <Card title="The station's people" right={`${people.named} of ${people.of} named`}>
      <p className="text-xs text-muted-foreground mb-3">
        {people.forBay
          ? <>Bay 42a&rsquo;s station, <span className="text-foreground">{people.station}</span>. Its people are spoken of by the names you give here, and only by their role until you do.</>
          : <><span className="text-foreground">{people.station}</span>: a station Bay 42a could be bought at. It needs these three known by name first.</>}
      </p>
      <PeopleFields people={people} busy={busy} act={act} />
    </Card>
  );
}

function ErrandCard({ r, busy, act }: { r: RealView; busy: boolean; act: Send }) {
  const e = r.errand;
  return (
    <Card title="An errand" right={r.errandsDone ? `${r.errandsDone} done` : undefined}>
      {!e ? <p className="text-xs text-muted-foreground">{r.errandNote}</p> : (
        <div className="space-y-2">
          <div className="text-sm text-foreground">{e.name}</div>
          <p className="text-xs text-muted-foreground">{e.text}</p>
          <p className="text-xs text-foreground">{e.ask} It pays {salvage(e.salvage)}, as soon as the journal shows it.</p>
          {e.untried && (
            <p className="text-[11px] text-amber-400">
              The journal line that proves this one has not registered in your run yet. If your trade does not show here,
              pass on the errand: nothing is lost.
            </p>
          )}
          <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void act({ type: 'passErrand' })}>Pass on it</button>
        </div>
      )}
    </Card>
  );
}

function ContactCard({ view, r, busy, act }: { view: LepusView; r: RealView; busy: boolean; act: Send }) {
  const c = r.contact;
  return (
    <Card title="The contact's work" right={r.contactJobsDone ? `${r.contactJobsDone} done` : undefined}>
      {!c ? <p className="text-xs text-muted-foreground">{r.contactNote}</p> : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{c.text}</p>
          <p className="text-xs text-foreground">On top of the mission&rsquo;s own coins: {c.prize.charAt(0).toLowerCase() + c.prize.slice(1)}.</p>
          <p className="text-[11px] text-muted-foreground">
            It counts when the mission is for {view.leadFaction}, is taken while you are docked at {view.bay?.station ?? 'the bay'}, and is completed.
            The game does not say who offered a mission, only which faction it was for.
          </p>
          <p className="text-[11px] text-muted-foreground">
            {c.taken > 0
              ? `${count(c.taken, 'mission')} in hand. The offer waits for ${c.taken === 1 ? 'it' : 'them'}.`
              : c.daysLeft > 0 ? `It lapses in ${count(c.daysLeft, 'daily tick')} if no mission is taken up.` : 'It lapses at the next daily tick if no mission is taken up.'}
          </p>
          <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void act({ type: 'passContact' })}>Pass on it</button>
        </div>
      )}
    </Card>
  );
}

function PutAside({ busy, real }: { busy: boolean; real: Send }) {
  const [sure, setSure] = useState(false);
  if (!sure) {
    return <div className="text-right"><button type="button" className="text-[11px] text-muted-foreground underline" onClick={() => setSure(true)}>Put this run aside…</button></div>;
  }
  return (
    <Card title="Put this run aside?">
      <p className="text-xs text-muted-foreground mb-3">
        Your run stops here. A copy of it is kept beside the app, and a new run starts at zero with an aligned faction of
        your choosing. It does not come back by itself.
      </p>
      <div className="flex gap-2">
        <button type="button" className={BTN} disabled={busy} onClick={() => { setSure(false); void real({ type: 'abandon', sure: true }); }}>Put it aside</button>
        <button type="button" className={BTN_QUIET} onClick={() => setSure(false)}>Keep it</button>
      </div>
    </Card>
  );
}
