import { describe, expect, test } from 'bun:test';
import type { AgentPresetBody } from '@harnesys/contracts';
import { FakePresetStore } from './preset-library.fakes.ts';
import { SavePresetUseCase } from './save-preset.use-case.ts';

const agentBody: AgentPresetBody = {
  agent: {
    name: 'Coder',
    role: 'Engineer',
    instructions: 'write code',
    config: { toolsJson: ['read_file'] },
    hooks: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    sources: [],
    secretNames: [],
    subagents: [],
  },
  skills: [],
  mcpServers: [],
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
          kind: 'board',
          id: 'local/thing',
          name: 'Thing',
          body: {
            name: 'Board',
            statuses: [],
            rules: [],
            references: {
              actors: [],
              agents: [],
              labels: [],
              departments: [],
              executionProfiles: [],
            },
            maxRunsPerStatus: 1,
            maxConcurrentRuns: null,
          },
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

  test('round-trips the full agent body and normalizes the root agent name', async () => {
    const store = new FakePresetStore();
    const useCase = new SavePresetUseCase(store);
    const saved = await useCase.execute({
      body: {
        kind: 'agent',
        id: 'local/coder',
        name: 'Coder Prime',
        description: 'my coder',
        tags: ['dev'],
        body: agentBody,
      },
    });
    if (saved.kind !== 'agent') {
      throw new Error('expected an agent preset');
    }
    expect(saved.name).toBe('Coder Prime');
    expect(saved.body.agent.name).toBe('Coder Prime');
    expect(saved.body.agent.config.toolsJson).toEqual(['read_file']);
    const loaded = await store.get('agent', 'local/coder');
    if (loaded?.kind !== 'agent') {
      throw new Error('expected a loaded agent preset');
    }
    expect(loaded.body).toEqual(saved.body);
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
});
