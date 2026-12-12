// server/lepus/events.js
//
// Things that come up at the bay (1.72.0): now and then, at a dock that counts, a short situation with two or three
// answers. Each answer costs or leans on something the game already has (salvage, coins, the bay's exposure, an
// agent's mood or rest), and there is always one that asks nothing of the commander. One comes up a day at most, and
// one left unanswered is let lie when the day turns. They are the same in a simulation and in a real run: nothing
// here is read from the game.
//
// The situations and their wording are this game's own. Every figure is in rules.js (BAY_EVENTS).

import * as R from './rules.js';
import { actionOpen, an, atBay, clamp, coinWord, pay, rankOf, roll, rollInt, rollPick, roster, salv, salvageWord, say, shipName, spend } from './core.js';
import { berthProblem, newShip } from './ships.js';
import { addExposure, useAction } from './bay.js';
import { nudge, speakUp } from './people.js';

const K = R.BAY_EVENTS.kinds;
const agentOf = (s, id) => s.agents.find((a) => a.id === id) || null;
const present = (s) => roster(s).filter((a) => a.status !== 'held' && a.status !== 'out');

/** The roster's best ready agent in Politics: who would be sent to talk. */
const talker = (s) => roster(s).filter((a) => a.status === 'ready').sort((x, y) => y.skills.politics - x.skills.politics)[0] || null;
const talkChance = (a) => clamp(K.inspector.talk.base + K.inspector.talk.perRank * rankOf(a.skills.politics), 0.1, 0.9);

/** Which situations could come up now. */
function possible(s) {
  const out = ['inspector', 'crate', 'talk'];
  if (present(s).length >= 2) out.push('feud');
  if (roster(s).some((a) => a.status === 'ready')) out.push('dayOff');
  if (!berthProblem(s, 0)) out.push('hull');
  return out;
}

/** A dock at the bay that counted: by chance something comes up, once a day at most, and never while the bay is dark. */
export function eventCheck(s) {
  if (!s.bay || s.bay.dark || s.event || s.eventDay === s.clock.day) return;
  if (!roll(s, R.BAY_EVENTS.chance, 'something comes up at the bay')) return;
  const kinds = possible(s);
  const key = rollPick(s, kinds, kinds.map(() => 1), 'what comes up at the bay');
  const ev = { key, day: s.clock.day };
  if (key === 'feud') {
    // Two who have a failure behind them, if there are such; otherwise any two.
    const here = present(s);
    const sore = Object.values(s.bonds || {}).filter((b) => b.failed > 0 && here.some((a) => a.id === b.a.id) && here.some((a) => a.id === b.b.id)).sort((x, y) => y.failed - x.failed)[0];
    if (sore) Object.assign(ev, { a: sore.a.id, b: sore.b.id });
    else {
      const i = rollInt(s, 0, here.length - 1, 'who has fallen out: the one');
      const j = (i + 1 + rollInt(s, 0, here.length - 2, 'who has fallen out: the other')) % here.length;
      Object.assign(ev, { a: here[i].id, b: here[j].id });
    }
  } else if (key === 'dayOff') {
    const ready = roster(s).filter((a) => a.status === 'ready').sort((x, y) => (y.load || 0) - (x.load || 0));
    ev.a = ready[0].id;                                       // whoever is most worn asks first
  } else if (key === 'hull') {
    const entry = Object.keys(R.HULLS).filter((id) => R.HULLS[id].tier === 0);
    ev.hull = rollPick(s, entry, entry.map(() => 1), 'the hull on offer', (id) => R.HULLS[id].name);
  }
  s.event = ev;
  s.eventDay = s.clock.day;
  // A falling-out is told with who it is between (1.84.1): its title alone left the Journal with no names in it.
  const who = key === 'feud' ? words(s, ev) : null;
  say(s, 'event', who && who.a && who.b ? `${who.a.name} and ${who.b.name} have fallen out.` : `${eventView(s).title}.`);
}

