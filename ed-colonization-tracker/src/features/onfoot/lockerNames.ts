// How a locker is named where room is short (1.94.0): the key-code rows and the map's pins.

/** A locker's name beside its room's: "Industrial Locker 3" is "Locker 3". */
export const shortLocker = (name: string): string => name.replace(/^.*\b(locker\s+\S+)\s*$/i, '$1');

/**
 * The names to show for lockers shown together: each one's short name, except that one which would then read the
 * same as another it could be taken for (`alike`) keeps its full name. A row is ticked and a pin is read by its name,
 * so two that can be confused must never look alike.
 */
export function shortNamesWhere(names: string[], alike: (i: number, j: number) => boolean): string[] {
  const short = names.map((n) => shortLocker(n));
  const key = short.map((s) => s.toUpperCase());
  return short.map((s, i) => (key.some((k, j) => j !== i && k === key[i] && alike(i, j)) ? names[i] : s));
}

/** For the rows of one room: any two of the same short name are told apart. */
export const shortNames = (names: string[]): string[] => shortNamesWhere(names, () => true);
