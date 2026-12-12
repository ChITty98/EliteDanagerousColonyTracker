// server/lepus/view.js
//
// The run as the page may see it. Each phase's result shows as it happens; who was hurt, what was damaged and what
// the job brought stay sealed until the debrief is collected. An agent's quality, ceilings, traits and tenure are
// never shown: what shows is their mood, the heat on them, a skill that has stopped, and what the assessor reports
// once the bay has one. `debug` lifts all of it, and only ever for a simulation.

import * as R from './rules.js';
import { CLOSED, atBay, coinWord, liftIn, lvl, masterRead, pts, r3, rankOf, readBy, readOf, readQuality, readWords, roster, rosterCap, salvageWord, sendingOpen, skillCap, verdictOf } from './core.js';
import { bandOf, berthProblem, berths, cleanTicksFor, fitOf, fitPrice, liftState, repairCost, scrapValue } from './ships.js';
import { bailPrice, bandFor, bestSkill, gearPrice, gearRepairPrice, masterId, masterPrice, masterProblem, moodOf, moodSays, recruitPrice, restOf, stanceWith } from './people.js';
import { eventView, standingFeud } from './events.js';
import { suggestions } from './advice.js';
import { needsOf } from './needs.js';
import { roomWays } from './recruit.js';
import { exposureBand, gateReason } from './bay.js';
import { isLead, regardRows, regardWord } from './regard.js';
import { leaderKey, leaderName } from './leaders.js';
import { coinChanceFor, isHighProfile, longOddsOf, salvageFor } from './missions.js';
import { missingPeople, realView } from './station.js';
import { hardened, liveMemorial, scoreById } from './memorial.js';
import { huntHidden, huntView } from './hunt.js';
import { legendView, scoreParts, totalOf } from './score.js';

/**
 * The date of a run's day 0 (1.77.0): a real run's from when its day last turned, counted back; a simulation's from
 * when it began. "YYYY-MM-DD", or null.
 */
const dayZero = (s) => {
  const at = s.real && s.real.day && s.real.day.turnedAt ? Date.parse(s.real.day.turnedAt) - (s.clock.day || 0) * 86400000
    : s.sim && s.sim.startedAt ? Date.parse(s.sim.startedAt) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : null;
};

/** A score job's target, as the board shows it: the crew behind a death, and for whom (1.76.0). */
const scoreLine = (s, id) => { const sc = scoreById(s, id); return sc ? `${sc.by}, for ${sc.fallen}` : null; };


const most = (map) => {
  const top = Object.values(map || {}).sort((a, b) => b.n - a.n)[0];
  return top ? { name: top.name, times: top.n } : null;
};

/** What each level of a bay track does, in words built from the tables, level 0 to 3. */
function trackLines(id) {
  const levels = [0, 1, 2, 3];
  switch (id) {
    case 'training': return levels.map((l) => `A session teaches ${Math.round((R.TRAINING.points[l] / R.RANK_POINTS) * 100)}% of a rank, up to ${R.TRAINING.rankCap[l]}/10.`);
    case 'ships': return [
      `The bay's own pad: ${R.SHIPS.bayBerths} hulls of the entry tier.`,
      `One Operation Runner: ${R.SHIPS.runnerBerths} more berths, for a hull of any tier.`,
      `Two Operation Runners: ${2 * R.SHIPS.runnerBerths} berths for a hull of any tier.`,
      `Two Runners, and the shipwright's tuning: a hull's tier counts for ${pts(R.SHIPS.tierBonus[3])} points in the odds, not ${pts(R.SHIPS.tierBonus[2])}.`,
    ];
    case 'gear': return levels.map((l) => `Weapons and suits up to grade ${R.GEAR.maxByLevel[l]}.`);
    case 'medical': return levels.map((l) => (R.MEDICAL.bayDocks[l] == null
      ? 'An injury lasts until the daily tick.'
      : `An injury ends after ${R.MEDICAL.bayDocks[l]} docks at the bay, or at the daily tick.`));
    case 'intel': return levels.map((l) => `New mission opportunities ${R.INTEL.newWorkWords[l]}, ${R.INTEL.offers[l]} at a time; a roster of ${R.INTEL.roster[l]}${R.INTEL.actionsPerDock[l] > 1 ? ', and two actions a dock' : ''}.`);
    case 'assessment': return [
      'No potential checks.',
      `A potential check for ${salvageWord(R.SALVAGE.check[1])}: each skill's ceiling as low, middling or high.`,
      `Checks for ${salvageWord(R.SALVAGE.check[2])}, and agents ranked against each other in each skill.`,
      'Every agent and every candidate assessed, free.',
    ];
    case 'cover': return levels.map((l) => `An agent cools ${R.HEAT.coolPerAction[l]} ${R.HEAT.coolPerAction[l] === 1 ? 'degree' : 'degrees'} for each bay action they sit out${R.HEAT.missionCut[l] ? `, a mission adds ${R.HEAT.missionCut[l]} degree less heat` : ''}, and the bay's exposure falls ${R.EXPOSURE.decay[l]} a day.`);
    case 'maintenance': return levels.map((l) => `A mission wears a ship ${R.SHIPS.wear[l]} points${l ? `, repairs cost ${Math.round(R.SALVAGE.repairCut * l * 100)}% less` : ''}${R.CLEAN_FASTER[l] ? ", and a top-tier hull's title is clean a day sooner" : ''}.`);
    default: return levels.map(() => '');
  }
}

