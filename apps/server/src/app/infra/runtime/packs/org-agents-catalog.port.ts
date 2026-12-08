import type {
  AgentChangeRevertResult,
  AgentChangeSetInput,
  AgentChangeSetResult,
  AgentChangeStatus,
  AgentChangeSummary,
  AgentDetails,
  CapabilityScope,
} from 'harnesys';
import { resolveAgentTarget } from '../../../application/agents/agent-change-input.ts';
import type { AgentChangeRevertService } from '../../../application/agents/agent-change-revert.service.ts';
import type { AgentChangeSetService } from '../../../application/agents/agent-change-set.service.ts';
import type { ListAgentChangesUseCase } from '../../../application/agents/list-agent-changes.use-case.ts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentValidationException } from '../../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type { AgentCapabilitySnapshot } from '../../../domain/agent/agent-change-gate.ts';
import type { AgentChangeStorePort } from '../../../domain/agent/agent-change-store.port.ts';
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
  ): Promise<AgentChangeSetResult> {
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
