import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';

export async function scriptGateBlocks(
  scripts: BoardScriptRunService | undefined,
  orgId: string,
  issue: IssueRecord,
  started: boolean,
): Promise<boolean> {
  if (!started || scripts === undefined) {
    return false;
  }
  return await scripts.hasBlockingGate(orgId, issue);
}
