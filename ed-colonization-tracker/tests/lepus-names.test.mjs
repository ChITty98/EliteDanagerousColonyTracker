// 1.84.0 — agents' names. A hundred first names and a hundred surnames (there were 28 of each), and a name drawn a
// part at a time: never a first name or a surname that someone on the books is wearing, and of the rest the least
// drawn so far in the run. So neither comes round twice until all hundred have been used. Every agent put on the
// books here is built from the lists themselves or is a fixture.
import { describe, it, expect } from 'vitest';
import { newRun, applyInput } from '../server/lepus/engine.js';
import { agentName } from '../server/lepus/core.js';
import { makeCandidate } from '../server/lepus/people.js';
import { fastForward } from '../server/lepus/autoplay.js';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const FIRST = R.FIRST_NAMES;
const LAST = R.LAST_NAMES;
const firstOf = (name) => name.split(' ')[0];
const lastOf = (name) => name.split(' ')[1];
const draw = (s, n) => Array.from({ length: n }, () => agentName(s));
/** Someone on the books by name only: all the name rule looks at. */
const named = (i) => ({ id: `a${i}`, name: `${FIRST[i]} ${LAST[i]}` });

describe('the lists of names', () => {
  it('hold a hundred first names and a hundred surnames, each one word in plain letters, none twice', () => {
    for (const list of [FIRST, LAST]) {
      expect(list.length).toBe(100);
      expect(new Set(list).size).toBe(100);
      for (const n of list) expect(n).toMatch(/^[A-Z][a-z]+$/);
    }
  });
  it('start with the 28 of each that were there before, in their old order', () => {
    expect(FIRST.slice(0, 28)).toEqual(['Ada', 'Bram', 'Calla', 'Dev', 'Esme', 'Finn', 'Greta', 'Hale', 'Ines', 'Jory', 'Kasia', 'Lev', 'Mara', 'Nico', 'Oona', 'Pax', 'Quill', 'Rhea', 'Soren', 'Tamsin', 'Uli', 'Vera', 'Wim', 'Xan', 'Yara', 'Zeno', 'Idris', 'Lior']);
    expect(LAST.slice(0, 28)).toEqual(['Achterberg', 'Bexley', 'Corran', 'Dray', 'Eklund', 'Farrow', 'Galt', 'Hesk', 'Imre', 'Jarrah', 'Kell', 'Lazar', 'Marrin', 'Novak', 'Okoro', 'Pryce', 'Quist', 'Rourke', 'Sable', 'Tolliver', 'Underhay', 'Voss', 'Wray', 'Yarrow', 'Zell', 'Brandt', 'Castellan', 'Devane']);
  });
});

