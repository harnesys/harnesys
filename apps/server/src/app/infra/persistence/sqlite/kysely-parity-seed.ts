import { DEFAULT_STALE_RUN_GRACE_MS } from '../../runtime/sqlite-run-lifecycle.adapter.ts';
import { type Fixture, insertRunSeed, NOW, TIMESTAMP } from './kysely-parity.fixture.ts';

const T = TIMESTAMP;
const S = Date.parse(NOW) + 3_600_000;
const G = DEFAULT_STALE_RUN_GRACE_MS;

const at = (seconds: number): string => new Date(Date.parse(NOW) + seconds * 1000).toISOString();

export function seedLifecycleRows(fixture: Fixture): void {
  const row = (runId: string, threadId: string, status: string, fields = {}): void =>
    insertRunSeed(fixture, { runId, threadId, status, ...fields });

  row('r-parent', 't-parent', 'completed', { createdAt: at(0) });
  row('r-read', 't-read', 'running', {
    agentId: 'agent-1',
    interruptId: 'int-1',
    waitFireAt: T + 5,
    wakeKey: 'wake-read',
    leaseInstanceId: 'lease-1',
    leaseExpiresAt: T + 9,
    leaseEpoch: 2,
    lastSeq: 3,
    attempt: 4,
    startedByUserId: 'user-1',
    via: 'agent',
    onNodeId: 'node-1',
    environment: '{"k":1}',
    purpose: 'compact',
    createdAt: at(7),
    updatedAt: at(8),
  });
  row('r-read-done', 't-read', 'completed', { createdAt: at(9) });
  row('r-child-late', 't-read', 'completed', { parentRunId: 'r-read', createdAt: at(4) });
  row('r-child-early', 't-read', 'completed', { parentRunId: 'r-read', createdAt: at(2) });
  row('r-cl1', 't-cl1', 'queued', { createdAt: at(2) });
  row('r-cl2', 't-cl2', 'queued', { createdAt: at(3) });
  row('r-cl3', 't-cl3', 'queued', { createdAt: at(4) });
  row('r-cl-child', 't-cl3', 'queued', { parentRunId: 'r-parent', createdAt: at(1) });
  row('r-cl-child-retry', 't-cl4', 'queued', {
    parentRunId: 'r-parent',
    attempt: 2,
    createdAt: at(2.5),
  });
  row('r-cl-claimed', 't-cl5', 'queued', { createdAt: at(5), claim: null });
  row('r-cl-done', 't-cl6', 'queued', { createdAt: at(6), claim: at(7) });
  row('r-wait-1', 't-w1', 'waiting', { waitFireAt: T + 2000, wakeKey: 'k1', updatedAt: at(2) });
  row('r-wait-2', 't-w2', 'waiting', { waitFireAt: T + 1000, wakeKey: 'k2', updatedAt: at(1) });
  row('r-wait-3', 't-w3', 'waiting', { wakeKey: 'k3', updatedAt: at(3) });
  row('r-wait-4', 't-w4', 'waiting', { waitFireAt: T + 500, updatedAt: at(4) });
  row('r-wait-future', 't-w5', 'waiting', { waitFireAt: T + 20_000, updatedAt: at(5) });
  row('r-stale-null', 't-s1', 'running', { updatedAt: at(1) });
  row('r-stale-exp', 't-s2', 'running', { leaseExpiresAt: S - 100_000, updatedAt: at(2) });
  row('r-stale-live', 't-s3', 'running', { leaseExpiresAt: S + 100_000, updatedAt: at(1) });
  row('r-stale-recent', 't-s4', 'running', { updatedAt: new Date(S - 1000).toISOString() });
  row('r-stale-child', 't-s4', 'running', { parentRunId: 'r-parent', updatedAt: at(1) });
  row('r-lease-edge', 't-s9', 'running', { leaseExpiresAt: S - G, updatedAt: at(1) });
  row('r-updated-edge', 't-s10', 'running', { updatedAt: new Date(S - G).toISOString() });
  row('r-stale-claimed', 't-s6', 'running', { updatedAt: at(1), claim: null });
  row('r-stale-done', 't-s7', 'running', { updatedAt: at(3), claim: at(2) });
  row('r-claim-k', 't-ck', 'queued', { leaseEpoch: 4, createdAt: at(7), updatedAt: at(20) });
  row('r-claim-d', 't-cd', 'queued', { leaseEpoch: 4, createdAt: at(8), updatedAt: at(21) });
  row('r-taken', 't-ct', 'running', { leaseEpoch: 1, updatedAt: at(22) });
  row('r-renew-k', 't-rk', 'running', { leaseInstanceId: 'i1', leaseExpiresAt: S + 100_000 });
  row('r-renew-d', 't-rd', 'running', { leaseInstanceId: 'i1', leaseExpiresAt: S + 100_000 });
}
