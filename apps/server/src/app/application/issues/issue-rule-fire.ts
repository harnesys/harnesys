import type { Logger } from '@harnesys/brix';
import type { IssueBlockerRef, IssueFireSuppression } from '@harnesys/contracts';
import type { SignalWakePort } from 'harnesys';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type {
  IssueAttemptsSnapshot,
  IssueExecutionJournalPort,
} from '../../domain/issue/issue-execution-journal.port.ts';
import type { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import {
  applyLabelMutations,
  type ResolvedFire,
  resolveFire,
} from '../../domain/issue/resolve-fire.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { applyResolvedWakes } from './apply-resolved-wakes.ts';
import type { AssignmentService } from './assignment.service.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';
import { scheduleResolvedScripts } from './board-script-schedule.ts';
import type { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { scheduleResolvedWorkflows } from './board-workflow-schedule.ts';
import { gateRequestBlockReasonOrFallback, gatesRequested } from './board-gates.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import { fireSuppressionForBlockers, openBlockerRefs } from './issue-fire-blockers.ts';
import { warnBoardRuleStop } from './issue-rule-fire-warn.ts';
import { engineAttempts, engineRefs, toEngineIssue } from './issue-rule-support.ts';
import { type PersistRuleAssignment, persistRuleOutcome } from './persist-rule-outcome.ts';
import type { RuleDirectoryService } from './rule-directory.service.ts';
import type { RuleNotifier } from './rule-notifier.ts';

export interface IssueRuleFireDeps {
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  dependencies: IssueDependencyRepositoryPort;
  agents: AgentRegistryPort;
  labels: IssueLabelRepositoryPort;
  executions: IssueExecutionPort;
  journal?: IssueExecutionJournalPort;
  fire: IssueFirePort;
  events: IssueEventsPort;
  sources: SourceRegistryPort;
  profiles: ExecutionProfilePort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
  driver: SourceDriverPort;
  materializations: SourceMaterializationPort;
  wake: SignalWakePort;
  assignments: AssignmentService;
  transactions: OrgTransactionPort;
  ruleDirectory: RuleDirectoryService;
  ruleNotifier: RuleNotifier;
  createIssueWorktree: Pick<CreateIssueWorktreeUseCase, 'start'>;
  log: Logger;
  scripts?: BoardScriptRunService;
  workflows?: BoardWorkflowRunService;
}

export interface IssueFireResult {
  issue: IssueRecord;
  fireSuppressed: IssueFireSuppression | null;
}

export async function fireIssueRules(
  deps: IssueRuleFireDeps,
  input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    explicitAssignment: PersistRuleAssignment | null;
    byActorId: string | null;
  },
): Promise<IssueFireResult> {
  const { orgId, issue, board, byActorId } = input;
  const attempts =
    deps.journal === undefined
      ? undefined
      : await engineAttempts({ journal: deps.journal, orgId, issue });
  const blockers = await openBlockerRefs({ orgId, issueId: issue.id, ports: deps });
  const resolved = await resolveIssueRules(deps, input, blockers, attempts);
  const fireSuppressed = fireSuppressionForBlockers({ blockers, resolved, board });
  warnBoardRuleStop(deps.log, orgId, board.id, resolved);
  const labelIds = applyLabelMutations(issue.labels, resolved);
  const assignment = persistedAssignment(resolved);
  const finalCategory = board.statuses.find(
    (status) => status.key === resolved.finalStatusKey,
  )?.category;
  const agentId = resolved.assignment?.agentId ?? null;
  const gateRequested = await gatesRequested(
    deps,
    orgId,
    issue.id,
    resolved,
    resolved.finalStatusKey,
  );
  const gateBlockReason = gateRequested
    ? await gateRequestBlockReasonOrFallback(
        deps,
        orgId,
        issue,
        resolved,
        resolved.finalStatusKey,
      )
    : null;
  const dispatch =
    agentId !== null &&
    resolved.assignment?.actorKind === 'agent' &&
    finalCategory === 'started' &&
    !resolved.fireBlockedByBlockers &&
    !gateRequested;
  if (!dispatch || agentId === null) {
    const persisted = await persistWithoutDispatch(deps, {
      orgId,
      issue,
      board,
      resolved,
      labelIds,
      assignment,
      byActorId,
      ...(gateBlockReason === null ? {} : { blockedReason: gateBlockReason }),
    });
    await scheduleResolvedScripts({
      scripts: deps.scripts,
      orgId,
      issue: persisted,
      board,
      resolved,
      log: deps.log,
    });
    await scheduleResolvedWorkflows({
      workflows: deps.workflows,
      orgId,
      issue: persisted,
      board,
      resolved,
      log: deps.log,
    });
    return { issue: persisted, fireSuppressed };
  }
  const result = await dispatchAssignedAgent(deps, {
    orgId,
    issue,
    board,
    resolved,
    labelIds,
    assignment,
    byActorId,
    agentId,
  });
  await scheduleResolvedScripts({
    scripts: deps.scripts,
    orgId,
    issue: result,
    board,
    resolved,
    log: deps.log,
  });
  await scheduleResolvedWorkflows({
    workflows: deps.workflows,
    orgId,
    issue: result,
    board,
    resolved,
    log: deps.log,
  });
  return { issue: result, fireSuppressed };
}

async function resolveIssueRules(
  deps: IssueRuleFireDeps,
  input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    explicitAssignment: PersistRuleAssignment | null;
  },
  blockers: readonly IssueBlockerRef[],
  attempts: IssueAttemptsSnapshot | undefined,
): Promise<ResolvedFire> {
  const { orgId, issue, board, explicitAssignment } = input;
  return await resolveFire({
    rules: board.rules,
    event: [{ type: 'issue_created' }, { type: 'status_entered', statusKey: issue.statusKey }],
    issue: toEngineIssue(issue, blockers.length > 0, attempts),
    refs: await engineRefs({
      board,
      labels: deps.labels,
      snapshot: await deps.ruleDirectory.snapshot(orgId),
      orgId,
    }),
    explicitAssignee:
      explicitAssignment === null
        ? null
        : {
            target: explicitAssignment.target,
            actorId: explicitAssignment.actorId,
            actorKind: issue.assignee?.kind ?? 'agent',
            agentId: issue.assigneeAgentId,
          },
    hasOpenBlockers: blockers.length > 0,
  });
}

