import { hashRequest } from './request-hash';

describe('hashRequest', () => {
  it('is stable regardless of key order', () => {
    expect(hashRequest({ b: 2, a: 1 })).toBe(hashRequest({ a: 1, b: 2 }));
  });

  it('changes when a value changes', () => {
    expect(hashRequest({ a: 1 })).not.toBe(hashRequest({ a: 2 }));
  });

  it('ignores undefined fields', () => {
    expect(hashRequest({ a: 1, b: undefined })).toBe(hashRequest({ a: 1 }));
  });

  it('produces a 64-character sha256 hex digest', () => {
    expect(hashRequest({ a: 1 })).toMatch(/^[a-f0-9]{64}$/);
  });

  it('distinguishes nested structures', () => {
    expect(hashRequest({ a: { b: 1 } })).not.toBe(hashRequest({ a: { b: 2 } }));
  });
});
