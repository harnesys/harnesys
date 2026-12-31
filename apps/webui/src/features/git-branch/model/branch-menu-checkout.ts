import { pullGit } from '@/shared/api/git';
import { rebaseGitBranch } from '@/shared/api/git-refs';
import { switchWorktreeBranch } from '@/shared/api/repository-worktrees';
import { toast } from '@/shared/ui/toast';
import type { BranchActionId } from './branch-action-types';
import type { BranchMenuRuntime } from './branch-menu-types';
import { type BranchRef, refLabel } from './branch-tree';

export interface CheckoutOptions {
  actionId?: BranchActionId;
  rebaseOnto?: string;
  updateAfter?: boolean;
  failTitle?: string;
  successTitle?: string;
}

export async function switchBranchTarget(
  runtime: BranchMenuRuntime,
  ref: BranchRef,
  options?: { rebaseOnto?: string; updateAfter?: boolean },
): Promise<string> {
  const target = runtime.checkout.target;
  if (!target) {
    throw new Error('Checkout is not ready');
  }
  const release = target.issueId ? { releaseIssue: true } : {};
  if (ref.kind === 'tag') {
    await switchWorktreeBranch(runtime.sourceId, target.id, {
      branch: ref.name,
      detach: true,
      ...release,
    });
    return ref.name;
  }
  const branchName = ref.name;
  const track =
    ref.kind === 'remote' && !runtime.checkout.branches.includes(ref.name)
      ? ref.fullName
      : undefined;
  await switchWorktreeBranch(runtime.sourceId, target.id, {
    branch: branchName,
    ...(track ? { track } : {}),
    ...release,
  });
  if (options?.rebaseOnto) {
    await rebaseGitBranch(runtime.sourceId, options.rebaseOnto, runtime.scope);
  }
  if (options?.updateAfter) {
    await pullGit(runtime.sourceId, runtime.scope);
  }
  return branchName;
}

export function runCheckoutAction(
  runtime: BranchMenuRuntime,
  ref: BranchRef,
  options?: CheckoutOptions,
): void {
  const actionId = options?.actionId ?? 'checkout';
  void runtime
    .runTask(
      { refKey: ref.key, actionId },
      options?.failTitle ?? 'Checkout failed',
      options?.successTitle ?? `Checked out '${refLabel(ref)}'`,
      () => switchBranchTarget(runtime, ref, options),
    )
    .then((ok) => {
      if (ok) {
        runtime.closeSubmenu();
        runtime.onDone?.(refLabel(ref));
      }
    });
}

export function runTypedCheckout(runtime: BranchMenuRuntime, branch: string): void {
  void runtime
    .runTask(
      { refKey: 'typed', actionId: 'checkout' },
      'Checkout failed',
      `Checked out '${branch}'`,
      async () => {
        const target = runtime.checkout.target;
        if (!target) {
          throw new Error('Checkout is not ready');
        }
        await switchWorktreeBranch(runtime.sourceId, target.id, {
          branch,
          ...(target.issueId ? { releaseIssue: true } : {}),
        });
      },
    )
    .then((ok) => {
      if (ok) {
        runtime.onDone?.(branch);
      }
    });
}

export function notifyTaskError(title: string, error: unknown): void {
  toast.add({
    title,
    description: error instanceof Error ? error.message : 'Request failed',
    type: 'error',
  });
}
