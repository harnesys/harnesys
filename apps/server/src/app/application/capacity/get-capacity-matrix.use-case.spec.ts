import { describe, expect, test } from 'bun:test';
import type { CapacityEntry, CapacityScopeKind } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { LlmModel } from '../../domain/provider/llm-provider.port.ts';
import {
  agent,
  board,
  FakeAdmission,
  FakeAgents,
  FakeBoards,
  FakeConcurrency,
  FakeModels,
  FakeOrgStore,
  FakeProviders,
  FakeSettings,
  model,
  ORG_ID,
  provider,
  usage,
} from './capacity.fakes.ts';
import { GetCapacityMatrixUseCase } from './get-capacity-matrix.use-case.ts';

const reader: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: ORG_ID,
  capabilities: ['org.read'],
  isHostAdmin: false,
};

function useCase(input: {
  orgLimit?: number | null;
  boards?: ReturnType<typeof board>[];
  agents?: ReturnType<typeof agent>[];
  providers?: ReturnType<typeof provider>[];
  models?: ReturnType<typeof model>[];
  admission?: ReturnType<typeof usage>;
  snapshot?: { provider: Map<string, number>; model: Map<string, number> };
}) {
  const boards = input.boards ?? [board()];
  const providerRows = input.providers ?? [provider()];
  const modelRows = input.models ?? [model()];
  const modelsByProvider = new Map<string, LlmModel[]>(
    providerRows.map((row) => [row.id, modelRows]),
  );
  return new GetCapacityMatrixUseCase(
    new FakeSettings(input.orgLimit ?? null),
    new FakeOrgStore(),
    new FakeBoards(boards),
    new FakeAgents(input.agents ?? [agent()]),
    new FakeProviders(providerRows),
    new FakeModels(modelsByProvider),
    new FakeAdmission(input.admission ?? usage()),
    new FakeConcurrency(input.snapshot ?? { provider: new Map(), model: new Map() }),
  );
}

function entryOf(
  items: CapacityEntry[],
  scopeKind: CapacityScopeKind,
  scopeId: string,
): CapacityEntry {
  const found = items.find((entry) => entry.scopeKind === scopeKind && entry.scopeId === scopeId);
  if (found === undefined) {
    throw new Error(`missing ${scopeKind} ${scopeId}`);
  }
  return found;
}

describe('capacity matrix', () => {
  test('lists organization, board, columns, agents, providers and models with owners in that order', async () => {
    const matrix = await useCase({
      orgLimit: 10,
      boards: [
        board({
          maxConcurrentRuns: 4,
          statuses: [
            {
              key: 'doing',
              label: 'Doing',
              category: 'started',
              order: 0,
              isEntry: true,
              maxConcurrentRuns: 2,
            },
          ],
        }),
      ],
    }).execute({ orgId: ORG_ID, principal: reader });
    expect(matrix.items.map((entry) => entry.scopeKind)).toEqual([
      'organization',
      'board',
      'column',
      'agent',
      'provider',
      'model',
    ]);
    expect(matrix.items[0]?.owner).toEqual({ kind: 'organization', id: ORG_ID, label: 'Acme' });
    expect(matrix.items[2]?.scopeId).toBe('board-1:doing');
    expect(matrix.items[2]?.owner).toEqual({
      kind: 'column',
      id: 'board-1:doing',
      label: 'Delivery / Doing',
    });
  });

  test('reports configured limits and usage per owner', async () => {
    const matrix = await useCase({ orgLimit: 5 }).execute({ orgId: ORG_ID, principal: reader });
    const organization = entryOf(matrix.items, 'organization', ORG_ID);
    const boardEntry = entryOf(matrix.items, 'board', 'board-1');
    const columnEntry = entryOf(matrix.items, 'column', 'board-1:doing');
    const agentEntry = entryOf(matrix.items, 'agent', 'agent-1');
    expect(organization).toMatchObject({ scale: 'runs', limit: 5, usage: 3, queued: 1 });
    expect(boardEntry).toMatchObject({ limit: null, usage: 2, queued: 0 });
    expect(columnEntry).toMatchObject({ limit: null, usage: 2, queued: 0 });
    expect(agentEntry).toMatchObject({ limit: 2, usage: 1, queued: 0 });
  });

  test('flags a scope as overLimit when its usage has reached the limit', async () => {
    const matrix = await useCase({
      orgLimit: 3,
      boards: [board({ maxConcurrentRuns: 2 })],
    }).execute({ orgId: ORG_ID, principal: reader });
    expect(entryOf(matrix.items, 'organization', ORG_ID).overLimit).toBe(true);
    expect(entryOf(matrix.items, 'board', 'board-1').overLimit).toBe(true);
    expect(entryOf(matrix.items, 'column', 'board-1:doing').overLimit).toBe(false);
  });

  test('reads llm usage from the concurrency snapshot by provider name and provider:model', async () => {
    const matrix = await useCase({
      snapshot: {
        provider: new Map([['openrouter', 4]]),
        model: new Map([['openrouter:gpt', 2]]),
      },
    }).execute({ orgId: ORG_ID, principal: reader });
    const providerEntry = entryOf(matrix.items, 'provider', 'provider-1');
    const modelEntry = entryOf(matrix.items, 'model', 'model-1');
    expect(providerEntry).toMatchObject({
      scale: 'llm',
      limit: 4,
      usage: 4,
      queued: 0,
      overLimit: true,
    });
    expect(modelEntry).toMatchObject({
      scale: 'llm',
      limit: 2,
      usage: 2,
      queued: 0,
      overLimit: true,
    });
  });

  test('refuses a principal without org.read', async () => {
    const matrix = useCase({});
    await expect(
      matrix.execute({
        orgId: ORG_ID,
        principal: {
          kind: 'user',
          userId: 'user-2',
          orgId: ORG_ID,
          capabilities: [],
          isHostAdmin: false,
        },
      }),
    ).rejects.toThrow('org.read capability is required');
  });
});
