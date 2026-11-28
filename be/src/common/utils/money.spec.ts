import {
  calculateDiscountCents,
  calculateLineTotalCents,
  calculateTotalCents,
  sumCents,
} from './money';

describe('money', () => {
  it('calculates line totals using integer cents', () => {
    expect(calculateLineTotalCents(2499, 3)).toBe(7497);
  });

  it('rejects non-positive quantities', () => {
    expect(() => calculateLineTotalCents(100, 0)).toThrow(RangeError);
    expect(() => calculateLineTotalCents(100, -1)).toThrow(RangeError);
    expect(() => calculateLineTotalCents(100, 1.5)).toThrow(RangeError);
  });

  it('rejects negative prices', () => {
    expect(() => calculateLineTotalCents(-1, 1)).toThrow(RangeError);
  });

  it('sums line totals', () => {
    expect(sumCents([7497, 8999, 0])).toBe(16496);
  });

  it('rounds discounts down', () => {
    expect(calculateDiscountCents(999, 10)).toBe(99);
    expect(calculateDiscountCents(5, 10)).toBe(0);
  });

  it('caps discounts at the subtotal', () => {
    expect(calculateDiscountCents(0, 100)).toBe(0);
    expect(calculateDiscountCents(100, 100)).toBe(100);
  });

  it('rejects invalid discount percentages', () => {
    expect(() => calculateDiscountCents(100, 0)).toThrow(RangeError);
    expect(() => calculateDiscountCents(100, 101)).toThrow(RangeError);
    expect(() => calculateDiscountCents(100, 10.5)).toThrow(RangeError);
  });

  it('computes non-negative totals', () => {
    expect(calculateTotalCents(1000, 100)).toBe(900);
    expect(calculateTotalCents(1000, 1000)).toBe(0);
  });

  it('rejects discounts above the subtotal', () => {
    expect(() => calculateTotalCents(100, 101)).toThrow(RangeError);
  });
});
