import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { Cron } from 'croner';
import { ReconcileIssueUseCase } from '../../application/issues/reconcile-issue.use-case.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueReconcilerPort } from '../../domain/issue/issue-reconciler.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

@Injectable()
export class IssueReconcilerAdapter
  extends IssueReconcilerPort
  implements ModuleInitHook, ModuleDestroyHook
{
  private readonly log: Logger;
  private readonly inFlight = new Set<string>();
  private sweeping = false;
  private job: Cron | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly reconcile: ReconcileIssueUseCase,
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly orgs: OrgMachineStore,
    private readonly events: IssueEventsPort,
    logger: Logger,
  ) {
    super();
    this.log = logger.child('issue-reconciler');
  }

  onModuleInit(): void {
    this.job = new Cron('*/30 * * * * *', () => {
      void this.sweepAll();
    });
    this.unsubscribe = this.events.subscribe((orgId, event) => {
      if (event.type === 'issue') {
        void this.reconcileIssue(orgId, event.issue.id);
        return;
      }
      if (event.type === 'issue-execution-settled') {
        void this.reconcileIssue(orgId, event.issueId);
        return;
      }
      if (event.type === 'board') {
        void this.reconcileOrg(orgId);
      }
    });
    this.log.info({ tick: '*/30 * * * * *' }, 'issue reconciler armed');
  }

  onModuleDestroy(): void {
    this.job?.stop();
    this.job = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  async reconcileIssue(orgId: string, issueId: string): Promise<void> {
    const key = `${orgId}:${issueId}`;
    if (this.inFlight.has(key)) {
      return;
    }
    this.inFlight.add(key);
    try {
      await this.reconcile.execute({ orgId, issueId });
    } catch (error) {
      this.log.warn(
        { orgId, issueId, err: error instanceof Error ? error.message : String(error) },
        'issue reconcile failed',
      );
    } finally {
      this.inFlight.delete(key);
    }
  }

  async reconcileOrg(orgId: string): Promise<void> {
    const startedKeys = new Map(
      this.boards
        .listByOrg(orgId)
        .map((board) => [
          board.id,
          new Set(
            board.statuses
              .filter((status) => status.category === 'started')
              .map((status) => status.key),
          ),
        ]),
    );
    for (const issue of this.issues.listByOrg(orgId)) {
      if (issue.archivedAt !== null) {
        continue;
      }
      const isActive = startedKeys.get(issue.boardId)?.has(issue.statusKey) ?? false;
      if (!isActive && issue.blockedReason === null && issue.retryAt === null) {
        continue;
      }
      await this.reconcileIssue(orgId, issue.id);
    }
  }

  private async sweepAll(): Promise<void> {
    if (this.sweeping) {
      return;
    }
    this.sweeping = true;
    try {
      for (const org of this.orgs.list()) {
        try {
          await this.reconcileOrg(org.orgId);
        } catch (error) {
          this.log.warn(
            { orgId: org.orgId, err: error instanceof Error ? error.message : String(error) },
            'org reconcile sweep failed',
          );
        }
      }
    } finally {
      this.sweeping = false;
    }
  }
}