/**
 * The two who fell out and are to go out together next, while both are still with the bay (1.84.1): the page marks
 * them by it. Null when there is no such pair, or when either has gone.
 */
export function standingFeud(s) {
  const f = s.feud;
  if (!f) return null;
  const a = agentOf(s, f.a);
  const b = agentOf(s, f.b);
  return a && b ? { a, b } : null;
}

/** What is said of a situation, with its people filled in. */
function words(s, ev) {
  const a = ev.a ? agentOf(s, ev.a) : null;
  const b = ev.b ? agentOf(s, ev.b) : null;
  const fill = (t) => t.replace('{a}', a ? a.name : 'someone').replace('{b}', b ? b.name : 'someone').replace('{hull}', ev.hull ? an(R.HULLS[ev.hull].name) : 'a hull');
  return { title: fill(K[ev.key].title), text: fill(K[ev.key].text), a, b };
}

/**
 * The situation that is open, as the page may see it: what it is, and each answer with what it costs and what stops
 * it. It is answered at Bay 42a, so away from it every answer waits on a dock there (`gate` false: as it stands, wherever
 * the commander is, for the day's turn).
 */
export function eventView(s, { gate = true } = {}) {
  const ev = s.event;
  if (!ev || !K[ev.key]) return null;
  const { title, text, a, b } = words(s, ev);
  const e = K[ev.key];
  const coin = (n) => ({ coins: n, blocked: s.coins < n ? `Takes ${coinWord(n)}.` : null });
  const sal = (n) => ({ salvage: n, blocked: s.salvage < n ? `Takes ${salvageWord(n)}.` : null });
  let choices = [];
  if (ev.key === 'inspector') {
    const t = talker(s);
    choices = [
      { id: 'pay', label: 'Pay them off', note: 'Nothing more comes of it.', ...sal(e.pay) },
      { id: 'coin', label: 'Pay them off with a coin', note: 'Nothing more comes of it.', ...coin(R.COINS.inPlaceOfSalvage) },
      { id: 'talk', label: t ? `Send ${t.name} to talk` : 'Send someone to talk', note: "Their Politics decides it: the bay's exposure eases, or it gets worse.", blocked: t ? null : 'Nobody is ready to send.' },
      { id: 'lie', label: 'Let it lie', note: 'The inspector writes something down.' },
    ];
  } else if (ev.key === 'feud') {
    // Each note names both of them (1.84.0): "They are pleased. The other is not." read as if it spoke of both.
    const backed = (up, down) => (up && down ? `${up.name} is pleased. ${down.name} is not.` : 'The one you back is pleased. The other is not.');
    choices = [
      { id: 'backA', label: `Back ${a ? a.name : 'the one'}`, note: backed(a, b) },
      { id: 'backB', label: `Back ${b ? b.name : 'the other'}`, note: backed(b, a) },
      { id: 'together', label: 'Send them out together next', note: 'They grumble now. A mission won together mends it; one failed makes it worse.' },
      { id: 'lie', label: 'Let it lie', note: 'It sits with both of them for a while.' },
    ];
  } else if (ev.key === 'dayOff') {
    choices = [
      { id: 'grant', label: 'Give them the day', note: `Away for ${e.grant.minutes} minutes of play time, and back rested and pleased.`, blocked: a && a.status === 'ready' ? null : 'They are not at the bay to be given it.' },
      { id: 'later', label: 'Not now', note: 'They mind a little.' },
    ];
  } else if (ev.key === 'crate') {
    choices = [
      { id: 'take', label: 'Take it', note: `${salvageWord(e.salvage)}, and a little more attention on the bay.` },
      { id: 'leave', label: 'Leave it', note: 'Nothing comes of it.' },
    ];
  } else if (ev.key === 'hull') {
    const full = berthProblem(s, 0);
    choices = [
      { id: 'buy', label: 'Buy it', note: `Its title is clean in ${e.cleanTicks} daily ticks.`, ...sal(e.salvage), ...(full ? { blocked: full } : {}) },
      { id: 'coin', label: 'Buy it with a coin', note: `Its title is clean in ${e.cleanTicks} daily ticks.`, ...coin(R.COINS.inPlaceOfSalvage), ...(full ? { blocked: full } : {}) },
      { id: 'pass', label: 'Pass', note: 'Nothing comes of it.' },
    ];
  } else if (ev.key === 'talk') {
    choices = [
      { id: 'low', label: 'Lie low this dock', note: "Uses this dock's action. The bay's exposure eases.", blocked: actionOpen(s) ? null : "It takes this dock's action, at Bay 42a." },
      { id: 'keeper', label: 'Have the keeper deal with it', note: "The bay's exposure eases, and more than by lying low.", ...coin(e.keeper.coins) },
      { id: 'lie', label: 'Let it lie', note: 'It may blow over. It may not, and then more eyes are on the bay.' },
    ];
  }
  const away = gate && !atBay(s);
  return { key: ev.key, title, text, day: ev.day, choices: choices.map((c) => ({ coins: null, salvage: null, blocked: null, ...c, ...(away ? { blocked: 'Dock at Bay 42a.' } : {}) })) };
}

