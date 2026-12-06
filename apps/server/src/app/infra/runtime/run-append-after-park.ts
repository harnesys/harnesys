import type { SessionEvent } from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { RunEventAppendWithinTx } from './run-append-context.ts';

export function deferAfterCommit(
  transactions: OrgTransactionPort,
  orgId: string,
  work: () => void,
): void {
  transactions.afterCommit(orgId, () => queueMicrotask(work));
}

export function appendAfterPark(
  transactions: OrgTransactionPort,
  orgId: string,
  append: RunEventAppendWithinTx,
  dispatch: (runId: string, threadId: string, events: SessionEvent[]) => void,
): RunEventAppendWithinTx {
  return async (executor, runId, threadId, events, context) => {
    const assigned = await append(executor, runId, threadId, events);
    if (context?.park === true) {
      deferAfterCommit(transactions, orgId, () => dispatch(runId, threadId, assigned));
    }
    return assigned;
  };
}
