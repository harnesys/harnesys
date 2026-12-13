import { Injectable } from '@harnesys/brix';
import type { AssignmentReason, AssignmentTarget } from '@harnesys/contracts';
import { ActorDeparted, ActorInactive, ActorNotFound } from '../../domain/actor/actor.error.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { DepartmentMemberRecord } from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import {
  AssignmentTargetUnresolvedException,
  IssueHasActiveRunException,
  IssueNotFoundException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import type { IssueAssignmentRecord } from '../../domain/issue/issue-assignment.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import type { IssueRunStopReason } from '../../domain/issue/issue-run-stop-reason.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';
import { AssignmentNotifier } from './assignment-notifier.ts';

export interface AssignIssueInput {
  orgId: string;
  issueId: string;
  target: AssignmentTarget;
  byActorId: string | null;
  reason: AssignmentReason;
  note?: string | null;
  ruleId?: string | null;
  escalationEventId?: string | null;
  stopActiveRun?: boolean;
  notify?: boolean;
}

export interface UnassignIssueInput {
  orgId: string;
  issueId: string;
  byActorId: string | null;
  reason?: AssignmentReason;
  note?: string | null;
  stopActiveRun?: boolean;
}

export interface AssignmentResult {
  issue: IssueRecord;
  assignment: IssueAssignmentRecord | null;
  changed: boolean;
}

export interface DepartureResult {
  actorId: string;
  issueIds: string[];
}

@Injectable()
export class AssignmentService {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly assignments: IssueAssignmentPort,
    private readonly executions: IssueExecutionPort,
    private readonly runControl: IssueRunControlPort,
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly events: IssueEventsPort,
    private readonly notifier: AssignmentNotifier,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async assign(input: AssignIssueInput): Promise<AssignmentResult> {
    const issue = await this.requireIssue(input.orgId, input.issueId);
    const target = await this.resolveTargetActor(input.orgId, issue, input.target);
    if (issue.assigneeActorId === target.id) {
      return { issue, assignment: null, changed: false };
    }
    await this.guardActiveRun(
      input.orgId,
      issue,
      input.stopActiveRun === true,
      {
        kind: 'reassigned',
        actorLabel: await this.actorLabel(input.orgId, input.byActorId),
      },
      target.kind === 'agent' ? target.refId : null,
    );
    const assignment = await this.assignments.write({
      orgId: input.orgId,
      issueId: issue.id,
      fromActorId: issue.assigneeActorId,
      toActorId: target.id,
      byActorId: input.byActorId,
      reason: input.reason,
      ruleId: input.ruleId ?? null,
      escalationEventId: input.escalationEventId ?? null,
      note: input.note ?? null,
      at: new Date().toISOString(),
    });
    const updated = await this.requireIssue(input.orgId, issue.id);
    this.emitChanged(input.orgId, updated);
    if (input.notify !== false && target.kind === 'user' && target.id !== input.byActorId) {
      await this.notifyHumanAssigned(input.orgId, updated, assignment, target);
    }
    return { issue: updated, assignment, changed: true };
  }

  async assignAgent(input: {
    orgId: string;
    issueId: string;
    agentId: string;
    byActorId: string | null;
    reason: AssignmentReason;
    ruleId?: string | null;
    note?: string | null;
    notify?: boolean;
  }): Promise<AssignmentResult> {
    const actor = await this.actors.findByRef(input.orgId, 'agent', input.agentId);
    if (actor === null) {
      throw new ActorNotFound(input.agentId);
    }
    return await this.assign({
      orgId: input.orgId,
      issueId: input.issueId,
      target: { kind: 'actor', actorId: actor.id },
      byActorId: input.byActorId,
      reason: input.reason,
      ruleId: input.ruleId ?? null,
      note: input.note ?? null,
      notify: input.notify,
    });
  }

  async unassign(input: UnassignIssueInput): Promise<AssignmentResult> {
    const issue = await this.requireIssue(input.orgId, input.issueId);
    if (issue.assigneeActorId === null) {
      return { issue, assignment: null, changed: false };
    }
    await this.guardActiveRun(input.orgId, issue, input.stopActiveRun === true, {
      kind: 'unassigned',
      actorLabel: await this.actorLabel(input.orgId, input.byActorId),
    });
    return await this.writeUnassign({
      orgId: input.orgId,
      issue,
      byActorId: input.byActorId,
      reason: input.reason ?? 'manual',
      note: input.note ?? null,
    });
  }

  async departActor(input: { orgId: string; actorId: string }): Promise<DepartureResult> {
    const issues = (await this.issues.listByOrg(input.orgId)).filter(
      (issue) =>
        issue.assigneeActorId === input.actorId &&
        issue.archivedAt === null &&
        issue.closedAt === null,
    );
    const issueIds: string[] = [];
    for (const issue of issues) {
      await this.guardActiveRun(input.orgId, issue, true, { kind: 'departed' });
      const result = await this.writeUnassign({
        orgId: input.orgId,
        issue,
        byActorId: null,
        reason: 'departure',
        note: 'departure',
      });
      if (result.changed) {
        issueIds.push(issue.id);
      }
    }
    if (issueIds.length > 0) {
      await this.notifier.departed(input.orgId, input.actorId, issues, issueIds);
    }
    return { actorId: input.actorId, issueIds };
  }

