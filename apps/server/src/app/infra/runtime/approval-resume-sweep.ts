import type { Logger } from '@harnesys/brix';
import type { PendingSessionEvent, RunLifecycleStore, RunRecord, SessionHandle } from 'harnesys';
import { resumePayloadOf } from '../../application/approvals/decide-approval.use-case.ts';
import type {
  ApprovalRecord,
  ApprovalResumeCursor,
  ApprovalResumePlan,
} from '../../domain/approval/approval.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { runAnswerDelivered, runStatusOf } from './run-row-queries.ts';

const RESUME_AFTER_MS = 10_000;
const RESUME_LIMIT = 25;
const REENQUEUE_COOLDOWN_MS = 60_000;
const TRANSIENT_RETRY_BASE_MS = 15_000;
const TRANSIENT_RETRY_MAX_MS = 5 * 60_000;

const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  'completed',
  'failed',
  'cancelled',
  'dead_lettered',
]);

const PERMANENT_RESUME_ERROR_CODES: ReadonlySet<string> = new Set([
  'unknown_run',
  'resume_validation_failed',
  'run_terminal',
  'ENTITY_NOT_FOUND',
]);

interface TransientRetry {
  attempts: number;
  retryAt: number;
  missingAgentWarned?: boolean;
}

export interface ApprovalResumeSweepDeps {
  provider: PersistenceProvider;
  orgId: string;
  approvals: ApprovalStorePort;
  claims: EventClaimPort;
  commands: NodeCommandQueuePort;
  hub?: FleetHubPort;
  lifecycle: Pick<RunLifecycleStore, 'get' | 'transition'>;
  sessionFor: (threadId: string, agentId: string) => Promise<SessionHandle>;
  approvalEvents?: ApprovalEventsPort;
  logger?: Logger;
}

export interface ApprovalResumeSweep {
  sweep: () => Promise<void>;
}

export function createApprovalResumeSweep(deps: ApprovalResumeSweepDeps): ApprovalResumeSweep {
  const enqueuedAt = new Map<string, number>();
  const transientRetries = new Map<string, TransientRetry>();
  return { sweep: () => sweepDecided(deps, enqueuedAt, transientRetries) };
}

async function sweepDecided(
  deps: ApprovalResumeSweepDeps,
  enqueuedAt: Map<string, number>,
  transientRetries: Map<string, TransientRetry>,
): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - RESUME_AFTER_MS).toISOString();
    const seen = new Set<string>();
    let after: ApprovalResumeCursor | undefined;
    for (;;) {
      const page = await deps.approvals.listResumable(deps.orgId, cutoff, RESUME_LIMIT, after);
      for (const approval of page) {
        seen.add(approval.id);
        const retry = transientRetries.get(approval.id);
        if (retry !== undefined && retry.retryAt > Date.now()) {
          continue;
        }
        await resumeDecided(deps, enqueuedAt, transientRetries, approval);
      }
      const last = page.at(-1);
      if (page.length < RESUME_LIMIT || last === undefined || last.decidedAt === null) {
        break;
      }
      after = { decidedAt: last.decidedAt, id: last.id };
    }
    for (const approvalId of transientRetries.keys()) {
      if (!seen.has(approvalId)) {
        transientRetries.delete(approvalId);
      }
    }
  } catch (error) {
    deps.logger?.warn({ error, orgId: deps.orgId }, 'approval resume sweep failed');
  }
}

async function resumeDecided(
  deps: ApprovalResumeSweepDeps,
  enqueuedAt: Map<string, number>,
  transientRetries: Map<string, TransientRetry>,
  approval: ApprovalRecord,
): Promise<void> {
  const status = await runStatusOf(deps.provider, deps.orgId, approval.runId);
  if (status === undefined) {
    await settleDecided(deps, approval, 'cancelled', 'run is missing');
    return;
  }
  const delivered = await runAnswerDelivered(
    deps.provider,
    deps.orgId,
    approval.runId,
    approval.interruptId,
  );
  if (delivered) {
    await settleDecided(deps, approval, 'applied', 'run already recorded the answer');
    return;
  }
  if (TERMINAL_RUN_STATUSES.has(status)) {
    await settleDecided(deps, approval, 'cancelled', `run is ${status}`);
    return;
  }
  const now = new Date().toISOString();
  const claim = await deps.claims.findByRun(deps.orgId, approval.runId);
  if (claim !== null && claim.doneAt === null && claim.leaseUntil > now) {
    await reenqueueResume(deps, enqueuedAt, approval, claim.nodeId);
    return;
  }
  if (status === 'running' || status === 'queued') {
    await settleDecided(
      deps,
      approval,
      'cancelled',
      `run is ${status} without a delivered answer and has no live executor`,
    );
    return;
  }
  await respondLocally(deps, transientRetries, approval);
}

