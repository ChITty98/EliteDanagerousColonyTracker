import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useHost } from './host';
import { BTN, BTN_QUIET } from './ui';

/** The address of a leader's picture, by its faction's key, or null when there is none (1.81.0). */
export function useLeaderPicture(key: string | null | undefined, pictures: Record<string, number> | undefined): string | null {
  const host = useHost();
  if (!host || !key || !pictures || !pictures[key]) return null;
  return host.apiUrl(`/api/lepus/art/leader-${key}?v=${pictures[key]}`);
}

/** A leader's initials, from the last two words of their name: "Vice President Virgil Hall" is VH. */
const initials = (name: string | null): string => (name ? name.split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]).join('').toUpperCase() : '');

/** A leader's face: their picture, or their initials, or a question mark while they are unnamed. */
export function Face({ src, name, size = 36, title }: { src: string | null; name: string | null; size?: number; title?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  const box = { width: size, height: size };
  if (src && !broken) {
    return <img src={src} alt={title ?? name ?? ''} title={title} style={box} className="rounded-full object-cover border border-border shrink-0" onError={() => setBroken(true)} />;
  }
  return (
    <span title={title} style={{ ...box, fontSize: Math.max(9, Math.round(size / 2.8)) }} className="rounded-full border border-border bg-muted/40 text-muted-foreground inline-flex items-center justify-center shrink-0 font-medium leading-none">
      {initials(name) || '?'}
    </span>
  );
}

const VIEW = 220;   // the square the picture is framed in, on the page
const OUT = 256;    // the square that is saved
const ASK_MS = 2000; // how often the page asks for the commander's next F10 while it waits for one

/** What the host says about the game's screenshots (1.93.0): whether it files them, its time, and the next one. */
interface ShotAnswer { watch?: boolean; now?: number; shot?: { id: string; at: number } | null }

/**
 * A leader's picture (1.81.0): open a screenshot, drag and zoom it until the face sits in the square, and save. The
 * page crops it to a small square PNG and sends only that. Nothing is kept in the browser.
 *
 * Since 1.93.0 the screenshot can also be the commander's next F10: "Use my next F10" waits for the host to file one
 * taken after the button was hit and opens it in the square, with no file to look for. A host that files no
 * screenshots is not offered it.
 */
export function PortraitPicker({ faction, has, onClose }: { faction: string; has: boolean; onClose: () => void }) {
  const host = useHost();
  const [src, setSrc] = useState<string | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState({ x: 0, y: 0 });   // the picture's top-left corner within the square
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [canWatch, setCanWatch] = useState(false); // the host files the game's screenshots and can hand one over
  const [waiting, setWaiting] = useState(false);   // for the commander's next F10
  const drag = useRef<{ x: number; y: number; ax: number; ay: number } | null>(null);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  const base = img ? Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight) : 1;
  const scale = base * zoom;
  const w = img ? img.naturalWidth * scale : 0;
  const h = img ? img.naturalHeight * scale : 0;
  const keep = (x: number, y: number, ww = w, hh = h) => ({ x: Math.min(0, Math.max(VIEW - ww, x)), y: Math.min(0, Math.max(VIEW - hh, y)) });

  const open = useCallback((file: Blob | undefined) => {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('That is not a picture.'); return; }
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const b = Math.max(VIEW / im.naturalWidth, VIEW / im.naturalHeight);
      setSrc(url);
      setImg(im);
      setZoom(1);
      setAt({ x: (VIEW - im.naturalWidth * b) / 2, y: (VIEW - im.naturalHeight * b) / 2 });
    };
    im.onerror = () => { URL.revokeObjectURL(url); setError('That picture could not be opened.'); };
    im.src = url;
  }, []);

  // Does the host file the game's screenshots? Asked once, when the panel opens.
  useEffect(() => {
    if (!host) return;
    let gone = false;
    fetch(host.apiUrl('/api/lepus/shot'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ShotAnswer | null) => { if (!gone) setCanWatch(!!(d && d.watch)); })
      .catch(() => { /* an older host: no button */ });
    return () => { gone = true; };
  }, [host]);

  // Waiting for the next F10: the first answer gives the host's time, and every answer after it is asked for a
  // screenshot filed since then. When one turns up, it is opened in the square like any picture.
  useEffect(() => {
    if (!waiting || !host) return;
    let gone = false;
    let busy = false;
    let since: number | null = null;
    const ask = async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await fetch(host.apiUrl(since == null ? '/api/lepus/shot' : `/api/lepus/shot?since=${since}`));
        const d = (r.ok ? await r.json() : null) as ShotAnswer | null;
        if (gone || !d) return;
        if (since == null) { if (typeof d.now === 'number') since = d.now; return; }
        if (!d.shot) return;
        const pic = await fetch(host.apiUrl(`/api/lepus/shot/image?id=${encodeURIComponent(d.shot.id)}`));
        if (!pic.ok) return;   // a newer one landed in between: the next ask names it
        const blob = await pic.blob();
        if (gone) return;
        setWaiting(false);
        open(blob);
      } catch { /* asked again in a moment */ } finally { busy = false; }
    };
    void ask();
    const timer = window.setInterval(() => { void ask(); }, ASK_MS);
    return () => { gone = true; window.clearInterval(timer); };
  }, [waiting, host, open]);

  /** Zoom about the middle of the square. */
  const zoomTo = (z: number) => {
    if (!img) return;
    const c = VIEW / 2;
    const k = z / zoom;
    setZoom(z);
    setAt(keep(c - (c - at.x) * k, c - (c - at.y) * k, img.naturalWidth * base * z, img.naturalHeight * base * z));
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!img) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ax: at.x, ay: at.y };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) setAt(keep(d.ax + e.clientX - d.x, d.ay + e.clientY - d.y));
  };
  const up = () => { drag.current = null; };

  const send = async (body: Blob | null) => {
    if (!host) return;
    setSaving(true);
    setError(null);
    try {
      const r = await fetch(host.apiUrl(`/api/lepus/portrait?faction=${encodeURIComponent(faction)}`), body
        ? { method: 'POST', headers: { 'Content-Type': 'image/png' }, body }
        : { method: 'DELETE' });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) throw new Error(d.error || 'The picture was not saved.');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The picture was not saved.');
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!img) return;
    const canvas = document.createElement('canvas');
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext('2d');
    if (!ctx) { setError('This browser cannot crop pictures.'); return; }
    // The square's part of the picture, in the picture's own pixels.
    ctx.drawImage(img, -at.x / scale, -at.y / scale, VIEW / scale, VIEW / scale, 0, 0, OUT, OUT);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!blob) { setError('The picture could not be cropped.'); return; }
    await send(blob);
  };

  return (
    <div className="mt-2 rounded border border-border p-3">
      <p className="text-xs text-muted-foreground mb-2 max-w-xl">
        A picture of {faction}&rsquo;s leader: open a screenshot (a station it runs shows its leader on the services
        screen), drag and zoom until the face sits in the circle, and save.
        {canWatch && ' Or hit Use my next F10 and take the screenshot in the game: it opens here by itself.'}
      </p>
      <div className="flex flex-wrap items-start gap-3">
        <div
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          style={{ width: VIEW, height: VIEW, touchAction: 'none' }}
          className={`relative overflow-hidden rounded border border-border bg-muted/30 select-none ${img ? 'cursor-move' : ''}`}
        >
          {src && img
            ? <img src={src} alt="" draggable={false} style={{ position: 'absolute', left: at.x, top: at.y, width: w, height: h, maxWidth: 'none' }} />
            : <span className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">No picture open</span>}
          <span className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/70" />
        </div>
        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${BTN_QUIET} inline-block cursor-pointer`}>
              {img ? 'Open another picture' : 'Open a picture'}
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => { setWaiting(false); open(e.target.files?.[0]); }} />
            </label>
            {canWatch && !waiting && (
              <button type="button" className={BTN_QUIET} onClick={() => { setError(null); setWaiting(true); }}>Use my next F10</button>
            )}
          </div>
          {waiting && (
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground" role="status">
              <span>Waiting for your next F10&hellip;</span>
              <button type="button" className={BTN_QUIET} onClick={() => setWaiting(false)}>Stop waiting</button>
            </div>
          )}
          {img && (
            <label className="flex items-center gap-2 text-muted-foreground">
              Zoom
              <input type="range" min={1} max={4} step={0.05} value={zoom} onChange={(e) => zoomTo(Number(e.target.value))} aria-label="Zoom" />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} disabled={!img || saving} onClick={() => void save()}>Save</button>
            {has && <button type="button" className={BTN_QUIET} disabled={saving} onClick={() => void send(null)}>Take it away</button>}
            <button type="button" className={BTN_QUIET} onClick={onClose}>Close</button>
          </div>
          {error && <div className="text-amber-400">{error}</div>}
        </div>
      </div>
    </div>
  );
}
