import type {
  ActorsTable,
  AgentsTable,
  ThreadMembersTable,
  ThreadMessageQueueTable,
  ThreadReadStatesTable,
  ThreadsTable,
} from '../../apps/server/src/app/infra/persistence/schema/org-db.ts';
import type { OrgSession } from '../../apps/server/src/app/infra/persistence/persistence-provider.ts';
import {
  CHILD_ROWS,
  DONE_CLAIMS,
  LIST_ROWS,
  OPEN_CLAIMS,
  ORG_ID,
  STALE_UPDATED_AGE_MS,
} from './config.ts';
import type { ReadTargets } from './types.ts';

type ThreadInsert = Omit<
  ThreadsTable,
  | 'kind'
  | 'visibility'
  | 'dm_key'
  | 'policy'
  | 'last_thread_seq'
  | 'conversation_count'
  | 'inherited_event_count'
  | 'metadata'
>;
type AgentInsert = Omit<AgentsTable, 'config' | 'level' | 'placement' | 'status'>;
type ThreadMemberInsert = Omit<ThreadMembersTable, 'role'>;
type RunInsert = {
  run_id: string;
  org_id: string;
  thread_id: string;
  agent_id: string | null;
  agent_name: string;
  status: string;
  interrupt_id: string | null;
  wait_fire_at: number | null;
  wake_key: string | null;
  parent_run_id: string | null;
  lease_instance_id: string | null;
  lease_expires_at: number | null;
  lease_epoch: number;
  started_by_user_id: string | null;
  on_node_id: string | null;
  environment: string | null;
  purpose: string | null;
  created_at: string;
  updated_at: string;
};
type ClaimInsert = {
  run_id: string;
  org_id: string;
  node_id: string;
  lease_epoch: number;
  lease_until: string;
  token: string;
  done_at: string | null;
};

export function threadIdOf(index: number): string {
  return `thread-${index}`;
}

export function runIdOf(index: number): string {
  return `run-${index}`;
}

export function probeRunIdOf(index: number): string {
  return `bench-probe-${index}`;
}

export function probeThreadIdOf(index: number): string {
  return `bench-probe-thread-${index}`;
}

function threadRow(id: string, at: string): ThreadInsert {
  return {
    id,
    org_id: ORG_ID,
    title: id,
    auto_reply_agent_id: null,
    parent_thread_id: null,
    fork_at: null,
    issue_id: null,
    run_profile_id: null,
    run_directory: null,
    workspace_ref: null,
    created_at: at,
    updated_at: at,
  };
}

interface RunSeed {
  runId: string;
  threadId: string;
  agentId: string | null;
  agentName: string;
  status: string;
  parentRunId?: string | null;
  waitFireAt?: number | null;
  wakeKey?: string | null;
  leaseInstanceId?: string | null;
  leaseExpiresAt?: number | null;
  leaseEpoch?: number;
  createdAt: string;
  updatedAt: string;
}

function runRow(seed: RunSeed): RunInsert {
  return {
    run_id: seed.runId,
    org_id: ORG_ID,
    thread_id: seed.threadId,
    agent_id: seed.agentId,
    agent_name: seed.agentName,
    status: seed.status,
    interrupt_id: null,
    wait_fire_at: seed.waitFireAt ?? null,
    wake_key: seed.wakeKey ?? null,
    parent_run_id: seed.parentRunId ?? null,
    lease_instance_id: seed.leaseInstanceId ?? null,
    lease_expires_at: seed.leaseExpiresAt ?? null,
    lease_epoch: seed.leaseEpoch ?? 0,
    started_by_user_id: null,
    on_node_id: null,
    environment: null,
    purpose: null,
    created_at: seed.createdAt,
    updated_at: seed.updatedAt,
  };
}

function claimRow(
  runId: string,
  nodeId: string,
  leaseUntil: string,
  token: string,
  doneAt: string | null,
): ClaimInsert {
  return {
    run_id: runId,
    org_id: ORG_ID,
    node_id: nodeId,
    lease_epoch: 1,
    lease_until: leaseUntil,
    token,
    done_at: doneAt,
  };
}

