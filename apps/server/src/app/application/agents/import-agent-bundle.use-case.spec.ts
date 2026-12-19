import { describe, expect, test } from 'bun:test';
import type {
  AgentBundle,
  AgentBundleAgent,
  AgentHook,
  CreateAgentBody,
} from '@harnesys/contracts';
import { AGENT_BUNDLE_FORMAT_VERSION, AGENT_BUNDLE_KIND } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { MemoryAgentRegistry } from '../actors/actor-directory.fixture.ts';
import { toAgentPublic } from './agent.helpers.ts';
import { ImportAgentBundleUseCase } from './import-agent-bundle.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-12-20T00:00:00.000Z';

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

function bundleOf(root: AgentBundleAgent): AgentBundle {
  return {
    formatVersion: AGENT_BUNDLE_FORMAT_VERSION,
    kind: AGENT_BUNDLE_KIND,
    exportedAt: NOW,
    agent: root,
    skills: [
      {
        name: 'bundled-skill',
        files: [
          { path: 'SKILL.md', content: '---\nname: bundled-skill\ndescription: b\n---\nBody\n' },
        ],
      },
    ],
    mcpServers: [],
  };
}

interface Harness {
  useCase: ImportAgentBundleUseCase;
  agents: MemoryAgentRegistry;
  deleted: string[];
  deletedSkills: string[];
  installedSkills: string[];
  updateCalls: Array<{ agentId: string; hookCount: number }>;
}

