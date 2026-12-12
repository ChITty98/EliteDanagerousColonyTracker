// The dashboard tiles' figures: three significant figures, cut off and never rounded up.
// The tonnage tile used to round to a whole million, so it read "1M t" all the way from 1,000,000 to 1,499,999 t.
import { describe, it, expect } from 'vitest';
import { compactNumber } from '../src/features/dashboard/compactNumber.ts';

describe('compactNumber', () => {
  it('leaves small figures alone', () => {
    expect(compactNumber(0)).toBe('0');
    expect(compactNumber(7)).toBe('7');
    expect(compactNumber(999)).toBe('999');
  });
  it('keeps three significant figures across every unit step', () => {
    expect(compactNumber(1_000)).toBe('1.00K');
    expect(compactNumber(12_345)).toBe('12.3K');
    expect(compactNumber(123_456)).toBe('123K');
    expect(compactNumber(999_999)).toBe('999K');
    expect(compactNumber(1_000_000)).toBe('1.00M');
    expect(compactNumber(1_032_418)).toBe('1.03M');
    expect(compactNumber(10_000_000)).toBe('10.0M');
    expect(compactNumber(123_456_789)).toBe('123M');
    expect(compactNumber(1_000_000_000)).toBe('1.00B');
    expect(compactNumber(12_500_000_000)).toBe('12.5B');
  });
  it('cuts off instead of rounding up, so a tile never shows a figure not yet reached', () => {
    expect(compactNumber(1_499_999)).toBe('1.49M');
    expect(compactNumber(1_999_999)).toBe('1.99M');
    expect(compactNumber(9_999_999)).toBe('9.99M');
    expect(compactNumber(99_999_999)).toBe('99.9M');
    expect(compactNumber(999_999_999)).toBe('999M');
  });
  it('moves on every ten thousand tonnes just past a million, where the old tile stood still for half a million', () => {
    const shown = new Set();
    for (let t = 1_000_000; t < 1_500_000; t += 10_000) shown.add(compactNumber(t));
    expect(shown.size).toBe(50);
  });
  it('is exact on figures that sit on a step (no floating-point slip)', () => {
    expect(compactNumber(1_150_000)).toBe('1.15M');
    expect(compactNumber(1_290_000)).toBe('1.29M');
    expect(compactNumber(4_350_000_000)).toBe('4.35B');
    for (let h = 100; h <= 999; h++) expect(compactNumber(h * 10_000)).toBe(`${Math.floor(h / 100)}.${String(h % 100).padStart(2, '0')}M`);
  });
  it('takes fractions, negatives and nonsense without breaking', () => {
    expect(compactNumber(1_032_418.9)).toBe('1.03M');
    expect(compactNumber(-2_500)).toBe('-2.50K');
    expect(compactNumber(NaN)).toBe('0');
    expect(compactNumber(Infinity)).toBe('0');
  });
});
