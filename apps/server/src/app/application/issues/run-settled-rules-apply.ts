import type { Logger } from '@harnesys/brix';
import type { SignalWakePort } from 'harnesys';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import type { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import { applyLabelMutations, type ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { applyResolvedWakes } from './apply-resolved-wakes.ts';
import type { AssignmentService } from './assignment.service.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';
import { scheduleResolvedScripts } from './board-script-schedule.ts';
import { cancelSettledGateOnMove, resolveSettledGateBlock } from './board-script-settle-gate.ts';
import type { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { scheduleResolvedWorkflows } from './board-workflow-schedule.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import type { IssueAssignmentDispatchService } from './dispatch-assigned-agent.ts';
import { runResolvedRedispatches } from './issue-rule-redispatch.ts';
import { issueCardIsClosed } from './issue-rule-support.ts';
import { persistRuleOutcome } from './persist-rule-outcome.ts';
import type { RuleNotifier } from './rule-notifier.ts';
import { stopIssueRunOnClose } from './stop-issue-run-on-close.ts';

export interface SettledRulesApplyDeps {
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  assignments: AssignmentService;
  transactions: OrgTransactionPort;
  executions: IssueExecutionPort;
  journal: IssueExecutionJournalPort;
  runControl: IssueRunControlPort;
  actorDirectory: ActorDirectoryPort;
  dispatch: IssueAssignmentDispatchService;
  agents: AgentRegistryPort;
  profiles: ExecutionProfilePort;
  fire: IssueFirePort;
  events: IssueEventsPort;
  wake: SignalWakePort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
  driver: SourceDriverPort;
  createIssueWorktree: CreateIssueWorktreeUseCase;
  ruleNotifier: RuleNotifier;
  log: Logger;
  scripts?: BoardScriptRunService;
  workflows?: BoardWorkflowRunService;
}

export interface ApplyResolvedSettledInput {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord;
  resolved: ResolvedFire;
  sourceToken: string;
}

export async function applyResolvedSettledRules(
  deps: SettledRulesApplyDeps,
  input: ApplyResolvedSettledInput,
): Promise<void> {
  const { orgId, issue, board, resolved, sourceToken } = input;
  const closedCard = issueCardIsClosed(issue, board);
  const finalStatusKey = closedCard ? issue.statusKey : resolved.finalStatusKey;
  const { gateRequested, nextBlockedReason } = await resolveSettledGateBlock({
    scripts: deps.scripts,
    workflows: deps.workflows,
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
      executions: deps.executions,
      runControl: deps.runControl,
      actorDirectory: deps.actorDirectory,
    },
  });
  const assignment =
    closedCard || resolved.assignment === null
      ? undefined
      : { target: resolved.assignment.target, actorId: resolved.assignment.actorId };
  let finalIssue = await persistRuleOutcome(
    {
      issues: deps.issues,
      boards: deps.boards,
      assignments: deps.assignments,
      transactions: deps.transactions,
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
  await cancelSettledGateOnMove({
    scripts: deps.scripts,
    orgId,
    issueId: issue.id,
    fromStatusKey: issue.statusKey,
    toStatusKey: finalStatusKey,
    workflows: deps.workflows,
  });
  if (
    !closedCard &&
    !gateRequested &&
    resolved.assignment !== null &&
    !resolved.fireBlockedByBlockers &&
    resolved.redispatches.length === 0
  ) {
    finalIssue = await deps.dispatch.dispatchIfStarted({
      orgId,
      issue: finalIssue,
      ruleId: resolved.assignment?.ruleId ?? null,
      reason: 'rule',
    });
  }
  if (!closedCard && !gateRequested) {
    finalIssue = await runResolvedRedispatches(
      {
        issues: deps.issues,
        agents: deps.agents,
        profiles: deps.profiles,
        executions: deps.executions,
        journal: deps.journal,
        fire: deps.fire,
        events: deps.events,
        sources: deps.sources,
        materializations: deps.materializations,
        worktrees: deps.worktrees,
        machineConfig: deps.machineConfig,
        driver: deps.driver,
        createIssueWorktree: deps.createIssueWorktree,
        log: deps.log,
        scripts: deps.scripts,
        workflows: deps.workflows,
      },
      {
        orgId,
        issue: finalIssue,
        board,
        resolved,
      },
    );
  }
  await scheduleResolvedScripts({
    scripts: deps.scripts,
    orgId,
    issue: finalIssue,
    board,
    resolved,
    sourceToken,
    log: deps.log,
  });
  await scheduleResolvedWorkflows({
    workflows: deps.workflows,
    orgId,
    issue: finalIssue,
    board,
    resolved,
    sourceToken,
    log: deps.log,
  });
  deps.events.emit(orgId, { type: 'issue', issue: finalIssue });
  for (const notification of resolved.notifications) {
    deps.events.emit(orgId, {
      type: 'rule-notification',
      boardId: board.id,
      issueId: issue.id,
      text: notification.text,
    });
  }
  if (resolved.notifications.length > 0) {
    await deps.ruleNotifier.deliver(orgId, finalIssue, board, resolved.notifications);
  }
  await applyResolvedWakes({ wake: deps.wake }, orgId, issue.id, resolved);
}
