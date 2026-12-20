import { Injectable } from '@harnesys/brix';
import type { WorkflowHumanAssignee, WorkflowNotifyTarget } from '@harnesys/contracts';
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
    if (assignee === null || assignee === undefined) {
      this.addActor(result, run.initiator?.id);
      return [...result];
    }
    for (const actorId of assignee.actorIds ?? []) {
      result.add(actorId);
    }
    for (const role of assignee.orgRoles ?? []) {
      await this.addOrgRole(orgId, role, result);
    }
    if (assignee.initiator === true) {
      this.addActor(result, run.initiator?.id);
    }
    if (assignee.issueAssignee === true || assignee.issueAuthor === true) {
      const issueId = run.originRef?.issueId;
      if (issueId !== undefined) {
        const issue = await this.issueActors.lookup(orgId, issueId);
        if (assignee.issueAssignee === true) {
          this.addActor(result, issue?.assigneeActorId ?? null);
        }
        if (assignee.issueAuthor === true) {
          this.addActor(result, issue?.authorActorId ?? null);
        }
      }
    }
    if (result.size === 0) {
      this.addActor(result, run.initiator?.id);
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
          result.add(target.actorId);
          break;
        case 'org-role':
          await this.addOrgRole(orgId, target.role, result);
          break;
        case 'initiator':
          this.addActor(result, run.initiator?.id);
          break;
        case 'issue-assignee':
        case 'issue-author': {
          const issueId = run.originRef?.issueId;
          if (issueId === undefined) {
            break;
          }
          const issue = await this.issueActors.lookup(orgId, issueId);
          this.addActor(
            result,
            target.kind === 'issue-assignee'
              ? (issue?.assigneeActorId ?? null)
              : (issue?.authorActorId ?? null),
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
      if (actor !== null && actor.status === 'active') {
        result.add(actor.id);
      }
    }
  }

  private addActor(result: Set<string>, actorId: string | null | undefined): void {
    if (actorId !== undefined && actorId !== null && actorId.length > 0) {
      result.add(actorId);
    }
  }
}
