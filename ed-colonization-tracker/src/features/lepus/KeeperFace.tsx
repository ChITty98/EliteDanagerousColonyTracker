import { useState, type ReactNode } from 'react';
import type { BayView, RecruitRead, Send, Verdict } from './types';
import { useHost } from './host';

/**
 * Whose face a read is said with: the keeper's, or one of the two an agent who holds the master's seat can be shown
 * with (1.88.0).
 */
export type Reader = 'keeper' | 'f' | 'm';
type Master = BayView['master'];

/** Whose read it is: the keeper's until a veteran is made master. */
export const keeperReads = (by: string | null | undefined): boolean => !by || by === 'The keeper';

/**
 * The face a read is said with: the keeper's for the keeper's; the master's for the present master's, once the
 * commander has picked one for them; and nobody's (the read is words alone) for a master with no face picked, or for
 * one who has since handed the role on.
 */
export const readerFace = (by: string | null | undefined, master: Master | null | undefined): Reader | null => {
  if (keeperReads(by)) return 'keeper';
  return master && !master.keeper && master.face && master.name === by ? master.face : null;
};

const slotOf = (who: Reader, look: Verdict | null): string => {
  const base = who === 'keeper' ? 'keeper' : `master-${who}`;
  return look ? `${base}-${look}` : base;
};

/**
 * The keeper's face (1.83.0), or the master's (1.88.0): <who>-<look> in the lepus-art folder, one for each of the
 * five words on a team, or the face as it is. What is said shows on hover, and with `reveal` beside the face on a tap
 * too, since a touch screen has no hover. Where there is no picture for that look, `fallback` shows instead: the
 * words, unless the caller says otherwise. So a set of pictures that is only part made still works.
 */
export function KeeperFace({ look, words, size = 56, reveal = false, fallback, who = 'keeper' }: {
  look: Verdict | null;
  words: string;
  size?: number;
  reveal?: boolean;
  fallback?: ReactNode;
  who?: Reader;
}) {
  const host = useHost();
  const slot = slotOf(who, look);
  const [missing, setMissing] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  if (!host || missing === slot) return <>{fallback === undefined ? words : fallback}</>;
  const img = (
    <img
      src={host.apiUrl(`/api/lepus/art/${slot}`)} alt={reveal ? '' : words} title={words} onError={() => setMissing(slot)}
      style={{ width: size, height: size, objectFit: 'cover', objectPosition: '50% 30%' }}
      className="rounded-full border border-border shrink-0 bg-card"
    />
  );
  if (!reveal) return img;
  return (
    <button type="button" onClick={() => setShown((v) => !v)} title={words} aria-label={words} aria-pressed={shown} className="inline-flex items-center gap-2 text-left align-middle">
      {img}
      {shown && <strong className="text-sm text-foreground">{words}</strong>}
    </button>
  );
}

/** One of the two faces to pick from: its picture, or its letter until there is one. */
function FaceChoice({ face, picked, name, size, busy, pick }: { face: 'f' | 'm'; picked: boolean; name: string; size: number; busy: boolean; pick: () => void }) {
  const host = useHost();
  const [missing, setMissing] = useState(false);
  const title = picked ? `The face ${name} is shown with. Tap the other to change it.` : `Show ${name} with this face.`;
  return (
    <button
      type="button" disabled={busy} onClick={pick} title={title} aria-label={title} aria-pressed={picked}
      className={`rounded-full shrink-0 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${picked ? 'ring-2 ring-primary' : 'opacity-50 hover:opacity-100'}`}
    >
      {host && !missing ? (
        <img
          src={host.apiUrl(`/api/lepus/art/master-${face}`)} alt="" onError={() => setMissing(true)}
          style={{ width: size, height: size, objectFit: 'cover', objectPosition: '50% 30%' }}
          className="rounded-full border border-border bg-card"
        />
      ) : (
        <span style={{ width: size, height: size }} className="inline-flex items-center justify-center rounded-full border border-border bg-card text-xs font-semibold uppercase text-muted-foreground">{face}</span>
      )}
    </button>
  );
}

/**
 * The master's two faces, to pick between (1.88.0): the game keeps no gender for anyone, so the commander chooses
 * the picture, and can change it at any time. It chooses a picture and nothing else.
 */
export function MasterFacePick({ master, busy, act, size = 32 }: { master: Master; busy: boolean; act: Send; size?: number }) {
  if (master.keeper) return null;
  return (
    <span className="inline-flex items-center gap-1.5" role="group" aria-label={`The face ${master.name} is shown with`}>
      {(['f', 'm'] as const).map((face) => (
        <FaceChoice key={face} face={face} picked={master.face === face} name={master.name} size={size} busy={busy} pick={() => void act({ type: 'masterFace', face })} />
      ))}
    </span>
  );
}

/** The five words for a candidate, best first, and the face each is said with. */
const RECRUIT: Record<RecruitRead['word'], { words: string; look: Verdict }> = {
  allTheWay: { words: 'That one could go all the way', look: 'easy' },
  goodFind: { words: 'Good find', look: 'probably' },
  something: { words: 'Could make something of them', look: 'maybe' },
  doubt: { words: 'Wouldn’t count on it', look: 'unsure' },
  notWorth: { words: 'Not worth the coin', look: 'no' },
};

/**
 * The read a candidate was given when they approached (1.83.0): the face of whoever gave it (the keeper's, or the
 * present master's once one is picked for them), or their words alone.
 */
export function RecruitReadLine({ read, label, size = 48, master = null }: { read: RecruitRead; label: string; size?: number; master?: Master | null }) {
  const r = RECRUIT[read.word];
  if (!r) return null;
  const said = `“${r.words}.”`;
  const who = readerFace(read.by, master);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>{label}</span>
      {who
        ? <KeeperFace who={who} look={r.look} words={said} size={size} reveal fallback={<span className="text-sm text-foreground">{said}</span>} />
        : <span className="text-sm text-foreground">{read.by}: {said}</span>}
    </div>
  );
}
