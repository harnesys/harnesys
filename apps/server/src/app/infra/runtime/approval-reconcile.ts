import type { Logger } from '@harnesys/brix';
import type { ApprovalBudget } from '@harnesys/contracts';
import type { RunRecord } from 'harnesys';
import { type Kysely, type Transaction } from 'kysely';
import type { ApprovalRequester } from '../../application/approvals/approval-request.service.ts';
import {
  APPROVAL_DECISION_TTL_MS,
  type ApprovalListCursor,
  approvalExpiredNote,
  isRunScopedApprovalKind,
} from '../../domain/approval/approval.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import {
  APPROVAL_PARK_SOURCE_SET,
  type ObservedPark,
  type ObservedParkTool,
  type ParkFileRuntime,
} from '../../domain/approval/park-observer.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { requestApprovalForPark } from './request-approval-for-park.ts';

const RECONCILE_LIMIT = 50;
const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  'completed',
  'failed',
  'cancelled',
  'dead_lettered',
]);

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface ParkCursor {
  updatedAt: string;
  runId: string;
}

interface ReconcileCursors {
  parks?: ParkCursor;
  pending?: ApprovalListCursor;
}

export interface ApprovalReconcileDeps {
  provider: PersistenceProvider;
  orgId: string;
  approvals?: ApprovalStorePort;
  approvalRequests?: ApprovalRequester;
  approvalEvents?: ApprovalEventsPort;
  logger?: Logger;
  fileRuntime?: (threadId: string) => ParkFileRuntime | undefined;
}

export interface ApprovalReconcile {
  reconcile: () => Promise<void>;
  shouldReap: (record: RunRecord) => Promise<boolean>;
}

export function createApprovalReconcile(deps: ApprovalReconcileDeps): ApprovalReconcile {
  let cursors: ReconcileCursors = {};
  return {
    reconcile: async () => {
      cursors = await reconcileRuns(deps, cursors);
    },
    shouldReap: (record) => shouldReapRecord(deps, record),
  };
}

async function reconcileRuns(
  deps: ApprovalReconcileDeps,
  cursors: ReconcileCursors,
): Promise<ReconcileCursors> {
  const approvals = deps.approvals;
  if (approvals === undefined) {
    return cursors;
  }
  try {
    const parks = await restoreMissingApprovals(deps, cursors.parks);
    const pending = await discardApprovalsOfTerminalRuns(deps, approvals, cursors.pending);
    await expireOverdueApprovals(deps, approvals);
    return {
      ...(parks === undefined ? {} : { parks }),
      ...(pending === undefined ? {} : { pending }),
    };
  } catch (error) {
    deps.logger?.warn({ error, orgId: deps.orgId }, 'approval reconcile sweep failed');
    return cursors;
  }
}

async function restoreMissingApprovals(
  deps: ApprovalReconcileDeps,
  cursor: ParkCursor | undefined,
): Promise<ParkCursor | undefined> {
  const requests = deps.approvalRequests;
  if (requests === undefined) {
    return cursor;
  }
  const session = await deps.provider.openOrg(deps.orgId);
  const executor = kyselyExecutorFor(deps.orgId, session);
  let query = executor
    .selectFrom('runs')
    .select(['run_id', 'thread_id', 'agent_id', 'updated_at'])
    .where('org_id', '=', deps.orgId)
    .where('status', '=', 'needs_input');
  if (cursor !== undefined) {
    query = query.where((eb) =>
      eb.or([
        eb('updated_at', '<', cursor.updatedAt),
        eb.and([eb('updated_at', '=', cursor.updatedAt), eb('run_id', '<', cursor.runId)]),
      ]),
    );
  }
  const parked = await query
    .orderBy('updated_at', 'desc')
    .orderBy('run_id', 'desc')
    .limit(RECONCILE_LIMIT)
    .execute();
  for (const row of parked) {
    if (row.agent_id === null) {
      continue;
    }
    const park = await lastParkAskOf(deps.orgId, executor, row.run_id, row.thread_id);
    if (park === null) {
      continue;
    }
    await requestApprovalForPark({
      orgId: deps.orgId,
      provider: deps.provider,
      requests,
      park,
      runAgentId: row.agent_id,
      ...runtimeOf(deps, row.thread_id),
      ...(deps.logger === undefined ? {} : { logger: deps.logger }),
    });
  }
  const last = parked.at(-1);
  return parked.length < RECONCILE_LIMIT || last === undefined
    ? undefined
    : { updatedAt: last.updated_at, runId: last.run_id };
}