  private async writeUnassign(input: {
    orgId: string;
    issue: IssueRecord;
    byActorId: string | null;
    reason: AssignmentReason;
    note: string | null;
  }): Promise<AssignmentResult> {
    const assignment = await this.assignments.write({
      orgId: input.orgId,
      issueId: input.issue.id,
      fromActorId: input.issue.assigneeActorId,
      toActorId: null,
      byActorId: input.byActorId,
      reason: input.reason,
      note: input.note,
      at: new Date().toISOString(),
    });
    const updated = await this.requireIssue(input.orgId, input.issue.id);
    this.emitChanged(input.orgId, updated);
    return { issue: updated, assignment, changed: true };
  }

  private async requireIssue(orgId: string, issueId: string): Promise<IssueRecord> {
    const issue = await this.issues.findById(orgId, issueId);
    if (!issue) {
      throw new IssueNotFoundException(issueId);
    }
    return issue;
  }

  async resolveTargetActor(
    orgId: string,
    issue: IssueRecord,
    target: AssignmentTarget,
  ): Promise<ActorRecord> {
    if (target.kind === 'actor') {
      return await this.activeActor(orgId, target.actorId);
    }
    if (target.kind === 'department-lead') {
      return await this.departmentLead(orgId, target.departmentId);
    }
    if (issue.assigneeActorId === null) {
      throw new AssignmentTargetUnresolvedException(
        'Issue has no assignee; assign a person or agent before targeting the assignee unit lead',
        { issueId: issue.id },
      );
    }
    const membership = (await this.memberships.listByActor(orgId, issue.assigneeActorId)).find(
      (row) => row.isPrimary,
    );
    if (membership === undefined) {
      throw new AssignmentTargetUnresolvedException(
        'The current assignee has no primary unit; set one in Structure or pick a unit lead directly',
        { issueId: issue.id, actorId: issue.assigneeActorId },
      );
    }
    return await this.departmentLead(orgId, membership.departmentId);
  }

  private async departmentLead(orgId: string, departmentId: string): Promise<ActorRecord> {
    const department = await this.departments.findById(orgId, departmentId);
    if (department === undefined) {
      throw new AssignmentTargetUnresolvedException(
        `Unit not found: ${departmentId}; pick an existing unit`,
        { departmentId },
      );
    }
    const members = await this.memberships.listByDepartment(orgId, departmentId);
    const ordered: DepartmentMemberRecord[] = [
      ...members.filter((member) => member.role === 'lead'),
      ...members
        .filter((member) => member.role === 'deputy')
        .sort(
          (left, right) =>
            left.joinedAt.localeCompare(right.joinedAt) ||
            left.actorId.localeCompare(right.actorId),
        ),
    ];
    for (const member of ordered) {
      const actor = await this.actors.findById(orgId, member.actorId);
      if (actor !== null && actor.status === 'active') {
        return actor;
      }
    }
    throw new AssignmentTargetUnresolvedException(
      `Unit ${department.name} has no active lead or deputy; set one in Structure or pick a teammate`,
      { departmentId },
    );
  }

  private async activeActor(orgId: string, actorId: string): Promise<ActorRecord> {
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      throw new ActorNotFound(actorId);
    }
    if (actor.status === 'departed') {
      throw new ActorDeparted(actorId);
    }
    if (actor.status !== 'active') {
      throw new ActorInactive(actorId);
    }
    if (actor.kind === 'agent') {
      const agent = await this.agents.findById(orgId, actor.refId);
      if (agent === undefined || agent.status !== 'active') {
        throw new ActorInactive(actorId);
      }
    }
    return actor;
  }

  private async guardActiveRun(
    orgId: string,
    issue: IssueRecord,
    stopActiveRun: boolean,
    reason: IssueRunStopReason,
    assigningAgentId: string | null = null,
  ): Promise<void> {
    const active = await this.executions.findActiveByIssue(orgId, issue.id);
    if (active === null) {
      return;
    }
    const ownsColumn =
      assigningAgentId !== null &&
      active.agentId === assigningAgentId &&
      active.requestedStatus === issue.statusKey;
    if (active.state === 'handoff' ? !stopActiveRun : ownsColumn) {
      return;
    }
    if (!stopActiveRun) {
      throw new IssueHasActiveRunException(issue.id);
    }
    await this.runControl.stopActiveRun({ orgId, issueId: issue.id, reason });
    const remaining = await this.executions.findActiveByIssue(orgId, issue.id);
    if (remaining !== null) {
      throw new IssueHasActiveRunException(issue.id);
    }
  }

  private async actorLabel(orgId: string, actorId: string | null): Promise<string | null> {
    if (actorId === null) {
      return null;
    }
    return (await this.actors.findById(orgId, actorId))?.displayName ?? null;
  }

  private emitChanged(orgId: string, issue: IssueRecord): void {
    const event = () => this.events.emit(orgId, { type: 'issue', issue, change: 'assignment' });
    if (currentTransactionScope()?.orgId === orgId) {
      this.transactions.afterCommit(orgId, event);
      return;
    }
    event();
  }

  private async notifyHumanAssigned(
    orgId: string,
    issue: IssueRecord,
    assignment: IssueAssignmentRecord,
    target: ActorRecord,
  ): Promise<void> {
    const notify = () => this.notifier.humanAssigned(orgId, issue, assignment, target);
    if (currentTransactionScope()?.orgId === orgId) {
      this.transactions.afterCommit(orgId, notify);
      return;
    }
    await notify();
  }
}
