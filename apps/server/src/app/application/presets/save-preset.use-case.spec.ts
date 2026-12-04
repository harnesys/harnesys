import { describe, expect, test } from 'bun:test';
import type { AgentPresetBody, TeamPresetBody } from '@harnesys/contracts';
import { FakePresetStore } from './preset-library.fakes.ts';
import { SavePresetUseCase } from './save-preset.use-case.ts';

const agentBody: AgentPresetBody = {
  name: 'Coder',
  role: 'Engineer',
  instructions: 'write code',
};

const singleStatus = {
  key: 'backlog',
  label: 'Backlog',
  category: 'backlog',
  order: 0,
  isEntry: true,
} as const;

const teamBody: TeamPresetBody = {
  roles: [
    {
      roleKey: 'coder',
      name: 'Coder',
      agentRef: 'harnesys/coder',
      budgetUsdDaily: 10,
      requiresModel: true,
    },
  ],
  board: {
    statuses: [
      { key: 'backlog', label: 'Backlog', category: 'backlog', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [],
  },
  digest: { cronDefault: '0 9 * * *', roleKey: 'coder', detail: 'daily' },
};

describe('SavePresetUseCase', () => {
  test('rejects mutating a system preset', async () => {
    const store = new FakePresetStore();
    await store.save({
      id: 'harnesys/coder',
      kind: 'agent',
      origin: 'system',
      version: '1.0.0',
      name: 'Coder',
      body: agentBody,
    });
    const useCase = new SavePresetUseCase(store);
    await expect(
      useCase.execute({
        body: { kind: 'agent', id: 'harnesys/coder', name: 'Coder', body: agentBody },
      }),
    ).rejects.toThrow(/PRESET_IMMUTABLE|system presets are immutable/);
  });

  test('rejects the same id with another kind', async () => {
    const store = new FakePresetStore();
    await store.save({
      id: 'local/thing',
      kind: 'agent',
      origin: 'user',
      version: '1.0.0',
      name: 'Thing',
      body: agentBody,
    });
    const useCase = new SavePresetUseCase(store);
    await expect(
      useCase.execute({
        body: {
          kind: 'team',
          id: 'local/thing',
          name: 'Thing',
          body: { ...teamBody, roles: [] } as TeamPresetBody,
        },
      }),
    ).rejects.toThrow(/PRESET_CONFLICT|taken by another kind/);
  });

  test('rejects the reserved harnesys namespace', async () => {
    const useCase = new SavePresetUseCase(new FakePresetStore());
    await expect(
      useCase.execute({
        body: { kind: 'agent', id: 'harnesys/mine', name: 'Mine', body: agentBody },
      }),
    ).rejects.toThrow(/PRESET_VALIDATION|reserved for system presets/);
  });

  test('round-trips the tools allowlist in the preset body', async () => {
    const store = new FakePresetStore();
    const useCase = new SavePresetUseCase(store);
    const saved = await useCase.execute({
      body: {
        kind: 'agent',
        id: 'local/coder',
        name: 'Coder',
        body: { ...agentBody, tools: ['read_file', 'shell'] },
      },
    });
    if (saved.kind !== 'agent') {
      throw new Error('expected an agent preset');
    }
    expect(saved.body.tools).toEqual(['read_file', 'shell']);
    const loaded = await store.get('agent', 'local/coder');
    if (loaded?.kind !== 'agent') {
      throw new Error('expected a loaded agent preset');
    }
    expect(loaded.body.tools).toEqual(['read_file', 'shell']);
  });

  test('bumps the version on every save', async () => {
    const store = new FakePresetStore();
    const useCase = new SavePresetUseCase(store);
    const first = await useCase.execute({
      body: { kind: 'agent', id: 'local/coder', name: 'Coder', body: agentBody },
    });
    expect(first.version).toBe('1.0.0');
    const second = await useCase.execute({
      body: { kind: 'agent', id: 'local/coder', name: 'Coder', body: agentBody },
    });
    expect(second.version).toBe('1.0.1');
  });

  test('rejects an explicit lower version', async () => {
    const store = new FakePresetStore();
    const useCase = new SavePresetUseCase(store);
    await useCase.execute({
      body: { kind: 'agent', id: 'local/coder', name: 'Coder', body: agentBody, version: '2.0.0' },
    });
    await expect(
      useCase.execute({
        body: {
          kind: 'agent',
          id: 'local/coder',
          name: 'Coder',
          body: agentBody,
          version: '1.9.0',
        },
      }),
    ).rejects.toThrow(/PRESET_CONFLICT|must increase/);
  });

  test('rejects a team preset with a single board status', async () => {
    const store = new FakePresetStore();
    const useCase = new SavePresetUseCase(store);
    await expect(
      useCase.execute({
        body: {
          kind: 'team',
          id: 'local/team',
          name: 'Team',
          body: {
            ...teamBody,
            board: { ...teamBody.board, statuses: [singleStatus] },
          },
        },
      }),
    ).rejects.toThrow(/PRESET_VALIDATION|invalid statuses/);
  });

  test('rejects a rule that assigns an unknown role', async () => {
    const store = new FakePresetStore();
    const useCase = new SavePresetUseCase(store);
    await expect(
      useCase.execute({
        body: {
          kind: 'team',
          id: 'local/team',
          name: 'Team',
          body: {
            ...teamBody,
            board: {
              ...teamBody.board,
              rules: [
                {
                  trigger: { type: 'status_entered', statusKey: 'backlog' },
                  conditions: [],
                  actions: [{ type: 'assign_agent', roleKey: 'ghost' }],
                  position: 0,
                  enabled: true,
                },
              ],
            },
          },
        },
      }),
    ).rejects.toThrow(/PRESET_VALIDATION|unknown role/);
  });
});
