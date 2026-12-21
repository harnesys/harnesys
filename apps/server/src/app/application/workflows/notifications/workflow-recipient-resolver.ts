import { Injectable } from '@harnesys/brix';
import type { WorkflowHumanAssignee, WorkflowNotifyTarget } from '@harnesys/contracts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { MembershipRepository } from '../../../domain/identity/membership-repository.port.ts';
import { orgRoleCapability } from '../../../domain/identity/org-role-capability.ts';
import { WorkflowIssueActorsPort } from '../../../domain/workflow/run/workflow-issue-actors.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';

@Injectable()
export class WorkflowRecipientResolver {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly memberships: MembershipRepository,
    private readonly issueActors: WorkflowIssueActorsPort,
  ) {}

  async resolveHumanAssignee(
    orgId: string,
    run: WorkflowRunRecord,
    assignee: WorkflowHumanAssignee | null | undefined,
  ): Promise<string[]> {
    const result = new Set<string>();
    if (assignee !== null && assignee !== undefined) {
      await this.addAssigneeSources(orgId, run, assignee, result);
    }
    if (result.size === 0) {
      await this.addOrgLeadersOrAnyUser(orgId, result);
    }
    return [...result];
  }

  private async addAssigneeSources(
    orgId: string,
    run: WorkflowRunRecord,
    assignee: WorkflowHumanAssignee,
    result: Set<string>,
  ): Promise<void> {
    for (const actorId of assignee.actorIds ?? []) {
      await this.addUserActor(orgId, actorId, result);
    }
    for (const role of assignee.orgRoles ?? []) {
      await this.addOrgRole(orgId, role, result);
    }
    if (assignee.initiator === true) {
      await this.addUserActor(orgId, run.initiator?.id, result);
    }
    if (assignee.issueAssignee === true || assignee.issueAuthor === true) {
      await this.addIssueAssignees(orgId, run, assignee, result);
    }
  }

  private async addIssueAssignees(
    orgId: string,
    run: WorkflowRunRecord,
    assignee: WorkflowHumanAssignee,
    result: Set<string>,
  ): Promise<void> {
    const issueId = run.originRef?.issueId;
    if (issueId === undefined) {
      return;
    }
    const issue = await this.issueActors.lookup(orgId, issueId);
    if (assignee.issueAssignee === true) {
      await this.addUserActor(orgId, issue?.assigneeActorId, result);
    }
    if (assignee.issueAuthor === true) {
      await this.addUserActor(orgId, issue?.authorActorId, result);
    }
  }

  async resolveRunInitiatorOrLeaders(orgId: string, run: WorkflowRunRecord): Promise<string[]> {
    const result = new Set<string>();
    await this.addUserActor(orgId, run.initiator?.id, result);
    if (result.size === 0) {
      await this.addOrgLeadersOrAnyUser(orgId, result);
    }
    return [...result];
  }

  async resolveNotifyTargets(
    orgId: string,
    run: WorkflowRunRecord,
    targets: readonly WorkflowNotifyTarget[],
  ): Promise<string[]> {
    const result = new Set<string>();
    for (const target of targets) {
      switch (target.kind) {
        case 'actor':
          await this.addUserActor(orgId, target.actorId, result);
          break;
        case 'org-role':
          await this.addOrgRole(orgId, target.role, result);
          break;
        case 'initiator':
          await this.addUserActor(orgId, run.initiator?.id, result);
          break;
        case 'issue-assignee':
        case 'issue-author': {
          const issueId = run.originRef?.issueId;
          if (issueId === undefined) {
            break;
          }
          const issue = await this.issueActors.lookup(orgId, issueId);
          await this.addUserActor(
            orgId,
            target.kind === 'issue-assignee'
              ? (issue?.assigneeActorId ?? null)
              : (issue?.authorActorId ?? null),
            result,
          );
          break;
        }
      }
    }
    return [...result];
  }

  private async addOrgRole(
    orgId: string,
    role: 'owner' | 'admin',
    result: Set<string>,
  ): Promise<void> {
    const capability = orgRoleCapability(role);
    for (const membership of await this.memberships.listByOrg(orgId)) {
      if (!membership.capabilities.includes(capability)) {
        continue;
      }
      const actor = await this.actors.findByRef(orgId, 'user', membership.userId);
      if (isActiveUser(actor)) {
        result.add(actor.id);
      }
    }
  }

  private async addOrgLeadersOrAnyUser(orgId: string, result: Set<string>): Promise<void> {
    const leaders = new Set<string>();
    for (const membership of await this.memberships.listByOrg(orgId)) {
      if (
        !membership.capabilities.includes('org.delete') &&
        !membership.capabilities.includes('org.update')
      ) {
        continue;
      }
      const actor = await this.actors.findByRef(orgId, 'user', membership.userId);
      if (isActiveUser(actor)) {
        leaders.add(actor.id);
      }
    }
    if (leaders.size > 0) {
      for (const actorId of leaders) {
        result.add(actorId);
      }
      return;
    }
    for (const actor of await this.actors.listAll(orgId)) {
      if (isActiveUser(actor)) {
        result.add(actor.id);
      }
    }
  }

  private async addUserActor(
    orgId: string,
    actorId: string | null | undefined,
    result: Set<string>,
  ): Promise<void> {
    if (actorId === undefined || actorId === null || actorId.length === 0) {
      return;
    }
    const actor = await this.actors.findById(orgId, actorId);
    if (isActiveUser(actor)) {
      result.add(actor.id);
    }
  }
}

function isActiveUser(actor: ActorRecord | null): actor is ActorRecord {
  return actor !== null && actor.kind === 'user' && actor.status === 'active';
}
