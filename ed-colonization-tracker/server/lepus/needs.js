// server/lepus/needs.js
//
// What needs the commander (1.71.0): one list, most pressing first, so that docking at the bay does not mean reading
// five tabs to find out. The order is the commander's own (2026-11-17): a mission event, a candidate, a random
// event, their own work at the station, an agent who needs them, then upkeep. Orion comes ahead of all of it
// (1.85.0): the reckoning, and Orion's hounds through the door. The page shows the list as a card at
// its top, and as a panel that pops up on whatever page is open when they dock at the bay; a team holding for their
// word and a candidate pop at once, wherever they are, because neither can wait.
//
// Each item names the tab that deals with it and an image slot (`art`): a picture dropped into the lepus-art folder
// beside the app under that name is shown with it, and a plain emblem until one is.

import * as R from './rules.js';
import { actionOpen, atBay, closed, coinWord, count, fmt, listNames, lvl, rankOf, readBy, readOf, salvageWord, verdictOf } from './core.js';
import { bandOf } from './ships.js';
import { bailPrice, moodOf, whyOf } from './people.js';
import { exposureBand } from './bay.js';
import { realView } from './station.js';
import { eventView } from './events.js';
import { suggestedHere } from './advice.js';
import { STAGE_WORDS, stageShown } from './hunt.js';

/** Every image slot an item can name. */
export const ART_SLOTS = ['seen', 'opening', 'wrong', 'hot', 'exposed', 'back', 'candidate', 'event', 'errand', 'contact', 'veteran', 'notice', 'held', 'sour', 'repair', 'train', 'daring', 'hunt', 'reckoning'];
/** A picture across the top of a tab (1.73.0): the hangar, the training corner, the den's rooms by level, the operations room. */
export const BACKDROP_SLOTS = ['hangar', 'training', 'bunks', 'cabins', 'quarters', 'board'];
/** A picture of each hull, in place of its drawn icon: hull-<id>. */
export const HULL_SLOTS = Object.keys(R.HULLS).map((id) => `hull-${id}`);
/** Pictures in place of an agent's drawn face (1.75.0): up to eight for each specialization (1.82.0: was four), agent-<spec>-1 to 8. */
export const AGENT_SLOTS = Object.keys(R.SPECS).flatMap((spec) => Array.from({ length: R.FACES.perSpec }, (_, i) => `agent-${spec}-${i + 1}`));
/** The keeper's face (1.83.0): as he is, and as he looks saying each of his five words on a team. */
export const KEEPER_SLOTS = ['keeper', 'keeper-easy', 'keeper-probably', 'keeper-maybe', 'keeper-unsure', 'keeper-no'];
/** The master's face (1.88.0), for an agent who holds the seat: two to pick from, each as they are and saying each of the five words. */
export const MASTER_SLOTS = R.MASTER_FACES.flatMap((face) => [`master-${face}`, ...R.READ_LOOKS.map((look) => `master-${face}-${look}`)]);

const lower = (t) => t.charAt(0).toLowerCase() + t.slice(1);

/** Whether a session would teach this agent anything: ready, on the roster, and a skill below where training reaches. */
const canTrain = (s, a) => {
  if (a.reserve || a.status !== 'ready') return false;
  const reach = R.TRAINING.rankCap[lvl(s, 'training')];
  return R.SKILL_IDS.some((k) => !a.peaked[k] && rankOf(a.skills[k]) < reach);
};

