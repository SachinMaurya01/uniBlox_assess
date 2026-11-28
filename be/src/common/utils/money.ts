const assertNonNegativeInteger = (value: number, label: string): void => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer`);
  }
};

const assertPositiveInteger = (value: number, label: string): void => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive safe integer`);
  }
};

export const calculateLineTotalCents = (unitPriceCents: number, quantity: number): number => {
  assertNonNegativeInteger(unitPriceCents, 'unitPriceCents');
  assertPositiveInteger(quantity, 'quantity');

  const lineTotal = BigInt(unitPriceCents) * BigInt(quantity);
  if (lineTotal > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('line total exceeds the safe integer range');
  }
  return Number(lineTotal);
};

export const sumCents = (values: readonly number[]): number => {
  const total = values.reduce((accumulator, value) => {
    assertNonNegativeInteger(value, 'amount');
    return accumulator + BigInt(value);
  }, 0n);

  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('sum exceeds the safe integer range');
  }
  return Number(total);
};

export const calculateDiscountCents = (subtotalCents: number, discountPercent: number): number => {
  assertNonNegativeInteger(subtotalCents, 'subtotalCents');
  if (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 100) {
    throw new RangeError('discountPercent must be an integer between 1 and 100');
  }

  const discount = (BigInt(subtotalCents) * BigInt(discountPercent)) / 100n;
  return Number(discount > BigInt(subtotalCents) ? BigInt(subtotalCents) : discount);
};

export const calculateTotalCents = (subtotalCents: number, discountCents: number): number => {
  assertNonNegativeInteger(subtotalCents, 'subtotalCents');
  assertNonNegativeInteger(discountCents, 'discountCents');

  if (discountCents > subtotalCents) {
    throw new RangeError('discount cannot exceed subtotal');
  }
  return subtotalCents - discountCents;
};
