import type { EventClaimPort } from '../../apps/server/src/app/domain/fleet/event-claim.port.ts';
import type { PersistenceProvider } from '../../apps/server/src/app/infra/persistence/persistence-provider.ts';
import type { OrgTransactionPort } from '../../apps/server/src/app/domain/persistence/org-transaction.port.ts';
import {
  deleteQueuedThreadMessage,
  enqueueThreadMessage,
  getQueuedThreadMessage,
} from '../../apps/server/src/app/infra/org-sqlite/thread-message-queue.store.ts';
import type { ClaimProbeSummary, ProbeSummary, QueueProbeSummary } from './types.ts';
import { ORG_ID } from './config.ts';
import { probeRunIdOf, probeThreadIdOf } from './seed.ts';

interface ProbeInput {
  persistence: PersistenceProvider;
  transactions: OrgTransactionPort;
  claims: EventClaimPort;
  agents: number;
}

interface ClaimProbeResult {
  summary: ClaimProbeSummary;
  failures: number;
}

interface QueueProbeResult {
  plain: { duplicate: boolean; itemIds: string[] }[];
  thread: { duplicate: boolean; threadSeq: number | null }[];
}

function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > 200 ? `${text.slice(0, 200)}...` : text;
}

async function probeClaim(input: ProbeInput, index: number): Promise<ClaimProbeResult> {
  const runId = probeRunIdOf(index);
  const nodeA = `probe-a-${index}`;
  const nodeB = `probe-b-${index}`;
  const leaseUntil = new Date(Date.now() + 60_000).toISOString();
  const grants = await Promise.all([
    input.claims.grant({
      orgId: ORG_ID,
      runId,
      nodeId: nodeA,
      leaseEpoch: 1,
      leaseUntil,
      token: `probe-token-a-${index}`,
    }),
    input.claims.grant({
      orgId: ORG_ID,
      runId,
      nodeId: nodeB,
      leaseEpoch: 1,
      leaseUntil,
      token: `probe-token-b-${index}`,
    }),
  ]);
  const owners = grants.filter((claim) => claim !== null);
  if (owners.length !== 1) {
    return {
      summary: {
        runs: 1,
        owners: owners.length,
        renewWinners: 0,
        renewLosers: 0,
        markDoneWinners: 0,
        failures: 1,
      },
      failures: 1,
    };
  }
  const winnerNode = owners[0]?.nodeId ?? '';
  const loserNode = winnerNode === nodeA ? nodeB : nodeA;
  const [renewWinner, renewLoser] = await Promise.all([
    input.claims.renew({
      orgId: ORG_ID,
      runId,
      nodeId: winnerNode,
      leaseEpoch: 2,
      leaseUntil,
    }),
    input.claims.renew({
      orgId: ORG_ID,
      runId,
      nodeId: loserNode,
      leaseEpoch: 2,
      leaseUntil,
    }),
  ]);
  const markDoneWinner = await input.claims.markDone(
    ORG_ID,
    runId,
    winnerNode,
    new Date().toISOString(),
  );
  const failures =
    (renewWinner ? 0 : 1) + (renewLoser ? 1 : 0) + (markDoneWinner ? 0 : 1);
  return {
    summary: {
      runs: 1,
      owners: 1,
      renewWinners: renewWinner ? 1 : 0,
      renewLosers: renewLoser ? 0 : 1,
      markDoneWinners: markDoneWinner ? 1 : 0,
      failures,
    },
    failures,
  };
}

async function probePlainQueue(input: ProbeInput, index: number): Promise<QueueProbeResult['plain']> {
  const clientEventId = `probe-plain-${index}`;
  const request = {
    threadId: 'bench-queue-thread',
    text: `probe plain ${index}`,
    clientEventId,
  };
  return Promise.all([
    enqueueThreadMessage(input.transactions, input.persistence, ORG_ID, request),
    enqueueThreadMessage(input.transactions, input.persistence, ORG_ID, request),
  ]);
}

async function probeThreadQueue(
  input: ProbeInput,
  index: number,
): Promise<QueueProbeResult['thread']> {
  const clientEventId = `probe-thread-${index}`;
  const request = {
    threadId: probeThreadIdOf(index),
    text: `probe thread ${index}`,
    clientEventId,
    threadScoped: true,
    targetAgentIds: ['probe-agent'],
  };
  return Promise.all([
    enqueueThreadMessage(input.transactions, input.persistence, ORG_ID, request),
    enqueueThreadMessage(input.transactions, input.persistence, ORG_ID, request),
  ]);
}

async function verifyPlainQueue(
  input: ProbeInput,
  results: QueueProbeResult['plain'],
  index: number,
): Promise<number> {
  const inserted = results.filter((result) => !result.duplicate);
  const duplicates = results.filter((result) => result.duplicate);
  const itemId = inserted[0]?.itemIds[0];
  if (inserted.length !== 1 || duplicates.length !== 1 || itemId === undefined) {
    return 1;
  }
  const stored = await getQueuedThreadMessage(
    input.persistence,
    ORG_ID,
    'bench-queue-thread',
    itemId,
  );
  if (stored === null) {
    return 1;
  }
  const removed = await deleteQueuedThreadMessage(
    input.persistence,
    ORG_ID,
    'bench-queue-thread',
    itemId,
  );
  return removed.length === 1 ? 0 : 1;
}