export function needsOf(s) {
  const out = [];
  const add = (tier, item) => out.push({ tier, ...item });
  const nameOf = (id) => { const a = s.agents.find((x) => x.id === id); return a ? a.name : null; };
  const docked = atBay(s);
  const debriefs = () => {
    for (const m of s.missions.filter((x) => x.status === 'back')) {
      add(1, { id: `back:${m.id}`, kind: 'back', art: 'back', tab: 'board', title: `The ${R.MISSIONS[m.kind].name.toLowerCase()} team is back`, text: docked ? 'Their debrief is waiting to be collected.' : 'Their debrief is waiting at Bay 42a.' });
    }
  };
  // A team holding for the commander's word.
  const questions = () => {
    for (const m of s.missions.filter((x) => x.status === 'out' && x.pending)) {
      const team = m.assignments.map((p) => nameOf(p.agentId)).filter(Boolean);
      add(1, {
        id: `question:${m.id}:${m.pending.key}`, kind: 'question', art: m.pending.key, tab: 'board', missionId: m.id, answer: 'decide',
        title: `${listNames(team) || 'A team'} ${team.length > 1 ? 'need' : 'needs'} your word`,
        text: `${m.pending.title}. ${m.pending.text}`,
        choices: m.pending.choices.map((c) => ({
          id: c.id, label: c.label, note: c.note, call: c.chance == null ? null : verdictOf(readOf(s, c.chance, m.noise ? m.noise.win : 0)),
          coins: c.coins ?? null, salvage: null, canAfford: c.coins == null || s.coins >= c.coins, blocked: null,
        })),
      });
    }
  };

  // 0. Orion (1.85.0): the reckoning, at the dock it came at, ahead of everything; Orion's hounds through the door,
  // until it comes; Orion at the door, for as long as it is; and the keeper's word, at the dock it changed at.
  const h = s.hunt;
  if (s.final && h && h.overAt && s.dock && h.overAt.dock === s.dock.seq) {
    const free = h.over === 'untouchable';
    add(0, {
      id: `reckoning:${s.final.id}`, kind: 'reckoning', art: 'reckoning', tab: 'bay',
      title: free ? 'The reckoning: Dark Lepus is untouchable' : 'The reckoning: Dark Lepus has gone to ground',
      text: `The run's score is ${fmt(s.final.score)}, and it is locked. ${free ? 'The hunt is over, and Bay 42a carries on.' : 'Bay 42a is closed.'}`,
    });
  }
  // Gone to ground: the bay is closed. All that is left is a team still out and holding for the commander's word,
  // and reading what teams bring home.
  if (closed(s)) {
    questions();
    debriefs();
    return out.sort((x, y) => x.tier - y.tier);
  }
  if (h && !h.over && s.bay) {
    const stage = stageShown(s);
    if (stage === 'here') add(0, { id: 'hunt:here', kind: 'hunt', art: 'hunt', tab: 'bay', title: "Orion's hounds have found the door", text: 'The reckoning comes when you next dock at Bay 42a.' });
    else if (stage === 'door') add(1, { id: 'hunt:door', kind: 'hunt', art: 'hunt', tab: 'bay', title: 'Orion is at the door', text: `The keeper can lay a false trail from Bay 42a, for ${coinWord(R.HUNT.trail.coins)}.` });
    else if (h.saidAt && s.dock && h.saidAt.dock === s.dock.seq) add(6, { id: `hunt:${stage}:${s.dock.seq}`, kind: 'hunt', art: 'hunt', tab: 'bay', title: `The keeper: Orion is ${STAGE_WORDS[stage]}`, text: h.saidAt.text });
  }

  // 1. A mission event: a team holding for the commander's word, the bay close to being found, a team back.
  questions();
  const band = s.bay ? exposureBand(s.bay.exposure) : null;
  if (band === 'critical') add(1, { id: 'exposed:critical', kind: 'exposed', art: 'exposed', tab: 'bay', title: 'Bay 42a is close to being found', text: 'Go dark, or get a cover-up done, before it is.' });
  debriefs();

  // 2. A candidate: gone at the next dock.
  if (s.candidate) {
    const c = s.candidate;
    const proven = c.tier && c.tier !== 'ordinary' ? `${R.CANDIDATE.tiers[c.tier].name.toLowerCase()} ` : '';
    const gone = 'They are gone at your next dock.';
    add(2, {
      id: `candidate:${c.name}`, kind: 'candidate', art: 'candidate', tab: 'board', title: `${c.name}, ${proven}${R.SPECS[c.spec].name.toLowerCase()}, wants in`,
      text: c.tier === 'senior' ? `A senior hand: their own skill can go all the way to the top of the ladder. ${gone}` : c.tier === 'experienced' ? `They have been at this a while. ${gone}` : gone,
    });
  }

  // 3. Something that has come up at the bay, to answer.
  const ev = eventView(s);
  if (ev) {
    add(3, {
      id: `event:${ev.key}:${ev.day}`, kind: 'event', art: 'event', tab: 'board', answer: 'answerEvent', title: ev.title, text: ev.text,
      choices: ev.choices.map((c) => ({ id: c.id, label: c.label, note: c.note, call: null, coins: c.coins, salvage: c.salvage, canAfford: !c.blocked, blocked: c.blocked })),
    });
  }

  // 4. The commander's own work at the bay's station (a real run only).
  const rv = realView(s);
  if (rv && rv.errand) add(4, { id: `errand:${s.real.errand.day}:${rv.errand.kind}`, kind: 'errand', art: 'errand', tab: 'journal', title: `An errand: ${lower(rv.errand.name)}`, text: `${rv.errand.ask} It pays ${salvageWord(rv.errand.salvage)}.` });
  if (rv && rv.contact) add(4, { id: `contact:${s.real.contact.day}`, kind: 'contact', art: 'contact', tab: 'journal', title: 'The contact has work', text: `${rv.contact.text} On top of the mission's own coins: ${lower(rv.contact.prize)}.` });

  // 5. An agent who needs the commander: standing down, notice given, held, or unhappy and saying why.
  for (const a of s.agents) {
    const why = whyOf(a);
    if (a.status === 'veteran') add(5, { id: `veteran:${a.id}`, kind: 'veteran', art: 'veteran', tab: 'agents', agentId: a.id, title: `${a.name} is standing down`, text: 'Their time is done. What they do next is yours to settle at Bay 42a.' });
    else if (a.status === 'held') add(5, { id: `held:${a.id}`, kind: 'held', art: 'held', tab: 'agents', agentId: a.id, title: `${a.name} is being held`, text: `Bail is ${coinWord(bailPrice(s, a))}, arranged at Bay 42a.` });
    else if (a.notice) add(5, { id: `notice:${a.id}`, kind: 'notice', art: 'notice', tab: 'agents', agentId: a.id, title: `${a.name} has given notice`, text: why.length ? `What weighs on them: ${why.join(', and ')}.` : 'They have been sour for a long while.' });
    else if (!a.reserve && moodOf(a) === 'sour') add(5, { id: `sour:${a.id}`, kind: 'sour', art: 'sour', tab: 'agents', agentId: a.id, title: `${a.name} is unhappy`, text: why.length ? `${why.join(', and ').replace(/^./, (ch) => ch.toUpperCase())}.` : 'They have not said why.' });
  }

  // 6. Upkeep: ships and gear to repair, and exposure that is high without yet being critical.
  const worn = s.ships.filter((x) => ['damaged', 'failing'].includes(bandOf(x.condition)));
  if (worn.length) add(6, { id: `repair:ships:${worn.map((x) => x.id).join(',')}`, kind: 'repair', art: 'repair', tab: 'hangar', title: `${count(worn.length, 'ship needs', 'ships need')} repair`, text: `${listNames(worn.map((x) => x.name))}.` });
  const gear = s.agents.filter((a) => a.gear && (a.gear.weapon.damaged || a.gear.suit.damaged));
  if (gear.length) add(6, { id: `repair:gear:${gear.map((a) => a.id).join(',')}`, kind: 'repair', art: 'repair', tab: 'agents', title: `${count(gear.length, 'agent has', 'agents have')} damaged gear`, text: `${listNames(gear.map((a) => a.name))}.` });
  if (band === 'high') add(6, { id: 'exposed:high', kind: 'exposed', art: 'exposed', tab: 'bay', title: "The bay's exposure is high", text: 'A cover-up, the cover track or going dark brings it down.' });
  // A training session is free while this dock's action is unused (1.76.0): easy to miss otherwise. It never pops up.
  if (actionOpen(s) && !s.bay.dark && s.agents.some((a) => canTrain(s, a))) {
    add(6, { id: `train:${s.dock.seq}`, kind: 'train', art: 'train', tab: 'agents', title: 'A free training session', text: "This dock's action is open, so one session costs nothing. Sending a team uses the same action." });
  }
  // Whoever is master suggests a track (1.84.2): here for the dock at which they first say it, and after that only on
  // the Bay 42a tab, beside the track. The keeper's picture goes with the keeper's word.
  const tips = suggestedHere(s);
  if (tips.length) {
    const by = readBy(s);
    add(6, {
      // The picture goes with whoever says it: the keeper's, or the master's once the commander has picked their face (1.88.0).
      id: `suggest:${s.dock.seq}`, kind: 'suggest', art: by === 'The keeper' ? 'keeper' : s.bay.master && s.bay.master.face ? `master-${s.bay.master.face}` : 'suggest', tab: 'bay',
      title: `${by} suggests ${listNames(tips.map((t) => `the ${R.TRACKS[t.track].name} track`))}`,
      // One suggestion is said here in full; several at one dock are named, and each is said beside its track.
      text: tips.length === 1 ? tips[0].text : 'What is said of each is beside it on the Bay 42a tab.',
    });
  }

  return out.sort((x, y) => x.tier - y.tier);
}
