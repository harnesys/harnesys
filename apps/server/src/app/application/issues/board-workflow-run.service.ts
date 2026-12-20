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
import {
  WorkflowBoardStartPort,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import type { WorkflowBoardRunSettledEvent, WorkflowBoardRunState } from '../../domain/issue/workflow-board.port.ts';
import { postBoardWorkflowComment } from './board-workflow-comment-writer.ts';
import {
  hasActiveWorkflowGateFor,
  workflowGateBlockReasonFor,
} from './board-workflow-gate-rules.ts';
import { boardWorkflowInputs, cardWorkflowInputs } from './board-workflow-inputs.ts';
import {
  isTerminalWorkflowRunStatus,
  settlePatchFromState,
  workflowCancelledSettlePatch,
  workflowFailedSettlePatch,
} from './board-workflow-settlement.ts';
import { BoardWorkflowSettleBus } from './board-workflow-settle-bus.ts';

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

function errorCodeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const details = 'details' in error ? (error as { details?: unknown }).details : undefined;
  if (typeof details === 'object' && details !== null && 'code' in details) {
    const code = (details as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
  }
  const errorCode = 'errorCode' in error ? (error as { errorCode?: unknown }).errorCode : undefined;
  return typeof errorCode === 'string' && errorCode.length > 0 ? errorCode : null;
}

function workflowStartFailureReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = errorCodeOf(error);
  return code === null
    ? `workflow start failed: ${message}`
    : `workflow start failed (${code}): ${message}`;
}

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
    const started: IssueWorkflowRun[] = [];
    for (const request of input.requests) {
      if (seenSteps.has(request.step)) {
        continue;
      }
      try {
        const row = await this.startRuleRun(input.orgId, current, input.board, request, token, now);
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
      const settled = await this.settleFromRun(orgId, row, started.run, issue);
      return { run: started.run, issueRun: settled ?? row };
    }
    return { run: started.run, issueRun: row };
  }

  async handleRunSettled(event: WorkflowBoardRunSettledEvent): Promise<IssueWorkflowRun | undefined> {
    const row = await this.runs.findByRunId(event.orgId, event.runId);
    if (row === undefined || row.status !== 'running') {
      return undefined;
    }
    if (!isTerminalWorkflowRunStatus(event.run.status)) {
      return undefined;
    }
    return await this.settleFromRun(event.orgId, row, event.run);
  }

  async hasActiveGate(orgId: string, issueId: string, statusKey?: string): Promise<boolean> {
    return await hasActiveWorkflowGateFor(this.runs, orgId, issueId, statusKey);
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
    const activeRows = await this.runs.listActive(orgId, issueId).catch(() => []);
    const rows = activeRows.filter(
      (run) => input.phase === undefined || run.phase === input.phase,
    );
    if (rows.length === 0) {
      return;
    }
    const reason = input.reason ?? 'cancelled';
    const now = new Date().toISOString();
    for (const row of rows) {
      try {
        await this.workflows.cancel?.({ orgId, runId: row.runId, reason });
      } catch (error) {
        this.logger.warn(
          {
            orgId,
            issueId,
            runId: row.runId,
            error: error instanceof Error ? error.message : String(error),
          },
          'board workflow could not be cancelled in the workflow runtime',
        );
      }
      const settled = await this.runs
        .settle(orgId, row.id, workflowCancelledSettlePatch(reason, now))
        .catch(() => undefined);
      if (settled !== undefined) {
        await postBoardWorkflowComment({
          orgId,
          run: settled,
          issues: this.issues,
          comments: this.comments,
          events: this.events,
          logger: this.logger,
        });
        if (input.discard === true) {
          await this.runs.markHandled(orgId, row.id, now).catch(() => {});
        } else if (!this.shuttingDown) {
          this.bus.emit(orgId, settled);
        }
      } else if (input.discard === true) {
        await this.runs.markHandled(orgId, row.id, now).catch(() => {});
      }
    }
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
        const settled = await this.settleFromRun(orgId, row, run);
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

  private track<T>(promise: Promise<T>): Promise<T> {
    this.inFlight.add(promise);
    void promise.finally(() => this.inFlight.delete(promise));
    return promise;
  }

  private async startRuleRun(
    orgId: string,
    issue: IssueRecord,
    board: Pick<IssueBoardRecord, 'id' | 'name'>,
    request: BoardWorkflowRequest,
    token: string,
    now: string,
  ): Promise<IssueWorkflowRun | undefined> {
    const idempotencyKey = `${token}:${request.ruleId}:${request.step}`;
    return await this.track(
      (async () => {
        const version = await this.definitions.resolvePublished({
          orgId,
          workflowId: request.workflowId,
          ...(request.workflowVersion === undefined
            ? {}
            : { versionNumber: request.workflowVersion }),
        });
        if (version === undefined) {
          const reason =
            request.workflowVersion === undefined
              ? `workflow ${request.workflowId} has no published version`
              : `workflow ${request.workflowId} version ${request.workflowVersion} is not published`;
          return await this.failPendingStart({
            orgId,
            issue,
            board,
            request,
            sourceToken: token,
            reason,
          });
        }
        let started: Awaited<ReturnType<WorkflowBoardStartPort['start']>>;
        try {
          started = await this.workflows.start({
            orgId,
            workflowId: request.workflowId,
            workflowVersionId: version.versionId,
            workflowVersion: version.versionNumber,
            inputs: boardWorkflowInputs(issue, request.args),
            origin: 'board_rule',
            originRef: {
              boardId: board.id,
              issueId: issue.id,
              ruleId: request.ruleId,
              step: request.step,
              triggerKind: 'workflow_settled',
            },
            idempotencyKey,
            initiator: null,
            // Board rules are owner-configured automation; preflight confirmation is implied.
            confirm: true,
            comment: request.comment,
          });
        } catch (error) {
          return await this.failPendingStart({
            orgId,
            issue,
            board,
            request,
            sourceToken: token,
            reason: workflowStartFailureReason(error),
          });
        }
        let row: IssueWorkflowRun;
        try {
          row = await this.runs.insert({
          id: randomUUID(),
          orgId,
          boardId: board.id,
          issueId: issue.id,
          ruleId: request.ruleId,
          step: request.step,
          phase: request.phase,
          workflowId: request.workflowId,
            workflowVersionId: started.run.versionId,
            workflowVersion: started.run.versionNumber ?? version.versionNumber,
            workflowName: started.run.definitionName ?? version.name,
            runId: started.run.id,
            requestedStatus: issue.statusKey,
            idempotencyKey,
            comment: request.comment,
            verdicts: [...request.verdicts],
            createdAt: now,
            updatedAt: now,
          });
        } catch (error) {
          await this.workflows
            .cancel?.({ orgId, runId: started.run.id, reason: 'duplicate active board step' })
            .catch(() => {});
          throw error;
        }
        if (isTerminalWorkflowRunStatus(started.run.status)) {
          return (await this.settleFromRun(orgId, row, started.run, issue)) ?? row;
        }
        return row;
      })(),
    );
  }

  private async settleFromRun(
    orgId: string,
    row: IssueWorkflowRun,
    run: WorkflowRun,
    knownIssue?: IssueRecord,
  ): Promise<IssueWorkflowRun | undefined> {
    const state: WorkflowBoardRunState = {
      runId: run.id,
      status: run.status,
      outcome: run.outcome ?? null,
      verdict: run.verdict ?? null,
      result: run.outputs ?? null,
      error: run.error?.message ?? null,
    };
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
    if (!this.shuttingDown) {
      this.bus.emit(orgId, settled);
    }
    return settled;
  }

  async failPendingStart(input: {
    orgId: string;
    issue: IssueRecord;
    board: Pick<IssueBoardRecord, 'id' | 'name'>;
    request: BoardWorkflowRequest;
    sourceToken?: string;
    reason: string;
  }): Promise<IssueWorkflowRun | undefined> {
    const now = new Date().toISOString();
    const token = input.sourceToken ?? randomUUID();
    try {
      const row = await this.runs.insert({
        id: randomUUID(),
        orgId: input.orgId,
        boardId: input.board.id,
        issueId: input.issue.id,
        ruleId: input.request.ruleId,
        step: input.request.step,
        phase: input.request.phase,
        workflowId: input.request.workflowId,
        workflowVersionId: input.request.workflowId,
        workflowVersion: input.request.workflowVersion ?? null,
        workflowName: null,
        runId: randomUUID(),
        requestedStatus: input.issue.statusKey,
        idempotencyKey: `${token}:${input.request.ruleId}:${input.request.step}`,
        comment: input.request.comment,
        verdicts: [...input.request.verdicts],
        createdAt: now,
        updatedAt: now,
      });
      const settled = await this.runs.settle(
        input.orgId,
        row.id,
        workflowFailedSettlePatch(input.reason, now),
      );
      if (settled !== undefined && !this.shuttingDown) {
        this.bus.emit(input.orgId, settled);
      }
      return settled;
    } catch (error) {
      this.logger.warn(
        {
          orgId: input.orgId,
          issueId: input.issue.id,
          step: input.request.step,
          error: error instanceof Error ? error.message : String(error),
        },
        'board workflow failure row could not be stored',
      );
      return undefined;
    }
  }
}

export type { WorkflowBudget };
