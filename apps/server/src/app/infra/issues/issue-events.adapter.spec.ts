import { describe, expect, test } from 'bun:test';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  createTransactionScope,
  runInTransactionScope,
} from '../../domain/persistence/transaction-context.ts';
import { IssueEventsAdapter } from './issue-events.adapter.ts';

const ORG = 'org-1';

class DeferredTransactions extends OrgTransactionPort {
  private pending: Array<() => void | Promise<void>> = [];

  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    this.pending.push(work);
  }

  flush(): void {
    for (const work of this.pending.splice(0)) {
      void work();
    }
  }
}

function eventOf(): IssueDomainEvent {
  return { type: 'issue', issue: { id: 'issue-1' } as never, change: 'assignment' };
}

function harness() {
  const transactions = new DeferredTransactions();
  const adapter = new IssueEventsAdapter(transactions);
  const received: IssueDomainEvent[] = [];
  adapter.subscribe((_orgId, event) => {
    received.push(event);
  });
  return { transactions, adapter, received };
}

describe('IssueEventsAdapter', () => {
  test('defers events until the transaction commits', () => {
    const h = harness();
    const scope = createTransactionScope(ORG);
    runInTransactionScope(scope, () => h.adapter.emit(ORG, eventOf()));
    expect(h.received).toHaveLength(0);
    h.transactions.flush();
    expect(h.received).toHaveLength(1);
  });

  test('rollback drops deferred events', () => {
    const h = harness();
    const scope = createTransactionScope(ORG);
    runInTransactionScope(scope, () => h.adapter.emit(ORG, eventOf()));
    expect(h.received).toHaveLength(0);
  });
});
