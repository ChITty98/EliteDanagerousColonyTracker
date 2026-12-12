// server/lepus/station.js
//
// What only a real run has (1.69.0): the commander's own work at the bay's station, as the game's journal shows it.
//
//   the station's people   The bartender, the Pioneer Supplies trader and the aligned faction's contact, by the names
//                          the commander reports. The add-on never names anyone the game shows on screen itself:
//                          until a name is typed in, each is only ever their role. Bay 42a cannot be bought at a
//                          station whose people are not known.
//   errands                Small jobs for salvage, one a day at most, each proved by a line the game writes.
//   the contact's work     Now and then, an on-foot job for the aligned faction, taken at the bay's station and
//                          completed, pays a prize on top of the mission's own coins.
//
// A simulation has none of it: it has no station people, and nothing to prove a purchase with.

import * as R from './rules.js';
import { leaderName } from './leaders.js';
import { an, atBay, coinWord, lc, listNames, pay, roll, rollInt, rollPick, salv, salvageWord, say, shipName } from './core.js';
import { berthProblem, newShip } from './ships.js';
import { canRaise, raiseLevel } from './bay.js';

const ROLE_IDS = Object.keys(R.STATION_ROLES);
const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** What a real run keeps that a simulation does not. */
export function newReal(startedAt = null) {
  return {
    startedAt,                                  // when the run began: nothing the journal wrote before it counts
    who: null,                                  // which commander's journal feeds it: a fingerprint, never a name
    journal: null,                              // where the journal last had the commander (journalFeed.js keeps it)
    day: { tick: null, turnedAt: startedAt },   // the last galaxy tick seen, and when the run's day last turned
    people: {},                                 // the names the commander has reported, by station and role
    walked: {},                                 // stations the journal has had the commander on foot at
    errand: null, errandDay: null, errandsDone: 0, proved: {},
    contact: null, contactRestUntil: 0, contactJobsDone: 0,
  };
}

/** One key per station: its market id where the journal gives one, else its name. */
export const stationKey = (x) => (x && x.marketId != null ? `m${x.marketId}` : `n${lc(x && x.station)}`);

/**
 * The station whose people matter now: the bay's own once there is one; before that, the aligned-faction station the
 * commander is docked at, which is where a bay could be bought.
 */
export function homeStation(s) {
  if (s.bay) return { station: s.bay.station, marketId: s.bay.marketId ?? null };
  if (s.dock && !s.dock.away && s.dock.leadControlled) return { station: s.dock.station, marketId: s.dock.marketId ?? null };
  return null;
}
const peopleAt = (s, where) => (s.real && where ? s.real.people[stationKey(where)] || null : null);
const nameAt = (s, where, role) => { const p = peopleAt(s, where); return p && p[role] ? p[role].name : null; };

/** How a station person is spoken of: by the name the commander reported, and until then only ever by their role. */
export function personWords(s, role, where = homeStation(s)) {
  const def = R.STATION_ROLES[role];
  const name = nameAt(s, where, role);
  return (name ? def.named : def.role).replace('{name}', name || '').replace('{faction}', s.leadFaction || 'the aligned faction');
}
const roleLabel = (s, role) => R.STATION_ROLES[role].label.replace('{faction}', s.leadFaction || 'Your aligned faction');

/** A line with its people and its place filled in. {Trader} starts a sentence; {trader} sits inside one. */
function fill(s, text, where) {
  const slots = {
    station: where ? where.station : 'the station',
    bartender: personWords(s, 'bartender', where), trader: personWords(s, 'trader', where), contact: personWords(s, 'contact', where),
  };
  return text.replace(/\{(\w+)\}/g, (whole, key) => {
    const low = key.toLowerCase();
    if (!(low in slots)) return whole;
    return key === low ? slots[low] : upper(slots[low]);
  });
}

// ---- the station's people ----

const cleanPerson = (raw) => String(raw || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, R.PERSON_NAME_MAX);

