import type { Logger } from '@harnesys/brix';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import {
  ensureIssueWorktree,
  issueBranchOf,
  shouldAutoCreateWorktree,
  worktreeAutoCreateFailedText,
} from './issue-dispatch-support.ts';

export interface AutoCreateIssueWorktreeDeps {
  sources: SourceRegistryPort;
  worktrees: RepositoryWorktreePort;
  materializations: SourceMaterializationPort;
  machineConfig: MachineConfigPort;
  createIssueWorktree: Pick<CreateIssueWorktreeUseCase, 'start'>;
  events: IssueEventsPort;
  logger: Logger;
}

export async function autoCreateIssueWorktree(
  deps: AutoCreateIssueWorktreeDeps,
  orgId: string,
  issue: IssueRecord,
  enteredStatusKey: string,
): Promise<void> {
  if (!shouldAutoCreateWorktree({ issue, enteredStatusKey })) {
    return;
  }
  const outcome = await ensureIssueWorktree(deps, orgId, issue);
  if (outcome.kind !== 'failed') {
    return;
  }
  const branch = issueBranchOf(issue) ?? '';
  deps.logger.warn(
    { orgId, issueId: issue.id, branch, reason: outcome.reason },
    'worktree auto-create failed',
  );
  deps.events.emit(orgId, {
    type: 'rule-notification',
    boardId: issue.boardId,
    issueId: issue.id,
    text: worktreeAutoCreateFailedText(branch, outcome.reason),
  });
}
