import { Injectable, ValidationException } from '@harnesys/brix';
import type {
  CreateDepartmentBody,
  CreateEscalationPolicyBody,
  DepartmentChainResponse,
  DepartmentPublic,
  EscalationEventPublic,
  EscalationPolicyPreviewResponse,
  EscalationPolicyPublic,
  IssueBoardPublic,
  ListEscalationEventsQuery,
  TeamBootstrapBody,
  TeamBootstrapResult,
  UpdateEscalationPolicyBody,
} from '@harnesys/contracts';
import {
  type CapabilityScope,
  type OrgActorPrimaryUnitInput,
  type OrgActorPrimaryUnitResult,
  type OrgAdminPort,
  type OrgAgentOwnerInput,
  type OrgAgentOwnerResult,
  type OrgBoardUnitInput,
  type OrgEscalationPolicyDeleteInput,
  type OrgMemberRemoveInput,
  type OrgMemberRow,
  type OrgMemberUpdateInput,
  type OrgMemberUpdateResult,
  type OrgUnitChainInput,
  type OrgUnitDeleteInput,
  type OrgUnitMemberAddInput,
  type OrgUnitMemberRemoveInput,
  type OrgUnitMemberUpdateInput,
  type OrgUnitUpdateInput,
} from 'harnesys';
import { CollaborationActorResolver } from '../../../application/actors/collaboration-actor.resolver.ts';
import { requireAgent } from '../../../application/agents/agent.helpers.ts';
import { DepartmentMembershipService } from '../../../application/departments/department-membership.service.ts';
import { areKnownCapabilities } from '../../../application/identity/capability-filter.ts';
import {
  ActorDeparted,
  ActorInactive,
  ActorKindMismatch,
  ActorNotFound,
} from '../../../domain/actor/actor.error.ts';
import { toActorRef } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { ROLE_PRESETS, roleFromCapabilities } from '../../../domain/identity/role-presets.ts';
import { OrgAdminUseCases } from './org-admin.use-cases.ts';

@Injectable()
export class OrgAdminPackPort implements OrgAdminPort {
  constructor(
    private readonly useCases: OrgAdminUseCases,
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly memberships: DepartmentMembershipService,
    private readonly actingActors: CollaborationActorResolver,
  ) {}

  async unitCreate(scope: CapabilityScope, body: CreateDepartmentBody): Promise<DepartmentPublic> {
    await this.assertActingAgent(scope);
    return await this.useCases.departments.create.execute({ orgId: scope.orgId, body });
  }

  async unitUpdate(scope: CapabilityScope, input: OrgUnitUpdateInput): Promise<DepartmentPublic> {
    await this.assertActingAgent(scope);
    const { departmentId, ...body } = input;
    return await this.useCases.departments.update.execute({
      orgId: scope.orgId,
      departmentId,
      body,
    });
  }

  async unitDelete(scope: CapabilityScope, input: OrgUnitDeleteInput): Promise<void> {
    await this.assertActingAgent(scope);
    this.requireConfirm(input.confirm, 'org_unit action "delete"');
    await this.useCases.departments.delete.execute({
      orgId: scope.orgId,
      departmentId: input.departmentId,
    });
  }

  async unitMemberAdd(
    scope: CapabilityScope,
    input: OrgUnitMemberAddInput,
  ): Promise<DepartmentPublic> {
    await this.assertActingAgent(scope);
    const { departmentId, ...body } = input;
    return await this.useCases.departments.addMember.execute({
      orgId: scope.orgId,
      departmentId,
      body,
    });
  }

  async unitMemberUpdate(
    scope: CapabilityScope,
    input: OrgUnitMemberUpdateInput,
  ): Promise<DepartmentPublic> {
    await this.assertActingAgent(scope);
    const { departmentId, actorId, role, isPrimary } = input;
    return await this.useCases.departments.updateMember.execute({
      orgId: scope.orgId,
      departmentId,
      actorId,
      body: {
        ...(role === undefined ? {} : { role }),
        ...(isPrimary === undefined ? {} : { isPrimary }),
      },
    });
  }

