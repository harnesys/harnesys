import type {
  BoardRule,
  IssueAttachmentPublic,
  IssueBoardPublic,
  IssueCommentPublic,
  IssueDependencyPublic,
  IssueDispatchState,
  IssueLabelPublic,
  IssueLastRun,
  IssuePublic,
  IssueScriptRunPublic,
  IssueWorkflowRunPublic,
  IssueWorktreeRef,
} from '@harnesys/contracts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type {
  IssueAttachmentRecord,
  IssueCommentRecord,
  IssueDependencyRecord,
  IssueRecord,
} from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { IssueAttemptsSnapshot } from '../../domain/issue/issue-execution-journal.port.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import type { IssueLabelRecord } from '../../domain/issue/label.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';

export interface IssuePublicDeps {
  worktrees: RepositoryWorktreePort;
  hostId: string;
  dispatch: (issue: IssueRecord) => Promise<IssueDispatchState>;
}

export async function toIssuePublic(
  record: IssueRecord,
  deps: IssuePublicDeps,
): Promise<IssuePublic> {
  return {
    id: record.id,
    boardId: record.boardId,
    title: record.title,
    description: record.description,
    statusKey: record.statusKey,
    priority: record.priority,
    type: record.type,
    assigneeActorId: record.assigneeActorId,
    assigneeKind: record.assignee?.kind ?? 'none',
    assignee: record.assignee,
    assignedBy: record.assignedBy,
    assignedAt: record.assignedAt,
    createdBy: record.createdBy,
    dispatch: await deps.dispatch(record),
    labels: record.labels,
    parentIssueId: record.parentIssueId,
    startDate: record.startDate,
    dueDate: record.dueDate,
    closedAt: record.closedAt,
    fireTrail: record.fireTrail,
    blockedReason: record.blockedReason,
    retryAt: record.retryAt,
    sourceId: record.sourceId,
    workspaceSubpath: record.workspaceSubpath,
    branch: record.branch,
    worktreeOnStatus: record.worktreeOnStatus,
    archivedAt: record.archivedAt,
    statusEnteredAt: record.statusEnteredAt ?? null,
    clientKey: record.clientKey ?? null,
    inStatusSince: issueInStatusSince(record),
    worktree: await issueWorktreeRef(record, deps),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function issueInStatusSince(record: IssueRecord): string | null {
  const open = record.closedAt === null && record.archivedAt === null;
  return open ? (record.statusEnteredAt ?? null) : null;
}

export function issueReliabilityFields(
  issue: IssueRecord,
  snapshot: IssueAttemptsSnapshot,
  lastSettled: IssueExecution | null,
): Pick<IssuePublic, 'attemptsByStatus' | 'attemptsByAssignee' | 'lastRun'> {
  return {
    attemptsByStatus: { [issue.statusKey]: snapshot.status },
    attemptsByAssignee:
      issue.assigneeAgentId === null ? {} : { [issue.assigneeAgentId]: snapshot.assignee },
    lastRun: lastSettled === null ? null : toIssueLastRun(lastSettled),
  };
}

export function toIssueLastRun(execution: IssueExecution): IssueLastRun {
  return {
    runId: execution.runId,
    agentId: execution.agentId,
    requestedStatus: execution.requestedStatus,
    outcome: execution.outcome ?? null,
    stopReason: execution.stopReason ?? null,
    settledAt: execution.settledAt ?? null,
    ruleId: execution.ruleId,
    verdict: execution.verdict ?? null,
  };
}

async function issueWorktreeRef(
  record: IssueRecord,
  deps: Pick<IssuePublicDeps, 'worktrees' | 'hostId'>,
): Promise<IssueWorktreeRef | null> {
  const branch = record.branch?.trim();
  if (!record.sourceId || !branch) {
    return null;
  }
  const row = await deps.worktrees.findActiveByBranch(
    record.orgId,
    record.sourceId,
    deps.hostId,
    branch,
  );
  if (!row || (row.state !== 'ready' && row.state !== 'creating')) {
    return null;
  }
  return {
    id: row.id,
    branch: row.branch,
    path: row.path,
  };
}

export function toBoardPublic(record: IssueBoardRecord): IssueBoardPublic {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    color: record.color,
    icon: record.icon,
    departmentId: record.departmentId ?? null,
    status: record.status,
    archivedAt: record.archivedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    maxRunsPerStatus: record.maxRunsPerStatus ?? 10,
    maxConcurrentRuns: record.maxConcurrentRuns ?? null,
    statuses: record.statuses,
    rules: record.rules.map(toRulePublic),
  };
}

export function toRulePublic(record: BoardRuleRecord): BoardRule {
  return {
    id: record.id,
    ...(record.name ? { name: record.name } : {}),
    trigger: record.trigger,
    conditions: record.conditions,
    guards: record.guards,
    actions: record.actions,
    position: record.position,
    enabled: record.enabled,
  };
}

export function toCommentPublic(record: IssueCommentRecord): IssueCommentPublic {
  return {
    id: record.id,
    issueId: record.issueId,
    authorType: record.authorType,
    authorAgentId: record.authorAgentId,
    author: record.author,
    body: record.body,
    createdAt: record.createdAt,
  };
}

export function toDependencyPublic(record: IssueDependencyRecord): IssueDependencyPublic {
  return {
    issueId: record.issueId,
    dependsOnIssueId: record.dependsOnIssueId,
    type: record.type,
    createdAt: record.createdAt,
  };
}

export function toLabelPublic(record: IssueLabelRecord): IssueLabelPublic {
  return {
    id: record.id,
    title: record.title,
    color: record.color,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toAttachmentPublic(record: IssueAttachmentRecord): IssueAttachmentPublic {
  return {
    id: record.id,
    issueId: record.issueId,
    kind: record.kind,
    name: record.name,
    mediaType: record.mediaType,
    kindMedia: record.kindMedia,
    sizeBytes: record.sizeBytes,
    path: record.path,
    sourceId: record.sourceId,
    sourcePath: record.sourcePath,
    createdAt: record.createdAt,
  };
}

export function toScriptRunPublic(run: IssueScriptRun): IssueScriptRunPublic {
  return {
    id: run.id,
    step: run.step,
    ruleId: run.ruleId,
    phase: run.phase,
    status: run.status,
    outcome: run.outcome,
    verdict: run.verdict,
    exitCode: run.exitCode,
    durationMs: run.durationMs,
    summary: run.summary,
    diagnostics: run.diagnostics,
    stdoutTail: run.stdoutTail,
    stderrTail: run.stderrTail,
    cwd: run.cwd,
    matchedRuleId: run.matchedRuleId,
    handledAt: run.handledAt,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    settledAt: run.settledAt,
  };
}


export function toWorkflowRunPublic(run: IssueWorkflowRun): IssueWorkflowRunPublic {
  return {
    id: run.id,
    step: run.step,
    ruleId: run.ruleId,
    phase: run.phase,
    workflowId: run.workflowId,
    workflowVersionId: run.workflowVersionId,
    ...(run.workflowVersion === null ? {} : { workflowVersion: run.workflowVersion }),
    ...(run.workflowName === null ? {} : { workflowName: run.workflowName }),
    runId: run.runId,
    requestedStatus: run.requestedStatus,
    status: run.status,
    outcome: run.outcome,
    verdict: run.verdict,
    result: run.result,
    ...(run.error === null ? {} : { error: run.error }),
    matchedRuleId: run.matchedRuleId,
    handledAt: run.handledAt,
    idempotencyKey: run.idempotencyKey,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  };
}
