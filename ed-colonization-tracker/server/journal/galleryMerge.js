// server/journal/galleryMerge.js
//
// The gallery's metadata (colony-gallery.json) has two writers: the browser, which saves its WHOLE copy on
// every edit (a caption, an upload, a reorder), and the server, which adds F10 shots as they land, converts
// BMPs to JPEG, flags deposit shots and writes the co-pilot's reads. Until 1.62.3 the browser's save REPLACED
// the file, so one tab wiped every shot the server had adopted since that tab loaded, and every co-pilot read
// on photos the tab already knew (Screenshot_0046, 2 Nov: read, paid for, then gone). A save now MERGES:
//   - entries the browser knows: its caption and order win; the server's url, utility flag, vision and
//     co-pilot line win (the browser never writes those, so its copy is stale at best);
//   - entries the browser does not know (added here since it loaded): kept, under their key;
//   - a save never removes anything — a delete is explicit (removeGalleryEntry, from the DELETE route);
//   - WHERE a photo is filed is the server's too (1.63.2): the browser never moves a photo between pools, so a
//     copy that still shows one under its old key is stale, not a move. Without this, one save from a tab that
//     had not refetched would put every shot the server moved to an F10 roll back among the body pictures.

const SERVER_OWNED = ['url', 'utility', 'vision', 'copilotLine', 'shotFile', 'shotAt', 'shotBody', 'picked'];

/**
 * The gallery as it should be after the browser's save `incoming` lands on `current`.
 * @param acceptNew  asked about each photo the browser lists that the server does not hold. Such a photo is
 *   either one that tab just uploaded or one deleted since the tab loaded; the caller tells them apart (an
 *   upload's file is on disk, a deleted photo's file went with it) and returns false to keep a deleted one
 *   deleted (1.63.2). Without it every unknown photo is taken, as before.
 */
export function mergeGalleryMeta(current, incoming, { acceptNew = null } = {}) {
  const cur = current && typeof current === 'object' ? current : {};
  const inc = incoming && typeof incoming === 'object' ? incoming : {};
  const onServer = new Map(); // id -> { key, entry }
  for (const [key, arr] of Object.entries(cur)) {
    for (const e of Array.isArray(arr) ? arr : []) if (e && e.id) onServer.set(e.id, { key, entry: e });
  }
  const out = {};
  const placed = new Set();
  const elsewhere = new Map(); // id -> the browser's copy of a photo the server holds under another key
  const mergeOne = (have, e) => {
    const merged = have ? { ...have, ...e } : { ...e };
    if (have) for (const f of SERVER_OWNED) { if (have[f] !== undefined) merged[f] = have[f]; }
    return merged;
  };
  for (const [key, arr] of Object.entries(inc)) {
    if (!Array.isArray(arr)) continue;
    if (!Array.isArray(out[key])) out[key] = [];
    for (const e of arr) {
      if (!e || !e.id) continue;
      const have = onServer.get(e.id);
      // Moved on the server since this copy was taken: it goes where the server has it, below.
      if (have && have.key !== key) { elsewhere.set(e.id, e); continue; }
      if (!have && acceptNew && !acceptNew(e)) continue; // deleted since this copy was taken: it stays deleted
      out[key].push(mergeOne(have && have.entry, e));
      placed.add(e.id);
    }
  }
  for (const [id, { key, entry }] of onServer) {
    if (placed.has(id)) continue;
    if (!Array.isArray(out[key])) out[key] = [];
    out[key].push(elsewhere.has(id) ? mergeOne(entry, elsewhere.get(id)) : entry);
  }
  for (const key of Object.keys(out)) if (!out[key].length) delete out[key];
  return out;
}

/** Remove one photo's entry wherever it sits (in place). Returns the entry removed, or null. */
export function removeGalleryEntry(meta, imageId) {
  let removed = null;
  for (const key of Object.keys(meta || {})) {
    const arr = meta[key];
    if (!Array.isArray(arr)) continue;
    const i = arr.findIndex((e) => e && e.id === imageId);
    if (i >= 0) {
      removed = arr.splice(i, 1)[0];
      if (!arr.length) delete meta[key];
    }
  }
  return removed;
}