function recordFromBody(id: string, body: CreateAgentBody): AgentRecord {
  return {
    id,
    orgId: ORG,
    name: body.name,
    role: body.role ?? 'Operator',
    instructions: body.instructions,
    budgetUsdDaily: body.budgetUsdDaily ?? null,
    level: body.level ?? 'top',
    parentId: body.parentId ?? null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: body.executionProfileId ?? null,
    status: 'active',
    sharedSourceIds: body.sharedSourceIds ?? [],
    sourceLevels: body.sourceLevels ?? {},
    secretNames: body.secretNames ?? [],
    skills: body.skills ?? [],
    mcpServers: body.mcpServers ?? [],
    enabledPlugins: body.enabledPlugins ?? {},
    defaultModeId: body.defaultModeId ?? null,
    defaultWorkspaceRef: body.defaultWorkspaceRef ?? null,
    config: body.config ?? {},
    hooks: body.hooks ?? [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function harness(opts: { analysisBundled?: boolean; failUpdate?: boolean } = {}): Harness {
  const agents = new MemoryAgentRegistry();
  const deleted: string[] = [];
  const deletedSkills: string[] = [];
  const installedSkills: string[] = [];
  const updateCalls: Array<{ agentId: string; hookCount: number }> = [];
  const analysisResult = opts.analysisBundled
    ? {
        bundle: {
          name: 'Root',
          role: 'lead',
          agentCount: 1,
          subagentCount: 0,
          bundledSkillCount: 1,
          mcpDefinitionCount: 0,
          hookCount: 0,
        },
        dependencies: [
          {
            kind: 'skill' as const,
            name: 'bundled-skill',
            status: 'bundled' as const,
            action: 'install-bundled' as const,
            requiredBy: ['Root'],
          },
        ],
        warnings: [],
        canImport: true,
      }
    : {
        bundle: {
          name: 'Root',
          role: 'lead',
          agentCount: 1,
          subagentCount: 0,
          bundledSkillCount: 0,
          mcpDefinitionCount: 0,
          hookCount: 0,
        },
        dependencies: [],
        warnings: [],
        canImport: true,
      };
  const useCase = new ImportAgentBundleUseCase(
    agents,
    {
      execute: async ({ orgId, body }: { orgId: string; body: CreateAgentBody }) => {
        const id = crypto.randomUUID();
        const record = recordFromBody(id, body);
        await agents.insert(record);
        void orgId;
        return toAgentPublic(record);
      },
    } as never,
    {
      execute: async ({ agentId, body }: { agentId: string; body: { hooks?: unknown[] } }) => {
        updateCalls.push({ agentId, hookCount: body.hooks?.length ?? 0 });
        if (opts.failUpdate) {
          throw new Error('hook update failed');
        }
        const updated = await agents.update(ORG, agentId, {
          hooks: (body.hooks ?? []) as AgentHook[],
        });
        return toAgentPublic(updated);
      },
    } as never,
    {
      execute: async ({ agentId }: { agentId: string }) => {
        deleted.push(agentId);
        await agents.delete(ORG, agentId);
      },
    } as never,
    {
      execute: async ({ name }: { orgId: string; name: string }) => {
        deletedSkills.push(name);
      },
    } as never,
    {
      execute: async ({ skill }: { orgId: string; skill: { name: string } }) => {
        installedSkills.push(skill.name);
        return {
          skill: {
            name: skill.name,
            description: 'bundled',
            origin: { kind: 'org' },
            canDelete: true,
            canUpdate: false,
            loadable: true,
          },
          status: 'installed',
        };
      },
    } as never,
    {
      analyze: async () => analysisResult,
    } as never,
    { list: async () => [{ id: 'target-src', name: 'repo' }] } as never,
    { list: async () => [{ id: 'target-profile', name: 'Remote' }] } as never,
    { list: async () => [{ id: 'target-dep', name: 'Core' }] } as never,
    { list: async () => [{ id: 'target-mode' }] } as never,
    {} as never,
    { get: () => ({ id: 'host-1' }) } as never,
  );
  return { useCase, agents, deleted, deletedSkills, installedSkills, updateCalls };
}

async function byName(agents: MemoryAgentRegistry, name: string): Promise<AgentRecord> {
  const found = await agents.findByName(ORG, name);
  if (!found) {
    throw new Error(`missing agent ${name}`);
  }
  return found;
}

describe('ImportAgentBundleUseCase', () => {
  test('creates the subagent tree, remaps references and hooks, and keeps full config', async () => {
    const h = harness();
    const child = node({
      name: 'Child',
      role: 'helper',
      instructions: 'child prompt',
      sourceAgentId: 'source-child',
      hooks: [{ event: 'Stop', handler: { type: 'prompt', prompt: 'child done' } }],
      config: { color: 'green', modesJson: [{ id: 'local-mode', name: 'Local' }] },
      defaultModeId: 'local-mode',
    });
    const root = node({
      name: 'Root',
      sourceAgentId: 'source-root',
      skills: ['bundled-skill'],
      config: { graphJson: { nodes: {}, edges: [] }, color: 'blue' },
      sources: [{ id: 'old-src', name: 'repo', shared: true, level: 'edit' }],
      executionProfile: { id: 'old-profile', name: 'Remote' },
      departmentName: 'Core',
      defaultModeId: 'target-mode',
      hooks: [
        { event: 'Stop', handler: { type: 'prompt', prompt: 'root done' } },
        {
          event: 'SubagentStop',
          handler: { type: 'agent', agentId: 'source-child', prompt: 'review child' },
        },
      ],
      subagents: [child],
    });
    const result = await h.useCase.execute({
      orgId: ORG,
      bundle: bundleOf(root),
      name: 'Imported Root',
      principal: null,
    });
    expect(result.agents).toHaveLength(2);
    expect(result.rootAgentId).toBe((await byName(h.agents, 'Imported Root')).id);
    const savedRoot = await byName(h.agents, 'Imported Root');
    const savedChild = await byName(h.agents, 'Child');
    expect(savedChild.parentId).toBe(savedRoot.id);
    expect(savedChild.level).toBe('delegate');
    expect(savedRoot.config).toEqual({ graphJson: { nodes: {}, edges: [] }, color: 'blue' });
    expect(savedRoot.sharedSourceIds).toEqual(['target-src']);
    expect(savedRoot.sourceLevels).toEqual({ 'target-src': 'edit' });
    expect(savedRoot.executionProfileId).toBe('target-profile');
    expect(savedRoot.defaultModeId).toBe('target-mode');
    expect(savedChild.defaultModeId).toBe('local-mode');
    expect(savedChild.config.color).toBe('green');
    expect(savedRoot.hooks).toHaveLength(2);
    expect(savedRoot.hooks[1]?.handler).toEqual({
      type: 'agent',
      agentId: savedChild.id,
      prompt: 'review child',
    });
    expect(savedChild.hooks).toHaveLength(1);
    expect(result.installedSkills).toEqual([]);
  });

  test('installs bundled skills and rolls back agents and skills when a later step fails', async () => {
    const h = harness({ analysisBundled: true, failUpdate: true });
    const root = node({
      name: 'Root',
      skills: ['bundled-skill'],
      hooks: [{ event: 'Stop', handler: { type: 'prompt', prompt: 'root done' } }],
    });
    await expect(h.useCase.execute({ orgId: ORG, bundle: bundleOf(root) })).rejects.toThrow(
      'hook update failed',
    );
    expect(h.installedSkills).toEqual(['bundled-skill']);
    expect(h.deleted).toHaveLength(1);
    expect(h.deletedSkills).toEqual(['bundled-skill']);
    expect(h.agents.items).toHaveLength(0);
  });
});
