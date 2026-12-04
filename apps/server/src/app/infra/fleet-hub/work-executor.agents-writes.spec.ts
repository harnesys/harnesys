import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { directTransactions } from '../persistence/transaction/org-transaction.fixture.ts';
import { ModelCatalog } from '../runtime/model-catalog.ts';
import { OrgAgentsCatalogPort } from '../runtime/packs/org-agents-catalog.port.ts';
import {
  MemoryAgents,
  MemoryModels,
  MemoryProviders,
} from '../runtime/packs/wire-org-packs.fakes.ts';
import { placedWireDeps, type WorkExecutorDeps } from './work-executor.compose.ts';
import { FakeLayout } from './work-executor.fixtures.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function depsOf(): WorkExecutorDeps {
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
  };
}

function agentRecord(): AgentRecord {
  return {
    id: 'agent-child',
    orgId: ORG,
    name: 'Child',
    role: 'operator',
    instructions: '',
    modelId: 'model-1',
    budgetUsdDaily: null,
    level: 'delegate',
    parentId: 'caller-1',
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
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('placed agent writes', () => {
  test('declares unavailable writes and keeps reads while create/update/delete return actionable errors', async () => {
    const deps = depsOf();
    const catalog = new ModelCatalog(ORG, deps.providers, deps.models);
    const wire = placedWireDeps(deps, ORG, catalog);
    expect(wire.writes.kind).toBe('unavailable');
    const row = agentRecord();
    await deps.agents.insert(row);
    const port = new OrgAgentsCatalogPort({
      orgId: ORG,
      agents: deps.agents,
      providers: deps.providers,
      models: deps.models,
      writes: wire.writes,
    });

    const listed = await port.list({
      orgId: ORG,
      agentId: 'caller-1',
      sourceIds: [],
      threadId: 'thread-1',
    });
    expect(listed.map((agent) => agent.id)).toEqual(['agent-child']);

    const scope = { orgId: ORG, agentId: 'caller-1', sourceIds: [], threadId: 'thread-1' };
    await expect(
      port.create(scope, { name: 'New', role: 'operator', instructions: '' }),
    ).rejects.toThrow('placed/fleet runtime');
    await expect(port.patch(scope, row.id, { name: 'Renamed' })).rejects.toThrow(
      'placed/fleet runtime',
    );
    expect(await port.remove(scope, row.id)).toEqual({
      error: expect.stringContaining('placed/fleet runtime'),
    });
  });
});