/** The commander reports the name the game shows for one of the station's people. Taken on their word. */
export function namePerson(s, input) {
  if (!s.real) return 'A simulation has no station people. Names are reported in your own run.';
  const role = String((input && input.role) || '');
  if (!R.STATION_ROLES[role]) return "That is not one of a station's people.";
  const where = homeStation(s);
  if (!where) return "Dock at a station your aligned faction controls. Its people are the ones Bay 42a needs known.";
  const key = stationKey(where);
  if (!s.real.walked[key]) return `Get out at ${where.station} first. A name is taken once the journal has had you on foot there.`;
  const name = cleanPerson(input.name);
  if (!name || !/\p{L}/u.test(name)) return 'Type the name as the game shows it.';
  if (!s.real.people[key]) s.real.people[key] = { station: where.station, marketId: where.marketId };
  const at = s.real.people[key];
  const before = at[role] ? at[role].name : null;
  if (before === name) return null;
  const who = upper(R.STATION_ROLES[role].role.replace('{faction}', s.leadFaction || 'the aligned faction'));
  at[role] = { name, day: s.clock.day };
  say(s, 'station', before ? `${who} at ${where.station} is ${name} now, where it was ${before}.` : `${who} at ${where.station} is ${name}.`);
  return null;
}

/** Whose names are still wanted at a station. */
export const missingPeople = (s, where) => ROLE_IDS.filter((role) => !nameAt(s, where, role));

/** A real run only: what stops Bay 42a being bought here for want of its station's people, or null. */
export function bayPeopleProblem(s) {
  if (!s.real || s.bay || !s.dock || s.dock.away || !s.dock.leadControlled) return null; // the bay's own checks say the rest
  const where = { station: s.dock.station, marketId: s.dock.marketId ?? null };
  const missing = missingPeople(s, where);
  const who = missing.map((role) => R.STATION_ROLES[role].role.replace('{faction}', s.leadFaction || 'the aligned faction'));
  // And the aligned faction's leader (1.81.0): the name on the services screen of its stations.
  if (!leaderName(s, s.leadFaction)) who.push(`${s.leadFaction || 'the aligned faction'}'s leader`);
  if (!who.length) return null;
  return `Bay 42a needs its station's people known first. Still to name at ${where.station}: ${listNames(who)}.`;
}

// ---- errands ----

/** A counted dock at the bay: an errand comes up when none is open and none has been asked today. */
function errandCheck(s) {
  const r = s.real;
  if (r.errand || r.errandDay === s.clock.day) return;
  const kinds = Object.keys(R.ERRANDS.kinds);
  const kind = rollPick(s, kinds, kinds.map(() => 1), 'errand: which');
  const reason = rollInt(s, 0, R.ERRANDS.kinds[kind].reasons.length - 1, 'errand: why');
  r.errand = { kind, reason, salvage: R.ERRANDS.salvage, day: s.clock.day };
  r.errandDay = s.clock.day;
  say(s, 'station', `An errand at ${s.bay.station}: ${R.ERRANDS.kinds[kind].name}, for ${salvageWord(R.ERRANDS.salvage)}.`);
}

/**
 * The journal shows the thing an errand asks for: something bought at Pioneer Supplies, or sold or traded at a bar.
 * It counts when it happened at the bay's station: by the market the line names, or, when it names none, by the
 * commander being docked there.
 */
export function errandProof(s, kind, input) {
  const r = s.real;
  if (!r || !s.bay || !r.errand || r.errand.kind !== kind) return null;
  const market = input && input.marketId != null ? String(input.marketId) : null;
  const here = market != null && s.bay.marketId != null ? market === String(s.bay.marketId) : atBay(s);
  if (!here) return null;
  const e = r.errand;
  salv(s, e.salvage, `Errand: ${R.ERRANDS.kinds[kind].name}`);
  r.errand = null;
  r.errandsDone += 1;
  r.proved[kind] = true;
  say(s, 'station', `The errand is done (${R.ERRANDS.kinds[kind].name}): ${salvageWord(e.salvage)}.`);
  return null;
}

export function passErrand(s) {
  if (!s.real || !s.real.errand) return 'No errand is open.';
  s.real.errand = null;
  say(s, 'station', 'You passed on the errand. Another comes after the day turns.');
  return null;
}

// ---- the contact's work ----

/** What the prize is, as it reads after "it pays". */
export function prizeWords(prize) {
  if (prize.kind === 'hull') return `${an(R.HULLS[prize.hull].name)} for the hangar, its title clean`;
  if (prize.kind === 'level') return `the next level of ${R.TRACKS[prize.track].name}`;
  return `${coinWord(prize.coins)} more`;
}

