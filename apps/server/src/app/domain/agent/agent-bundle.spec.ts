import { describe, expect, test } from 'bun:test';
import type { AgentBundle, AgentBundleAgent } from '@harnesys/contracts';
import { AGENT_BUNDLE_FORMAT_VERSION, AGENT_BUNDLE_KIND } from '@harnesys/contracts';
import {
  bundleAgentEntries,
  bundleConfigForExport,
  bundleSkillNamesOf,
  referencedMcpServersOf,
} from './agent-bundle.ts';
import { collectBundleRequirements } from './agent-bundle-requirements.ts';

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
    skills: [],
    mcpServers: [],
  };
}

describe('agent bundle helpers', () => {
  test('walks subagents with readable paths and validates limits', () => {
    const child = node({ name: 'Helper', sourceAgentId: 'child-1' });
    const entries = bundleAgentEntries(node({ subagents: [child] }));
    expect(entries.map((entry) => entry.path)).toEqual(['Root', 'Root / Helper']);

    let deep = node({ name: 'L8' });
    for (let index = 7; index >= 0; index -= 1) {
      deep = node({ name: `L${index}`, subagents: [deep] });
    }
    expect(() => bundleAgentEntries(deep)).toThrow(/max depth/);
  });

  test('collects config and mode skill references', () => {
    expect(
      bundleSkillNamesOf(
        node({
          skills: ['alpha'],
          config: { modesJson: [{ id: 'review', skills: ['beta', 'alpha'] }] },
        }),
      ).sort(),
    ).toEqual(['alpha', 'beta']);
  });

  test('collects hook mcp servers and strips forbidden config keys', () => {
    expect(
      referencedMcpServersOf(
        node({
          mcpServers: ['srv'],
          hooks: [
            {
              event: 'PreToolUse',
              handler: { type: 'mcp_tool', server: 'hook-srv', tool: 'run' },
            },
          ],
        }),
      ).sort(),
    ).toEqual(['hook-srv', 'srv']);
    expect(bundleConfigForExport({ color: 'blue', __evalLab: { ephemeral: true } })).toEqual({
      color: 'blue',
    });
  });

  test('collects dependencies from the whole tree and deduplicates', () => {
    const child = node({
      name: 'Child',
      skills: ['alpha'],
      subagents: [],
    });
    const root = node({
      skills: ['alpha', 'acme:skill'],
      mcpServers: ['mcp-ready'],
      enabledPlugins: { plugin: true, off: false },
      secretNames: ['TOKEN'],
      config: { notes: `\${var:BASE_URL}` },
      defaultModeId: 'review',
      sources: [{ id: 'src-1', name: 'repo', shared: true, level: 'edit' }],
      executionProfile: { id: 'profile-1', name: 'Remote' },
      departmentName: 'Core',
      subagents: [child],
    });
    const bundle: AgentBundle = {
      ...bundleOf(root),
      mcpServers: [
        {
          serverId: 'mcp-ready',
          transport: 'stdio',
          command: 'npx',
          env: { API_KEY: `\${secret:MCP_KEY}` },
        },
      ],
    };
    const requirements = collectBundleRequirements(bundle, bundleAgentEntries(root));
    const byKey = new Map(requirements.map((requirement) => [requirement.key, requirement]));
    expect(byKey.get('skill:alpha')?.requiredBy).toEqual(['Root', 'Root / Child']);
    expect(byKey.get('plugin:acme')?.kind).toBe('plugin');
    expect(byKey.get('plugin:plugin')?.kind).toBe('plugin');
    expect(byKey.has('plugin:off')).toBe(false);
    expect(byKey.get('mcp:mcp-ready')?.mcpServer?.serverId).toBe('mcp-ready');
    expect(byKey.get('secret:secret:TOKEN')?.name).toBe('secret:TOKEN');
    expect(byKey.get('secret:secret:MCP_KEY')?.name).toBe('secret:MCP_KEY');
    expect(byKey.get('secret:var:BASE_URL')?.name).toBe('var:BASE_URL');
    expect(byKey.get('source:src-1')?.sourceRef?.name).toBe('repo');
    expect(byKey.get('mode:review')?.kind).toBe('mode');
    expect(byKey.get('executionProfile:profile-1')?.name).toBe('Remote');
    expect(byKey.get('department:core')?.name).toBe('Core');
  });
});
