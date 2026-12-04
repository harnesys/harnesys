import { Injectable } from '@harnesys/brix';
import {
  type IssueDomainEvent,
  type IssueDomainEventListener,
  IssueEventsPort,
} from '../../domain/issue/issue-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';

@Injectable()
export class IssueEventsAdapter extends IssueEventsPort {
  private readonly listeners = new Set<IssueDomainEventListener>();

  constructor(private readonly transactions: OrgTransactionPort) {
    super();
  }

  subscribe(listener: IssueDomainEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(orgId: string, event: IssueDomainEvent): void {
    if (currentTransactionScope()?.orgId === orgId) {
      this.transactions.afterCommit(orgId, () => this.fanOut(orgId, event));
      return;
    }
    this.fanOut(orgId, event);
  }

  private fanOut(orgId: string, event: IssueDomainEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(orgId, event);
      } catch {
        // listener errors must not break emit fan-out
      }
    }
  }
}
