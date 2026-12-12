// 1.76.0 — a death, and what it does to the bay: the memorial and the last word, the crew behind it named, the score
// to settle and the job that settles it, hot heads and hardened ones, a score let go, lying low halving the chance of
// a death, and a save carried forward giving an older death its memorial. Every name here is a fixture.
import { describe, it, expect } from 'vitest';
import { newRun, applyInput, view, preview } from '../server/lepus/engine.js';
import { migrate } from '../server/lepus/migrate.js';
import { hardened, openScores } from '../server/lepus/memorial.js';
import { steadyOf } from '../server/lepus/missions.js';
import * as R from '../server/lepus/rules.js';
// These tests are about what the board holds, not how often new work comes up.
R.INTEL.newWork = [1, 1, 1, 1];

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const mins = (n) => ({ type: 'time', seconds: n * 60 });
const onFoot = (id) => ({ type: 'onfoot', forLead: true, missionId: id });
const rivalFoot = (id) => ({ type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: id }); // 1.80.0: 4 + 6 coins, as two jobs paid before
const withBay = (seed) => go(run(seed), onFoot('f1'), rivalFoot('f2'), dockLead, { type: 'buyBay' });
const r3 = (n) => Math.round(n * 1000) / 1000;

let nextId = 3000;
const NO_CEILING = { combat: 10, stealth: 10, tech: 10, piloting: 10, politics: 10 };
const agent = (s, spec = 'marksman', skills = {}, over = {}) => {
  const id = `a${nextId++}`;
  const a = {
    id, name: `Agent ${id}`, spec, quality: 'solid', skills: { combat: 0, stealth: 0, tech: 0, piloting: 0, politics: 0, ...skills },
    potential: { ...NO_CEILING }, traits: { ambition: 0, pride: 0, grudge: 0, nerve: 3, closeKnit: 0 }, tenure: { kind: 'forGood', at: null, said: [] },
    status: 'ready', readyAt: null, joinedAt: 0, joinedDay: 0, injuredDay: null, injuredAtDock: null,
    heat: 0, mood: 0, sourFor: 0, notice: null,
    gear: { weapon: { grade: 1, damaged: false }, suit: { grade: 1, damaged: false } },
    peaked: {}, allPeaked: false, checked: false, elite3: null, held: null, reserve: false, retiredAt: null,
    ribbons: [], nickname: null, cleanRun: 0,
    record: { missions: 0, successes: 0, riskiest: 0, injuries: 0, arrests: 0 }, flown: {}, story: [],
    company: 0, load: 0, lastJobDay: null, workedToday: false, home: null, remarked: {}, joinedSize: 3, usedTo: 3, crowdedLeft: 0,
    ...over,
  };
  s.agents.push(a);
  return a;
};
const ship = (s, hull = 'adder') => {
  const x = { id: `s${nextId++}`, name: `Fixture Ship ${nextId}`, hull, status: 'ready', readyAt: null, cleanTicks: 0, broughtBy: null, condition: 100, repairs: 0, record: { missions: 0 }, flownBy: {} };
  s.ships.push(x);
  return x;
};
const board = (s, kind, risk = 'medium', level = 2) => {
  s.board = { drawnAtDock: s.dock.seq, offers: [{ kind, risk, seconds: R.MISSION_SECONDS[risk], level }] };
  if (s.bay.actionsLeft < 1) s.bay.actionsLeft = 1;
  return s;
};
/** Send a team and play it home, answering plainly. */
const sendHome = (s, team) => {
  go(s, { type: 'sendTeam', ...team });
  const m = s.missions[s.missions.length - 1];
  for (let i = 0; i < 900 && m.status === 'out'; i++) {
    if (m.pending) go(s, { type: 'decide', missionId: m.id, choice: R.PLAIN_ANSWERS[m.pending.key] });
    else go(s, mins(1));
  }
  return m;
};
/** What the team came home with, replaced: nothing went wrong but what `over` says. */
const sealed = (s, m, over) => {
  m.result = { success: true, aborted: false, failed: false, harm: true, injured: [], shipsLost: [], shipDamage: [], arrested: [], gearDamage: [], dead: null, coins: 0, sure: 0, salvage: 0, heat: {}, exposure: 0, day: s.clock.day, ...over };
  return m;
};
const collect = (s, m) => go(s, { type: 'collect', missionId: m.id });

