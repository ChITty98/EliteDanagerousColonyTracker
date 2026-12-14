// Key codes read off settlement terminals (1.91.0): the store beside the app, and the overlay lines. The reading
// itself (the screenshot reader) is tested in copilot-shots.test.mjs. Every name here is a fixture.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initTerminals, noteTerminal, terminalsAt, markLocker, clearLockerMarks, overlayLinesFor, overlayMessagesFor, shortLocker, TERMINALS_FILE, CODES_PLACE, SAME_TERMINAL_M } from '../server/journal/terminals.js';

const SYS = 'Fixture System';
const reading = (over = {}) => ({
  settlement: 'Fixture Forge', building: 'INDUSTRIAL PRODUCTION', room: 'PROCESSING', system: SYS, body: 'Fixture System 2 f', seenAt: '2026-12-01T06:14:00Z',
  lockers: [{ name: 'INDUSTRIAL LOCKER 3', code: '5402' }, { name: 'INDUSTRIAL LOCKER 4', code: '3109' }, { name: 'INDUSTRIAL LOCKER 7', code: null }],
  ...over,
});

describe('the terminal store', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminals-')); initTerminals(dir); });
  const onFile = () => JSON.parse(fs.readFileSync(path.join(dir, TERMINALS_FILE), 'utf8'));

  it('starts with nothing, and writes no file until something is read', () => {
    expect(initTerminals(dir)).toEqual({ settlements: 0, readable: true });
    expect(fs.existsSync(path.join(dir, TERMINALS_FILE))).toBe(false);
    expect(terminalsAt('Fixture Forge', SYS)).toBeNull();
  });

  it('keeps a room\'s lockers with their codes and when they were read', () => {
    const room = noteTerminal(reading());
    expect(room).toMatchObject({ settlement: 'Fixture Forge', room: 'PROCESSING', at: '2026-12-01T06:14:00Z' });
    expect(room.lockers).toEqual([
      { name: 'INDUSTRIAL LOCKER 3', code: '5402', at: '2026-12-01T06:14:00Z' },
      { name: 'INDUSTRIAL LOCKER 4', code: '3109', at: '2026-12-01T06:14:00Z' },
      { name: 'INDUSTRIAL LOCKER 7', code: null, at: null },
    ]);
    expect(Object.keys(onFile().settlements)).toHaveLength(1);
    // and it is there again after a restart
    expect(initTerminals(dir)).toEqual({ settlements: 1, readable: true });
    expect(terminalsAt('fixture forge', SYS).rooms[0].lockers[0]).toMatchObject({ name: 'INDUSTRIAL LOCKER 3', code: '5402' });
  });

  it('a later reading with no code printed keeps the code a locker had, with its own date', () => {
    noteTerminal(reading());
    const room = noteTerminal(reading({ seenAt: '2026-12-02T03:00:00Z', lockers: [{ name: 'Industrial Locker 3', code: null }, { name: 'INDUSTRIAL LOCKER 4', code: '7777' }, { name: 'INDUSTRIAL LOCKER 8', code: '1234' }] }));
    expect(room.at).toBe('2026-12-02T03:00:00Z');
    expect(room.lockers.find((l) => l.name === 'INDUSTRIAL LOCKER 3')).toEqual({ name: 'INDUSTRIAL LOCKER 3', code: '5402', at: '2026-12-01T06:14:00Z' });
    expect(room.lockers.find((l) => l.name === 'INDUSTRIAL LOCKER 4')).toEqual({ name: 'INDUSTRIAL LOCKER 4', code: '7777', at: '2026-12-02T03:00:00Z' });
    expect(room.lockers.map((l) => l.name)).toEqual(['INDUSTRIAL LOCKER 3', 'INDUSTRIAL LOCKER 4', 'INDUSTRIAL LOCKER 7', 'INDUSTRIAL LOCKER 8']);
  });

  it('keeps each room apart, the latest read first, and each settlement apart', () => {
    noteTerminal(reading());
    noteTerminal(reading({ room: 'FOYER', seenAt: '2026-12-01T06:20:00Z', lockers: [{ name: 'LOCKER 1', code: '0042' }] }));
    noteTerminal(reading({ settlement: 'Fixture Works', seenAt: '2026-12-01T07:00:00Z', lockers: [{ name: 'LOCKER 9', code: '9999' }] }));
    const forge = terminalsAt('Fixture Forge', SYS);
    expect(forge.rooms.map((r) => r.room)).toEqual(['FOYER', 'PROCESSING']);
    expect(forge.rooms[0].lockers[0].code).toBe('0042'); // a leading zero is kept: a code is text, never a number
    expect(terminalsAt('Fixture Works', SYS).rooms).toHaveLength(1);
    // with no system given: the settlement of that name read most recently
    expect(terminalsAt('Fixture Works').rooms[0].lockers[0].code).toBe('9999');
    expect(terminalsAt('Nowhere', SYS)).toBeNull();
  });

  it('keeps nothing from a reading with no settlement or no lockers', () => {
    expect(noteTerminal(null)).toBeNull();
    expect(noteTerminal(reading({ settlement: null }))).toBeNull();
    expect(noteTerminal(reading({ lockers: [] }))).toBeNull();
    expect(fs.existsSync(path.join(dir, TERMINALS_FILE))).toBe(false);
  });

  it('a file it cannot read is copied aside once and never written over', () => {
    const file = path.join(dir, TERMINALS_FILE);
    fs.writeFileSync(file, '{ this is not json');
    expect(initTerminals(dir)).toEqual({ settlements: 0, readable: false });
    expect(noteTerminal(reading())).toMatchObject({ settlement: 'Fixture Forge' }); // still answered for this sitting
    expect(fs.readFileSync(file, 'utf8')).toBe('{ this is not json');
    expect(fs.readFileSync(path.join(dir, 'settlement-terminals.unreadable-backup.json'), 'utf8')).toBe('{ this is not json');
  });
});

