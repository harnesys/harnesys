import { runShellProcess } from 'harnesys';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import type { RunCwdResolverPort } from '../../domain/thread/run-cwd.port.ts';
import {
  boardScriptArgs,
  boardScriptEnv,
  boardScriptHarnessEnv,
  boardScriptStdin,
  resolveBoardScriptCwd,
} from './board-script-harness.ts';
import { interpretBoardScriptResult } from './board-script-output.ts';
import { cancelledPatch, type ScriptSettlePatch } from './board-script-patches.ts';

const CAPTURE_CHARS = 1_000_000;

export interface BoardScriptExecutionContext {
  orgId: string;
  run: IssueScriptRun;
  initialIssue: IssueRecord;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  signal: AbortSignal;
  issues: IssueRepositoryPort;
  executions: IssueExecutionPort;
  cwdResolver: RunCwdResolverPort;
  cancelReason: () => string | undefined;
  cancelled: () => boolean;
  settle: (
    patch: ScriptSettlePatch,
    knownIssue?: IssueRecord,
  ) => Promise<IssueScriptRun | undefined>;
  warn: (context: Record<string, unknown>, message: string) => void;
}

export async function executeBoardScript(context: BoardScriptExecutionContext): Promise<void> {
  const { orgId, run, initialIssue, board, signal } = context;
  if (context.cancelled()) {
    await context.settle(cancelledPatch(context.cancelReason()));
    return;
  }
  const current = await context.issues.findById(orgId, initialIssue.id);
  if (current === undefined) {
    await context.settle(cancelledPatch('issue deleted'));
    return;
  }
  if (current.archivedAt !== null) {
    await context.settle(cancelledPatch('issue archived'), current);
    return;
  }
  if (run.phase === 'gate' && current.statusKey !== run.requestedStatus) {
    await context.settle(
      cancelledPatch(`card moved from ${run.requestedStatus} to ${current.statusKey}`),
      current,
    );
    return;
  }
  if (context.cancelled()) {
    await context.settle(cancelledPatch(context.cancelReason()), current);
    return;
  }
  const issue = current;
  const cwd = await resolveBoardScriptCwd({
    orgId,
    issue,
    executions: context.executions,
    cwdResolver: context.cwdResolver,
  }).catch((error: unknown) => {
    context.warn(
      { orgId, issueId: issue.id, error: error instanceof Error ? error.message : String(error) },
      'board script workspace resolution failed',
    );
    return null;
  });
  if (context.cancelled()) {
    await context.settle(cancelledPatch(context.cancelReason()), issue);
    return;
  }
  if (cwd === null) {
    await context.settle(
      {
        outcome: 'failed',
        verdict: null,
        exitCode: null,
        durationMs: 0,
        summary:
          'workspace unavailable: bind the card to a source folder (issue sourceId) before running a script step',
        diagnostics: null,
        stdoutTail: null,
        stderrTail: null,
        cwd: null,
      },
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
    facts: context.cancelled() ? { ...result, aborted: true, timedOut: false } : result,
    declaredVerdicts: run.verdicts,
  });
  const reason = interpreted.outcome === 'cancelled' ? context.cancelReason() : undefined;
  await context.settle(
    {
      ...interpreted,
      ...(reason === undefined ? {} : { summary: `script cancelled: ${reason}` }),
      cwd,
    },
    issue,
  );
}
