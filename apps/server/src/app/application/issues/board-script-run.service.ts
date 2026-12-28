import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import type { ScriptCommentMode, ScriptPhase, TriggerScript } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { RunCwdResolverPort } from '../../domain/thread/run-cwd.port.ts';
import { postBoardScriptComment } from './board-script-comment-writer.ts';
import { gateBlockReasonFor, hasActiveGateFor } from './board-script-gate-rules.ts';
import { failedPatch, type ScriptSettlePatch } from './board-script-patches.ts';
import { executeBoardScript } from './board-script-run-execution.ts';
import { BoardScriptSettleBus } from './board-script-settle-bus.ts';

export interface BoardScriptRequest {
  ruleId: string;
  step: string;
  script: TriggerScript;
  verdicts: string[];
  phase: ScriptPhase;
  comment: ScriptCommentMode;
}

export interface ScheduleBoardScriptsInput {
  orgId: string;
  issue: IssueRecord;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  requests: readonly BoardScriptRequest[];
  sourceToken?: string;
}

export interface CancelBoardScriptsInput {
  phase?: ScriptPhase;
  reason?: string;
  /** Stale cancellations (move, archive, delete) must never run branches after they settle. */
  discard?: boolean;
}

interface ActiveScriptRun {
  controller: AbortController;
  task: Promise<void>;
  orgId: string;
  issueId: string;
  phase: ScriptPhase;
}

const INTERRUPTED_SUMMARY = 'script interrupted by a server restart';

@Injectable()
export class BoardScriptRunService implements ModuleDestroyHook {
  private readonly logger: Logger;
  private readonly activeRuns = new Map<string, ActiveScriptRun>();
  private readonly cancelReasons = new Map<string, string>();
  private shuttingDown = false;

  constructor(
    private readonly runs: IssueScriptRunRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly cwdResolver: RunCwdResolverPort,
    private readonly bus: BoardScriptSettleBus,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('board-script-runs');
  }

  async schedule(input: ScheduleBoardScriptsInput): Promise<IssueScriptRun[]> {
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
    const started: IssueScriptRun[] = [];
    for (const request of input.requests) {
      if (seenSteps.has(request.step)) {
        continue;
      }
      try {
        const run = await this.runs.insert({
          id: randomUUID(),
          orgId: input.orgId,
          boardId: input.board.id,
          issueId: input.issue.id,
          ruleId: request.ruleId,
          step: request.step,
          command: request.script.command,
          script: request.script,
          phase: request.phase,
          comment: request.comment,
          verdicts: [...request.verdicts],
          requestedStatus: input.issue.statusKey,
          idempotencyKey: `${token}:${request.ruleId}:${request.step}`,
          createdAt: now,
          startedAt: now,
          updatedAt: now,
        });
        seenSteps.add(request.step);
        started.push(run);
        this.start(input.orgId, run, current, input.board);
      } catch (error) {
        this.logger.warn(
          {
            orgId: input.orgId,
            issueId: input.issue.id,
            step: request.step,
            error: error instanceof Error ? error.message : String(error),
          },
          'board script step could not be scheduled',
        );
      }
    }
    return started;
  }

  async hasActiveGate(orgId: string, issueId: string, statusKey?: string): Promise<boolean> {
    return await hasActiveGateFor(this.runs, orgId, issueId, statusKey);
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
    return await gateBlockReasonFor(this.runs, orgId, issue, options);
  }

  async cancelForIssue(
    orgId: string,
    issueId: string,
    input: CancelBoardScriptsInput = {},
  ): Promise<void> {
    const activeRows = await this.runs.listActive(orgId, issueId).catch(() => []);
    const matches = [...this.activeRuns].filter(([, entry]) => {
      if (entry.orgId !== orgId || entry.issueId !== issueId) {
        return false;
      }
      return input.phase === undefined || entry.phase === input.phase;
    });
    const rowIds = activeRows
      .filter((run) => input.phase === undefined || run.phase === input.phase)
      .map((run) => run.id);
    const ids = new Set<string>([...rowIds, ...matches.map(([runId]) => runId)]);
    if (ids.size === 0) {
      return;
    }
    const reason = input.reason ?? 'cancelled';
    for (const runId of ids) {
      this.cancelReasons.set(runId, reason);
    }
    for (const [, entry] of matches) {
      entry.controller.abort();
    }
    await Promise.allSettled(matches.map(([, entry]) => entry.task));
    if (input.discard === true) {
      const now = new Date().toISOString();
      for (const runId of ids) {
        const row = await this.runs.findById(orgId, runId).catch(() => undefined);
        if (row !== undefined && row.status !== 'running') {
          await this.runs.markHandled(orgId, runId, now).catch(() => {});
        }
      }
    }
  }

