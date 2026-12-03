import type { Logger } from '@harnesys/brix';
import { BACKGROUND_AGENT_ORIGIN } from '@harnesys/studio-shared';
import type { RunLifecycleStore, RunRecord } from 'harnesys';
import {
  backgroundReportClientEventId,
  backgroundReportTextOf,
} from './org-runtime-run-control.ts';
import type { RunWriteSession } from './run-append-context.ts';
import { notWorkerClaimedRunKysely } from './worker-claims.ts';

export interface RecoveredRunReport {
  threadId: string;
  text: string;
  origin: string;
  targetAgentIds: string[];
  clientEventId: string;
}

export interface RecoverOrphanedRunsDeps {
  session: RunWriteSession;
  orgId: string;
  lifecycle: RunLifecycleStore;
  enqueueReport: (input: RecoveredRunReport) => void | Promise<void>;
  logger?: Logger;
}

const ORPHAN_STATUSES = ['running'] as const;
const CHILD_NON_TERMINAL = ['queued', 'running', 'needs_input', 'waiting'];
const RECOVERY_LIMIT = 500;
const RESUME_EVENT = {
  type: 'run.resumed',
  message: 'server restarted; resuming from last checkpoint',
} as const;

export function isOrphanedParentStatus(status: string): boolean {
  return status === 'running';
}

export async function recoverOrphanedRuns(deps: RecoverOrphanedRunsDeps): Promise<number> {
  await sweepTerminalSnapshots(deps.session, deps.orgId);
  const rows = await deps.session.kysely
    .selectFrom('runs')
    .select(['run_id', 'thread_id'])
    .where('org_id', '=', deps.orgId)
    .where('parent_run_id', 'is', null)
    .where('status', 'in', [...ORPHAN_STATUSES])
    .where(notWorkerClaimedRunKysely)
    .limit(RECOVERY_LIMIT)
    .execute();
  let resumed = 0;
  for (const row of rows) {
    resumed += await resumeOrphan(deps, row.run_id, row.thread_id);
  }
  return resumed;
}

async function sweepTerminalSnapshots(session: RunWriteSession, orgId: string): Promise<void> {
  await session.kysely
    .deleteFrom('run_snapshots')
    .where('org_id', '=', orgId)
    .where('run_id', 'in', (eb) =>
      eb
        .selectFrom('runs')
        .select('run_id')
        .where('org_id', '=', orgId)
        .where('status', 'in', ['completed', 'failed', 'cancelled']),
    )
    .execute();
}

async function resumeOrphan(
  deps: RecoverOrphanedRunsDeps,
  runId: string,
  threadId: string,
): Promise<number> {
  try {
    const rec = await deps.lifecycle.get(runId);
    if (!rec || rec.parentRunId || rec.status !== 'running') {
      return 0;
    }
    const active = await deps.lifecycle.activeByThread(threadId);
    if (active && active.runId !== rec.runId) {
      await deps.lifecycle.transition(rec.runId, rec.leaseEpoch, {
        from: rec.status,
        to: 'failed',
        interruptId: null,
        waitFireAt: null,
        events: [
          {
            type: 'run.failed',
            message: 'superseded by newer run',
          },
        ],
      });
      await failChildren(deps, rec, 'superseded by newer run');
      deps.logger?.info(
        { orgId: deps.orgId, runId, threadId, activeRunId: active.runId },
        'orphaned run failed: superseded by newer run',
      );
      return 0;
    }
    await requeue(deps, rec);
    await failChildren(deps, rec, 'superseded by respawn');
    deps.logger?.info(
      { orgId: deps.orgId, runId, threadId, attempt: rec.attempt + 1 },
      'orphaned run requeued',
    );
    return 1;
  } catch (error) {
    deps.logger?.warn(
      {
        orgId: deps.orgId,
        runId,
        threadId,
        reason: error instanceof Error ? error.message : String(error),
        code: (error as { code?: unknown }).code,
      },
      'orphaned run recovery failed',
    );
    return 0;
  }
}

async function requeue(deps: RecoverOrphanedRunsDeps, rec: RunRecord): Promise<void> {
  await deps.lifecycle.transition(rec.runId, rec.leaseEpoch, {
    from: rec.status,
    to: 'queued',
    advanceAttempt: true,
    interruptId: null,
    waitFireAt: null,
    events: [RESUME_EVENT],
  });
}

async function failChildren(
  deps: RecoverOrphanedRunsDeps,
  parent: RunRecord,
  reason: string,
): Promise<void> {
  const children = await deps.lifecycle.childrenByParent(parent.runId).catch(() => []);
  for (const child of children) {
    if (!CHILD_NON_TERMINAL.includes(child.status)) {
      continue;
    }
    await deps.lifecycle
      .transition(child.runId, child.leaseEpoch, {
        from: child.status,
        to: 'failed',
        interruptId: null,
        waitFireAt: null,
        events: [
          {
            type: 'run.failed',
            message: reason,
          },
        ],
      })
      .catch(() => null);
    await reportFailedChild(deps, parent, child, reason);
  }
}

async function reportFailedChild(
  deps: RecoverOrphanedRunsDeps,
  parent: RunRecord,
  child: RunRecord,
  reason: string,
): Promise<void> {
  const parentAgentId = parent.agentId;
  if (parentAgentId === undefined || parentAgentId === '') {
    deps.logger?.warn(
      { parentRunId: parent.runId, childId: child.runId, spawnId: child.runId },
      'orphaned child recovery report skipped: parent agent id is missing',
    );
    return;
  }
  await deps.enqueueReport({
    threadId: child.threadId,
    text: backgroundReportTextOf({
      spawnId: child.runId,
      agentId: child.agentId ?? '',
      agentName: child.agentName,
      error: { code: 'restart_orphaned', message: reason },
    }),
    origin: BACKGROUND_AGENT_ORIGIN,
    targetAgentIds: [parentAgentId],
    clientEventId: backgroundReportClientEventId(child.runId),
  });
}
