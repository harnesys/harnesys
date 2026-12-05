import type { SendThreadRunBody, WorkspaceRef } from '@harnesys/contracts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { pickRunnableWorktree } from '../issues/issue-worktree-binding.ts';

export interface WorkspaceIntentDeps {
  issues: IssueRepositoryPort;
  sources: SourceRegistryPort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
}

export async function workspaceIntentOf(
  deps: WorkspaceIntentDeps,
  orgId: string,
  thread: ThreadRecord,
  body: SendThreadRunBody,
): Promise<WorkspaceRef | undefined> {
  if (body.workspaceRef !== undefined) {
    return body.workspaceRef;
  }
  if (thread.kind !== 'issue' || thread.issueId === null || thread.issueId === undefined) {
    return undefined;
  }
  const issue = await deps.issues.findById(orgId, thread.issueId);
  if (!issue) {
    return undefined;
  }
  const sourceId = issue.sourceId ?? (await deps.sources.findManagedWorkspace(orgId))?.id ?? null;
  if (sourceId === null) {
    return undefined;
  }
  const subpath = issue.workspaceSubpath === null ? {} : { subpath: issue.workspaceSubpath };
  const branch = issue.branch?.trim();
  if (!branch) {
    return { kind: 'source', sourceId, ...subpath };
  }
  const active = await deps.worktrees.findActiveByBranch(
    orgId,
    sourceId,
    deps.machineConfig.get().id,
    branch,
  );
  const worktree = active === null ? null : pickRunnableWorktree([active]);
  return worktree
    ? { kind: 'worktree', sourceId, worktreeId: worktree.id, ...subpath }
    : { kind: 'source', sourceId, ...subpath };
}
