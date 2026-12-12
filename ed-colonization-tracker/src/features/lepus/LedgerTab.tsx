import { useState } from 'react';
import type { TabProps } from './types';
import { Card, CoinGlyph, Fact, More, coins, num, playTime } from './ui';
import { useDateOf } from './calendar';

type Filter = 'all' | 'coins' | 'salvage';

/** The two currencies: what is in hand, what each is for, and every movement of either. */
export function LedgerTab({ view }: TabProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const dateOf = useDateOf();
  const { prices } = view.rules;
  const rows = view.ledger.filter((l) => filter === 'all' || l.cur === filter);
  const s = view.stats;
  const n = (key: string): number => Number(s[key] ?? 0);
  return (
    <div className="space-y-4">
      <Card title="Coins and salvage">
        <div className="flex flex-wrap gap-8">
          <Fact label="Void coins"><span className="text-2xl font-bold text-primary inline-flex items-center gap-1.5">{view.coins}<CoinGlyph size={20} /></span></Fact>
          <Fact label="Salvage"><span className="text-2xl font-bold text-foreground">{num(view.salvage)}</span></Fact>
        </div>
        {/* What each currency is for, behind a click (1.77.0). */}
        <More>
          <p>
            Coins are the rare currency: {coins(prices.onFootMission)} for each on-foot mission you complete yourself for your aligned faction, and now and then one from a won mission,
            likelier the higher the mission&rsquo;s level. They buy what is major: Bay 42a and its levels, recruits, ships, the doctor, bail.
            Salvage is the everyday one: every won mission brings some, more for riskier and higher work. It pays for repairs, gear, potential checks and hurrying a title.
          </p>
          <p className="mt-1.5">
            There is no rate between the two. Anything priced in salvage can be paid with {coins(prices.inPlaceOfSalvage)} in its place, whatever its size:
            the coin button sits beside the salvage one, on the Agents and Hangar tabs. Salvage never buys what coins buy.
          </p>
        </More>
      </Card>

      <Card title="The run so far">
        <div className="grid gap-x-8 gap-y-2 grid-cols-2 md:grid-cols-4">
          <Fact label="Coins in">{n('coinsFromOnFoot')} on foot · {n('coinsFromAgents')} from agents</Fact>
          <Fact label="Coins spent">{n('coinsSpent')}</Fact>
          <Fact label="Salvage in">{num(n('salvageFromJobs'))} from missions</Fact>
          <Fact label="Salvage spent">{num(n('salvageSpent'))}</Fact>
          <Fact label="Missions">{n('successes')} won · {n('failures')} failed{n('pulledOut') ? ` · ${n('pulledOut')} pulled out` : ''}</Fact>
          <Fact label="People">{n('injuries')} hurt · {n('arrests')} picked up · {n('deaths')} killed</Fact>
          <Fact label="Ships">{n('shipsDamaged')} damaged · {n('shipsLost')} destroyed · {n('shipsRepaired')} repaired</Fact>
          <Fact label="Gone">{n('left')} left sour · {n('retired')} stood down · {n('dismissed')} let go</Fact>
        </div>
      </Card>

      <Card
        title="Ledger"
        right={(
          <span className="flex gap-1">
            {(['all', 'coins', 'salvage'] as Filter[]).map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} className={`px-2 py-0.5 rounded border text-xs ${filter === f ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`} onClick={() => setFilter(f)}>
                {f === 'all' ? 'Both' : f === 'coins' ? 'Coins' : 'Salvage'}
              </button>
            ))}
          </span>
        )}
      >
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr><th className="pr-3 font-medium">When</th><th className="pr-3 font-medium">What</th><th className="pr-3 font-medium text-right">Change</th><th className="font-medium text-right">In hand</th></tr>
            </thead>
            <tbody>
              {rows.slice(0, 40).map((l, i) => (
                <tr key={`${l.at}:${i}`} className="border-t border-border/50">
                  <td className="py-1 pr-3 text-xs text-muted-foreground whitespace-nowrap" title={`Day ${l.day}, ${playTime(l.at)} of play time`}>{dateOf(l.day)}</td>
                  <td className="py-1 pr-3 text-muted-foreground">{l.why}</td>
                  <td className={`py-1 pr-3 text-right font-mono whitespace-nowrap ${l.delta > 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {l.delta > 0 ? '+' : '−'}{num(Math.abs(l.delta))} {l.cur === 'coins' ? (Math.abs(l.delta) === 1 ? 'coin' : 'coins') : 'salvage'}
                  </td>
                  <td className="py-1 text-right font-mono text-foreground whitespace-nowrap">{num(l.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
