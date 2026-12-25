import type {
  CreateModePresetBody,
  ModePresetPublic,
  UpdateModePresetBody,
  WorkspaceRef,
} from '@harnesys/contracts';
import type {
  AgentChangeRevertResult,
  AgentChangeSetCatalogResult,
  AgentChangeSetInput,
  AgentChangeStatus,
  AgentChangeSummary,
  AgentDetails,
  AgentWorkspaceInput,
  CapabilityScope,
  ThreadModeSwitchInput,
  ThreadWorkspaceSwitchInput,
} from 'harnesys';
import { codedRunError } from 'harnesys';
import { resolveAgentTarget } from '../../../application/agents/agent-change-input.ts';
import type { AgentChangeRevertService } from '../../../application/agents/agent-change-revert.service.ts';
import type { AgentChangeSetService } from '../../../application/agents/agent-change-set.service.ts';
import type { ListAgentChangesUseCase } from '../../../application/agents/list-agent-changes.use-case.ts';
import type { CreateModePresetUseCase } from '../../../application/mode-presets/create-mode-preset.use-case.ts';
import type { DeleteModePresetUseCase } from '../../../application/mode-presets/delete-mode-preset.use-case.ts';
import type { ListModePresetsUseCase } from '../../../application/mode-presets/list-mode-presets.use-case.ts';
import type { UpdateModePresetUseCase } from '../../../application/mode-presets/update-mode-preset.use-case.ts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentValidationException } from '../../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type { AgentCapabilitySnapshot } from '../../../domain/agent/agent-change-gate.ts';
import type { AgentChangeStorePort } from '../../../domain/agent/agent-change-store.port.ts';
import type { OrgAudit, OrgAuditRow } from '../../../domain/fleet/org-audit.port.ts';
import type { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
import { agentDetailsOf } from './agent-capability-snapshot.ts';
import {
  type OrgAgentsCatalogBaseDeps,
  OrgAgentsCatalogBasePort,
} from './org-agents-catalog.base.ts';
import type { OrgAgentPaths } from './org-agents-paths.ts';

type CatalogDetails = AgentDetails & {
  sharedSourcePaths: string[];
  sourceLevels: Record<string, 'read' | 'edit'>;
  sourcesPathUnavailable?: number;
};

export type {
  OrgAgentsCatalogLocalWrites,
  OrgAgentsCatalogWrites,
} from './org-agents-catalog.base.ts';

export interface OrgAgentsSelfAdminDeps {
  changes: AgentChangeSetService;
  revert: AgentChangeRevertService;
  listChanges: ListAgentChangesUseCase;
  store: AgentChangeStorePort;
  snapshotOf: (agent: AgentRecord) => Promise<AgentCapabilitySnapshot>;
  actors: ActorDirectoryPort;
  modes: ModePresetRegistryPort;
  audit: OrgAudit;
  listModePresets: ListModePresetsUseCase;
  createModePreset: CreateModePresetUseCase;
  updateModePreset: UpdateModePresetUseCase;
  deleteModePreset: DeleteModePresetUseCase;
}

export interface OrgAgentsCatalogDeps extends OrgAgentsCatalogBaseDeps {
  selfAdmin?: OrgAgentsSelfAdminDeps;
  agentPaths?: OrgAgentPaths;
}

export class OrgAgentsCatalogPort extends OrgAgentsCatalogBasePort {
  constructor(private readonly catalogDeps: OrgAgentsCatalogDeps) {
    super(catalogDeps);
  }

  async changeSet(
    scope: CapabilityScope,
    input: AgentChangeSetInput,
    runId: string | null,
    threadId?: string | null,
  ): Promise<AgentChangeSetCatalogResult> {
    const selfAdmin = this.requireSelfAdmin('agent_change_set');
    return await selfAdmin.changes.request(
      {
        orgId: scope.orgId,
        callerAgentId: scope.agentId,
        runId,
        threadId: threadId ?? null,
      },
      input,
    );
  }

  async changeRevert(
    scope: CapabilityScope,
    changeId: string,
    _runId: string | null,
  ): Promise<AgentChangeRevertResult> {
    const selfAdmin = this.requireSelfAdmin('agent_change_revert');
    const change = await selfAdmin.store.get(scope.orgId, changeId);
    if (change === null) {
      throw new AgentValidationException(`unknown agent change "${changeId}"`);
    }
    if (change.agentId !== scope.agentId) {
      throw new AgentValidationException(
        'only changes to your own agent can be reverted here; ask the owner to revert changes to another agent',
      );
    }
    return await selfAdmin.revert.execute({
      orgId: scope.orgId,
      changeId,
      actor: { kind: 'agent', id: scope.agentId },
    });
  }

  async switchThreadMode(
    scope: CapabilityScope,
    input: ThreadModeSwitchInput,
    runId: string | null,
    threadId?: string | null,
  ): Promise<AgentChangeSetCatalogResult> {
    const selfAdmin = this.requireSelfAdmin('modes action "switch"');
    return await selfAdmin.changes.requestThreadMode(
      {
        orgId: scope.orgId,
        callerAgentId: scope.agentId,
        runId,
        threadId: threadId ?? null,
      },
      input,
    );
  }

  async switchThreadWorkspace(
    scope: CapabilityScope,
    input: ThreadWorkspaceSwitchInput,
    runId: string | null,
    threadId?: string | null,
  ): Promise<AgentChangeSetCatalogResult> {
    const selfAdmin = this.requireSelfAdmin('workspace_switch');
    return await selfAdmin.changes.requestThreadWorkspace(
      {
        orgId: scope.orgId,
        callerAgentId: scope.agentId,
        runId,
        threadId: threadId ?? null,
      },
      input,
    );
  }

  async resolveWorkspace(
    scope: CapabilityScope,
    input: AgentWorkspaceInput,
  ): Promise<WorkspaceRef> {
    return await this.requireAgentPaths('workspace path resolution').resolveWorkspace(scope, input);
  }

  async resolveSourcePaths(scope: CapabilityScope, paths: readonly string[]) {
    return await this.requireAgentPaths('source path resolution').resolveSourcePaths(scope, paths);
  }

  async sourcePathsByIds(scope: CapabilityScope, sourceIds: readonly string[]) {
    return await this.requireAgentPaths('source path resolution').sourcePathsByIds(
      scope,
      sourceIds,
    );
  }

  async getDetails(scope: CapabilityScope, agentId: string): Promise<CatalogDetails | null> {
    const selfAdmin = this.requireSelfAdmin('agents_get');
    const agent = await resolveAgentTarget(this.deps.agents, scope.orgId, agentId);
    const snapshot = await selfAdmin.snapshotOf(agent);
    const owner =
      agent.ownerActorId === null
        ? null
        : await selfAdmin.actors.findById(scope.orgId, agent.ownerActorId);
    const details = agentDetailsOf(
      agent,
      snapshot,
      owner === null ? null : { actorId: owner.id, name: owner.displayName },
    );
    return await this.withSourcePaths(scope, agent, details);
  }

  private async withSourcePaths(
    scope: CapabilityScope,
    agent: AgentRecord,
    details: AgentDetails,
  ): Promise<CatalogDetails> {
    const sourceIds = agent.sharedSourceIds;
    if (sourceIds.length === 0) {
      return { ...details, sharedSourcePaths: [], sourceLevels: {} };
    }
    const agentPaths = this.catalogDeps.agentPaths;
    if (agentPaths === undefined) {
      return {
        ...details,
        sharedSourcePaths: [],
        sourceLevels: {},
        sourcesPathUnavailable: sourceIds.length,
      };
    }
    const paths = await agentPaths.sourcePathsByIds(scope, sourceIds);
    const sharedSourcePaths: string[] = [];
    const sourceLevels: Record<string, 'read' | 'edit'> = {};
    let unavailable = 0;
    for (const sourceId of sourceIds) {
      const path = paths[sourceId] ?? null;
      if (path === null) {
        unavailable += 1;
        continue;
      }
      sharedSourcePaths.push(path);
      sourceLevels[path] = agent.sourceLevels[sourceId] ?? 'edit';
    }
    return {
      ...details,
      sharedSourcePaths,
      sourceLevels,
      ...(unavailable === 0 ? {} : { sourcesPathUnavailable: unavailable }),
    };
  }

  private requireAgentPaths(feature: string): OrgAgentPaths {
    const paths = this.catalogDeps.agentPaths;
    if (paths === undefined) {
      throw codedRunError(
        'RUN_HOST_UNKNOWN',
        `${feature} is unavailable: this host does not expose source path resolution`,
      );
    }
    return paths;
  }

  async listModePresets(scope: CapabilityScope): Promise<ModePresetPublic[]> {
    const selfAdmin = this.requireSelfAdmin('mode presets');
    const response = await selfAdmin.listModePresets.execute({ orgId: scope.orgId });
    return response.items;
  }

  async createModePreset(
    scope: CapabilityScope,
    body: CreateModePresetBody,
  ): Promise<ModePresetPublic> {
    const selfAdmin = this.requireSelfAdmin('mode presets');
    const created = await selfAdmin.createModePreset.execute({ orgId: scope.orgId, body });
    await this.auditModePreset(scope, 'mode.preset.created', created.id);
    return created;
  }

  async updateModePreset(
    scope: CapabilityScope,
    id: string,
    body: UpdateModePresetBody,
  ): Promise<ModePresetPublic> {
    const selfAdmin = this.requireSelfAdmin('mode presets');
    const updated = await selfAdmin.updateModePreset.execute({ orgId: scope.orgId, id, body });
    await this.auditModePreset(scope, 'mode.preset.updated', updated.id);
    return updated;
  }

  async deleteModePreset(scope: CapabilityScope, id: string): Promise<void> {
    const selfAdmin = this.requireSelfAdmin('mode presets');
    await selfAdmin.deleteModePreset.execute({ orgId: scope.orgId, id });
    await this.auditModePreset(scope, 'mode.preset.deleted', id);
  }

  private async auditModePreset(
    scope: CapabilityScope,
    action: string,
    resource: string,
  ): Promise<void> {
    const selfAdmin = this.requireSelfAdmin('mode presets');
    const row: OrgAuditRow = {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      actorKind: 'agent',
      actorId: scope.agentId,
      viaNodeId: null,
      action,
      resource,
      result: 'ok',
    };
    await selfAdmin.audit.append(scope.orgId, row);
  }

  async listChanges(
    scope: CapabilityScope,
    filter?: { agentId?: string; status?: AgentChangeStatus; limit?: number },
  ): Promise<AgentChangeSummary[]> {
    const selfAdmin = this.requireSelfAdmin('agent changes');
    return await selfAdmin.listChanges.execute({
      orgId: scope.orgId,
      ...(filter?.agentId === undefined ? {} : { agentId: filter.agentId }),
      ...(filter?.status === undefined ? {} : { status: filter.status }),
      ...(filter?.limit === undefined ? {} : { limit: filter.limit }),
    });
  }

  private requireSelfAdmin(feature: string): OrgAgentsSelfAdminDeps {
    const selfAdmin = this.catalogDeps.selfAdmin;
    if (selfAdmin === undefined) {
      throw new AgentValidationException(
        `${feature} is unavailable: this host has no agent change store`,
      );
    }
    return selfAdmin;
  }
}