async function verifyThreadQueue(
  input: ProbeInput,
  results: QueueProbeResult['thread'],
  index: number,
): Promise<number> {
  const inserted = results.filter((result) => !result.duplicate);
  const duplicates = results.filter((result) => result.duplicate);
  if (inserted.length !== 1 || duplicates.length !== 1) {
    return 1;
  }
  if (inserted[0]?.threadSeq !== 1 || duplicates[0]?.threadSeq !== 1) {
    return 1;
  }
  const session = await input.persistence.openOrg(ORG_ID);
  const threadId = probeThreadIdOf(index);
  const events = await session.kysely
    .selectFrom('run_events')
    .select('thread_seq')
    .where('org_id', '=', ORG_ID)
    .where('thread_id', '=', threadId)
    .execute();
  const thread = await session.kysely
    .selectFrom('threads')
    .select(['last_thread_seq', 'conversation_count'])
    .where('org_id', '=', ORG_ID)
    .where('id', '=', threadId)
    .executeTakeFirst();
  return events.length === 1 && thread?.last_thread_seq === 1 && thread.conversation_count === 1
    ? 0
    : 1;
}

export async function runProbe(input: ProbeInput): Promise<ProbeSummary> {
  const startedAt = performance.now();
  const errors: string[] = [];
  const claimSummaries: ClaimProbeSummary[] = [];
  for (let index = 0; index < input.agents; index += 1) {
    try {
      claimSummaries.push((await probeClaim(input, index)).summary);
    } catch (error) {
      errors.push(`claim ${index}: ${errorText(error)}`);
    }
  }
  const queueSummary: QueueProbeSummary = {
    plainPairs: 0,
    plainDuplicates: 0,
    plainRows: 0,
    threadPairs: 0,
    threadDuplicates: 0,
    threadEvents: 0,
    threadSeqAdvanced: 0,
    failures: 0,
  };
  for (let index = 0; index < input.agents; index += 1) {
    try {
      const plain = await probePlainQueue(input, index);
      queueSummary.plainPairs += 1;
      const duplicates = plain.filter((result) => result.duplicate).length;
      queueSummary.plainDuplicates += duplicates;
      if (duplicates !== 1) {
        queueSummary.failures += 1;
      }
      const plainFailed = await verifyPlainQueue(input, plain, index);
      if (plainFailed === 0) {
        queueSummary.plainRows += 1;
      } else {
        queueSummary.failures += 1;
      }
    } catch (error) {
      queueSummary.failures += 1;
      errors.push(`plain queue ${index}: ${errorText(error)}`);
    }
    try {
      const thread = await probeThreadQueue(input, index);
      queueSummary.threadPairs += 1;
      const duplicates = thread.filter((result) => result.duplicate).length;
      queueSummary.threadDuplicates += duplicates;
      if (duplicates !== 1) {
        queueSummary.failures += 1;
      }
      const threadFailed = await verifyThreadQueue(input, thread, index);
      if (threadFailed === 0) {
        queueSummary.threadEvents += 1;
        queueSummary.threadSeqAdvanced += 1;
      } else {
        queueSummary.failures += 1;
      }
    } catch (error) {
      queueSummary.failures += 1;
      errors.push(`thread queue ${index}: ${errorText(error)}`);
    }
  }
  const claims: ClaimProbeSummary = {
    runs: claimSummaries.reduce((sum, item) => sum + item.runs, 0),
    owners: claimSummaries.reduce((sum, item) => sum + item.owners, 0),
    renewWinners: claimSummaries.reduce((sum, item) => sum + item.renewWinners, 0),
    renewLosers: claimSummaries.reduce((sum, item) => sum + item.renewLosers, 0),
    markDoneWinners: claimSummaries.reduce((sum, item) => sum + item.markDoneWinners, 0),
    failures: claimSummaries.reduce((sum, item) => sum + item.failures, 0),
  };
  const pass =
    claims.runs === input.agents &&
    claims.owners === input.agents &&
    claims.renewWinners === input.agents &&
    claims.renewLosers === input.agents &&
    claims.markDoneWinners === input.agents &&
    claims.failures === 0 &&
    queueSummary.plainPairs === input.agents &&
    queueSummary.plainDuplicates === input.agents &&
    queueSummary.plainRows === input.agents &&
    queueSummary.threadPairs === input.agents &&
    queueSummary.threadDuplicates === input.agents &&
    queueSummary.threadEvents === input.agents &&
    queueSummary.threadSeqAdvanced === input.agents &&
    queueSummary.failures === 0 &&
    errors.length === 0;
  return {
    durationMs: performance.now() - startedAt,
    claims,
    queue: queueSummary,
    errors,
    pass,
  };
}
