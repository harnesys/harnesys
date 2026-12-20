import type { Logger } from '@harnesys/brix';
import { BACKGROUND_AGENT_ORIGIN } from '@harnesys/studio-shared';
import {
  RUN_NON_TERMINAL,
  RUN_TERMINAL_STATUSES,
  type RunLifecycleStore,
  type RunRecord,
} from 'harnesys';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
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
const LIVE_PARENT_STATUS = 'running';
const RECOVERY_LIMIT = 500;
const RESUME_EVENT = {
  type: 'run.resumed',
  message: 'server restarted; resuming from last checkpoint',
} as const;

interface OrphanChildRow {
  runId: string;
  threadId: string;
  parentRunId: string;
}

export function isOrphanedParentStatus(status: string): boolean {
  return status === 'running';
}

export async function recoverOrphanedRuns(deps: RecoverOrphanedRunsDeps): Promise<number> {
  await sweepTerminalSnapshots(deps.orgId);
  const rows = await kyselyExecutorFor(deps.orgId, deps.session)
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
  for (const child of await selectOrphanedChildren(deps)) {
    await failOrphanedChild(deps, child);
  }
  return resumed;
}

async function selectOrphanedChildren(deps: RecoverOrphanedRunsDeps): Promise<OrphanChildRow[]> {
  const rows = await kyselyExecutorFor(deps.orgId, deps.session)
    .selectFrom('runs as child')
    .leftJoin('runs as parent', (join) =>
      join
        .onRef('parent.run_id', '=', 'child.parent_run_id')
        .onRef('parent.org_id', '=', 'child.org_id'),
    )
    .select([
      'child.run_id as runId',
      'child.thread_id as threadId',
      'child.parent_run_id as parentRunId',
    ])
    .where('child.org_id', '=', deps.orgId)
    .where('child.parent_run_id', 'is not', null)
    .where('child.status', 'in', [...RUN_NON_TERMINAL])
    .where((eb) =>
      eb.or([eb('parent.run_id', 'is', null), eb('parent.status', '!=', LIVE_PARENT_STATUS)]),
    )
    .limit(RECOVERY_LIMIT)
    .execute();
  return rows.flatMap((row) =>
    row.parentRunId === null
      ? []
      : [{ runId: row.runId, threadId: row.threadId, parentRunId: row.parentRunId }],
  );
}

function orphanedChildReason(parent: RunRecord | null): string {
  if (parent === null) {
    return 'parent run is missing';
  }
  return RUN_TERMINAL_STATUSES.has(parent.status)
    ? 'parent run is terminal'
    : `parent run is ${parent.status}`;
}

async function failOrphanedChild(
  deps: RecoverOrphanedRunsDeps,
  row: OrphanChildRow,
): Promise<void> {
  try {
    const rec = await deps.lifecycle.get(row.runId);
    if (rec === null || !RUN_NON_TERMINAL.includes(rec.status)) {
      return;
    }
    const parent = await deps.lifecycle.get(row.parentRunId);
    if (parent !== null && parent.status === LIVE_PARENT_STATUS) {
      return;
    }
    const reason = orphanedChildReason(parent);
    await deps.lifecycle.transition(rec.runId, rec.leaseEpoch, {
      from: rec.status,
      to: 'failed',
      interruptId: null,
      waitFireAt: null,
      events: [{ type: 'run.failed', message: reason }],
    });
    if (parent !== null) {
      await reportFailedChild(deps, parent, rec, reason);
    }
    deps.logger?.info(
      { orgId: deps.orgId, runId: rec.runId, parentRunId: row.parentRunId, reason },
      'orphaned child run failed',
    );
  } catch (error) {
    deps.logger?.warn(
      {
        orgId: deps.orgId,
        runId: row.runId,
        parentRunId: row.parentRunId,
        reason: error instanceof Error ? error.message : String(error),
        code: (error as { code?: unknown }).code,
      },
      'orphaned child recovery failed',
    );
  }
}

async function sweepTerminalSnapshots(orgId: string): Promise<void> {
  await orgTransactions().runInTransaction(
    orgId,
    async () => {
      await writeExecutorFor(orgId)
        .deleteFrom('run_snapshots')
        .where('org_id', '=', orgId)
        .where('run_id', 'in', (eb) =>
          eb
            .selectFrom('runs')
            .select('run_id')
            .where('org_id', '=', orgId)
            .where('status', 'in', [...RUN_TERMINAL_STATUSES])
            .where((runEb) =>
              runEb.or([runEb('parent_run_id', 'is', null), runEb('status', '=', 'completed')]),
            ),
        )
        .execute();
    },
    'orphaned snapshots sweep',
  );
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
    if (!RUN_NON_TERMINAL.includes(child.status)) {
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
