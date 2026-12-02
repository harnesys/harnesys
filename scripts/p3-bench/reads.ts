import { RUN_NON_TERMINAL } from '../../packages/harnesys/src/constants.ts';
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_STALE_RUN_GRACE_MS,
} from '../../apps/server/src/app/infra/runtime/sqlite-run-lifecycle.adapter.ts';
import {
  listUndeliveredQueueThreadIds,
  listUndeliveredThreadMessages,
  latestDeliveredThreadMessage,
} from '../../apps/server/src/app/infra/org-sqlite/thread-message-queue.store.ts';
import type { ReadDefinition, ReadLatencyMap, ReadTargets } from './types.ts';

const NON_TERMINAL_PLACEHOLDERS = RUN_NON_TERMINAL.map((_, index) => `$${index + 3}`).join(', ');

export const READ_DEFINITIONS: readonly ReadDefinition[] = [
  {
    name: 'get',
    group: 'lifecycle',
    sql: 'SELECT * FROM runs WHERE org_id = $1 AND run_id = $2',
    params: (targets: ReadTargets, _now: number, orgId: string) => [orgId, targets.getRun],
    real: (context) => context.lifecycle.get(context.targets.getRun),
  },
  {
    name: 'activeByThread',
    group: 'lifecycle',
    sql: `SELECT * FROM runs WHERE org_id = $1 AND thread_id = $2 AND parent_run_id IS NULL AND status IN (${NON_TERMINAL_PLACEHOLDERS}) ORDER BY created_at DESC LIMIT 1`,
    params: (targets: ReadTargets, _now: number, orgId: string) => [
      orgId,
      targets.activeThread,
      ...RUN_NON_TERMINAL,
    ],
    real: (context) => context.lifecycle.activeByThread(context.targets.activeThread),
  },
  {
    name: 'childrenByParent',
    group: 'lifecycle',
    sql: 'SELECT * FROM runs WHERE org_id = $1 AND parent_run_id = $2 ORDER BY created_at ASC',
    params: (targets: ReadTargets, _now: number, orgId: string) => [orgId, targets.parentRun],
    real: (context) => context.lifecycle.childrenByParent(context.targets.parentRun),
  },
  {
    name: 'listClaimable',
    group: 'lifecycle',
    sql: `SELECT * FROM runs WHERE org_id = $1 AND status = 'queued' AND parent_run_id IS NULL AND NOT EXISTS (SELECT 1 FROM event_claims WHERE event_claims.org_id = runs.org_id AND event_claims.run_id = runs.run_id AND event_claims.done_at IS NULL) ORDER BY created_at ASC LIMIT $2`,
    params: (_targets: ReadTargets, _now: number, orgId: string) => [orgId, DEFAULT_LIST_LIMIT],
    real: (context) => context.lifecycle.listClaimable(),
  },
  {
    name: 'listDueTimers',
    group: 'lifecycle',
    sql: `SELECT * FROM runs WHERE org_id = $1 AND status = 'waiting' AND wait_fire_at IS NOT NULL AND wait_fire_at <= $2 ORDER BY wait_fire_at ASC LIMIT $3`,
    params: (_targets: ReadTargets, now: number, orgId: string) => [
      orgId,
      now,
      DEFAULT_LIST_LIMIT,
    ],
    real: (context, now) => context.lifecycle.listDueTimers({ now }),
  },
  {
    name: 'listWaitingAwait',
    group: 'lifecycle',
    sql: `SELECT * FROM runs WHERE org_id = $1 AND status = 'waiting' AND wake_key IS NOT NULL ORDER BY updated_at ASC LIMIT $2`,
    params: (_targets: ReadTargets, _now: number, orgId: string) => [orgId, DEFAULT_LIST_LIMIT],
    real: (context) => context.lifecycle.listWaitingAwait(),
  },
  {
    name: 'listStaleRunning',
    group: 'lifecycle',
    sql: `SELECT * FROM runs WHERE org_id = $1 AND status = 'running' AND parent_run_id IS NULL AND (lease_expires_at IS NULL OR lease_expires_at < $2) AND updated_at < $3 AND NOT EXISTS (SELECT 1 FROM event_claims WHERE event_claims.org_id = runs.org_id AND event_claims.run_id = runs.run_id AND event_claims.done_at IS NULL) ORDER BY updated_at ASC LIMIT $4`,
    params: (_targets: ReadTargets, now: number, orgId: string) => [
      orgId,
      now - DEFAULT_STALE_RUN_GRACE_MS,
      new Date(now - DEFAULT_STALE_RUN_GRACE_MS).toISOString(),
      DEFAULT_LIST_LIMIT,
    ],
    real: (context, now) => context.lifecycle.listStaleRunning({ now }),
  },
  {
    name: 'claimActiveByNode',
    group: 'path',
    sql: 'SELECT * FROM event_claims WHERE org_id = $1 AND node_id = $2 AND done_at IS NULL AND lease_until > $3',
    params: (targets: ReadTargets, now: number, orgId: string) => [
      orgId,
      targets.claimNode,
      new Date(now).toISOString(),
    ],
    real: (context, now) =>
      context.claims.findActiveByNode(
        context.orgId,
        context.targets.claimNode,
        new Date(now).toISOString(),
      ),
  },
  {
    name: 'claimExpired',
    group: 'path',
    sql: 'SELECT * FROM event_claims WHERE org_id = $1 AND done_at IS NULL AND lease_until <= $2',
    params: (_targets: ReadTargets, now: number, orgId: string) => [
      orgId,
      new Date(now).toISOString(),
    ],
    real: (context, now) =>
      context.claims.findExpired(context.orgId, new Date(now).toISOString()),
  },
  {
    name: 'claimByRun',
    group: 'path',
    sql: 'SELECT * FROM event_claims WHERE org_id = $1 AND run_id = $2',
    params: (targets: ReadTargets, _now: number, orgId: string) => [orgId, targets.claimRun],
    real: (context) => context.claims.findByRun(context.orgId, context.targets.claimRun),
  },
  {
    name: 'queueUndelivered',
    group: 'path',
    sql: `SELECT queue.item_id, queue.thread_id, queue.thread_seq, queue.target_agent_id, queue.target_run_id, queue.text, queue.attachments, queue.origin, queue.client_event_id, queue.mode, queue.quote, queue.queued_at, queue.delivered_at, event.metadata AS event_metadata FROM thread_message_queue queue LEFT JOIN run_events event ON event.org_id = queue.org_id AND event.thread_id = queue.thread_id AND event.thread_seq = queue.thread_seq WHERE queue.org_id = $1 AND queue.thread_id = $2 AND queue.delivered_at IS NULL AND queue.target_run_id IS NULL ORDER BY queue.queued_at ASC`,
    params: (targets: ReadTargets, _now: number, orgId: string) => [orgId, targets.queueThread],
    real: (context) =>
      listUndeliveredThreadMessages(context.persistence, context.orgId, context.targets.queueThread),
  },
  {
    name: 'queueLatestDelivered',
    group: 'path',
    sql: `SELECT queue.item_id, queue.thread_id, queue.thread_seq, queue.target_agent_id, queue.target_run_id, queue.text, queue.attachments, queue.origin, queue.client_event_id, queue.mode, queue.quote, queue.queued_at, queue.delivered_at, event.metadata AS event_metadata FROM thread_message_queue queue LEFT JOIN run_events event ON event.org_id = queue.org_id AND event.thread_id = queue.thread_id AND event.thread_seq = queue.thread_seq WHERE queue.org_id = $1 AND queue.thread_id = $2 AND queue.delivered_at IS NOT NULL AND queue.target_agent_id = $3 ORDER BY queue.delivered_at DESC, queue.queued_at DESC LIMIT 1`,
    params: (targets: ReadTargets, _now: number, orgId: string) => [
      orgId,
      targets.queueThread,
      targets.queueAgent,
    ],
    real: (context) =>
      latestDeliveredThreadMessage(
        context.persistence,
        context.orgId,
        context.targets.queueThread,
        context.targets.queueAgent,
      ),
  },
  {
    name: 'queueThreadIds',
    group: 'path',
    sql: 'SELECT DISTINCT thread_id FROM thread_message_queue WHERE org_id = $1 AND delivered_at IS NULL',
    params: (_targets: ReadTargets, _now: number, orgId: string) => [orgId],
    real: (context) => listUndeliveredQueueThreadIds(context.persistence, context.orgId),
  },
];

export const LIFECYCLE_READS = READ_DEFINITIONS.filter((item) => item.group === 'lifecycle');

export const PATH_READS = READ_DEFINITIONS.filter((item) => item.group === 'path');

export function emptyReadLatencyMap(): ReadLatencyMap {
  return {
    get: { realMs: [], rawMs: [] },
    activeByThread: { realMs: [], rawMs: [] },
    childrenByParent: { realMs: [], rawMs: [] },
    listClaimable: { realMs: [], rawMs: [] },
    listDueTimers: { realMs: [], rawMs: [] },
    listWaitingAwait: { realMs: [], rawMs: [] },
    listStaleRunning: { realMs: [], rawMs: [] },
    claimActiveByNode: { realMs: [], rawMs: [] },
    claimExpired: { realMs: [], rawMs: [] },
    claimByRun: { realMs: [], rawMs: [] },
    queueUndelivered: { realMs: [], rawMs: [] },
    queueLatestDelivered: { realMs: [], rawMs: [] },
    queueThreadIds: { realMs: [], rawMs: [] },
  };
}