interface FireContext {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord;
  resolved: ResolvedFire;
  labelIds: string[];
  assignment: PersistRuleAssignment | undefined;
  byActorId: string | null;
  blockedReason?: string | null;
}

async function persistWithoutDispatch(
  deps: IssueRuleFireDeps,
  context: FireContext,
): Promise<IssueRecord> {
  const { orgId, issue, board, resolved, labelIds, assignment, byActorId } = context;
  const persisted = await persistRuleOutcome(deps, {
    orgId,
    issue,
    finalStatusKey: resolved.finalStatusKey,
    ...(assignment === undefined ? {} : { assignment }),
    labelIds,
    unassign: resolved.unassign,
    byActorId,
    reason: 'rule',
    ...(context.blockedReason === undefined ? {} : { blockedReason: context.blockedReason }),
  });
  await notifyRuleTargets(deps, orgId, issue, board, resolved);
  await applyResolvedWakes(deps, orgId, issue.id, resolved);
  return persisted;
}

async function dispatchAssignedAgent(
  deps: IssueRuleFireDeps,
  context: FireContext & { agentId: string },
): Promise<IssueRecord> {
  const { orgId, issue, board, resolved, labelIds, assignment, byActorId, agentId } = context;
  const agent = await deps.agents.findById(orgId, agentId);
  const effective = resolveEffectiveProfile({
    issueRuleProfileId: resolved.assignment?.executionProfileId ?? null,
    agentProfileId: agent?.executionProfileId ?? null,
    orgDefaultProfileId: (await deps.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
  });
  let updated: IssueRecord | null = null;
  const dispatchResult = await dispatchIssueExecution({
    orgId,
    issue,
    board,
    statusKey: resolved.finalStatusKey,
    agentId,
    reason: resolved.reason,
    matchedLabelId: null,
    ownerUserId: resolved.assignment?.ownerUserId ?? null,
    ruleId: resolved.assignment?.ruleId ?? null,
    issueRuleProfileId: resolved.assignment?.executionProfileId ?? null,
    profileId: effective.profileId,
    ...(deps.journal !== undefined ? { journal: deps.journal } : {}),
    scripts: deps.scripts,
    workflows: deps.workflows,
    onReserved: async () => {
      updated = await persistRuleOutcome(deps, {
        orgId,
        issue,
        finalStatusKey: resolved.finalStatusKey,
        ...(assignment === undefined ? {} : { assignment }),
        labelIds,
        unassign: false,
        byActorId,
        reason: 'rule',
        ruleId: resolved.assignment?.ruleId ?? null,
      });
    },
    executions: deps.executions,
    fire: deps.fire,
    issues: deps.issues,
    sources: deps.sources,
    materializations: deps.materializations,
    events: deps.events,
    worktrees: deps.worktrees,
    machineConfig: deps.machineConfig,
    driver: deps.driver,
    createIssueWorktree: deps.createIssueWorktree,
    logger: deps.log,
  });
  if (
    dispatchResult.kind === 'blocked' ||
    dispatchResult.kind === 'pending' ||
    dispatchResult.kind === 'worktree-failed' ||
    dispatchResult.kind === 'handoff-pending'
  ) {
    updated = await persistRuleOutcome(deps, {
      orgId,
      issue,
      finalStatusKey: resolved.finalStatusKey,
      ...(assignment === undefined ? {} : { assignment }),
      labelIds,
      unassign: resolved.unassign,
      byActorId,
      reason: 'rule',
      ...(dispatchResult.kind === 'blocked' || dispatchResult.kind === 'worktree-failed'
        ? { blockedReason: dispatchResult.notification }
        : {}),
    });
  }
  await notifyRuleTargets(deps, orgId, issue, board, resolved);
  const result = (await deps.issues.findById(orgId, issue.id)) ?? updated ?? issue;
  await applyResolvedWakes(deps, orgId, issue.id, resolved);
  return result;
}

function persistedAssignment(resolved: ResolvedFire): PersistRuleAssignment | undefined {
  if (resolved.assignment === null) {
    return undefined;
  }
  return { target: resolved.assignment.target, actorId: resolved.assignment.actorId };
}

async function notifyRuleTargets(
  deps: IssueRuleFireDeps,
  orgId: string,
  issue: IssueRecord,
  board: IssueBoardRecord,
  resolved: ResolvedFire,
): Promise<void> {
  if (resolved.notifications.length === 0) {
    return;
  }
  try {
    for (const notification of resolved.notifications) {
      deps.events.emit(orgId, {
        type: 'rule-notification',
        boardId: board.id,
        issueId: issue.id,
        text: notification.text,
      });
    }
    await deps.ruleNotifier.deliver(orgId, issue, board, resolved.notifications);
  } catch (error) {
    deps.log.warn(
      {
        orgId,
        issueId: issue.id,
        error: error instanceof Error ? error.message : String(error),
      },
      'rule notification failed after rule outcome persisted',
    );
  }
}
