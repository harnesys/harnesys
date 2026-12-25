import { describe, expect, test } from 'bun:test';
import type { PackCatalogEntry } from '@harnesys/contracts';
import type { AgentCapabilitiesView } from '@harnesys/studio-shared';
import type { ExplainEntry } from 'harnesys';
import {
  buildToolAllowlist,
  canToggleTool,
  missingRequestedToolNames,
} from './agent-tool-allowlist';
import { seedToolAllowlist, toggleToolInAllowlist } from './agent-tool-selection';

function pack(name: string, tools: string[]): PackCatalogEntry {
  return {
    name,
    version: '1.0.0',
    description: '',
    hasSettings: false,
    tools: tools.map((tool) => ({ name: tool, description: `${tool} description` })),
    skills: [],
  };
}

function entry(parts: Partial<ExplainEntry>): ExplainEntry {
  return {
    item: 'read',
    kind: 'tool',
    source: 'pack:files',
    status: 'granted',
    reason: '',
    ...parts,
  };
}

describe('agent tool allowlist host and MCP entries', () => {
  test('choose-tools seeding uses the full effective registry, not pack catalog grants', () => {
    const seeded = seedToolAllowlist({
      catalog: [
        pack('core', ['ask_user']),
        pack('files', ['read', 'write']),
        pack('shell', ['run']),
      ],
      capabilities: { files: {}, shell: {} },
      effective: ['read', 'threads_history', 'mcp__plugin_demo_tools__lookup'],
    });
    expect(seeded).toEqual(['read', 'threads_history', 'mcp__plugin_demo_tools__lookup']);
  });

  test('host and MCP rows carry registry default gates', () => {
    const capabilitiesView: AgentCapabilitiesView = {
      explain: [entry({ item: 'read' }), entry({ item: 'threads_history', source: 'host' })],
      registry: [
        { name: 'read', exposure: 'direct', source: 'pack:files' },
        { name: 'threads_history', exposure: 'direct', source: 'host', defaultGate: 'ask' },
        { name: 'remote__search', exposure: 'deferred', source: 'mcp:remote', defaultGate: 'deny' },
      ],
      subagents: [],
      tools: { requested: [], granted: [], missing: [] },
    };
    const groups = buildToolAllowlist({
      catalog: [pack('files', ['read'])],
      capabilities: { files: {} },
      tools: undefined,
      view: capabilitiesView,
    });
    const host = groups.find((group) => group.kind === 'host');
    const mcp = groups.find((group) => group.kind === 'mcp');
    expect(host?.tools.find((tool) => tool.name === 'threads_history')?.defaultGate).toBe('ask');
    expect(mcp?.tools.find((tool) => tool.name === 'remote__search')?.defaultGate).toBe('deny');
  });

  test('all-tools agents render host and attached MCP groups from the full registry', () => {
    const catalog = [pack('files', ['read'])];
    const capabilitiesView: AgentCapabilitiesView = {
      explain: [
        entry({ item: 'read' }),
        entry({
          item: 'threads_history',
          source: 'host',
          status: 'granted',
          reason: 'host run-context tool',
        }),
        entry({
          item: 'mcp__plugin_demo_tools__lookup',
          source: 'mcp:plugin:demo:tools',
          status: 'deferred',
          reason: 'mcp tool; load_tools reveals it before the first call',
        }),
      ],
      registry: [
        { name: 'read', exposure: 'direct', source: 'pack:files' },
        { name: 'threads_history', exposure: 'direct', source: 'host' },
        {
          name: 'mcp__plugin_demo_tools__lookup',
          exposure: 'deferred',
          source: 'mcp:plugin:demo:tools',
        },
      ],
      subagents: [],
      tools: {
        requested: [],
        granted: ['read', 'threads_history', 'mcp__plugin_demo_tools__lookup'],
        missing: [],
      },
    };
    const groups = buildToolAllowlist({
      catalog,
      capabilities: { files: {} },
      tools: undefined,
      view: capabilitiesView,
    });
    const host = groups.find((group) => group.kind === 'host');
    const mcp = groups.find((group) => group.name === 'mcp:plugin:demo:tools');
    expect(host?.tools.find((tool) => tool.name === 'threads_history')?.checked).toBe(true);
    expect(mcp?.tools.find((tool) => tool.name === 'mcp__plugin_demo_tools__lookup')?.checked).toBe(
      true,
    );
  });

  test('MCP tools excluded by an allowlist stay selectable under their server name', () => {
    const catalog = [pack('files', ['read'])];
    const capabilitiesView: AgentCapabilitiesView = {
      explain: [
        entry({ item: 'read' }),
        entry({ item: 'threads_history', source: 'host', status: 'granted' }),
        entry({
          item: 'remote__search',
          source: 'mcp:remote',
          status: 'disabled',
          reason: 'not in agent tools allowlist',
        }),
      ],
      registry: [
        { name: 'read', exposure: 'direct', source: 'pack:files' },
        { name: 'threads_history', exposure: 'direct', source: 'host' },
      ],
      subagents: [],
      tools: {
        requested: ['read', 'threads_history'],
        granted: ['read', 'threads_history'],
        missing: [],
      },
    };
    const groups = buildToolAllowlist({
      catalog,
      capabilities: { files: {} },
      tools: ['read', 'threads_history'],
      view: capabilitiesView,
    });
    const row = groups
      .find((group) => group.name === 'mcp:remote')
      ?.tools.find((tool) => tool.name === 'remote__search');
    if (!row) {
      throw new Error('MCP tool row missing');
    }
    expect(row.checked).toBe(false);
    expect(row.locked).toBe(false);
    expect(canToggleTool(row)).toBe(true);
    expect(toggleToolInAllowlist(['read', 'threads_history'], 'remote__search', true)).toEqual([
      'read',
      'threads_history',
      'remote__search',
    ]);
  });

  test('requested host and attached MCP tools are grouped and not missing', () => {
    const catalog = [pack('files', ['read'])];
    const tools = ['read', 'threads_history', 'remote__search'];
    const capabilitiesView: AgentCapabilitiesView = {
      explain: [
        entry({ item: 'read' }),
        entry({
          item: 'threads_history',
          source: 'host',
          status: 'granted',
          reason: 'host run-context tool',
        }),
        entry({
          item: 'remote__search',
          source: 'mcp:remote',
          status: 'deferred',
          reason: 'mcp tool; load_tools reveals it before the first call',
        }),
      ],
      registry: [
        { name: 'read', exposure: 'direct', source: 'pack:files' },
        { name: 'threads_history', exposure: 'direct', source: 'host' },
        { name: 'remote__search', exposure: 'deferred', source: 'mcp:remote' },
      ],
      subagents: [],
      tools: { requested: tools, granted: tools, missing: [] },
    };
    const groups = buildToolAllowlist({
      catalog,
      capabilities: { files: {} },
      tools,
      view: capabilitiesView,
    });
    expect(
      missingRequestedToolNames({
        requested: tools,
        groups,
        catalog,
        view: capabilitiesView,
      }),
    ).toEqual([]);
    const host = groups.find((group) => group.kind === 'host');
    const mcp = groups.find((group) => group.kind === 'mcp');
    expect(host?.tools.find((tool) => tool.name === 'threads_history')?.checked).toBe(true);
    expect(host?.tools.find((tool) => tool.name === 'threads_history')?.locked).toBe(false);
    expect(mcp?.tools.find((tool) => tool.name === 'remote__search')?.checked).toBe(true);
    expect(mcp?.tools.find((tool) => tool.name === 'remote__search')?.locked).toBe(false);
  });

  test('remove unavailable only drops names reported missing by the view', () => {
    const catalog = [pack('files', ['read'])];
    const tools = ['read', 'threads_history', 'remote__search', 'detached__lookup'];
    const capabilitiesView: AgentCapabilitiesView = {
      explain: [
        entry({ item: 'read' }),
        entry({ item: 'threads_history', source: 'host', status: 'granted' }),
        entry({
          item: 'remote__search',
          source: 'mcp:remote',
          status: 'deferred',
          reason: 'mcp tool; load_tools reveals it before the first call',
        }),
        entry({
          item: 'detached__lookup',
          source: 'mcp:detached',
          status: 'denied-by-universe',
          reason: 'server not in agent mcpServers',
        }),
      ],
      registry: [
        { name: 'read', exposure: 'direct', source: 'pack:files' },
        { name: 'threads_history', exposure: 'direct', source: 'host' },
        { name: 'remote__search', exposure: 'deferred', source: 'mcp:remote' },
      ],
      subagents: [],
      tools: {
        requested: tools,
        granted: ['read', 'threads_history', 'remote__search'],
        missing: ['detached__lookup'],
      },
    };
    const groups = buildToolAllowlist({
      catalog,
      capabilities: { files: {} },
      tools,
      view: capabilitiesView,
    });
    expect(
      missingRequestedToolNames({
        requested: tools,
        groups,
        catalog,
        view: capabilitiesView,
      }),
    ).toEqual(['detached__lookup']);
  });

  test('misconfigured packs stay locked and are protected from unavailable cleanup', () => {
    const catalog = [pack('files', ['read', 'write'])];
    const misconfiguredView: AgentCapabilitiesView = {
      explain: [
        entry({
          kind: 'pack',
          item: 'files',
          source: 'pack:files',
          status: 'misconfigured',
          reason: 'invalid pack configuration: spec must be an object',
        }),
        entry({
          item: 'read',
          source: 'pack:files',
          status: 'misconfigured',
          reason: 'invalid pack configuration: spec must be an object',
        }),
        entry({
          item: 'write',
          source: 'pack:files',
          status: 'misconfigured',
          reason: 'invalid pack configuration: spec must be an object',
        }),
      ],
      registry: [],
      subagents: [],
      issues: [{ pack: 'files', reason: 'spec must be an object' }],
      tools: { requested: ['read'], granted: [], missing: ['read'] },
    };
    const groups = buildToolAllowlist({
      catalog,
      capabilities: { files: {} },
      tools: ['read'],
      view: misconfiguredView,
    });
    const files = groups.find((group) => group.name === 'files');
    const read = files?.tools.find((tool) => tool.name === 'read');
    expect(files?.misconfigured).toBe(true);
    expect(files?.ownerDisabled).toBe(false);
    expect(files?.granted).toBe(false);
    expect(files?.configReason).toContain('spec must be an object');
    expect(read?.checked).toBe(false);
    expect(read?.locked).toBe(true);
    expect(
      missingRequestedToolNames({
        requested: ['read'],
        groups,
        catalog,
        view: misconfiguredView,
      }),
    ).toEqual([]);

    const globalIssueView: AgentCapabilitiesView = {
      explain: [],
      registry: [],
      subagents: [],
      issues: [{ pack: null, reason: 'packs must be an object' }],
      tools: { requested: ['read'], granted: [], missing: ['read'] },
    };
    const globalGroups = buildToolAllowlist({
      catalog,
      capabilities: {},
      tools: ['read'],
      view: globalIssueView,
    });
    expect(globalGroups.find((group) => group.name === 'files')?.misconfigured).toBe(true);
    expect(
      missingRequestedToolNames({
        requested: ['read'],
        groups: globalGroups,
        catalog,
        view: globalIssueView,
      }),
    ).toEqual([]);
  });
});
