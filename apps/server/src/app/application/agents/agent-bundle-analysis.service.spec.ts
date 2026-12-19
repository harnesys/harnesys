import { describe, expect, test } from 'bun:test';
import type { AgentBundle, AgentBundleAgent } from '@harnesys/contracts';
import { AGENT_BUNDLE_FORMAT_VERSION, AGENT_BUNDLE_KIND } from '@harnesys/contracts';
import { AgentBundleAnalysisService } from './agent-bundle-analysis.service.ts';

function node(overrides: Partial<AgentBundleAgent> = {}): AgentBundleAgent {
  return {
    name: 'Root',
    role: 'lead',
    instructions: 'work',
    config: {},
    hooks: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    sources: [],
    secretNames: [],
    subagents: [],
    ...overrides,
  };
}

function bundleOf(agent: AgentBundleAgent): AgentBundle {
  return {
    formatVersion: AGENT_BUNDLE_FORMAT_VERSION,
    kind: AGENT_BUNDLE_KIND,
    exportedAt: '2026-12-20T00:00:00.000Z',
    agent,
    skills: [
      {
        name: 'bundled-skill',
        files: [
          { path: 'SKILL.md', content: '---\nname: bundled-skill\ndescription: b\n---\n\nBody.\n' },
        ],
      },
      {
        name: 'conflict-skill',
        files: [
          { path: 'SKILL.md', content: '---\nname: conflict-skill\ndescription: new\n---\n' },
        ],
      },
    ],
    mcpServers: [
      {
        serverId: 'def-mcp',
        transport: 'http',
        url: 'https://mcp.example.test',
      },
    ],
  };
}

function service(): AgentBundleAnalysisService {
  return new AgentBundleAnalysisService(
    {
      execute: async () => ({
        skills: [
          {
            name: 'ready-skill',
            description: 'Ready skill',
            origin: { kind: 'org' },
            canDelete: true,
            canUpdate: false,
            loadable: true,
          },
          {
            name: 'conflict-skill',
            description: 'Conflict skill',
            origin: { kind: 'org' },
            canDelete: true,
            canUpdate: false,
            loadable: true,
          },
          {
            name: 'plugin:installed:skill',
            description: 'Plugin skill',
            origin: { kind: 'plugin', pluginName: 'installed' },
            canDelete: false,
            canUpdate: false,
            loadable: true,
          },
        ],
      }),
    } as never,
    { execute: async () => [{ plugin: { name: 'installed' } }] } as never,
    {
      list: () => [
        { name: 'conflict-skill', origin: { kind: 'org' }, loadable: true },
        { name: 'plugin:installed:skill', origin: { kind: 'plugin' }, loadable: true },
      ],
      exportSkill: () => ({
        files: [{ path: 'SKILL.md', content: 'different' }],
      }),
    } as never,
    {
      listConfig: () => ({
        servers: [{ serverId: 'ready-mcp', origin: { kind: 'org' } }],
      }),
    } as never,
    { listKeys: async () => ['secret:READY'] } as never,
    { list: async () => [{ id: 'target-src', name: 'repo' }] } as never,
    { list: async () => [{ id: 'target-profile', name: 'Remote' }] } as never,
    { list: async () => [{ id: 'target-dep', name: 'Core' }] } as never,
    { list: async () => [{ id: 'present-mode' }] } as never,
    {} as never,
    { get: () => ({ id: 'host-1' }) } as never,
  );
}

describe('AgentBundleAnalysisService', () => {
  test('reports ready, bundled, missing and conflicting dependencies with actions', async () => {
    const child = node({
      name: 'Child',
      defaultModeId: 'missing-mode',
      departmentName: 'Missing Unit',
      hooks: [
        {
          event: 'Stop',
          handler: { type: 'agent', agentId: 'external-agent', prompt: 'summarize' },
        },
      ],
    });
    const root = node({
      skills: [
        'ready-skill',
        'bundled-skill',
        'conflict-skill',
        'search-me',
        'plugin:installed:skill',
      ],
      mcpServers: ['ready-mcp', 'def-mcp', 'missing-mcp', 'plugin:missing:srv'],
      enabledPlugins: { installed: true, missingPlugin: true },
      secretNames: ['READY', 'MISSING'],
      config: { note: `\${var:VAR_MISSING}` },
      defaultModeId: 'present-mode',
      sources: [
        { id: 'old-src', name: 'repo', shared: true, level: 'edit' },
        { id: 'gone-src', name: 'gone', shared: true },
      ],
      executionProfile: { id: 'old-profile', name: 'Remote' },
      departmentName: 'Core',
      subagents: [child],
    });
    const result = await service().analyze('org-1', bundleOf(root));
    const byKey = new Map(result.dependencies.map((dep) => [`${dep.kind}:${dep.name}`, dep]));
    expect(result.bundle.agentCount).toBe(2);
    expect(result.bundle.subagentCount).toBe(1);
    expect(result.bundle.bundledSkillCount).toBe(2);
    expect(byKey.get('skill:ready-skill')?.status).toBe('ready');
    expect(byKey.get('skill:bundled-skill')).toMatchObject({
      status: 'bundled',
      action: 'install-bundled',
      requiredBy: ['Root'],
    });
    expect(byKey.get('skill:conflict-skill')).toMatchObject({
      status: 'conflict',
      action: 'resolve-skill-conflict',
    });
    expect(byKey.get('skill:search-me')).toMatchObject({
      status: 'missing',
      action: 'search-skill',
    });
    expect(byKey.get('mcp:ready-mcp')?.status).toBe('ready');
    expect(byKey.get('mcp:def-mcp')).toMatchObject({
      status: 'missing',
      action: 'configure-mcp',
      mcpServer: { serverId: 'def-mcp' },
    });
    expect(byKey.get('mcp:missing-mcp')).toMatchObject({
      status: 'missing',
      action: 'configure-mcp',
    });
    expect(byKey.get('plugin:installed')?.status).toBe('ready');
    expect(byKey.get('plugin:missingPlugin')).toMatchObject({
      status: 'missing',
      action: 'install-plugin',
    });
    expect(byKey.get('plugin:missing')?.status).toBe('missing');
    expect(byKey.get('secret:secret:READY')?.status).toBe('ready');
    expect(byKey.get('secret:secret:MISSING')?.status).toBe('missing');
    expect(byKey.get('secret:var:VAR_MISSING')?.status).toBe('missing');
    expect(byKey.get('source:repo')?.status).toBe('ready');
    expect(byKey.get('source:gone')).toMatchObject({
      status: 'missing',
      action: 'attach-source',
    });
    expect(byKey.get('mode:present-mode')?.status).toBe('ready');
    expect(byKey.get('mode:missing-mode')?.status).toBe('missing');
    expect(byKey.get('executionProfile:Remote')?.status).toBe('ready');
    expect(byKey.get('department:Core')?.status).toBe('ready');
    expect(byKey.get('department:Missing Unit')?.status).toBe('missing');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('external-agent');
  });
});