  async recoverInterrupted(orgId: string): Promise<IssueScriptRun[]> {
    const running = await this.runs.listRunning(orgId);
    const recovered: IssueScriptRun[] = [];
    for (const run of running) {
      const settled = await this.settle(
        orgId,
        run,
        failedPatch(INTERRUPTED_SUMMARY),
        undefined,
        false,
      );
      if (settled !== undefined) {
        recovered.push(settled);
      }
    }
    return recovered;
  }

  async drain(): Promise<void> {
    await Promise.allSettled([...this.activeRuns.values()].map((entry) => entry.task));
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    for (const [runId, entry] of this.activeRuns) {
      this.cancelReasons.set(runId, 'server shutdown');
      entry.controller.abort();
    }
    await this.drain();
  }

  private start(
    orgId: string,
    run: IssueScriptRun,
    issue: IssueRecord,
    board: Pick<IssueBoardRecord, 'id' | 'name'>,
  ): void {
    const controller = new AbortController();
    if (this.cancelReasons.has(run.id)) {
      controller.abort();
    }
    const task = this.execute(orgId, run, issue, board, controller.signal)
      .catch(async (error: unknown) => {
        this.logger.warn(
          {
            orgId,
            issueId: run.issueId,
            step: run.step,
            error: error instanceof Error ? error.message : String(error),
          },
          'board script step crashed',
        );
        await this.settle(
          orgId,
          run,
          failedPatch(
            `script runner error: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
      })
      .finally(() => {
        this.activeRuns.delete(run.id);
        this.cancelReasons.delete(run.id);
      });
    this.activeRuns.set(run.id, {
      controller,
      task,
      orgId,
      issueId: run.issueId,
      phase: run.phase,
    });
  }

  private async execute(
    orgId: string,
    run: IssueScriptRun,
    initialIssue: IssueRecord,
    board: Pick<IssueBoardRecord, 'id' | 'name'>,
    signal: AbortSignal,
  ): Promise<void> {
    await executeBoardScript({
      orgId,
      run,
      initialIssue,
      board,
      signal,
      issues: this.issues,
      executions: this.executions,
      cwdResolver: this.cwdResolver,
      cancelReason: () => this.cancelReasons.get(run.id),
      cancelled: () => signal.aborted || this.cancelReasons.has(run.id),
      settle: (patch, knownIssue) => this.settle(orgId, run, patch, knownIssue),
      warn: (context, message) => this.logger.warn(context, message),
    });
  }

  private async settle(
    orgId: string,
    run: IssueScriptRun,
    patch: ScriptSettlePatch,
    knownIssue?: IssueRecord,
    emitBus?: boolean,
  ): Promise<IssueScriptRun | undefined> {
    const now = new Date().toISOString();
    let settled: IssueScriptRun | undefined;
    try {
      settled = await this.runs.settle(orgId, run.id, {
        ...patch,
        settledAt: now,
        updatedAt: now,
      });
    } catch (error) {
      this.logger.warn(
        {
          orgId,
          issueId: run.issueId,
          step: run.step,
          error: error instanceof Error ? error.message : String(error),
        },
        'board script settle could not be stored',
      );
      return undefined;
    }
    if (settled === undefined) {
      return undefined;
    }
    await postBoardScriptComment({
      orgId,
      run: settled,
      ...(knownIssue === undefined ? {} : { knownIssue }),
      issues: this.issues,
      comments: this.comments,
      events: this.events,
      logger: this.logger,
    });
    if (emitBus ?? !this.shuttingDown) {
      this.bus.emit(orgId, settled);
    }
    return settled;
  }
}