  async unitMemberRemove(scope: CapabilityScope, input: OrgUnitMemberRemoveInput): Promise<void> {
    await this.assertActingAgent(scope);
    await this.useCases.departments.removeMember.execute({
      orgId: scope.orgId,
      departmentId: input.departmentId,
      actorId: input.actorId,
    });
  }

  async unitChain(
    scope: CapabilityScope,
    input: OrgUnitChainInput,
  ): Promise<DepartmentChainResponse> {
    await this.assertActingAgent(scope);
    return await this.useCases.departments.chain.execute({
      orgId: scope.orgId,
      departmentId: input.departmentId,
      mode: input.mode,
    });
  }

  async actorPrimaryUnitSet(
    scope: CapabilityScope,
    input: OrgActorPrimaryUnitInput,
  ): Promise<OrgActorPrimaryUnitResult> {
    await this.assertActingAgent(scope);
    await this.memberships.setPrimary({
      orgId: scope.orgId,
      actorId: input.actorId,
      departmentId: input.departmentId,
    });
    return { actorId: input.actorId, departmentId: input.departmentId };
  }

  async memberList(scope: CapabilityScope): Promise<OrgMemberRow[]> {
    await this.assertActingAgent(scope);
    const rows = await this.useCases.people.list.execute({ orgId: scope.orgId });
    return rows.map((row) => ({
      userId: row.userId,
      login: row.login,
      name: row.name,
      color: row.color,
      role: roleFromCapabilities(row.capabilities),
      capabilities: row.capabilities,
      updatedAt: row.updatedAt,
    }));
  }

  async memberUpdate(
    scope: CapabilityScope,
    input: OrgMemberUpdateInput,
  ): Promise<OrgMemberUpdateResult> {
    await this.assertActingAgent(scope);
    const hasRole = input.role !== undefined;
    const hasCapabilities = input.capabilities !== undefined;
    if (hasRole === hasCapabilities) {
      throw new ValidationException(
        'org_member action "update" takes exactly one of role or capabilities; role applies a preset, capabilities replaces the full set',
      );
    }
    const capabilities =
      input.role === undefined ? (input.capabilities ?? []) : [...ROLE_PRESETS[input.role]];
    if (!areKnownCapabilities(capabilities)) {
      throw new ValidationException(
        'capabilities must be a non-empty array of known capability names; read org_member action "list" for the current set',
      );
    }
    const record = await this.useCases.people.update.execute({
      orgId: scope.orgId,
      userId: input.userId,
      capabilities,
      actorAgentId: scope.agentId,
    });
    return {
      userId: record.userId,
      role: roleFromCapabilities(record.capabilities),
      capabilities: record.capabilities,
      updatedAt: record.updatedAt,
    };
  }

  async memberRemove(scope: CapabilityScope, input: OrgMemberRemoveInput): Promise<void> {
    await this.assertActingAgent(scope);
    this.requireConfirm(input.confirm, 'org_member action "remove"');
    await this.useCases.people.remove.execute({
      orgId: scope.orgId,
      userId: input.userId,
      actorAgentId: scope.agentId,
      acknowledge: input.acknowledge ?? false,
    });
  }

  async agentOwnerSet(
    scope: CapabilityScope,
    input: OrgAgentOwnerInput,
  ): Promise<OrgAgentOwnerResult> {
    await this.assertActingAgent(scope);
    await requireAgent(this.agents, scope.orgId, input.agentId);
    const owner = await this.resolveOwner(scope.orgId, input.ownerActorId);
    const updated = await this.agents.update(scope.orgId, input.agentId, {
      ownerActorId: input.ownerActorId,
    });
    return {
      agentId: updated.id,
      ownerActorId: updated.ownerActorId ?? null,
      owner: owner === null ? null : toActorRef(owner),
    };
  }

