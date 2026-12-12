// server/lepus/rng.js
//
// The dice. A small seeded generator (mulberry32) whose whole state is three numbers kept in the save, so a run
// replays exactly: the same seed and the same inputs give the same game. Nothing in the engine may call Math.random.

export function newRng(seed) {
  const s = (Number(seed) >>> 0) || 1;
  return { seed: s, state: s, rolls: 0 };
}

/** The next number in [0, 1). Moves the generator on by one. */
export function nextFloat(rng) {
  rng.state = (rng.state + 0x6d2b79f5) >>> 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  rng.rolls += 1;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