const close = (s) => { s.event = null; };

/** The commander answers what has come up, at Bay 42a. Returns what stops it, or null. */
export function answerEvent(s, input) {
  if (s.event && !atBay(s)) return 'What has come up is answered at Bay 42a.';
  return settleEvent(s, input && input.choice);
}

/** An answer is given: the commander's, or at the day's turn the one that asks nothing. Returns what stops it, or null. */
function settleEvent(s, choice) {
  const ev = s.event;
  const v = eventView(s, { gate: false });
  if (!ev || !v) return 'Nothing has come up.';
  const pick = v.choices.find((c) => c.id === String(choice || ''));
  if (!pick) return 'That is not one of the answers.';
  if (pick.blocked) return pick.blocked;
  const e = K[ev.key];
  const a = ev.a ? agentOf(s, ev.a) : null;
  const b = ev.b ? agentOf(s, ev.b) : null;
  const key = `${ev.key}:${pick.id}`;
  switch (key) {
    case 'inspector:pay':
    case 'inspector:coin': {
      const stop = spend(s, e.pay, 'Paid off an inspector', pick.id === 'coin', `That takes ${salvageWord(e.pay)}.`);
      if (stop) return stop;
      say(s, 'event', 'The inspector has been paid, and has stopped asking.');
      break;
    }
    case 'inspector:talk': {
      const t = talker(s);
      if (roll(s, talkChance(t), `${t.name} talks the inspector round`)) {
        addExposure(s, e.talk.pass);
        say(s, 'event', `${t.name} talked the inspector round. The bay is a little less looked at.`);
      } else {
        say(s, 'event', `${t.name} talked to the inspector, and it went badly. The bay is more looked at.`);
        addExposure(s, e.talk.fail);
      }
      break;
    }
    case 'inspector:lie':
      say(s, 'event', 'The inspector wrote something down, and left.');
      addExposure(s, e.lie);
      break;
    case 'feud:backA':
    case 'feud:backB': {
      const [up, down] = pick.id === 'backA' ? [a, b] : [b, a];
      if (up) nudge(up, e.back, 'backed');
      if (down) { nudge(down, -e.back, 'backed'); speakUp(s, down); }
      say(s, 'event', `You backed ${up ? up.name : 'one of them'}${down ? `. ${down.name} did not take it well` : ''}.`);
      break;
    }
    case 'feud:together':
      for (const x of [a, b]) if (x) nudge(x, e.together.now, 'feud');
      if (a && b) s.feud = { a: a.id, b: b.id };
      say(s, 'event', `${a ? a.name : 'One'} and ${b ? b.name : 'the other'} go out together next. Neither likes it yet.`);
      break;
    case 'feud:lie':
      for (const x of [a, b]) if (x) { nudge(x, e.lie, 'feud'); speakUp(s, x); }
      say(s, 'event', a && b ? `You let ${a.name} and ${b.name} sort it out, or not.` : 'You let the two of them sort it out, or not.');
      break;
    case 'dayOff:grant':
      // Away from the bay for a while: they report back like anyone on their way to it, rested and pleased.
      Object.assign(a, { status: 'reporting', readyAt: s.clock.playSeconds + e.grant.minutes * 60, load: 0, backFrom: 'a day off' });
      nudge(a, e.grant.mood, 'dayOff');
      say(s, 'event', `${a.name} has the day. They are back in ${e.grant.minutes} minutes of play time.`);
      break;
    case 'dayOff:later':
      if (a) { nudge(a, e.later, 'dayOff'); speakUp(s, a); }
      say(s, 'event', `${a ? a.name : 'They'} did not get the day.`);
      break;
    case 'crate:take':
      salv(s, e.salvage, 'A crate off a manifest');
      say(s, 'event', `The crate is in the bay: ${salvageWord(e.salvage)}.`);
      addExposure(s, e.exposure);
      break;
    case 'crate:leave':
      say(s, 'event', 'You left the crate where it was.');
      break;
    case 'hull:buy':
    case 'hull:coin': {
      const stop = spend(s, e.salvage, `Bought ${an(R.HULLS[ev.hull].name)} with a dirty title`, pick.id === 'coin', `That takes ${salvageWord(e.salvage)}.`);
      if (stop) return stop;
      const name = shipName(s, ev.hull);
      newShip(s, ev.hull, name, { status: 'cleaning', cleanTicks: e.cleanTicks });
      s.stats.shipsBought += 1;
      say(s, 'event', `The ${R.HULLS[ev.hull].name} ${name} is bought. Its title is clean in ${e.cleanTicks} daily ticks.`);
      break;
    }
    case 'hull:pass':
      say(s, 'event', 'You passed on the hull.');
      break;
    case 'talk:low':
      useAction(s, { all: true });
      s.board = null;
      addExposure(s, e.low);
      say(s, 'event', "The bay lay low for this dock. That was its action, and the talk has moved on.");
      break;
    case 'talk:keeper':
      pay(s, -e.keeper.coins, 'The keeper dealt with talk about the bay');
      addExposure(s, e.keeper.exposure);
      say(s, 'event', 'The keeper has dealt with it. Nobody is asking about pad 42 today.');
      break;
    case 'talk:lie':
      if (roll(s, e.sticks.chance, 'the talk about pad 42 sticks')) {
        say(s, 'event', 'The talk about pad 42 has stuck. More eyes are on the bay.');
        addExposure(s, e.sticks.exposure);
      } else say(s, 'event', 'The talk about pad 42 blew over.');
      break;
    default:
      return 'That is not one of the answers.';
  }
  if (s.event === ev) close(s);
  return null;
}

/**
 * The day has turned: something nobody answered is let lie. And two who were to go out together next, one of whom has
 * since gone from the bay, are no longer waiting on it (1.84.1): the pair stood for ever before.
 */
export function eventTick(s) {
  if (s.feud && !standingFeud(s)) s.feud = null;
  const ev = s.event;
  if (!ev || ev.day >= s.clock.day) return;
  const plain = K[ev.key] ? K[ev.key].plain : null;
  if (!plain || settleEvent(s, plain)) close(s);
}

/**
 * Two who had fallen out were sent out together, as the commander said they would be: a job won together mends it,
 * and one that failed makes it worse. Called at the debrief with everyone who was on the job.
 */
export function feudAfterJob(s, crewIds, won, lines) {
  const f = s.feud;
  if (!f || !crewIds.includes(f.a) || !crewIds.includes(f.b)) return;
  const pair = [agentOf(s, f.a), agentOf(s, f.b)].filter(Boolean);
  const e = K.feud.together;
  for (const x of pair) nudge(x, won ? e.won : e.failed, 'feud');
  if (pair.length === 2) lines.push(won ? `${pair[0].name} and ${pair[1].name} have made it up.` : `${pair[0].name} and ${pair[1].name} are no better for it.`);
  s.feud = null;
}
