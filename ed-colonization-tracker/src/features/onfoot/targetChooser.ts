import type { OnFootSnapshot, TargetOption, Worn } from './useOnFoot';

// How the "working toward" chooser lays its targets out (1.89.0). No drawing here: the page and the tests share it.

export type ChooserTab = 'suit' | 'weapon' | 'suitMod' | 'weaponMod' | 'engineer';
export const CHOOSER_TABS: { id: ChooserTab; label: string }[] = [
  { id: 'suit', label: 'Suits' }, { id: 'weapon', label: 'Weapons' }, { id: 'suitMod', label: 'Suit mods' },
  { id: 'weaponMod', label: 'Weapon mods' }, { id: 'engineer', label: 'Engineers' },
];
/** The grade steps, as the grade each starts from: 1 to 2, 2 to 3, 3 to 4, 4 to 5. */
export const STEPS = [1, 2, 3, 4];

/** What a square or a button says of a target: ready, or how many kinds are still to find. */
export const needWord = (t: { covered: boolean; missingKinds: number }): string => (t.covered ? 'ready' : `${t.missingKinds} to find`);

/** Ready first, then the fewest kinds still to find, then by name. */
export function byNeed<T extends { covered: boolean; missingKinds: number; label: string }>(targets: T[]): T[] {
  return [...targets].sort((a, b) => Number(b.covered) - Number(a.covered) || a.missingKinds - b.missingKinds || a.label.localeCompare(b.label));
}

/** The tab a target is on, and the tab the chooser opens on: the pick's own, or Suits with nothing picked. */
export function tabOf(data: Pick<OnFootSnapshot, 'target' | 'groups'>): ChooserTab {
  const id = data.target ? data.target.id : null;
  const group = id ? data.groups.find((g) => g.targets.some((t) => t.id === id)) : null;
  return group && CHOOSER_TABS.some((t) => t.id === group.id) ? (group.id as ChooserTab) : 'suit';
}

export interface GridRow {
  key: string; label: string;
  /** What the commander has of this row: the suit they are wearing, or their own weapons of that maker. */
  own: string[];
  /** One square per step, in the order of STEPS; null where the game has no such step. */
  cells: (TargetOption | null)[];
  /** The steps the commander is on, from what they are wearing: the grade each of theirs starts from. */
  current: number[];
}

/** The suits or the weapon makers as rows, each with a square per grade step. */
export function gridRows(targets: TargetOption[], worn: Worn | null, kind: 'suit' | 'weapon'): GridRow[] {
  const rows: GridRow[] = [];
  for (const t of targets) {
    if (!t.row || t.from == null) continue;
    let row = rows.find((r) => r.key === t.row);
    if (!row) { row = { key: t.row, label: t.rowLabel || t.row, own: [], cells: STEPS.map(() => null), current: [] }; rows.push(row); }
    const at = STEPS.indexOf(t.from);
    if (at >= 0) row.cells[at] = t;
  }
  for (const row of rows) {
    if (kind === 'suit') {
      if (worn && worn.suit && worn.suit.key === row.key) {
        row.own.push(worn.suit.grade != null ? `wearing it, grade ${worn.suit.grade}` : 'wearing it');
        if (worn.suit.grade != null) row.current.push(worn.suit.grade);
      }
    } else {
      for (const w of (worn && worn.weapons) || []) {
        if (w.maker !== row.key) continue;
        row.own.push(w.grade != null ? `${w.label}, grade ${w.grade}` : w.label);
        if (w.grade != null && !row.current.includes(w.grade)) row.current.push(w.grade);
      }
    }
  }
  return rows;
}

/** A modification's or an engineer step's buttons: sorted by need, and narrowed to what was typed. */
export function listed(targets: TargetOption[], typed: string): TargetOption[] {
  const q = typed.trim().toLowerCase();
  return byNeed(targets).filter((t) => !q || t.label.toLowerCase().includes(q) || (t.engineers || []).some((e) => e.toLowerCase().includes(q)));
}

/** An engineer step's name without the word every one of them starts with. */
export const shortLabel = (label: string): string => label.replace(/^Engineer:\s*/i, '');
