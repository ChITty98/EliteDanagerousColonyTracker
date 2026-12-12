import { useId, useState } from 'react';
import { useHost } from './host';

/**
 * An agent's face (1.75.0), drawn here: a head-and-shoulders bust in a round frame. The look comes from their name,
 * so it never changes and a candidate looks the same once they join: one of six heads, a skin tone, a hair colour and
 * an outfit. What they do shows as gear on the bust, how good they are in their own skill as chevrons (one from 4/10,
 * two from 7/10, three gold at the top), and a candidate's experience as a silver or gold rim.
 *
 * A picture can stand in for the drawing: agent-<specialization>-1 to 4 in the lepus-art folder. Each agent is given
 * one of the four by their name, and any specialization with only a first picture shows that one for everyone.
 */

/** A small, steady number from a name: the same name always gives the same look. */
function hashOf(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const SKIN = ['#f1cfb0', '#deaa7f', '#c48a58', '#8c5a3a', '#5b3a25'];
const HAIR = ['#231a14', '#5a3a22', '#9c4f2a', '#cfa864', '#9aa0a6'];
const OUTFIT = ['#334155', '#3f4a2c', '#1e3a5f', '#5a2333', '#2e2e33'];

/** The six heads: hair drawn behind the head (`back`) and over it (`front`). */
const HEADS: { back?: string; front: string; bun?: boolean }[] = [
  { front: 'M15.4 18 C15.2 9 32.8 9 32.6 18 C30 13.4 18 13.4 15.4 18 Z' },
  { back: 'M13.6 19 C13 7.5 35 7.5 34.4 19 L34.6 31 C31.6 28.4 16.4 28.4 13.4 31 Z', front: 'M15.4 17 C16 9.5 32 9.5 32.6 17 C29.5 12.5 18.5 12.5 15.4 17 Z' },
  { front: 'M16 15.6 C17.2 10.4 30.8 10.4 32 15.6 C28 13.6 20 13.6 16 15.6 Z' },
  { front: 'M15.4 17.5 C15.6 9.5 32.4 9.5 32.6 17.5 C29.6 13 18.4 13 15.4 17.5 Z', bun: true },
  { front: 'M21.6 7.4 L26.4 7.4 L27.2 15 L20.8 15 Z' },
  { front: 'M15.4 17.6 C14.8 8.6 33.2 8.2 32.6 16.4 C28.2 11.8 21.6 15.2 15.4 17.6 Z' },
];

/** What each specialization wears: drawn over the bust. */
function Gear({ spec }: { spec: string }) {
  switch (spec) {
    case 'combat_pilot':
    case 'evasion_pilot':
      return (
        <g>
          <path d="M13.2 22.4 C13.2 7.6 34.8 7.6 34.8 22.4 L34.8 27 L31.6 27 L31.6 22.4 H16.4 L16.4 27 L13.2 27 Z" fill="#cbd5e1" stroke="#64748b" strokeWidth="0.8" />
          <rect x="16.4" y="15.4" width="15.2" height="6.8" rx="2.2" fill={spec === 'combat_pilot' ? '#f59e0b' : '#0f172a'} stroke={spec === 'combat_pilot' ? '#b45309' : '#38bdf8'} strokeWidth="0.8" />
          {spec === 'evasion_pilot' && <path d="M18.4 17.4 L22 17.4" stroke="#7dd3fc" strokeWidth="0.9" strokeLinecap="round" />}
        </g>
      );
    case 'marksman':
      return (
        <g>
          <path d="M11 36.5 L36.5 46.5" stroke="#5b4636" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="27.6" cy="19.6" r="2.7" fill="none" stroke="#94a3b8" strokeWidth="1.1" />
          <path d="M30.3 19.6 L33 18.6" stroke="#94a3b8" strokeWidth="1" strokeLinecap="round" />
        </g>
      );
    case 'enforcer':
      return (
        <g>
          <path d="M7.6 39 C8.4 34.4 11.8 32.6 16 32.4 L16.6 37.6 Z" fill="#475569" stroke="#1f2937" strokeWidth="0.6" />
          <path d="M40.4 39 C39.6 34.4 36.2 32.6 32 32.4 L31.4 37.6 Z" fill="#475569" stroke="#1f2937" strokeWidth="0.6" />
          <rect x="19" y="22.6" width="10" height="5.2" rx="2.2" fill="#374151" stroke="#111827" strokeWidth="0.6" />
          <circle cx="21.8" cy="25.2" r="0.9" fill="#9ca3af" />
          <circle cx="26.2" cy="25.2" r="0.9" fill="#9ca3af" />
        </g>
      );
    case 'infiltrator':
      return (
        <g>
          <path d="M12.6 26 C11 8.6 37 8.6 35.4 26 C34.6 31.4 32.4 33 30.4 33 L30.4 27 C30.4 13.6 17.6 13.6 17.6 27 L17.6 33 C15.6 33 13.4 31.4 12.6 26 Z" fill="#1f2937" />
          <rect x="17.6" y="21.8" width="12.8" height="7.4" rx="3" fill="#111827" />
        </g>
      );
    case 'lifter':
      return (
        <g>
          <path d="M15 33.4 L33.6 46" stroke="#8b5a2b" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="29.6" y="40" width="9" height="6.2" rx="1.6" fill="#8b5a2b" stroke="#5b3a1c" strokeWidth="0.6" />
        </g>
      );
    case 'spy':
      return (
        <g>
          <rect x="16" y="17.4" width="16" height="4.2" rx="2" fill="#0f172a" />
          <circle cx="16.1" cy="21.6" r="1.25" fill="#38bdf8" />
          <path d="M16.1 22.8 C15.6 25 16.4 27 17.6 28.4" stroke="#38bdf8" strokeWidth="0.6" fill="none" />
        </g>
      );
    case 'saboteur':
      return (
        <g>
          <path d="M33 33.4 L13.4 46" stroke="#a16207" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M15.6 13.4 L32.4 13.4" stroke="#78350f" strokeWidth="1.4" />
          <circle cx="20.6" cy="12.9" r="2.6" fill="#f59e0b" stroke="#78350f" strokeWidth="0.8" />
          <circle cx="27.4" cy="12.9" r="2.6" fill="#f59e0b" stroke="#78350f" strokeWidth="0.8" />
        </g>
      );
    case 'persuader':
      return (
        <g>
          <path d="M18.6 32.2 L24 37.2 L29.4 32.2" fill="none" stroke="#e5e7eb" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M23 36.2 L25 36.2 L26 43.6 L24 45.8 L22 43.6 Z" fill="#b91c1c" />
        </g>
      );
    case 'advocate':
      return (
        <g>
          <path d="M18 31.6 Q24 35.2 30 31.6 L30 34.2 Q24 37.8 18 34.2 Z" fill="#e5e7eb" />
          <rect x="30.4" y="38.4" width="8.4" height="6" rx="1" fill="#92400e" stroke="#451a03" strokeWidth="0.6" />
          <path d="M33 38.4 V37.2 H36.2 V38.4" fill="none" stroke="#451a03" strokeWidth="0.8" />
        </g>
      );
    default:
      return null;
  }
}

/** Chevrons for how good they are in their own skill: one from 4/10, two from 7/10, three gold at the top. */
function Chevrons({ rank }: { rank: number }) {
  const n = rank >= 10 ? 3 : rank >= 7 ? 2 : rank >= 4 ? 1 : 0;
  if (!n) return null;
  const colour = n === 3 ? '#f59e0b' : '#e2e8f0';
  return (
    <g>
      <rect x="2.4" y={44.6 - n * 3.4 - 1.4} width="9.6" height={n * 3.4 + 2.6} rx="1.6" fill="#0f172a" opacity="0.85" />
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={`M4.2 ${44 - i * 3.4} L7.2 ${41.6 - i * 3.4} L10.2 ${44 - i * 3.4}`} fill="none" stroke={colour} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      ))}
    </g>
  );
}

