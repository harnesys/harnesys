import { randomUUID } from 'node:crypto';
import type { WorkflowRun } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import type {
  PublishedWorkflowVersion,
  WorkflowBoardRunState,
  WorkflowBoardStartResult,
} from '../../domain/issue/workflow-board.port.ts';
import { postBoardWorkflowComment } from './board-workflow-comment-writer.ts';
import { boardWorkflowInputs } from './board-workflow-inputs.ts';
import type { BoardWorkflowRequest } from './board-workflow-run.service.ts';
import type { BoardWorkflowRunRuntime } from './board-workflow-run-runtime.ts';
import {
  isTerminalWorkflowRunStatus,
  settlePatchFromState,
  workflowFailedSettlePatch,
} from './board-workflow-settlement.ts';

interface WorkflowRunStartFields {
  orgId: string;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  issue: IssueRecord;
  request: BoardWorkflowRequest;
  idempotencyKey: string;
  now: string;
}

export interface StartBoardRuleRunInput {
  orgId: string;
  issue: IssueRecord;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  request: BoardWorkflowRequest;
  token: string;
  now: string;
}

export interface FailPendingBoardWorkflowStartInput {
  orgId: string;
  issue: IssueRecord;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  request: BoardWorkflowRequest;
  sourceToken?: string;
  reason: string;
}

function errorCodeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const details = 'details' in error ? (error as { details?: unknown }).details : undefined;
  if (typeof details === 'object' && details !== null && 'code' in details) {
    const code = (details as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
  }
  const errorCode = 'errorCode' in error ? (error as { errorCode?: unknown }).errorCode : undefined;
  return typeof errorCode === 'string' && errorCode.length > 0 ? errorCode : null;
}

function workflowStartFailureReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = errorCodeOf(error);
  return code === null
    ? `workflow start failed: ${message}`
    : `workflow start failed (${code}): ${message}`;
}

function missingVersionReason(request: BoardWorkflowRequest): string {
  return request.workflowVersion === undefined
    ? `workflow ${request.workflowId} has no published version`
    : `workflow ${request.workflowId} version ${request.workflowVersion} is not published`;
}

export async function startBoardRuleRun(
  runtime: BoardWorkflowRunRuntime,
  input: StartBoardRuleRunInput,
): Promise<IssueWorkflowRun | undefined> {
  const { orgId, issue, board, request, token, now } = input;
  const idempotencyKey = `${token}:${request.ruleId}:${request.step}`;
  return await runtime.track(
    (async () => {
      const version = await runtime.definitions.resolvePublished({
        orgId,
        workflowId: request.workflowId,
        ...(request.workflowVersion === undefined
          ? {}
          : { versionNumber: request.workflowVersion }),
      });
      if (version === undefined) {
        return await failPendingBoardWorkflowStart(runtime, {
          orgId,
          issue,
          board,
          request,
          sourceToken: token,
          reason: missingVersionReason(request),
        });
      }
      const outcome = await startRuntimeWorkflow(runtime, input, version, idempotencyKey);
      if (outcome.kind === 'failed') {
        return outcome.issueRun;
      }
      const row = await insertRuleRun(
        runtime,
        { orgId, board, issue, request, idempotencyKey, now },
        outcome.started,
        version,
      );
      if (isTerminalWorkflowRunStatus(outcome.started.run.status)) {
        return (
          (await settleBoardWorkflowRun(runtime, orgId, row, outcome.started.run, issue)) ?? row
        );
      }
      return row;
    })(),
  );
}

type StartRuntimeOutcome =
  | { kind: 'started'; started: WorkflowBoardStartResult }
  | { kind: 'failed'; issueRun: IssueWorkflowRun | undefined };

async function startRuntimeWorkflow(
  runtime: BoardWorkflowRunRuntime,
  input: StartBoardRuleRunInput,
  version: PublishedWorkflowVersion,
  idempotencyKey: string,
): Promise<StartRuntimeOutcome> {
  const { orgId, issue, board, request, token } = input;
  try {
    const started = await runtime.workflows.start({
      orgId,
      workflowId: request.workflowId,
      workflowVersionId: version.versionId,
      workflowVersion: version.versionNumber,
      inputs: boardWorkflowInputs(issue, request.args),
      origin: 'board_rule',
      originRef: {
        boardId: board.id,
        issueId: issue.id,
        ruleId: request.ruleId,
        step: request.step,
        triggerKind: 'workflow_settled',
      },
      idempotencyKey,
      initiator: null,
      // Board rules are owner-configured automation; preflight confirmation is implied.
      confirm: true,
      comment: request.comment,
    });
    return { kind: 'started', started };
  } catch (error) {
    const issueRun = await failPendingBoardWorkflowStart(runtime, {
      orgId,
      issue,
      board,
      request,
      sourceToken: token,
      reason: workflowStartFailureReason(error),
    });
    return { kind: 'failed', issueRun };
  }
}

