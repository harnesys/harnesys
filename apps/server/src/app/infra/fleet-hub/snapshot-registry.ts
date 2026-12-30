import type {
  AgentSnapshot,
  OrgExecutionSnapshot,
  OrgSettings,
  ProviderSnapshot,
  SourceSnapshot,
} from '@harnesys/contracts';
import { OrgSettingsSchema } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import type {
  LlmModel,
  LlmModelPort,
  LlmProvider,
  LlmProviderPort,
} from '../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import type {
  RepositoryWorktree,
  RepositoryWorktreeState,
} from '../../domain/source/repository-worktree.ts';
import {
  type ResolvedSourceLocation,
  type ResolveSourceLocationInput,
  SourceLocationPort,
} from '../../domain/source/source-location.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { resolveSourceLocation } from '../source/source-location.adapter.ts';

export function agentRecordFromSnapshot(agent: AgentSnapshot): AgentRecord {
  return {
    id: agent.id,
    orgId: agent.orgId,
    name: agent.name,
    role: agent.role,
    instructions: agent.instructions,
    budgetUsdDaily: agent.budgetUsdDaily,
    level: agent.level,
    parentId: agent.parentId,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: agent.executionProfileId,
    defaultWorkspaceRef: agent.defaultWorkspaceRef ?? null,
    status: agent.status,
    sharedSourceIds: agent.sharedSourceIds,
    sourceLevels: agent.sourceLevels ?? {},
    secretNames: agent.secretNames,
    skills: agent.skills,
    mcpServers: agent.mcpServers,
    enabledPlugins: agent.enabledPlugins,
    defaultModeId: agent.defaultModeId,
    config: agent.config ?? {},
    hooks: agent.hooks ?? [],
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
  };
}

export function providerFromSnapshot(provider: ProviderSnapshot): LlmProvider {
  return {
    id: provider.id,
    orgId: provider.orgId,
    name: provider.name,
    driver: provider.driver,
    apiUrl: provider.apiUrl,
    apiKey: provider.apiKeyRef,
    headers: provider.headers,
    enabled: provider.enabled,
    maxConcurrent: provider.maxConcurrent,
    rateLimits: provider.rateLimits,
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  };
}

export function sourceFromSnapshot(source: SourceSnapshot): SourceRecord {
  return {
    id: source.id,
    orgId: source.orgId,
    name: source.name,
    description: null,
    distribution: source.distribution,
    uiVisibility: source.uiVisibility,
    isDefault: source.isDefault,
    vcs: source.vcs,
    availability: source.availability,
    lspJson: null,
    fingerprintJson: null,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  };
}

export function createSnapshotAgentRegistry(snapshot: OrgExecutionSnapshot): AgentRegistryPort {
  const agents = snapshot.agents.map(agentRecordFromSnapshot);
  return {
    list: async (orgId) => agents.filter((agent) => agent.orgId === orgId),
    findById: async (orgId, id) => agents.find((agent) => agent.orgId === orgId && agent.id === id),
    findByName: async (orgId, name) =>
      agents.find((agent) => agent.orgId === orgId && agent.name === name),
    insert: async () => {
      throw new Error('org execution replica is read-only');
    },
    update: async () => {
      throw new Error('org execution replica is read-only');
    },
    delete: async () => {
      throw new Error('org execution replica is read-only');
    },
  } as AgentRegistryPort;
}

export function createSnapshotProviderPort(snapshot: OrgExecutionSnapshot): LlmProviderPort {
  const providers = snapshot.providers.map(providerFromSnapshot);
  return {
    list: async (orgId) => providers.filter((provider) => provider.orgId === orgId),
    findById: async (orgId, id) =>
      providers.find((provider) => provider.orgId === orgId && provider.id === id),
    findByName: async (orgId, name) =>
      providers.find((provider) => provider.orgId === orgId && provider.name === name),
    insert: async () => {
      throw new Error('org execution replica is read-only');
    },
    update: async () => {
      throw new Error('org execution replica is read-only');
    },
    delete: async () => {
      throw new Error('org execution replica is read-only');
    },
  } as LlmProviderPort;
}

export function createSnapshotModelPort(snapshot: OrgExecutionSnapshot): LlmModelPort {
  const models: LlmModel[] = snapshot.models.map((model) => ({
    id: model.id,
    providerId: model.providerId,
    name: model.name,
    kind: model.kind,
    metadata: model.metadata,
    createdAt: model.createdAt,
    updatedAt: model.updatedAt,
  }));
  return {
    listByProvider: async (_orgId, providerId) =>
      models.filter((model) => model.providerId === providerId),
    findById: async (_orgId, id) => models.find((model) => model.id === id),
    findByProviderAndName: async (_orgId, providerId, name) =>
      models.find((model) => model.providerId === providerId && model.name === name),
    insert: async () => {
      throw new Error('org execution replica is read-only');
    },
    update: async () => {
      throw new Error('org execution replica is read-only');
    },
    delete: async () => {
      throw new Error('org execution replica is read-only');
    },
  } as LlmModelPort;
}

