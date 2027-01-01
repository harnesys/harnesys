import { describe, expect, test } from 'bun:test';
import type { AgentPublic } from '@harnesys/contracts';
import { type AgentDraft, toClientAgentFromPublic } from '@/entities/agent';
import { buildUpdateAgentBody } from './update-agent.ts';

const EXISTING: AgentPublic = {
  id: 'agent-1',
  orgId: 'org-1',
  name: 'Reviewer',
  role: 'Reviewer',
  instructions: 'Review.',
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
  skills: ['old-skill'],
  mcpServers: ['old-mcp'],
  enabledPlugins: {},
  defaultModeId: null,
  defaultWorkspaceRef: null,
  hooks: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  config: { capabilitiesJson: { files: {} } },
};

const CURRENT = toClientAgentFromPublic(EXISTING);

const DRAFT: AgentDraft = {
  name: 'Reviewer',
  role: 'Reviewer',
  instructions: 'Review carefully.',
  generation: null,
  toolOutput: null,
  budget: null,
  defaultModeId: null,
  defaultWorkspaceRef: null,
  executionProfileId: null,
  departmentId: null,
  modes: [],
  permissions: null,
  color: null,
  avatar: null,
  avatarMode: 'initials',
  avatarEmoji: 'cyclops',
  memoryPolicy: null,
  tools: ['read_file'],
};

describe('buildUpdateAgentBody', () => {
  test('combines scalar fields and capability changes into one update body', () => {
    const body = buildUpdateAgentBody({
      existing: EXISTING,
      current: CURRENT,
      draft: DRAFT,
      capabilities: {
        skills: ['new-skill'],
        mcpServers: ['new-mcp'],
        enabledPlugins: { 'some-plugin': true },
        hooks: [
          {
            id: 'hook-1',
            event: 'PreToolUse',
            handler: { type: 'command', command: 'echo ok' },
          },
        ],
        capabilities: { files: {}, shell: {} },
        capabilitiesTouched: true,
        compaction: { name: 'threshold-summary', spec: {} },
        tools: ['read_file'],
      },
    });
    expect(body).toMatchObject({
      name: 'Reviewer',
      instructions: 'Review carefully.',
      skills: ['new-skill'],
      mcpServers: ['new-mcp'],
      enabledPlugins: { 'some-plugin': true },
      tools: ['read_file'],
    });
    expect(body.hooks).toHaveLength(1);
    expect(body.config).toMatchObject({
      capabilitiesJson: { files: {}, shell: {} },
      capabilitiesExplicit: true,
      compactionJson: { name: 'threshold-summary', spec: {} },
    });
  });

  test('reads stored guard rules from config and keeps them on save', () => {
    const guards = [
      {
        id: 'protect',
        tool: 'edit_*',
        path: '**/*.spec.ts',
        decision: 'deny' as const,
        reason: 'Tests are protected',
      },
    ];
    const existing: AgentPublic = {
      ...EXISTING,
      config: { ...EXISTING.config, guardsJson: guards },
    };
    const current = toClientAgentFromPublic(existing);
    expect(current.guards).toEqual(guards);
    const body = buildUpdateAgentBody({
      existing,
      current,
      draft: { ...DRAFT, guards: [...guards, { tool: 'delete_file', decision: 'deny' }] },
    });
    expect(body.config?.guardsJson).toEqual([...guards, { tool: 'delete_file', decision: 'deny' }]);
    expect(body.config?.guards).toBeUndefined();
  });

  test('preserves an explicit tools clear instead of replacing it from capabilities', () => {
    const body = buildUpdateAgentBody({
      existing: EXISTING,
      current: CURRENT,
      draft: { ...DRAFT, tools: null },
      capabilities: { tools: ['read_file'] },
    });
    expect(body.tools).toBeNull();
  });
});
