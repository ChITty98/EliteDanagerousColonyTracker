import { useState, type ReactNode } from 'react';
import type { LepusView, Send, Summary } from './types';
import { BTN, BTN_QUIET, Card, FIELD, Feed, count, num, pct, playTime } from './ui';

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">{label}</div>
    <div className="flex flex-wrap gap-1.5 items-center">{children}</div>
  </div>
);

/**
 * The simulation's controls, in one strip above the tabs (1.73.0): a button for each thing the game's journal would
 * report, so every rule can be tried without flying. The rarer ones (fast-forward, starting over) are on the Journal tab.
 */
export function SimStrip({ view, busy, sim }: { view: LepusView; busy: boolean; sim: Send }) {
  const [loop, setLoop] = useState({ minutes: 8, tickEvery: 8 }); // the commander's own pace: see SIM_LOOP in rules.js
  const toTick = Math.max(1, loop.tickEvery - (view.simLoop?.docksSinceTick ?? 0));
  const here = view.dock;
  const sep = <span className="text-border" aria-hidden="true">|</span>;
  return (
    <div className="rounded-lg border border-amber-400/30 bg-amber-400/5 px-3 py-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground" role="group" aria-label="Simulation controls">
      <span className="text-[10px] font-semibold uppercase tracking-widest text-amber-400">Simulation</span>
      <span>{here ? <>at <span className="text-foreground">{here.station}</span></> : 'not docked'}</span>
      {sep}
      <button type="button" className={BTN} disabled={busy} onClick={() => sim({ type: 'next', ...loop })} title={loop.tickEvery > 0 ? `A loop of play time and a dock at ${view.bay ? 'Bay 42a' : 'an aligned-faction station'}. ${toTick} more ${toTick === 1 ? 'dock' : 'docks'} until the day turns by itself.` : 'A loop of play time and a dock. With 0 the day never turns by itself.'}>Next dock</button>
      <label className="flex items-center gap-1">
        <input type="number" min={1} id="lepus-loop-minutes" className={`${FIELD} w-12 text-xs`} value={loop.minutes} onChange={(e) => setLoop((l) => ({ ...l, minutes: Math.max(1, parseInt(e.target.value, 10) || 1) }))} />
        min a loop
      </label>
      <label className="flex items-center gap-1">
        tick every
        <input type="number" min={0} id="lepus-loop-tick" className={`${FIELD} w-12 text-xs`} value={loop.tickEvery} onChange={(e) => setLoop((l) => ({ ...l, tickEvery: Math.max(0, parseInt(e.target.value, 10) || 0) }))} />
        docks
      </label>
      {sep}
      <span>Dock:</span>
      <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'dock', where: 'lead' })}>{view.bay ? 'Bay 42a' : 'Aligned station'}</button>
      <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'dock', where: 'elsewhere' })}>Elsewhere</button>
      <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'dock', where: 'carrier' })}>Carrier</button>
      {sep}
      <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'onfoot' })} title="An on-foot mission completed for the aligned faction.">On-foot mission +{view.rules.prices.onFootMission}</button>
      <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'onfoot', side: 'rival' })} title="An on-foot mission completed for a rival of the aligned faction, where the aligned faction is present.">For a rival +{view.rules.prices.onFootRival}</button>
      {view.bay && <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'lose' })} title="The aligned faction loses two points of influence in the bay's system, as the next reading there would show.">Aligned faction loses ground</button>}
      {sep}
      {[5, 10, 20, 40].map((m) => <button key={m} type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'time', minutes: m })}>+{m} min</button>)}
      <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'tick' })}>Pass a day</button>
    </div>
  );
}

interface JournalProps { view: LepusView; busy: boolean; sim: Send; summary: Summary | null; debug: boolean; setDebug: (on: boolean) => void }

