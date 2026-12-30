import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_GUARD_POLICY,
  type GuardPolicy,
  type GuardPolicyOverride,
} from '@harnesys/contracts';
import { contentGuardBadgeState } from './content-guard-shield';

function policyOf(overrides: GuardPolicyOverride[], enabled = true): GuardPolicy {
  return { ...DEFAULT_GUARD_POLICY, enabled, overrides };
}

describe('contentGuardBadgeState', () => {
  test('organization badge reflects the organization switch', () => {
    expect(contentGuardBadgeState(policyOf([], true))).toBe('protected');
    expect(contentGuardBadgeState(policyOf([], false))).toBeNull();
  });

  test('scoped badges appear only for configured overrides and distinguish enable/disable', () => {
    const agent = { kind: 'agent' as const, agentId: 'a1' };
    const trigger = { kind: 'trigger' as const, triggerId: 'org/t1' };
    const thread = { kind: 'thread' as const, threadId: 'th1' };
    const overrides = [
      { id: 'agent-on', target: agent, patch: { enabled: true } },
      { id: 'trigger-off', target: trigger, patch: { enabled: false } },
      { id: 'thread-patch', target: thread, patch: { threshold: 0.9 } },
    ];
    const orgOn = policyOf(overrides, true);
    expect(contentGuardBadgeState(orgOn, agent)).toBe('protected');
    expect(contentGuardBadgeState(orgOn, trigger)).toBe('disabled');
    expect(contentGuardBadgeState(orgOn, thread)).toBe('protected');
    expect(contentGuardBadgeState(orgOn, { kind: 'thread', threadId: 'other' })).toBeNull();

    const orgOff = policyOf(overrides, false);
    expect(contentGuardBadgeState(orgOff, agent)).toBe('protected');
    expect(contentGuardBadgeState(orgOff, trigger)).toBeNull();
    expect(contentGuardBadgeState(orgOff, thread)).toBeNull();
  });
});
