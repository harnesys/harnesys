import type { ActorKind, IssueReason, StatusCategory } from '@harnesys/contracts';
import { blockingFailures, type GuardFailure, joinGuardReasons } from './guard.ts';
import type { IssueRunOutcomeKind } from './issue-events.port.ts';

export interface IssueReasonOccupancy {
  kind: 'legacy' | 'running' | 'settled' | 'awaiting-first-run';
  agentId: string | null;
}

export interface IssueReasonCapState {
  attempts: number;
  limit: number;
  detail: string;
}

export interface IssueReasonSettledRun {
  outcome: IssueRunOutcomeKind;
  ruleMatched: boolean;
  ruleAssigned: boolean;
}

export interface IssueReasonCapacity {
  detail: string | null;
}

export interface IssueReasonInput {
  statusKey: string;
  statusCategory: StatusCategory | null;
  closedAt: string | null;
  archivedAt: string | null;
  assigneeKind: ActorKind | null;
  hasActiveRun: boolean;
  occupancy: IssueReasonOccupancy;
  cap: IssueReasonCapState | null;
  capacity: IssueReasonCapacity | null;
  hasOpenBlockers: boolean;
  guardFailures: GuardFailure[];
  settledRun: IssueReasonSettledRun | null;
  desiredAgentId: string | null;
}

const TERMINAL_CATEGORIES: readonly StatusCategory[] = ['finished', 'cancelled'];
const FAILURE_OUTCOMES: readonly IssueRunOutcomeKind[] = ['failed', 'budget-exhausted'];
const BLOCKER_DETAIL = 'open blockers must be resolved first';

export function resolveIssueReason(input: IssueReasonInput): IssueReason | null {
  return (
    doneReason(input) ??
    capacityReason(input) ??
    runningReason(input) ??
    notStartedReason(input) ??
    capReason(input) ??
    blockersReason(input) ??
    guardReason(input) ??
    humanReason(input) ??
    settledRunReason(input) ??
    assignmentReason(input)
  );
}

function doneReason(input: IssueReasonInput): IssueReason | null {
  if (input.archivedAt !== null) {
    return { code: 'done', detail: 'card is archived' };
  }
  if (input.closedAt !== null) {
    return { code: 'done', detail: 'card is closed' };
  }
  if (input.statusCategory !== null && TERMINAL_CATEGORIES.includes(input.statusCategory)) {
    return { code: 'done', detail: `status ${input.statusKey} is terminal` };
  }
  return null;
}

function capacityReason(input: IssueReasonInput): IssueReason | null {
  const capacity = input.capacity;
  if (capacity === null) {
    return null;
  }
  return capacity.detail === null
    ? { code: 'capacity' }
    : { code: 'capacity', detail: capacity.detail };
}

function runningReason(input: IssueReasonInput): IssueReason | null {
  if (!input.hasActiveRun && input.occupancy.kind !== 'running') {
    return null;
  }
  return { code: 'running' };
}

function notStartedReason(input: IssueReasonInput): IssueReason | null {
  if (input.statusCategory !== 'backlog') {
    return null;
  }
  return { code: 'status-not-started', detail: `status ${input.statusKey} is not started` };
}

function capReason(input: IssueReasonInput): IssueReason | null {
  if (input.cap === null || input.cap.attempts < input.cap.limit) {
    return null;
  }
  return { code: 'cap-reached', detail: input.cap.detail };
}

function blockersReason(input: IssueReasonInput): IssueReason | null {
  if (!input.hasOpenBlockers) {
    return null;
  }
  return { code: 'waiting-blockers', detail: BLOCKER_DETAIL };
}

function guardReason(input: IssueReasonInput): IssueReason | null {
  const blocking = blockingFailures(input.guardFailures);
  if (blocking.length === 0) {
    return null;
  }
  return { code: 'blocked-by-guard', detail: joinGuardReasons(blocking) };
}

function humanReason(input: IssueReasonInput): IssueReason | null {
  if (input.assigneeKind !== 'user') {
    return null;
  }
  return { code: 'assignee-is-human', detail: 'assigned to a human' };
}

function settledRunReason(input: IssueReasonInput): IssueReason | null {
  const run = input.settledRun;
  if (run === null) {
    return null;
  }
  if (run.outcome === 'completed') {
    return {
      code: 'completed-awaiting-transition',
      detail: 'run completed but the card has not left the status',
    };
  }
  if (FAILURE_OUTCOMES.includes(run.outcome) && !run.ruleMatched) {
    return { code: 'failed-no-rule', detail: 'run failed and no rule matched the outcome' };
  }
  if (!run.ruleAssigned) {
    return { code: 'no-rule-matched', detail: 'no matched rule assigned an executor' };
  }
  return null;
}

function assignmentReason(input: IssueReasonInput): IssueReason | null {
  if (input.desiredAgentId === null) {
    return { code: 'no-rule-matched', detail: 'no rule matches the current status' };
  }
  if (
    input.occupancy.kind === 'settled' &&
    input.occupancy.agentId !== null &&
    input.desiredAgentId === input.occupancy.agentId
  ) {
    return { code: 'same-assignee', detail: 'the current agent already owns this occupancy' };
  }
  return null;
}