async function settleDecided(
  deps: ApprovalResumeSweepDeps,
  approval: ApprovalRecord,
  outcome: 'applied' | 'cancelled',
  reason: string,
): Promise<void> {
  const record =
    outcome === 'applied'
      ? await deps.approvals.markResumeApplied(deps.orgId, approval.id)
      : await deps.approvals.markResumeCancelled(deps.orgId, approval.id);
  if (record === null) {
    return;
  }
  const type = outcome === 'applied' ? 'decided' : 'cancelled';
  deps.logger?.info(
    { orgId: deps.orgId, runId: approval.runId, approvalId: approval.id, reason },
    `approval resume sweep: decided approval was ${outcome}`,
  );
  deps.approvalEvents?.emit(deps.orgId, { type, approval: record });
}

async function reenqueueResume(
  deps: ApprovalResumeSweepDeps,
  enqueuedAt: Map<string, number>,
  approval: ApprovalRecord,
  nodeId: string,
): Promise<void> {
  const last = enqueuedAt.get(approval.id) ?? 0;
  if (Date.now() - last < REENQUEUE_COOLDOWN_MS) {
    return;
  }
  const queued = (await deps.commands.list(deps.orgId, nodeId)).find(
    (entry) => entry.command.type === 'APPROVAL_RESUME' && entry.command.approvalId === approval.id,
  );
  if (queued !== undefined) {
    await deps.hub?.routeCommand(nodeId, queued.command);
    enqueuedAt.set(approval.id, Date.now());
    return;
  }
  const plan = planOf(approval);
  const command: WorkerCommand = {
    type: 'APPROVAL_RESUME',
    approvalId: approval.id,
    runId: approval.runId,
    interruptId: approval.interruptId,
    decision: plan.decision,
    ...(plan.extend === undefined ? {} : { extend: plan.extend }),
    ...(plan.scope === undefined ? {} : { scope: plan.scope }),
    ...(approval.context.note === undefined ? {} : { note: approval.context.note }),
  };
  await deps.commands.enqueue(deps.orgId, nodeId, command);
  await deps.hub?.routeCommand(nodeId, command);
  enqueuedAt.set(approval.id, Date.now());
  deps.logger?.info(
    { orgId: deps.orgId, runId: approval.runId, approvalId: approval.id, nodeId },
    'approval resume sweep: re-enqueued APPROVAL_RESUME for an undelivered decision',
  );
}

async function respondLocally(
  deps: ApprovalResumeSweepDeps,
  transientRetries: Map<string, TransientRetry>,
  approval: ApprovalRecord,
): Promise<void> {
  try {
    const run = await deps.lifecycle.get(approval.runId);
    if (!run?.agentId) {
      deferWithoutAgent(deps, transientRetries, approval);
      return;
    }
    if (approval.threadId === null) {
      await failPermanently(deps, approval, 'approval has no thread for a local resume');
      return;
    }
    const session = await deps.sessionFor(approval.threadId, run.agentId);
    const plan = planOf(approval);
    if (plan.decision === 'deny') {
      await session.reject(approval.runId, approval.interruptId, { note: approval.context.note });
    } else {
      await session.respond(
        approval.runId,
        approval.interruptId,
        resumePayloadOf(plan.decision, plan.extend, plan.scope),
      );
    }
    await settleDecided(deps, approval, 'applied', 'local resume accepted the decision');
  } catch (err) {
    const code = errorCodeOf(err);
    if (code === 'already_resumed') {
      await settleDecided(deps, approval, 'applied', 'interrupt was already resumed elsewhere');
      return;
    }
    if (code === 'unknown_interrupt') {
      await settleDecided(deps, approval, 'cancelled', 'approval interrupt is stale for the run');
      return;
    }
    if (PERMANENT_RESUME_ERROR_CODES.has(code)) {
      await failPermanently(deps, approval, `local resume failed permanently (${code})`);
      return;
    }
    noteTransientFailure(deps, transientRetries, approval, err, code);
  }
}

async function failPermanently(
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
  if (run !== null && !TERMINAL_RUN_STATUSES.has(run.status)) {
    if (run.status !== 'needs_input' && run.status !== 'waiting') {
      deps.logger?.info(
        { orgId: deps.orgId, runId: approval.runId, approvalId: approval.id, status: run.status },
        'approval resume sweep: run moved on, decision stays decided',
      );
      return;
    }
    try {
      await deps.lifecycle.transition(approval.runId, run.leaseEpoch, {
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
        'approval resume sweep: failed to terminalize the run',
      );
      return;
    }
  }
  await settleDecided(deps, approval, 'cancelled', reason);
}

function deferWithoutAgent(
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

function noteTransientFailure(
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

function errorCodeOf(error: unknown): string {
  const candidate = error as { code?: unknown; errorCode?: unknown } | null;
  const code = candidate?.code ?? candidate?.errorCode;
  return typeof code === 'string' && code.length > 0 ? code : 'unknown';
}

function planOf(approval: ApprovalRecord): ApprovalResumePlan {
  return approval.context.resume ?? { decision: approval.status === 'denied' ? 'deny' : 'approve' };
}
