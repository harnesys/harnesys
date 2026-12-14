import {
  IssueExecutionActiveException,
  IssueHandoffBlockedException,
} from '../../domain/issue/issue.error.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  evaluateIssueDispatch,
  type IssueDispatchEvaluation,
} from './dispatch-issue-evaluation.ts';
import type {
  DispatchIssueExecutionInput,
  DispatchIssueExecutionResult,
} from './dispatch-issue-execution.ts';
import { ensureIssueWorktree, worktreeAutoCreateFailedText } from './issue-dispatch-support.ts';

type ReadyEvaluation = Extract<IssueDispatchEvaluation, { kind: 'ready' }>;

type BlockedEvaluation = Extract<IssueDispatchEvaluation, { kind: 'blocked' }>;

type BlockedWorktreeGate = true | DispatchIssueExecutionResult | null;

type DispatchStart =
  | { kind: 'result'; result: DispatchIssueExecutionResult }
  | { kind: 'handoff-pending'; execution: IssueExecution }
  | { kind: 'ready'; evaluation: ReadyEvaluation };

async function gateBlockedWorktree(
  input: DispatchIssueExecutionInput,
  blocked: BlockedEvaluation,
): Promise<BlockedWorktreeGate> {
  const ensured = await ensureIssueWorktree(
    {
      sources: input.sources,
      worktrees: input.worktrees,
      materializations: input.materializations,
      machineConfig: input.machineConfig,
      createIssueWorktree: input.createIssueWorktree,
      logger: input.logger,
    },
    input.orgId,
    input.issue,
  );
  if (ensured.kind === 'failed') {
    const notification = worktreeAutoCreateFailedText(
      blocked.workspace.branch ?? '',
      ensured.reason,
    );
    input.events.emit(input.orgId, {
      type: 'rule-notification',
      boardId: input.board.id,
      issueId: input.issue.id,
      text: notification,
    });
    return { kind: 'blocked', notification };
  }
  return ensured.kind === 'started' || ensured.kind === 'active' ? true : null;
}

export async function resolveDispatchStart(
  input: DispatchIssueExecutionInput,
): Promise<DispatchStart> {
  let evaluation = await evaluateIssueDispatch(input);
  if (evaluation.kind === 'blocked') {
    const gate = await gateBlockedWorktree(input, evaluation);
    if (gate !== null && gate !== true) {
      return { kind: 'result', result: gate };
    }
    if (gate === true) {
      evaluation = await evaluateIssueDispatch(input);
    }
  }
  if (evaluation.kind === 'worktree-failed') {
    return {
      kind: 'result',
      result: { kind: 'worktree-failed', notification: evaluation.notification },
    };
  }
  if (evaluation.kind === 'blocked') {
    input.events.emit(input.orgId, {
      type: 'rule-notification',
      boardId: input.board.id,
      issueId: input.issue.id,
      text: evaluation.notification,
    });
    return { kind: 'result', result: { kind: 'blocked', notification: evaluation.notification } };
  }
  if (evaluation.kind === 'pending') {
    return { kind: 'result', result: { kind: 'pending' } };
  }
  if (evaluation.kind === 'active') {
    throw new IssueExecutionActiveException(
      input.issue.id,
      evaluation.execution.id,
      evaluation.execution.runId,
    );
  }
  if (evaluation.kind === 'handoff-blocked') {
    throw new IssueHandoffBlockedException(input.issue.id, evaluation.reason);
  }
  if (evaluation.kind === 'handoff-pending') {
    return { kind: 'handoff-pending', execution: evaluation.execution };
  }
  if (evaluation.kind === 'idempotent') {
    return { kind: 'result', result: { kind: 'idempotent' } };
  }
  return { kind: 'ready', evaluation };
}
