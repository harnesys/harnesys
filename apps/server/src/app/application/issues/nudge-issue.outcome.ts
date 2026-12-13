import type { IssueNudgeOutcome } from '@harnesys/contracts';
import type { DispatchIssueExecutionResult } from './dispatch-issue-execution.ts';

export interface NudgeOutcome {
  outcome: IssueNudgeOutcome;
  retryAt: string | null;
  message: string | null;
}

export type NudgeDispatchSignal =
  | { kind: 'dispatch'; result: DispatchIssueExecutionResult }
  | { kind: 'active'; state: string; runId: string | null }
  | { kind: 'race-active' }
  | { kind: 'handoff-blocked'; reason: string }
  | { kind: 'guard-blocked'; reason: string };

export function mapNudgeSignal(signal: NudgeDispatchSignal, retryAt: string | null): NudgeOutcome {
  switch (signal.kind) {
    case 'dispatch':
      return mapDispatchResult(signal.result, retryAt);
    case 'active':
      return {
        outcome: 'waiting',
        retryAt: null,
        message: `issue execution is already ${signal.state}${signal.runId ? ` (run ${signal.runId})` : ''}; the nudge did not start another run`,
      };
    case 'race-active':
      return {
        outcome: 'waiting',
        retryAt: null,
        message:
          'another execution became active before the nudge could dispatch; do not nudge again',
      };
    case 'handoff-blocked':
      return { outcome: 'failed', retryAt: null, message: signal.reason };
    case 'guard-blocked':
      return { outcome: 'failed', retryAt: null, message: signal.reason };
  }
}

function mapDispatchResult(
  result: DispatchIssueExecutionResult,
  retryAt: string | null,
): NudgeOutcome {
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
      message:
        'the worktree for this issue is being created; the run starts when it is ready — do not nudge again',
    };
  }
  if (result.kind === 'idempotent') {
    return {
      outcome: 'waiting',
      retryAt: null,
      message:
        'a nudge for this issue is already in progress; wait for it to settle before nudging again',
    };
  }
  if (result.kind === 'handoff-pending') {
    return {
      outcome: 'waiting',
      retryAt: null,
      message:
        'the card is still owned by a live run in another column; the next run starts after that run settles — do not nudge again',
    };
  }
  if (result.kind === 'queued') {
    return {
      outcome: 'queued',
      retryAt: null,
      message: `${result.reason}; the run starts when a slot frees — do not nudge again`,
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
          ? 'the issue thread is busy; the nudge retries automatically — do not nudge again'
          : `the issue thread is busy; the nudge retries automatically at ${retryAt} — do not nudge again`,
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
    message: 'the nudge did not start a run; read the fire trail for details',
  };
}
