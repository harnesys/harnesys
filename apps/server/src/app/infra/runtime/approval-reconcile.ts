import type { Logger } from '@harnesys/brix';
import type { ApprovalBudget } from '@harnesys/contracts';
import type { RunRecord } from 'harnesys';
import { type Kysely, type Transaction } from 'kysely';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import {
  APPROVAL_PARK_SOURCE_SET,
  type ObservedPark,
  type ObservedParkTool,
  type ParkFileRuntime,
} from '../../domain/approval/park-observer.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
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

export interface ApprovalReconcileDeps {
  provider: PersistenceProvider;
  orgId: string;
  approvals?: ApprovalStorePort;
  approvalEvents?: ApprovalEventsPort;
  logger?: Logger;
  fileRuntime?: (threadId: string) => ParkFileRuntime | undefined;
}

export interface ApprovalReconcile {
  reconcile: () => Promise<void>;
  shouldReap: (record: RunRecord) => Promise<boolean>;
}

export function createApprovalReconcile(deps: ApprovalReconcileDeps): ApprovalReconcile {
  return {
    reconcile: () => reconcileRuns(deps),
    shouldReap: (record) => shouldReapRecord(deps, record),
  };
}

async function reconcileRuns(deps: ApprovalReconcileDeps): Promise<void> {
  const approvals = deps.approvals;
  if (approvals === undefined) {
    return;
  }
  try {
    await restoreMissingApprovals(deps, approvals);
    await discardApprovalsOfTerminalRuns(deps, approvals);
  } catch (error) {
    deps.logger?.warn({ error, orgId: deps.orgId }, 'approval reconcile sweep failed');
  }
}

async function restoreMissingApprovals(
  deps: ApprovalReconcileDeps,
  approvals: ApprovalStorePort,
): Promise<void> {
  const session = await deps.provider.openOrg(deps.orgId);
  const executor = kyselyExecutorFor(deps.orgId, session);
  const parked = await executor
    .selectFrom('runs')
    .select(['run_id', 'thread_id', 'agent_id'])
    .where('org_id', '=', deps.orgId)
    .where('status', '=', 'needs_input')
    .orderBy('updated_at', 'desc')
    .limit(RECONCILE_LIMIT)
    .execute();
  for (const row of parked) {
    const park = await lastParkAskOf(deps.orgId, executor, row.run_id, row.thread_id);
    if (park === null) {
      continue;
    }
    if ((await approvals.getByRunInterrupt(deps.orgId, row.run_id, park.askId)) !== null) {
      continue;
    }
    await requestApprovalForPark({
      orgId: deps.orgId,
      approvals,
      ...(deps.approvalEvents === undefined ? {} : { approvalEvents: deps.approvalEvents }),
      park,
      ...(row.agent_id === null ? {} : { runAgentId: row.agent_id }),
      ...runtimeOf(deps, row.thread_id),
    });
  }
}

async function discardApprovalsOfTerminalRuns(
  deps: ApprovalReconcileDeps,
  approvals: ApprovalStorePort,
): Promise<void> {
  const pending = await approvals.list(deps.orgId, { status: 'pending', limit: RECONCILE_LIMIT });
  if (pending.length === 0) {
    return;
  }
  const runIds = [...new Set(pending.map((approval) => approval.runId))];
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
  for (const runId of terminal) {
    for (const approval of await approvals.markRunCancelled(deps.orgId, runId)) {
      deps.approvalEvents?.emit(deps.orgId, { type: 'cancelled', approval });
    }
  }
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
