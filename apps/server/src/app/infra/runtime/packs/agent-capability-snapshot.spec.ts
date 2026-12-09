import { describe, expect, test } from 'bun:test';
import { tool } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type { ModePresetRecord } from '../../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
import { agentCapabilitySnapshotOf } from './agent-capability-snapshot.ts';

class StubPresets extends ModePresetRegistryPort {
  list(): Promise<ModePresetRecord[]> {
    return Promise.resolve([]);
  }
  findById(): Promise<ModePresetRecord | undefined> {
    return Promise.resolve(undefined);
  }
  insert(): Promise<ModePresetRecord> {
    return Promise.reject(new Error('not used'));
  }
  update(): Promise<ModePresetRecord> {
    return Promise.reject(new Error('not used'));
  }
  delete(): Promise<void> {
    return Promise.reject(new Error('not used'));
  }
  ensureSeeded(): Promise<void> {
    return Promise.resolve();
  }
}

function agent(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Genie',
    role: 'worker',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: 'wide',
    defaultRunDirectory: null,
    config: {
      tools: ['a', 'b'],
      modesJson: [
        { id: 'wide', name: 'Wide', tools: ['a', 'b'] },
        { id: 'narrow', name: 'Narrow', tools: ['a'] },
      ],
    },
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function baseRegistry() {
  return new Map([
    ['a', tool('a', { description: 'a', input: { type: 'object' }, execute: () => null })],
    ['b', tool('b', { description: 'b', input: { type: 'object' }, execute: () => null })],
  ]);
}

describe('agentCapabilitySnapshotOf mode profiles', () => {
  test('captures every local mode next to the default capability view', async () => {
    const snapshot = await agentCapabilitySnapshotOf(
      {
        orgId: 'org-1',
        modes: new StubPresets(),
        packRegistrations: () => [],
        baseRegistry,
      },
      agent(),
    );
    const toolsOf = (id: string) =>
      snapshot.modeProfiles
        .find((profile) => profile.id === id)
        ?.tools.map((entry) => entry.name)
        .filter((name) => name !== 'load_tools')
        .sort();
    expect(toolsOf('wide')).toEqual(['a', 'b']);
    expect(toolsOf('narrow')).toEqual(['a']);
    expect(toolsOf('default')).toEqual(['a', 'b']);
  });
});
