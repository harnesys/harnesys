import { revealProjectEntry } from '@/shared/api/files';
import { mergeGitBranch, pullGit } from '@/shared/api/git';
import { pushGitRef, rebaseGitBranch, updateGitBranch } from '@/shared/api/git-refs';
import {
  openCompareDialog,
  openNewBranchDialog,
  openNewWorktreeDialog,
  openRenameBranchDialog,
} from './branch-action-dialogs';
import type { BranchAction } from './branch-action-types';
import { runCheckoutAction } from './branch-menu-checkout';
import { confirmAndDeleteBranch } from './branch-menu-delete';
import type { BranchMenuRuntime, PendingState } from './branch-menu-types';
import { type BranchRef, refLabel } from './branch-tree';

export function executeBranchAction(runtime: BranchMenuRuntime, action: BranchAction): void {
  const state = runtime.submenu;
  if (!state) {
    return;
  }
  const ref = state.ref;
  const target: PendingState = { refKey: ref.key, actionId: action.id };
  switch (action.id) {
    case 'open-worktree':
      openWorktree(runtime, ref);
      return;
    case 'checkout':
      runCheckoutAction(runtime, ref);
      return;
    case 'new-branch':
      closeBeforeDialog(runtime);
      void openNewBranchDialog({
        sourceId: runtime.sourceId,
        ...(runtime.worktreeId ? { worktreeId: runtime.worktreeId } : {}),
        from: refLabel(ref),
      });
      return;
    case 'checkout-rebase':
      if (runtime.current) {
        runCheckoutAction(runtime, ref, {
          actionId: 'checkout-rebase',
          rebaseOnto: runtime.current,
          failTitle: 'Checkout and rebase failed',
          successTitle: `Checked out and rebased onto '${runtime.current}'`,
        });
      }
      return;
    case 'checkout-update':
      runCheckoutAction(runtime, ref, {
        actionId: 'checkout-update',
        updateAfter: true,
        failTitle: 'Checkout and update failed',
        successTitle: `Checked out '${refLabel(ref)}' and updated`,
      });
      return;
    case 'compare':
      openCompare(runtime, ref);
      return;
    case 'diff-working':
      closeBeforeDialog(runtime);
      void openCompareDialog({
        sourceId: runtime.sourceId,
        ref: refLabel(ref),
        ...(runtime.scope ? { scope: runtime.scope } : {}),
      });
      return;
    case 'rebase-onto':
    case 'pull-rebase':
      runRebase(runtime, ref, target);
      return;
    case 'merge-into-current':
    case 'pull-merge':
      runMerge(runtime, ref, target);
      return;
    case 'new-worktree':
      openNewWorktree(runtime, ref);
      return;
    case 'update':
      runUpdate(runtime, ref, target);
      return;
    case 'push':
    case 'push-tag':
      runPush(runtime, ref, target);
      return;
    case 'rename':
      openRename(runtime, ref);
      return;
    case 'delete':
      void confirmAndDeleteBranch(runtime, ref, target);
      return;
    default:
      return;
  }
}

function closeBeforeDialog(runtime: BranchMenuRuntime): void {
  runtime.closeSubmenu();
  runtime.onDone?.();
}

function openWorktree(runtime: BranchMenuRuntime, ref: BranchRef): void {
  closeBeforeDialog(runtime);
  if (ref.kind === 'local') {
    const elsewhere = runtime.checkout.branchElsewhere(ref.name);
    if (elsewhere) {
      void revealProjectEntry(runtime.sourceId, '', elsewhere.id);
    }
  }
}

function openCompare(runtime: BranchMenuRuntime, ref: BranchRef): void {
  if (!runtime.current) {
    return;
  }
  closeBeforeDialog(runtime);
  void openCompareDialog({
    sourceId: runtime.sourceId,
    ref: refLabel(ref),
    against: runtime.current,
    ...(runtime.scope ? { scope: runtime.scope } : {}),
  });
}

function openNewWorktree(runtime: BranchMenuRuntime, ref: BranchRef): void {
  closeBeforeDialog(runtime);
  const elsewhere = ref.kind === 'local' ? runtime.checkout.branchElsewhere(ref.name) : null;
  void openNewWorktreeDialog({
    sourceId: runtime.sourceId,
    ...(runtime.worktreeId ? { worktreeId: runtime.worktreeId } : {}),
    ...(runtime.scope ? { scope: runtime.scope } : {}),
    from: refLabel(ref),
    forceNewBranch: ref.kind !== 'local' || ref.name === runtime.current || elsewhere !== null,
  });
}

function openRename(runtime: BranchMenuRuntime, ref: BranchRef): void {
  if (ref.kind !== 'local') {
    return;
  }
  closeBeforeDialog(runtime);
  void openRenameBranchDialog({
    sourceId: runtime.sourceId,
    branch: ref.name,
    ...(runtime.worktreeId ? { worktreeId: runtime.worktreeId } : {}),
    ...(runtime.scope ? { scope: runtime.scope } : {}),
  });
}

function runRebase(runtime: BranchMenuRuntime, ref: BranchRef, target: PendingState): void {
  const label = refLabel(ref);
  void runtime
    .runTask(target, 'Rebase failed', `Rebased onto '${label}'`, () =>
      rebaseGitBranch(runtime.sourceId, label, runtime.scope),
    )
    .then((ok) => {
      if (ok) {
        runtime.closeSubmenu();
        runtime.onDone?.();
      }
    });
}

function runMerge(runtime: BranchMenuRuntime, ref: BranchRef, target: PendingState): void {
  const label = refLabel(ref);
  const current = runtime.current;
  const success = current ? `Merged '${label}' into '${current}'` : `Merged '${label}'`;
  void runtime
    .runTask(target, 'Merge failed', success, () =>
      mergeGitBranch(runtime.sourceId, label, runtime.scope),
    )
    .then((ok) => {
      if (ok) {
        runtime.closeSubmenu();
        runtime.onDone?.();
      }
    });
}

function runUpdate(runtime: BranchMenuRuntime, ref: BranchRef, target: PendingState): void {
  if (ref.kind !== 'local') {
    return;
  }
  const isCurrent = ref.branch.current;
  const task = isCurrent
    ? () => pullGit(runtime.sourceId, runtime.scope)
    : () => updateGitBranch(runtime.sourceId, ref.name, runtime.scope);
  const title = isCurrent ? 'Project updated' : `Updated '${ref.name}'`;
  void runtime.runTask(target, 'Update failed', title, task).then((ok) => {
    if (ok) {
      runtime.closeSubmenu();
      runtime.onDone?.();
    }
  });
}

function runPush(runtime: BranchMenuRuntime, ref: BranchRef, target: PendingState): void {
  if (ref.kind === 'remote') {
    return;
  }
  const tag = ref.kind === 'tag';
  const success = tag ? `Pushed tag '${ref.name}'` : `Pushed '${ref.name}'`;
  void runtime
    .runTask(target, tag ? 'Push tag failed' : 'Push failed', success, () =>
      pushGitRef(runtime.sourceId, runtime.scope, {
        ref: ref.name,
        ...(tag ? { tag: true } : {}),
      }),
    )
    .then((ok) => {
      if (ok) {
        runtime.closeSubmenu();
        runtime.onDone?.();
      }
    });
}
