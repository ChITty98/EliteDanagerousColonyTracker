import { useState } from 'react';
import type { Setup } from './types';
import { BTN, BTN_QUIET, Card, FIELD, coins, when } from './ui';

interface Props { setup: Setup; busy: boolean; start: (leadFaction: string) => void }

/**
 * Before your run has begun: what it will read from the game, and the one choice it needs, the aligned faction. The
 * list is the factions the game's journal has shown your standing with; nothing is typed in.
 */
export function StartCard({ setup, busy, start }: Props) {
  const [lead, setLead] = useState('');
  const [sure, setSure] = useState(false);
  const allied = setup.factions.filter((f) => f.allied);
  const others = setup.factions.filter((f) => !f.allied);
  const picked = setup.factions.find((f) => f.name === lead) ?? null;
  const pick = (name: string) => { setLead(name); setSure(false); };
  return (
    <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card title="Begin your run" right="not begun">
        <p className="text-sm text-muted-foreground mb-3 max-w-2xl">
          Your run is Dark Lepus played from your own game. From the moment it begins it follows the game&rsquo;s journal, and
          it starts at zero: nothing done before then counts.
        </p>
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">What it reads</div>
        <ul className="list-disc ml-5 space-y-1 text-sm text-muted-foreground mb-3 max-w-2xl">
          <li>Where you dock, and which faction runs the station. Bay 42a is bought, for {coins(setup.rules.bay)}, at a port or outpost your aligned faction controls, once you are Allied with them and know its people by name.</li>
          <li>Play time: counted while the game is writing its journal. A quiet stretch counts for {setup.rules.quietGapMinutes} minutes at most.</li>
          <li>On-foot missions you complete for your aligned faction: {coins(setup.rules.onFootMission)} each. For one of its rivals, in a system where it is present: {coins(setup.rules.onFootRival)}.</li>
          <li>The factions of each system you jump into or load in, and how much influence each holds: who your aligned faction&rsquo;s rivals are, and how it is doing.</li>
          <li>What you buy at Pioneer Supplies and what you sell or trade at the bar, for errands.</li>
          <li>The galaxy&rsquo;s daily tick, which turns the day. With no tick seen, the day turns {setup.rules.dayHours} hours after it last did.</li>
          <li>Your commander name, to say whose run it is{setup.commander ? <>: this one follows <span className="text-foreground">CMDR {setup.commander}</span></> : ''}. Another commander on this computer is read past, and never named.</li>
        </ul>
        <p className="text-sm text-muted-foreground mb-4 max-w-2xl">
          It never reads your credit balance, and it never names anyone the game shows on screen unless you type the
          name in.
        </p>

        <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Your aligned faction</div>
        {setup.factions.length === 0 ? (
          <p className="text-sm text-amber-400 max-w-2xl">
            The journal has not shown your standing with any faction yet. It does when you load the game or jump into a
            system: the factions there are listed here straight after.
          </p>
        ) : (
          <div className="space-y-2 max-w-2xl">
            <select id="lepus-aligned-faction" className={`${FIELD} w-full max-w-md`} value={lead} onChange={(e) => pick(e.target.value)} aria-label="Aligned faction">
              <option value="">Choose a faction…</option>
              {allied.length > 0 && <optgroup label="Allied">{allied.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}</optgroup>}
              {others.length > 0 && <optgroup label="Not Allied yet">{others.map((f) => <option key={f.name} value={f.name}>{f.name} · {f.standing}</option>)}</optgroup>}
            </select>
            <p className="text-xs text-muted-foreground">
              The factions the journal has shown your standing with, the ones you were near most recently first. The choice
              holds for the whole run: Bay 42a, its recruits and the coins from on-foot work all follow it.
            </p>
            {picked && (
              <div className="space-y-1 text-xs text-muted-foreground">
                {!picked.allied && (
                  <p className="text-amber-400">You are {picked.standing} with {picked.name}. You need to be Allied with them to begin.</p>
                )}
                <p>
                  Its ports and outposts you have docked at:{' '}
                  {picked.ports.length
                    ? <span className="text-foreground">{picked.ports.slice(0, 4).map((p) => (p.system ? `${p.station} (${p.system})` : p.station)).join(', ')}{picked.ports.length > 4 ? `, and ${picked.ports.length - 4} more` : ''}</span>
                    : <span className="text-amber-400">none yet. Dock at one, then begin.</span>}
                </p>
                <p>Its rivals, the factions seen where it is: {picked.rivals.length ? <span className="text-foreground">{picked.rivals.join(', ')}</span> : 'none seen yet'}.</p>
                <p>Before Bay 42a, you learn who is who: the bay station&rsquo;s bartender, Pioneer Supplies trader and contact, and {picked.name}&rsquo;s leader, whose name is on the services screen of its stations. Rivals&rsquo; leaders, and a picture of each leader, can be added on the Regard card.</p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {sure && picked ? (
                <>
                  <span className="text-sm text-foreground">Begin with {picked.name}? It cannot be changed later.</span>
                  <button type="button" className={BTN} disabled={busy} onClick={() => start(picked.name)}>Begin</button>
                  <button type="button" className={BTN_QUIET} onClick={() => setSure(false)}>Not yet</button>
                </>
              ) : (
                <button type="button" className={BTN} disabled={busy || !picked || !picked.allied || !picked.ports.length} onClick={() => setSure(true)}>Begin your run</button>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card title="From the game" right={setup.inGame ? 'in the game' : 'not in the game'}>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div>
            {setup.docked
              ? <>Docked at <span className="text-foreground">{setup.docked.station}</span>{setup.docked.faction ? `, run by ${setup.docked.faction}` : ', no faction'}.</>
              : 'Not docked, as far as the journal shows.'}
          </div>
          <div>{setup.heardAt ? `Last line from the game: ${when(setup.heardAt)}.` : 'No line from the game has been read yet.'}</div>
        </div>
      </Card>
    </div>
  );
}
