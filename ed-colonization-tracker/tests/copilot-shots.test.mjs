// The co-pilot reading F10 screenshots (1.62.0): every shot is described; a station screen's representative
// is kept only when the screen names the station you are docked at. Since 1.62.3 every line it writes is
// SPOKEN (the commander's rule: a paid line is never thrown away) — the rules live in the prompt, and the only
// post-processing fixes text: the commander's name, a carrier callsign, a ship called "she", stray markdown.
// A fake API client stands in for the network; temp files stand in for the key and ledger.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readScreenshot, readTerminalShot, shotReadFor, terminalReadingOn, footSettlementOf, noteShotTaken, polishShotLine, acceptStation, acceptTerminal, buildShotContext, scrubDescription, isDepositShot, _resetShots, SHOT_SCHEMA, TERMINAL_SCHEMA, SHOT_KINDS } from '../server/ai/copilotShots.js';
import { initCopilotApi } from '../server/ai/copilotApi.js';
import { buildStationDossier } from '../server/ai/copilotDossier.js';

const SYS = 'Col 173 Sector AX-J d9-52';
const MID = 4365774083;
const iso = () => new Date().toISOString();
const settings = { copilotEnabled: true, copilotBackend: 'api', copilotApiModel: 'claude-opus-5-5', copilotApiCapUsd: 100, copilotPersonality: 'tars', commanderName: 'VexMoor' };
const state = (rep) => ({
  settings,
  currentDock: { marketId: MID, stationName: "Thagard's Progress", systemName: SYS },
  currentShip: { type: 'type8' },
  knownStations: { [String(MID)]: { marketId: MID, stationName: "Thagard's Progress", systemName: SYS, stationType: 'Outpost', ...(rep ? { representative: rep } : {}) } },
});
const stationRead = {
  kind: 'station_screen', description: 'The station services screen for Thagard\'s Progress.', tags: ['home'], mood: 'calm',
  line: 'Vice President Virgil Hall is apologising for the war again. I find that oddly comforting.',
  station: { stationName: "THAGARD'S PROGRESS", representativeTitle: 'Vice President', representativeName: 'Virgil Hall', greeting: "Welcome to Thagard's Progress, Commander. I'm sorry for the danger in getting here. I hope it wasn't too much trouble.", factionName: 'Order of Copernicus', factionState: 'War', influencePct: 12.8, operationalStatus: 'Normal', architectIsCommander: true },
};
const img = { mediaType: 'image/jpeg', data: Buffer.from('fake').toString('base64') };
const OWN = { callsign: 'K8R-M2X', name: 'OLD TIN-CAN' };