describe('the key codes on the overlay', () => {
  const room = { room: 'Processing', building: 'Industrial Production', at: '2026-12-01T06:14:00Z', lockers: [
    { name: 'INDUSTRIAL LOCKER 3', code: '5402' }, { name: 'INDUSTRIAL LOCKER 4', code: '3109' }, { name: 'INDUSTRIAL LOCKER 5', code: '5601' },
    { name: 'INDUSTRIAL LOCKER 6', code: '8115' }, { name: 'INDUSTRIAL LOCKER 7', code: null }, { name: 'INDUSTRIAL LOCKER 8', code: '0007' },
  ] };

  it('says a locker by its number', () => {
    expect(shortLocker('INDUSTRIAL LOCKER 3')).toBe('LOCKER 3');
    expect(shortLocker('Locker 12')).toBe('LOCKER 12');
    expect(shortLocker('Supply Cabinet')).toBe('SUPPLY CABINET');
  });
  it('a heading, then the lockers that have a code, four to a line', () => {
    expect(overlayLinesFor(room)).toEqual(['KEY CODES · PROCESSING', 'LOCKER 3 5402   LOCKER 4 3109   LOCKER 5 5601   LOCKER 6 8115', 'LOCKER 8 0007']);
    expect(overlayLinesFor({ room: 'Foyer', lockers: [{ name: 'LOCKER 1', code: null }] })).toEqual(['KEY CODES · FOYER: none printed on that screen']);
    expect(overlayLinesFor(null)).toEqual([]);
  });
  it('always the same four messages, so a shorter reading clears the lines it does not use', () => {
    const msgs = overlayMessagesFor(room);
    expect(msgs.map((m) => m.id)).toEqual(['edcolony_terminal_0', 'edcolony_terminal_1', 'edcolony_terminal_2', 'edcolony_terminal_3']);
    expect(msgs.map((m) => m.y)).toEqual([0, 1, 2, 3].map((i) => CODES_PLACE.y + i * CODES_PLACE.line));
    expect(msgs.slice(0, 3).every((m) => m.ttl === CODES_PLACE.seconds && m.x === CODES_PLACE.x && m.text)).toBe(true);
    expect(msgs[3]).toMatchObject({ text: '', ttl: 1 });
    expect(overlayMessagesFor(null)).toEqual([]);
  });
});