export function view(s, { debug = false } = {}) {
  const now = s.clock.playSeconds;
  const showHidden = debug && s.mode === 'sim';
  const assess = lvl(s, 'assessment');
  const awaiting = new Set();
  for (const m of s.missions) if (m.status === 'back') for (const a of m.assignments) { awaiting.add(a.agentId); awaiting.add(a.shipId); }
  const shown = (x) => (x.status === 'out' && awaiting.has(x.id) ? 'debrief' : x.status);
  const nameOf = (list, id) => { const x = list.find((y) => y.id === id); return x ? x.name : null; };
  const onRoster = roster(s);

  // A skill that has reached its ceiling shows a full bar that no longer moves, and is marked as peaked.
  const skillsView = (skills, agent, potential, bands) => R.SKILL_IDS.map((k) => {
    const rank = rankOf(skills[k]);
    const topped = rank >= R.BOUGHT_RANK || (!!agent && skills[k] >= skillCap(agent, k));
    const out = {
      id: k, name: R.SKILLS[k].name, ladder: R.SKILLS[k].ladder, rank, rankName: R.SKILLS[k].ranks[rank],
      progress: topped ? 100 : skills[k] % R.RANK_POINTS, peaked: topped || !!(agent && agent.peaked[k]),
      lift: agent ? liftIn(s, k, agent) : 0, band: bands && potential ? bandFor(potential[k]) : null, standing: null,
    };
    if (agent && !agent.reserve && assess >= 2 && onRoster.length > 1) {
      out.standing = { place: 1 + onRoster.filter((x) => x !== agent && x.potential[k] > agent.potential[k]).length, of: onRoster.length };
    }
    return out;
  });
  const ceilingsView = (potential) => (potential ? R.SKILL_IDS.map((k) => ({ id: k, rank: potential[k], rankName: R.SKILLS[k].ranks[potential[k]] })) : null);
  const hiddenView = (x) => ({
    quality: x.quality || null, traits: { ...x.traits },
    tenure: x.tenure.kind === 'forGood' ? 'here for good' : x.tenure.at != null ? `stands down after mission ${x.tenure.at}` : `stands down ${x.tenure.after} missions after their peak`,
    mood: x.mood ?? 0, sourFor: x.sourFor ?? 0,
    company: x.company ? (x.company < 0 ? 'loner' : 'team player') : 'either', load: x.load ?? 0,
    joinedSize: x.joinedSize ?? null, usedTo: x.usedTo ?? null,
  });
  // For a veteran who is standing down: how each agent would stand with them as master, from their jobs together.
  const asMaster = (v) => {
    const others = onRoster.filter((x) => x !== v);
    const named = (kind) => others.filter((x) => stanceWith(s, x, v.id) === kind).map((x) => x.name);
    return { trusts: named('trusts'), atOdds: named('atOdds'), neutral: named('neutral').length };
  };
  // What making this agent the bay's master would mean: the price (nothing when they are standing down), the skill
  // they would lend and from what rank, how well they would read a team, and who would work better or worse under them.
  const masterOffer = (a) => {
    if (a.reserve) return null;
    const skill = bestSkill(a);
    const price = masterPrice(a);
    const share = masterRead({ keeper: false, missions: a.record.missions });
    return {
      price, blocked: masterProblem(s, a) || (!atBay(s) ? 'Dock at Bay 42a.' : s.coins < price ? `Costs ${coinWord(price)}.` : null),
      skillName: R.SKILLS[skill].name, rankName: R.SKILLS[skill].ranks[rankOf(a.skills[skill])],
      read: share >= 1 ? 'full' : share > 0 ? 'half' : 'none',
      ...asMaster(a),
    };
  };
  const hullView = (id) => {
    const h = R.HULLS[id];
    return {
      id, name: h.name, role: h.role, roleLabel: R.HULL_ROLES[h.role], seats: h.seats, tier: h.tier, tierName: R.TIER_NAMES[h.tier],
      price: R.COINS.hull[h.tier], cleanTicks: cleanTicksFor(s, h.tier), flashy: h.tier >= R.SHIPS.flashyTier,
    };
  };
  const gearView = (a) => {
    const max = R.GEAR.maxByLevel[lvl(s, 'gear')];
    return Object.fromEntries(Object.keys(R.GEAR.pieces).map((p) => {
      const g = a.gear[p];
      return [p, { grade: g.grade, damaged: g.damaged, max, nextPrice: !g.damaged && g.grade < max ? gearPrice(g) : null, repairPrice: g.damaged ? gearRepairPrice(g) : null }];
    }));
  };
  const medicalDocks = R.MEDICAL.bayDocks[lvl(s, 'medical')];
  // Each agent out on a mission, or back from one: the mission's name, its phase, the play time left, and any question.
  const later = { in: ['job', 'out'], job: ['out'], out: [], low: [] };
  const jobOf = (id) => {
    const m = s.missions.find((x) => (x.status === 'out' || x.status === 'back') && x.assignments.some((p) => p.agentId === id));
    if (!m) return null;
    const kindName = R.MISSIONS[m.kind].name;
    if (m.status === 'back') return { missionId: m.id, kindName, phase: 'back', minutes: 0, waiting: false };
    const left = Math.max(0, m.phaseEndsAt - now) + (later[m.phase] || []).reduce((n, p) => n + Math.round(m.seconds * R.PHASE_SHARE[p]), 0);
    return { missionId: m.id, kindName, phase: m.phase, minutes: Math.ceil(left / 60), waiting: !!m.pending };
  };
  const bonds = Object.values(s.bonds || {});
  const closestTo = (a) => {
    const top = bonds.filter((b) => b.a.id === a.id || b.b.id === a.id).sort((x, y) => y.jobs - x.jobs || y.won - x.won)[0];
    return top ? { name: (top.a.id === a.id ? top.b : top.a).name, jobs: top.jobs, won: top.won, failed: top.failed } : null;
  };

  // The two who fell out and are to go out together next, while both are with the bay (1.84.1). Once they have gone
  // out together there is nothing left to say: it is settled, one way or the other, when that debrief is read.
  const pair = standingFeud(s);
  const gone = !!pair && s.missions.some((m) => (m.status === 'out' || m.status === 'back') && [pair.a.id, pair.b.id].every((id) => m.assignments.some((p) => p.agentId === id)));
  const feud = pair && !gone ? pair : null;
  const agents = s.agents.map((a) => {
    const assessed = !a.reserve && (a.checked || assess >= 3);
    return {
      id: a.id, name: a.name, nickname: a.nickname, spec: a.spec, specName: R.SPECS[a.spec].name, bestAt: R.SPECS[a.spec].bestAt,
      // Who they fell out with and are to go out with next, by name; null for everyone else.
      fellOutWith: feud && feud.a.id === a.id ? feud.b.name : feud && feud.b.id === a.id ? feud.a.name : null,
      face: a.face || null,   // their own picture (1.82.0)
      read: a.read || null,   // what whoever read for the bay said of them when they approached (1.83.0)
      ownSkill: R.SPECS[a.spec].skill,   // the skill their specialization stands on
      // Set on a score (1.76.0): who they want, for whom, until when; and whether losses have made them cold about it.
      wants: a.wants ? { killers: (scoreById(s, a.wants.score) || {}).by || null, fallen: (scoreById(s, a.wants.score) || {}).fallen || null, untilDay: a.wants.untilDay } : null,
      hardened: hardened(a), losses: a.losses || 0,
      // Out on a mission, or back with the debrief waiting (1.77.0): which, where it stands, and whether it waits on you.
      job: jobOf(a.id),
      // The ship that is theirs, if one is (1.77.0).
      theirShip: (s.ships.find((x) => x.owner === a.id) || {}).name || null,
      status: shown(a), reserve: !!a.reserve, readyInSeconds: a.status === 'reporting' ? Math.max(0, a.readyAt - now) : null,
      // Away from the bay for a while and due back (a day off), not a recruit who has yet to report.
      awayOn: a.status === 'reporting' ? a.backFrom || null : null,
      skills: skillsView(a.skills, a, a.potential, assessed), record: { ...a.record }, joinedDay: a.joinedDay, flownMost: most(a.flown),
      heat: Math.round(a.heat * 10) / 10, mood: a.reserve ? 'content' : moodOf(a), notice: !!a.notice,
      // Why they feel as they do, in their own words: the one or two things that weigh most. Never a trait.
      moodSays: moodSays(a),
      // How they are on top of what they can do: rested or worn, where they sleep, how they stand with the master.
      rest: a.reserve ? 'fresh' : restOf(s, a), home: a.home || null,
      stance: a.reserve ? 'neutral' : stanceWith(s, a, masterId(s)),
      asMaster: a.status === 'veteran' ? asMaster(a) : null,
      master: masterOffer(a),
      gear: gearView(a),
      ribbons: a.ribbons.map((id) => ({ id, name: R.RIBBONS[id].name, text: R.RIBBONS[id].text })),
      allPeaked: !!a.allPeaked, assessed,
      checkPrice: !a.reserve && assess >= 1 && !assessed ? R.SALVAGE.check[assess] : null,
      held: a.status === 'held' && a.held ? { day: a.held.day, kind: a.held.kind, bail: bailPrice(s, a) } : null,
      healsInDocks: a.status === 'injured' && medicalDocks != null && a.injuredAtDock != null ? Math.max(1, medicalDocks - (s.bay.docksCounted - a.injuredAtDock)) : null,
      elite3: a.elite3, canBuyRank: a.elite3 || a.reserve ? [] : R.SKILL_IDS.filter((k) => rankOf(a.skills[k]) >= R.TOP_RANK),
      // Their own record, newest first, and who they have worked with most.
      story: [...(a.story || [])].reverse().map((e) => ({ day: e.day ?? null, kind: e.kind, text: e.text })),
      closest: closestTo(a),
      ceilings: showHidden ? ceilingsView(a.potential) : null,
      hidden: showHidden ? hiddenView(a) : null,
    };
  });

  const ships = s.ships.map((x) => ({
    ...hullView(x.hull), id: x.id, name: x.name, hull: x.hull, hullName: R.HULLS[x.hull].name,
    status: shown(x), readyInSeconds: x.status === 'reporting' ? Math.max(0, x.readyAt - now) : null, cleanTicks: x.status === 'cleaning' ? x.cleanTicks : 0,
    condition: Math.round(x.condition), band: bandOf(x.condition), repairCost: repairCost(s, x), scrapValue: scrapValue(x), repairs: x.repairs,
    missions: x.record.missions, flownMostBy: most(x.flownBy), broughtBy: x.broughtBy,
    // Its own record, newest first, and whose ship it is (1.77.0).
    story: [...(x.story || [])].reverse(), owner: x.owner ? nameOf(s.agents, x.owner) : null, ownerId: x.owner || null,
    // Its fittings, what the next level of each costs or why it cannot be had, and how much of its lift it has (1.78.0).
    fit: { ...fitOf(x) }, fitting: Object.fromEntries(R.FITTINGS.ids.map((line) => [line, fitPrice(x, line)])), lift: liftState(x),
    // Its plaudits and nickname, and a bar for every ten missions (1.79.0).
    plaudits: (x.plaudits || []).map((p) => ({ id: p.id, name: R.SHIP_PLAUDITS[p.id].name, text: R.SHIP_PLAUDITS[p.id].text, day: p.day })),
    nickname: x.nickname || null, tally: Math.floor(x.record.missions / R.SHIP_PLAUDITS.tallyEvery),
  }));

  const missions = s.missions.map((m) => {
    const def = R.MISSIONS[m.kind];
    const base = {
      id: m.id, kind: m.kind, kindName: def.name, risk: m.risk, level: m.level || 0, levelName: R.SKILLS[def.main].ranks[m.level || 0],
      approach: m.approach, profile: m.profile || 'quiet', minutes: m.seconds / 60, status: m.status, track: { ...m.track },
      longOdds: m.longOdds || null,   // sent on long odds: a win pays for certain
      backOrder: m.backOrder ?? null, // which team home it was, counted through the run (1.84.0); null while it is out
      // What the commander was told when the team was sent: the master's word, never a figure. The read behind it
      // and the true figures go out only to the debug view.
      read: readWords(m.read || { win: m.odds, clean: m.clean, by: null }),
    };
    if (showHidden) base.truth = { odds: m.odds, clean: m.clean, read: m.read ? { win: m.read.win, clean: m.read.clean } : null };
    if (m.status === 'collected') {
      const d = m.debrief;
      // A debrief keeps ship names only: the hull is looked up while the ship is still in the hangar.
      const hullNamed = (name) => { const x = name ? s.ships.find((y) => y.name === name) : null; return x ? x.hull : null; };
      return { ...base, team: d.team.map((t) => ({ ...t, hull: t.hull ?? hullNamed(t.ship) })), debrief: { lines: d.lines, counted: d.counted || [], success: d.success, aborted: d.aborted, coins: d.coins, salvage: d.salvage || 0, day: d.day, lost: liveMemorial(s, d.lost || null), saluted: !!d.saluted, collectedAt: d.collectedAt ?? null } };
    }
    const hullOf = (id) => { const x = s.ships.find((y) => y.id === id); return x ? x.hull : null; };
    const team = m.assignments.map((a) => ({ agent: nameOf(s.agents, a.agentId), ship: nameOf(s.ships, a.shipId), hull: hullOf(a.shipId), riskiest: a.agentId === m.riskiest, pilot: !!(m.pilots && m.pilots[a.shipId] === a.agentId) }));
    const out = { ...base, team };
    if (m.status === 'out') {
      out.phase = m.phase;
      out.remainingSeconds = m.pending ? null : Math.max(0, m.phaseEndsAt - now);
      out.question = m.pending ? {
        key: m.pending.key, title: m.pending.title, text: m.pending.text, heldSeconds: Math.max(0, now - m.pending.at),
        // A choice's chance is the master's word too, from a read that is off by this mission's own error.
        choices: m.pending.choices.map((c) => ({
          id: c.id, label: c.label, note: c.note, call: c.chance == null ? null : verdictOf(readOf(s, c.chance, m.noise ? m.noise.win : 0)),
          truth: showHidden && c.chance != null ? c.chance : null,
          coins: c.coins ?? null, minutes: c.minutes ?? null, canAfford: c.coins == null || s.coins >= c.coins,
        })),
      } : null;
    }
    if (showHidden && m.result) {
      const r = m.result;
      out.sealed = {
        success: r.success, aborted: r.aborted, coins: r.coins, salvage: r.salvage, exposure: r.exposure,
        injured: r.injured.map((id) => nameOf(s.agents, id)), dead: r.dead ? nameOf(s.agents, r.dead) : null,
        arrested: r.arrested.map((id) => nameOf(s.agents, id)),
        shipsLost: r.shipsLost.map((id) => nameOf(s.ships, id)), shipsDamaged: r.shipDamage.map((d) => nameOf(s.ships, d.shipId)),
        gear: r.gearDamage.map((d) => `${nameOf(s.agents, d.agentId)}: ${d.piece}`),
      };
    }
    return out;
  }).reverse();

  let bay = null;
  if (s.bay) {
    const b = s.bay;
    const docked = atBay(s);
    const open = docked && b.actionsLeft > 0;
    const room = berths(s);
    const m = b.master;
    const shutForGood = !!b.closed;   // gone to ground (1.85.0): nothing starts here again in this run
    const tips = shutForGood ? [] : suggestions(s);
    bay = {
      station: b.station, boughtDay: b.boughtDay, docked, actionOpen: open, actionsLeft: docked ? b.actionsLeft : 0,
      closed: shutForGood,
      actionNote: shutForGood ? CLOSED : !docked ? 'Dock at Bay 42a to act.' : open ? (b.actionsLeft > 1 ? `${b.actionsLeft} actions are open for this dock.` : 'One action is open for this dock.')
        : sendingOpen(s) ? "This dock's action went on sending teams: more can go on the rest of the board while you are here." : gateReason(s),
      nextActionInSeconds: b.lastActionAt == null ? 0 : Math.max(0, b.lastActionAt + R.GATE_SECONDS - now),
      exposure: { value: b.exposure, band: exposureBand(b.exposure), coverupAt: R.EXPOSURE.coverupAt },
      dark: b.dark ? { untilDay: b.dark.untilDay, ticksLeft: Math.max(1, b.dark.untilDay - s.clock.day) } : null,
      // Where it is, and why it is dark when the rules that let it be here no longer hold (1.80.0).
      system: b.system || null, shut: b.shut || null,
      canGoDark: docked && !b.dark && !shutForGood,
      darkCut: Math.round(R.EXPOSURE.dark.cut * 100), darkTicks: R.EXPOSURE.dark.ticks,
      // `face`: which of the two pictures an agent who holds the seat is shown with, once the commander has picked (1.88.0).
      master: m.keeper
        ? { name: m.name, keeper: true, lift: false, nickname: null, skill: null, skillName: null, rankName: null, face: null }
        : { name: m.name, keeper: false, lift: true, nickname: m.nickname || null, skill: m.skill, skillName: R.SKILLS[m.skill].name, rankName: R.SKILLS[m.skill].ranks[m.rank], face: R.MASTER_FACES.includes(m.face) ? m.face : null },
      // Whose read of a team it is, and how good it is, in a word.
      read: { by: readBy(s), grade: readQuality(s) },
      // The den's shared rooms: what there is now, what a night there takes off an agent's weariness, and what comes next.
      lodging: {
        level: b.lodging || 0,
        rooms: R.LODGING.rooms.map((r) => ({ id: r.id, name: r.name, rest: r.rest, price: r.price })),
        dayOff: R.LODGING.dayOff,
      },
      berths: { total: room.total, used: room.used, runners: room.runners, runnerBerths: room.runner, higher: room.higher, bayBerths: R.SHIPS.bayBerths },
      tracks: R.TRACK_IDS.map((id) => {
        const def = R.TRACKS[id];
        const level = lvl(s, id);
        const price = level < R.COINS.level.length ? R.COINS.level[level] : null;
        const blocked = def.needs && !lvl(s, def.needs) ? 'Needs an Operation Runner (the ships track).' : null;
        // The reason is only what stands in the way beyond being docked and having the coins: the page shows those itself.
        const canBuy = price != null && !blocked && docked && s.coins >= price && !shutForGood;
        // What whoever is master says of this track while the bay is running into what it can do (1.84.2).
        const tip = tips.find((t) => t.track === id);
        return { id, name: def.name, runBy: def.runBy, level, max: R.COINS.level.length, price, canBuy, reason: price == null ? null : blocked, lines: trackLines(id), suggests: tip ? tip.text : null, suggestsBy: tip ? readBy(s) : null };
      }),
    };
  }
  const here = !!(s.dock && !s.dock.away && s.dock.leadControlled);
  const canBuyBay = s.bay ? null : {
    checks: [
      { label: 'Docked at a port or outpost your aligned faction controls', ok: here && s.dock.viable !== false },
      { label: 'Allied with your aligned faction', ok: here && !!s.dock.allied },
      { label: `${coinWord(R.COINS.bay)} in hand (you have ${s.coins})`, ok: s.coins >= R.COINS.bay },
    ],
  };
  // A real run only: the bay's station is one whose people the commander knows by name.
  if (canBuyBay && s.real) {
    // The station's three people, and the aligned faction's leader (1.81.0), whose name is on its services screen.
    const lead = s.leadFaction || 'your aligned faction';
    const wanted = Object.keys(R.STATION_ROLES).length + 1;
    const atStation = here ? missingPeople(s, { station: s.dock.station, marketId: s.dock.marketId ?? null }).length : wanted - 1;
    const missing = atStation + (leaderName(s, s.leadFaction) ? 0 : 1);
    canBuyBay.checks.push({
      label: `You know its people by name: the bartender, the Pioneer Supplies trader, ${lead}'s contact and ${lead}'s leader (${wanted - missing} of ${wanted})`,
      ok: here && missing === 0,
    });
  }
  if (canBuyBay) canBuyBay.ok = canBuyBay.checks.every((c) => c.ok);

  const rivalPay = (o) => (o.giver && !isLead(s, o.giver) ? R.REGARD.rivalPay : 1);
  const offerView = (o) => {
    const def = R.MISSIONS[o.kind];
    const wantIn = R.TRANSIT.hullRole[def.approach];
    return {
      kind: o.kind, kindName: def.name, risk: o.risk, minutes: o.seconds / 60,
      level: o.level || 0, levelName: R.SKILLS[def.main].ranks[o.level || 0],
      main: R.SKILLS[def.main].name, mainId: def.main, second: def.second ? R.SKILLS[def.second].name : null, secondId: def.second,
      edge: def.edge.map((k) => R.SPECS[k].name), edgeIds: def.edge,
      wants: def.hull === 'any' ? null : R.HULL_ROLES[def.hull], wantsRole: def.hull === 'any' ? null : def.hull,
      approach: def.approach, approachHull: R.HULL_ROLES[wantIn], approachRole: wantIn, approachPilot: R.SPECS[R.TRANSIT.edgeSpec[def.approach]].name,
      profile: isHighProfile(o.kind, o.risk) ? 'high' : 'quiet', special: def.special || null,
      target: o.kind === 'revenge' ? scoreLine(s, o.target) : o.target ? nameOf(s.agents, o.target) : null,
      salvage: Math.round(salvageFor(o.kind, o.risk, o.level) * rivalPay(o)), coinChance: r3(Math.min(1, coinChanceFor(o.kind, o.level) * rivalPay(o))), coins: o.risk === 'high' ? R.COINS.agentHighRisk : R.COINS.agentMission,
      // Who it is for and against (1.80.0), and the target's word for the organization when it is wary or worse.
      giver: o.giver || null, against: o.against || null, rival: !!o.giver && !isLead(s, o.giver),
      againstLead: !!o.against && isLead(s, o.against),   // work against the commander's own aligned faction (1.84.2)
      againstWord: o.against && R.REGARD.noWork.includes(regardWord(s, o.against)) ? regardWord(s, o.against) : null,
      // Their leaders, when named (1.81.0), and the keys their pictures go by.
      giverLeader: o.giver ? leaderName(s, o.giver) : null, againstLeader: o.against ? leaderName(s, o.against) : null,
      giverKey: o.giver ? leaderKey(o.giver) : null, againstKey: o.against ? leaderKey(o.against) : null,
      wing: !!def.wing,
      // Long odds for this roster: the master's word on the best team it could field, and what a win pays for certain.
      longOdds: ((word) => (word ? { word, coins: R.LONG_ODDS.prize[word] } : null))(longOddsOf(s, o)),
    };
  };
  // sending: a team has gone from this dock, and more can follow on what is left (1.83.0).
  const board = { offers: [], reason: null, sending: !!s.bay && sendingOpen(s) };
  if (!s.bay) board.reason = 'The board comes with Bay 42a.';
  else if (s.bay.closed) board.reason = CLOSED;
  else if (!atBay(s)) board.reason = 'Dock at Bay 42a to see the board.';
  else if (s.bay.actionsLeft <= 0 && !board.sending) board.reason = gateReason(s);
  else if (!s.board) board.reason = s.agents.length ? `No mission opportunities right now. New ones come up ${R.INTEL.newWorkWords[lvl(s, 'intel')]} at a dock here, and lapse when the day turns.` : 'No agents yet. Candidates approach you at docks, on every other one at most.';
  else board.offers = s.board.offers.map(offerView);

  let candidate = null;
  if (s.candidate) {
    const c = s.candidate;
    const cap = rosterCap(s);
    const full = onRoster.length >= cap;
    const price = recruitPrice(c);
    const reason = full ? `The roster holds ${cap}: taking them on means making room.` : s.coins < price ? `Taking them on costs ${coinWord(price)}.` : null;
    // With the roster full, every way room could be made, each priced with the recruit's own coins on top.
    const priced = (cost, blocked) => ({ total: cost + price, blocked: blocked || (s.coins < cost + price ? `Takes ${coinWord(cost + price)} in all.` : null) });
    const ways = full ? roomWays(s) : null;
    candidate = {
      name: c.name, spec: c.spec, specName: R.SPECS[c.spec].name, bestAt: R.SPECS[c.spec].bestAt, ownSkill: R.SPECS[c.spec].skill,
      face: c.face || null,
      read: c.read || null,   // the read they were given when they approached (1.83.0)
      skills: skillsView(c.skills, null, c.potential, assess >= 3), assessed: assess >= 3,
      ceilings: showHidden ? ceilingsView(c.potential) : null, hidden: showHidden ? hiddenView(c) : null,
      hull: c.hull, hullName: R.HULLS[c.hull].name, hangarFull: !!berthProblem(s, R.HULLS[c.hull].tier), canAccept: !reason, reason,
      full,
      // What they are (ordinary, experienced or senior) and what taking them on costs.
      tier: c.tier || 'ordinary', tierName: R.CANDIDATE.tiers[c.tier || 'ordinary'].name, price,
      room: ways ? {
        expand: ways.expand ? { level: ways.expand.level, roster: ways.expand.roster, trackName: R.TRACKS.intel.name, ...priced(ways.expand.cost, null) } : null,
        agents: ways.agents.map(({ agent: a, ways: list }) => ({
          id: a.id, name: a.name, specName: R.SPECS[a.spec].name, status: shown(a),
          ways: list.map((w) => ({ how: w.how, ...priced(w.cost, w.blocked) })),
          asMaster: asMaster(a),
        })),
      } : null,
    };
  }

  // The crew's shared history: how the group has done, and every pair that has worked together. Someone who is gone
  // stays in it; a veteran who became the master is marked as such.
  const onHand = new Set(s.agents.map((a) => a.id));
  const mastersId = masterId(s);
  const where = (id) => (onHand.has(id) ? 'here' : mastersId && id === mastersId ? 'master' : 'gone');
  const walled = (kind) => s.wall.filter((w) => w.kind === kind).length;
  const crew = s.bay ? {
    days: s.clock.day - s.bay.boughtDay, sent: s.stats.missionsSent, won: s.stats.successes, failed: s.stats.failures, pulledOut: s.stats.pulledOut,
    killed: walled('agent'), left: walled('left'), stoodDown: walled('retired'),
    bonds: bonds.map((b) => ({ a: b.a.name, b: b.b.name, aState: where(b.a.id), bState: where(b.b.id), jobs: b.jobs, won: b.won, failed: b.failed, last: b.last }))
      .sort((x, y) => y.jobs - x.jobs || ((y.last && y.last.day) || 0) - ((x.last && x.last.day) || 0)),
  } : null;

  const trainLevel = lvl(s, 'training');
  const out = {
    mode: s.mode,
    leadFaction: s.leadFaction,
    clock: { ...s.clock },
    coins: s.coins,
    salvage: s.salvage,
    // `away`: a real run's commander has left the station since. `onFoot`: they have got out there.
    dock: s.dock ? { seq: s.dock.seq, station: s.dock.station, faction: s.dock.faction, isBay: s.dock.isBay, leadControlled: s.dock.leadControlled, away: !!s.dock.away, onFoot: !!s.dock.onFoot } : null,
    // What needs the commander, most pressing first.
    needs: needsOf(s),
    // What has come up at the bay, if anything is waiting on an answer.
    event: eventView(s),
    // Two who fell out and are to go out together next (1.84.1): until they have, the page says who.
    feud: feud ? { a: { id: feud.a.id, name: feud.a.name }, b: { id: feud.b.id, name: feud.b.name } } : null,
    bay,
    // Dark Lepus's legend (1.85.0): its tier in words, and where it stands on a meter drawn without figures.
    legend: legendView(s),
    // Orion's hunt (1.85.0): the keeper's word on how near it is, and whether a false trail can be laid. Never where it stands.
    hunt: huntView(s),
    // The run's end (1.85.0): how the reckoning went and the score, as counted then. Null until it has come.
    final: s.final ? { ...s.final, parts: s.final.parts.map((p) => ({ ...p })) } : null,
    // What each faction makes of the organization (1.80.0): the aligned faction first, then the bay's system.
    regard: regardRows(s),
    canBuyBay,
    candidate,
    board,
    agents,
    ships,
    missions,
    crew,
    questions: s.missions.filter((m) => m.status === 'out' && m.pending).length,
    wall: [...s.wall].reverse(),
    // Day 0's date, so the page can show a day as the game's calendar has it (1.77.0): null when the run has no date.
    calendar: { day0: dayZero(s) },
    ledger: s.ledger.slice(-80).reverse(),
    feed: s.feed.slice(-60).reverse(),
    stats: { ...s.stats },
    rules: {
      // Each skill's ladder, rank 0 to Elite III, for the meter's hover.
      ladders: Object.fromEntries(R.SKILL_IDS.map((k) => [k, [...R.SKILLS[k].ranks]])),
      prices: {
        bay: R.COINS.bay, recruit: R.COINS.recruit, onFootMission: R.COINS.onFootMission, onFootRival: R.COINS.onFootRival, training: R.COINS.training, doctor: R.COINS.doctor,
        eliteIII: R.COINS.eliteIII, reserve: R.COINS.reserve, reserveJob: R.COINS.reserveJob, release: R.COINS.release, residence: R.COINS.residence,
        masterEarly: R.COINS.masterEarly, recruitBy: { ...R.COINS.recruitBy },
        rushCleanSalvage: R.SALVAGE.rushClean, inPlaceOfSalvage: R.COINS.inPlaceOfSalvage,
      },
      rosterCap: rosterCap(s), teamCap: R.TEAM_CAP, topRank: R.TOP_RANK,
      gateMinutes: R.GATE_SECONDS / 60, reportMinutes: R.RECRUIT_REPORT_SECONDS / 60,
      hulls: Object.keys(R.HULLS).map((id) => ({ ...hullView(id), blocked: s.bay ? berthProblem(s, R.HULLS[id].tier) : 'The hangar comes with Bay 42a.' })),
      // Fittings (1.78.0): the two lines, the price of each level in salvage, and how many levels a ship holds.
      fittings: { lines: R.FITTINGS.ids.map((id) => ({ id, name: R.FITTINGS.lines[id].name })), price: [...R.FITTINGS.price], capacity: R.FITTINGS.capacity, max: R.FITTINGS.max },
      cascade: { seenJob: pts(R.CASCADE.seenJob), seenOut: pts(R.CASCADE.seenOut), failedJobOut: pts(R.CASCADE.failedJobOut) },
      training: { points: R.TRAINING.points[trainLevel], reach: R.TRAINING.rankCap[trainLevel], share: R.TRAINING.points[trainLevel] / R.RANK_POINTS },
      heat: { max: R.HEAT.max, free: R.HEAT.free, coverupAt: R.HEAT.coverupAt },
      // The regard meter (1.81.0): its reach either way, a notch for each job's worth, and where each word starts.
      regard: { cap: R.REGARD.cap, step: R.REGARD.moves.for, bands: R.REGARD.words.map(([word, from]) => ({ word, from: Number.isFinite(from) ? from : -R.REGARD.cap })) },
    },
    // Simulation only: docks made with the Next dock button since the day last turned.
    simLoop: s.mode === 'sim' ? { docksSinceTick: (s.sim && s.sim.sinceTick) || 0 } : null,
    // A real run only: where the journal has the commander, the station's people, the errand, the contact's work.
    real: realView(s),
    debug: null,
  };
  if (showHidden) {
    out.debug = {
      rng: { ...s.rng },
      recruit: { counted: s.recruit.counted, everyNthDock: R.RECRUIT.everyNthDock, chance: r3(R.RECRUIT.chance), nextCheckOnCountedDock: (Math.floor(s.recruit.counted / R.RECRUIT.everyNthDock) + 1) * R.RECRUIT.everyNthDock },
      log: s.log.slice(-200).reverse(),
      // What the page never shows (1.85.0): where the hunt stands, and what the run would score as it stands now.
      hunt: huntHidden(s),
      legendPoints: s.legend ? s.legend.points : 0,
      score: ((parts) => ({ total: totalOf(parts), parts }))(scoreParts(s, s.hunt ? s.hunt.over : null)),
    };
  }
  return out;
}
