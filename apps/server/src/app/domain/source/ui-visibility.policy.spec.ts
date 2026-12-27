import { describe, expect, test } from 'bun:test';
import { canUseHostVisibility } from './ui-visibility.policy.ts';

describe('canUseHostVisibility', () => {
  test('only host-bound sources can be host-only', () => {
    expect(canUseHostVisibility({ kind: 'host-bound' })).toBe(true);
    expect(canUseHostVisibility({ kind: 'ssh' })).toBe(false);
    expect(canUseHostVisibility({ kind: 'addon-cloud' })).toBe(false);
  });
});
