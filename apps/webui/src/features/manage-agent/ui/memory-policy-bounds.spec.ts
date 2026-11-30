import { describe, expect, test } from 'bun:test';
import { clampPolicyNumber } from './memory-policy-bounds';

describe('clampPolicyNumber', () => {
  test('keeps fractional promotion confidence within the 0..1 bounds', () => {
    expect(clampPolicyNumber('promoteConfidence', 0.7)).toBe(0.7);
    expect(clampPolicyNumber('promoteConfidence', 1.5)).toBe(1);
    expect(clampPolicyNumber('promoteConfidence', -0.2)).toBe(0);
  });
});
