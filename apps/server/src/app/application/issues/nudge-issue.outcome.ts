import type { IssueNudgeOutcome } from '@harnesys/contracts';
import {
  IssueExecutionActiveException,
  IssueHandoffBlockedException,
} from '../../domain/issue/issue.error.ts';
import type { DispatchIssueExecutionResult } from './dispatch-issue-execution.ts';

export type DispatchAction = 'nudge' | 'redispatch';

export interface DispatchOutcome {
  outcome: IssueNudgeOutcome;
  retryAt: string | null;
  message: string | null;
}

export type NudgeOutcome = DispatchOutcome;

export type NudgeDispatchSignal =
  | { kind: 'dispatch'; result: DispatchIssueExecutionResult }
  | { kind: 'active'; state: string; runId: string | null }
  | { kind: 'race-active' }
  | { kind: 'handoff-blocked'; reason: string }
  | { kind: 'guard-blocked'; reason: string };

export function mapNudgeSignal(
  signal: NudgeDispatchSignal,
  retryAt: string | null,
  action: DispatchAction = 'nudge',
): DispatchOutcome {
  switch (signal.kind) {
    case 'dispatch':
      return mapDispatchResult(signal.result, retryAt, action);
    case 'active':
      return {
        outcome: 'waiting',
        retryAt: null,
        message: `issue execution is already ${signal.state}${signal.runId ? ` (run ${signal.runId})` : ''}; the ${action} did not start another run`,
      };
    case 'race-active':
      return {
        outcome: 'waiting',
        retryAt: null,
        message: `another execution became active before the ${action} could dispatch; do not ${action} again`,
      };
    case 'handoff-blocked':
      return { outcome: 'failed', retryAt: null, message: signal.reason };
    case 'guard-blocked':
      return { outcome: 'failed', retryAt: null, message: signal.reason };
  }
}

export function mapDispatchFailure(
  error: unknown,
  action: DispatchAction = 'nudge',
): DispatchOutcome | null {
  if (error instanceof IssueExecutionActiveException) {
    return mapNudgeSignal({ kind: 'race-active' }, null, action);
  }
  if (error instanceof IssueHandoffBlockedException) {
    return mapNudgeSignal({ kind: 'handoff-blocked', reason: error.message }, null, action);
  }
  return null;
}

export function mapDispatchResult(
  result: DispatchIssueExecutionResult,
  retryAt: string | null,
  action: DispatchAction = 'nudge',
): DispatchOutcome {
  if (
    result.kind === 'blocked' ||
    result.kind === 'worktree-failed' ||
    result.kind === 'cap-blocked'
  ) {
    return { outcome: 'failed', retryAt: null, message: result.notification };
  }
  if (result.kind === 'pending') {
    return {
      outcome: 'waiting',
      retryAt: null,
      message: `the worktree for this issue is being created; the run starts when it is ready — do not ${action} again`,
    };
  }
  if (result.kind === 'idempotent') {
    return {
      outcome: 'waiting',
      retryAt: null,
      message: `a ${action} for this issue is already in progress; wait for it to settle before trying again`,
    };
  }
  if (result.kind === 'handoff-pending') {
    return {
      outcome: 'waiting',
      retryAt: null,
      message: `the card is still owned by a live run in another column; the next run starts after that run settles — do not ${action} again`,
    };
  }
  if (result.kind === 'queued') {
    return {
      outcome: 'queued',
      retryAt: null,
      message: `${result.reason}; the run starts when a slot frees — do not ${action} again`,
    };
  }
  if (result.outcome === 'fired') {
    return { outcome: 'fired', retryAt: null, message: null };
  }
  if (result.outcome === 'thread-busy') {
    return {
      outcome: 'thread-busy',
      retryAt,
      message:
        retryAt === null
          ? `the issue thread is busy; the ${action} retries automatically — do not ${action} again`
          : `the issue thread is busy; the ${action} retries automatically at ${retryAt} — do not ${action} again`,
    };
  }
  if (result.outcome === 'failed') {
    return {
      outcome: 'failed',
      retryAt: null,
      message: result.error ?? 'the agent run failed; read the fire trail for details',
    };
  }
  return {
    outcome: 'failed',
    retryAt: null,
    message: `the ${action} did not start a run; read the fire trail for details`,
  };
}