/** Fixture Fallen, an Advocate, killed on a bribery job beside Fixture Close, a Saboteur. */
const aDeath = () => {
  const s = withBay();
  const fallen = agent(s, 'advocate', { politics: 250, piloting: 150 }, { name: 'Fixture Fallen', ribbons: ['first'] });
  const close = agent(s, 'saboteur', { tech: 250, piloting: 150, combat: 200 }, { name: 'Fixture Close' });
  const x = ship(s, 'adder');
  board(s, 'bribery', 'medium', 2);
  const m = sealed(s, sendHome(s, { assignments: [{ agentId: fallen.id, shipId: x.id }, { agentId: close.id, shipId: x.id }], riskiest: fallen.id }), {});
  m.result.dead = fallen.id;
  collect(s, m);
  return { s, fallen, close, x, m, lost: m.debrief.lost, score: openScores(s)[0] };
};

describe('a death (1.76.0)', () => {
  it('leaves a memorial, a hard last word from whoever worked with them most, and a crew with a name', () => {
    const { s, close, m, lost, score } = aDeath();
    expect(lost).toMatchObject({ name: 'Fixture Fallen', spec: 'advocate', missions: 1, ribbons: ['First mission'], words: { by: 'Fixture Close' }, settled: null, closed: false });
    expect(R.PAYBACK.crews).toContain(lost.killers);
    expect(lost.words.text.toLowerCase()).toContain(lost.killers.toLowerCase());
    expect(lost.words.text).toMatch(/Fixture/);
    expect(lost.words.text).not.toMatch(/(^|[.!?:]\s+)the /); // a crew's name that starts a sentence has its capital
    expect(lost.how).toMatch(/^Killed on a bribery or blackmail mission, out of Fixture Ship \d+\.$/);
    expect(s.wall.at(-1)).toMatchObject({ kind: 'agent', name: 'Fixture Fallen', memorial: lost });
    expect(m.debrief.lines.join(' ')).not.toMatch(/did not come back/);
    const named = `${lost.killers.charAt(0).toUpperCase()}${lost.killers.slice(1)}`;
    expect(s.feed.some((f) => f.text.startsWith(`Fixture Fallen did not come back from the bribery or blackmail. ${named} did it. Fixture Close: "`))).toBe(true);
    expect(score).toMatchObject({ fallen: 'Fixture Fallen', by: lost.killers, level: 2, settled: null, closed: false });
    expect(close.wants).toEqual({ score: score.id, untilDay: s.clock.day + R.PAYBACK.days });
    expect(close.losses).toBe(1);
    expect(close.story.find((e) => e.kind === 'loss')).toMatchObject({ text: `Lost Fixture Fallen. Wants revenge on ${lost.killers}.` });
    expect(view(s).agents.find((a) => a.id === close.id)).toMatchObject({ wants: { killers: lost.killers, fallen: 'Fixture Fallen' }, hardened: false, losses: 1 });
    expect(view(s).missions.find((x) => x.id === m.id).debrief.lost).toEqual(lost);
    // o7: the salute is kept in the save, and folds the memorial down in the debrief
    expect(view(s).missions.find((x) => x.id === m.id).debrief.saluted).toBe(false);
    go(s, { type: 'salute', missionId: m.id });
    expect(view(s).missions.find((x) => x.id === m.id).debrief.saluted).toBe(true);
  });

  it('the crew behind it go on the board whatever the dice say: high risk, loud, at that job\'s level, with an edge for whoever wants them', () => {
    const { s, close, lost, score } = aDeath();
    go(s, mins(6), dockLead);
    const index = s.board.offers.findIndex((o) => o.kind === 'revenge');
    expect(s.board.offers[index]).toMatchObject({ risk: 'high', level: 2, target: score.id });
    expect(view(s).board.offers[index]).toMatchObject({ kindName: 'Settle the score', special: 'revenge', target: `${lost.killers}, for Fixture Fallen`, profile: 'high' });
    const y = ship(s, 'eagle');
    const p = preview(s, { offer: index, assignments: [{ agentId: close.id, shipId: y.id }], riskiest: close.id }, { debug: true });
    expect(p.phases.job.parts.wants).toBe(R.PAYBACK.edge);
    expect(p.reasons.job).toContainEqual(expect.objectContaining({ key: 'wants', side: 'for' }));
    // settled: the memorial says who did it, everyone who went earns a ribbon, and nobody wants it any more
    const done = sealed(s, sendHome(s, { offer: index, assignments: [{ agentId: close.id, shipId: y.id }], riskiest: close.id }), {});
    collect(s, done);
    const Cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    expect(done.debrief.lines).toContain(`The score for Fixture Fallen is settled. ${Cap(lost.killers)} are done.`);
    expect(s.wall.at(-1).memorial.settled).toEqual({ by: ['Fixture Close'], day: s.clock.day });
    expect(close.ribbons).toContain('score');
    expect(close.wants).toBeUndefined();
    expect(openScores(s)).toEqual([]);
  });

  it('a score job that fails leaves the score open', () => {
    const { s, close, lost } = aDeath();
    go(s, mins(6), dockLead);
    const index = s.board.offers.findIndex((o) => o.kind === 'revenge');
    const y = ship(s, 'eagle');
    const lostJob = sealed(s, sendHome(s, { offer: index, assignments: [{ agentId: close.id, shipId: y.id }], riskiest: close.id }), { success: false, failed: true });
    collect(s, lostJob);
    expect(lostJob.debrief.lines).toContain(`${lost.killers.charAt(0).toUpperCase()}${lost.killers.slice(1)} are still out there.`);
    expect(openScores(s)).toHaveLength(1);
  });

  it('until hardened, wanting a score makes an agent careless: a degree of heat on every job', () => {
    const s = withBay();
    s.scores = [{ id: 'k1', fallen: 'Fixture Fallen', by: 'the Saltmen', kind: 'heist', level: 1, day: 0, settled: null, closed: false }];
    const hot = agent(s, 'lifter', { stealth: 250, piloting: 150 }, { name: 'Fixture Hot', wants: { score: 'k1', untilDay: 99 } });
    const cold = agent(s, 'spy', { tech: 250, piloting: 150 }, { name: 'Fixture Cold', wants: { score: 'k1', untilDay: 99 }, losses: R.PAYBACK.hardenLosses });
    expect([hardened(hot), hardened(cold), hardened({ record: { missions: R.PAYBACK.hardenMissions } })]).toEqual([false, true, true]);
    const x = ship(s, 'adder');
    board(s, 'heist', 'low', 1);
    const m = sendHome(s, { assignments: [{ agentId: hot.id, shipId: x.id }, { agentId: cold.id, shipId: x.id }], riskiest: hot.id });
    // the same job, the same dice: the only difference between them is the one who is not careful about it
    expect(m.result.heat[hot.id] - m.result.heat[cold.id]).toBe(R.PAYBACK.heat);
  });

  it('left alone, a score cools: each agent lets it go when their time is up, and a score nobody wants is closed, unsettled', () => {
    const { s, close, score } = aDeath();
    for (let i = 0; i < R.PAYBACK.days - 1; i++) go(s, { type: 'tick' });
    expect(close.wants).toBeDefined();
    go(s, { type: 'tick' });
    expect(close.wants).toBeUndefined();
    expect(close.story.at(-1).text).toBe(`Let the score with ${score.by} go.`);
    expect(score.closed).toBe(true);
    expect(s.wall.at(-1).memorial.closed).toBe(true);
    expect(openScores(s)).toEqual([]);
    expect(s.feed.at(-1).text).toBe(`Nobody is set on ${score.by} any more. The score for Fixture Fallen goes unsettled.`);
  });

  it('lying low halves the chance of a death as well as the rest of the harm, as the choice says', () => {
    const s = withBay();
    const a = agent(s, 'enforcer', { combat: 250, piloting: 150 });
    const x = ship(s, 'eagle');
    board(s, 'onfoot_massacre', 'high', 2);
    go(s, { type: 'sendTeam', assignments: [{ agentId: a.id, shipId: x.id }], riskiest: a.id });
    const m = s.missions[0];
    Object.assign(m, { phase: 'low', phaseEndsAt: s.clock.playSeconds, pending: null, track: { in: 'clean', job: 'won', out: 'low' } });
    m.mods.harm = R.EVENTS.lieLow.harm;
    go(s, mins(1));
    const death = s.log.filter((e) => e.what.endsWith(': a death')).at(-1);
    expect(death.chance).toBe(r3(R.HARM.death.high.won * R.EVENTS.lieLow.harm * steadyOf(m)));
    expect(R.EVENTS.lieLow.share).toBe(1);
  });

  it('carries an older death forward: a memorial from what the save still holds, and a score when it is recent, without touching the dice', () => {
    const s = withBay();
    const close = agent(s, 'saboteur', {}, { name: 'Fixture Close' });
    const far = agent(s, 'marksman', {}, { name: 'Fixture Far' });
    s.bonds = {
      [`${close.id}|a9999`]: { a: { id: close.id, name: 'Fixture Close' }, b: { id: 'a9999', name: 'Fixture Fallen' }, jobs: 8, won: 7, failed: 0, last: null },
      [`${far.id}|a9999`]: { a: { id: far.id, name: 'Fixture Far' }, b: { id: 'a9999', name: 'Fixture Fallen' }, jobs: 4, won: 4, failed: 0, last: null },
    };
    s.wall = [
      { kind: 'agent', name: 'Fixture Long Gone', detail: 'Marksman', day: 0, text: 'Killed on a heist job. 3 missions, 1 won.' },
      { kind: 'agent', name: 'Fixture Fallen', detail: 'Advocate', day: 0, text: 'Killed on a sabotage job. 10 missions, 9 won.' },
    ];
    s.missions = [{ id: 'm1', status: 'collected', level: 5, debrief: { day: 0, lines: [
      'The bribery or blackmail is done. Fixture Fallen took the hard part and it held.', 'Fixture Fallen is now Dealer in Politics.',
      'Fixture Fallen was glad of the company.', 'Fixture Fallen did not come back from the sabotage.',
    ] } }];
    delete s.scores;
    s.version = 9;
    const j = migrate(structuredClone(s));
    expect(j.version).toBe(R.SAVE_VERSION);
    expect(j.rng).toEqual(s.rng);
    const w = j.wall[1];
    expect(w.memorial).toMatchObject({
      spec: 'advocate', missions: 10, won: 9, words: { by: 'Fixture Close' }, how: 'Killed on a sabotage mission.',
      moments: [{ day: 0, text: 'Fixture Fallen is now Dealer in Politics.' }, { day: 0, text: 'The bribery or blackmail is done. Fixture Fallen took the hard part and it held.' }],
    });
    expect(w.memorial.words.text.toLowerCase()).toContain(w.memorial.killers.toLowerCase());
    expect(j.scores.find((x) => x.fallen === 'Fixture Fallen')).toMatchObject({ by: w.memorial.killers, level: 5, closed: false });
    const wanted = j.scores.find((x) => x.fallen === 'Fixture Fallen').id;
    expect(j.agents.find((a) => a.id === close.id).wants).toEqual({ score: wanted, untilDay: s.clock.day + R.PAYBACK.days + 2 });
    expect(j.agents.find((a) => a.id === far.id).wants).toEqual({ score: wanted, untilDay: s.clock.day + R.PAYBACK.days + 1 });
    // and on to 1.77.0: it leads the debrief it happened in, with what the debriefs said they could do, and the Journal names the crew
    expect(j.missions[0].debrief.lost).toMatchObject({ name: 'Fixture Fallen', killers: w.memorial.killers });
    expect(j.missions[0].debrief.lines).not.toContain('Fixture Fallen did not come back from the sabotage.');
    expect(w.memorial.skills).toEqual([{ id: 'politics', name: R.SKILLS.politics.name, rank: R.SKILLS.politics.ranks.indexOf('Dealer'), rankName: 'Dealer', peaked: false }]);
    expect(j.feed.some((f) => f.text.startsWith('Fixture Fallen did not come back.') && f.text.includes(w.memorial.words.text))).toBe(true);
    // carried forward twice, it is not remembered twice
    expect(migrate(structuredClone(j))).toEqual(j);
  });
});
