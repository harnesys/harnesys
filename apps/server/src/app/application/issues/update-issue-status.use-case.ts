import { Injectable, Logger } from '@harnesys/brix';
import type {
  AssignmentTarget,
  UpdateIssueStatusBody,
  UpdateIssueStatusResponse,
} from '@harnesys/contracts';
import { SignalWakePort } from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import {
  applyLabelMutations,
  type ResolvedFire,
  resolveFire,
} from '../../domain/issue/resolve-fire.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { applyResolvedWakes } from './apply-resolved-wakes.ts';
import { AssignmentService } from './assignment.service.ts';
import { assignmentTargetFromInput } from './assignment-input.ts';
import { autoCreateIssueWorktree } from './auto-create-issue-worktree.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import {
  persistSuppressedGuardTransition,
  resolveGuardSuppression,
} from './issue-guard-suppression.ts';
import { loadActiveIssueAndBoard } from './issue-guards.ts';
import { IssuePublicService } from './issue-public.service.ts';
import { fireSuppressionForBlockers, openBlockerRefs } from './issue-rule-fire.ts';
import {
  engineRefs,
  issueStatusChangeKind,
  ruleTraceOf,
  warnResolvedOutcome,
} from './issue-rule-support.ts';
import {
  assignmentTargetOf,
  persistIssueStatus,
  resolveExplicitAssignment,
} from './issue-status-assignment.ts';
import { assertStatusOnBoard } from './issue-status-guards.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';
import { RuleNotifier } from './rule-notifier.ts';

export interface UpdateIssueStatusRequest {
  orgId: string;
  issueId: string;
  principal?: Principal;
  actorAgentId?: string | null;
  body: UpdateIssueStatusBody;
}

