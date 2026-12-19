import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';

type GateBlockReasonFn = (
  orgId: string,
  issue: IssueRecord,
  options?: { allowSettledFailure?: boolean },
) => Promise<string | null>;

export function isScriptBlockReason(reason: string | null): boolean {
  return (
    reason !== null && (reason.startsWith('script gate ') || reason.startsWith('script step '))
  );
}

export function isStaleScriptCancellation(run: {
  outcome: string | null;
  summary: string | null;
}): boolean {
  if (run.outcome !== 'cancelled') {
    return false;
  }
  const summary = run.summary ?? '';
  return (
    summary.startsWith('script cancelled: card moved from ') ||
    summary.startsWith('script cancelled: issue archived') ||
    summary.startsWith('script cancelled: issue deleted')
  );
}

export function scriptGateFailureBlockReason(step: string, outcome: string | null): string {
  return `script gate ${step} ${outcome ?? 'failed'} has no matching script_settled branch; fix the rule or move the card`;
}

export function pendingGateBlockReason(
  scriptRuns: readonly { step: string; phase: string }[],
  statusKey: string,
): string | null {
  const gate = scriptRuns.find((run) => run.phase === 'gate');
  if (gate === undefined) {
    return null;
  }
  return `script gate ${gate.step} is waiting to run in ${statusKey}; wait for it to settle before dispatching`;
}

export async function scriptGateBlockReason(
  scripts: BoardScriptRunService | undefined,
  orgId: string,
  issue: IssueRecord,
  options: { allowSettledFailure?: boolean } = {},
): Promise<string | null> {
  if (scripts === undefined) {
    return null;
  }
  const query = (scripts as { gateBlockReason?: GateBlockReasonFn }).gateBlockReason;
  if (typeof query !== 'function') {
    return null;
  }
  return await query.call(scripts, orgId, issue, options);
}

export async function gateRequestBlockReason(
  scripts: BoardScriptRunService | undefined,
  orgId: string,
  issue: IssueRecord,
  scriptRuns: readonly { step: string; phase: string }[],
  statusKey = issue.statusKey,
): Promise<string | null> {
  const pending = pendingGateBlockReason(scriptRuns, statusKey);
  if (pending !== null) {
    return pending;
  }
  return await scriptGateBlockReason(scripts, orgId, { ...issue, statusKey });
}

export async function gateRequestBlockReasonOrFallback(
  scripts: BoardScriptRunService | undefined,
  orgId: string,
  issue: IssueRecord,
  scriptRuns: readonly { step: string; phase: string }[],
  statusKey = issue.statusKey,
): Promise<string> {
  return (
    (await gateRequestBlockReason(scripts, orgId, issue, scriptRuns, statusKey)) ??
    'script gate is running; wait for it to settle before dispatching'
  );
}

export async function hasActiveGateFor(
  runs: IssueScriptRunRepositoryPort,
  orgId: string,
  issueId: string,
  statusKey?: string,
): Promise<boolean> {
  const active = await runs.listActive(orgId, issueId);
  return active.some(
    (run) => run.phase === 'gate' && (statusKey === undefined || run.requestedStatus === statusKey),
  );
}

export async function gateBlockReasonFor(
  runs: IssueScriptRunRepositoryPort,
  orgId: string,
  issue: IssueRecord,
  options: { allowSettledFailure?: boolean } = {},
): Promise<string | null> {
  if (issue.archivedAt !== null) {
    return null;
  }
  const active = await runs.listActive(orgId, issue.id);
  const running = active.find(
    (run) => run.phase === 'gate' && run.requestedStatus === issue.statusKey,
  );
  if (running !== undefined) {
    return `script gate ${running.step} is still running in ${issue.statusKey}; wait for it to settle before dispatching`;
  }
  const enteredAt = issue.statusEnteredAt ?? issue.createdAt;
  const latest = await runs.latestGate(orgId, issue.id, enteredAt, issue.statusKey);
  if (latest === undefined || latest.matchedRuleId !== null || isStaleScriptCancellation(latest)) {
    return null;
  }
  if (latest.status === 'running') {
    return `script gate ${latest.step} is still running in ${issue.statusKey}; wait for it to settle before dispatching`;
  }
  if (latest.handledAt === null) {
    return `script gate ${latest.step} ${latest.outcome ?? 'failed'} is awaiting its script_settled branch; wait for it to settle before dispatching`;
  }
  if (latest.outcome !== 'completed' && options.allowSettledFailure !== true) {
    return scriptGateFailureBlockReason(latest.step, latest.outcome);
  }
  return null;
}
