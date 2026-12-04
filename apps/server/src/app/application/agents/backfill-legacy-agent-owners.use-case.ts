import { Injectable, Logger } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  AgentOwnerBackfillStatePort,
  type AgentOwnerBackfillStateRecord,
} from '../../domain/agent/agent-owner-backfill-state.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';

const ORG_DELETE = 'org.delete';

export interface BackfillLegacyAgentOwnersSummary {
  orgs: number;
  appliedOrgs: number;
  skippedOrgs: number;
  alreadyRecordedOrgs: number;
  failedOrgs: number;
  agentsUpdated: number;
}

type OrgBackfillOutcome =
  | { kind: 'applied'; updatedAgents: number }
  | { kind: 'skipped' }
  | { kind: 'already-recorded'; state: AgentOwnerBackfillStateRecord };

interface OwnerCandidateAssessment {
  ownerActorId: string | null;
  activePeople: number;
  ownerCandidates: number;
  reason: string | null;
}

@Injectable()
export class BackfillLegacyAgentOwnersUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly actors: ActorDirectoryPort,
    private readonly memberships: MembershipRepository,
    private readonly agents: AgentRegistryPort,
    private readonly states: AgentOwnerBackfillStatePort,
    private readonly transactions: OrgTransactionPort,
    private readonly logger: Logger,
  ) {}

  async execute(): Promise<BackfillLegacyAgentOwnersSummary> {
    const summary: BackfillLegacyAgentOwnersSummary = {
      orgs: 0,
      appliedOrgs: 0,
      skippedOrgs: 0,
      alreadyRecordedOrgs: 0,
      failedOrgs: 0,
      agentsUpdated: 0,
    };
    for (const org of this.store.list()) {
      summary.orgs += 1;
      try {
        const outcome = await this.backfillOrg(org.orgId);
        if (outcome.kind === 'applied') {
          summary.appliedOrgs += 1;
          summary.agentsUpdated += outcome.updatedAgents;
          this.logger.info(
            { orgId: org.orgId, updatedAgents: outcome.updatedAgents },
            'agent.owner.backfill.applied',
          );
          continue;
        }
        summary.skippedOrgs += 1;
        if (outcome.kind === 'already-recorded') {
          summary.alreadyRecordedOrgs += 1;
          this.logger.info(
            { orgId: org.orgId, status: outcome.state.status, reason: outcome.state.reason },
            'agent.owner.backfill.already-recorded',
          );
        }
      } catch (error) {
        summary.failedOrgs += 1;
        this.logger.warn(
          { orgId: org.orgId, error: error instanceof Error ? error.message : String(error) },
          'agent.owner.backfill.failed',
        );
      }
    }
    return summary;
  }

  private async backfillOrg(orgId: string): Promise<OrgBackfillOutcome> {
    const existing = await this.states.find(orgId);
    if (existing !== null) {
      return { kind: 'already-recorded', state: existing };
    }
    const assessment = await this.assessOwnerCandidate(orgId);
    const decidedAt = new Date().toISOString();
    if (assessment.ownerActorId === null) {
      await this.transactions.runInTransaction(orgId, () =>
        this.states.record({
          orgId,
          status: 'skipped',
          reason: assessment.reason,
          activePeople: assessment.activePeople,
          ownerCandidates: assessment.ownerCandidates,
          updatedAgents: 0,
          decidedAt,
        }),
      );
      return { kind: 'skipped' };
    }
    const ownerless = (await this.agents.list(orgId)).filter(
      (agent) => (agent.ownerActorId ?? null) === null,
    );
    await this.transactions.runInTransaction(orgId, async () => {
      for (const agent of ownerless) {
        await this.agents.update(orgId, agent.id, { ownerActorId: assessment.ownerActorId });
      }
      await this.states.record({
        orgId,
        status: 'applied',
        reason: null,
        activePeople: assessment.activePeople,
        ownerCandidates: assessment.ownerCandidates,
        updatedAgents: ownerless.length,
        decidedAt,
      });
    });
    return { kind: 'applied', updatedAgents: ownerless.length };
  }

  private async assessOwnerCandidate(orgId: string): Promise<OwnerCandidateAssessment> {
    const actors = await this.actors.listAll(orgId);
    const activePeople = actors.filter(
      (actor) => actor.kind === 'user' && actor.status === 'active',
    );
    const ownerMemberships = (await this.memberships.listByOrg(orgId)).filter((membership) =>
      membership.capabilities.includes(ORG_DELETE),
    );
    const base = {
      activePeople: activePeople.length,
      ownerCandidates: ownerMemberships.length,
    };
    if (activePeople.length !== 1 || ownerMemberships.length !== 1) {
      return {
        ownerActorId: null,
        ...base,
        reason: `expected exactly one active person and exactly one membership with ${ORG_DELETE}; found ${activePeople.length} active people and ${ownerMemberships.length} ${ORG_DELETE} memberships`,
      };
    }
    const onlyPerson = activePeople[0];
    const onlyMembership = ownerMemberships[0];
    if (onlyPerson === undefined || onlyMembership === undefined) {
      return { ownerActorId: null, ...base, reason: 'owner candidate could not be resolved' };
    }
    if (onlyPerson.refId !== onlyMembership.userId) {
      return {
        ownerActorId: null,
        ...base,
        reason: `the only ${ORG_DELETE} membership belongs to user ${onlyMembership.userId}, but the only active person actor is ${onlyPerson.refId}`,
      };
    }
    return { ownerActorId: onlyPerson.id, ...base, reason: null };
  }
}
