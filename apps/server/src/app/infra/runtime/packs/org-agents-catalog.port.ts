import type {
  CreateModePresetBody,
  ModePresetPublic,
  UpdateModePresetBody,
} from '@harnesys/contracts';
import type {
  AgentChangeRevertResult,
  AgentChangeSetCatalogResult,
  AgentChangeSetInput,
  AgentChangeStatus,
  AgentChangeSummary,
  AgentDetails,
  CapabilityScope,
  ThreadModeSwitchInput,
} from 'harnesys';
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
    const selfAdmin = this.requireSelfAdmin('modes_switch');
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

  async getDetails(scope: CapabilityScope, agentId: string): Promise<AgentDetails | null> {
    const selfAdmin = this.requireSelfAdmin('agents_get');
    const agent = await resolveAgentTarget(this.deps.agents, scope.orgId, agentId);
    const snapshot = await selfAdmin.snapshotOf(agent);
    const owner =
      agent.ownerActorId === null
        ? null
        : await selfAdmin.actors.findById(scope.orgId, agent.ownerActorId);
    return agentDetailsOf(
      agent,
      snapshot,
      owner === null ? null : { actorId: owner.id, name: owner.displayName },
    );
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
