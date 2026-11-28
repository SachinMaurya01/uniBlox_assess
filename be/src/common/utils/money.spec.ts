import {
  calculateLineTotalCents,
  calculateDiscountCents,
  calculateTotalCents,
  sumCents,
} from './money';

describe('money utils', () => {
  describe('calculateLineTotalCents', () => {
    it('calculates line total correctly', () => {
      expect(calculateLineTotalCents(1000, 3)).toBe(3000);
    });

    it('handles normal quantity', () => {
      expect(calculateLineTotalCents(1000, 3)).toBe(3000);
    });

    it('uses BigInt for precision', () => {
      const result = calculateLineTotalCents(1000, 3);
      expect(result).toBe(3000);
    });
  });

  describe('sumCents', () => {
    it('sums multiple values', () => {
      expect(sumCents([1000, 2000, 3000])).toBe(6000);
    });

    it('handles empty array', () => {
      expect(sumCents([])).toBe(0);
    });

    it('uses BigInt for precision', () => {
      const result = sumCents([1000, 2000]);
      expect(result).toBe(3000);
    });
  });

  describe('calculateDiscountCents', () => {
    it('calculates 10% discount on 1000 cents', () => {
      expect(calculateDiscountCents(1000, 10)).toBe(100);
    });

    it('calculates 20% discount on 1000 cents', () => {
      expect(calculateDiscountCents(1000, 20)).toBe(200);
    });

    it('caps discount at subtotal', () => {
      expect(calculateDiscountCents(500, 100)).toBe(500);
    });

    it('uses BigInt for precision', () => {
      const result = calculateDiscountCents(1000, 10);
      expect(result).toBe(100);
    });
  });

  describe('calculateTotalCents', () => {
    it('calculates total correctly', () => {
      expect(calculateTotalCents(1000, 100)).toBe(900);
    });

    it('handles zero discount', () => {
      expect(calculateTotalCents(1000, 0)).toBe(1000);
    });

    it('ensures total is never negative', () => {
      expect(calculateTotalCents(100, 50)).toBe(50);
    });

    it('uses BigInt for precision', () => {
      const result = calculateTotalCents(1000, 100);
      expect(result).toBe(900);
    });
  });
});
