// server/lepus/api.js
//
// The add-on game's one door for a host: createLepusApi({ dir, notify }) returns a handler for /api/lepus/* requests
// and three things the host calls as the game goes on. The host gives it a folder to save in and a callback to say
// "something changed"; it asks for nothing else.
//
// There are two runs, each on a save of its own:
//   the simulation   played from its panel, with the dice on show
//   your run         fed by the game's journal (1.69.0). It does not exist until the commander starts it.
// Every request says which it means with ?run=sim, ?run=real, or ?run=auto (your run when there is one, else the
// simulation); with none it is the simulation.
//
//   GET  /api/lepus/state[?run=…][&debug=1]   the run as the page may see it; for a run not begun, what starting it needs
//   POST /api/lepus/preview                   { offer, assignments, riskiest }: the master's read of a team
//   POST /api/lepus/act                       { type, ... }: the commander's actions (the list is ACTIONS in engine.js)
//   POST /api/lepus/sim                       { type, ... }: the simulation panel (reset, next, dock, onfoot, time, tick, fastforward)
//   POST /api/lepus/real                      { type: 'start', leadFaction } begins your run; { type: 'abandon', sure: true } puts it aside
//   POST|DELETE /api/lepus/portrait?faction=  a leader's picture, a PNG the page cropped (1.81.0), or take it away
//   GET  /api/lepus/shot[?since=]             the commander's next F10 for such a picture (1.93.0): the host's time, and
//                                             with ?since= the screenshot the host has filed since then, if any
//   GET  /api/lepus/shot/image?id=            that screenshot's picture, and no other
//
// A host that files the game's screenshots may also give latestShot(): its newest one as { id, at, filedAt, file }
// (when it was taken, when the host filed it, and where the picture is). Without it the page offers no "next F10".
//
// What the host calls:
//   journal(events)   raw journal lines, as it reads them, live or catching up
//   tick(iso)         the galaxy's daily tick, when it sees one
//   prime(paths)      journal files to read back once at start-up, to learn where things stand; nothing in them counts
//   flush()           write what is waiting, before the host closes
//   landing()         after journal() was given a dock: the words a co-pilot may say of your run, or null (1.96.0)
// Every answer carries the fresh view, so the page needs no second fetch. With it go the leaders' pictures and past
// runs' scores (1.85.0), which are kept in a file of their own beside the saves (store.js).

import fs from 'node:fs';
import path from 'node:path';
import * as R from './rules.js';
import { AGENT_SLOTS, ART_SLOTS, BACKDROP_SLOTS, HULL_SLOTS, KEEPER_SLOTS, MASTER_SLOTS } from './needs.js';
import { ACTIONS as ACTION_LIST, newRun, step, view, preview } from './engine.js';
import { fastForward, nextDock } from './autoplay.js';
import { addScore, keepRun, loadRun, loadScores, saveRun, shelveRun } from './store.js';
import { beginFeed, feed, galaxyTick, mergeTrack, newTrack, standingOf, track } from './journalFeed.js';
import { lc } from './core.js';
import { leaderKey } from './leaders.js';
import { landingIds, landingLine } from './landing.js';

// A simulation's stand-in rivals (1.80.0), when the journal has read no system with the aligned faction in it.
const SIM_RIVALS = ['The Rival Syndicate', 'The Rival Combine', 'The Rival League'];

const ACTIONS = new Set(ACTION_LIST);
const ART = new Set([...ART_SLOTS, ...BACKDROP_SLOTS, ...HULL_SLOTS, ...AGENT_SLOTS, ...KEEPER_SLOTS, ...MASTER_SLOTS]);
// An SVG is a drawing (the ship icons): it is sent with a policy that lets nothing in it run.
const ART_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };
export const ART_FOLDER = 'lepus-art';
const BODY_CAP = 64 * 1024;
const LAZY_SAVE_MS = 10 * 1000;     // play time alone is written this long after it moved, at the latest
const QUIET_PING_MS = 15 * 1000;    // and shown this often at most: the page's countdowns need no more

