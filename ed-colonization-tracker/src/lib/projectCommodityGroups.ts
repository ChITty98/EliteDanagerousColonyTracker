import { COMMODITIES, CATEGORY_ORDER, CATEGORY_LABELS, type CommodityCategory } from '@/data/commodities';

/**
 * How a project's commodity table is grouped (1.64.1).
 *
 * The table used to be built band by band from the dictionary: for each of Heavy, Medium and Light it took the
 * project's lines whose commodity the dictionary put in that band. A line whose commodity the dictionary did
 * not carry belonged to no band and was never drawn — a Large Tourism Settlement asks for seven such goods
 * (Animal Meat, Beer, Coffee, Fish, Liquor, Tea, Wine), about a third of its tonnage, and the page showed 14
 * of its 21 lines. Here the project's own lines are the starting point: every one lands in a group, and the
 * dictionary only decides which.
 */

export type CommodityGroupKey = CommodityCategory | 'other';
export interface CommodityGroup<T> { key: CommodityGroupKey; label: string; items: T[] }

/** Heads the lines whose commodity the dictionary does not carry. */
export const OTHER_GROUP_LABEL = 'Other';

const BY_ID = new Map(COMMODITIES.map((c) => [c.id, c]));
const BY_NAME = new Map(COMMODITIES.map((c) => [c.name.toLowerCase(), c]));

/**
 * The weight band of a project line: the dictionary's, found by id and then by display name (old projects carry
 * ids a broken regex mangled, e.g. "vcutioshltr" for Evacuation Shelter). Null when the dictionary does not
 * carry the commodity.
 */
export function bandOfLine(line: { commodityId: string; name: string }): CommodityCategory | null {
  const def = BY_ID.get(line.commodityId) ?? BY_NAME.get(String(line.name || '').toLowerCase());
  return def ? def.category : null;
}

/**
 * Every line of a project, grouped for its table: the dictionary's bands in order, then the lines the
 * dictionary does not carry. No line is left out. Lines keep the project's own order inside a group; a group
 * with no lines is omitted.
 */
export function groupProjectCommodities<T extends { commodityId: string; name: string }>(commodities: T[] | null | undefined): CommodityGroup<T>[] {
  const buckets = new Map<CommodityGroupKey, T[]>();
  for (const line of commodities || []) {
    const key: CommodityGroupKey = bandOfLine(line) ?? 'other';
    const list = buckets.get(key);
    if (list) list.push(line); else buckets.set(key, [line]);
  }
  const groups: CommodityGroup<T>[] = [];
  for (const key of CATEGORY_ORDER) {
    const items = buckets.get(key);
    if (items) groups.push({ key, label: CATEGORY_LABELS[key], items });
  }
  const other = buckets.get('other');
  if (other) groups.push({ key: 'other', label: OTHER_GROUP_LABEL, items: other });
  return groups;
}