describe('a name for someone new', () => {
  it('a hundred names drawn in one run repeat no first name and no surname', () => {
    for (const seed of [1, 7, 42, 2026]) {
      const names = draw(run(seed), 100);
      expect(new Set(names.map(firstOf)).size).toBe(100);
      expect(new Set(names.map(lastOf)).size).toBe(100);
      for (const n of names) expect(n.split(' ').length).toBe(2);
    }
  });

  it('the second hundred goes through both lists once more before anything comes round a third time', () => {
    const names = draw(run(11), 200);
    const second = names.slice(100);
    expect(new Set(second.map(firstOf)).size).toBe(100);
    expect(new Set(second.map(lastOf)).size).toBe(100);
  });

  it('takes two draws of the dice, whatever has gone before, and is logged and kept', () => {
    const s = run(3);
    s.agents = [named(0), named(1)];
    for (let i = 0; i < 230; i++) {
      const rolls = s.rng.rolls;
      const name = agentName(s);
      expect(s.rng.rolls).toBe(rolls + 2);
      expect(s.used.agentNames[s.used.agentNames.length - 1]).toBe(name);
      expect(s.log[s.log.length - 1]).toMatchObject({ what: 'candidate: name', result: name });
    }
    expect(s.used.agentNames.length).toBe(230);
  });

  it('never draws a first name or a surname that someone on the books is wearing, even after the lists are spent', () => {
    const s = run(5);
    s.agents = [named(2), named(4), { ...named(9), reserve: true }];   // the one kept in reserve is on the books too
    s.candidate = { name: `${FIRST[12]} ${LAST[21]}` };                 // and so is a candidate who is waiting
    const wornFirst = new Set([FIRST[2], FIRST[4], FIRST[9], FIRST[12]]);
    const wornLast = new Set([LAST[2], LAST[4], LAST[9], LAST[21]]);
    const names = draw(s, 400);                                         // four times round what is left of the lists
    for (const n of names) {
      expect(wornFirst.has(firstOf(n)), n).toBe(false);
      expect(wornLast.has(lastOf(n)), n).toBe(false);
    }
    // what is left, 96 of each, is all used once before any of it is used again
    expect(new Set(names.slice(0, 96).map(firstOf)).size).toBe(96);
    expect(new Set(names.slice(0, 96).map(lastOf)).size).toBe(96);
    // once they have gone from the books, their names are the least drawn, and come up next
    s.agents = [];
    s.candidate = null;
    const next = draw(s, 4);
    expect(new Set(next.map(firstOf))).toEqual(wornFirst);
    expect(new Set(next.map(lastOf))).toEqual(wornLast);
  });

  it('a run that has already given names avoids their parts until the rest have been used', () => {
    const s = run(9);
    // ten names given before this rule, two of them sharing a surname, and one that had to be numbered
    s.used.agentNames = [...Array.from({ length: 8 }, (_, i) => `${FIRST[i]} ${LAST[i]}`), `${FIRST[8]} ${LAST[0]}`, `${FIRST[9]} ${LAST[1]} 10`];
    const usedFirst = new Set(FIRST.slice(0, 10));
    const usedLast = new Set(LAST.slice(0, 8));
    const names = draw(s, 90);
    for (const n of names) {
      expect(usedFirst.has(firstOf(n)), n).toBe(false);
      expect(usedLast.has(lastOf(n)), n).toBe(false);
    }
    expect(new Set(names.map(firstOf)).size).toBe(90);
    expect(new Set(names.map(lastOf)).size).toBe(90);
    // the two surnames left over come next; the first names have all been used once by now
    expect(new Set(draw(s, 2).map(lastOf)).size).toBe(2);
  });

  it('numbers a full name the run has given before', () => {
    const s = run(13);
    // every first name and surname but one of each has been given twice, and that pair once, together
    s.used.agentNames = [`${FIRST[0]} ${LAST[0]}`];
    for (let i = 1; i < 100; i++) s.used.agentNames.push(`${FIRST[i]} ${LAST[i]}`, `${FIRST[i]} ${LAST[i]} ${2 * i + 1}`);
    expect(s.used.agentNames.length).toBe(199);
    expect(agentName(s)).toBe(`${FIRST[0]} ${LAST[0]} 200`);
  });

  it('is what every candidate is named by', () => {
    const s = run(21);
    s.agents = [named(30), named(31), named(32)];
    const worn = new Set(s.agents.flatMap((a) => a.name.split(' ')));
    for (let i = 0; i < 60; i++) {
      const c = makeCandidate(s);
      expect(c.name).toBe(s.used.agentNames[s.used.agentNames.length - 1]);
      for (const part of c.name.split(' ')) expect(worn.has(part), c.name).toBe(false);
    }
  });
});

describe('over a run', () => {
  it('nobody on the books shares a first name or a surname with anyone else on them, and nothing is given twice in the first hundred names', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = run(seed);
      for (let dock = 1; dock <= 300; dock++) {
        // one haul loop at a time: an on-foot mission every 12 docks, the day turning every 8
        fastForward(s, { docks: 1, minutesPerLoop: 8, onFootEvery: dock % 12 === 0 ? 1 : 0, tickEvery: dock % 8 === 0 ? 1 : 0 });
        const books = [...s.agents, s.candidate].filter(Boolean).map((p) => p.name);
        expect(new Set(books.map(firstOf)).size, `seed ${seed}, dock ${dock}: ${books.join(', ')}`).toBe(books.length);
        expect(new Set(books.map(lastOf)).size, `seed ${seed}, dock ${dock}: ${books.join(', ')}`).toBe(books.length);
      }
      const given = s.used.agentNames.slice(0, 100);
      expect(given.length).toBeGreaterThan(10);
      expect(new Set(given.map(firstOf)).size).toBe(given.length);
      expect(new Set(given.map(lastOf)).size).toBe(given.length);
    }
  });

  it('a candidate met with a full roster is on the books while they wait, and the next one avoids them too', () => {
    const s = run(17);
    applyInput(s, { type: 'dock', station: PORT, faction: LEAD, allied: true });
    s.agents = [named(40), named(41), named(42)];
    s.candidate = makeCandidate(s);
    const waiting = s.candidate.name;
    const next = makeCandidate(s);
    expect(firstOf(next.name)).not.toBe(firstOf(waiting));
    expect(lastOf(next.name)).not.toBe(lastOf(waiting));
  });
});
