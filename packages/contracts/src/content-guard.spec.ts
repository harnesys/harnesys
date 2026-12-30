import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_GUARD_POLICY,
  GuardSkipReasonSchema,
  parseGuardPolicy,
  resolveGuardPolicy,
} from './content-guard.ts';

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

describe('resolveGuardPolicy', () => {
  const base = {
    ...DEFAULT_GUARD_POLICY,
    enabled: true,
    mode: 'enforce' as const,
    seams: { ...DEFAULT_GUARD_POLICY.seams },
  };

  test('merges overrides in organization, agent, trigger, thread order', () => {
    const policy = {
      ...base,
      overrides: [
        {
          id: 'agent',
          target: { kind: 'agent' as const, agentId: 'a1' },
          patch: { mode: 'dry_run' as const, seams: { memory_fact: false } },
        },
        {
          id: 'trigger',
          target: { kind: 'trigger' as const, triggerId: 't1' },
          patch: { seams: { tool_output: false, trigger_event: false } },
        },
        {
          id: 'thread',
          target: { kind: 'thread' as const, threadId: 'th1' },
          patch: { onHit: 'quarantine' as const },
        },
      ],
    };
    const resolved = resolveGuardPolicy(policy, {
      agentId: 'a1',
      triggerId: 't1',
      threadId: 'th1',
    });
    expect(resolved.appliedOverrideIds).toEqual(['agent', 'trigger', 'thread']);
    expect(resolved.policy.mode).toBe('dry_run');
    expect(resolved.policy.onHit).toBe('quarantine');
    expect(resolved.policy.seams).toEqual({
      ...base.seams,
      tool_output: false,
      trigger_event: false,
      memory_fact: false,
    });
  });

  test('leaves the policy unchanged when no scope matches', () => {
    const policy = {
      ...base,
      overrides: [
        {
          id: 'agent',
          target: { kind: 'agent' as const, agentId: 'other' },
          patch: { enabled: false },
        },
      ],
    };
    const resolved = resolveGuardPolicy(policy, { agentId: 'a1' });
    expect(resolved.appliedOverrideIds).toEqual([]);
    expect(resolved.policy).toEqual(policy);
  });
});