// The commander's next F10 (1.93.0). The game stamps a screenshot to the second, so one taken just after the button
// was hit can carry a time up to a second before it: that much slack, and a little for the two clocks, is allowed.
const SHOT_SLACK_MS = 1500;
const SHOT_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', bmp: 'image/bmp' };

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = (buf) => Buffer.isBuffer(buf) && buf.length > PNG.length && buf.subarray(0, PNG.length).equals(PNG);

/** A request's body as bytes, refused past `cap` (1.81.0: a leader's picture). */
function readBytes(req, cap) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > cap) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > BODY_CAP) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) { resolve({}); return; }
      try { const j = JSON.parse(text); resolve(j && typeof j === 'object' ? j : {}); } catch { reject(new Error('not JSON')); }
    });
    req.on('error', reject);
  });
}

/**
 * @param {{ dir: string, notify?: () => void, now?: () => number, latestShot?: (() => ({ id: string, at: number, filedAt: number, file: string } | null)) | null }} host
 *   dir         the folder the saves live in
 *   notify      called after every change, so other open pages can refresh
 *   latestShot  the newest screenshot the host has filed, when it files them (1.93.0)
 */
export function createLepusApi({ dir, notify = () => {}, now = () => Date.now(), latestShot = null } = {}) {
  let sim = null;
  let real;                       // undefined until looked for; null when there is none
  const facts = newTrack();       // where the journal has the commander, whether or not a run has begun
  let dirty = false;
  let timer = null;
  let lastPing = 0;
  // What has been said of your run at a landing, by id (1.96.0). Kept while the app runs and no longer: it is not in
  // the save, so after the app is started again whatever is still waiting is said once more.
  const saidAtLanding = new Set();

  const seed = (o = {}) => (Number.isFinite(Number(o.seed)) && Number(o.seed) > 0 ? Number(o.seed) : (now() % 2147483646) + 1);
  const fresh = (o = {}) => newRun({ seed: seed(o), mode: 'sim', leadFaction: String(o.leadFaction || '').trim() || 'Your aligned faction', station: o.station });

  // Past runs' scores (1.85.0): a run's end is added to the scores file once, when its reckoning has come. The file
  // is read once and kept in step from then on.
  let past = null;
  const noted = new Set();
  const scores = () => (past ?? (past = loadScores(dir).runs));
  const noteEnd = (r) => {
    if (!r || !r.final || r.final.id == null || noted.has(r.final.id)) return;
    noted.add(r.final.id);
    try {
      const next = addScore(dir, { ...r.final, savedAt: new Date(now()).toISOString() });
      if (next) past = next;
    } catch (e) { console.error('[Lepus] score not kept:', e && e.message); }
  };

  const getSim = () => {
    if (!sim) { sim = loadRun(dir, 'sim') || fresh(); noteEnd(sim); }
    // The date its first day fell on, for the game's calendar (1.77.0); a simulation begun before then counts back.
    if (sim.sim && !sim.sim.startedAt) sim.sim.startedAt = new Date(now() - (sim.clock.day || 0) * 86400000).toISOString();
    return sim;
  };
  const getReal = () => {
    if (real === undefined) { real = loadRun(dir, 'real'); noteEnd(real); }
    return real;
  };
  const ping = () => { lastPing = now(); try { notify(); } catch { /* the page refetches on its own next action */ } };
  const commit = (next) => {
    sim = next;
    try { saveRun(dir, 'sim', sim); } catch (e) { console.error('[Lepus] save failed:', e && e.message); }
    noteEnd(sim);
    ping();
  };
  const saveReal = () => {
    dirty = false;
    if (timer) { clearTimeout(timer); timer = null; }
    if (!real) return;
    try { saveRun(dir, 'real', real); } catch (e) { console.error('[Lepus] save failed:', e && e.message); }
    noteEnd(real);
  };
  const commitReal = (next) => { real = next; saveReal(); ping(); };
  const saveSoon = () => {
    dirty = true;
    if (timer) return;
    timer = setTimeout(() => { timer = null; if (dirty) saveReal(); }, LAZY_SAVE_MS);
    if (timer.unref) timer.unref();
  };

  const simDock = (s, where) => (where === 'lead'
    ? { type: 'dock', station: s.bay ? s.bay.station : s.sim.leadStation, faction: s.leadFaction, allied: true }
    : where === 'carrier'
      ? { type: 'dock', station: 'A fleet carrier', faction: null, allied: false }
      : { type: 'dock', station: 'Another station', faction: 'Another faction', allied: false });

  /** One simulation-panel input. Returns { error?, summary? } and commits when something changed. */
  // A simulation's board people (1.80.0): the factions the journal last read beside the aligned faction, when it has
  // read any; otherwise three stand-in rivals. Set once, on the simulation itself.
  const simLocal = (s) => {
    if (!s.local || !Array.isArray(s.local.factions) || !s.local.factions.length) {
      const seen = Object.values(facts.systems || {})
        .filter((v) => v.factions.some((n) => lc(n) === lc(s.leadFaction)))
        .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))[0];
      const names = seen ? seen.factions.map((n) => (lc(n) === lc(s.leadFaction) ? s.leadFaction : n)) : [s.leadFaction, ...SIM_RIVALS];
      s.local = { systemAddress: s.bay ? s.bay.systemAddress : 'sim', system: seen ? seen.name : null, factions: names.map((name) => ({ name, influence: null })), day: s.clock.day };
    }
    return s.local.factions.map((f) => f.name);
  };

  function simInput(body) {
    const s = getSim();
    simLocal(s);
    switch (body.type) {
      case 'reset': {
        // A run that has ended is copied beside the save before a new one takes its place (1.85.0): it stays to be read.
        if (s.final && !keepRun(dir, 'sim', 'ended')) return { error: 'The finished run could not be copied aside, so it has been left as it is.' };
        commit(fresh(body));
        return {};
      }
      case 'dock': return run('sim', simDock(s, body.where));
      case 'onfoot': {
        // 1.80.0: for the aligned faction, for a rival of it (the first other faction on the board's list), or for nobody here.
        const side = body.side === 'rival' || body.side === 'other' ? body.side : body.forLead === false ? 'other' : 'aligned';
        const rival = side === 'rival' ? simLocal(s).find((n) => lc(n) !== lc(s.leadFaction)) || 'A rival faction' : null;
        return run('sim', { type: 'onfoot', forLead: side === 'aligned', side, faction: rival });
      }
      case 'lose': {
        // The aligned faction loses two points of influence in the bay's system (1.80.0). The first time, a reading
        // where it stands now comes before it, as the journal's first reading of the system would.
        if (!s.bay) return { error: 'The aligned faction losing ground matters once there is a Bay 42a.' };
        simLocal(s);
        const last = s.bay.host ? s.bay.host.points : 35;
        const reading = (points) => ({
          type: 'reading', systemAddress: s.bay.systemAddress, system: s.local.system, conflicts: [],
          factions: s.local.factions.map((f) => ({ name: f.name, influence: lc(f.name) === lc(s.leadFaction) ? points / 100 : f.influence })),
        });
        if (!s.bay.host) {
          const first = run('sim', reading(last));
          if (first.error) return first;
        }
        return run('sim', reading(Math.max(0, last - 2)));
      }
      case 'time': {
        const minutes = Number(body.minutes);
        if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 600) return { error: 'Play time moves 1 to 600 minutes at a time.' };
        return run('sim', { type: 'time', seconds: minutes * 60 });
      }
      case 'tick': {
        const r = step(s, { type: 'tick' });
        if (r.error) return { error: r.error };
        r.state.sim.sinceTick = 0; // the next tick the Next dock button passes is a full day of docks away again
        commit(r.state);
        return {};
      }
      case 'next': {
        const next = structuredClone(s);
        const info = nextDock(next, body);
        commit(next);
        return { next: info };
      }
      case 'fastforward': {
        const next = structuredClone(s);
        const summary = fastForward(next, body);
        commit(next);
        return { summary };
      }
      default: return { error: 'Unknown simulation input.' };
    }
  }
  /** One input to one run: the state is replaced only when the input was taken. */
  function run(which, input) {
    const r = step(which === 'real' ? getReal() : getSim(), input);
    if (r.error) return { error: r.error };
    if (which === 'real') commitReal(r.state); else commit(r.state);
    return {};
  }

  // ---- your run: beginning it, and putting it aside ----

  // Where Bay 42a could be, for a faction (1.80.0): the ports and outposts it ran at your last dock at each, the latest
  // first; and its rivals, every other faction the journal has seen in a system where it is.
  const portsOf = (name) => Object.values(facts.ports || {})
    .filter((p) => p.faction && lc(p.faction) === lc(name) && p.concourse !== false && !R.PORTS.notPorts.includes(p.type))
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))
    .map((p) => ({ station: p.station, system: p.system || null }));
  const rivalsOf = (name) => [...new Set(Object.values(facts.systems || {})
    .filter((v) => v.factions.some((n) => lc(n) === lc(name)))
    .flatMap((v) => v.factions)
    .filter((n) => lc(n) !== lc(name)))].sort((a, b) => a.localeCompare(b));

  /** What the page needs to begin a run: the factions the journal has shown the commander's standing with. */
  const setup = () => ({
    factions: Object.values(facts.rep)
      .sort((a, b) => Number(b.rep >= R.JOURNAL.alliedAt) - Number(a.rep >= R.JOURNAL.alliedAt) || (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0) || a.name.localeCompare(b.name))
      .map((f) => ({ name: f.name, standing: standingOf(f.rep), allied: f.rep >= R.JOURNAL.alliedAt, ports: portsOf(f.name), rivals: rivalsOf(f.name) })),
    heardAt: facts.at,
    inGame: facts.inGame,
    commander: facts.name || null,   // whose journal it is: the run that begins follows this commander
    docked: facts.docked ? { station: facts.docked.station, faction: facts.docked.faction } : null,
    rules: { onFootMission: R.COINS.onFootMission, onFootRival: R.COINS.onFootRival, bay: R.COINS.bay, quietGapMinutes: R.JOURNAL.quietGapSeconds / 60, dayHours: R.JOURNAL.dayHours },
  });

  function realInput(body) {
    if (body.type === 'start') {
      if (getReal()) return { error: 'Your run has already begun.' };
      const f = facts.rep[String(body.leadFaction || '').trim().toLowerCase()];
      if (!f) return { error: 'Pick your aligned faction from the list: the factions the journal has shown your standing with.' };
      // The start is the gate (1.80.0): Allied with the faction, and a port or outpost of theirs you have docked at.
      if (!(f.rep >= R.JOURNAL.alliedAt)) return { error: `You need to be Allied with ${f.name} to begin: the journal last showed you ${standingOf(f.rep)}.` };
      if (!portsOf(f.name).length) return { error: `${f.name} needs a port or outpost you have docked at that it runs. Dock at one, then begin.` };
      const startedAt = new Date(Math.floor(now() / 1000) * 1000).toISOString().replace('.000Z', 'Z');
      const s = newRun({ seed: seed(), mode: 'real', leadFaction: f.name, startedAt });
      beginFeed(s, facts);
      saidAtLanding.clear();
      commitReal(s);
      return {};
    }
    if (body.type === 'abandon') {
      if (!getReal()) return { error: 'There is no run to put aside.' };
      if (body.sure !== true) return { error: 'Say you are sure: a run put aside does not come back by itself.' };
      saveReal();                                             // what is waiting goes into the copy that is kept
      if (!shelveRun(dir, 'real')) return { error: 'The run could not be copied aside, so it has been left as it is.' };
      real = null;
      saidAtLanding.clear();
      ping();
      return {};
    }
    return { error: 'Unknown request for your run.' };
  }

  // ---- what the host calls as the game goes on ----

  /** Raw journal lines, live or catching up. Where things stand is always kept; a run that has begun is fed. */
  function journal(events) {
    if (!Array.isArray(events) || !events.length) return;
    for (const ev of events) { try { track(facts, ev); } catch { /* one odd line is not worth the batch */ } }
    const r = getReal();
    if (!r) return;
    let res = { notable: true, seconds: 0 };
    try { res = feed(r, events); } catch (e) { console.error('[Lepus] journal feed failed:', e && e.message); }
    if (res.notable) { saveReal(); ping(); return; }
    saveSoon();
    if (res.seconds > 0 && now() - lastPing >= QUIET_PING_MS) ping();
  }

  /** The galaxy's daily tick, when the host sees one. */
  function tick(iso) {
    const r = getReal();
    if (!r) return false;
    const before = r.real.day.tick;
    const turned = galaxyTick(r, iso);
    if (turned) { saveReal(); ping(); } else if (r.real.day.tick !== before) saveSoon();
    return turned;
  }

  /**
   * Journal files to read back once at start-up (full paths, oldest first; the newest few are read). They show where
   * the commander is and how they stand with whom. Nothing in them counts toward a run.
   */
  function prime(paths) {
    const list = (Array.isArray(paths) ? paths : []).filter((p) => typeof p === 'string').slice(-R.JOURNAL.primeFiles);
    const t = newTrack();
    let lines = 0;
    for (const p of list) {
      let text;
      try { text = fs.readFileSync(p, 'utf8'); } catch { continue; }
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        try { track(t, ev); lines += 1; } catch { /* one odd line is not worth the file */ }
      }
    }
    mergeTrack(facts, t);
    // A run begun before names were read takes its commander's from these lines, when they are the same commander.
    const run = getReal();
    if (run && run.real && !run.real.name && facts.name && facts.who && facts.who === run.real.who) {
      run.real.name = facts.name;
      saveReal();
    }
    return { files: list.length, lines, factions: Object.keys(facts.rep).length, docked: !!facts.docked };
  }

  /** Write what is waiting. */
  function flush() { if (dirty) saveReal(); }

  /**
   * A word at a landing (1.96.0): what the host's co-pilot may say of your run now that the commander has docked.
   * Ready-made words (landing.js), or null when nothing is waiting that has not been said. Call it after journal()
   * has been given the dock.
   *
   * `spoken()` is for the host to call once the sentence has really been said. Until then nothing counts as said, and
   * the same things are offered again at the next landing.
   * @returns {{ line: string, spoken: () => void } | null}
   */
  function landing() {
    const r = getReal();
    if (!r) return null;
    let out = null;
    try {
      const current = landingIds(r);
      for (const id of saidAtLanding) if (!current.has(id)) saidAtLanding.delete(id);   // gone or changed: said afresh if it comes back
      out = landingLine(r, saidAtLanding);
    } catch (e) { console.error('[Lepus] landing line failed:', e && e.message); return null; }
    if (!out) return null;
    return { line: out.line, spoken: () => { for (const id of out.ids) saidAtLanding.add(id); } };
  }

  /** The leaders' pictures in the lepus-art folder (1.81.0), by faction key, with when each was saved. */
  function pictures() {
    const out = {};
    let names = [];
    try { names = fs.readdirSync(path.join(dir, ART_FOLDER)); } catch { return out; }
    for (const n of names) {
      const m = /^leader-([a-z0-9-]{1,60})\.png$/.exec(n);
      if (!m) continue;
      try { out[m[1]] = Math.round(fs.statSync(path.join(dir, ART_FOLDER, n)).mtimeMs); } catch { /* gone since */ }
    }
    return out;
  }
  // With every view: the leaders' pictures, and past runs' scores to beat (1.85.0), the latest first.
  const shown = (v) => (v ? { ...v, pictures: pictures(), past: [...scores()].reverse() } : v);

  /**
   * A leader's picture (1.81.0): the page crops the commander's screenshot to a small square and sends it as a PNG,
   * kept in the lepus-art folder as leader-<faction key>.png. DELETE takes it away. Nothing else is written there.
   */
  function portrait(req, res, url) {
    const faction = String(url.searchParams.get('faction') || '').trim().slice(0, 120);
    if (!faction || !/[\p{L}\p{N}]/u.test(faction)) { send(res, 400, { ok: false, error: 'Which faction is the picture for?' }); return; }
    const file = path.join(dir, ART_FOLDER, `leader-${leaderKey(faction)}.png`);
    if (req.method === 'DELETE') {
      try { fs.rmSync(file, { force: true }); } catch { /* already gone */ }
      ping();
      send(res, 200, { ok: true });
      return;
    }
    readBytes(req, R.LEADERS.pictureMax).then((buf) => {
      if (!isPng(buf)) { send(res, 400, { ok: false, error: 'A picture is sent as a PNG.' }); return; }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, file);
      ping();
      send(res, 200, { ok: true });
    }).catch((e) => {
      const big = !!e && e.message === 'too large';
      send(res, big ? 413 : 400, { ok: false, error: big ? 'That picture is too large.' : 'The picture did not arrive.' });
    });
  }

  /**
   * A picture for one of the slots this build names (what needs you, a tab's backdrop, a hull), or a leader's picture
   * (1.81.0), from the lepus-art folder beside the saves: <slot>.png, .jpg, .webp or .svg. Nothing else there is served.
   */
  function sendArt(req, res, name) {
    const slot = String(name || '').replace(/\.[a-z]+$/i, '');
    if (ART.has(slot) || /^leader-[a-z0-9-]{1,60}$/.test(slot)) {
      for (const [ext, type] of Object.entries(ART_TYPES)) {
        const file = path.join(dir, ART_FOLDER, `${slot}.${ext}`);
        let st = null;
        try { st = fs.statSync(file); } catch { continue; }
        const etag = `"${st.mtimeMs.toString(36)}-${st.size.toString(36)}"`;
        if (req.headers && req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); res.end(); return; }
        let data;
        try { data = fs.readFileSync(file); } catch { continue; }
        const head = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag, 'X-Content-Type-Options': 'nosniff' };
        if (ext === 'svg') head['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
        res.writeHead(200, head);
        res.end(data);
        return;
      }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-cache' });
    res.end('no picture');
  }

  /** The host's newest screenshot, or null: when it files none, has none, or its answer is not one. */
  function hostShot() {
    if (typeof latestShot !== 'function') return null;
    let s = null;
    try { s = latestShot(); } catch { return null; }
    if (!s || typeof s.id !== 'string' || !s.id || typeof s.file !== 'string' || !s.file) return null;
    if (!Number.isFinite(Number(s.at)) || !Number.isFinite(Number(s.filedAt))) return null;
    return s;
  }

  /**
   * The commander's next F10, for a leader's picture (1.93.0). The page asks once to learn the host's time, then asks
   * with ?since= that time until a screenshot filed after it turns up. One filed earlier is never handed over, nor one
   * taken before the button was hit and only read later.
   */
  function shotAsk(res, url) {
    const t = now();
    if (typeof latestShot !== 'function') { send(res, 200, { ok: true, watch: false, now: t, shot: null }); return; }
    const since = Number(url.searchParams.get('since'));
    const s = Number.isFinite(since) && since > 0 ? hostShot() : null;
    const next = s && Number(s.filedAt) > since && Number(s.at) > since - SHOT_SLACK_MS;
    send(res, 200, { ok: true, watch: true, now: t, shot: next ? { id: s.id, at: Number(s.at) } : null });
  }

  /** That screenshot's picture. Only the host's newest can be asked for, by the id the host gave it. */
  function shotImage(res, url) {
    const none = () => { res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); res.end('no picture'); };
    const s = hostShot();
    const id = String(url.searchParams.get('id') || '');
    const type = s ? SHOT_TYPES[path.extname(s.file).slice(1).toLowerCase()] : null;
    if (!s || !id || id !== s.id || !type) { none(); return; }
    let data;
    try { data = fs.readFileSync(s.file); } catch { none(); return; }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  }

  const send = (res, status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(payload));
  };

  /** Handle a request under /api/lepus/. Returns true when it was one of ours (the answer may follow later). */
  function handle(req, res, url) {
    const p = url.pathname;
    if (!p.startsWith('/api/lepus/')) return false;
    const debug = url.searchParams.get('debug') === '1';
    const asked = url.searchParams.get('run');
    const which = asked === 'real' || (asked === 'auto' && getReal()) ? 'real' : 'sim';
    const answer = (extra = {}, status = 200) => {
      const r = which === 'real' ? getReal() : getSim();
      const body = { ok: !extra.error, ...extra, run: which, hasReal: !!getReal(), view: r ? shown(view(r, { debug })) : null };
      if (which === 'real' && !r) body.setup = setup();
      send(res, status, body);
    };
    const notBegun = () => answer({ error: 'Your run has not begun.' }, 400);

    if (p === '/api/lepus/state' && req.method === 'GET') { answer(); return true; }
    if (p.startsWith('/api/lepus/art/') && req.method === 'GET') { sendArt(req, res, p.slice('/api/lepus/art/'.length)); return true; }
    if (p === '/api/lepus/portrait' && (req.method === 'POST' || req.method === 'DELETE')) { portrait(req, res, url); return true; }
    if (p === '/api/lepus/shot' && req.method === 'GET') { shotAsk(res, url); return true; }
    if (p === '/api/lepus/shot/image' && req.method === 'GET') { shotImage(res, url); return true; }
    if (req.method !== 'POST' || !['/api/lepus/preview', '/api/lepus/act', '/api/lepus/sim', '/api/lepus/real'].includes(p)) {
      send(res, 404, { ok: false, error: 'No such Bay 42a request.' });
      return true;
    }
    readBody(req).then((body) => {
      if (p === '/api/lepus/real') {
        // Beginning a run and putting one aside are about your run, whichever run the page is showing.
        const out = realInput(body);
        const r = getReal();
        send(res, out.error ? 400 : 200, { ok: !out.error, ...out, run: 'real', hasReal: !!r, view: r ? shown(view(r)) : null, ...(r ? {} : { setup: setup() }) });
        return;
      }
      if (which === 'real' && !getReal()) { notBegun(); return; }
      if (p === '/api/lepus/preview') { send(res, 200, { ok: true, preview: preview(which === 'real' ? getReal() : getSim(), body, { debug }) }); return; }
      if (p === '/api/lepus/act') {
        if (!ACTIONS.has(body.type)) { answer({ error: 'Unknown action.' }, 400); return; }
        answer(run(which, body));
        return;
      }
      if (which === 'real') { answer({ error: 'The simulation panel plays the simulation only.' }, 400); return; }
      answer(simInput(body));
    }).catch((e) => send(res, 400, { ok: false, error: (e && e.message) || 'bad request' }));
    return true;
  }

  return { handle, journal, tick, prime, flush, landing, peek: (which = 'sim') => (which === 'real' ? getReal() : getSim()) };
}
