// server/ai/copilotCapture.js
//
// The corpus flywheel's storage layer. An append-only JSONL log of every
// co-pilot line shown to the commander, plus rating events. The point: the
// commander's own play generates (and pays the tokens for) a growing library of
// lines; a dev-side promote/export step later templatizes the best LIVE captures
// from their LOGGED INPUTS (never by parsing prose) and bakes them into the
// shipped canned pool — so future installs get them for free.
//
// - LIVE lines carry their full structured `inputs` (for templatize → promote).
// - CANNED lines carry their pool reference (persona + scenario) so a thumbs-down
//   can prune a weak line from rotation.
// - Ratings are appended as their own events and reconciled by id downstream
//   (append-only keeps writes cheap and crash-safe during play).

import { appendFileSync, closeSync, openSync, readSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

// How much of the end of the log recent() reads first (1.96.0). A line's record averages about 350 bytes, so 256 KB
// holds several hundred; when it holds too few (long records, a run of ratings) the read doubles until it has enough
// or has the whole file.
const TAIL_BYTES = 256 * 1024;
const RECENT_MAX = 500;

/** The records in the last `span` bytes of a file of `size` bytes: whole lines only, in the order they were written. */
function tailRecords(file, size, span) {
  const start = Math.max(0, size - span);
  const buf = Buffer.alloc(size - start);
  const fd = openSync(file, 'r');
  try { readSync(fd, buf, 0, buf.length, start); } finally { closeSync(fd); }
  let text = buf.toString('utf8');
  // A read that starts mid-file starts mid-record: everything up to the first line break belongs to a record that
  // began before it, and is left out.
  if (start > 0) { const nl = text.indexOf('\n'); text = nl < 0 ? '' : text.slice(nl + 1); }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const j = JSON.parse(line); if (j && typeof j === 'object') out.push(j); } catch { /* a line cut short by a crash mid-write */ }
  }
  return out;
}

/** Create a capture store bound to a JSONL file path (owned by server.mjs). */
export function createCaptureStore(file) {
  function append(obj) {
    try {
      appendFileSync(file, `${JSON.stringify(obj)}\n`);
    } catch (e) {
      console.error('[Copilot] capture write failed:', e && e.message);
    }
  }

  return {
    /**
     * Log a shown line. Returns the id to broadcast with the line so a later
     * rating can reference it. Never throws — capture must not break playback.
     * @param {{ source:'live'|'canned', persona:string, beat:string, mood?:string, prose:string, inputs?:object|null }} rec
     */
    capture(rec) {
      let id;
      try { id = randomUUID(); } catch { id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; }
      append({
        kind: 'line',
        id,
        ts: new Date().toISOString(),
        source: rec.source,
        persona: rec.persona,
        beat: rec.beat,
        mood: rec.mood || null,
        prose: rec.prose,
        inputs: rec.inputs || null,
        trigger: rec.trigger || null,
      });
      return id;
    },

    /** Log a 👍 (+1) / 👎 (-1) rating against a previously-captured line id, with an
     *  optional thumbs-down reason and/or a free-text comment (full context). */
    rate(id, rating, reason, comment) {
      const r = Number(rating);
      if (!id || (r !== 1 && r !== -1)) return false;
      append({ kind: 'rating', id, ts: new Date().toISOString(), rating: r, reason: reason || null, comment: comment || null });
      return true;
    },

    /**
     * The last `n` lines shown, the newest first, each with the rating it has now (1.96.0): what the Cockpit lists
     * when it opens, so a line spoken while another page was up, or before a reload, can still be rated. Only the end
     * of the log is read. A rating is always written after its line, so whatever read holds a line holds its ratings;
     * the latest one stands.
     * @param {number} [n]  how many, 50 unless said, 500 at most
     * @returns {{ id: string, ts: string, line: string, mood: string|null, beat: string|null, live: boolean, rating: 1|-1|null }[]}
     */
    recent(n = 50) {
      const want = Math.max(1, Math.min(RECENT_MAX, Math.floor(Number(n)) || 50));
      let size = 0;
      try { size = statSync(file).size; } catch { return []; }
      if (!size) return [];
      let span = Math.min(size, TAIL_BYTES);
      for (;;) {
        let records;
        try { records = tailRecords(file, size, span); } catch (e) { console.error('[Copilot] capture read failed:', e && e.message); return []; }
        const lines = records.filter((r) => r.kind === 'line' && r.id && typeof r.prose === 'string' && r.prose);
        if (lines.length >= want || span >= size) {
          const rating = new Map();
          for (const r of records) if (r.kind === 'rating' && r.id && (r.rating === 1 || r.rating === -1)) rating.set(r.id, r.rating);
          return lines.slice(-want).reverse().map((r) => ({
            id: r.id, ts: r.ts || null, line: r.prose, mood: r.mood || null, beat: r.beat || null,
            live: r.source === 'live',   // a paid line: the ones worth rating, as the page marks them
            rating: rating.get(r.id) ?? null,
          }));
        }
        span = Math.min(size, span * 2);
      }
    },
  };
}
