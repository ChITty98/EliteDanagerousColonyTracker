// 1.82.0 — each agent's own face: eight pictures for each specialization, none worn by two agents of a kind at once,
// the least worn first. Every name here is a fixture.
import { describe, it, expect } from 'vitest';
import { newRun, applyInput, view } from '../server/lepus/engine.js';
import { chooseFace, makeCandidate, wearFace } from '../server/lepus/people.js';
import { AGENT_SLOTS } from '../server/lepus/needs.js';
import { migrate } from '../server/lepus/migrate.js';
import * as R from '../server/lepus/rules.js';

const LEAD = 'Fixture Faction';
const PORT = 'Fixture Port';
const run = (seed = 7) => newRun({ seed, mode: 'sim', leadFaction: LEAD, station: PORT });
const go = (s, ...inputs) => {
  for (const i of inputs) { const e = applyInput(s, i); if (e) throw new Error(`${i.type}: ${e}`); }
  return s;
};
const dockLead = { type: 'dock', station: PORT, faction: LEAD, allied: true };
const withBay = (seed) => go(run(seed), { type: 'onfoot', forLead: true, missionId: 'f1' }, { type: 'onfoot', side: 'rival', faction: 'Fixture Rival', missionId: 'f2' }, dockLead, { type: 'buyBay' });
/** The page's name hash, as AgentFace.tsx and the 1.82 migration have it. */
const hashOf = (name) => {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};

describe("each agent's own face (1.82.0)", () => {
  it('has eight pictures to choose from for every specialization', () => {
    expect(R.FACES.perSpec).toBe(8);
    expect(AGENT_SLOTS).toHaveLength(Object.keys(R.SPECS).length * 8);
    expect(AGENT_SLOTS).toContain('agent-spy-8');
    expect(AGENT_SLOTS).not.toContain('agent-spy-9');
  });

  it('gives a newcomer a face nobody of their kind on the books is wearing, the least worn first', () => {
    const s = run();
    s.agents = [];
    expect(chooseFace(s, 'spy')).toBe(1);
    s.agents.push({ spec: 'spy', face: 1 });
    wearFace(s, 'spy', 1);
    expect(chooseFace(s, 'spy')).toBe(2);
    s.agents.push({ spec: 'marksman', face: 2 });   // another kind's faces are theirs alone
    expect(chooseFace(s, 'spy')).toBe(2);
    s.agents.push({ spec: 'spy', face: 2 });
    wearFace(s, 'spy', 2);
    s.agents = s.agents.filter((a) => a.face !== 1); // the first spy has gone: their face is free, but worn once already
    expect(chooseFace(s, 'spy')).toBe(3);
    s.candidate = { spec: 'spy', face: 3 };           // nor the face of someone waiting on an answer
    expect(chooseFace(s, 'spy')).toBe(4);
  });

  it('shares the least worn face only when more of a kind are on the books than there are pictures', () => {
    const s = run();
    s.agents = Array.from({ length: 8 }, (_, i) => ({ spec: 'spy', face: i + 1 }));
    for (let f = 1; f <= 8; f++) wearFace(s, 'spy', f);
    wearFace(s, 'spy', 1);
    expect(chooseFace(s, 'spy')).toBe(2);
  });

  it('a candidate comes with their face, keeps it when taken on, and it is counted as worn', () => {
    const s = withBay(3);
    s.coins = 20;
    s.candidate = makeCandidate(s);
    const { spec, face } = s.candidate;
    expect(face).toBeGreaterThanOrEqual(1);
    expect(view(s).candidate).toMatchObject({ spec, face });
    go(s, { type: 'acceptRecruit' });
    const agent = s.agents[s.agents.length - 1];
    expect(agent).toMatchObject({ spec, face });
    expect(s.faces[spec][face - 1]).toBe(1);
    expect(view(s).agents.find((a) => a.id === agent.id).face).toBe(face);
    s.candidate = makeCandidate(s);
    if (s.candidate.spec === spec) expect(s.candidate.face).not.toBe(face);
  });
});

describe('carrying a 1.81 save forward', () => {
  it('keeps the face each agent had where nobody of their kind has it, gives the rest a free one, and counts them', () => {
    const names = Array.from({ length: 60 }, (_, i) => `Fixture Agent ${i}`);
    const bucket = (n) => ((hashOf(n) >>> 12) % 4) + 1;
    const [first, second] = names.filter((n) => bucket(n) === bucket(names[0])).slice(0, 2);
    const s = run();
    s.agents = [
      { id: 'a1', name: first, spec: 'spy', joinedAt: 10 },
      { id: 'a2', name: second, spec: 'spy', joinedAt: 20 },   // the same picture by name as the first: it takes another
      { id: 'a3', name: second, spec: 'marksman', joinedAt: 30 },
    ];
    const old = JSON.parse(JSON.stringify(s));
    old.version = 15;
    delete old.faces;
    old.candidate = { name: 'Fixture Candidate', spec: 'spy' };
    const j = migrate(old);
    expect(j.version).toBe(19);
    const [a1, a2, a3] = j.agents;
    expect(a1.face).toBe(bucket(first));
    expect(a2.face).not.toBe(a1.face);
    expect(a3.face).toBe(bucket(second));
    expect(j.faces.spy.reduce((x, y) => x + y, 0)).toBe(2);
    expect([a1.face, a2.face]).not.toContain(j.candidate.face);
  });
});