const RIM: Record<string, { colour: string; width: number }> = {
  ordinary: { colour: '#334155', width: 1 },
  experienced: { colour: '#cbd5e1', width: 2.2 },
  senior: { colour: '#f59e0b', width: 2.6 },
};

interface Props {
  name: string;
  spec: string;
  /** Their own picture (1.82.0): agent-<spec>-<face>. Without one (an old memorial), the picture is picked by name. */
  face?: number | null;
  /** Their rank in their own skill, 0 to 11. */
  rank: number;
  /** A candidate's experience, for the rim. */
  tier?: string;
  size?: number;
  title?: string;
  /** On the wall: drawn in grey (1.76.0). */
  gone?: boolean;
  /** Being held (1.83.0): behind bars. */
  held?: boolean;
}

export function AgentFace({ name, spec, face, rank, tier = 'ordinary', size = 32, title, gone = false, held = false }: Props) {
  const host = useHost();
  const clip = `lepus-face-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const h = hashOf(name);
  const head = HEADS[h % HEADS.length];
  const skin = SKIN[(h >>> 3) % SKIN.length];
  const hair = HAIR[(h >>> 6) % HAIR.length];
  const outfit = OUTFIT[(h >>> 9) % OUTFIT.length];
  // Their own picture (1.82.0), and nobody else's: while it has not been made, they keep the drawn face. An old memorial
  // without one keeps the picture the page gave by name before.
  const picture = ((h >>> 12) % 4) + 1;
  const tries = face ? [face] : picture === 1 ? [1] : [picture, 1];
  const [at, setAt] = useState(0);
  const rim = RIM[tier] ?? RIM.ordinary;
  const label = title ?? name;
  const slot = at < tries.length && host ? `agent-${spec}-${tries[at]}` : null;

  return (
    <span className="shrink-0" style={{ position: 'relative', display: 'inline-block', verticalAlign: 'middle', width: size, height: size, filter: gone ? 'grayscale(1)' : undefined, opacity: gone ? 0.8 : undefined }} title={label}>
      {slot && host ? (
        <img
          key={slot} src={host.apiUrl(`/api/lepus/art/${slot}`)} alt="" onError={() => setAt((v) => v + 1)}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', boxShadow: `0 0 0 ${rim.width}px ${rim.colour}` }}
        />
      ) : null}
      <svg viewBox="0 0 48 48" width={size} height={size} role="img" aria-label={label} style={{ position: 'absolute', inset: 0, visibility: slot ? 'hidden' : 'visible' }}>
        <defs><clipPath id={clip}><circle cx="24" cy="24" r="23" /></clipPath></defs>
        <circle cx="24" cy="24" r="23" fill="#1e293b" />
        <g clipPath={`url(#${clip})`}>
          {head.back && <path d={head.back} fill={hair} />}
          <path d="M6.6 48 C7.4 37 14.6 32.2 24 32.2 C33.4 32.2 40.6 37 41.4 48 Z" fill={outfit} />
          <rect x="20.2" y="26.6" width="7.6" height="6.4" rx="2" fill={skin} />
          <ellipse cx="24" cy="19.4" rx="8.4" ry="9.8" fill={skin} />
          <path d={head.front} fill={hair} />
          {head.bun && <circle cx="24" cy="8.6" r="3.2" fill={hair} />}
          <path d="M19 16.6 L22 16.2 M26 16.2 L29 16.6" stroke="#3b2a1f" strokeWidth="0.9" strokeLinecap="round" />
          <ellipse cx="20.5" cy="19.6" rx="1.1" ry="1.25" fill="#1f2937" />
          <ellipse cx="27.5" cy="19.6" rx="1.1" ry="1.25" fill="#1f2937" />
          <path d="M24 20.4 L23.2 23.2 L24.6 23.4" fill="none" stroke="#00000033" strokeWidth="0.7" strokeLinecap="round" />
          <path d="M21.6 25.4 Q24 27 26.4 25.4" fill="none" stroke="#7c2d12" strokeWidth="0.9" strokeLinecap="round" />
          <Gear spec={spec} />
        </g>
        <circle cx="24" cy="24" r={23 - rim.width / 2} fill="none" stroke={rim.colour} strokeWidth={rim.width} />
      </svg>
      <svg viewBox="0 0 48 48" width={size} height={size} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} aria-hidden="true">
        <Chevrons rank={rank} />
      </svg>
      {held && (
        <svg viewBox="0 0 48 48" width={size} height={size} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} aria-hidden="true">
          <defs><clipPath id={`${clip}-bars`}><circle cx="24" cy="24" r="23" /></clipPath></defs>
          <g clipPath={`url(#${clip}-bars)`}>
            <rect x="0" y="0" width="48" height="48" fill="#020617" opacity="0.35" />
            <rect x="0" y="7" width="48" height="2.6" fill="#64748b" stroke="#0f172a" strokeWidth="0.5" />
            <rect x="0" y="38.4" width="48" height="2.6" fill="#64748b" stroke="#0f172a" strokeWidth="0.5" />
            {[7, 15.3, 23.6, 31.9, 40.2].map((x) => <rect key={x} x={x - 1.3} y="0" width="2.6" height="48" fill="#94a3b8" stroke="#0f172a" strokeWidth="0.5" />)}
          </g>
          <circle cx="24" cy="24" r="22.6" fill="none" stroke="#f87171" strokeWidth="1.4" />
        </svg>
      )}
    </span>
  );
}
