import { describe, expect, test } from 'bun:test';
import type { AgentPresetBody, AgentPublic, PackCatalogEntry } from '@harnesys/contracts';
import type { AgentCapabilitiesView } from '@harnesys/studio-shared';
import type { ExplainEntry } from 'harnesys';
import { toClientAgentFromPublic } from '@/entities/agent';
import { buildToolAllowlist, toolAllowlistViewState } from './agent-tool-allowlist';
import {
  materializeInferredGrants,
  seedToolAllowlist,
  toggleToolInAllowlist,
} from './agent-tool-selection';
import { createAgentToolsPayload, updateAgentToolsPayload } from './agent-tools-payload';
import { agentDraftFromPreset } from './create-agent-from-preset';
import { packGrantsForDraft } from './draft-overrides';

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

function view(entries: ExplainEntry[]): AgentCapabilitiesView {
  return { explain: entries, registry: [], subagents: [] };
}

function publicAgent(tools: string[] | undefined): AgentPublic {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orgId: 'org-1',
    name: 'Reviewer',
    role: 'Reviewer',
    instructions: '',
    primaryModel: null,
    budgetUsdDaily: null,
    selfAdministrationEnabled: false,
    level: 'top',
    parentId: null,
    departmentId: null,
    owner: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    hooks: [],
    defaultModeId: null,
    defaultWorkspaceRef: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...(tools !== undefined ? { tools } : {}),
  };
}

describe('agent tool payload', () => {
  test('undefined, null and an empty allowlist stay distinct', () => {
    expect(updateAgentToolsPayload(undefined)).toEqual({});
    expect(updateAgentToolsPayload(null)).toEqual({ tools: null });
    expect(updateAgentToolsPayload([])).toEqual({ tools: [] });
    expect(createAgentToolsPayload(null)).toEqual({});
    expect(createAgentToolsPayload([])).toEqual({ tools: [] });
  });

  test('public parsing preserves an empty allowlist and a missing allowlist', () => {
    expect(toClientAgentFromPublic(publicAgent([])).tools).toEqual([]);
    expect(toClientAgentFromPublic(publicAgent(undefined)).tools).toBeUndefined();
    expect(toClientAgentFromPublic(publicAgent(['read'])).tools).toEqual(['read']);
  });
});