/** A counted dock at the bay: by chance, the aligned faction's contact has work, with a prize drawn then and there. */
function contactCheck(s) {
  const r = s.real;
  if (r.contact || s.clock.day < r.contactRestUntil) return;
  if (!roll(s, R.CONTACT_WORK.chance, "the contact's work comes up")) return;
  const hulls = Object.keys(R.HULLS).filter((id) => !berthProblem(s, R.HULLS[id].tier));
  const tracks = R.TRACK_IDS.filter((id) => canRaise(s, id));
  const kinds = R.CONTACT_WORK.prizes.filter(([k]) => k === 'coins' || (k === 'hull' && hulls.length) || (k === 'level' && tracks.length));
  const kind = rollPick(s, kinds.map(([k]) => k), kinds.map(([, w]) => w), "the contact's work: the prize");
  let prize = { kind: 'coins', coins: R.CONTACT_WORK.coins };
  if (kind === 'hull') {
    const tiers = [...new Set(hulls.map((id) => R.HULLS[id].tier))];
    const tier = rollPick(s, tiers, tiers.map((t) => R.CONTACT_WORK.hullTier[t]), "the contact's work: the hull's tier", (t) => R.TIER_NAMES[t]);
    const of = hulls.filter((id) => R.HULLS[id].tier === tier);
    prize = { kind, hull: rollPick(s, of, of.map(() => 1), "the contact's work: the hull", (id) => R.HULLS[id].name) };
  } else if (kind === 'level') {
    prize = { kind, track: rollPick(s, tracks, tracks.map(() => 1), "the contact's work: the track", (id) => R.TRACKS[id].name) };
  }
  r.contact = {
    ask: rollInt(s, 0, R.CONTACT_WORK.asks.length - 1, "the contact's work: the ask"),
    prize, day: s.clock.day, untilDay: s.clock.day + R.CONTACT_WORK.standsDays, jobs: {},
  };
  say(s, 'station', `${upper(personWords(s, 'contact'))} at ${s.bay.station} has work for you. On top of the mission's own coins it pays ${prizeWords(prize)}.`);
}

function closeContact(s) {
  const r = s.real;
  r.contact = null;
  r.contactRestUntil = s.clock.day + R.CONTACT_WORK.restDays;
}

/**
 * The journal shows an on-foot mission taken. It is the contact's work when their offer is open, the commander is
 * docked at the bay's station, and the mission is for the aligned faction. A mission that names no faction when it is
 * taken (the game does that for some illegal work) is held until its completion says who it was for.
 */
export function contactAccepted(s, input) {
  const c = s.real && s.real.contact;
  const id = input && input.missionId != null ? String(input.missionId) : null;
  if (!c || !id || c.jobs[id] || !atBay(s)) return null;
  const faction = String((input && input.faction) || '').trim();
  if (faction && lc(faction) !== lc(s.leadFaction)) return null;
  c.jobs[id] = { named: !!faction, day: s.clock.day };
  say(s, 'station', faction
    ? `You have taken a mission from ${personWords(s, 'contact')}. See it through and the prize is yours.`
    : `You have taken a mission at ${s.bay.station} that names no faction yet. If it turns out to be for ${s.leadFaction}, it counts.`);
  return null;
}

/** The journal shows an on-foot mission failed or abandoned: if it was the contact's work, their offer still stands. */
export function contactEnded(s, input) {
  const c = s.real && s.real.contact;
  const id = input && input.missionId != null ? String(input.missionId) : null;
  if (!c || !id || !c.jobs[id]) return null;
  delete c.jobs[id];
  say(s, 'station', `That mission for ${personWords(s, 'contact')} fell through. Their offer stands.`);
  return null;
}

/** An on-foot mission is completed: when it was the contact's work, and for the aligned faction, the prize is paid. */
export function contactCompleted(s, id, forLead) {
  const c = s.real && s.real.contact;
  if (!c || !id || !c.jobs[id]) return;
  if (!forLead) { delete c.jobs[id]; return; } // it named no faction when taken, and was for someone else
  award(s, c.prize);
  s.real.contactJobsDone += 1;
  closeContact(s);
}

function award(s, prize) {
  const done = "The contact's work is done.";
  if (prize.kind === 'hull') {
    const hull = R.HULLS[prize.hull];
    if (s.bay && !berthProblem(s, hull.tier)) {
      const name = shipName(s, prize.hull);
      newShip(s, prize.hull, name);
      say(s, 'station', `${done} The ${hull.name} ${name} is in the hangar, its title clean.`);
      return;
    }
    const worth = R.COINS.hull[hull.tier];
    pay(s, worth, "The contact's work, in place of a hull");
    say(s, 'station', `${done} There was no berth for the ${hull.name}, so it was paid at its price: ${coinWord(worth)}.`);
    return;
  }
  if (prize.kind === 'level') {
    if (canRaise(s, prize.track)) {
      say(s, 'station', done);
      raiseLevel(s, prize.track);
      return;
    }
    pay(s, R.CONTACT_WORK.coins, "The contact's work, in place of a level");
    say(s, 'station', `${done} ${R.TRACKS[prize.track].name} could not go up a level, so it was paid in coins: ${coinWord(R.CONTACT_WORK.coins)}.`);
    return;
  }
  pay(s, prize.coins, "The contact's work");
  say(s, 'station', `${done} ${upper(coinWord(prize.coins))} on top of the mission's own.`);
}

