import { timingSafeEqualStrings } from './timing-safe';

describe('timingSafeEqualStrings', () => {
  it('matches identical strings', () => {
    expect(timingSafeEqualStrings('secret-key', 'secret-key')).toBe(true);
  });

  it('rejects different strings', () => {
    expect(timingSafeEqualStrings('secret-key', 'secret-kez')).toBe(false);
  });

  it('rejects different lengths', () => {
    expect(timingSafeEqualStrings('secret-key', 'secret-key-longer')).toBe(false);
  });
});
