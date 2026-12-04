import { Injectable } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EscalationPolicyRepositoryPort } from '../../domain/escalation/escalation.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import type {
  DepartureAgentRef,
  DepartureEscalationStepRef,
  DepartureUnitRef,
} from '../identity/member-departure-impact.use-case.ts';
import { assertAgentWriteAccess } from './agent.helpers.ts';
import { AgentDeletionService } from './agent-deletion.service.ts';

export interface AgentDeletionImpactView {
  actorId: string | null;
  units: DepartureUnitRef[];
  openAssignments: number;
  ownThreads: number;
  groupThreads: number;
  activeRuns: number;
  subagents: DepartureAgentRef[];
  escalationSteps: DepartureEscalationStepRef[];
}

export interface AgentDeletionImpactRequest {
  orgId: string;
  agentId: string;
  principal?: Principal | null;
}

@Injectable()
export class GetAgentDeletionImpactUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly assignments: IssueAssignmentPort,
    private readonly policies: EscalationPolicyRepositoryPort,
    private readonly deletion: AgentDeletionService,
  ) {}

  async execute(request: AgentDeletionImpactRequest): Promise<AgentDeletionImpactView> {
    assertAgentWriteAccess(request.principal, request.orgId);
    const { orgId, agentId } = request;
    const actor = await this.actors.findByRef(orgId, 'agent', agentId);
    const [agentRows, policies, threads] = await Promise.all([
      this.agents.list(orgId),
      this.policies.list(orgId),
      this.deletion.impact(orgId, agentId),
    ]);
    const actorId = actor?.id ?? null;
    const [units, assignmentCounts] =
      actorId === null
        ? [[], []]
        : await Promise.all([
            this.actors.listUnitsByActorIds(orgId, [actorId]),
            this.assignments.countOpenAssignments(orgId, [actorId]),
          ]);
    return {
      actorId,
      units: units.map((unit) => ({
        id: unit.unitId,
        name: unit.unitName,
        role: unit.role,
        isPrimary: unit.isPrimary,
      })),
      openAssignments: assignmentCounts[0]?.count ?? 0,
      ownThreads: threads.ownThreads,
      groupThreads: threads.groupThreads,
      activeRuns: threads.activeRuns,
      subagents: agentRows
        .filter((row) => row.parentId === agentId)
        .map((row) => ({ id: row.id, name: row.name })),
      escalationSteps: policies.flatMap((policy) =>
        policy.steps
          .filter((step) => step.target.kind === 'actor' && step.target.actorId === actorId)
          .map((step) => ({
            policyId: policy.id,
            policyName: policy.name,
            event: policy.event,
            position: step.position,
            enabled: policy.enabled,
          })),
      ),
    };
  }
}
