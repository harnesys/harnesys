import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Kysely, Transaction } from 'kysely';
import { currentTransactionScope } from '../../../domain/persistence/transaction-context.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { transactionExecutorOf } from '../transaction/active-org-transaction.ts';
import {
  cleanupOrgs,
  DATABASE_URL,
  PostgresRuntimeNode,
  RUN_POSTGRES,
  uniqueId,
} from './postgres-run-path.fixture.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

interface Gate {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

function gate(): Gate {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

type Executor = Kysely<OrgDB> | Transaction<OrgDB>;

async function insertThreadRow(executor: Executor, orgId: string, threadId: string): Promise<void> {
  const now = new Date().toISOString();
  await executor
    .insertInto('threads')
    .values({
      id: threadId,
      org_id: orgId,
      title: threadId,
      created_at: now,
      updated_at: now,
      last_read_at: now,
    })
    .execute();
}

describePostgres('Postgres org transaction concurrency', () => {
  const orgIds: string[] = [];
  let nodeA: PostgresRuntimeNode;
  let nodeB: PostgresRuntimeNode;

  function orgId(label: string): string {
    const id = uniqueId(label);
    orgIds.push(id);
    return id;
  }

  beforeAll(() => {
    nodeA = new PostgresRuntimeNode(DATABASE_URL);
    nodeB = new PostgresRuntimeNode(DATABASE_URL);
  });

  afterAll(async () => {
    const session = await nodeA.provider.openOrg('cleanup');
    await cleanupOrgs(session, orgIds);
    await Promise.all([nodeA.close(), nodeB.close()]);
  });

  test('concurrent same-org transactions write independently and notify after their commits', async () => {
    const org = orgId('tx-same-org-write');
    const threadA = uniqueId('thread-a');
    const threadB = uniqueId('thread-b');
    const firstEntered = gate();
    const secondEntered = gate();
    const firstNotified = gate();
    const secondNotified = gate();
    const order: string[] = [];
    const scopes: string[] = [];

    const write = (
      label: string,
      threadId: string,
      entered: Gate,
      otherEntered: Gate,
      notified: Gate,
    ) =>
      nodeA.transactions.runInTransaction(org, async () => {
        const scope = currentTransactionScope();
        if (scope === undefined) {
          throw new Error(`${label} transaction has no scope`);
        }
        scopes.push(scope.scopeId);
        const executor = transactionExecutorOf(org);
        if (executor === undefined) {
          throw new Error(`${label} transaction has no executor`);
        }
        await insertThreadRow(executor, org, threadId);
        order.push(`${label}-body`);
        entered.resolve();
        await otherEntered.promise;
        nodeA.transactions.afterCommit(org, async () => {
          try {
            const stored = await nodeB.threads.findById(org, threadId);
            order.push(`${label}-after:${stored === undefined ? 'missing' : 'stored'}`);
          } finally {
            notified.resolve();
          }
        });
      });

    const results = await Promise.allSettled([
      write('first', threadA, firstEntered, secondEntered, firstNotified),
      write('second', threadB, secondEntered, firstEntered, secondNotified),
    ]);
    await Promise.all([firstNotified.promise, secondNotified.promise]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(new Set(scopes).size).toBe(2);
    expect(order.indexOf('first-body')).toBeLessThan(order.indexOf('first-after:stored'));
    expect(order.indexOf('second-body')).toBeLessThan(order.indexOf('second-after:stored'));
    expect(await nodeA.threads.findById(org, threadA)).not.toBeUndefined();
    expect(await nodeA.threads.findById(org, threadB)).not.toBeUndefined();
  });
});
