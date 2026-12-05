import type { Logger } from '@harnesys/brix';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import {
  resolveDispatchSource,
  shouldAutoCreateWorktree,
  worktreeAutoCreateFailedText,
} from './issue-dispatch-support.ts';

export interface AutoCreateIssueWorktreeDeps {
  sources: SourceRegistryPort;
  worktrees: RepositoryWorktreePort;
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
  const source = await resolveDispatchSource(deps.sources, orgId, issue);
  if (source === null || !hasGitVcs(source)) {
    return;
  }
  const branch = issue.branch?.trim() ?? '';
  const active =
    branch !== ''
      ? await deps.worktrees.findActiveByBranch(
          orgId,
          source.id,
          deps.machineConfig.get().id,
          branch,
        )
      : null;
  if (
    !shouldAutoCreateWorktree({
      issue,
      enteredStatusKey,
      hasActiveWorktree: active !== null,
    })
  ) {
    return;
  }
  let settled: Promise<unknown>;
  try {
    const started = await deps.createIssueWorktree.start({ orgId, issueId: issue.id, body: {} });
    settled = started.settled;
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    deps.logger.warn({ orgId, issueId: issue.id, branch, reason }, 'worktree auto-create failed');
    deps.events.emit(orgId, {
      type: 'rule-notification',
      boardId: issue.boardId,
      issueId: issue.id,
      text: worktreeAutoCreateFailedText(branch, reason),
    });
    return;
  }
  settled.catch((error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    deps.logger.warn({ orgId, issueId: issue.id, branch, reason }, 'worktree auto-create failed');
  });
}
