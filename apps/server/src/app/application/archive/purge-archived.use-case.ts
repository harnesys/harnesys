import { Inject, Injectable, Logger } from '@harnesys/brix';
import { ARCHIVE_CLEANUP_KINDS, type ArchiveCleanupKind } from '@harnesys/contracts';
import { AutomationAdminPort } from 'harnesys';
import { ArchiveRetentionStorePort } from '../../domain/archive/archive-retention.port.ts';
import { DashboardNotFoundException } from '../../domain/dashboards/dashboard.error.ts';
import { EvalBenchNotFound, EvalInvalidState } from '../../domain/eval/eval.error.ts';
import {
  IssueBoardNotFoundException,
  IssueNotFoundException,
} from '../../domain/issue/issue.error.ts';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { DeleteDashboardUseCase } from '../dashboards/delete-dashboard.use-case.ts';
import { DeleteEvalBenchUseCase } from '../eval/delete-eval-bench.use-case.ts';
import { DeleteIssueUseCase } from '../issues/delete-issue.use-case.ts';
import { DeleteIssueBoardUseCase } from '../issues/delete-issue-board.use-case.ts';
import { DeleteThreadUseCase } from '../threads/delete-thread.use-case.ts';
import { isArchivedBefore } from './archive-retention.ts';

export interface PurgeArchivedRequest {
  orgId: string;
  cutoff: string;
  excludedKinds?: readonly ArchiveCleanupKind[];
}

export interface PurgeArchivedResult {
  orgId: string;
  cutoff: string;
  deleted: Record<ArchiveCleanupKind, number>;
  total: number;
}

function terminalArchivedAt(record: object): string | null | undefined {
  if (!('archivedAt' in record)) {
    return undefined;
  }
  const value = (record as { archivedAt?: unknown }).archivedAt;
  return typeof value === 'string' || value === null ? value : undefined;
}

@Injectable()
export class PurgeArchivedUseCase {
  private readonly log: Logger;

  constructor(
    private readonly store: ArchiveRetentionStorePort,
    private readonly deleteThread: DeleteThreadUseCase,
    private readonly deleteIssue: DeleteIssueUseCase,
    private readonly deleteBoard: DeleteIssueBoardUseCase,
    private readonly deleteEvalBench: DeleteEvalBenchUseCase,
    private readonly deleteDashboard: DeleteDashboardUseCase,
    private readonly automations: AutomationAdminPort,
    private readonly terminals: TerminalSessionsPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('archive-retention-purge');
  }

  async execute(request: PurgeArchivedRequest): Promise<PurgeArchivedResult> {
    const { orgId, cutoff } = request;
    const excluded = new Set(request.excludedKinds ?? []);
    const deleted = Object.fromEntries(ARCHIVE_CLEANUP_KINDS.map((kind) => [kind, 0])) as Record<
      ArchiveCleanupKind,
      number
    >;

    const runKind = async (kind: ArchiveCleanupKind, purge: () => Promise<number>) => {
      if (excluded.has(kind)) {
        return;
      }
      try {
        deleted[kind] = await purge();
      } catch (error) {
        this.log.warn(
          { orgId, kind, err: errorMessage(error) },
          'archive retention kind purge failed',
        );
      }
    };

    // Child-before-parent order: threads -> issues -> boards.
    // Workflow runs precede workflow definitions; definition deletion still
    // cascades any remaining runs/children for archived definitions.
    await runKind('terminals', () => this.purgeTerminals(orgId, cutoff));
    await runKind('workflowRuns', () => this.store.purgeArchivedWorkflowRuns(orgId, cutoff));
    await runKind('workflows', () => this.store.purgeArchivedWorkflowDefinitions(orgId, cutoff));
    await runKind('dashboards', () => this.purgeDashboards(orgId, cutoff));
    await runKind('automations', () => this.purgeAutomations(orgId, cutoff));
    await runKind('evals', () => this.purgeEvals(orgId, cutoff));
    await runKind('inbox', async () => {
      const counts = await this.store.purgeArchivedInbox(orgId, cutoff);
      return counts.notifications + counts.approvals;
    });
    await runKind('threads', () => this.purgeThreads(orgId, cutoff));
    await runKind('issues', () => this.purgeIssues(orgId, cutoff));
    await runKind('boards', () => this.purgeBoards(orgId, cutoff));

    return {
      orgId,
      cutoff,
      deleted,
      total: Object.values(deleted).reduce((sum, count) => sum + count, 0),
    };
  }

