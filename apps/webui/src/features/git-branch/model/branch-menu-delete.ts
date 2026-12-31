import { getActiveOrgId } from '@/shared/api/active-org';
import { selfNodeCached } from '@/shared/api/fleet';
import { deleteGitTag, deleteRemoteGitBranch } from '@/shared/api/git-refs';
import { deleteGitBranch } from '@/shared/api/sources';
import { alert } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';
import type { BranchMenuRuntime, PendingState } from './branch-menu-types';
import type { BranchRef } from './branch-tree';

export async function confirmAndDeleteBranch(
  runtime: BranchMenuRuntime,
  ref: BranchRef,
  target: PendingState,
): Promise<void> {
  runtime.closeSubmenu();
  runtime.onDone?.();
  if (ref.kind === 'local') {
    await deleteLocalBranch(runtime, ref.name, target);
    return;
  }
  if (ref.kind === 'remote') {
    await deleteRemoteBranch(runtime, ref, target);
    return;
  }
  await deleteTag(runtime, ref.name, target);
}

async function deleteLocalBranch(
  runtime: BranchMenuRuntime,
  branch: string,
  target: PendingState,
): Promise<void> {
  const confirmed = await alert.confirm({
    title: `Delete branch '${branch}'?`,
    description: 'The local branch is deleted. Unmerged commits on it will be lost.',
    confirmText: 'Delete',
    variant: 'destructive',
  });
  if (!confirmed) {
    return;
  }
  const orgId = getActiveOrgId();
  const hostId = runtime.scope?.hostId ?? selfNodeCached();
  if (!orgId || !hostId) {
    toast.add({ title: 'Delete branch failed', description: 'No active org or host' });
    return;
  }
  const ok = await runtime.runTask(target, 'Delete branch failed', 'Branch deleted', () =>
    deleteGitBranch(orgId, runtime.sourceId, branch, hostId),
  );
  if (ok) {
    runtime.onDone?.();
  }
}

async function deleteRemoteBranch(
  runtime: BranchMenuRuntime,
  ref: Extract<BranchRef, { kind: 'remote' }>,
  target: PendingState,
): Promise<void> {
  const confirmed = await alert.confirm({
    title: `Delete remote branch '${ref.fullName}'?`,
    description: `Deletes '${ref.name}' on the '${ref.remote}' remote. This affects everyone using the remote.`,
    confirmText: 'Delete on remote',
    variant: 'destructive',
  });
  if (!confirmed) {
    return;
  }
  const ok = await runtime.runTask(
    target,
    'Delete remote branch failed',
    'Remote branch deleted',
    () =>
      deleteRemoteGitBranch(
        runtime.sourceId,
        { remote: ref.remote, branch: ref.name },
        runtime.scope,
      ),
  );
  if (ok) {
    runtime.onDone?.();
  }
}

async function deleteTag(
  runtime: BranchMenuRuntime,
  tag: string,
  target: PendingState,
): Promise<void> {
  const confirmed = await alert.confirm({
    title: `Delete tag '${tag}'?`,
    description: 'The local tag is deleted. Tags already pushed to a remote are not removed.',
    confirmText: 'Delete',
    variant: 'destructive',
  });
  if (!confirmed) {
    return;
  }
  const ok = await runtime.runTask(target, 'Delete tag failed', `Deleted tag '${tag}'`, () =>
    deleteGitTag(runtime.sourceId, tag, runtime.scope),
  );
  if (ok) {
    runtime.onDone?.();
  }
}