/** The simulation's Journal tab: what happened, fast-forward, starting over, and the dice, which show nowhere else. */
export function SimJournal({ view, busy, sim, summary, debug, setDebug }: JournalProps) {
  const [ff, setFf] = useState({ docks: 20, minutesPerLoop: 12, onFootEvery: 10, tickEvery: 20 });
  const [seed, setSeed] = useState('');
  const [lead, setLead] = useState(view.leadFaction);
  const [sure, setSure] = useState(false);
  const field = (key: keyof typeof ff, label: string, min: number) => (
    <label className="flex items-center gap-1 text-xs text-muted-foreground">
      <input type="number" min={min} className={`${FIELD} w-14 text-xs`} value={ff[key]} onChange={(e) => setFf((f) => ({ ...f, [key]: Math.max(min, parseInt(e.target.value, 10) || min) }))} />
      {label}
    </label>
  );
  const reset = async () => {
    setSure(false);
    await sim({ type: 'reset', seed: seed.trim() ? Number(seed) : undefined, leadFaction: lead });
  };
  return (
    <div className="space-y-4">
      <Card title="What happened"><Feed feed={view.feed} /></Card>
      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <Card title="Fast-forward and starting over">
          <div className="space-y-3">
            <Row label="Fast-forward">
              {field('docks', 'docks,', 1)}
              {field('minutesPerLoop', 'min a loop,', 1)}
              {field('onFootEvery', 'loops per on-foot mission,', 0)}
              {field('tickEvery', 'loops per tick', 0)}
              <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => sim({ type: 'fastforward', ...ff })}>Run</button>
            </Row>
            <p className="text-[11px] text-muted-foreground">
              Plays it plainly: buys the bay, collects every debrief, takes every candidate it can pay for, sends the team
              with the best chance or passes under 50%, keeps house, and never spends coins on a question. 0 means never.
            </p>
            {summary && <SummaryBox s={summary} />}
            <Row label="Start over">
              <input className={`${FIELD} w-20 text-xs`} placeholder="seed" value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ''))} aria-label="Seed for the dice" />
              <input className={`${FIELD} w-40 text-xs`} placeholder="aligned faction" value={lead} onChange={(e) => setLead(e.target.value)} aria-label="Aligned faction" />
              {sure
                ? <><button type="button" className={BTN} disabled={busy} onClick={() => void reset()}>Wipe the simulation</button><button type="button" className={BTN_QUIET} onClick={() => setSure(false)}>Keep it</button></>
                : <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => setSure(true)}>Reset</button>}
            </Row>
            <p className="text-[11px] text-muted-foreground">
              The same seed and the same clicks replay the same game. Leave the seed empty for a new one.
              {view.final ? ' This run has had its reckoning: it is copied aside before the new one starts, and its score is kept.' : ''}
            </p>
          </div>
        </Card>
        <Dice view={view} debug={debug} setDebug={setDebug} />
      </div>
    </div>
  );
}

