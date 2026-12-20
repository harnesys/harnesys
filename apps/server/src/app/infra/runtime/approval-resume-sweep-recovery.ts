import type { PendingSessionEvent, RunRecord } from 'harnesys';
import type { ApprovalRecord, ApprovalResumePlan } from '../../domain/approval/approval.ts';
import type { ApprovalResumeSweepDeps } from './approval-resume-sweep.ts';

const TRANSIENT_RETRY_BASE_MS = 15_000;
const TRANSIENT_RETRY_MAX_MS = 5 * 60_000;

export interface TransientRetry {
  attempts: number;
  retryAt: number;
  missingAgentWarned?: boolean;
}

export async function failRunWithoutExecutor(
  deps: ApprovalResumeSweepDeps,
  approval: ApprovalRecord,
  reason: string,
): Promise<void> {
  let run: RunRecord | null;
  try {
    run = await deps.lifecycle.get(approval.runId);
  } catch (error) {
    deps.logger?.warn(
      { error, orgId: deps.orgId, runId: approval.runId },
      'approval resume sweep: failed to read the run',
    );
    return;
  }
  if (run === null || (run.status !== 'running' && run.status !== 'queued')) {
    return;
  }
  try {
    await deps.lifecycle.transition(run.runId, run.leaseEpoch, {
      from: run.status,
      to: 'failed',
      interruptId: null,
      waitFireAt: null,
      events: [
        { type: 'run.failed', message: `approval decision could not be applied: ${reason}` },
      ] as PendingSessionEvent[],
    });
  } catch (error) {
    deps.logger?.warn(
      { error, orgId: deps.orgId, runId: approval.runId, approvalId: approval.id, reason },
      'approval resume sweep: failed to terminalize the run without an executor',
    );
  }
}

export function deferWithoutAgent(
  deps: ApprovalResumeSweepDeps,
  transientRetries: Map<string, TransientRetry>,
  approval: ApprovalRecord,
): void {
  const previous = transientRetries.get(approval.id);
  if (previous?.missingAgentWarned !== true) {
    deps.logger?.warn(
      { orgId: deps.orgId, runId: approval.runId },
      'approval resume sweep: run has no agent; decision left to inline HITL',
    );
  }
  transientRetries.set(approval.id, {
    attempts: previous?.attempts ?? 0,
    retryAt: Date.now() + TRANSIENT_RETRY_MAX_MS,
    missingAgentWarned: true,
  });
}

export function noteTransientFailure(
  deps: ApprovalResumeSweepDeps,
  transientRetries: Map<string, TransientRetry>,
  approval: ApprovalRecord,
  err: unknown,
  code: string,
): void {
  const attempts = (transientRetries.get(approval.id)?.attempts ?? 0) + 1;
  const retryInMs = Math.min(TRANSIENT_RETRY_BASE_MS * 2 ** (attempts - 1), TRANSIENT_RETRY_MAX_MS);
  transientRetries.set(approval.id, { attempts, retryAt: Date.now() + retryInMs });
  deps.logger?.warn(
    {
      err,
      orgId: deps.orgId,
      runId: approval.runId,
      approvalId: approval.id,
      code,
      attempts,
      retryInMs,
    },
    'approval resume sweep: local respond failed, decision stays decided',
  );
}

export function errorCodeOf(error: unknown): string {
  const candidate = error as { code?: unknown; errorCode?: unknown } | null;
  const code = candidate?.code ?? candidate?.errorCode;
  return typeof code === 'string' && code.length > 0 ? code : 'unknown';
}

export function planOf(approval: ApprovalRecord): ApprovalResumePlan {
  return approval.context.resume ?? { decision: approval.status === 'denied' ? 'deny' : 'approve' };
}
