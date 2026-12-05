import { Injectable, Logger } from '@harnesys/brix';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';

import { type DispatchDecision, decideDispatch } from '../../domain/issue/dispatch-decision.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { resolveFire } from '../../domain/issue/resolve-fire.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { AssignmentService } from './assignment.service.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import { resolveGuardFailures } from './issue-guards.ts';
import {
  engineRefs,
  hasOpenBlockersAsync,
  issueClosedChecker,
  ruleAssigningActor,
  toEngineIssue,
} from './issue-rule-support.ts';
import {
  clearReconcileBlock,
  clearReconcileState,
  type ReconcileStatePorts,
  recordBlockedAttempt,
  recordGuardBlock,
  recordGuardSkip,
} from './reconcile-issue-state.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

export interface ReconcileIssueRequest {
  orgId: string;
  issueId: string;
}

interface DesiredDispatch {
  agentId: string;
  actorId: string;
  ruleId: string | null;
  executionProfileId: string | null;
  ownerUserId: string | null;
}

@Injectable()
export class ReconcileIssueUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly executions: IssueExecutionPort,
    private readonly fire: IssueFirePort,
    private readonly events: IssueEventsPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly layout: HostFsLayoutPort,
    private readonly driver: SourceDriverPort,
    private readonly contentProxy: FleetContentProxyPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly assignments: AssignmentService,
    private readonly ruleDirectory: RuleDirectoryService,
    logger: Logger,
  ) {
    this.log = logger.child('reconcile-issue');
  }

  async execute(request: ReconcileIssueRequest): Promise<void> {
    const { orgId, issueId } = request;
    const state: ReconcileStatePorts = { issues: this.issues, events: this.events };
    const issue = await this.issues.findById(orgId, issueId);
    if (!issue) {
      return;
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board || board.status === 'archived') {
      return;
    }
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    const started = category === 'started';
    const desired = started ? await this.resolveDesired(orgId, board, issue) : null;
    const now = new Date().toISOString();
    if (!started) {
      await clearReconcileState(state, orgId, issue, now);
      return;
    }
    const guards =
      desired === null
        ? []
        : await resolveGuardFailures({
            orgId,
            issue,
            board,
            ruleId: desired.ruleId,
            ports: {
              issues: this.issues,
              boards: this.boards,
              labels: this.labels,
              dependencies: this.dependencies,
            },
          });
    const decision = decideDispatch({
      issueId,
      statusKey: issue.statusKey,
      desiredAgentId: desired?.agentId ?? null,
      guards,
      activeExecution: await this.executions.findActiveByIssue(orgId, issueId),
      latestExecution: await this.executions.findLatestByIssue(orgId, issueId),
      lastOutcome: issue.fireTrail.at(-1)?.outcome ?? null,
      retryAt: issue.retryAt,
      now,
    });
    await this.applyDecision(state, { orgId, issue, desired, now }, decision);
  }

  private async applyDecision(
    state: ReconcileStatePorts,
    ctx: { orgId: string; issue: IssueRecord; desired: DesiredDispatch | null; now: string },
    decision: DispatchDecision,
  ): Promise<void> {
    const { orgId, issue, desired, now } = ctx;
    if (decision.kind === 'dispatch' && desired !== null) {
      await this.dispatch(state, orgId, issue, desired);
      return;
    }
    if (decision.kind === 'blocked' && desired !== null) {
      await recordGuardBlock(
        { ports: state, orgId, issue, agentId: desired.agentId, ruleId: desired.ruleId, now },
        decision.reason,
      );
      return;
    }
    if (decision.kind === 'suppressed' && desired !== null) {
      await recordGuardSkip({
        ports: state,
        orgId,
        issue,
        agentId: desired.agentId,
        ruleId: desired.ruleId,
        now,
      });
      return;
    }
    if (decision.kind === 'wait') {
      await clearReconcileBlock(state, orgId, issue, now);
      return;
    }
    if (decision.kind === 'running' || decision.kind === 'idle' || decision.kind === 'done') {
      await clearReconcileState(state, orgId, issue, now);
    }
  }

  private async dispatch(
    state: ReconcileStatePorts,
    orgId: string,
    issue: IssueRecord,
    target: DesiredDispatch,
  ): Promise<void> {
    const agent = await this.agents.findById(orgId, target.agentId);
    if (!agent) {
      return;
    }
    const effective = resolveEffectiveProfile({
      issueRuleProfileId: target.executionProfileId,
      agentProfileId: agent.executionProfileId ?? null,
      orgDefaultProfileId: (await this.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
    });
    const now = new Date().toISOString();
    const current = await this.currentDispatchable(orgId, issue, target);
    if (current === null) {
      return;
    }
    try {
      const result = await dispatchIssueExecution({
        orgId,
        issue: current.issue,
        board: current.board,
        statusKey: current.issue.statusKey,
        agentId: target.agentId,
        reason: 'rule',
        matchedLabelId: null,
        ownerUserId: target.ownerUserId,
        ruleId: target.ruleId,
        issueRuleProfileId: target.executionProfileId,
        profileId: effective.profileId,
        onReserved: async () => {
          await this.assignments.assign({
            orgId,
            issueId: issue.id,
            target: { kind: 'actor', actorId: target.actorId },
            byActorId: null,
            reason: 'rule',
            ruleId: target.ruleId,
          });
          await this.issues.update(orgId, issue.id, {
            blockedReason: null,
            retryAt: null,
            updatedAt: now,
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
      if (result.kind === 'blocked') {
        await recordBlockedAttempt({
          ports: state,
          orgId,
          issue: current.issue,
          agentId: target.agentId,
          ruleId: target.ruleId,
          now,
          notification: result.notification,
        });
      }
      if (result.kind === 'worktree-failed') {
        await clearReconcileState(state, orgId, current.issue, now);
      }
      if (result.kind === 'idempotent') {
        const settled = (await this.issues.findById(orgId, current.issue.id)) ?? current.issue;
        await clearReconcileState(state, orgId, settled, now);
      }
    } catch (error) {
      this.log.warn(
        {
          orgId,
          issueId: issue.id,
          agentId: target.agentId,
          err: error instanceof Error ? error.message : String(error),
        },
        'reconcile dispatch rejected',
      );
    }
  }

  private async currentDispatchable(
    orgId: string,
    issue: IssueRecord,
    target: DesiredDispatch,
  ): Promise<{ issue: IssueRecord; board: IssueBoardRecord } | null> {
    const fresh = await this.issues.findById(orgId, issue.id);
    if (!fresh || fresh.statusKey !== issue.statusKey || fresh.boardId !== issue.boardId) {
      return null;
    }
    if (fresh.assignee?.kind === 'user') {
      return null;
    }
    if (fresh.assigneeActorId !== null && fresh.assigneeActorId !== target.actorId) {
      return null;
    }
    const board = await this.boards.findById(orgId, fresh.boardId);
    if (!board || board.status === 'archived') {
      return null;
    }
    const category = board.statuses.find((status) => status.key === fresh.statusKey)?.category;
    return category === 'started' ? { issue: fresh, board } : null;
  }

  private async resolveDesired(
    orgId: string,
    board: IssueBoardRecord,
    issue: IssueRecord,
  ): Promise<DesiredDispatch | null> {
    if (issue.assignee?.kind === 'user') {
      return null;
    }
    const isClosed = issueClosedChecker({
      orgId,
      issues: this.issues,
      boards: this.boards,
    });
    const blocked = await hasOpenBlockersAsync(
      await this.dependencies.listAll(orgId),
      issue.id,
      isClosed,
    );
    const refs = await engineRefs({
      board,
      labels: this.labels,
      snapshot: await this.ruleDirectory.snapshot(orgId),
      orgId,
    });
    const resolved = resolveFire({
      rules: board.rules,
      event: { type: 'status_entered', statusKey: issue.statusKey },
      issue: toEngineIssue(issue, blocked),
      refs,
      explicitAssignee: null,
      hasOpenBlockers: blocked,
    });
    const assignment = resolved.assignment;
    if (issue.assigneeActorId === null) {
      if (assignment === null || assignment.actorKind !== 'agent' || assignment.agentId === null) {
        return null;
      }
      return {
        agentId: assignment.agentId,
        actorId: assignment.actorId,
        ruleId: assignment.ruleId,
        executionProfileId: assignment.executionProfileId,
        ownerUserId: assignment.ownerUserId,
      };
    }
    if (blocked || issue.assigneeAgentId === null) {
      return null;
    }
    if (assignment?.actorId === issue.assigneeActorId && assignment.agentId !== null) {
      return {
        agentId: assignment.agentId,
        actorId: assignment.actorId,
        ruleId: assignment.ruleId,
        executionProfileId: assignment.executionProfileId,
        ownerUserId: assignment.ownerUserId,
      };
    }
    const matched = ruleAssigningActor(board, issue, refs);
    return {
      agentId: issue.assigneeAgentId,
      actorId: issue.assigneeActorId,
      ...matched,
    };
  }
}