async function expireOverdueApprovals(
  deps: ApprovalReconcileDeps,
  approvals: ApprovalStorePort,
): Promise<void> {
  const cutoff = new Date(Date.now() - APPROVAL_DECISION_TTL_MS).toISOString();
  const overdue = await approvals.list(deps.orgId, {
    status: 'pending',
    createdBefore: cutoff,
    limit: RECONCILE_LIMIT,
  });
  if (overdue.length === 0) {
    return;
  }
  const runIds = [...new Set(overdue.map((approval) => approval.runId))];
  const session = await deps.provider.openOrg(deps.orgId);
  const rows = await kyselyExecutorFor(deps.orgId, session)
    .selectFrom('runs')
    .select(['run_id', 'status'])
    .where('org_id', '=', deps.orgId)
    .where('run_id', 'in', runIds)
    .execute();
  const terminal = new Set(
    rows.filter((row) => TERMINAL_RUN_STATUSES.has(row.status)).map((row) => row.run_id),
  );
  for (const approval of overdue) {
    if (!isRunScopedApprovalKind(approval.kind) || terminal.has(approval.runId)) {
      continue;
    }
    const result = await approvals.decide(deps.orgId, {
      approvalId: approval.id,
      decision: 'deny',
      surface: 'system',
      decidedByActorId: null,
      note: approvalExpiredNote(),
      resume: { decision: 'deny' },
    });
    if (!result.winner) {
      continue;
    }
    const decided = await approvals.get(deps.orgId, approval.id);
    if (decided === null) {
      continue;
    }
    deps.logger?.info(
      { orgId: deps.orgId, runId: approval.runId, approvalId: approval.id },
      'approval reconcile sweep: pending approval expired and was denied',
    );
    deps.approvalEvents?.emit(deps.orgId, { type: 'decided', approval: decided });
  }
}

async function discardApprovalsOfTerminalRuns(
  deps: ApprovalReconcileDeps,
  approvals: ApprovalStorePort,
  cursor: ApprovalListCursor | undefined,
): Promise<ApprovalListCursor | undefined> {
  const pending = await approvals.list(deps.orgId, {
    status: 'pending',
    limit: RECONCILE_LIMIT,
    ...(cursor === undefined ? {} : { before: cursor }),
  });
  if (pending.length === 0) {
    return undefined;
  }
  const runIds = [...new Set(pending.map((approval) => approval.runId))];
  const session = await deps.provider.openOrg(deps.orgId);
  const rows = await kyselyExecutorFor(deps.orgId, session)
    .selectFrom('runs')
    .leftJoin('threads', 'threads.id', 'runs.thread_id')
    .select(['runs.run_id as run_id', 'runs.status as status', 'threads.kind as thread_kind'])
    .where('runs.org_id', '=', deps.orgId)
    .where('runs.run_id', 'in', runIds)
    .execute();
  const terminal = new Set(
    rows
      .filter((row) => TERMINAL_RUN_STATUSES.has(row.status) || row.thread_kind === 'workflow')
      .map((row) => row.run_id),
  );
  for (const runId of terminal) {
    for (const approval of await approvals.markRunCancelled(deps.orgId, runId)) {
      deps.approvalEvents?.emit(deps.orgId, { type: 'cancelled', approval });
    }
  }
  const last = pending.at(-1);
  return pending.length < RECONCILE_LIMIT || last === undefined
    ? undefined
    : { createdAt: last.createdAt, id: last.id };
}

async function shouldReapRecord(deps: ApprovalReconcileDeps, record: RunRecord): Promise<boolean> {
  const approvals = deps.approvals;
  if (approvals === undefined) {
    return true;
  }
  try {
    const session = await deps.provider.openOrg(deps.orgId);
    const park = await lastParkAskOf(
      deps.orgId,
      kyselyExecutorFor(deps.orgId, session),
      record.runId,
      record.threadId,
    );
    if (park === null) {
      return true;
    }
    return (await approvals.getByRunInterrupt(deps.orgId, record.runId, park.askId)) === null;
  } catch (error) {
    deps.logger?.warn({ error, orgId: deps.orgId, runId: record.runId }, 'reap guard failed');
    return true;
  }
}

interface AskEventMeta {
  askId?: unknown;
  source?: unknown;
  prompt?: unknown;
  budget?: unknown;
  tool?: unknown;
}

async function lastParkAskOf(
  orgId: string,
  executor: OrgExecutor,
  runId: string,
  threadId: string,
): Promise<ObservedPark | null> {
  const row = await executor
    .selectFrom('run_events')
    .select(['type', 'metadata'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (row === undefined || row.type !== 'ask' || row.metadata === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.metadata);
  } catch {
    return null;
  }
  const meta = (parsed ?? {}) as AskEventMeta;
  if (typeof meta.askId !== 'string' || typeof meta.source !== 'string') {
    return null;
  }
  if (!APPROVAL_PARK_SOURCE_SET.has(meta.source)) {
    return null;
  }
  return {
    runId,
    threadId,
    askId: meta.askId,
    source: meta.source,
    ...(typeof meta.prompt === 'string' ? { prompt: meta.prompt } : {}),
    ...(isRecord(meta.budget) ? { budget: meta.budget as ApprovalBudget } : {}),
    ...(isRecord(meta.tool) ? { tool: meta.tool as ObservedParkTool } : {}),
  };
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function runtimeOf(
  deps: ApprovalReconcileDeps,
  threadId: string,
): { fileRuntime: ParkFileRuntime } | undefined {
  const runtime = deps.fileRuntime?.(threadId);
  return runtime === undefined ? undefined : { fileRuntime: runtime };
}