export function passContact(s) {
  if (!s.real || !s.real.contact) return 'The contact has no work on offer.';
  closeContact(s);
  say(s, 'station', "You passed on the contact's work.");
  return null;
}

// ---- the bay's station, at a dock and when the day turns ----

/** A dock at the bay that counted: an errand may come up, and the contact may have work. Not while the bay is dark. */
export function stationDock(s) {
  if (!s.real || !s.bay || s.bay.dark) return;
  errandCheck(s);
  contactCheck(s);
}

/** The day has turned: work the contact offered and nobody took up goes to someone else. */
export function stationTick(s) {
  const c = s.real && s.real.contact;
  if (!c || s.clock.day < c.untilDay || Object.keys(c.jobs).length) return;
  const who = upper(personWords(s, 'contact'));
  closeContact(s);
  say(s, 'station', `${who} has stopped waiting: that work went to someone else.`);
}

// ---- what the page is shown ----

export function realView(s) {
  const r = s.real;
  if (!r) return null;
  const j = r.journal || {};
  const where = homeStation(s);
  const bay = s.bay ? { station: s.bay.station, marketId: s.bay.marketId ?? null } : null;
  const e = bay ? r.errand : null;
  const kind = e ? R.ERRANDS.kinds[e.kind] : null;
  const c = bay ? r.contact : null;
  const named = where ? ROLE_IDS.filter((role) => nameAt(s, where, role)).length : 0;
  return {
    startedAt: r.startedAt,
    // Whose run it is, by the name the game gives; and whether another commander is in the game on this computer now.
    commander: r.name || null,
    otherCommander: !!j.other,
    heardAt: j.at && j.at !== r.startedAt ? j.at : null,   // the last line read since the run began, if any
    inGame: !!j.inGame,
    place: !s.dock ? 'unknown' : s.dock.away ? 'away' : s.dock.onFoot ? 'onFoot' : 'docked',
    dayTurnedAt: r.day.turnedAt,
    tickSeen: !!r.day.tick,
    quietGapMinutes: R.JOURNAL.quietGapSeconds / 60,
    dayHours: R.JOURNAL.dayHours,
    people: where ? {
      station: where.station, forBay: !!s.bay, canName: !!r.walked[stationKey(where)], named: named + (leaderName(s, s.leadFaction) ? 1 : 0), of: ROLE_IDS.length + 1,
      roles: ROLE_IDS.map((id) => ({ id, label: roleLabel(s, id), name: nameAt(s, where, id) })),
      // The aligned faction's leader (1.81.0): named from the services screen, with no need to be on foot.
      leader: { faction: s.leadFaction, name: leaderName(s, s.leadFaction) },
    } : null,
    errand: e ? {
      kind: e.kind, name: upper(kind.name), text: fill(s, kind.reasons[e.reason], bay), ask: fill(s, kind.ask, bay),
      salvage: e.salvage, untried: !!kind.untried && !r.proved[e.kind],
    } : null,
    errandNote: !s.bay ? 'Errands come with Bay 42a.'
      : s.bay.dark ? 'Bay 42a is dark: no errands until it reopens.'
        : r.errandDay === s.clock.day ? 'Nothing more today. The next comes with a dock at Bay 42a after the day turns.'
          : 'The next comes with a dock at Bay 42a.',
    errandsDone: r.errandsDone,
    contact: c ? {
      text: fill(s, R.CONTACT_WORK.asks[c.ask], bay), prize: upper(prizeWords(c.prize)),
      daysLeft: Math.max(0, c.untilDay - s.clock.day), taken: Object.keys(c.jobs).length,
    } : null,
    contactNote: !s.bay ? "The contact's work comes with Bay 42a."
      : s.bay.dark ? 'Bay 42a is dark: nothing comes up until it reopens.'
        : s.clock.day < r.contactRestUntil ? `Nothing from ${personWords(s, 'contact')} for now.`
          : 'Now and then, with a dock at Bay 42a.',
    contactJobsDone: r.contactJobsDone,
  };
}