  async boardUnitSet(scope: CapabilityScope, input: OrgBoardUnitInput): Promise<IssueBoardPublic> {
    await this.assertActingAgent(scope);
    const result = await this.useCases.boards.update.execute({
      orgId: scope.orgId,
      boardId: input.boardId,
      body: { departmentId: input.departmentId },
    });
    return result.board;
  }

  async escalationPolicyList(scope: CapabilityScope): Promise<EscalationPolicyPublic[]> {
    await this.assertActingAgent(scope);
    return (await this.useCases.escalations.list.execute({ orgId: scope.orgId })).items;
  }

  async escalationPolicyCreate(
    scope: CapabilityScope,
    body: CreateEscalationPolicyBody,
  ): Promise<EscalationPolicyPublic> {
    await this.assertActingAgent(scope);
    return await this.useCases.escalations.create.execute({ orgId: scope.orgId, body });
  }

  async escalationPolicyUpdate(
    scope: CapabilityScope,
    policyId: string,
    body: UpdateEscalationPolicyBody,
  ): Promise<EscalationPolicyPublic> {
    await this.assertActingAgent(scope);
    return await this.useCases.escalations.update.execute({
      orgId: scope.orgId,
      policyId,
      body,
    });
  }

  async escalationPolicyDelete(
    scope: CapabilityScope,
    input: OrgEscalationPolicyDeleteInput,
  ): Promise<void> {
    await this.assertActingAgent(scope);
    this.requireConfirm(input.confirm, 'org_escalation_policy action "delete"');
    await this.useCases.escalations.delete.execute({
      orgId: scope.orgId,
      policyId: input.policyId,
    });
  }

  async escalationPolicyPreview(
    scope: CapabilityScope,
    policyId: string,
    issueId?: string,
  ): Promise<EscalationPolicyPreviewResponse> {
    await this.assertActingAgent(scope);
    return await this.useCases.escalations.preview.execute({
      orgId: scope.orgId,
      policyId,
      ...(issueId === undefined ? {} : { issueId }),
    });
  }

  async escalationEvents(
    scope: CapabilityScope,
    query: ListEscalationEventsQuery,
  ): Promise<EscalationEventPublic[]> {
    await this.assertActingAgent(scope);
    return (await this.useCases.escalations.events.execute({ orgId: scope.orgId, query })).items;
  }

  async teamBootstrap(
    scope: CapabilityScope,
    body: TeamBootstrapBody,
  ): Promise<TeamBootstrapResult> {
    await this.assertActingAgent(scope);
    return await this.useCases.teams.bootstrap.execute({
      orgId: scope.orgId,
      body,
      actorAgentId: scope.agentId,
    });
  }

  private async assertActingAgent(scope: CapabilityScope): Promise<void> {
    const actorId = await this.actingActors.resolveRequired({
      orgId: scope.orgId,
      agentId: scope.agentId,
    });
    const actor = await this.actors.findById(scope.orgId, actorId);
    if (actor === null) {
      throw new ActorNotFound(actorId);
    }
    if (actor.status === 'departed') {
      throw new ActorDeparted(actorId);
    }
    if (actor.status !== 'active') {
      throw new ActorInactive(actorId);
    }
  }

  private requireConfirm(confirm: boolean, tool: string): void {
    if (!confirm) {
      throw new ValidationException(
        `${tool} is destructive: pass confirm=true after reading the target and its impact`,
      );
    }
  }

  private async resolveOwner(orgId: string, actorId: string | null) {
    if (actorId === null) {
      return null;
    }
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      throw new ActorNotFound(actorId);
    }
    if (actor.kind !== 'user') {
      throw new ActorKindMismatch(actorId, 'user', actor.kind);
    }
    if (actor.status === 'departed') {
      throw new ActorDeparted(actorId);
    }
    if (actor.status !== 'active') {
      throw new ActorInactive(actorId);
    }
    return actor;
  }
}
