import { RUN_NON_TERMINAL } from '../../packages/harnesys/src/constants.ts';
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_STALE_RUN_GRACE_MS,
} from '../../apps/server/src/app/infra/runtime/sqlite-run-lifecycle.adapter.ts';
import type { ReadDefinition, ReadLatencyMap } from './types.ts';

const RUN_NON_TERMINAL_PLACEHOLDERS = RUN_NON_TERMINAL.map(() => '?').join(', ');

export const READ_DEFINITIONS: readonly ReadDefinition[] = [
  {
    name: 'get',
    sql: 'SELECT * FROM runs WHERE run_id = ?',
    params: (targets) => [targets.getRun],
    kysely: (store, targets) => store.get(targets.getRun),
  },
  {
    name: 'activeByThread',
    sql: `SELECT * FROM runs WHERE thread_id = ? AND parent_run_id IS NULL AND status IN (${RUN_NON_TERMINAL_PLACEHOLDERS}) ORDER BY created_at DESC LIMIT 1`,
    params: (targets) => [targets.activeThread, ...RUN_NON_TERMINAL],
    kysely: (store, targets) => store.activeByThread(targets.activeThread),
  },
  {
    name: 'childrenByParent',
    sql: 'SELECT * FROM runs WHERE parent_run_id = ? ORDER BY created_at ASC',
    params: (targets) => [targets.parentRun],
    kysely: (store, targets) => store.childrenByParent(targets.parentRun),
  },
  {
    name: 'listClaimable',
    sql: `SELECT * FROM runs WHERE status = 'queued' AND parent_run_id IS NULL AND NOT EXISTS (SELECT 1 FROM event_claims WHERE event_claims.run_id = runs.run_id AND event_claims.done_at IS NULL) ORDER BY created_at ASC LIMIT ?`,
    params: () => [DEFAULT_LIST_LIMIT],
    kysely: (store) => store.listClaimable(),
  },
  {
    name: 'listDueTimers',
    sql: `SELECT * FROM runs WHERE status = 'waiting' AND wait_fire_at IS NOT NULL AND wait_fire_at <= ? ORDER BY wait_fire_at ASC LIMIT ?`,
    params: (_targets, now) => [now, DEFAULT_LIST_LIMIT],
    kysely: (store, _targets, now) => store.listDueTimers({ now }),
  },
  {
    name: 'listWaitingAwait',
    sql: `SELECT * FROM runs WHERE status = 'waiting' AND wake_key IS NOT NULL ORDER BY updated_at ASC LIMIT ?`,
    params: () => [DEFAULT_LIST_LIMIT],
    kysely: (store) => store.listWaitingAwait(),
  },
  {
    name: 'listStaleRunning',
    sql: `SELECT * FROM runs WHERE status = 'running' AND parent_run_id IS NULL AND (lease_expires_at IS NULL OR lease_expires_at < ?) AND updated_at < ? AND NOT EXISTS (SELECT 1 FROM event_claims WHERE event_claims.run_id = runs.run_id AND event_claims.done_at IS NULL) ORDER BY updated_at ASC LIMIT ?`,
    params: (_targets, now) => [
      now - DEFAULT_STALE_RUN_GRACE_MS,
      new Date(now - DEFAULT_STALE_RUN_GRACE_MS).toISOString(),
      DEFAULT_LIST_LIMIT,
    ],
    kysely: (store, _targets, now) => store.listStaleRunning({ now }),
  },
];

export function emptyReadLatencyMap(): ReadLatencyMap {
  return {
    get: { kyselyMs: [], rawMs: [] },
    activeByThread: { kyselyMs: [], rawMs: [] },
    childrenByParent: { kyselyMs: [], rawMs: [] },
    listClaimable: { kyselyMs: [], rawMs: [] },
    listDueTimers: { kyselyMs: [], rawMs: [] },
    listWaitingAwait: { kyselyMs: [], rawMs: [] },
    listStaleRunning: { kyselyMs: [], rawMs: [] },
  };
}