async function insertRuleRun(
  runtime: BoardWorkflowRunRuntime,
  fields: WorkflowRunStartFields,
  started: WorkflowBoardStartResult,
  version: PublishedWorkflowVersion,
): Promise<IssueWorkflowRun> {
  const { orgId, board, issue, request, idempotencyKey, now } = fields;
  try {
    return await runtime.runs.insert({
      id: randomUUID(),
      orgId,
      boardId: board.id,
      issueId: issue.id,
      ruleId: request.ruleId,
      step: request.step,
      phase: request.phase,
      workflowId: request.workflowId,
      workflowVersionId: started.run.versionId,
      workflowVersion: started.run.versionNumber ?? version.versionNumber,
      workflowName: started.run.definitionName ?? version.name,
      runId: started.run.id,
      requestedStatus: issue.statusKey,
      idempotencyKey,
      comment: request.comment,
      verdicts: [...request.verdicts],
      createdAt: now,
      updatedAt: now,
    });
  } catch (error) {
    await runtime.workflows
      .cancel?.({ orgId, runId: started.run.id, reason: 'duplicate active board step' })
      .catch(() => {});
    throw error;
  }
}

export async function settleBoardWorkflowRun(
  runtime: BoardWorkflowRunRuntime,
  orgId: string,
  row: IssueWorkflowRun,
  run: WorkflowRun,
  knownIssue?: IssueRecord,
): Promise<IssueWorkflowRun | undefined> {
  const state: WorkflowBoardRunState = {
    runId: run.id,
    status: run.status,
    outcome: run.outcome ?? null,
    verdict: run.verdict ?? null,
    result: run.outputs ?? null,
    error: run.error?.message ?? null,
  };
  const now = new Date().toISOString();
  let settled: IssueWorkflowRun | undefined;
  try {
    settled = await runtime.runs.settle(
      orgId,
      row.id,
      settlePatchFromState(state, row.verdicts, now),
    );
  } catch (error) {
    runtime.logger.warn(
      {
        orgId,
        issueId: row.issueId,
        step: row.step,
        error: error instanceof Error ? error.message : String(error),
      },
      'board workflow settle could not be stored',
    );
    return undefined;
  }
  if (settled === undefined) {
    return undefined;
  }
  await postBoardWorkflowComment({
    orgId,
    run: settled,
    ...(knownIssue === undefined ? {} : { knownIssue }),
    issues: runtime.issues,
    comments: runtime.comments,
    events: runtime.events,
    logger: runtime.logger,
  });
  if (!runtime.isShuttingDown()) {
    runtime.bus.emit(orgId, settled);
  }
  return settled;
}

export async function failPendingBoardWorkflowStart(
  runtime: BoardWorkflowRunRuntime,
  input: FailPendingBoardWorkflowStartInput,
): Promise<IssueWorkflowRun | undefined> {
  const now = new Date().toISOString();
  const token = input.sourceToken ?? randomUUID();
  try {
    const row = await runtime.runs.insert({
      id: randomUUID(),
      orgId: input.orgId,
      boardId: input.board.id,
      issueId: input.issue.id,
      ruleId: input.request.ruleId,
      step: input.request.step,
      phase: input.request.phase,
      workflowId: input.request.workflowId,
      workflowVersionId: input.request.workflowId,
      workflowVersion: input.request.workflowVersion ?? null,
      workflowName: null,
      runId: randomUUID(),
      requestedStatus: input.issue.statusKey,
      idempotencyKey: `${token}:${input.request.ruleId}:${input.request.step}`,
      comment: input.request.comment,
      verdicts: [...input.request.verdicts],
      createdAt: now,
      updatedAt: now,
    });
    const settled = await runtime.runs.settle(
      input.orgId,
      row.id,
      workflowFailedSettlePatch(input.reason, now),
    );
    if (settled !== undefined && !runtime.isShuttingDown()) {
      runtime.bus.emit(input.orgId, settled);
    }
    return settled;
  } catch (error) {
    runtime.logger.warn(
      {
        orgId: input.orgId,
        issueId: input.issue.id,
        step: input.request.step,
        error: error instanceof Error ? error.message : String(error),
      },
      'board workflow failure row could not be stored',
    );
    return undefined;
  }
}
