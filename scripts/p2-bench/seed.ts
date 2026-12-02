import type { OrgSqliteHandle } from '../../apps/server/src/app/infra/org-sqlite/org-sqlite-session.ts';
import {
  type AgentInsert,
  agentsTable,
  type RunInsert,
  runsTable,
  type ThreadInsert,
  threadsTable,
} from '../../apps/server/src/app/infra/org-sqlite/schema/index.ts';
import {
  CHILD_ROWS,
  DONE_CLAIMS,
  LIST_ROWS,
  OPEN_CLAIMS,
  ORG_ID,
  STALE_UPDATED_AGE_MS,
} from './config.ts';
import type { ReadTargets } from './types.ts';

function agentIdOf(index: number): string {
  return `agent-${index}`;
}

function threadIdOf(index: number): string {
  return `thread-${index}`;
}

export function runIdOf(index: number): string {
  return `run-${index}`;
}

function threadRow(id: string, at: string): ThreadInsert {
  return {
    id,
    orgId: ORG_ID,
    title: id,
    kind: 'chat',
    createdAt: at,
    updatedAt: at,
    lastReadAt: at,
  };
}

export function seedDatabase(handle: OrgSqliteHandle, agents: number, now: number): ReadTargets {
  const iso = new Date(now).toISOString();
  const oldIso = new Date(now - STALE_UPDATED_AGE_MS).toISOString();
  const agentRows: AgentInsert[] = [];
  const threadRows: ThreadInsert[] = [];
  const runRows: RunInsert[] = [];
  const addRun = (run: RunInsert): void => {
    runRows.push({ orgId: ORG_ID, ...run });
  };
  for (let index = 0; index < agents; index += 1) {
    const id = agentIdOf(index);
    const name = `Bench Agent ${index}`;
    agentRows.push({
      id,
      orgId: ORG_ID,
      name,
      role: 'bench',
      instructions: 'bench',
      model: 'p2-bench',
      createdAt: iso,
      updatedAt: iso,
    });
    const threadId = threadIdOf(index);
    threadRows.push(threadRow(threadId, iso));
    addRun({
      runId: runIdOf(index),
      threadId,
      agentId: id,
      agentName: name,
      status: 'running',
      attempt: 1,
      leaseInstanceId: 'bench-reader',
      leaseExpiresAt: now + 600_000,
      leaseEpoch: 1,
      lastSeq: 0,
      createdAt: iso,
      updatedAt: iso,
    });
  }
  threadRows.push(threadRow('bench-parent-thread', oldIso));
  addRun({
    runId: 'bench-parent',
    threadId: 'bench-parent-thread',
    agentName: 'bench',
    status: 'completed',
    attempt: 1,
    leaseEpoch: 1,
    lastSeq: 0,
    createdAt: oldIso,
    updatedAt: oldIso,
  });
  for (let index = 0; index < CHILD_ROWS; index += 1) {
    const createdAt = new Date(now - 30_000 + index).toISOString();
    addRun({
      runId: `bench-child-${index}`,
      threadId: 'bench-parent-thread',
      agentName: 'bench',
      status: 'completed',
      parentRunId: 'bench-parent',
      attempt: 1,
      leaseEpoch: 1,
      lastSeq: 0,
      createdAt,
      updatedAt: createdAt,
    });
  }
  for (let index = 0; index < LIST_ROWS; index += 1) {
    const claimThread = `bench-claim-thread-${index}`;
    threadRows.push(threadRow(claimThread, iso));
    addRun({
      runId: `bench-claim-${index}`,
      threadId: claimThread,
      agentName: 'bench',
      status: 'queued',
      attempt: 1,
      leaseEpoch: 0,
      lastSeq: 0,
      createdAt: iso,
      updatedAt: iso,
    });
    const dueThread = `bench-due-thread-${index}`;
    threadRows.push(threadRow(dueThread, iso));
    addRun({
      runId: `bench-due-${index}`,
      threadId: dueThread,
      agentName: 'bench',
      status: 'waiting',
      waitFireAt: now - 60_000 + index,
      attempt: 1,
      leaseEpoch: 0,
      lastSeq: 0,
      createdAt: iso,
      updatedAt: iso,
    });
    const wakeThread = `bench-wake-thread-${index}`;
    threadRows.push(threadRow(wakeThread, iso));
    addRun({
      runId: `bench-wake-${index}`,
      threadId: wakeThread,
      agentName: 'bench',
      status: 'waiting',
      wakeKey: `wake-${index}`,
      attempt: 1,
      leaseEpoch: 0,
      lastSeq: 0,
      createdAt: iso,
      updatedAt: new Date(now - 60_000 + index).toISOString(),
    });
    const staleThread = `bench-stale-thread-${index}`;
    threadRows.push(threadRow(staleThread, oldIso));
    addRun({
      runId: `bench-stale-${index}`,
      threadId: staleThread,
      agentName: 'bench',
      status: 'running',
      attempt: 1,
      leaseEpoch: 0,
      lastSeq: 0,
      createdAt: oldIso,
      updatedAt: new Date(now - STALE_UPDATED_AGE_MS + index).toISOString(),
    });
  }
  handle.db.insert(agentsTable).values(agentRows).run();
  handle.db.insert(threadsTable).values(threadRows).run();
  handle.db.insert(runsTable).values(runRows).run();
  const insertClaim = handle.sqlite.prepare(
    'INSERT INTO event_claims (run_id, org_id, node_id, lease_until, token, done_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (let index = 0; index < OPEN_CLAIMS + DONE_CLAIMS; index += 1) {
    const doneAt = index < OPEN_CLAIMS ? null : iso;
    insertClaim.run(`bench-stale-${index}`, ORG_ID, 'node-bench', iso, `token-${index}`, doneAt);
  }
  insertClaim.finalize();
  return { getRun: runIdOf(0), activeThread: threadIdOf(0), parentRun: 'bench-parent' };
}
