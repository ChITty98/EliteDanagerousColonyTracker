// Big figures for the dashboard's tiles: three significant figures with a K, M or B, cut off rather than rounded
// up, so a tile never shows a figure that has not been reached yet. 1,032,418 reads "1.03M", 1,499,999 "1.49M",
// 999,999 "999K". Whole-number arithmetic throughout: 1,150,000 must read "1.15M", never "1.14M".
const UNITS: [number, string][] = [[1_000_000_000, 'B'], [1_000_000, 'M'], [1_000, 'K']];

export function compactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.floor(Math.abs(value));
  for (const [size, letter] of UNITS) {
    if (abs < size) continue;
    const decimals = abs < size * 10 ? 2 : abs < size * 100 ? 1 : 0;
    const scale = 10 ** decimals;
    const cut = Math.floor(abs / (size / scale)); // the figure in hundredths, tenths or whole units
    const whole = Math.floor(cut / scale);
    const part = decimals ? `.${String(cut % scale).padStart(decimals, '0')}` : '';
    return `${sign}${whole}${part}${letter}`;
  }
  return `${sign}${abs}`;
}
