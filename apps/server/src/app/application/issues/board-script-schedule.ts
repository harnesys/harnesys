import type { Logger } from '@harnesys/brix';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { EngineScriptRun } from '../../domain/issue/rule-engine.types.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';

export async function gateScriptRequested(
  scripts: BoardScriptRunService | undefined,
  orgId: string,
  issueId: string,
  scriptRuns: readonly EngineScriptRun[],
  statusKey?: string,
): Promise<boolean> {
  if (scriptRuns.some((run) => run.phase === 'gate')) {
    return true;
  }
  return scripts !== undefined && (await scripts.hasActiveGate(orgId, issueId, statusKey));
}

export async function scheduleResolvedScripts(input: {
  scripts: BoardScriptRunService | undefined;
  orgId: string;
  issue: IssueRecord;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  resolved: Pick<ResolvedFire, 'scriptRuns'>;
  sourceToken?: string;
  log: Logger;
}): Promise<void> {
  if (input.scripts === undefined || input.resolved.scriptRuns.length === 0) {
    return;
  }
  try {
    await input.scripts.schedule({
      orgId: input.orgId,
      issue: input.issue,
      board: input.board,
      requests: input.resolved.scriptRuns.map((run) => ({
        ruleId: run.ruleId,
        step: run.step,
        script: run.script,
        verdicts: run.verdicts,
        phase: run.phase,
        comment: run.comment,
      })),
      ...(input.sourceToken === undefined ? {} : { sourceToken: input.sourceToken }),
    });
  } catch (error) {
    input.log.warn(
      {
        orgId: input.orgId,
        issueId: input.issue.id,
        error: error instanceof Error ? error.message : String(error),
      },
      'board script steps could not be scheduled',
    );
  }
}
