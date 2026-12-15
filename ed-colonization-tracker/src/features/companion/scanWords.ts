/**
 * Words for the cargo-scan warning on the 2nd Screen (ScanWatchCard.tsx). Kept apart from the card so they can be
 * tested without drawing it.
 */

export interface ScanAlertParts {
  phase: string;
  trigger?: string | null;
  station?: string | null;
  from?: string | null;
  message?: string | null;
}

/**
 * The line under the warning's summary: what set it off, then the station, with a dot only between two parts that are
 * both there. An NPC announcing a scan is quoted in place of the trigger.
 *
 * (1.97.1: a finished scan carries no trigger, so its line began with a stray " · " before the station's name.)
 */
export function scanAlertLine(a: ScanAlertParts): string {
  const lead = a.phase === 'scan_text' && a.from ? `${a.from}: "${a.message ?? ''}"` : a.trigger;
  return [lead, a.station].filter((p): p is string => typeof p === 'string' && p.trim() !== '').join(' · ');
}