  private async purgeTerminals(orgId: string, cutoff: string): Promise<number> {
    let count = 0;
    for (const record of this.terminals.listArchived(orgId)) {
      const archivedAt = terminalArchivedAt(record);
      if (!isArchivedBefore(archivedAt, cutoff)) {
        continue;
      }
      if (this.terminals.delete(record.id)) {
        count += 1;
      }
    }
    return count;
  }

  private async purgeDashboards(orgId: string, cutoff: string): Promise<number> {
    const ids = await this.store.listArchivedDashboardIds(orgId, cutoff);
    let count = 0;
    for (const dashboardId of ids) {
      try {
        await this.deleteDashboard.execute({ orgId, dashboardId });
        count += 1;
      } catch (error) {
        if (!(error instanceof DashboardNotFoundException)) {
          this.log.warn(
            { orgId, dashboardId, err: errorMessage(error) },
            'archive retention dashboard delete failed',
          );
        }
      }
    }
    return count;
  }

  private async purgeAutomations(orgId: string, cutoff: string): Promise<number> {
    const ids = await this.store.listArchivedTriggerInstanceIds(orgId, cutoff);
    let count = 0;
    for (const instanceId of ids) {
      try {
        await this.automations.remove(orgId, instanceId);
        await this.store.purgeTriggerInstanceArtifacts(orgId, instanceId);
        count += 1;
      } catch (error) {
        this.log.warn(
          { orgId, instanceId, err: errorMessage(error) },
          'archive retention automation delete failed',
        );
      }
    }
    return count;
  }

  private async purgeEvals(orgId: string, cutoff: string): Promise<number> {
    const ids = await this.store.listArchivedEvalBenchIds(orgId, cutoff);
    let count = 0;
    for (const benchId of ids) {
      try {
        await this.deleteEvalBench.execute({ orgId, benchId });
        count += 1;
      } catch (error) {
        if (!(error instanceof EvalBenchNotFound || error instanceof EvalInvalidState)) {
          this.log.warn(
            { orgId, benchId, err: errorMessage(error) },
            'archive retention eval bench delete failed',
          );
        }
      }
    }
    return count;
  }

  private async purgeThreads(orgId: string, cutoff: string): Promise<number> {
    const ids = await this.store.listArchivedThreadIds(orgId, cutoff);
    let count = 0;
    for (const threadId of ids) {
      try {
        await this.deleteThread.execute({ orgId, threadId });
        count += 1;
      } catch (error) {
        if (!(error instanceof ThreadNotFoundException)) {
          this.log.warn(
            { orgId, threadId, err: errorMessage(error) },
            'archive retention thread delete failed',
          );
        }
      }
    }
    return count;
  }

  private async purgeIssues(orgId: string, cutoff: string): Promise<number> {
    const ids = await this.store.listArchivedIssueIds(orgId, cutoff);
    let count = 0;
    for (const issueId of ids) {
      try {
        await this.deleteIssue.execute({ orgId, issueId });
        count += 1;
      } catch (error) {
        if (!(error instanceof IssueNotFoundException)) {
          this.log.warn(
            { orgId, issueId, err: errorMessage(error) },
            'archive retention issue delete failed',
          );
        }
      }
    }
    return count;
  }

  private async purgeBoards(orgId: string, cutoff: string): Promise<number> {
    const ids = await this.store.listArchivedBoardIds(orgId, cutoff);
    let count = 0;
    for (const boardId of ids) {
      try {
        await this.deleteBoard.execute({ orgId, boardId });
        count += 1;
      } catch (error) {
        if (!(error instanceof IssueBoardNotFoundException)) {
          this.log.warn(
            { orgId, boardId, err: errorMessage(error) },
            'archive retention board delete failed',
          );
        }
      }
    }
    return count;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
