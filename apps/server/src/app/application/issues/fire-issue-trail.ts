import { retryDelayForOutcome } from '../../domain/issue/dispatch-decision.ts';
import {
  appendFireTrail,
  type IssueFireOutcome,
  type IssueFireTrailEntry,
  type IssuePatch,
  type IssueRecord,
} from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueFireRequest } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { RunDeferral } from '../threads/send-thread-dispatch.ts';

export interface FireIssueTrailPorts {
  issues: IssueRepositoryPort;
  events: IssueEventsPort;
  transactions: OrgTransactionPort;
}

export interface FireIssueTrailInput {
  orgId: string;
  issue: IssueRecord;
  request: IssueFireRequest;
  outcome: IssueFireOutcome;
  runId?: string;
  error?: string;
  deferral?: Extract<RunDeferral, { kind: 'capacity' }>;
}

export async function recordFireTrail(
  ports: FireIssueTrailPorts,
  input: FireIssueTrailInput,
): Promise<void> {
  const now = new Date().toISOString();
  const delay = retryDelayForOutcome(input.outcome);
  const retryAt = delay === null ? null : new Date(Date.now() + delay).toISOString();
  const entry: IssueFireTrailEntry = {
    agentId: input.request.agentId,
    statusKey: input.issue.statusKey,
    ...(input.request.ruleId ? { ruleId: input.request.ruleId } : {}),
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    reason: input.request.reason,
    outcome: input.outcome,
    ...(input.error === undefined ? {} : { error: input.error }),
    ...(input.deferral === undefined
      ? {}
      : { error: input.deferral.reason, reasonCode: 'capacity' as const }),
    ...(retryAt !== null ? { retryAt } : {}),
    at: now,
  };
  const previous = (await ports.issues.findById(input.orgId, input.issue.id))?.fireTrail ?? [];
  const patch: IssuePatch = { fireTrail: appendFireTrail(previous, entry), updatedAt: now };
  if (input.outcome === 'fired') {
    patch.retryAt = null;
    patch.blockedReason = null;
  }
  if (input.outcome === 'queued') {
    patch.retryAt = null;
  }
  if (retryAt !== null) {
    patch.retryAt = retryAt;
  }
  const updated = await ports.issues.update(input.orgId, input.issue.id, patch);
  ports.transactions.afterCommit(input.orgId, () => {
    ports.events.emit(input.orgId, { type: 'issue', issue: updated });
  });
}