export function createSnapshotSourceRegistry(snapshot: OrgExecutionSnapshot): SourceRegistryPort {
  const sources = snapshot.sources.map(sourceFromSnapshot);
  return {
    list: async (orgId) => sources.filter((source) => source.orgId === orgId),
    findById: async (orgId, sourceId) =>
      sources.find((source) => source.orgId === orgId && source.id === sourceId) ?? null,
    findBySourceId: async (sourceId) => sources.find((source) => source.id === sourceId) ?? null,
    findDefaultSource: async (orgId) =>
      sources.find((source) => source.orgId === orgId && source.isDefault) ?? null,
    insert: () => {
      throw new Error('org execution replica is read-only');
    },
    setDefaultSource: () => {
      throw new Error('org execution replica is read-only');
    },
    updateVisibility: () => {
      throw new Error('org execution replica is read-only');
    },
    updateName: () => {
      throw new Error('org execution replica is read-only');
    },
    updateDistribution: () => {
      throw new Error('org execution replica is read-only');
    },
    updateVcs: () => {
      throw new Error('org execution replica is read-only');
    },
    updateAvailability: () => {
      throw new Error('org execution replica is read-only');
    },
    updateLspJson: () => {
      throw new Error('org execution replica is read-only');
    },
    updateFingerprint: () => {
      throw new Error('org execution replica is read-only');
    },
    remove: () => {
      throw new Error('org execution replica is read-only');
    },
  } as SourceRegistryPort;
}

export function createSnapshotSourceLocation(
  sources: SourceRegistryPort,
  materializations: SourceMaterializationPort,
  snapshot: OrgExecutionSnapshot,
): SourceLocationPort {
  return new SnapshotSourceLocation(sources, materializations, snapshot);
}

export interface SnapshotNameLookup {
  sourceName(sourceId: string): string | null;
  hostName(hostId: string): string | null;
  connectionName(connectionId: string): string | null;
}

export function createSnapshotNameLookup(snapshot: OrgExecutionSnapshot): SnapshotNameLookup {
  return {
    sourceName: (sourceId) =>
      snapshot.sources.find((source) => source.id === sourceId)?.name ?? null,
    hostName: (hostId) => snapshot.hosts.find((host) => host.id === hostId)?.name ?? null,
    connectionName: (connectionId) =>
      snapshot.connections.find((connection) => connection.id === connectionId)?.name ?? null,
  };
}

class SnapshotSourceLocation extends SourceLocationPort {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly snapshot: OrgExecutionSnapshot,
  ) {
    super();
  }

  async resolve(input: ResolveSourceLocationInput): Promise<ResolvedSourceLocation> {
    return await resolveSourceLocation(
      {
        findSource: (orgId, sourceId) => this.sources.findById(orgId, sourceId),
        findMaterialization: (orgId, sourceId, hostId) =>
          this.materializations.find(orgId, sourceId, hostId),
        findProjection: (orgId, sourceId, hostId) =>
          this.materializations.findProjection(orgId, sourceId, hostId),
        findWorktree: async (orgId, worktreeId) => {
          const row = this.snapshot.repositoryWorktrees.find(
            (worktree) => worktree.id === worktreeId,
          );
          return row === undefined ? null : snapshotWorktreeRecord(orgId, row);
        },
      },
      input,
    );
  }
}

interface SnapshotWorktreeRow {
  id: string;
  sourceId: string;
  hostId: string;
  branch: string;
  path: string;
  isPrimary: boolean;
  state: RepositoryWorktreeState;
}

function snapshotWorktreeRecord(orgId: string, row: SnapshotWorktreeRow): RepositoryWorktree {
  return {
    id: row.id,
    orgId,
    sourceId: row.sourceId,
    hostId: row.hostId,
    branch: row.branch,
    baseCommit: null,
    path: row.path,
    pathKey: sourcePathKey(row.path),
    isPrimary: row.isPrimary,
    layoutVersion: 2,
    state: row.state,
    activeRunId: null,
    operationId: '',
    issueId: null,
    lastErrorCode: null,
    createdAt: '',
    updatedAt: '',
  };
}

export function createSnapshotOrgSettings(snapshot: OrgExecutionSnapshot): OrgSettingsPort {
  const settings: OrgSettings = {
    defaultModelId: '',
    skillsSourceAutoLoad: snapshot.runtime.skillsSourceAutoLoad,
    skillsEnabled: snapshot.runtime.skillsEnabled,
    skillsPolicy: snapshot.runtime.skillsPolicy,
    maxConcurrentRuns: snapshot.runtime.maxConcurrentRuns,
    timezone: snapshot.runtime.timezone,
    browser: snapshot.runtime.browser,
    webSearch: snapshot.runtime.webSearch,
    orgDailyBudgetUsd: snapshot.runtime.orgDailyBudgetUsd,
    workflowAgentConcurrency: snapshot.runtime.workflowAgentConcurrency,
    workflowsEnabled: snapshot.runtime.workflowsEnabled,
    autoMode: snapshot.runtime.autoMode,
    archiveRetention: OrgSettingsSchema.parse({}).archiveRetention,
    toolchain: OrgSettingsSchema.parse({}).toolchain,
    delivery: OrgSettingsSchema.parse({}).delivery,
    vcs: OrgSettingsSchema.parse({}).vcs,
    promptEnhancer: OrgSettingsSchema.parse({}).promptEnhancer,
    onboarding: OrgSettingsSchema.parse({}).onboarding,
  };
  return {
    get: () => settings,
    load: () => Promise.resolve(settings),
    set: () => {
      throw new Error('org execution replica is read-only');
    },
    evict: () => undefined,
  };
}

export function createSnapshotFileRules(snapshot: OrgExecutionSnapshot): FileAccessRulePort {
  const rules = snapshot.fileAccessRules;
  return {
    list: async (orgId) => rules.filter((rule) => rule.orgId === orgId),
    listForAgent: async (orgId, agentId) =>
      rules.filter(
        (rule) => rule.orgId === orgId && (rule.agentId === agentId || rule.agentId === null),
      ),
    insert: () => {
      throw new Error('org execution replica is read-only');
    },
    remove: () => {
      throw new Error('org execution replica is read-only');
    },
  } as FileAccessRulePort;
}
