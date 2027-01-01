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
    'guardsJson',
    'guards',
  ])('rejects config.%s', (key) => {
    expect(() => buildConfigPatch(agentOf(), { config: { [key]: {} } })).toThrow(
      /owner-only|permissions|guards/,
    );
  });

  test('rejects a marker override that would widen packs', () => {
    expect(() =>
      buildConfigPatch(agentOf(), {
        config: { capabilitiesJson: {}, capabilitiesExplicit: false },
      }),
    ).toThrow(/owner-only/);
  });

  test('names the real owner-only path for graph and capability config keys', () => {
    expect(() => buildConfigPatch(agentOf(), { config: { graphJson: {} } })).toThrow(
      'pass graph at creation with agents_create or edit it in the project UI',
    );
    expect(() => buildConfigPatch(agentOf(), { config: { toolsJson: [] } })).toThrow(
      'use agent_change_set (changes.tools) or the project UI',
    );
    expect(() => buildConfigPatch(agentOf(), { config: { capabilitiesJson: {} } })).toThrow(
      'use the project UI',
    );
    expect(() => buildConfigPatch(agentOf(), { config: { budget: { maxSteps: 11 } } })).toThrow(
      'use agent_change_set (changes.budget) or the project UI',
    );
    expect(() =>
      buildConfigPatch(agentOf(), { config: { exposure: { default: 'deferred' } } }),
    ).toThrow('use agent_change_set (changes.exposure) or the project UI');
  });

  test('stores a tools replacement as canonical toolsJson', () => {
    const patch = buildConfigPatch(agentOf(), { tools: ['read_file'] });
    expect(patch?.toolsJson).toEqual(['read_file']);
  });

  test('stores guards as guardsJson and rejects invalid rules', () => {
    const patch = buildConfigPatch(agentOf(), {
      guards: [{ id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny' }],
    });
    expect(patch?.guardsJson).toEqual([
      { id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny' },
    ]);
    expect(() => buildConfigPatch(agentOf(), { guards: [{ tool: '', decision: 'deny' }] })).toThrow(
      'guards[0].tool is required',
    );
  });
});
