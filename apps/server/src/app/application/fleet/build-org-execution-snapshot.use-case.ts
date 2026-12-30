import { createHash } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import {
  ORG_EXECUTION_SNAPSHOT_SCHEMA_VERSION,
  type OrgExecutionSnapshot,
  OrgExecutionSnapshotSchema,
  type ProviderSnapshot,
} from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import {
  LEGACY_PROVIDER_SECRET_PREFIX,
  parseVaultRef,
  VAULT_SECRET_PREFIX,
} from '../../domain/secret/vault-keys.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ownerRefsOf, toAgentPublic } from '../agents/agent.helpers.ts';

interface CachedOrgSnapshot {
  contentHash: string;
  revision: number;
  snapshot: OrgExecutionSnapshot;
}

@Injectable()
export class BuildOrgExecutionSnapshotUseCase {
  private readonly lastParsed = new Map<string, CachedOrgSnapshot>();

  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly sources: SourceRegistryPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly orgSettings: OrgSettingsPort,
    private readonly revisions: OrgConfigRevisionPort,
    private readonly hub: FleetHubPort,
    private readonly fileRules: FileAccessRulePort,
    private readonly actors: ActorDirectoryPort,
    private readonly nodes: NodeRepository,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly worktrees: RepositoryWorktreePort,
  ) {}

  async execute(orgId: string): Promise<OrgExecutionSnapshot> {
    const assembled = await this.assemble(orgId);
    const { revision, bumped } = await this.revisions.sync(orgId, assembled.contentHash);
    if (!bumped) {
      const cached = this.lastParsed.get(orgId);
      if (
        cached !== undefined &&
        cached.contentHash === assembled.contentHash &&
        cached.revision === revision
      ) {
        return cached.snapshot;
      }
    }
    const snapshot = OrgExecutionSnapshotSchema.parse({
      schemaVersion: ORG_EXECUTION_SNAPSHOT_SCHEMA_VERSION,
      revision,
      ...assembled.payload,
    });
    this.lastParsed.set(orgId, { contentHash: assembled.contentHash, revision, snapshot });
    if (bumped) {
      this.hub.broadcastToOrg(orgId, JSON.stringify({ kind: 'SNAPSHOT', snapshot }));
    }
    return snapshot;
  }

  /** Syncs the org revision and broadcasts only when content changed, skipping schema validation when unchanged. */
  async pushIfChanged(orgId: string): Promise<boolean> {
    const assembled = await this.assemble(orgId);
    const { revision, bumped } = await this.revisions.sync(orgId, assembled.contentHash);
    if (!bumped) {
      return false;
    }
    const snapshot = OrgExecutionSnapshotSchema.parse({
      schemaVersion: ORG_EXECUTION_SNAPSHOT_SCHEMA_VERSION,
      revision,
      ...assembled.payload,
    });
    this.lastParsed.set(orgId, { contentHash: assembled.contentHash, revision, snapshot });
    this.hub.broadcastToOrg(orgId, JSON.stringify({ kind: 'SNAPSHOT', snapshot }));
    return true;
  }

  private async assemble(orgId: string) {
    const agentRecords = await this.agents.list(orgId);
    const owners = await ownerRefsOf(orgId, agentRecords, this.actors);
    const agents = agentRecords.map((record) => {
      const ownerActorId = record.ownerActorId ?? null;
      return toAgentPublic(
        record,
        ownerActorId === null ? null : (owners.get(ownerActorId) ?? null),
      );
    });
    const sources = (await this.sources.list(orgId)).map((source) => ({
      id: source.id,
      orgId: source.orgId,
      name: source.name,
      distribution: source.distribution,
      uiVisibility: source.uiVisibility,
      isDefault: source.isDefault,
      vcs: source.vcs,
      availability: source.availability,
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
    }));
    const repositoryWorktrees = (
      await Promise.all(sources.map((source) => this.worktrees.listForSource(orgId, source.id)))
    )
      .flat()
      .filter((worktree) => worktree.layoutVersion === 2)
      .map((worktree) => ({
        id: worktree.id,
        sourceId: worktree.sourceId,
        hostId: worktree.hostId,
        branch: worktree.branch,
        path: worktree.path,
        isPrimary: worktree.isPrimary,
        state: worktree.state,
      }));
    const hosts = (await this.nodes.list(orgId)).map((node) => ({ id: node.id, name: node.name }));
    const connections = (await this.connections.list(orgId)).map((connection) => ({
      id: connection.id,
      name: connection.name,
    }));
    const providerRows = await this.providers.list(orgId);
    const providers: ProviderSnapshot[] = providerRows.map((provider) => ({
      id: provider.id,
      orgId: provider.orgId,
      name: provider.name,
      driver: provider.driver,
      apiUrl: provider.apiUrl,
      apiKeyRef: providerApiKeyRef(provider.id, provider.apiKey),
      headers: provider.headers,
      enabled: provider.enabled,
      maxConcurrent: provider.maxConcurrent,
      rateLimits: provider.rateLimits,
      createdAt: provider.createdAt,
      updatedAt: provider.updatedAt,
    }));
    const models = (
      await Promise.all(
        providerRows.map((provider) => this.models.listByProvider(orgId, provider.id)),
      )
    ).flatMap((rows) =>
      rows.map((model) => ({
        id: model.id,
        providerId: model.providerId,
        name: model.name,
        kind: model.kind,
        metadata: model.metadata,
        createdAt: model.createdAt,
        updatedAt: model.updatedAt,
      })),
    );
    const settings = await this.orgSettings.load(orgId);
    const fileAccessRules = await this.fileRules.list(orgId);
    const payload = {
      agents,
      sources,
      repositoryWorktrees,
      hosts,
      connections,
      providers,
      models,
      fileAccessRules,
      runtime: {
        skillsSourceAutoLoad: settings.skillsSourceAutoLoad,
        skillsEnabled: settings.skillsEnabled,
        skillsPolicy: settings.skillsPolicy,
        maxConcurrentRuns: settings.maxConcurrentRuns,
        timezone: settings.timezone,
        browser: settings.browser,
        webSearch: settings.webSearch,
        orgDailyBudgetUsd: settings.orgDailyBudgetUsd,
        workflowAgentConcurrency: settings.workflowAgentConcurrency,
        workflowsEnabled: settings.workflowsEnabled,
        autoMode: settings.autoMode,
      },
    };
    return { payload, contentHash: hashSnapshotContent(payload) };
  }

  async pushToNode(orgId: string, nodeId: string): Promise<OrgExecutionSnapshot> {
    const snapshot = await this.execute(orgId);
    this.hub.sendToPeer(orgId, nodeId, JSON.stringify({ kind: 'SNAPSHOT', snapshot }));
    return snapshot;
  }
}

export function providerApiKeyRef(providerId: string, apiKey: string | null): string | null {
  if (!apiKey) {
    return `${LEGACY_PROVIDER_SECRET_PREFIX}${providerId}`;
  }
  const ref = parseVaultRef(apiKey);
  if (ref?.kind === 'secret') {
    return `${VAULT_SECRET_PREFIX}${ref.name}`;
  }
  if (apiKey.startsWith(LEGACY_PROVIDER_SECRET_PREFIX)) {
    return apiKey;
  }
  return `${LEGACY_PROVIDER_SECRET_PREFIX}${providerId}`;
}

function hashSnapshotContent(content: unknown): string {
  return createHash('sha256').update(stableStringify(content)).digest('hex');
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}
