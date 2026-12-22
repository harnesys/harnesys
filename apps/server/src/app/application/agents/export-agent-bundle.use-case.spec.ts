import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { ExportAgentBundleUseCase } from './export-agent-bundle.use-case.ts';

const NOW = '2026-12-20T00:00:00.000Z';
const ORG = 'org-1';

function record(overrides: Partial<AgentRecord> & Pick<AgentRecord, 'id' | 'name'>): AgentRecord {
  return {
    orgId: ORG,
    role: 'lead',
    instructions: 'do work',
    budgetUsdDaily: null,
    level: overrides.parentId ? 'delegate' : 'top',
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
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function useCase(records: AgentRecord[]): ExportAgentBundleUseCase {
  return new ExportAgentBundleUseCase(
    {
      list: async () => records,
      findById: async (_orgId: string, id: string) => records.find((item) => item.id === id),
    } as never,
    {
      list: async () => [{ id: 'src-1', name: 'repo' }],
    } as never,
    {
      list: async () => [{ id: 'profile-1', name: 'Remote' }],
    } as never,
    {
      list: async () => [{ id: 'dep-1', name: 'Core' }],
    } as never,
    {
      list: () => [
        {
          name: 'alpha',
          description: 'Alpha skill',
          origin: { kind: 'org' },
          canDelete: true,
          canUpdate: false,
          loadable: true,
        },
      ],
      exportSkill: (_orgId: string, name: string) =>
        name === 'alpha'
          ? {
              files: [
                { path: 'SKILL.md', content: '---\nname: alpha\ndescription: Alpha\n---\n' },
                { path: 'references/guide.md', content: 'Guide' },
              ],
            }
          : null,
    } as never,
    {
      listConfig: () => ({
        servers: [
          {
            serverId: 'srv',
            enabled: true,
            transport: 'stdio',
            command: 'npx',
            args: ['-y', 'server'],
            env: { KEY: `\${secret:KEY}` },
            connected: false,
            toolCount: 0,
            origin: { kind: 'org' },
          },
          {
            serverId: 'unused',
            enabled: true,
            transport: 'http',
            url: 'https://example.test',
            connected: false,
            toolCount: 0,
            origin: { kind: 'org' },
          },
        ],
      }),
    } as never,
    { bundledSkillNames: () => ['builtin-skill'] } as never,
  );
}

describe('ExportAgentBundleUseCase', () => {
  test('exports full config with subagents, skills, sources and MCP definitions', async () => {
    const records = [
      record({
        id: 'root-1',
        name: 'Root',
        instructions: 'Root prompt',
        config: {
          graphJson: { nodes: { n: { kind: 'model' } }, edges: [] },
          color: 'blue',
          __evalLab: { ephemeral: true },
        },
        hooks: [{ event: 'Stop', handler: { type: 'prompt', prompt: 'done' } }],
        skills: ['alpha'],
        mcpServers: ['srv'],
        enabledPlugins: { plugin: true },
        secretNames: ['TOKEN'],
        defaultModeId: 'review',
        sharedSourceIds: ['src-1'],
        sourceLevels: { 'src-1': 'edit' },
        executionProfileId: 'profile-1',
        departmentId: 'dep-1',
        defaultWorkspaceRef: { kind: 'source', sourceId: 'src-1', subpath: 'apps' },
      }),
      record({
        id: 'child-1',
        name: 'Child',
        parentId: 'root-1',
        role: 'helper',
        skills: ['alpha'],
      }),
    ];
    const bundle = await useCase(records).execute({ orgId: ORG, agentId: 'root-1' });
    expect(bundle.agent.name).toBe('Root');
    expect(bundle.agent.instructions).toBe('Root prompt');
    expect(bundle.agent.config.graphJson).toBeDefined();
    expect(bundle.agent.config.__evalLab).toBeUndefined();
    expect(bundle.agent.hooks).toHaveLength(1);
    expect(bundle.agent.enabledPlugins).toEqual({ plugin: true });
    expect(bundle.agent.secretNames).toEqual(['TOKEN']);
    expect(bundle.agent.defaultModeId).toBe('review');
    expect(bundle.agent.sources).toEqual([
      { id: 'src-1', name: 'repo', shared: true, level: 'edit' },
    ]);
    expect(bundle.agent.executionProfile).toEqual({ id: 'profile-1', name: 'Remote' });
    expect(bundle.agent.departmentName).toBe('Core');
    expect(bundle.agent.sourceAgentId).toBe('root-1');
    expect(bundle.agent.subagents).toHaveLength(1);
    expect(bundle.agent.subagents[0]?.name).toBe('Child');
    expect(bundle.skills).toHaveLength(1);
    expect(bundle.skills[0]?.files.map((file) => file.path)).toContain('SKILL.md');
    expect(bundle.mcpServers).toEqual([
      {
        serverId: 'srv',
        enabled: true,
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'server'],
        env: { KEY: `\${secret:KEY}` },
      },
    ]);
  });
});
