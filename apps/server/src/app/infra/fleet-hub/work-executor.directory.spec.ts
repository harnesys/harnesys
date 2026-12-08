import { describe, expect, test } from 'bun:test';
import {
  type CapabilityScope,
  type DirectoryChart,
  type DirectoryListing,
  type DirectoryPort,
  type DirectoryTeamCard,
  type LlmNoteContext,
  resolveCapabilitySet,
} from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { directTransactions } from '../persistence/transaction/org-transaction.fixture.ts';
import { runInHostToolScope } from '../runtime/host-tool-scope.ts';
import { ModelCatalog } from '../runtime/model-catalog.ts';
import {
  MemoryAgents,
  MemoryModels,
  MemoryProviders,
} from '../runtime/packs/wire-org-packs.fakes.ts';
import { wireOrgPacks } from '../runtime/packs/wire-org-packs.ts';
import {
  agentDefinitionOf,
  placedRunNotes,
  placedWireDeps,
  type WorkExecutorDeps,
} from './work-executor.compose.ts';
import { FakeLayout } from './work-executor.fixtures.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function actorRef(id: string, displayName: string) {
  return {
    id,
    kind: 'user' as const,
    displayName,
    handle: null,
    status: 'active' as const,
    presence: null,
    lastSeenAt: null,
    agentId: null,
  };
}

function listing(): DirectoryListing {
  return {
    actors: [],
    units: [],
    ownerHealth: { activePeople: 0, agentsWithoutOwner: 0, agentsWithUnresolvedOwner: 0 },
    warnings: [],
    truncated: false,
  };
}

function chart(): DirectoryChart {
  return { roots: [], totalUnits: 0, truncated: false };
}

function card(): DirectoryTeamCard {
  return {
    actor: {
      id: 'actor-reviewer',
      kind: 'agent',
      displayName: 'Reviewer',
      handle: null,
      status: 'active',
      presence: null,
      lastSeenAt: null,
      agentId: 'agent-reviewer',
    },
    unit: { id: 'u-platform', name: 'Platform', lead: actorRef('actor-anna', 'Anna Petrova') },
    teammates: [{ actor: actorRef('actor-ivan', 'Ivan Petrov'), role: 'member' }],
    parent: { id: 'u-eng', name: 'Engineering', lead: null },
    owner: null,
    ownerConfigured: false,
  };
}

function directoryPort(): DirectoryPort {
  return {
    list: async () => listing(),
    getUnit: async (_scope: CapabilityScope, departmentId: string) => {
      throw new Error(`unexpected unit ${departmentId}`);
    },
    teamCard: async () => card(),
    chart: async () => chart(),
  };
}

function agentRecord(packs: Record<string, boolean>): AgentRecord {
  return {
    id: 'agent-reviewer',
    orgId: ORG,
    name: 'Reviewer',
    role: 'reviewer',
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
    defaultRunDirectory: null,
    config: { packs },
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function depsOf(directory?: DirectoryPort): WorkExecutorDeps {
  return {
    agents: new MemoryAgents(),
    providers: new MemoryProviders(),
    models: new MemoryModels(),
    sources: {} as SourceRegistryPort,
    sourceLocation: {} as SourceLocationPort,
    layout: new FakeLayout(),
    persistence: {} as PersistenceProvider,
    transactions: directTransactions(),
    machineConfig: {} as MachineConfigPort,
    containers: {} as WorkspaceContainerPort,
    logger: new RecordingLogger(),
    ...(directory === undefined ? {} : { directory }),
  };
}

function toolsFor(deps: WorkExecutorDeps, packs: Record<string, boolean>): string[] {
  const catalog = new ModelCatalog(ORG, deps.providers, deps.models);
  const registrations = wireOrgPacks(placedWireDeps(deps, ORG, catalog)).registrations;
  return runInHostToolScope(
    {
      orgId: ORG,
      agentId: 'agent-reviewer',
      sourceIds: [],
      threadId: 'thread-1',
    },
    () => {
      const set = resolveCapabilitySet(agentDefinitionOf(agentRecord(packs)), {
        registrations,
        baseRegistry: new Map(),
        roster: [],
        makeLoadTools: () => ({
          name: 'load_tools',
          description: 'stub',
          input: { type: 'object', properties: {} },
          execute: () => null,
        }),
      });
      return [...set.registry.keys()];
    },
  );
}

const NOTE_CONTEXT: LlmNoteContext = {
  agentId: 'agent-reviewer',
  runId: 'run-1',
  sessionId: 'session-1',
  nodeId: 'start',
  steps: 0,
  state: {},
};

describe('placed runtime directory wiring', () => {
  test('grants org_directory/org_unit_get only when the directory pack is granted', () => {
    const deps = depsOf(directoryPort());
    const catalog = new ModelCatalog(ORG, deps.providers, deps.models);
    expect(
      wireOrgPacks(placedWireDeps(deps, ORG, catalog)).registrations.map(
        (registration) => registration.pack.name,
      ),
    ).toContain('directory');
    expect(
      wireOrgPacks(placedWireDeps(depsOf(), ORG, catalog)).registrations.map(
        (registration) => registration.pack.name,
      ),
    ).not.toContain('directory');
    expect(toolsFor(deps, { directory: true })).toEqual(
      expect.arrayContaining(['org_directory', 'org_unit_get']),
    );
    expect(toolsFor(deps, { core: true })).not.toContain('org_directory');
    expect(toolsFor(depsOf(), { directory: true })).not.toContain('org_directory');
  });

  test('emits the team-card note from the work-executor deps', async () => {
    const withDirectory = placedRunNotes(depsOf(directoryPort()), ORG);
    expect(withDirectory).toHaveLength(1);
    const notes = await withDirectory[0]?.(NOTE_CONTEXT);
    expect(notes?.[0]?.text).toContain('You are Reviewer, an agent in unit Platform');
    expect(notes?.[0]?.text).toContain('Teammates: Ivan Petrov (person)');
    expect(notes?.[0]?.text).not.toContain('inbox');

    expect(placedRunNotes(depsOf(), ORG)).toEqual([]);
  });
});