describe('agent tool allowlist', () => {
  test('seeding keeps effective tools without dropping unknown names', () => {
    const seeded = seedToolAllowlist({
      catalog: [
        pack('core', ['ask_user']),
        pack('files', ['read', 'write']),
        pack('shell', ['run']),
      ],
      capabilities: { files: { disabledTools: ['write'] }, shell: null },
      effective: ['ask_user', 'read', 'threads_history'],
    });
    expect(seeded).toEqual(['read', 'threads_history']);
    expect(toggleToolInAllowlist(seeded, 'run', true)).toEqual(['read', 'threads_history', 'run']);
    expect(toggleToolInAllowlist(seeded, 'read', false)).toEqual(['threads_history']);
  });

  test('seeding falls back to granted pack tools when no view is available', () => {
    const seeded = seedToolAllowlist({
      catalog: [
        pack('core', ['ask_user']),
        pack('files', ['read', 'write']),
        pack('shell', ['run']),
      ],
      capabilities: { files: {}, shell: null },
    });
    expect(seeded).toEqual(['read', 'write']);
  });

  test('switching to the allowlist materializes inferred default grants', () => {
    const grants = materializeInferredGrants({
      catalog: [pack('core', ['ask_user']), pack('files', ['read'])],
      capabilities: {},
      view: {
        explain: [],
        registry: [{ name: 'read', exposure: 'direct', source: 'pack:files' }],
        subagents: [],
      },
    });
    expect(grants).toEqual({ files: {} });
  });

  test('tool seeding is blocked until an existing agent view is ready', () => {
    expect(
      toolAllowlistViewState({ agentId: null, pending: false, error: false, hasView: false }),
    ).toBe('new');
    expect(
      toolAllowlistViewState({ agentId: 'a1', pending: true, error: false, hasView: false }),
    ).toBe('pending');
    expect(
      toolAllowlistViewState({ agentId: 'a1', pending: false, error: true, hasView: false }),
    ).toBe('unavailable');
    expect(
      toolAllowlistViewState({ agentId: 'a1', pending: false, error: false, hasView: false }),
    ).toBe('unavailable');
    expect(
      toolAllowlistViewState({ agentId: 'a1', pending: false, error: false, hasView: true }),
    ).toBe('ready');
  });

  test('parses tool actions from the catalog schema and action metadata', () => {
    const catalog: PackCatalogEntry[] = [
      {
        name: 'shell',
        version: '1.0.0',
        description: '',
        hasSettings: false,
        tools: [
          {
            name: 'terminal',
            description: 'terminal',
            defaultGate: 'ask',
            inputSchema: {
              type: 'object',
              properties: { action: { type: 'string', enum: ['read', 'spawn'] } },
            },
            actions: [
              { name: 'read', defaultGate: 'allow' },
              { name: 'spawn', defaultGate: 'ask' },
            ],
          },
          {
            name: 'loose_action',
            description: 'loose',
            inputSchema: {
              type: 'object',
              properties: { action: { type: 'string', enum: ['list'] } },
            },
          },
          {
            name: 'automation_action',
            description: 'dynamic action',
            inputSchema: {
              type: 'object',
              properties: {
                action: { type: 'string', minLength: 1 },
                instanceId: { type: 'string' },
              },
              required: ['instanceId', 'action'],
            },
          },
        ],
        skills: [],
      },
    ];
    const groups = buildToolAllowlist({ catalog, capabilities: {}, tools: undefined });
    const tools = groups[0]?.tools ?? [];
    const terminal = tools.find((tool) => tool.name === 'terminal');
    expect(terminal?.defaultGate).toBe('ask');
    expect(terminal?.actions).toEqual([
      { name: 'read', defaultGate: 'allow' },
      { name: 'spawn', defaultGate: 'ask' },
    ]);
    expect(terminal?.dynamicActions).toBe(false);
    const looseAction = tools.find((tool) => tool.name === 'loose_action');
    expect(looseAction?.defaultGate).toBe('allow');
    expect(looseAction?.actions).toEqual([{ name: 'list' }]);
    const automation = tools.find((tool) => tool.name === 'automation_action');
    expect(automation?.defaultGate).toBe('allow');
    expect(automation?.actions).toEqual([]);
    expect(automation?.dynamicActions).toBe(true);
  });

  test('core follows the authoritative pack map instead of forced-on UI state', () => {
    const catalog = [pack('core', ['ask_user'])];
    const legacy = buildToolAllowlist({
      catalog,
      capabilities: packGrantsForDraft({ capabilities: {}, defaulted: true }),
      tools: undefined,
    });
    const legacyCore = legacy.find((group) => group.name === 'core');
    expect(legacyCore?.granted).toBe(true);
    expect(legacyCore?.tools.find((tool) => tool.name === 'ask_user')?.checked).toBe(true);

    const explicitEmpty = buildToolAllowlist({
      catalog,
      capabilities: packGrantsForDraft({ capabilities: {}, defaulted: false }),
      tools: undefined,
      view: view([
        entry({
          kind: 'pack',
          item: 'core',
          source: 'pack:core',
          status: 'denied-by-universe',
          reason: 'pack "core" is not granted to this agent',
        }),
      ]),
    });
    const core = explicitEmpty.find((group) => group.name === 'core');
    const askUser = core?.tools.find((tool) => tool.name === 'ask_user');
    expect(core?.granted).toBe(false);
    expect(askUser?.checked).toBe(false);
    expect(askUser?.locked).toBe(true);
    expect(askUser?.exempt).toBe(false);
  });
});

describe('preset tools', () => {
  test('load keeps the root tool allowlist, including an empty one', () => {
    const withTools = presetBodyOf({ toolsJson: ['read'] });
    expect(agentDraftFromPreset(withTools).tools).toEqual(['read']);
    const empty = presetBodyOf({ toolsJson: [] });
    expect(agentDraftFromPreset(empty).tools).toEqual([]);
  });

  test('keeps explicit empty capabilities distinct from legacy defaults', () => {
    const explicit = presetBodyOf({ capabilitiesJson: {}, capabilitiesExplicit: true });
    const explicitDraft = agentDraftFromPreset(explicit);
    expect(explicitDraft.capabilities).toEqual({});
    expect(explicitDraft.capabilitiesExplicit).toBe(true);
    expect(explicitDraft.capabilitiesDefaulted).toBe(false);

    const legacy = presetBodyOf({ capabilitiesJson: {}, capabilitiesExplicit: false });
    const legacyDraft = agentDraftFromPreset(legacy);
    expect(legacyDraft.capabilitiesDefaulted).toBe(true);
  });
});

function presetBodyOf(config: Record<string, unknown>): AgentPresetBody {
  return {
    agent: {
      name: 'Reviewer',
      role: 'Reviewer',
      instructions: 'Review the change.',
      config,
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
}
