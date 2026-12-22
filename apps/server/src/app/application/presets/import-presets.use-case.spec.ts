import { describe, expect, test } from 'bun:test';
import type { AgentPresetBody } from '@harnesys/contracts';
import { serializeAgentPresetArchive } from '../../domain/presets/agent-preset-format.ts';
import type { PresetRecord } from '../../domain/presets/preset-library.port.ts';
import { ImportPresetsUseCase } from './import-presets.use-case.ts';
import { FakePresetStore } from './preset-library.fakes.ts';

const agentBody: AgentPresetBody = {
  agent: {
    name: 'Coder',
    role: 'Engineer',
    instructions: 'write code',
    config: {},
    hooks: [],
    skills: ['custom'],
    mcpServers: [],
    enabledPlugins: {},
    sources: [],
    secretNames: [],
    subagents: [],
  },
  skills: [
    {
      name: 'custom',
      files: [{ path: 'SKILL.md', content: '---\nname: custom\ndescription: c\n---\n' }],
    },
  ],
  mcpServers: [],
};

function record(overrides: Partial<PresetRecord> = {}): PresetRecord {
  return {
    id: 'harnesys/coder',
    kind: 'agent',
    origin: 'system',
    version: '1.0.0',
    name: 'Coder',
    description: 'my coder',
    author: 'mike',
    installedFrom: null,
    tags: ['dev'],
    body: agentBody,
    createdAt: '2026-10-20T00:00:00.000Z',
    updatedAt: '2026-10-20T00:00:00.000Z',
    ...overrides,
  };
}

describe('ImportPresetsUseCase', () => {
  test('imports an exported agent preset archive as a user preset', async () => {
    const store = new FakePresetStore();
    const archive = serializeAgentPresetArchive(record());
    const result = await new ImportPresetsUseCase(store).execute({ bytes: archive });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      kind: 'agent',
      id: 'local/coder',
      origin: 'user',
      name: 'Coder',
      description: 'my coder',
      tags: ['dev'],
    });
    const stored = await store.findById('agent', 'local/coder');
    expect(stored?.body).toEqual(agentBody);
    expect(stored?.author).toBe('mike');
    expect(stored?.installedFrom).toBe('file');
  });

  test('rejects an archive older than the stored preset', async () => {
    const store = new FakePresetStore();
    await store.save({
      id: 'local/coder',
      kind: 'agent',
      origin: 'user',
      version: '2.0.0',
      name: 'Coder',
      body: agentBody,
    });
    const archive = serializeAgentPresetArchive(record({ version: '1.0.0' }));
    await expect(new ImportPresetsUseCase(store).execute({ bytes: archive })).rejects.toThrow(
      /PRESET_CONFLICT|older than the stored/,
    );
    expect((await store.findById('agent', 'local/coder'))?.version).toBe('2.0.0');
  });

  test('rejects a file that is neither an agent archive nor a board preset', async () => {
    const store = new FakePresetStore();
    const bytes = new TextEncoder().encode('{"hello":"world"}');
    await expect(new ImportPresetsUseCase(store).execute({ bytes })).rejects.toThrow(
      /board preset file is invalid/,
    );
  });
});
