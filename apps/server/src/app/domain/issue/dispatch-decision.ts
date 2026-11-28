import { blockingFailures, type GuardFailure, joinGuardReasons, skipFailures } from './guard.ts';
import type { IssueFireOutcome } from './issue.ts';
import {
  type IssueExecution,
  isActiveIssueExecutionState,
  issueExecutionCorrelationId,
} from './issue-execution.ts';

export const BUSY_RETRY_MS = 60_000;
export const FAILED_RETRY_MS = 120_000;

export function retryDelayForOutcome(outcome: IssueFireOutcome): number | null {
  if (outcome === 'thread-busy') {
    return BUSY_RETRY_MS;
  }
  if (outcome === 'failed') {
    return FAILED_RETRY_MS;
  }
  return null;
}

export interface DispatchDecisionInput {
  issueId: string;
  statusKey: string;
  desiredAgentId: string | null;
  guards: GuardFailure[];
  activeExecution: IssueExecution | null;
  latestExecution: IssueExecution | null;
  lastOutcome: IssueFireOutcome | null;
  retryAt: string | null;
  now: string;
}

export type DispatchDecision =
  | { kind: 'idle' }
  | { kind: 'blocked'; reason: string }
  | { kind: 'running' }
  | { kind: 'done' }
  | { kind: 'suppressed' }
  | { kind: 'wait'; retryAt: string }
  | { kind: 'dispatch'; agentId: string };

export function decideDispatch(input: DispatchDecisionInput): DispatchDecision {
  if (input.desiredAgentId === null) {
    return { kind: 'idle' };
  }
  const blocking = blockingFailures(input.guards);
  if (blocking.length > 0) {
    return { kind: 'blocked', reason: joinGuardReasons(blocking) };
  }
  if (input.activeExecution && isActiveIssueExecutionState(input.activeExecution.state)) {
    return { kind: 'running' };
  }
  const desiredCorrelation = issueExecutionCorrelationId(
    input.issueId,
    input.statusKey,
    input.desiredAgentId,
  );
  if (
    input.latestExecution &&
    input.latestExecution.state === 'released' &&
    input.latestExecution.correlationId === desiredCorrelation &&
    input.lastOutcome === 'fired'
  ) {
    return { kind: 'done' };
  }
  if (
    input.retryAt !== null &&
    (input.lastOutcome === 'thread-busy' || input.lastOutcome === 'failed') &&
    Date.parse(input.retryAt) > Date.parse(input.now)
  ) {
    return { kind: 'wait', retryAt: input.retryAt };
  }
  if (skipFailures(input.guards).length > 0) {
    return { kind: 'suppressed' };
  }
  return { kind: 'dispatch', agentId: input.desiredAgentId };
}
