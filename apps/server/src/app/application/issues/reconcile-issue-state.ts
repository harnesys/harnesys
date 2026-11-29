import { FAILED_RETRY_MS } from '../../domain/issue/dispatch-decision.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { appendFireTrail } from '../../domain/issue/issue.ts';
import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { persistSuppressedGuardFire } from './issue-guard-suppression.ts';

export interface ReconcileStatePorts {
  issues: IssueRepositoryPort;
  events: IssueEventsPort;
}

interface SuppressInput {
  ports: ReconcileStatePorts;
  orgId: string;
  issue: IssueRecord;
  agentId: string;
  ruleId?: string | null;
  now: string;
}

export function recordGuardBlock(input: SuppressInput, reason: string): void {
  const { ports, orgId, issue, agentId, ruleId, now } = input;
  if (issue.blockedReason === reason) {
    return;
  }
  const updated = persistSuppressedGuardFire(ports.issues, {
    orgId,
    issue,
    agentId,
    statusKey: issue.statusKey,
    reason: 'rule',
    ruleId,
    now,
    blockedReason: reason,
    patch: { retryAt: null },
  });
  ports.events.emit(orgId, { type: 'issue', issue: updated });
}

export function recordGuardSkip(input: SuppressInput): void {
  const { ports, orgId, issue, agentId, ruleId, now } = input;
  const last = issue.fireTrail.at(-1);
  if (
    last !== undefined &&
    last.outcome === 'suppressed' &&
    last.statusKey === issue.statusKey &&
    last.agentId === agentId
  ) {
    return;
  }
  const updated = persistSuppressedGuardFire(ports.issues, {
    orgId,
    issue,
    agentId,
    statusKey: issue.statusKey,
    reason: 'rule',
    ruleId,
    now,
    blockedReason: null,
  });
  ports.events.emit(orgId, { type: 'issue', issue: updated });
}

export function recordBlockedAttempt(input: SuppressInput & { notification: string }): void {
  const { ports, orgId, issue, agentId, ruleId, now, notification } = input;
  const updated = ports.issues.update(orgId, issue.id, {
    blockedReason: null,
    retryAt: new Date(Date.parse(now) + FAILED_RETRY_MS).toISOString(),
    fireTrail: appendFireTrail(issue.fireTrail, {
      agentId,
      statusKey: issue.statusKey,
      ...(ruleId ? { ruleId } : {}),
      reason: 'rule',
      outcome: 'failed',
      error: notification,
      at: now,
    }),
    updatedAt: now,
  });
  ports.events.emit(orgId, { type: 'issue', issue: updated });
}

export function clearReconcileState(
  ports: ReconcileStatePorts,
  orgId: string,
  issue: IssueRecord,
  now: string,
): void {
  if (issue.blockedReason === null && issue.retryAt === null) {
    return;
  }
  const updated = ports.issues.update(orgId, issue.id, {
    blockedReason: null,
    retryAt: null,
    updatedAt: now,
  });
  ports.events.emit(orgId, { type: 'issue', issue: updated });
}

export function clearReconcileBlock(
  ports: ReconcileStatePorts,
  orgId: string,
  issue: IssueRecord,
  now: string,
): void {
  if (issue.blockedReason === null) {
    return;
  }
  const updated = ports.issues.update(orgId, issue.id, { blockedReason: null, updatedAt: now });
  ports.events.emit(orgId, { type: 'issue', issue: updated });
}
