// server/ai/copilotLepus.js
//
// The add-on game's word at a landing (1.96.0). Dark Lepus builds a ready-made line about what is waiting for the
// commander (its own rules: server/lepus/landing.js), and the server hands it over here when the journal says Docked.
// It is a free literal line: no call, no pool, the same words whoever is in the co-pilot's seat.
//
// It waits its turn like every other line: nothing in a fight, one line at a time, and the spacing after whatever the
// co-pilot said about the dock itself. So, unlike the mining, surface and radar bridges, the sentence is LOOKED AT on
// each tick and only cleared once it has been spoken, the commander has undocked, or it has gone stale. A queue that
// is emptied when it is read would lose the sentence the first time something else won the tick.
//
// Nothing ticks the co-pilot between journal writes, and a commander sitting on the pad writes none. So this asks for
// a synthetic tick (the same one the surface bridge uses) a few seconds after the dock, and again every few seconds
// while the sentence is still waiting.

const HOLD_MS = 5000;      // "a few seconds after docking": the co-pilot's own docking line goes first
const RETRY_MS = 8000;     // while it waits its turn, a tick is asked for this often
const STALE_MS = 120000;   // unsaid after this long it is dropped: said late it would read as a fault
// Above the docking flavour (45 to 50, plus 8 for a character beat) and under the hold filling on the surface (56 is
// the one line there that changes what the commander does next; this one is that for the add-on game). Never an interrupt.
const PRIORITY = 58;

let pending = null;   // { line, at, onSpoken }
let timer = null;
let kick = null;

/** copilot.js registers the synthetic-tick function here; tests may register a spy or null. */
export function setLepusKick(fn) { kick = typeof fn === 'function' ? fn : null; }

function disarm() { if (timer) { clearTimeout(timer); timer = null; } }
function arm(ms) {
  disarm();
  timer = setTimeout(() => {
    timer = null;
    if (!pending) return;
    if (Date.now() - pending.at > STALE_MS) { pending = null; return; }
    if (kick) { try { kick('lepus-landing'); } catch (e) { console.error('[Copilot] lepus kick:', e && e.message); } }
    if (pending) arm(RETRY_MS);   // not its turn yet: look again shortly
  }, ms);
  if (timer.unref) timer.unref();
}

/**
 * The server hands over the sentence for this landing. It replaces one still waiting from an earlier landing.
 * @param {string} line
 * @param {{ onSpoken?: (() => void) | null, now?: number }} [opts]  onSpoken is called once, when the line is really said
 */
export function offerLepusLine(line, { onSpoken = null, now = Date.now() } = {}) {
  const text = typeof line === 'string' ? line.trim() : '';
  if (!text) return;
  pending = { line: text, at: now, onSpoken: typeof onSpoken === 'function' ? onSpoken : null };
  arm(HOLD_MS);
}

/** The commander has undocked: whatever was waiting to be said about the landing no longer fits. */
export function cancelLepusLine() { pending = null; disarm(); }

/**
 * The sentence as a beat, when it is due: a few seconds after the dock, and not once it has gone stale. The beat is
 * not taken off by being looked at: its `onSpoken` does that, called by the co-pilot when it has said the line.
 */
export function detectLepusBeat(now = Date.now()) {
  if (!pending) return null;
  const age = now - pending.at;
  if (age > STALE_MS) { cancelLepusLine(); return null; }
  if (age < HOLD_MS) return null;
  const item = pending;
  return {
    key: 'lepus-landing', priority: PRIORITY, interrupt: false, live: false, mood: 'calm', line: item.line,
    onSpoken: () => {
      if (pending === item) cancelLepusLine();
      if (item.onSpoken) { try { item.onSpoken(); } catch (e) { console.error('[Copilot] lepus line:', e && e.message); } }
    },
  };
}

/** For tests: what is waiting, and a clean slate. */
export function _lepusPending() { return pending ? { line: pending.line, at: pending.at } : null; }
export function _resetLepusLine() { cancelLepusLine(); kick = null; }