describe('screenshot reading', () => {
  let dir; let calls; let reply; let said;
  beforeEach(() => {
    _resetShots();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-shots-'));
    fs.writeFileSync(path.join(dir, 'anthropic-key.txt'), 'sk-ant-test-0000000000');
    calls = []; said = [];
    reply = stationRead;
    initCopilotApi({
      keyFile: path.join(dir, 'anthropic-key.txt'), spendFile: path.join(dir, 'copilot-spend.json'),
      clientFactory: () => ({ messages: { create: async (params) => { calls.push(params); return { content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 2000, output_tokens: 120 }, stop_reason: 'end_turn' }; } } }),
    });
  });
  const deps = () => ({ broadcastEvent: (e) => said.push(e), captureLine: () => 'cap-1', canSpeak: () => true, noteLine: () => {} });

  it('reads a station screen: keeps the representative and greets them by name when new', async () => {
    const seq = noteShotTaken();
    const r = await readScreenshot({ ev: { timestamp: iso(), System: SYS, Body: "Thagard's Progress" }, image: img, state: state(null), settings, seq, deps: deps() });
    expect(calls[0].messages[0].content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg' } });
    expect(calls[0].output_config.format.schema).toBe(SHOT_SCHEMA);
    expect(r.station).toMatchObject({ title: 'Vice President', name: 'Virgil Hall', faction: 'Order of Copernicus', factionState: 'War', influencePct: 12.8, architectIsYou: true });
    expect(r.stationIsNew).toBe(true);
    expect(r.tags).toEqual([]); // Sights tags are for places, not menus (a real read tagged this screen "home")
    expect(r.line).toMatch(/Virgil Hall/);
    expect(said[0]).toMatchObject({ type: 'copilot_line', beat: 'screenshot' });
  });

  it('a known representative is told to the model — and whatever it says back is spoken', async () => {
    const known = { title: 'Vice President', name: 'Virgil Hall', seenAt: iso() };
    reply = { ...stationRead, line: 'Pad five again. The refinery board has not changed, and neither has my opinion of it.' };
    const r = await readScreenshot({ ev: { timestamp: iso(), System: SYS }, image: img, state: state(known), settings, seq: noteShotTaken(), deps: deps() });
    expect(calls[0].messages[0].content.find((b) => b.type === 'text').text).toMatch(/already know this station's representative, Vice President Virgil Hall/);
    expect(r.station.name).toBe('Virgil Hall');
    expect(r.stationIsNew).toBe(false);
    expect(r.line).toMatch(/^Pad five again/);
    expect(r.silent).toBeNull();
    expect(said).toHaveLength(1);
  });

  it('every shot of a burst speaks — a paid line is never thrown away', async () => {
    reply = { kind: 'vista', description: 'A ringed gas giant over a pale horizon.', tags: ['rings', 'sky', 'bogus'], line: 'Now that is a sky worth stopping for.', mood: 'awe', station: null };
    const first = noteShotTaken();
    noteShotTaken(); // a second F10 before the first was read
    const r = await readScreenshot({ ev: { timestamp: new Date(Date.now() - 10 * 60e3).toISOString(), System: SYS }, image: img, state: state(null), settings, seq: first, deps: deps() });
    expect(r.description).toMatch(/ringed gas giant/);
    expect(r.tags).toEqual(['rings', 'sky']); // only Sights tags
    expect(r.line).toBe('Now that is a sky worth stopping for.');
    expect(said).toHaveLength(1);
  });

  it('the lines the 1.62.1–1.62.2 checks threw away are spoken as written', async () => {
    // Screenshot_0045 (dropped: "numbers not backed: 9.85, 90") and Screenshot_0048 (dropped: "too long (50 words)").
    const carrier = "9.85 kilometres to the Old Tin-Can, and from here the whole carrier fits under one targeting reticle. Lovely framing. Humour's at 90, so I'm legally obliged to call it the world's largest hood ornament.";
    reply = { kind: 'vista', description: 'Cockpit view of a fleet carrier, the Old Tin-Can KBR-M2X, targeted about 9.85 km ahead against a starfield.', tags: ['sky'], line: carrier, mood: 'calm', station: null };
    const r = await readScreenshot({ ev: { timestamp: iso(), System: SYS, Body: `${SYS} 1 a` }, image: img, state: state(null), settings: { ...settings, copilotTarsHumor: 90 }, seq: noteShotTaken(), deps: deps() });
    expect(r.line).toBe(carrier);
    expect(r.fixes).toEqual([]);
    expect(r.description).not.toMatch(/KBR-M2X/); // a misread callsign is never stored
    const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ') + ', 215 m/s at twenty-seven degrees, 5.30 Ls out.';
    reply = { kind: 'vista', description: 'A magenta gas giant behind brown rings.', tags: ['rings'], line: long, mood: 'awe', station: null };
    const r2 = await readScreenshot({ ev: { timestamp: iso(), System: SYS }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: deps() });
    expect(r2.line).toBe(long);
    expect(said).toHaveLength(2);
  });

  it('keeps the reason when there is no line, and the fixes when there were any', async () => {
    reply = { kind: 'vista', description: 'A pale ridge under a black sky.', tags: ['terrain'], line: '', mood: 'calm', station: null };
    const quiet = await readScreenshot({ ev: { timestamp: iso(), System: SYS }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: deps() });
    expect(quiet.silent).toBe('the model gave no line');
    expect(said).toHaveLength(0);
    reply = { kind: 'vista', description: 'A pale ridge under a black sky.', tags: ['terrain'], line: 'Nice ridge, CMDR VexMoor — *very* nice.', mood: 'calm', station: null };
    const fixed = await readScreenshot({ ev: { timestamp: iso(), System: SYS }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: deps() });
    expect(fixed.line).toBe('Nice ridge, Commander — very nice.');
    expect(fixed.fixes).toEqual(['markdown stripped', 'commander name → Commander', 'CMDR → Commander']);
    expect(said).toHaveLength(1);
  });

  it('holds only while fighting or out of the game', async () => {
    reply = { kind: 'vista', description: 'Rings.', tags: ['rings'], line: 'That ring is doing all the work in this shot.', mood: 'awe', station: null };
    const r = await readScreenshot({ ev: { timestamp: iso(), System: SYS }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: { ...deps(), canSpeak: () => false } });
    expect(r.line).toBeNull();
    expect(r.silent).toBe('out of the game or in combat');
    expect(said).toHaveLength(0);
  });

  it('fixes text instead of dropping the line: name, CMDR, callsign, markdown, a ship called she', () => {
    expect(polishShotLine('Nice shot, VexMoor.', { commanderName: 'VexMoor' })).toEqual({ line: 'Nice shot, Commander.', fixes: ['commander name → Commander'] });
    expect(polishShotLine('Nice shot, CMDR.', {})).toEqual({ line: 'Nice shot, Commander.', fixes: ['CMDR → Commander'] });
    expect(polishShotLine('Nice shot, CMDR VexMoor.', { commanderName: 'VexMoor' }).line).toBe('Nice shot, Commander.');
    expect(polishShotLine('KBR-M2X dead ahead, all lit up.', { carrier: OWN })).toEqual({ line: 'OLD TIN-CAN dead ahead, all lit up.', fixes: ['callsign → OLD TIN-CAN'] }); // a misread of our own callsign
    expect(polishShotLine('Someone parked XYZ-9AB in the lane.', { carrier: OWN }).line).toBe('Someone parked in the lane.'); // not ours: removed
    expect(polishShotLine('The OLD TIN-CAN dead ahead, all lit up.', { carrier: OWN })).toEqual({ line: 'The OLD TIN-CAN dead ahead, all lit up.', fixes: [] });
    expect(polishShotLine('She handles the glide beautifully, and her nose is dead on the pad.', { kind: 'vista' })).toEqual({ line: 'It handles the glide beautifully, and its nose is dead on the pad.', fixes: ['ship pronoun → it'] });
    expect(polishShotLine('She says welcome, and I believe her.', { kind: 'station_screen' }).fixes).toEqual([]); // the representative, not the ship
    expect(polishShotLine('Coming in at 215 m/s, nose down twenty-seven degrees.', {})).toEqual({ line: 'Coming in at 215 m/s, nose down twenty-seven degrees.', fixes: [] });
  });

  it('names the commander\'s carrier for the model, never its callsign', () => {
    const st = { ...state(null), settings: { myFleetCarrier: 'K8R-M2X' }, fleetCarrierSpaceUsage: { 'K8R-M2X': { name: 'OLD TIN-CAN' } } };
    const c = buildShotContext({ System: SYS }, st);
    const carrierLine = c.lines.find((l) => /fleet carrier/.test(l));
    expect(carrierLine).toMatch(/the OLD TIN-CAN/);
    expect(carrierLine).toMatch(/never write its callsign/);
    expect(c.lines.join(' ')).not.toMatch(/K8R-M2X/);
    expect(c.carrier).toEqual(OWN);
  });

  it('never keeps a commander name or credits in the stored description', () => {
    expect(scrubDescription('Connected as CMDR Somebody. A ringed gas giant fills the sky.', '')).toBe('A ringed gas giant fills the sky.');
    expect(scrubDescription('Somebody stands by the SRV. Pale dunes run to the horizon.', 'Somebody')).toBe('Pale dunes run to the horizon.');
    expect(scrubDescription('The panel shows 4,120,000,000 credits. The pad is lit.', '')).toBe('The pad is lit.');
  });

  it('skips a shot only when it is taken on the ground while surface mining — never by file name', () => {
    // Docked at a surface outpost (Thagard's, 2 Nov): coordinates but no altitude — read it.
    expect(isDepositShot({ Latitude: -67.954918, Longitude: -121.677734, Heading: 0 }, false)).toBe(false);
    expect(isDepositShot({ Latitude: -67.954918, Longitude: -121.677734, Heading: 0 }, true)).toBe(false);
    // In the SRV at a deposit while mining (1 b, 3 Sep): the HUD panel is the record — skip it.
    expect(isDepositShot({ Latitude: -36.197327, Longitude: 143.228989, Altitude: 0.30349 }, true)).toBe(true);
    // The same spot when not mining is a ground-level vista — read it.
    expect(isDepositShot({ Latitude: -36.197327, Longitude: 143.228989, Altitude: 0.30349 }, false)).toBe(false);
    // A flyover (1,691 m) and a shot in space are never deposit records.
    expect(isDepositShot({ Latitude: -36.2, Longitude: 143.2, Altitude: 1691 }, true)).toBe(false);
    expect(isDepositShot({}, true)).toBe(false);
  });

  it('keeps a representative only when the screen names the station you are docked at', () => {
    const dock = { marketId: 1, stationName: 'Planetary Construction Site: Forward Vista' };
    expect(acceptStation({ ...stationRead.station, stationName: 'FORWARD VISTA' }, dock, { timestamp: iso() })).toMatchObject({ name: 'Virgil Hall' });
    expect(acceptStation({ ...stationRead.station, stationName: 'SOMEWHERE ELSE' }, dock, { timestamp: iso() })).toBeNull();
    expect(acceptStation(stationRead.station, null, {})).toBeNull();
  });

  it('does nothing when the API is not in use', async () => {
    const r = await readScreenshot({ ev: { timestamp: iso() }, image: img, state: state(null), settings: { ...settings, copilotBackend: 'cli' }, seq: noteShotTaken(), deps: deps() });
    expect(r).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('the context comes from the journal, never from the picture', () => {
    const c = buildShotContext({ System: SYS, Body: "Thagard's Progress" }, state(null));
    expect(c.lines).toContain(`System: ${SYS}`);
    expect(c.lines).toContain("Docked at: Thagard's Progress");
    expect(c.lines.some((l) => /Type-8/.test(l))).toBe(true);
  });

  it('the representative joins the station fact sheet', () => {
    const st = state({ title: 'Vice President', name: 'Virgil Hall', greeting: 'Welcome.', seenAt: iso() });
    const d = buildStationDossier({ ev: { event: 'DockingGranted', StationName: "Thagard's Progress", StationType: 'Outpost', MarketID: MID, timestamp: iso() }, state: st, persona: 'tars', memory: {}, nearby: null });
    expect(d.facts.find((f) => f.id === 'people.rep').text).toMatch(/Vice President Virgil Hall is the station's representative/);
  });

  // ----- a settlement terminal's Facilities screen (1.91.0) -----
  const terminalRead = {
    kind: 'terminal_screen', description: 'A settlement terminal listing the lockers of the Processing room.', tags: [], mood: 'calm', line: '', station: null,
    terminal: { settlement: 'FIXTURE FORGE', building: 'INDUSTRIAL PRODUCTION', room: 'PROCESSING', lockers: [
      { name: 'INDUSTRIAL LOCKER 3', code: '5402' }, { name: 'INDUSTRIAL LOCKER 4', code: '3109' }, { name: 'INDUSTRIAL LOCKER 7', code: '' },
    ] },
  };

  // Fields of more than one type (anyOf or a type array) and optional fields, counted over a whole schema.
  const countSchema = (schema) => {
    let unions = 0; let optional = 0;
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node.anyOf) || Array.isArray(node.type)) unions += 1;
      if (node.properties) optional += Object.keys(node.properties).filter((k) => !(node.required || []).includes(k)).length;
      for (const v of Object.values(node.properties || {})) walk(v);
      for (const v of node.anyOf || []) walk(v);
      if (node.items) walk(node.items);
    };
    walk(schema);
    return { unions, optional };
  };

  it('the request stays inside the API\'s limits on a schema: 16 fields of more than one type, 24 optional ones', () => {
    // From the structured outputs page: "Parameters with union types | 16 | Total parameters that use anyOf or type
    // arrays", and "Optional parameters | 24". One schema over either and EVERY screenshot read is refused.
    const { unions, optional } = countSchema(SHOT_SCHEMA);
    expect(unions).toBe(11); // the station's ten, as before 1.91.0, and the terminal itself
    expect(unions).toBeLessThanOrEqual(16);
    expect(optional).toBe(0);
    // what is said first is written first: the kind leads, the terminal comes last
    expect(Object.keys(SHOT_SCHEMA.properties)).toEqual(['kind', 'description', 'tags', 'line', 'mood', 'station', 'terminal']);
  });

  it('the reader is asked for a terminal, and told where the commander is on foot', async () => {
    expect(SHOT_KINDS).toContain('terminal_screen');
    expect(SHOT_SCHEMA.required).toContain('terminal');
    reply = terminalRead;
    await readScreenshot({ ev: { timestamp: iso(), System: SYS }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: { ...deps(), footPlace: () => ({ place: 'Fixture Forge', system: SYS, body: 'Fixture System 2 f' }) } });
    expect(calls[0].messages[0].content.find((b) => b.type === 'text').text).toMatch(/On foot at: Fixture Forge/);
  });

  it('reads a terminal: the lockers and their key codes, filed under the app\'s own name for the place, and nothing said', async () => {
    reply = terminalRead;
    const at = iso();
    const r = await readScreenshot({ ev: { timestamp: at, System: SYS }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: { ...deps(), footPlace: () => ({ place: 'Fixture Forge', system: 'Fixture System', body: 'Fixture System 2 f' }) } });
    expect(r.kind).toBe('terminal_screen');
    expect(r.terminal).toEqual({
      settlement: 'Fixture Forge', building: 'INDUSTRIAL PRODUCTION', room: 'PROCESSING', system: 'Fixture System', body: 'Fixture System 2 f', seenAt: at,
      lockers: [{ name: 'INDUSTRIAL LOCKER 3', code: '5402' }, { name: 'INDUSTRIAL LOCKER 4', code: '3109' }, { name: 'INDUSTRIAL LOCKER 7', code: null }],
    });
    expect(r.station).toBeNull();
    expect(r.line).toBeNull();
    expect(said).toEqual([]); // an empty line is not spoken
  });

  // 1.93.1 — "the copilot is yelling at me for getting the locker pics": four of the first six real terminal shots got
  // a line about stopping mid-raid. The rule lives in the prompt, since a paid line is never thrown away.
  it('the reader is told what a terminal shot is for: a confirmation or nothing, never a complaint, and a cut-off row is left out', async () => {
    reply = { ...terminalRead, line: 'Processing: two key codes kept.' };
    const r = await readScreenshot({ ev: { timestamp: iso(), System: SYS }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: { ...deps(), footPlace: () => ({ place: 'Fixture Forge', system: 'Fixture System', body: 'Fixture System 2 f' }) } });
    const system = calls[0].system[0].text;
    expect(system).toMatch(/A terminal_screen is the commander handing you a room's lockers and key codes to keep/);
    expect(system).toMatch(/only confirms what you read: the room, and how many key codes/);
    expect(system).toMatch(/Never complain about, tease or hurry the commander for taking it/);
    expect(system).toMatch(/say nothing of anything else on the shot \(a mission count, the helmet display\)/);
    expect(system).toMatch(/Never say a key code aloud/);
    expect(system).toMatch(/a row cut off at its top or bottom edge, whose name is not printed in full, is left out/);
    expect(system).not.toMatch(/or a terminal_screen unless something on it is genuinely worth a remark/);
    // A confirmation it does write is spoken as written.
    expect(r.line).toBe('Processing: two key codes kept.');
    expect(said).toHaveLength(1);
  });

  it('with nobody on foot by the journal, the settlement is the one printed on the screen and the system the shot\'s own', async () => {
    reply = terminalRead;
    const r = await readScreenshot({ ev: { timestamp: iso(), System: SYS, Body: 'Fixture Body' }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: deps() });
    expect(r.terminal).toMatchObject({ settlement: 'FIXTURE FORGE', system: SYS, body: 'Fixture Body' });
  });

  it('a vista or a station screen carries no terminal, whatever the reader put there', async () => {
    reply = { ...stationRead, terminal: terminalRead.terminal };
    const r = await readScreenshot({ ev: { timestamp: iso(), System: SYS }, image: img, state: state(null), settings, seq: noteShotTaken(), deps: deps() });
    expect(r.terminal).toBeNull();
  });

  it('a key code is three to six digits or it is nothing; a locker with no name, or named twice, is left out', () => {
    const got = acceptTerminal({ settlement: ' Fixture   Forge ', building: null, room: 'Foyer', lockers: [
      { name: 'LOCKER 1', code: ' 54 02 ' }, { name: 'LOCKER 2', code: '54O2' }, { name: 'LOCKER 3', code: '12' }, { name: 'LOCKER 4', code: '1234567' },
      { name: 'LOCKER 5', code: 4410 }, { name: '', code: '9999' }, { name: 'locker 1', code: '0000' }, null,
    ] });
    expect(got).toEqual({ settlement: 'Fixture Forge', building: null, room: 'Foyer', lockers: [
      { name: 'LOCKER 1', code: '5402' }, { name: 'LOCKER 2', code: null }, { name: 'LOCKER 3', code: null }, { name: 'LOCKER 4', code: null }, { name: 'LOCKER 5', code: '4410' },
    ] });
    expect(acceptTerminal({ settlement: 'X', building: null, room: null, lockers: [] })).toBeNull();        // no lockers read
    expect(acceptTerminal({ settlement: null, building: null, room: null, lockers: [{ name: 'L', code: '123' }] })).toBeNull(); // nowhere to file it
    expect(acceptTerminal({ settlement: null, building: null, room: null, lockers: [{ name: 'L', code: '123' }] }, { place: 'Fixture Forge' }).settlement).toBe('Fixture Forge');
    expect(acceptTerminal(null)).toBeNull();
  });

  // ----- a terminal read on its own, with the co-pilot off (1.92.0) -----
  const off = { ...settings, copilotEnabled: false };
  const FOOT = { place: 'Fixture Forge', system: 'Fixture System', body: 'Fixture System 2 f' };
  const terminalAlone = { isTerminal: true, ...terminalRead.terminal };
  const shot = () => ({ timestamp: iso(), System: SYS });

  it('which read a shot gets: the co-pilot\'s when it reads shots, the terminal one on foot at a settlement when it does not, never both', () => {
    expect(shotReadFor(settings, { foot: FOOT })).toBe('full');
    expect(shotReadFor(settings, { foot: null })).toBe('full');
    expect(shotReadFor(off, { foot: FOOT })).toBe('terminal');
    expect(shotReadFor({ ...settings, copilotScreenshots: false }, { foot: FOOT })).toBe('terminal'); // the co-pilot on, its reading of shots off
    expect(shotReadFor(off, { foot: null })).toBeNull();                                // not on foot at a settlement
    expect(shotReadFor(off, { foot: FOOT, inSrv: true })).toBeNull();                   // in the SRV
    expect(shotReadFor({ ...off, terminalShots: false }, { foot: FOOT })).toBeNull();   // its own switch off
    expect(shotReadFor({ ...off, copilotBackend: 'cli' }, { foot: FOOT })).toBeNull();  // the API not picked: nothing is ever spent
    expect(shotReadFor(off)).toBeNull();
    expect(terminalReadingOn(off)).toBe(true);
    expect(terminalReadingOn({ ...off, copilotApiCapUsd: 0 })).toBe(false);             // the cap reached
  });

  it('on foot at a settlement: out of the ship at a place with a faction of its own, or on its own pad; nowhere else', () => {
    const now = { kind: 'landed', place: 'Fixture Forge', faction: 'Fixture Faction', onPad: false, system: 'Fixture System', body: 'Fixture System 2 f' };
    expect(footSettlementOf(now)).toEqual(FOOT);
    expect(footSettlementOf({ ...now, faction: null, onPad: true })).toEqual(FOOT);
    expect(footSettlementOf({ ...now, faction: null })).toBeNull();                      // a landing in the open, near something named
    expect(footSettlementOf({ ...now, place: null })).toBeNull();
    expect(footSettlementOf({ ...now, kind: 'docked', place: 'Fixture Port' })).toBeNull(); // a port's concourse
    expect(footSettlementOf(null)).toBeNull();
  });

  it('reads a terminal on its own with the co-pilot off: a short request with no persona in it, filed under the app\'s name for the place, nothing said', async () => {
    reply = terminalAlone;
    const ev = shot();
    const r = await readTerminalShot({ ev, image: img, settings: off, foot: FOOT });
    expect(r.isTerminal).toBe(true);
    expect(r.terminal).toEqual({
      settlement: 'Fixture Forge', building: 'INDUSTRIAL PRODUCTION', room: 'PROCESSING', system: 'Fixture System', body: 'Fixture System 2 f', seenAt: ev.timestamp,
      lockers: [{ name: 'INDUSTRIAL LOCKER 3', code: '5402' }, { name: 'INDUSTRIAL LOCKER 4', code: '3109' }, { name: 'INDUSTRIAL LOCKER 7', code: null }],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].output_config.format.schema).toBe(TERMINAL_SCHEMA);
    expect(calls[0].messages[0].content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg' } });
    expect(calls[0].messages[0].content.find((b) => b.type === 'text').text).toMatch(/On foot at: Fixture Forge/);
    const system = calls[0].system[0].text;
    expect(system).toMatch(/KEYCODE/);
    expect(system).toMatch(/Never guess a digit/);
    expect(system).toMatch(/a row cut off at its top or bottom edge, whose name is not printed in full, is left out/); // 1.93.1
    expect(system).not.toMatch(/TARS|co-pilot|in character/i); // no persona and no line to write
    expect(system.length).toBeLessThan(1600);
    expect(said).toEqual([]);
    // counted on its own line of the tally
    const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'copilot-spend.json'), 'utf8'));
    expect(Object.keys(Object.values(ledger.months)[0].byPurpose)).toEqual(['terminal']);
    expect(ledger.last.purpose).toBe('terminal');
    // the co-pilot's own read of a shot stays off
    expect(await readScreenshot({ ev: shot(), image: img, state: state(null), settings: off, seq: noteShotTaken(), deps: deps() })).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('a shot that is not a terminal keeps nothing, whatever else is in the answer', async () => {
    reply = { isTerminal: false, settlement: '', building: '', room: '', lockers: [] };
    expect(await readTerminalShot({ ev: shot(), image: img, settings: off, foot: FOOT })).toMatchObject({ isTerminal: false, terminal: null });
    reply = { ...terminalAlone, isTerminal: false };
    expect(await readTerminalShot({ ev: shot(), image: img, settings: off, foot: FOOT })).toMatchObject({ isTerminal: false, terminal: null });
    reply = { isTerminal: true, settlement: 'FIXTURE FORGE', building: '', room: '', lockers: [] }; // a terminal with no locker read
    expect(await readTerminalShot({ ev: shot(), image: img, settings: off, foot: FOOT })).toMatchObject({ isTerminal: true, terminal: null });
    expect(calls).toHaveLength(3);
  });

  it('nothing is asked with its switch off, away from a settlement, with no picture, or with the API not picked', async () => {
    reply = terminalAlone;
    expect(await readTerminalShot({ ev: shot(), image: img, settings: { ...off, terminalShots: false }, foot: FOOT })).toBeNull();
    expect(await readTerminalShot({ ev: shot(), image: img, settings: off, foot: null })).toBeNull();
    expect(await readTerminalShot({ ev: shot(), image: null, settings: off, foot: FOOT })).toBeNull();
    expect(await readTerminalShot({ ev: shot(), image: img, settings: { ...off, copilotBackend: 'cli' }, foot: FOOT })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('the terminal request has no field of more than one type and none optional', () => {
    expect(countSchema(TERMINAL_SCHEMA)).toEqual({ unions: 0, optional: 0 });
    expect(Object.keys(TERMINAL_SCHEMA.properties)).toEqual(['isTerminal', 'settlement', 'building', 'room', 'lockers']);
  });
});