// 1.94.0 — "give me a way to mark off the lockers as completed", and "a map of where everything is based on my
// traffic": the journal names neither the container an item came from nor the room, so a tick is how a locker gets a
// place on the map, and a terminal shot places the terminal.
describe('ticks and pins', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminals-')); initTerminals(dir); noteTerminal(reading()); });
  const onFile = () => JSON.parse(fs.readFileSync(path.join(dir, TERMINALS_FILE), 'utf8'));
  const ROOM = { building: 'INDUSTRIAL PRODUCTION', room: 'PROCESSING' };
  const locker = (place, name) => place.rooms[0].lockers.find((l) => l.name === name);
  const RADIUS = 2921990; // the body the first real readings were made on, in metres
  const HERE = { lat: 59.9700, lon: -29.1300 };

  it('a tick is kept with when it was made, and a second tap takes it off again', () => {
    const got = markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'industrial locker 3', done: true, at: '2026-12-14T02:52:00Z' });
    expect(locker(got, 'INDUSTRIAL LOCKER 3')).toEqual({ name: 'INDUSTRIAL LOCKER 3', code: '5402', at: '2026-12-01T06:14:00Z', doneAt: '2026-12-14T02:52:00Z' });
    expect(locker(got, 'INDUSTRIAL LOCKER 4').doneAt).toBeUndefined();
    // a locker with no key code can be ticked as well
    expect(locker(markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 7', done: true, at: '2026-12-14T02:53:00Z' }), 'INDUSTRIAL LOCKER 7').doneAt).toBe('2026-12-14T02:53:00Z');
    // it is on file, and there again after a restart
    initTerminals(dir);
    expect(locker(terminalsAt('Fixture Forge', SYS), 'INDUSTRIAL LOCKER 3').doneAt).toBe('2026-12-14T02:52:00Z');
    const off = markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 3', done: false });
    expect(locker(off, 'INDUSTRIAL LOCKER 3')).toEqual({ name: 'INDUSTRIAL LOCKER 3', code: '5402', at: '2026-12-01T06:14:00Z' });
  });

  it('a tick made on foot there pins the locker where the commander stands; the latest such tick moves the pin; unticking leaves it', () => {
    let got = markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 3', done: true, at: '2026-12-14T02:52:00Z', pos: HERE });
    expect(locker(got, 'INDUSTRIAL LOCKER 3').pin).toEqual({ ...HERE, at: '2026-12-14T02:52:00Z' });
    got = markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 3', done: false });
    expect(locker(got, 'INDUSTRIAL LOCKER 3').pin).toEqual({ ...HERE, at: '2026-12-14T02:52:00Z' });
    expect(locker(got, 'INDUSTRIAL LOCKER 3').doneAt).toBeUndefined();
    // ticked again from the ship (no position): done, and the pin stays where it was
    got = markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 3', done: true, at: '2026-12-15T01:00:00Z', pos: null });
    expect(locker(got, 'INDUSTRIAL LOCKER 3')).toMatchObject({ doneAt: '2026-12-15T01:00:00Z', pin: { ...HERE, at: '2026-12-14T02:52:00Z' } });
    // ticked at its door on a later visit: the pin moves there
    got = markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 3', done: true, at: '2026-12-20T01:00:00Z', pos: { lat: 59.9701, lon: -29.1302 } });
    expect(locker(got, 'INDUSTRIAL LOCKER 3').pin).toEqual({ lat: 59.9701, lon: -29.1302, at: '2026-12-20T01:00:00Z' });
    // a position that is not one is no pin
    got = markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 4', done: true, pos: { lat: null, lon: undefined } });
    expect(locker(got, 'INDUSTRIAL LOCKER 4').pin).toBeUndefined();
  });

  it('a later reading of the room keeps the tick and the pin, and a new key code replaces the old one under them', () => {
    markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 4', done: true, at: '2026-12-14T02:52:00Z', pos: HERE });
    const room = noteTerminal(reading({ seenAt: '2026-12-14T02:55:00Z', lockers: [{ name: 'INDUSTRIAL LOCKER 4', code: '7777' }, { name: 'INDUSTRIAL LOCKER 3', code: null }] }));
    expect(room.lockers.find((l) => l.name === 'INDUSTRIAL LOCKER 4')).toEqual({ name: 'INDUSTRIAL LOCKER 4', code: '7777', at: '2026-12-14T02:55:00Z', doneAt: '2026-12-14T02:52:00Z', pin: { ...HERE, at: '2026-12-14T02:52:00Z' } });
  });

  it('"Clear marks" unticks the whole settlement and leaves every pin', () => {
    markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 3', done: true, pos: HERE });
    markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 7', done: true });
    noteTerminal(reading({ settlement: 'Fixture Works', lockers: [{ name: 'LOCKER 9', code: '9999' }] }));
    markLocker({ settlement: 'Fixture Works', system: SYS, ...ROOM, name: 'LOCKER 9', done: true });
    expect(clearLockerMarks('Fixture Forge', SYS)).toBe(2);
    const forge = terminalsAt('Fixture Forge', SYS);
    expect(forge.rooms[0].lockers.some((l) => l.doneAt)).toBe(false);
    expect(locker(forge, 'INDUSTRIAL LOCKER 3').pin).toMatchObject(HERE);
    expect(terminalsAt('Fixture Works', SYS).rooms[0].lockers[0].doneAt).toBeTruthy(); // another settlement's marks are its own
    expect(clearLockerMarks('Fixture Forge', SYS)).toBe(0);
    expect(clearLockerMarks('Nowhere', SYS)).toBe(0);
  });

  it('a locker, room or settlement that is not on file is not made up', () => {
    const before = JSON.stringify(onFile());
    expect(markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 99', done: true })).toBeNull();
    expect(markLocker({ settlement: 'Fixture Forge', system: SYS, building: 'HABITAT', room: 'DORM', name: 'INDUSTRIAL LOCKER 3', done: true })).toBeNull();
    expect(markLocker({ settlement: 'Nowhere', system: SYS, ...ROOM, name: 'INDUSTRIAL LOCKER 3', done: true })).toBeNull();
    expect(markLocker({ settlement: 'Fixture Forge', system: SYS, ...ROOM, name: '', done: true })).toBeNull();
    expect(markLocker()).toBeNull();
    expect(JSON.stringify(onFile())).toBe(before);
  });

  it('a terminal shot places the terminal: shots taken within ten metres are one terminal, one further off is another', () => {
    expect(terminalsAt('Fixture Forge', SYS).terminals).toEqual([]);
    const m = 1 / (RADIUS * Math.PI / 180); // one metre of latitude, in degrees
    noteTerminal(reading({ seenAt: '2026-12-14T02:30:03Z', pos: { ...HERE, radius: RADIUS } }));
    noteTerminal(reading({ room: 'FOYER', seenAt: '2026-12-14T02:33:10Z', lockers: [{ name: 'LOCKER 1', code: '0042' }], pos: { lat: HERE.lat + 4 * m, lon: HERE.lon, radius: RADIUS } }));
    expect(terminalsAt('Fixture Forge', SYS).terminals).toEqual([{ ...HERE, at: '2026-12-14T02:33:10Z' }]); // the first spot, the latest read
    noteTerminal(reading({ seenAt: '2026-12-14T02:50:06Z', pos: { lat: HERE.lat + 82 * m, lon: HERE.lon, radius: RADIUS } }));
    expect(SAME_TERMINAL_M).toBe(10);
    expect(terminalsAt('Fixture Forge', SYS).terminals).toHaveLength(2);
    // a reading with no position, or one that is not a position, adds none
    noteTerminal(reading({ seenAt: '2026-12-14T02:51:00Z' }));
    noteTerminal(reading({ seenAt: '2026-12-14T02:52:00Z', pos: { lat: 'x', lon: null } }));
    expect(terminalsAt('Fixture Forge', SYS).terminals).toHaveLength(2);
    // with no size for the body on file, only the very same spot is the same terminal
    noteTerminal(reading({ seenAt: '2026-12-14T02:53:00Z', pos: { lat: HERE.lat + 4 * m, lon: HERE.lon } }));
    expect(terminalsAt('Fixture Forge', SYS).terminals).toHaveLength(3);
  });

  it('a file written before 1.94.0 reads as it did: no ticks, no pins, no terminals', () => {
    fs.writeFileSync(path.join(dir, TERMINALS_FILE), JSON.stringify({ version: 1, settlements: { 'fixture system|fixture forge': { name: 'Fixture Forge', system: SYS, body: 'Fixture System 2 f', at: '2026-12-01T06:14:00Z', rooms: [{ building: 'INDUSTRIAL PRODUCTION', room: 'PROCESSING', at: '2026-12-01T06:14:00Z', lockers: [{ name: 'INDUSTRIAL LOCKER 3', code: '5402', at: '2026-12-01T06:14:00Z' }] }] } } }));
    expect(initTerminals(dir)).toEqual({ settlements: 1, readable: true });
    expect(terminalsAt('Fixture Forge', SYS)).toEqual({ name: 'Fixture Forge', system: SYS, terminals: [], rooms: [{ building: 'INDUSTRIAL PRODUCTION', room: 'PROCESSING', at: '2026-12-01T06:14:00Z', lockers: [{ name: 'INDUSTRIAL LOCKER 3', code: '5402', at: '2026-12-01T06:14:00Z' }] }] });
  });
});
