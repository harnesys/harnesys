import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import type { ScriptCommentMode, ScriptPhase, TriggerScript } from '@harnesys/contracts';
import { runShellProcess } from 'harnesys';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueCommentInsert, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { RunCwdResolverPort } from '../../domain/thread/run-cwd.port.ts';
import {
  boardScriptArgs,
  boardScriptCommentBody,
  boardScriptEnv,
  boardScriptHarnessEnv,
  boardScriptStdin,
  resolveBoardScriptCwd,
} from './board-script-harness.ts';
import { interpretBoardScriptResult } from './board-script-output.ts';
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

interface ScriptSettlePatch {
  outcome: 'completed' | 'failed' | 'timeout' | 'cancelled';
  verdict: string | null;
  exitCode: number | null;
  durationMs: number | null;
  summary: string | null;
  diagnostics: unknown;
  stdoutTail: string | null;
  stderrTail: string | null;
  cwd: string | null;
}

const CAPTURE_CHARS = 64_000;
const COMMENT_TEXT_LIMIT = 500;

@Injectable()
export class BoardScriptRunService implements ModuleDestroyHook {
  private readonly logger: Logger;
  private readonly tasks = new Set<Promise<void>>();
  private readonly controllers = new Set<AbortController>();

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
    const active = await this.runs.listActive(input.orgId, input.issue.id);
    const now = new Date().toISOString();
    const token = input.sourceToken ?? randomUUID();
    const started: IssueScriptRun[] = [];
    for (const request of input.requests) {
      if (active.some((run) => run.step === request.step)) {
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
        started.push(run);
        this.start(input.orgId, run, input.issue, input.board);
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

  async hasActiveGate(orgId: string, issueId: string): Promise<boolean> {
    const active = await this.runs.listActive(orgId, issueId);
    return active.some((run) => run.phase === 'gate');
  }

  async hasBlockingGate(orgId: string, issue: IssueRecord): Promise<boolean> {
    const recent = await this.runs.listByIssue(orgId, issue.id, 10);
    if (recent.some((run) => run.status === 'running' && run.phase === 'gate')) {
      return true;
    }
    const gate = recent.find((run) => run.phase === 'gate' && run.outcome !== null);
    if (gate === undefined || gate.outcome === 'completed') {
      return false;
    }
    if (gate.matchedRuleId !== null || gate.requestedStatus !== issue.statusKey) {
      return false;
    }
    const enteredAt = issue.statusEnteredAt ?? issue.createdAt;
    return gate.createdAt >= enteredAt;
  }

  async drain(): Promise<void> {
    await Promise.allSettled([...this.tasks]);
  }

  async onModuleDestroy(): Promise<void> {
    for (const controller of this.controllers) {
      controller.abort();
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
    this.controllers.add(controller);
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
        this.controllers.delete(controller);
        this.tasks.delete(task);
      });
    this.tasks.add(task);
  }

  private async execute(
    orgId: string,
    run: IssueScriptRun,
    initialIssue: IssueRecord,
    board: Pick<IssueBoardRecord, 'id' | 'name'>,
    signal: AbortSignal,
  ): Promise<void> {
    if (signal.aborted) {
      await this.settle(orgId, run, {
        ...failedPatch('script cancelled'),
        outcome: 'cancelled',
      });
      return;
    }
    const issue = (await this.issues.findById(orgId, initialIssue.id)) ?? initialIssue;
    const cwd = await resolveBoardScriptCwd({
      orgId,
      issue,
      executions: this.executions,
      cwdResolver: this.cwdResolver,
    }).catch((error: unknown) => {
      this.logger.warn(
        { orgId, issueId: issue.id, error: error instanceof Error ? error.message : String(error) },
        'board script workspace resolution failed',
      );
      return null;
    });
    if (cwd === null) {
      await this.settle(
        orgId,
        run,
        failedPatch(
          'workspace unavailable: bind the card to a source folder (issue sourceId) before running a script step',
        ),
        issue,
      );
      return;
    }
    const result = await runShellProcess({
      command: run.script.command,
      ...boardScriptArgs(run.script),
      cwd,
      env: boardScriptEnv(
        run.script.env,
        boardScriptHarnessEnv({ run, orgId, boardId: board.id, issue, cwd }),
      ),
      stdin: boardScriptStdin({
        run,
        orgId,
        issue,
        board,
        workspace: cwd,
        firedAt: new Date().toISOString(),
      }),
      timeoutS: run.script.timeoutS,
      signal,
      captureLimitChars: CAPTURE_CHARS,
    });
    const interpreted = interpretBoardScriptResult({
      facts: result,
      declaredVerdicts: run.verdicts,
    });
    await this.settle(orgId, run, { ...interpreted, cwd });
  }

  private async settle(
    orgId: string,
    run: IssueScriptRun,
    patch: ScriptSettlePatch,
    knownIssue?: IssueRecord,
  ): Promise<void> {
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
      return;
    }
    if (settled === undefined) {
      return;
    }
    await this.postComment(orgId, settled, knownIssue);
    this.bus.emit(orgId, settled);
  }

  private async postComment(
    orgId: string,
    run: IssueScriptRun,
    knownIssue?: IssueRecord,
  ): Promise<void> {
    const outcome = run.outcome ?? 'failed';
    if (run.comment === 'never' || (run.comment === 'on_failure' && outcome === 'completed')) {
      return;
    }
    const issue = knownIssue ?? (await this.issues.findById(orgId, run.issueId));
    if (issue === undefined) {
      return;
    }
    try {
      const record: IssueCommentInsert = {
        id: randomUUID(),
        orgId,
        issueId: run.issueId,
        authorType: 'agent',
        authorAgentId: null,
        authorActorId: null,
        body: boardScriptCommentBody(run),
        createdAt: new Date().toISOString(),
      };
      const comment = await this.comments.insert(record);
      this.events.emit(orgId, {
        type: 'issue',
        issue,
        change: 'comment',
        comment: { id: comment.id, text: comment.body.slice(0, COMMENT_TEXT_LIMIT) },
      });
    } catch (error) {
      this.logger.warn(
        {
          orgId,
          issueId: run.issueId,
          step: run.step,
          error: error instanceof Error ? error.message : String(error),
        },
        'board script comment could not be posted',
      );
    }
  }
}

function failedPatch(summary: string): ScriptSettlePatch {
  return {
    outcome: 'failed',
    verdict: null,
    exitCode: null,
    durationMs: 0,
    summary,
    diagnostics: null,
    stdoutTail: null,
    stderrTail: null,
    cwd: null,
  };
}
