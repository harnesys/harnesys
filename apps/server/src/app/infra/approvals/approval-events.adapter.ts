import { Injectable } from '@harnesys/brix';
import {
  type ApprovalEvent,
  type ApprovalEventListener,
  ApprovalEventsPort,
} from '../../domain/approval/approval-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';

@Injectable()
export class ApprovalEventsAdapter extends ApprovalEventsPort {
  private readonly listeners = new Set<ApprovalEventListener>();

  constructor(private readonly transactions: OrgTransactionPort) {
    super();
  }

  subscribe(listener: ApprovalEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(orgId: string, event: ApprovalEvent): void {
    if (currentTransactionScope()?.orgId === orgId) {
      this.transactions.afterCommit(orgId, () => this.fanOut(orgId, event));
      return;
    }
    this.fanOut(orgId, event);
  }

  private fanOut(orgId: string, event: ApprovalEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(orgId, event);
      } catch {
        // listener errors must not break emit fan-out
      }
    }
  }
}
