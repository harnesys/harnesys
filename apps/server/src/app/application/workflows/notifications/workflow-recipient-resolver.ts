import { Injectable } from '@harnesys/brix';
import type { WorkflowHumanAssignee, WorkflowNotifyTarget } from '@harnesys/contracts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { MembershipRepository } from '../../../domain/identity/membership-repository.port.ts';
import { orgRoleCapability } from '../../../domain/identity/org-role-capability.ts';
import { WorkflowIssueActorsPort } from '../../../domain/workflow/run/workflow-issue-actors.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';

export type UnresolvedNotifyTargetReason =
  | 'actor_not_found'
  | 'actor_inactive'
  | 'actor_not_user'
  | 'role_empty'
  | 'initiator_unresolved'
  | 'issue_unresolved';

export type WorkflowNotifyTargetKind =
  | 'actor'
  | 'org-role'
  | 'issue-assignee'
  | 'issue-author'
  | 'initiator';

export interface UnresolvedNotifyTarget {
  kind: WorkflowNotifyTargetKind;
  reason: UnresolvedNotifyTargetReason;
  /** Explicit actor/org-role targets must resolve to an active user; contextual targets may fall back. */
  blocking: boolean;
  actorId?: string;
  role?: 'owner' | 'admin';
}

export interface ResolvedNotifyTargets {
  actorIds: string[];
  unresolved: UnresolvedNotifyTarget[];
}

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
  ): Promise<ResolvedNotifyTargets> {
    const result = new Set<string>();
    const unresolved: UnresolvedNotifyTarget[] = [];
    for (const target of targets) {
      const entry = await this.resolveNotifyTarget(orgId, run, target, result);
      if (entry !== null) {
        unresolved.push(entry);
      }
    }
    return { actorIds: [...result], unresolved };
  }

  private async resolveNotifyTarget(
    orgId: string,
    run: WorkflowRunRecord,
    target: WorkflowNotifyTarget,
    result: Set<string>,
  ): Promise<UnresolvedNotifyTarget | null> {
    switch (target.kind) {
      case 'actor':
        return await this.resolveActorTarget(orgId, target.actorId, result);
      case 'org-role':
        return await this.resolveRoleTarget(orgId, target.role, result);
      case 'initiator':
        return await this.resolveInitiatorTarget(orgId, run, result);
      case 'issue-assignee':
      case 'issue-author':
        return await this.resolveIssueTarget(orgId, run, target.kind, result);
    }
  }

  private async resolveActorTarget(
    orgId: string,
    actorId: string,
    result: Set<string>,
  ): Promise<UnresolvedNotifyTarget | null> {
    const status = await this.addUserActorWithStatus(orgId, actorId, result);
    if (status === 'resolved') {
      return null;
    }
    return {
      kind: 'actor',
      actorId,
      reason: unresolvedActorReason(status),
      blocking: true,
    };
  }

  private async resolveRoleTarget(
    orgId: string,
    role: 'owner' | 'admin',
    result: Set<string>,
  ): Promise<UnresolvedNotifyTarget | null> {
    const added = await this.addOrgRole(orgId, role, result);
    return added === 0 ? { kind: 'org-role', role, reason: 'role_empty', blocking: true } : null;
  }

  private async resolveInitiatorTarget(
    orgId: string,
    run: WorkflowRunRecord,
    result: Set<string>,
  ): Promise<UnresolvedNotifyTarget | null> {
    const status = await this.addUserActorWithStatus(orgId, run.initiator?.id, result);
    return status === 'resolved'
      ? null
      : { kind: 'initiator', reason: 'initiator_unresolved', blocking: false };
  }

  private async resolveIssueTarget(
    orgId: string,
    run: WorkflowRunRecord,
    kind: 'issue-assignee' | 'issue-author',
    result: Set<string>,
  ): Promise<UnresolvedNotifyTarget | null> {
    const issueId = run.originRef?.issueId;
    if (issueId === undefined) {
      return { kind, reason: 'issue_unresolved', blocking: false };
    }
    const issue = await this.issueActors.lookup(orgId, issueId);
    const actorId =
      kind === 'issue-assignee' ? (issue?.assigneeActorId ?? null) : (issue?.authorActorId ?? null);
    const status = await this.addUserActorWithStatus(orgId, actorId, result);
    return status === 'resolved' ? null : { kind, reason: 'issue_unresolved', blocking: false };
  }

  private async addOrgRole(
    orgId: string,
    role: 'owner' | 'admin',
    result: Set<string>,
  ): Promise<number> {
    const capability = orgRoleCapability(role);
    let matched = 0;
    for (const membership of await this.memberships.listByOrg(orgId)) {
      if (!membership.capabilities.includes(capability)) {
        continue;
      }
      const actor = await this.actors.findByRef(orgId, 'user', membership.userId);
      if (isActiveUser(actor)) {
        result.add(actor.id);
        matched += 1;
      }
    }
    return matched;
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
    await this.addUserActorWithStatus(orgId, actorId, result);
  }

  private async addUserActorWithStatus(
    orgId: string,
    actorId: string | null | undefined,
    result: Set<string>,
  ): Promise<'resolved' | 'missing' | 'inactive' | 'not_user'> {
    if (actorId === undefined || actorId === null || actorId.length === 0) {
      return 'missing';
    }
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      return 'missing';
    }
    if (actor.kind !== 'user') {
      return 'not_user';
    }
    if (actor.status !== 'active') {
      return 'inactive';
    }
    result.add(actor.id);
    return 'resolved';
  }
}

function isActiveUser(actor: ActorRecord | null): actor is ActorRecord {
  return actor !== null && actor.kind === 'user' && actor.status === 'active';
}

function unresolvedActorReason(
  status: 'missing' | 'inactive' | 'not_user',
): UnresolvedNotifyTargetReason {
  if (status === 'missing') {
    return 'actor_not_found';
  }
  if (status === 'inactive') {
    return 'actor_inactive';
  }
  return 'actor_not_user';
}