function queueRow(
  index: number,
  at: string,
  deliveredAt: string | null,
): ThreadMessageQueueTable {
  return {
    item_id: `bench-queue-${index}`,
    org_id: ORG_ID,
    thread_id: 'bench-queue-thread',
    thread_seq: null,
    target_agent_id: 'bench',
    text: `queued ${index}`,
    attachments: null,
    origin: 'bench',
    client_event_id: `bench-queue-${index}`,
    mode: null,
    quote: null,
    mentioned_actor_ids: null,
    target_run_id: null,
    queued_at: at,
    delivered_at: deliveredAt,
  };
}

export async function seedDatabase(
  session: OrgSession,
  agents: number,
  now: number,
): Promise<ReadTargets> {
  const db = session.kysely;
  const iso = new Date(now).toISOString();
  const oldIso = new Date(now - STALE_UPDATED_AGE_MS).toISOString();
  const activeLeaseUntil = new Date(now + 600_000).toISOString();
  const expiredLeaseUntil = new Date(now - 60_000).toISOString();
  const agentRows: AgentInsert[] = [];
  const actorRows: ActorsTable[] = [];
  const threadRows: ThreadInsert[] = [];
  const runRows: RunInsert[] = [];
  const threadMemberRows: ThreadMemberInsert[] = [];
  const threadReadStateRows: ThreadReadStatesTable[] = [];
  const benchUserActorId = 'actor-bench-user';
  actorRows.push({
    org_id: ORG_ID,
    id: benchUserActorId,
    kind: 'user',
    ref_id: 'bench-user',
    display_name: 'Bench User',
    handle: 'bench-user',
    avatar: null,
    color: null,
    status: 'active',
    listed: 1,
    created_at: iso,
    updated_at: iso,
  });

  for (let index = 0; index < agents; index += 1) {
    const agentId = `agent-${index}`;
    const threadId = threadIdOf(index);
    agentRows.push({
      org_id: ORG_ID,
      id: agentId,
      name: `Bench Agent ${index}`,
      role: 'coder',
      instructions: 'Benchmark agent',
      model: 'bench-model',
      budget_usd_daily: null,
      parent_id: null,
      owner_actor_id: null,
      execution_profile_id: null,
      created_at: iso,
      updated_at: iso,
    });
    threadRows.push(threadRow(threadId, iso));
    runRows.push(
      runRow({
        runId: runIdOf(index),
        threadId,
        agentId,
        agentName: `Bench Agent ${index}`,
        status: 'running',
        leaseInstanceId: 'bench-reader',
        leaseExpiresAt: now + 600_000,
        leaseEpoch: 1,
        createdAt: iso,
        updatedAt: iso,
      }),
    );
    actorRows.push({
      org_id: ORG_ID,
      id: `actor-${agentId}`,
      kind: 'agent',
      ref_id: agentId,
      display_name: `Bench Agent ${index}`,
      handle: `bench-agent-${index}`,
      avatar: null,
      color: null,
      status: 'active',
      listed: 1,
      created_at: iso,
      updated_at: iso,
    });
    threadMemberRows.push({
      org_id: ORG_ID,
      thread_id: threadId,
      actor_id: `actor-${agentId}`,
      joined_at: iso,
    });
    threadRows.push(threadRow(probeThreadIdOf(index), iso));
    runRows.push(
      runRow({
        runId: probeRunIdOf(index),
        threadId: probeThreadIdOf(index),
        agentId: null,
        agentName: 'Bench Probe',
        status: 'queued',
        createdAt: iso,
        updatedAt: iso,
      }),
    );
  }

  threadRows.push(threadRow('bench-parent-thread', oldIso));
  runRows.push(
    runRow({
      runId: 'bench-parent',
      threadId: 'bench-parent-thread',
      agentId: null,
      agentName: 'bench',
      status: 'completed',
      leaseEpoch: 1,
      createdAt: oldIso,
      updatedAt: oldIso,
    }),
  );
  for (let index = 0; index < CHILD_ROWS; index += 1) {
    const createdAt = new Date(now - 30_000 + index).toISOString();
    runRows.push(
      runRow({
        runId: `bench-child-${index}`,
        threadId: 'bench-parent-thread',
        agentId: null,
        agentName: 'bench',
        status: 'completed',
        parentRunId: 'bench-parent',
        leaseEpoch: 1,
        createdAt,
        updatedAt: createdAt,
      }),
    );
  }

  const claimRows: ClaimInsert[] = [];
  for (let index = 0; index < LIST_ROWS; index += 1) {
    const claimThread = `bench-claim-thread-${index}`;
    threadRows.push(threadRow(claimThread, iso));
    runRows.push(
      runRow({
        runId: `bench-claim-${index}`,
        threadId: claimThread,
        agentId: null,
        agentName: 'bench',
        status: 'queued',
        createdAt: iso,
        updatedAt: iso,
      }),
    );
    const dueThread = `bench-due-thread-${index}`;
    threadRows.push(threadRow(dueThread, iso));
    runRows.push(
      runRow({
        runId: `bench-due-${index}`,
        threadId: dueThread,
        agentId: null,
        agentName: 'bench',
        status: 'waiting',
        waitFireAt: now - 60_000 + index,
        createdAt: iso,
        updatedAt: iso,
      }),
    );
    const wakeThread = `bench-wake-thread-${index}`;
    threadRows.push(threadRow(wakeThread, iso));
    runRows.push(
      runRow({
        runId: `bench-wake-${index}`,
        threadId: wakeThread,
        agentId: null,
        agentName: 'bench',
        status: 'waiting',
        wakeKey: `wake-${index}`,
        createdAt: iso,
        updatedAt: new Date(now - 60_000 + index).toISOString(),
      }),
    );
    const staleThread = `bench-stale-thread-${index}`;
    threadRows.push(threadRow(staleThread, oldIso));
    runRows.push(
      runRow({
        runId: `bench-stale-${index}`,
        threadId: staleThread,
        agentId: null,
        agentName: 'bench',
        status: 'running',
        createdAt: oldIso,
        updatedAt: new Date(now - STALE_UPDATED_AGE_MS + index).toISOString(),
      }),
    );
  }

  for (let index = 0; index < OPEN_CLAIMS + DONE_CLAIMS; index += 1) {
    const doneAt = index < OPEN_CLAIMS ? null : iso;
    claimRows.push(
      claimRow(
        `bench-stale-${index}`,
        'node-bench',
        doneAt === null ? activeLeaseUntil : iso,
        `token-${index}`,
        doneAt,
      ),
    );
  }

  for (let index = 0; index < 5; index += 1) {
    claimRows.push(
      claimRow(
        `bench-stale-${OPEN_CLAIMS + DONE_CLAIMS + index}`,
        'node-expired',
        expiredLeaseUntil,
        `expired-${index}`,
        null,
      ),
    );
  }

  threadRows.push(threadRow('bench-queue-thread', iso));
  const queueRows: ThreadMessageQueueTable[] = [];
  for (let index = 0; index < 10; index += 1) {
    queueRows.push(queueRow(index, iso, null));
  }
  queueRows.push(queueRow(999, oldIso, iso));

  for (const thread of threadRows) {
    threadMemberRows.push({
      org_id: ORG_ID,
      thread_id: thread.id,
      actor_id: benchUserActorId,
      joined_at: iso,
    });
    threadReadStateRows.push({
      org_id: ORG_ID,
      thread_id: thread.id,
      actor_id: benchUserActorId,
      last_seen_at: iso,
      muted_at: null,
    });
  }

  await db
    .insertInto('agents')
    .values(agentRows)
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await db
    .insertInto('actors')
    .values(actorRows)
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await db
    .insertInto('threads')
    .values(threadRows)
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await db
    .insertInto('runs')
    .values(runRows)
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await db
    .insertInto('thread_members')
    .values(threadMemberRows)
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await db
    .insertInto('thread_read_states')
    .values(threadReadStateRows)
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await db
    .insertInto('event_claims')
    .values(claimRows)
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  await db
    .insertInto('thread_message_queue')
    .values(queueRows)
    .onConflict((conflict) => conflict.doNothing())
    .execute();

  return {
    getRun: runIdOf(0),
    activeThread: threadIdOf(0),
    parentRun: 'bench-parent',
    queueThread: 'bench-queue-thread',
    queueAgent: 'bench',
    claimNode: 'node-bench',
    claimRun: 'bench-stale-0',
  };
}
