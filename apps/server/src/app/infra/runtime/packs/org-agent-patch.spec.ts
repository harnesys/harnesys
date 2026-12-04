import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { buildConfigPatch } from './org-agent-patch.ts';

function agentOf(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Agent',
    role: 'dev',
    instructions: '',
    modelId: 'model-1',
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
    defaultModeId: null,
    defaultRunDirectory: null,
    config: {},
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('buildConfigPatch owner escapes', () => {
  test.each([
    'capabilitiesJson',
    'capabilities',
    'capabilitiesExplicit',
    'packs',
    'graphJson',
    'graph',
    'modesJson',
    'modes',
    'toolsJson',
    'tools',
    'permissionsJson',
    'permissions',
  ])('rejects config.%s', (key) => {
    expect(() => buildConfigPatch(agentOf(), { config: { [key]: {} } })).toThrow(
      /owner-only|permissions/,
    );
  });

  test('rejects a marker override that would widen packs', () => {
    expect(() =>
      buildConfigPatch(agentOf(), {
        config: { capabilitiesJson: {}, capabilitiesExplicit: false },
      }),
    ).toThrow(/owner-only/);
  });

  test('stores a tools replacement as canonical toolsJson', () => {
    const patch = buildConfigPatch(agentOf(), { tools: ['read_file'] });
    expect(patch?.toolsJson).toEqual(['read_file']);
  });
});
