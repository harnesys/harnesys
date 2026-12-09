import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import { boardStatusCategory, boardStatusIsClosed } from './issue-rule-support.ts';

export interface StopIssueRunOnCloseDeps {
  executions: IssueExecutionPort;
  runControl: IssueRunControlPort;
  actorDirectory: ActorDirectoryPort;
}

export interface StopIssueRunOnCloseInput {
  orgId: string;
  issue: IssueRecord;
  previousBoard: IssueBoardRecord;
  nextBoard: IssueBoardRecord;
  nextStatusKey: string;
  actorAgentId?: string | null;
  byActorId?: string | null;
  deps: StopIssueRunOnCloseDeps;
}

export async function stopIssueRunOnClose(input: StopIssueRunOnCloseInput): Promise<void> {
  if (
    boardStatusIsClosed(input.previousBoard, input.issue.statusKey) ||
    !boardStatusIsClosed(input.nextBoard, input.nextStatusKey)
  ) {
    return;
  }
  const active = await input.deps.executions.findActiveByIssue(input.orgId, input.issue.id);
  const selfClose =
    active !== null &&
    input.actorAgentId !== undefined &&
    input.actorAgentId !== null &&
    active.agentId === input.actorAgentId;
  if (selfClose && boardStatusCategory(input.nextBoard, input.nextStatusKey) === 'finished') {
    return;
  }
  await input.deps.runControl.stopActiveRun({
    orgId: input.orgId,
    issueId: input.issue.id,
    reason: {
      kind: 'card-closed',
      statusLabel:
        input.nextBoard.statuses.find((status) => status.key === input.nextStatusKey)?.label ??
        input.nextStatusKey,
      actorLabel: await actorLabelOf(
        input.deps.actorDirectory,
        input.orgId,
        input.byActorId ?? null,
      ),
    },
  });
}

async function actorLabelOf(
  actors: ActorDirectoryPort,
  orgId: string,
  actorId: string | null,
): Promise<string | null> {
  if (actorId === null) {
    return null;
  }
  return (await actors.findById(orgId, actorId))?.displayName ?? null;
}
