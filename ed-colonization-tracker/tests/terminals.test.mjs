// Key codes read off settlement terminals (1.91.0): the store beside the app, and the overlay lines. The reading
// itself (the screenshot reader) is tested in copilot-shots.test.mjs. Every name here is a fixture.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initTerminals, noteTerminal, terminalsAt, overlayLinesFor, overlayMessagesFor, shortLocker, TERMINALS_FILE, CODES_PLACE } from '../server/journal/terminals.js';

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
