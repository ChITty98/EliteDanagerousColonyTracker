import { sseSubscribe } from '@/services/sseBus';
import type { LepusHost } from '@/features/lepus/types';

/**
 * What the Bay 42a page gets from this app (1.65.0): the token on its requests, and a nudge when the run changed on
 * another device. The add-on game's own folders import nothing from the app; this file is the app's side of that line.
 */
export const lepusHost: LepusHost = {
  apiUrl(path) {
    let t: string | null = null;
    try { t = sessionStorage.getItem('colony-token') || localStorage.getItem('colony-token'); } catch { /* no storage */ }
    return t ? `${path}${path.includes('?') ? '&' : '?'}token=${t}` : path;
  },
  onChange(handler) {
    const offs = [sseSubscribe('lepus_changed', handler), sseSubscribe('__open', handler)];
    return () => offs.forEach((off) => off());
  },
};
