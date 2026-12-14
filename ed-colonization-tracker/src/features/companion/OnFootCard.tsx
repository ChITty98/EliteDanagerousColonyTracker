import { Link } from 'react-router-dom';
import { placeOf, useLiveWalk, useOnFoot, type Tally } from '@/features/onfoot/useOnFoot';
import { TargetPicker } from '@/features/onfoot/TargetPicker';
import { KeyCodes, WalkMap } from '@/features/onfoot/WalkMap';

const sum = (items: Tally[]): number => items.reduce((n, t) => n + t.count, 0);

/**
 * 🥾 On foot — the 2nd Screen's view of on-foot work: what the active target still needs and where it turns up,
 * and the counters for the visit in progress. Hidden until there is a target with something missing, or the
 * commander is on the ground. While on the ground it reads mission, map, key codes (1.94.0).
 */
export function OnFootCard() {
  const { data, setTarget, markLocker } = useOnFoot();
  // The live map (1.90.0): asked for only while on the ground after a landing.
  const live = useLiveWalk(!!data && !!data.now && data.now.kind === 'landed');
  if (!data) return null;
  const missing = data.list ? data.list.rows.filter((r) => r.missing > 0) : [];
  const now = data.now;
  if (!now && !missing.length) return null;
  const met = now ? now.missions.find((m) => m.targetMetHere) : null;
  return (
    <div className="bg-card border border-amber-500/30 rounded-lg px-4 py-3 mb-4">
      <div className="flex items-baseline gap-2 mb-1.5">
        <h3 className="text-sm font-semibold text-amber-400">{'\u{1F97E}'} On foot</h3>
        <span className="text-xs text-muted-foreground truncate">{now ? placeOf(now) : data.list ? data.list.target.label : ''}</span>
        <Link to="/on-foot" className="ml-auto text-xs text-muted-foreground hover:text-foreground shrink-0">open</Link>
      </div>

      {now && (
        <div className="text-xs text-muted-foreground mb-2 space-y-0.5">
          {now.faction && <div>{[now.faction, now.government, now.economies.join(' / ')].filter(Boolean).join(' · ')}</div>}
          {now.missions.map((m) => (
            <div key={m.id} className={m.targetMetHere ? 'text-emerald-300' : 'text-foreground'}>
              {m.title}{m.targetMetHere ? ` · target met${m.returnTo ? `, return to ${m.returnTo}` : ''}` : ''}
            </div>
          ))}
          <div className="text-foreground tabular-nums">
            {now.kills.bounty} bounty {now.kills.bounty === 1 ? 'kill' : 'kills'}
            {met && met.atLeastKills != null && met.atLeastKills > now.kills.bounty ? ` (at least ${met.atLeastKills} in all)` : ''}
            {/* Counts only (1.94.0): the lists are on the On Foot page; here they pushed the map and the codes down. */}
            {now.pickedUp.length > 0 && ` · ${sum(now.pickedUp)} picked up`}
            {now.received.length > 0 && ` · ${sum(now.received)} downloaded`}
          </div>
        </div>
      )}
      {now && live && <div className="mb-2"><WalkMap detail={live} here={live.here} earlier={live.earlier} codes={data.codes ?? null} follow compact /></div>}
      {now && data.codes && <div className="mb-2"><KeyCodes codes={data.codes} onMark={markLocker} compact /></div>}

      {data.list && missing.length > 0 && (
        <div className="space-y-1">
          {!now && <div className="text-[11px] text-muted-foreground">Still to find for {data.list.target.label}:</div>}
          {now && <div className="text-[11px] text-muted-foreground">{data.list.target.label}</div>}
          {missing.map((r) => (
            <div key={r.name} className="flex items-baseline gap-2 text-xs">
              <span className="font-medium text-foreground shrink-0">{r.label}</span>
              <span className="tabular-nums text-amber-400 shrink-0">{r.have}/{r.need}</span>
              <span className="truncate text-muted-foreground">{r.whereShort}</span>
            </div>
          ))}
        </div>
      )}
      {data.list && data.list.covered && <div className="text-xs text-emerald-300">Everything for {data.list.target.label} is in hand.</div>}

      <div className="mt-2"><TargetPicker data={data} onPick={setTarget} compact /></div>
    </div>
  );
}
