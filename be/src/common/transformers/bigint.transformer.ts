import { ValueTransformer } from 'typeorm';

const toNumber = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new RangeError('bigint value exceeds the safe integer range');
  }
  return parsed;
};

export const bigintTransformer: ValueTransformer = {
  to: (value?: number | null): number | null =>
    value === null || value === undefined ? null : value,
  from: (value?: string | number | null): number | null => toNumber(value),
};
