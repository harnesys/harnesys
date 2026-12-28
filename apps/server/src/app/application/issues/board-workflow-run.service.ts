import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import type {
  ActorRef,
  ScriptCommentMode,
  ScriptPhase,
  StartIssueWorkflowRunBody,
  WorkflowBudget,
  WorkflowRun,
} from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';
import type { WorkflowBoardRunSettledEvent } from '../../domain/issue/workflow-board.port.ts';
import {
  WorkflowBoardStartPort,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import {
  hasActiveWorkflowGateFor,
  workflowGateBlockReasonFor,
} from './board-workflow-gate-rules.ts';
import { cardWorkflowInputs } from './board-workflow-inputs.ts';
import { cancelBoardWorkflowsForIssue } from './board-workflow-run-cancellation.ts';
import type { BoardWorkflowRunRuntime } from './board-workflow-run-runtime.ts';
import {
  failPendingBoardWorkflowStart,
  settleBoardWorkflowRun,
  startBoardRuleRun,
} from './board-workflow-run-starter.ts';
import { BoardWorkflowSettleBus } from './board-workflow-settle-bus.ts';
import { isTerminalWorkflowRunStatus } from './board-workflow-settlement.ts';

export interface BoardWorkflowRequest {
  ruleId: string;
  step: string;
  workflowId: string;
  workflowVersion?: number;
  args?: Record<string, unknown>;
  verdicts: string[];
  phase: ScriptPhase;
  comment: ScriptCommentMode;
}

export interface ScheduleBoardWorkflowsInput {
  orgId: string;
  issue: IssueRecord;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  requests: readonly BoardWorkflowRequest[];
  sourceToken?: string;
}

export interface StartCardWorkflowInput {
  orgId: string;
  issue: IssueRecord;
  workflowVersionId: string;
  workflowVersion: number;
  workflowName: string;
  body: StartIssueWorkflowRunBody;
  initiator: ActorRef | null;
}

export interface StartCardWorkflowResult {
  run: WorkflowRun;
  issueRun: IssueWorkflowRun;
}

export interface CancelBoardWorkflowsInput {
  phase?: ScriptPhase;
  reason?: string;
  /** Stale cancellations (move, archive, delete) must never run branches after they settle. */
  discard?: boolean;
}

const CARD_STEP = 'card';

@Injectable()
export class BoardWorkflowRunService implements ModuleDestroyHook {
  private readonly logger: Logger;
  private readonly inFlight = new Set<Promise<unknown>>();
  private shuttingDown = false;

  constructor(
    private readonly runs: IssueWorkflowRunRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly bus: BoardWorkflowSettleBus,
    private readonly workflows: WorkflowBoardStartPort,
    private readonly definitions: WorkflowDefinitionLookupPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('board-workflow-runs');
  }

  async schedule(input: ScheduleBoardWorkflowsInput): Promise<IssueWorkflowRun[]> {
    if (input.requests.length === 0) {
      return [];
    }
    const current = await this.issues.findById(input.orgId, input.issue.id);
    if (
      current === undefined ||
      current.archivedAt !== null ||
      current.statusKey !== input.issue.statusKey
    ) {
      return [];
    }
    const active = await this.runs.listActive(input.orgId, input.issue.id);
    const seenSteps = new Set(active.map((run) => run.step));
    const now = new Date().toISOString();
    const token = input.sourceToken ?? randomUUID();
    const runtime = this.runtime();
    const started: IssueWorkflowRun[] = [];
    for (const request of input.requests) {
      if (seenSteps.has(request.step)) {
        continue;
      }
      try {
        const row = await startBoardRuleRun(runtime, {
          orgId: input.orgId,
          issue: current,
          board: input.board,
          request,
          token,
          now,
        });
        if (row !== undefined) {
          seenSteps.add(request.step);
          started.push(row);
        }
      } catch (error) {
        this.logger.warn(
          {
            orgId: input.orgId,
            issueId: input.issue.id,
            step: request.step,
            workflowId: request.workflowId,
            error: error instanceof Error ? error.message : String(error),
          },
          'board workflow step could not be scheduled',
        );
      }
    }
    return started;
  }

  async startCard(input: StartCardWorkflowInput): Promise<StartCardWorkflowResult> {
    const { orgId, issue, body } = input;
    const idempotencyKey =
      body.idempotencyKey ?? `issue:${issue.id}:workflow:${body.workflowId}:${randomUUID()}`;
    const existing = await this.runs.findByIdempotencyKey(orgId, idempotencyKey);
    if (existing !== undefined) {
      const run = await this.workflows.getRun({ orgId, runId: existing.runId });
      if (run !== null) {
        return { run, issueRun: existing };
      }
    }
    const started = await this.workflows.start({
      orgId,
      workflowId: body.workflowId,
      workflowVersionId: input.workflowVersionId,
      workflowVersion: input.workflowVersion,
      inputs: cardWorkflowInputs(issue, body.inputs),
      origin: 'issue',
      originRef: { issueId: issue.id, boardId: issue.boardId },
      idempotencyKey,
      initiator: input.initiator,
      ...(body.budget === undefined ? {} : { budget: body.budget }),
      ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
      comment: body.comment,
    });
    const now = new Date().toISOString();
    const row = await this.runs.insert({
      id: randomUUID(),
      orgId,
      boardId: issue.boardId,
      issueId: issue.id,
      ruleId: null,
      step: CARD_STEP,
      phase: 'effect',
      workflowId: body.workflowId,
      workflowVersionId: started.run.versionId || input.workflowVersionId,
      workflowVersion: started.run.versionNumber ?? input.workflowVersion,
      workflowName: started.run.definitionName ?? input.workflowName,
      runId: started.run.id,
      requestedStatus: issue.statusKey,
      idempotencyKey,
      comment: body.comment,
      verdicts: [],
      createdAt: now,
      updatedAt: now,
    });
    if (isTerminalWorkflowRunStatus(started.run.status)) {
      const settled = await settleBoardWorkflowRun(this.runtime(), orgId, row, started.run, issue);
      return { run: started.run, issueRun: settled ?? row };
    }
    return { run: started.run, issueRun: row };
  }

  async handleRunSettled(
    event: WorkflowBoardRunSettledEvent,
  ): Promise<IssueWorkflowRun | undefined> {
    const row = await this.runs.findByRunId(event.orgId, event.runId);
    if (row === undefined || row.status !== 'running') {
      return undefined;
    }
    if (!isTerminalWorkflowRunStatus(event.run.status)) {
      return undefined;
    }
    return await settleBoardWorkflowRun(this.runtime(), event.orgId, row, event.run);
  }

  async hasActiveGate(orgId: string, issueId: string, statusKey?: string): Promise<boolean> {
    return await hasActiveWorkflowGateFor(this.runs, orgId, issueId, statusKey);
  }

  async hasGateForEntry(
    orgId: string,
    issue: IssueRecord,
    statusKey = issue.statusKey,
    step?: string,
  ): Promise<boolean> {
    const enteredAt = issue.statusEnteredAt ?? issue.createdAt;
    return (await this.runs.latestGate(orgId, issue.id, enteredAt, statusKey, step)) !== undefined;
  }

  async gateBlockReason(
    orgId: string,
    issue: IssueRecord,
    options: { allowSettledFailure?: boolean } = {},
  ): Promise<string | null> {
    return await workflowGateBlockReasonFor(this.runs, orgId, issue, options);
  }

  async cancelForIssue(
    orgId: string,
    issueId: string,
    input: CancelBoardWorkflowsInput = {},
  ): Promise<void> {
    await cancelBoardWorkflowsForIssue(this.runtime(), orgId, issueId, input);
  }

  /**
   * Durable workflow runs survive restarts; rows still running are reconciled against the
   * workflow runtime status. Missing/unconfigured runtime leaves the row intact for the next pass.
   */
  async reconcileRunning(orgId: string): Promise<IssueWorkflowRun[]> {
    const running = await this.runs.listRunning(orgId);
    const reconciled: IssueWorkflowRun[] = [];
    for (const row of running) {
      try {
        const run =
          (await this.workflows.getRun({ orgId, runId: row.runId })) ??
          (await this.workflows.findByIdempotencyKey?.({
            orgId,
            idempotencyKey: row.idempotencyKey,
          })) ??
          null;
        if (run === null || !isTerminalWorkflowRunStatus(run.status)) {
          continue;
        }
        const settled = await settleBoardWorkflowRun(this.runtime(), orgId, row, run);
        if (settled !== undefined) {
          reconciled.push(settled);
        }
      } catch (error) {
        this.logger.warn(
          {
            orgId,
            issueId: row.issueId,
            runId: row.runId,
            error: error instanceof Error ? error.message : String(error),
          },
          'board workflow reconciliation failed',
        );
      }
    }
    return reconciled;
  }

  async drain(): Promise<void> {
    await Promise.allSettled([...this.inFlight]);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    await this.drain();
  }

  async failPendingStart(input: {
    orgId: string;
    issue: IssueRecord;
    board: Pick<IssueBoardRecord, 'id' | 'name'>;
    request: BoardWorkflowRequest;
    sourceToken?: string;
    reason: string;
  }): Promise<IssueWorkflowRun | undefined> {
    return await failPendingBoardWorkflowStart(this.runtime(), input);
  }

  private runtime(): BoardWorkflowRunRuntime {
    return {
      runs: this.runs,
      issues: this.issues,
      comments: this.comments,
      events: this.events,
      bus: this.bus,
      workflows: this.workflows,
      definitions: this.definitions,
      logger: this.logger,
      isShuttingDown: () => this.shuttingDown,
      track: (promise) => this.track(promise),
    };
  }

  private track<T>(promise: Promise<T>): Promise<T> {
    this.inFlight.add(promise);
    void promise.finally(() => this.inFlight.delete(promise));
    return promise;
  }
}

export type { WorkflowBudget };