@Injectable()
export class UpdateIssueStatusUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly fire: IssueFirePort,
    private readonly events: IssueEventsPort,
    private readonly wake: SignalWakePort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly layout: HostFsLayoutPort,
    private readonly driver: SourceDriverPort,
    private readonly contentProxy: FleetContentProxyPort,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly assignments: AssignmentService,
    private readonly actorDirectory: ActorDirectoryPort,
    private readonly actingActors: CollaborationActorResolver,
    private readonly publics: IssuePublicService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly ruleNotifier: RuleNotifier,
    logger: Logger,
  ) {
    this.log = logger.child('update-issue-status');
  }

  async execute(request: UpdateIssueStatusRequest): Promise<UpdateIssueStatusResponse> {
    const { orgId, body } = request;
    const { issue, board } = await loadActiveIssueAndBoard(
      this.issues,
      this.boards,
      orgId,
      request.issueId,
    );
    assertStatusOnBoard(board, body.statusKey);
    const explicitTarget = await assignmentTargetFromInput(body, this.actorDirectory, orgId);
    const explicit = await resolveExplicitAssignment({
      assignments: this.assignments,
      orgId,
      issue,
      target: explicitTarget,
    });
    const byActorId = await this.actingActors.resolve({
      orgId,
      ...(request.principal === undefined ? {} : { principal: request.principal }),
      ...(request.actorAgentId === undefined ? {} : { agentId: request.actorAgentId }),
    });
    const blockers = await openBlockerRefs({
      orgId,
      issueId: issue.id,
      ports: { issues: this.issues, dependencies: this.dependencies, boards: this.boards },
    });
    const resolved = resolveFire({
      rules: board.rules,
      event: { type: 'status_entered', statusKey: body.statusKey },
      issue: {
        statusKey: issue.statusKey,
        assigneeActorId: issue.assigneeActorId,
        labels: issue.labels,
        priority: issue.priority,
        type: issue.type,
        hasOpenBlockers: blockers.length > 0,
      },
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot: await this.ruleDirectory.snapshot(orgId),
        orgId,
      }),
      explicitAssignee: explicit,
      hasOpenBlockers: blockers.length > 0,
    });
    warnResolvedOutcome(this.log, orgId, board.id, resolved);
    const now = new Date().toISOString();
    await autoCreateIssueWorktree(
      {
        sources: this.sources,
        worktrees: this.worktrees,
        machineConfig: this.machineConfig,
        createIssueWorktree: this.createIssueWorktree,
        events: this.events,
        logger: this.log,
      },
      orgId,
      issue,
      resolved.finalStatusKey,
    );
    const finalIssue = await this.applyResolvedFire({
      orgId,
      issue,
      board,
      explicitTarget,
      resolved,
      labelIds: applyLabelMutations(issue.labels, resolved),
      now,
      actorAgentId: request.actorAgentId ?? null,
      byActorId,
    });
    await applyResolvedWakes({ wake: this.wake }, orgId, issue.id, resolved);
    this.events.emit(orgId, {
      type: 'issue',
      issue: finalIssue,
      change: issueStatusChangeKind(board, issue.statusKey, finalIssue.statusKey),
    });
    for (const notification of resolved.notifications) {
      this.events.emit(orgId, {
        type: 'rule-notification',
        boardId: board.id,
        issueId: issue.id,
        text: notification.text,
      });
    }
    if (resolved.notifications.length > 0) {
      await this.ruleNotifier.deliver(orgId, finalIssue, board, resolved.notifications);
    }
    const suppressed = fireSuppressionForBlockers({ blockers, resolved, board });
    const result = await this.publics.one(orgId, finalIssue);
    return {
      ...result,
      ruleTrace: ruleTraceOf(resolved),
      ...(suppressed === null ? {} : { fireSuppressed: suppressed }),
    };
  }

  private async applyResolvedFire(input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    explicitTarget: AssignmentTarget | null | undefined;
    resolved: ResolvedFire;
    labelIds: string[];
    now: string;
    actorAgentId: string | null;
    byActorId: string | null;
  }): Promise<IssueRecord> {
    const { orgId, issue, board, explicitTarget, resolved, labelIds, now, byActorId } = input;
    const finalCategory = board.statuses.find(
      (status) => status.key === resolved.finalStatusKey,
    )?.category;
    const assignment = explicitTarget === null ? null : resolved.assignment;
    const assignmentTarget = assignmentTargetOf(explicitTarget, resolved);
    const assignmentReason = explicitTarget !== undefined ? 'manual' : 'rule';
    const assignmentRuleId = explicitTarget !== undefined ? null : (assignment?.ruleId ?? null);
    if (
      assignment === null ||
      assignment.actorKind !== 'agent' ||
      finalCategory !== 'started' ||
      resolved.fireBlockedByBlockers
    ) {
      return persistIssueStatus({
        issues: this.issues,
        boards: this.boards,
        assignments: this.assignments,
        orgId,
        issue,
        finalStatusKey: resolved.finalStatusKey,
        assignmentTarget,
        assignmentReason,
        assignmentRuleId,
        labelIds,
        now,
        byActorId,
      });
    }
    const agentId = assignment.agentId;
    if (agentId === null) {
      return issue;
    }
    const suppression = await resolveGuardSuppression({
      orgId,
      issue,
      board,
      ruleId: assignment.ruleId,
      ports: {
        issues: this.issues,
        boards: this.boards,
        labels: this.labels,
        dependencies: this.dependencies,
      },
    });
    if (suppression !== null) {
      return await persistSuppressedGuardTransition(this.issues, {
        orgId,
        issue,
        board,
        resolved,
        assignmentTarget,
        labelIds,
        now,
        blockedReason: suppression.blockedReason,
        agentId,
        assignments: this.assignments,
        byActorId,
      });
    }
    const agent = await this.agents.findById(orgId, agentId);
    const effective = resolveEffectiveProfile({
      issueRuleProfileId: assignment.executionProfileId,
      agentProfileId: agent?.executionProfileId ?? null,
      orgDefaultProfileId: (await this.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
    });
    let updated: IssueRecord | null = null;
    const dispatch = await dispatchIssueExecution({
      orgId,
      issue,
      board,
      statusKey: resolved.finalStatusKey,
      agentId,
      actorAgentId: input.actorAgentId,
      reason: resolved.reason,
      matchedLabelId: null,
      ownerUserId: assignment.ownerUserId,
      ruleId: assignment.ruleId,
      issueRuleProfileId: assignment.executionProfileId,
      profileId: effective.profileId,
      onReserved: async () => {
        updated = await persistIssueStatus({
          issues: this.issues,
          boards: this.boards,
          assignments: this.assignments,
          orgId,
          issue,
          finalStatusKey: resolved.finalStatusKey,
          assignmentTarget,
          assignmentReason,
          assignmentRuleId,
          labelIds,
          now,
          byActorId,
        });
      },
      executions: this.executions,
      fire: this.fire,
      issues: this.issues,
      sources: this.sources,
      materializations: this.materializations,
      events: this.events,
      worktrees: this.worktrees,
      machineConfig: this.machineConfig,
      layout: this.layout,
      driver: this.driver,
      contentProxy: this.contentProxy,
    });
    if (dispatch.kind !== 'dispatched') {
      updated = await persistIssueStatus({
        issues: this.issues,
        boards: this.boards,
        assignments: this.assignments,
        orgId,
        issue,
        finalStatusKey: resolved.finalStatusKey,
        assignmentTarget,
        assignmentReason,
        assignmentRuleId,
        labelIds,
        now,
        byActorId,
      });
    }
    return (await this.issues.findById(orgId, issue.id)) ?? updated ?? issue;
  }
}
