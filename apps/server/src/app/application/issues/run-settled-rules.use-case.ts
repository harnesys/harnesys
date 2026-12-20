import { Injectable, Logger } from '@harnesys/brix';
import { SignalWakePort } from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import {
  applyLabelMutations,
  type ResolvedFire,
  resolveFire,
} from '../../domain/issue/resolve-fire.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { applyResolvedWakes } from './apply-resolved-wakes.ts';
import { AssignmentService } from './assignment.service.ts';
import { isStaleScriptCancellation } from './board-script-gate-rules.ts';
import { isStaleWorkflowCancellation } from './board-workflow-gate-rules.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { scheduleResolvedScripts } from './board-script-schedule.ts';
import { scheduleResolvedWorkflows } from './board-workflow-schedule.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { cancelSettledGateOnMove, resolveSettledGateBlock } from './board-script-settle-gate.ts';
import type { BoardScriptSettleRoute } from './board-script-settle-route.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { IssueAssignmentDispatchService } from './dispatch-assigned-agent.ts';
import { runResolvedRedispatches } from './issue-rule-redispatch.ts';
import {
  engineAttempts,
  engineRefs,
  hasOpenBlockersAsync,
  issueCardIsClosed,
  issueClosedChecker,
  toEngineIssue,
} from './issue-rule-support.ts';
import { persistRuleOutcome } from './persist-rule-outcome.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';
import { RuleNotifier } from './rule-notifier.ts';
import { resolveSettledScope } from './run-settled-scope.ts';
import { stopIssueRunOnClose } from './stop-issue-run-on-close.ts';

type IssueExecutionSettledEvent = Extract<IssueDomainEvent, { type: 'issue-execution-settled' }>;

