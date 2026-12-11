import { resolve } from 'node:path';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { GitCheckedOutBranch } from '../../domain/source/source-driver.port.ts';

export async function reconcileWorktreePrimary(params: {
  worktrees: RepositoryWorktreePort;
  orgId: string;
  sourceId: string;
  hostId: string;
  observation: readonly GitCheckedOutBranch[];
}): Promise<void> {
  const primary = await params.worktrees.findPrimary(params.orgId, params.sourceId, params.hostId);
  if (!primary) {
    return;
  }
  const entry = params.observation.find(
    (candidate) => resolve(candidate.path) === resolve(primary.path),
  );
  if (!entry?.branch || (entry.branch === primary.branch && entry.head === primary.baseCommit)) {
    return;
  }
  await params.worktrees.upsert({
    ...primary,
    layoutVersion: 2,
    branch: entry.branch,
    baseCommit: entry.head ?? primary.baseCommit,
    updatedAt: new Date().toISOString(),
  });
}
