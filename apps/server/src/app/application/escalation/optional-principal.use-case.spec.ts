import { describe, expect, test } from 'bun:test';
import type { Principal } from '../../domain/identity/principal.ts';
import { CreateEscalationPolicyUseCase } from './create-escalation-policy.use-case.ts';
import { ListEscalationPoliciesUseCase } from './list-escalation-policies.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function principal(capabilities: string[]): Principal {
  return { kind: 'user', userId: 'admin-session', orgId: ORG, capabilities, isHostAdmin: false };
}

function policy() {
  return {
    id: '0b5f3c1e-1f5b-4d8e-9a43-3f6f4a2b1c0d',
    orgId: ORG,
    departmentId: null,
    name: 'Unassigned',
    event: 'issue.unassigned' as const,
    enabled: true,
    effectiveFrom: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    steps: [],
  };
}

describe('escalation use cases optional principal', () => {
  test('REST create still requires org.update', async () => {
    const calls: unknown[] = [];
    const service = {
      create: async (...args: unknown[]) => {
        calls.push(args);
        return policy();
      },
    } as never;
    const useCase = new CreateEscalationPolicyUseCase(service);
    await expect(
      useCase.execute({
        principal: principal(['desk.read']),
        orgId: ORG,
        body: { name: 'Unassigned', event: 'issue.unassigned', enabled: true, steps: [] },
      }),
    ).rejects.toThrow('org.update capability is required');
    expect(calls).toEqual([]);
  });

  test('trusted create omits the principal', async () => {
    const calls: unknown[] = [];
    const service = {
      create: async (orgId: string, body: unknown) => {
        calls.push({ orgId, body });
        return policy();
      },
    } as never;
    const useCase = new CreateEscalationPolicyUseCase(service);
    const result = await useCase.execute({
      orgId: ORG,
      body: { name: 'Unassigned', event: 'issue.unassigned', enabled: true, steps: [] },
    });
    expect(result.id).toBe(policy().id);
    expect(calls).toEqual([
      {
        orgId: ORG,
        body: { name: 'Unassigned', event: 'issue.unassigned', enabled: true, steps: [] },
      },
    ]);
  });

  test('REST list still requires desk.read', async () => {
    const useCase = new ListEscalationPoliciesUseCase({
      listWithDefaults: async () => [policy()],
    } as never);
    await expect(useCase.execute({ principal: principal([]), orgId: ORG })).rejects.toThrow(
      'desk.read capability is required',
    );
    expect(await useCase.execute({ orgId: ORG })).toEqual({ items: [policy()] });
  });
});
