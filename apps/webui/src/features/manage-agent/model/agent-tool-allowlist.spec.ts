import { describe, expect, test } from 'bun:test';
import type {
  AgentPresetBody,
  AgentPresetDetail,
  AgentPublic,
  PackCatalogEntry,
} from '@harnesys/contracts';
import type { AgentCapabilitiesView } from '@harnesys/studio-shared';
import type { ExplainEntry } from 'harnesys';
import type { Agent } from '@/entities/agent';
import { toClientAgentFromPublic } from '@/entities/agent';
import { agentPresetBodyFromAgent } from '@/features/preset-marketplace/model/preset-mappers';
import { toLegacyPresetRecord } from '@/shared/api/agents';
import {
  buildToolAllowlist,
  canToggleTool,
  materializeInferredGrants,
  seedToolAllowlist,
  toggleToolInAllowlist,
  toolAllowlistViewState,
  unavailableRequestedTools,
} from './agent-tool-allowlist';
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

function agentFixture(tools: string[] | undefined): Agent {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    parentId: null,
    departmentId: null,
    owner: null,
    name: 'Reviewer',
    modelId: 'model-1',
    role: 'Reviewer',
    instructions: 'Review the change.',
    effort: null,
    generation: null,
    toolOutput: null,
    budget: null,
    budgetUsdDaily: null,
    memoryPolicy: null,
    compaction: { name: 'compact', spec: {} },
    skills: [],
    mcpServers: [],
    graph: { nodes: {}, edges: [] },
    capabilities: { files: {} },
    permissions: null,
    sharedSourceIds: [],
    sourceLevels: {},
    color: null,
    hooks: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultRunDirectory: null,
    defaultWorkspaceRef: null,
    executionProfileId: null,
    modes: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    status: 'idle',
    initials: 'R',
    lastActiveAt: '2026-01-01T00:00:00.000Z',
    currentTask: '',
    ...(tools !== undefined ? { tools } : {}),
  };
}

function publicAgent(tools: string[] | undefined): AgentPublic {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orgId: 'org-1',
    name: 'Reviewer',
    role: 'Reviewer',
    instructions: '',
    modelId: 'model-1',
    budgetUsdDaily: null,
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
    defaultRunDirectory: null,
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

  test('owner-disabled and runtime-unavailable tools cannot be selected', () => {
    const catalog = [pack('files', ['read', 'write']), pack('web', ['fetch'])];
    const groups = buildToolAllowlist({
      catalog,
      capabilities: { files: { disabledTools: ['write'] }, web: {} },
      tools: ['read', 'write', 'fetch'],
      view: view([
        entry({ item: 'read', status: 'granted' }),
        entry({ item: 'write', status: 'disabled', reason: 'disabled in pack override' }),
        entry({
          kind: 'pack',
          item: 'web',
          source: 'pack:web',
          status: 'denied-by-universe',
          reason: 'pack "web" is granted but unavailable at runtime',
        }),
      ]),
    });
    const write = groups
      .find((group) => group.name === 'files')
      ?.tools.find((tool) => tool.name === 'write');
    const fetch = groups
      .find((group) => group.name === 'web')
      ?.tools.find((tool) => tool.name === 'fetch');
    if (!write || !fetch) {
      throw new Error('tool rows missing');
    }
    expect(write.checked).toBe(false);
    expect(write.locked).toBe(true);
    expect(canToggleTool(write)).toBe(false);
    expect(fetch.checked).toBe(false);
    expect(fetch.locked).toBe(true);
    expect(canToggleTool(fetch)).toBe(false);
    expect(unavailableRequestedTools(groups)).toEqual(['write', 'fetch']);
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
  test('save and load keep the tool allowlist, including an empty one', () => {
    const agent = agentFixture(['read']);
    const body = agentPresetBodyFromAgent(agent);
    expect(body.tools).toEqual(['read']);
    const detail: AgentPresetDetail = {
      kind: 'agent',
      id: 'local/reviewer',
      origin: 'user',
      version: '1.0.0',
      name: 'Reviewer',
      tags: [],
      role: 'Reviewer',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      body,
    };
    const record = toLegacyPresetRecord(detail);
    expect(record.tools).toEqual(['read']);
    expect(agentDraftFromPreset(record).tools).toEqual(['read']);

    const emptyBody: AgentPresetBody = agentPresetBodyFromAgent(agentFixture([]));
    expect(emptyBody.tools).toEqual([]);
    expect(agentDraftFromPreset({ ...record, tools: [] }).tools).toEqual([]);

    const explicitEmptyAgent = {
      ...agentFixture([]),
      capabilities: {},
      capabilitiesExplicit: true,
      capabilitiesDefaulted: false,
    };
    expect(agentPresetBodyFromAgent(explicitEmptyAgent).capabilities).toEqual({});
    const legacyAgent = {
      ...agentFixture([]),
      capabilities: {},
      capabilitiesExplicit: false,
      capabilitiesDefaulted: true,
    };
    expect(agentPresetBodyFromAgent(legacyAgent).capabilities).toBeUndefined();

    const bodyWithoutCapabilities: AgentPresetBody = {
      name: 'Reviewer',
      role: 'Reviewer',
      instructions: 'Review the change.',
    };
    const noCapabilities = toLegacyPresetRecord({ ...detail, body: bodyWithoutCapabilities });
    expect(noCapabilities.capabilities).toBeUndefined();
    expect(agentDraftFromPreset(noCapabilities).capabilitiesDefaulted).toBe(true);
  });
});
