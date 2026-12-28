import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { DeleteAgentUseCase } from './delete-agent.use-case.ts';

const ORG = 'org-1';

function build() {
  const calls: Array<{ orgId: string; agentId: string; activeRuns: string }> = [];
  const useCase = new DeleteAgentUseCase({
    delete: async (input: { orgId: string; agentId: string; activeRuns: string }) => {
      calls.push(input);
    },
  } as never);
  return { useCase, calls };
}

function viewer(): UserPrincipal {
  return {
    kind: 'user',
    userId: 'viewer-1',
    orgId: ORG,
    capabilities: [...ROLE_PRESETS.viewer],
    isHostAdmin: false,
  };
}

describe('DeleteAgentUseCase', () => {
  test('delegates to the deletion service with the cancel policy', async () => {
    const { useCase, calls } = build();
    await useCase.execute({ orgId: ORG, agentId: 'agent-1' });
    expect(calls).toEqual([{ orgId: ORG, agentId: 'agent-1', activeRuns: 'cancel' }]);
  });

  test('rejects a viewer before deleting data', async () => {
    const { useCase, calls } = build();
    await expect(
      useCase.execute({ orgId: ORG, agentId: 'agent-1', principal: viewer() }),
    ).rejects.toThrow(ForbiddenException);
    expect(calls).toEqual([]);
  });
});
