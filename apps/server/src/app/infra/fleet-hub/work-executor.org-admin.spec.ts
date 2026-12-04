import { describe, expect, test } from 'bun:test';
import { type OrgAdminPort, resolveCapabilitySet } from 'harnesys';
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
import { type WireOrgPacksDeps, wireOrgPacks } from '../runtime/packs/wire-org-packs.ts';
import {
  agentDefinitionOf,
  placedWireDeps,
  type WorkExecutorDeps,
} from './work-executor.compose.ts';
import { FakeLayout } from './work-executor.fixtures.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const TOOLS = [
  'org_actor_primary_unit_set',
  'org_agent_owner_set',
  'org_board_unit_set',
  'org_escalation_events',
  'org_escalation_policy_create',
  'org_escalation_policy_delete',
  'org_escalation_policy_list',
  'org_escalation_policy_preview',
  'org_escalation_policy_update',
  'org_member_list',
  'org_member_remove',
  'org_member_update',
  'org_team_bootstrap',
  'org_unit_chain',
  'org_unit_create',
  'org_unit_delete',
  'org_unit_member_add',
  'org_unit_member_remove',
  'org_unit_member_update',
  'org_unit_update',
];

function unexpected(): never {
  throw new Error('org-admin port should not execute while resolving tools');
}

function orgAdminPort(): OrgAdminPort {
  return {
    unitCreate: unexpected,
    unitUpdate: unexpected,
    unitDelete: unexpected,
    unitMemberAdd: unexpected,
    unitMemberUpdate: unexpected,
    unitMemberRemove: unexpected,
    unitChain: unexpected,
    actorPrimaryUnitSet: unexpected,
    memberList: unexpected,
    memberUpdate: unexpected,
    memberRemove: unexpected,
    agentOwnerSet: unexpected,
    boardUnitSet: unexpected,
    escalationPolicyList: unexpected,
    escalationPolicyCreate: unexpected,
    escalationPolicyUpdate: unexpected,
    escalationPolicyDelete: unexpected,
    escalationPolicyPreview: unexpected,
    escalationEvents: unexpected,
    teamBootstrap: unexpected,
  };
}

function agentRecord(packs: Record<string, boolean>): AgentRecord {
  return {
    id: 'agent-master',
    orgId: ORG,
    name: 'Master',
    role: 'admin',
    instructions: '',
    modelId: 'model-1',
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

function placedDeps(deps: WorkExecutorDeps): WireOrgPacksDeps {
  const catalog = new ModelCatalog(ORG, deps.providers, deps.models);
  return placedWireDeps(deps, ORG, catalog);
}

function hostDeps(deps: WorkExecutorDeps): WireOrgPacksDeps {
  return { ...placedDeps(deps), orgAdmin: orgAdminPort() };
}

function registrationsOf(deps: WireOrgPacksDeps) {
  return wireOrgPacks(deps).registrations;
}

function resolutionFor(
  deps: WireOrgPacksDeps,
  packs: Record<string, boolean>,
): { tools: string[]; fatal: string[] } {
  const catalog = new ModelCatalog(ORG, deps.providers, deps.models);
  const registrations = registrationsOf(deps);
  return runInHostToolScope(
    {
      orgId: ORG,
      agentId: 'agent-master',
      sourceIds: [],
      threadId: 'thread-1',
    },
    () => {
      const set = resolveCapabilitySet(agentDefinitionOf(catalog, agentRecord(packs)), {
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
      return { tools: [...set.registry.keys()], fatal: [...set.fatal] };
    },
  );
}

describe('placed runtime org-admin safety', () => {
  test('placed deps never carry the org-admin port or register the pack', () => {
    const deps = depsOf();
    const placed = placedDeps(deps);
    expect(placed).not.toHaveProperty('orgAdmin');
    expect(registrationsOf(placed).map((entry) => entry.pack.name)).not.toContain('org-admin');
  });

  test('a placed master granted org-admin gets no tools and an actionable absence', () => {
    const resolution = resolutionFor(placedDeps(depsOf()), { core: true, 'org-admin': true });
    expect(resolution.tools.filter((name) => name.startsWith('org_'))).toEqual([]);
    expect(resolution.fatal).toContain('pack "org-admin" is not registered by the host');
  });

  test('the host runtime registers org-admin and grants all 20 tools', () => {
    const host = hostDeps(depsOf());
    expect(registrationsOf(host).map((entry) => entry.pack.name)).toContain('org-admin');
    const resolution = resolutionFor(host, { core: true, 'org-admin': true });
    expect(resolution.tools).toEqual(expect.arrayContaining(TOOLS));
    expect(resolution.fatal).toEqual([]);
  });
});
