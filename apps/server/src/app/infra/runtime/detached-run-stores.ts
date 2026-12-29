import type { Logger } from '@harnesys/brix';
import { CONSOLE_LOGGER, type RunEventStore, type RunLifecycleStore } from 'harnesys';
import type { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import type { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { observeCancelledRun } from '../../domain/approval/cancelled-run-approvals.ts';
import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { observeRunTerminal } from './observe-run-terminal.ts';
import { openRunStoreSession } from './org-run-stores.ts';
import { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { createCompactionCursorPreparer } from './prepare-compaction-cursors.ts';
import { prepareUsageEvents } from './prepare-usage-events.ts';
import { deferAfterCommit } from './run-append-after-park.ts';
import { prepareRunEventAuthors } from './run-event-authors.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from './sqlite-run-lifecycle.adapter.ts';

export interface DetachedRunObserverAccessors {
  logger?: Logger;
  approvals?: ApprovalStorePort;
  approvalEvents?: ApprovalEventsPort;
  issueEvents?: IssueEventsPort;
  issueExecutions?: IssueExecutionPort;
  journal?: IssueExecutionJournalPort;
  worktrees?: RepositoryWorktreePort;
}

export interface DetachedRunStoreDeps extends DetachedRunObserverAccessors {
  orgId: string;
  persistence: PersistenceProvider;
  transactions: OrgTransactionPort;
}

export interface DetachedRunStores {
  lifecycle: RunLifecycleStore;
  events: RunEventStore;
}

/**
 * Persistence-backed stores for control-plane transitions (cancel, park settle,
 * retry) before the long-lived runtime is ready. They share the event
 * preparation and terminal/cancel observers with runtime stores; heavier
 * follow-ups (memory consolidation, mention fan-out) stay on runtime stores to
 * avoid duplicate side effects when the runtime opens later.
 */
export async function createDetachedRunStores(
  deps: DetachedRunStoreDeps,
): Promise<DetachedRunStores> {
  const session = await openRunStoreSession(deps.persistence, deps.orgId);
  const checkpoints = new PendingCheckpointStore(deps.orgId);
  const prepareCursors = createCompactionCursorPreparer();
  let lifecycle: RunLifecycleStore;
  const events = new SqliteRunEventStore({
    session,
    orgId: deps.orgId,
    transactions: deps.transactions,
    checkpoints,
    prepare: async (tx, orgId, runId, threadId, pending) => {
      const preparedUsage = await prepareUsageEvents({
        executor: tx,
        orgId,
        runId,
        threadId,
        events: pending,
        logger: deps.logger,
      });
      const preparedAuthors = await prepareRunEventAuthors(tx, orgId, runId, preparedUsage);
      return prepareCursors(tx, orgId, runId, threadId, preparedAuthors);
    },
    observe: async (_tx, runId, _threadId, appended) => {
      deferAfterCommit(deps.transactions, deps.orgId, () => {
        void observeRunTerminal(
          {
            orgId: deps.orgId,
            logger: CONSOLE_LOGGER,
            ...(deps.issueEvents === undefined ? {} : { events: deps.issueEvents }),
            ...(deps.issueExecutions === undefined
              ? {}
              : { issueExecutions: deps.issueExecutions }),
            ...(deps.journal === undefined ? {} : { journal: deps.journal }),
            ...(deps.worktrees === undefined ? {} : { worktrees: deps.worktrees }),
            runs: lifecycle,
          },
          runId,
          appended,
        );
      });
      if (deps.approvals !== undefined) {
        const cancelled = await observeCancelledRun(
          { approvals: deps.approvals },
          deps.orgId,
          runId,
          appended,
        );
        if (deps.approvalEvents !== undefined && cancelled.length > 0) {
          deferAfterCommit(deps.transactions, deps.orgId, () => {
            for (const approval of cancelled) {
              deps.approvalEvents?.emit(deps.orgId, { type: 'cancelled', approval });
            }
          });
        }
      }
    },
  });
  lifecycle = new SqliteRunLifecycleStore({
    session,
    orgId: deps.orgId,
    transactions: deps.transactions,
    checkpoints,
    appendWithinTx: (executor, runId, threadId, pending) =>
      events.appendWithinTx(executor, runId, threadId, pending),
  });
  return { lifecycle, events };
}
