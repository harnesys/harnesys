import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { worktreeAutoCreateFailedText } from '../../application/issues/issue-dispatch-support.ts';
import { ReconcileIssueUseCase } from '../../application/issues/reconcile-issue.use-case.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueReconcilerPort } from '../../domain/issue/issue-reconciler.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import type { WorktreeSettledEvent } from '../../domain/source/worktree-events.port.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';

export const ISSUE_RECONCILER_SWEEP_INTERVAL_MS = 300_000;

@Injectable()
export class IssueReconcilerAdapter
  extends IssueReconcilerPort
  implements ModuleInitHook, ModuleDestroyHook
{
  private readonly log: Logger;
  private readonly inFlight = new Set<string>();
  private readonly pending = new Set<string>();
  private readonly notifiedFailures = new Set<string>();
  private sweeping = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private unsubscribe: (() => void) | null = null;
  private unsubscribeWorktrees: (() => void) | null = null;

  constructor(
    private readonly reconcile: ReconcileIssueUseCase,
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly orgs: OrgMachineStore,
    private readonly events: IssueEventsPort,
    private readonly worktreeEvents: WorktreeEventsPort,
    logger: Logger,
  ) {
    super();
    this.log = logger.child('issue-reconciler');
  }

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.sweepAll();
    }, ISSUE_RECONCILER_SWEEP_INTERVAL_MS);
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
    this.unsubscribeWorktrees = this.worktreeEvents.subscribe((event) => {
      void this.onWorktreeSettled(event).catch((error: unknown) => {
        this.log.warn(
          {
            orgId: event.orgId,
            worktreeId: event.worktreeId,
            err: error instanceof Error ? error.message : String(error),
          },
          'worktree settled reconcile failed',
        );
      });
    });
    this.log.info({ intervalMs: ISSUE_RECONCILER_SWEEP_INTERVAL_MS }, 'issue reconciler armed');
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.unsubscribeWorktrees?.();
    this.unsubscribeWorktrees = null;
  }

  async reconcileIssue(orgId: string, issueId: string): Promise<void> {
    await this.reconcileWithDependencies(orgId, issueId, undefined);
  }

  async reconcileOrg(orgId: string): Promise<void> {
    const startedKeys = new Map(
      (await this.boards.listByOrg(orgId)).map((board) => [
        board.id,
        new Set(
          board.statuses
            .filter((status) => status.category === 'started')
            .map((status) => status.key),
        ),
      ]),
    );
    let dependencies: IssueDependencyRecord[] | undefined;
    for (const issue of await this.issues.listByOrg(orgId)) {
      if (issue.archivedAt !== null) {
        continue;
      }
      const isActive = startedKeys.get(issue.boardId)?.has(issue.statusKey) ?? false;
      if (!isActive && issue.blockedReason === null && issue.retryAt === null) {
        continue;
      }
      dependencies ??= await this.dependencies.listAll(orgId);
      await this.reconcileWithDependencies(orgId, issue.id, dependencies);
    }
  }

  private async reconcileWithDependencies(
    orgId: string,
    issueId: string,
    dependencies: IssueDependencyRecord[] | undefined,
  ): Promise<void> {
    const key = `${orgId}:${issueId}`;
    if (this.inFlight.has(key)) {
      this.pending.add(key);
      return;
    }
    this.inFlight.add(key);
    try {
      await this.executePass(orgId, issueId, dependencies);
      if (this.pending.delete(key)) {
        await this.executePass(orgId, issueId, undefined);
      }
    } finally {
      this.pending.delete(key);
      this.inFlight.delete(key);
    }
  }

  private async executePass(
    orgId: string,
    issueId: string,
    dependencies: IssueDependencyRecord[] | undefined,
  ): Promise<void> {
    try {
      await this.reconcile.execute({
        orgId,
        issueId,
        ...(dependencies === undefined ? {} : { dependencies }),
      });
    } catch (error) {
      this.log.warn(
        { orgId, issueId, err: error instanceof Error ? error.message : String(error) },
        'issue reconcile failed',
      );
    }
  }

  private async onWorktreeSettled(event: WorktreeSettledEvent): Promise<void> {
    const rows = await this.issues.listByOrg(event.orgId);
    const open = rows.filter((row) => row.closedAt === null && row.archivedAt === null);
    const targets = this.worktreeTargetIssues(open, event);
    if (event.state === 'failed') {
      this.notifyWorktreeFailure(event, targets);
    }
    for (const issue of targets) {
      await this.reconcileIssue(event.orgId, issue.id);
    }
  }

  private worktreeTargetIssues(open: IssueRecord[], event: WorktreeSettledEvent): IssueRecord[] {
    const target = event.branch.trim().toLowerCase();
    const byId = new Map<string, IssueRecord>();
    for (const row of open) {
      if (row.sourceId === event.sourceId && (row.branch?.trim().toLowerCase() ?? '') === target) {
        byId.set(row.id, row);
      }
    }
    if (event.issueId !== null) {
      const bound = open.find((row) => row.id === event.issueId);
      if (bound) {
        byId.set(bound.id, bound);
      }
    }
    return [...byId.values()];
  }

  private notifyWorktreeFailure(event: WorktreeSettledEvent, targets: IssueRecord[]): void {
    if (event.issueId === null || this.notifiedFailures.has(event.worktreeId)) {
      return;
    }
    const bound = targets.find((row) => row.id === event.issueId);
    if (!bound) {
      return;
    }
    this.notifiedFailures.add(event.worktreeId);
    this.events.emit(event.orgId, {
      type: 'rule-notification',
      boardId: bound.boardId,
      issueId: bound.id,
      text: worktreeAutoCreateFailedText(event.branch, event.lastErrorCode),
    });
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
