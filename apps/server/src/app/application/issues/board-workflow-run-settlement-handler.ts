import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { WorkflowRun } from '@harnesys/contracts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';
import type { WorkflowBoardRunState } from '../../domain/issue/workflow-board.port.ts';
import { postBoardWorkflowComment } from './board-workflow-comment-writer.ts';
import {
  isTerminalWorkflowRunStatus,
  settlePatchFromState,
} from './board-workflow-settlement.ts';
import { BoardWorkflowSettleBus } from './board-workflow-settle-bus.ts';

/**
 * Settlement-only handler for board workflow rows.
 * Kept separate from BoardWorkflowRunService so the SR-RUN settlement hook can inject it
 * without forming a DI cycle through WorkflowBoardStartPort -> ControlWorkflowRunUseCase ->
 * WorkflowRunSettlementService -> WorkflowRunSettlementHookPort.
 */
@Injectable()
export class BoardWorkflowRunSettlementHandler {
  private readonly logger: Logger;

  constructor(
    private readonly runs: IssueWorkflowRunRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly bus: BoardWorkflowSettleBus,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('board-workflow-settlement-handler');
  }

  async handleRunSettled(input: {
    orgId: string;
    runId: string;
    run: WorkflowRun;
  }): Promise<IssueWorkflowRun | undefined> {
    const row = await this.runs.findByRunId(input.orgId, input.runId);
    if (row === undefined || row.status !== 'running') {
      return undefined;
    }
    if (!isTerminalWorkflowRunStatus(input.run.status)) {
      return undefined;
    }
    return await this.settleFromRun(input.orgId, row, input.run);
  }

  async settleFromRun(
    orgId: string,
    row: IssueWorkflowRun,
    run: WorkflowRun,
    knownIssue?: IssueRecord,
  ): Promise<IssueWorkflowRun | undefined> {
    const state = stateOfRun(run);
    const now = new Date().toISOString();
    let settled: IssueWorkflowRun | undefined;
    try {
      settled = await this.runs.settle(
        orgId,
        row.id,
        settlePatchFromState(state, row.verdicts, now),
      );
    } catch (error) {
      this.logger.warn(
        {
          orgId,
          issueId: row.issueId,
          step: row.step,
          error: error instanceof Error ? error.message : String(error),
        },
        'board workflow settle could not be stored',
      );
      return undefined;
    }
    if (settled === undefined) {
      return undefined;
    }
    await postBoardWorkflowComment({
      orgId,
      run: settled,
      ...(knownIssue === undefined ? {} : { knownIssue }),
      issues: this.issues,
      comments: this.comments,
      events: this.events,
      logger: this.logger,
    });
    this.bus.emit(orgId, settled);
    return settled;
  }
}

function stateOfRun(run: WorkflowRun): WorkflowBoardRunState {
  return {
    runId: run.id,
    status: run.status,
    outcome: run.outcome ?? null,
    verdict: run.verdict ?? null,
    result: run.outputs ?? null,
    error: run.error?.message ?? null,
  };
}