function Dice({ view, debug, setDebug }: { view: LepusView; debug: boolean; setDebug: (on: boolean) => void }) {
  return (
    <Card title="The dice" right={<label className="flex items-center gap-1"><input type="checkbox" checked={debug} onChange={(e) => setDebug(e.target.checked)} /> show what is hidden</label>}>
      {!debug || !view.debug ? (
        <p className="text-xs text-muted-foreground">
          Sealed results, the recruit count, every roll, the true chances behind the master&rsquo;s read, what each agent hides, and where Orion&rsquo;s hunt stands.
          Simulation only: a real run keeps them out of sight.
        </p>
      ) : (
        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">
            Seed <span className="font-mono text-foreground">{view.debug.rng.seed}</span> · {count(view.debug.rng.rolls, 'draw')} so far.
            Docks counted for recruiting: <span className="text-foreground">{view.debug.recruit.counted}</span>; the next check is on counted dock {view.debug.recruit.nextCheckOnCountedDock}, at {pct(view.debug.recruit.chance)}.
          </div>
          {/* What the page never shows (1.85.0): where Orion's hunt stands, the legend as a figure, and the score as the run stands. */}
          {view.debug.hunt && (
            <div className="text-xs text-muted-foreground">
              Orion&rsquo;s hunt: <span className="font-mono text-foreground">{view.debug.hunt.at}</span> of {view.debug.hunt.length} steps
              {view.debug.hunt.over ? ` (over: ${view.debug.hunt.over})` : view.debug.hunt.arrived ? ' (through the door)' : ''}
              ; {count(view.debug.hunt.trails, 'false trail')} laid, the next worth <span className="font-mono text-foreground">{view.debug.hunt.nextTrail}</span>.
              {' '}The legend: <span className="font-mono text-foreground">{num(view.debug.legendPoints)}</span>.
              {' '}The score as the run stands: <span className="font-mono text-foreground">{num(view.debug.score.total)}</span>.
            </div>
          )}
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-[11px]">
              <thead className="text-muted-foreground text-left sticky top-0 bg-card">
                <tr><th className="pr-2 font-medium">Roll</th><th className="pr-2 font-medium text-right">Chance</th><th className="pr-2 font-medium text-right">Rolled</th><th className="font-medium">Result</th></tr>
              </thead>
              <tbody>
                {view.debug.log.map((r, i) => (
                  <tr key={`${r.n}:${i}`} className="border-t border-border/40 align-top">
                    <td className="pr-2 py-0.5 text-muted-foreground" title={`day ${r.day} · ${playTime(r.at)} of play time`}>{r.what}</td>
                    <td className="pr-2 py-0.5 text-right font-mono text-muted-foreground">{r.chance == null ? '' : pct(r.chance)}</td>
                    <td className="pr-2 py-0.5 text-right font-mono text-muted-foreground">{r.value == null ? '' : r.value.toFixed(3)}</td>
                    <td className={`py-0.5 ${r.result === 'yes' ? 'text-emerald-400' : r.result === 'no' ? 'text-muted-foreground' : 'text-foreground'}`}>{r.result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );
}

function SummaryBox({ s }: { s: Summary }) {
  const rate = s.successes + s.failures ? pct(s.successes / (s.successes + s.failures)) : 'none back yet';
  return (
    <div className="rounded border border-border bg-muted/20 p-2 text-xs text-muted-foreground space-y-0.5">
      <div className="text-foreground">{count(s.docks, 'dock')} · {playTime(s.playMinutes * 60)} of play time</div>
      {s.bayBoughtAtDock != null && <div>Bay 42a bought at dock {s.bayBoughtAtDock} of the run.</div>}
      <div>Coins: +{s.coinsFromOnFoot} on foot ({count(s.onFootMissions, 'mission')}), +{s.coinsFromAgents} from agents, {s.coinsSpent} spent; {s.coinsNow} in hand.</div>
      <div>Salvage: +{num(s.salvageFromJobs)} from missions, {num(s.salvageSpent)} spent; {num(s.salvageNow)} in hand.</div>
      <div>Recruiting: {count(s.candidates, 'candidate')}, {s.recruits} taken on. Hulls bought: {s.shipsBought}.</div>
      <div>Missions: {s.missionsSent} sent, {s.successes} won, {s.failures} failed ({rate}); {s.missionsPassed} passed on.</div>
      <div>Questions from teams: {s.questions}, each given the plain answer.</div>
      <div>Cost: {count(s.injuries, 'injury', 'injuries')}, {count(s.arrests, 'arrest')}, {count(s.deaths, 'death')}; {count(s.shipsDamaged, 'ship')} damaged, {s.shipsLost} destroyed; {count(s.gearDamaged, 'piece')} of gear damaged.</div>
      <div>
        The bay: went dark {s.wentDark === 1 ? 'once' : `${s.wentDark} times`}{s.baysLost ? `, and was found ${s.baysLost === 1 ? 'once' : `${s.baysLost} times`}` : ''}
        {s.exposureNow != null ? `; exposure now ${s.exposureNow}` : ''}. Agents gone: {s.left} left sour, {s.retired} stood down.
        Now {count(s.agentsNow, 'agent')}, {count(s.shipsNow, 'ship')}.
      </div>
      <div>
        {s.reckoningAtDock != null
          ? `The reckoning came at dock ${s.reckoningAtDock} of these: ${s.ending}, with a score of ${num(s.score ?? 0)}.`
          : s.ending ? `The reckoning has come: ${s.ending}, with a score of ${num(s.score ?? 0)}.` : `Orion is ${s.huntWord}. Plain play lays no false trail.`}
      </div>
    </div>
  );
}