@Injectable()
export class RunSettledRulesUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly wake: SignalWakePort,
    private readonly assignments: AssignmentService,
    private readonly transactions: OrgTransactionPort,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly ruleNotifier: RuleNotifier,
    private readonly executions: IssueExecutionPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly runControl: IssueRunControlPort,
    private readonly actorDirectory: ActorDirectoryPort,
    private readonly dispatch: IssueAssignmentDispatchService,
    private readonly agents: AgentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly fire: IssueFirePort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    logger: Logger,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {
    this.log = logger.child('run-settled-rules');
  }

  private readonly log: Logger;

  async handle(orgId: string, event: IssueExecutionSettledEvent): Promise<void> {
    const settled = await resolveSettledScope({
      orgId,
      event,
      issues: this.issues,
      executions: this.executions,
      log: this.log,
    });
    if (settled === null) {
      return;
    }
    const { issue, execution } = settled;
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      return;
    }
    const isClosed = issueClosedChecker({
      orgId,
      issues: this.issues,
      boards: this.boards,
    });
    const openBlockers = await hasOpenBlockersAsync(
      await this.dependencies.listAll(orgId),
      issue.id,
      isClosed,
    );
    const attempts = await engineAttempts({ journal: this.journal, orgId, issue });
    const resolved = resolveFire({
      rules: board.rules,
      event: {
        type: 'run_settled',
        outcome: event.outcome,
        statusKey: execution.requestedStatus,
        verdict: execution.verdict ?? undefined,
      },
      issue: toEngineIssue(issue, openBlockers, attempts),
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot: await this.ruleDirectory.snapshot(orgId),
        orgId,
      }),
      explicitAssignee: null,
      hasOpenBlockers: openBlockers,
    });
    if (resolved.matchedRuleIds.length === 0) {
      return;
    }
    await this.applyResolvedSettled(orgId, issue, board, resolved, `run:${event.runId}`);
  }

  /**
   * Routes a settled board script step through the same settle machinery as an
   * agent run. Returns the route so the coordinator can continue an unhandled
   * completed gate, block an unhandled failure or ignore a stale result.
   */
  async handleScriptSettled(
    orgId: string,
    run: IssueScriptRun,
    options: { onMatched?: (ruleId: string | null) => Promise<void> | void } = {},
  ): Promise<BoardScriptSettleRoute> {
    const issue = await this.issues.findById(orgId, run.issueId);
    if (!issue || issue.archivedAt !== null) {
      return { kind: 'stale' };
    }
    if (isStaleScriptCancellation(run)) {
      return { kind: 'stale' };
    }
    if (issue.statusKey !== run.requestedStatus) {
      this.log.info(
        {
          orgId,
          issueId: issue.id,
          step: run.step,
          statusKey: issue.statusKey,
          requestedStatus: run.requestedStatus,
        },
        'card left the script step column: no rule evaluated',
      );
      return { kind: 'stale' };
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      return { kind: 'stale' };
    }
    const isClosed = issueClosedChecker({
      orgId,
      issues: this.issues,
      boards: this.boards,
    });
    const openBlockers = await hasOpenBlockersAsync(
      await this.dependencies.listAll(orgId),
      issue.id,
      isClosed,
    );
    const attempts = await engineAttempts({ journal: this.journal, orgId, issue });
    const resolved = resolveFire({
      rules: board.rules,
      event: {
        type: 'script_settled',
        outcome: run.outcome ?? 'failed',
        step: run.step,
        statusKey: run.requestedStatus,
        ...(run.verdict === null ? {} : { verdict: run.verdict }),
      },
      issue: toEngineIssue(issue, openBlockers, attempts),
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot: await this.ruleDirectory.snapshot(orgId),
        orgId,
      }),
      explicitAssignee: null,
      hasOpenBlockers: openBlockers,
    });
    if (resolved.matchedRuleIds.length === 0) {
      return { kind: 'none' };
    }
    await options.onMatched?.(resolved.matchedRuleIds[0] ?? null);
    await this.applyResolvedSettled(orgId, issue, board, resolved, `script:${run.id}`);
    return { kind: 'matched', matchedRuleIds: resolved.matchedRuleIds };
  }

  /**
   * Routes a settled board workflow step through the same settle machinery as an
   * agent/script run. Returns the route so the coordinator can continue an unhandled
   * completed gate, block an unhandled failure or ignore a stale result.
   */
  async handleWorkflowSettled(
    orgId: string,
    run: IssueWorkflowRun,
    options: { onMatched?: (ruleId: string | null) => Promise<void> | void } = {},
  ): Promise<BoardScriptSettleRoute> {
    const issue = await this.issues.findById(orgId, run.issueId);
    if (!issue || issue.archivedAt !== null) {
      return { kind: 'stale' };
    }
    if (isStaleWorkflowCancellation(run)) {
      return { kind: 'stale' };
    }
    if (issue.statusKey !== run.requestedStatus) {
      this.log.info(
        {
          orgId,
          issueId: issue.id,
          step: run.step,
          statusKey: issue.statusKey,
          requestedStatus: run.requestedStatus,
        },
        'card left the workflow step column: no rule evaluated',
      );
      return { kind: 'stale' };
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      return { kind: 'stale' };
    }
    const isClosed = issueClosedChecker({
      orgId,
      issues: this.issues,
      boards: this.boards,
    });
    const openBlockers = await hasOpenBlockersAsync(
      await this.dependencies.listAll(orgId),
      issue.id,
      isClosed,
    );
    const attempts = await engineAttempts({ journal: this.journal, orgId, issue });
    const resolved = resolveFire({
      rules: board.rules,
      event: {
        type: 'workflow_settled',
        outcome: run.outcome ?? 'failed',
        step: run.step,
        statusKey: run.requestedStatus,
        ...(run.verdict === null ? {} : { verdict: run.verdict }),
      },
      issue: toEngineIssue(issue, openBlockers, attempts),
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot: await this.ruleDirectory.snapshot(orgId),
        orgId,
      }),
      explicitAssignee: null,
      hasOpenBlockers: openBlockers,
    });
    if (resolved.matchedRuleIds.length === 0) {
      return { kind: 'none' };
    }
    await options.onMatched?.(resolved.matchedRuleIds[0] ?? null);
    await this.applyResolvedSettled(orgId, issue, board, resolved, `workflow:${run.id}`);
    return { kind: 'matched', matchedRuleIds: resolved.matchedRuleIds };
  }

  private async applyResolvedSettled(
    orgId: string,
    issue: IssueRecord,
    board: IssueBoardRecord,
    resolved: ResolvedFire,
    sourceToken: string,
  ): Promise<void> {
    const closedCard = issueCardIsClosed(issue, board);
    const finalStatusKey = closedCard ? issue.statusKey : resolved.finalStatusKey;
    const { gateRequested, nextBlockedReason } = await resolveSettledGateBlock({
      scripts: this.scripts,
      workflows: this.workflows,
      orgId,
      issue,
      resolved,
      finalStatusKey,
    });
    await stopIssueRunOnClose({
      orgId,
      issue,
      previousBoard: board,
      nextBoard: board,
      nextStatusKey: finalStatusKey,
      actorAgentId: null,
      byActorId: null,
      deps: {
        executions: this.executions,
        runControl: this.runControl,
        actorDirectory: this.actorDirectory,
      },
    });
    const assignment =
      closedCard || resolved.assignment === null
        ? undefined
        : { target: resolved.assignment.target, actorId: resolved.assignment.actorId };
    let finalIssue = await persistRuleOutcome(
      {
        issues: this.issues,
        boards: this.boards,
        assignments: this.assignments,
        transactions: this.transactions,
      },
      {
        orgId,
        issue,
        finalStatusKey,
        ...(assignment === undefined ? {} : { assignment }),
        labelIds: applyLabelMutations(issue.labels, resolved),
        unassign: closedCard ? false : resolved.unassign,
        byActorId: null,
        reason: 'rule',
        ...(nextBlockedReason === undefined ? {} : { blockedReason: nextBlockedReason }),
      },
    );
    await cancelSettledGateOnMove(
      this.scripts,
      orgId,
      issue.id,
      issue.statusKey,
      finalStatusKey,
      this.workflows,
    );
    if (
      !closedCard &&
      !gateRequested &&
      resolved.assignment !== null &&
      !resolved.fireBlockedByBlockers &&
      resolved.redispatches.length === 0
    ) {
      finalIssue = await this.dispatch.dispatchIfStarted({
        orgId,
        issue: finalIssue,
        ruleId: resolved.assignment?.ruleId ?? null,
        reason: 'rule',
      });
    }
    if (!closedCard && !gateRequested) {
      finalIssue = await runResolvedRedispatches(this.redispatchDeps(), {
        orgId,
        issue: finalIssue,
        board,
        resolved,
      });
    }
    this.events.emit(orgId, { type: 'issue', issue: finalIssue });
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
    await applyResolvedWakes({ wake: this.wake }, orgId, issue.id, resolved);
    await scheduleResolvedScripts({
      scripts: this.scripts,
      orgId,
      issue: finalIssue,
      board,
      resolved,
      sourceToken,
      log: this.log,
    });
    await scheduleResolvedWorkflows({
      workflows: this.workflows,
      orgId,
      issue: finalIssue,
      board,
      resolved,
      sourceToken,
      log: this.log,
    });
  }

  private redispatchDeps() {
    return {
      issues: this.issues,
      agents: this.agents,
      profiles: this.profiles,
      executions: this.executions,
      journal: this.journal,
      fire: this.fire,
      events: this.events,
      sources: this.sources,
      materializations: this.materializations,
      worktrees: this.worktrees,
      machineConfig: this.machineConfig,
      driver: this.driver,
      createIssueWorktree: this.createIssueWorktree,
      log: this.log,
      scripts: this.scripts,
      workflows: this.workflows,
    };
  }
}
