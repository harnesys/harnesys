import { describe, expect, test } from 'bun:test';
import { DEFAULT_GUARD_POLICY, GuardSkipReasonSchema, parseGuardPolicy } from './content-guard.ts';

describe('parseGuardPolicy', () => {
  test('returns the disabled default for empty or broken values', () => {
    expect(parseGuardPolicy(undefined)).toEqual(DEFAULT_GUARD_POLICY);
    expect(parseGuardPolicy('nonsense')).toEqual(DEFAULT_GUARD_POLICY);
    expect(parseGuardPolicy({ threshold: 'high' })).toEqual(DEFAULT_GUARD_POLICY);
  });

  test('merges stored fields over the defaults', () => {
    const policy = parseGuardPolicy({ enabled: true, threshold: 0.9 });
    expect(policy.enabled).toBe(true);
    expect(policy.threshold).toBe(0.9);
    expect(policy.mode).toBe('dry_run');
    expect(policy.seams.tool_output).toBe(true);
  });

  test('rejects unknown fields instead of silently accepting them', () => {
    expect(parseGuardPolicy({ enabled: true, onHit: 'block' })).toEqual(DEFAULT_GUARD_POLICY);
    expect(parseGuardPolicy({ enabled: true, mode: 'auto' })).toEqual(DEFAULT_GUARD_POLICY);
  });
});

describe('GuardSkipReasonSchema', () => {
  test('only accepts reasons the guard can actually record or report', () => {
    expect(GuardSkipReasonSchema.options).toEqual([
      'seam_off',
      'no_model',
      'budget',
      'timeout',
      'invalid',
    ]);
  });
});
