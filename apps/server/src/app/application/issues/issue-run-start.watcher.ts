import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { recordIssueRunStarted } from './issue-run-start-trail.ts';

function startedRunIds(events: ReadonlyArray<{ type: string }>): string[] {
  const runIds = new Set<string>();
  for (const event of events) {
    const runId = (event as { runId?: unknown }).runId;
    if (event.type === 'run.started' && typeof runId === 'string') {
      runIds.add(runId);
    }
  }
  return [...runIds];
}

@Injectable()
export class IssueRunStartWatcher implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly threadEvents: ThreadEventsPort,
    private readonly issues: IssueRepositoryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly transactions: OrgTransactionPort,
    logger: Logger,
  ) {
    this.log = logger.child('issue-run-start');
  }

  onModuleInit(): void {
    this.unsubscribe = this.threadEvents.subscribe((orgId, event) => {
      if (event.type !== 'events') {
        return;
      }
      for (const runId of startedRunIds(event.events)) {
        void this.record(orgId, event.threadId, runId);
      }
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private async record(orgId: string, threadId: string, runId: string): Promise<void> {
    try {
      await recordIssueRunStarted(
        {
          issues: this.issues,
          threads: this.threads,
          events: this.events,
          transactions: this.transactions,
        },
        { orgId, threadId, runId },
      );
    } catch (error) {
      this.log.warn(
        { orgId, threadId, runId, err: error instanceof Error ? error.message : String(error) },
        'issue run start trail failed',
      );
    }
  }
}
