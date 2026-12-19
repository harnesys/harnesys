import type { IssueRecord } from '../../domain/issue/issue.ts';
import { scriptGateBlockReason } from './board-script-gate-rules.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';

export async function scriptGateBlocks(
  scripts: BoardScriptRunService | undefined,
  orgId: string,
  issue: IssueRecord,
  started: boolean,
): Promise<string | null> {
  if (!started || scripts === undefined) {
    return null;
  }
  return await scriptGateBlockReason(scripts, orgId, issue);
}
