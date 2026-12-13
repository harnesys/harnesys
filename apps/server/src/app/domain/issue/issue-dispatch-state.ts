import type {
  ActorKind,
  ActorStatus,
  IssueDispatchAgentState,
  IssueDispatchState,
  IssueFireOutcome,
} from '@harnesys/contracts';
import type { IssueExecutionState } from './issue-execution.ts';

export type RunStatusFact =
  | 'queued'
  | 'running'
  | 'needs_input'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'dead_lettered';

export interface IssueDispatchFacts {
  assignee: {
    actorId: string;
    kind: ActorKind;
    status: ActorStatus;
    agentId: string | null;
  } | null;
  started: boolean;
  activeExecution: {
    state: IssueExecutionState;
    runId: string | null;
  } | null;
  runStatus: RunStatusFact | null;
  blockedReason: string | null;
  retryAt: string | null;
  lastOutcome: IssueFireOutcome | null;
  now: string;
}

export function calculateIssueDispatchState(facts: IssueDispatchFacts): IssueDispatchState {
  const { assignee } = facts;
  if (assignee === null) {
    return { kind: 'none' };
  }
  if (assignee.kind !== 'agent' || assignee.agentId === null) {
    return { kind: 'human', actorId: assignee.actorId };
  }
  const base = {
    kind: 'agent' as const,
    actorId: assignee.actorId,
    agentId: assignee.agentId,
  };
  if (assignee.status === 'inactive') {
    return { ...base, state: 'blocked', runId: null };
  }
  if (assignee.status === 'departed') {
    return { ...base, state: 'blocked', runId: null };
  }
  const activeState =
    facts.activeExecution === null
      ? null
      : activeExecutionState(facts.activeExecution.state, facts.runStatus);
  if (activeState === 'handoff') {
    return { ...base, state: 'handoff', runId: null };
  }
  if (!facts.started) {
    return { ...base, state: 'idle', runId: null };
  }
  if (facts.activeExecution !== null && activeState !== null) {
    return { ...base, state: activeState, runId: facts.activeExecution.runId };
  }
  if (facts.blockedReason !== null) {
    return { ...base, state: 'blocked', runId: null };
  }
  if (facts.lastOutcome === 'failed') {
    return { ...base, state: 'failed', runId: null };
  }
  if (
    facts.retryAt !== null &&
    facts.lastOutcome === 'thread-busy' &&
    Date.parse(facts.retryAt) > Date.parse(facts.now)
  ) {
    return { ...base, state: 'waiting', runId: null };
  }
  return { ...base, state: 'idle', runId: null };
}

function activeExecutionState(
  executionState: IssueExecutionState,
  runStatus: RunStatusFact | null,
): IssueDispatchAgentState {
  if (executionState === 'reserved') {
    return 'queued';
  }
  if (executionState === 'handoff') {
    return 'handoff';
  }
  return runState(runStatus);
}

function runState(runStatus: RunStatusFact | null): IssueDispatchAgentState {
  if (runStatus === 'queued') {
    return 'queued';
  }
  if (runStatus === 'needs_input') {
    return 'needs_input';
  }
  if (runStatus === 'waiting') {
    return 'waiting';
  }
  if (runStatus === 'failed' || runStatus === 'cancelled' || runStatus === 'dead_lettered') {
    return 'failed';
  }
  if (runStatus === 'completed') {
    return 'idle';
  }
  return 'running';
}
