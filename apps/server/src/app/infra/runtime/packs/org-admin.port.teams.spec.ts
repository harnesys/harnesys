import { describe, expect, test } from 'bun:test';
import type { TeamBootstrapResult } from '@harnesys/contracts';
import { TeamBootstrapBodySchema } from '@harnesys/contracts';
import { AGENT, actor, harness, ORG, SCOPE, useCases } from './org-admin.port.fixture.ts';

function body() {
  return TeamBootstrapBodySchema.parse({
    idempotencyKey: 'bootstrap-key',
    name: 'Alpha',
    agents: [{ key: 'lead', name: 'Lead', role: 'lead', instructions: 'Lead', modelId: 'model-1' }],
    board: {
      name: 'Alpha board',
      statuses: [
        { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
        { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
      ],
      rules: [],
    },
  });
}

describe('OrgAdminPackPort team bootstrap', () => {
  test('asserts the acting agent and delegates with the live actor agent id', async () => {
    const calls: unknown[] = [];
    const result = {
      idempotencyKey: 'bootstrap-key',
      teamName: 'Alpha',
      mode: 'applied',
      units: [],
      agents: [],
      board: { id: '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d', name: 'Alpha board' },
      policies: [],
      warnings: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    } as TeamBootstrapResult;
    const port = harness({
      useCases: useCases({
        teams: {
          bootstrap: {
            execute: async (input: unknown) => {
              calls.push(input);
              return result;
            },
          },
        },
      }),
    }).port;
    const request = body();
    expect(await port.teamBootstrap(SCOPE, request)).toBe(result);
    expect(calls).toEqual([{ orgId: ORG, body: request, actorAgentId: AGENT }]);
  });

  test('refuses a departed acting agent before the use case runs', async () => {
    const calls: unknown[] = [];
    const port = harness({
      actorRows: [actor({ status: 'departed' })],
      useCases: useCases({
        teams: {
          bootstrap: {
            execute: async (input: unknown) => {
              calls.push(input);
              return {} as TeamBootstrapResult;
            },
          },
        },
      }),
    }).port;
    await expect(port.teamBootstrap(SCOPE, body())).rejects.toThrow('departed');
    expect(calls).toEqual([]);
  });
});
