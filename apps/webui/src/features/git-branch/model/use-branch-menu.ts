import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  fetchGit,
  invalidateGitQueries,
  pullGit,
  pushGit,
  stageGit,
  unstageGit,
} from '@/shared/api/git';
import { toast } from '@/shared/ui/toast';
import type { BranchAction } from './branch-action-types';
import { notifyTaskError, runCheckoutAction, runTypedCheckout } from './branch-menu-checkout';
import { executeBranchAction } from './branch-menu-execute';
import type { BranchMenuRuntime, PendingState, SubmenuState } from './branch-menu-types';
import { type BranchRef } from './branch-tree';
import type { BranchCheckoutState } from './use-branch-checkout';

export interface BranchMenuBlockState {
  needsRelease: boolean;
  dirtyBlocked: boolean;
  activeRunBlocked: boolean;
  releaseBlocked: boolean;
  checkoutBlocked: boolean;
  checkoutBlockReason: string | null;
  releaseConfirmed: boolean;
}

export function useBranchMenu(input: {
  sourceId: string;
  worktreeId?: string;
  checkout: BranchCheckoutState;
  onDone?: (branch?: string) => void;
}) {
  const { sourceId, worktreeId, checkout, onDone } = input;
  const qc = useQueryClient();
  const [pending, setPending] = useState<PendingState | null>(null);
  const [submenu, setSubmenu] = useState<SubmenuState | null>(null);
  const [releaseState, setReleaseState] = useState({
    title: checkout.reservationTitle,
    confirmed: false,
  });
  if (releaseState.title !== checkout.reservationTitle) {
    setReleaseState({ title: checkout.reservationTitle, confirmed: false });
  }
  const releaseConfirmed = releaseState.confirmed;
  const setReleaseConfirmed = (value: boolean) =>
    setReleaseState({ title: checkout.reservationTitle, confirmed: value });
  const current = checkout.currentBranch;
  const scope = checkout.target
    ? { hostId: checkout.target.hostId, worktreeId: checkout.target.id }
    : undefined;
  const needsRelease = checkout.reservationTitle !== null;
  const dirtyBlocked = checkout.trackedChanges.length > 0;
  const activeRunBlocked = checkout.hasActiveRun;
  const releaseBlocked = needsRelease && !releaseConfirmed;
  const checkoutBlockReason = blockReason({
    hasTarget: checkout.target !== null,
    releaseBlocked,
    dirtyBlocked,
    activeRunBlocked,
  });
  const checkoutBlocked = checkoutBlockReason !== null;
  const closeSubmenu = () => setSubmenu(null);
  const runTask = async (
    target: PendingState,
    failTitle: string,
    successTitle: string | null,
    task: () => Promise<unknown>,
  ): Promise<boolean> => {
    if (pending) {
      return false;
    }
    setPending(target);
    try {
      await task();
      invalidateGitQueries(qc, sourceId);
      if (successTitle) {
        toast.add({ title: successTitle });
      }
      return true;
    } catch (error) {
      notifyTaskError(failTitle, error);
      return false;
    } finally {
      setPending(null);
    }
  };
  const runtime: BranchMenuRuntime = {
    sourceId,
    ...(worktreeId ? { worktreeId } : {}),
    ...(scope ? { scope } : {}),
    checkout,
    current,
    submenu,
    ...(onDone ? { onDone } : {}),
    runTask,
    closeSubmenu,
  };
  const toggleSubmenu = (ref: BranchRef, rowKey: string, anchor: DOMRect) => {
    setSubmenu((previous) => (previous?.rowKey === rowKey ? null : { ref, rowKey, anchor }));
  };
  const ensureCleanStart = (action: BranchAction): void => {
    const state = submenu;
    if (!state) {
      return;
    }
    executeBranchAction(runtime, action);
  };
  const primaryAction = (ref: BranchRef, rowKey: string, anchor: DOMRect) => {
    if (pending) {
      return;
    }
    const elsewhere = ref.kind === 'local' ? checkout.branchElsewhere(ref.name) : null;
    if ((ref.kind === 'local' && ref.branch.current) || elsewhere || checkoutBlocked) {
      toggleSubmenu(ref, rowKey, anchor);
      return;
    }
    closeSubmenu();
    runCheckoutAction(runtime, ref, {
      actionId: 'checkout',
      ...(ref.kind === 'tag' ? { successTitle: `Checked out tag '${ref.name}'` } : {}),
    });
  };
  const runTop = (
    actionId: string,
    failTitle: string,
    successTitle: string,
    task: () => Promise<unknown>,
  ) => {
    void runTask({ refKey: 'top', actionId }, failTitle, successTitle, task).then((ok) => {
      if (ok) {
        onDone?.();
      }
    });
  };
  const updateProject = () =>
    runTop('update-project', 'Update failed', 'Project updated', () => pullGit(sourceId, scope));
  const pushProject = () => runTop('push', 'Push failed', 'Pushed', () => pushGit(sourceId, scope));
  const fetchProject = () =>
    runTop('fetch', 'Fetch failed', 'Fetched from remote', () => fetchGit(sourceId, scope));
  const stageAll = () =>
    runTop('stage-all', 'Stage failed', 'Staged all', () => stageGit(sourceId, [], scope));
  const unstageAll = () =>
    runTop('unstage-all', 'Unstage failed', 'Unstaged all', () => unstageGit(sourceId, [], scope));
  const refreshProject = () => {
    invalidateGitQueries(qc, sourceId);
    toast.add({ title: 'Refreshed' });
    onDone?.();
  };
  const checkoutTyped = (branch: string) => runTypedCheckout(runtime, branch);
  const blockState: BranchMenuBlockState = {
    needsRelease,
    dirtyBlocked,
    activeRunBlocked,
    releaseBlocked,
    checkoutBlocked,
    checkoutBlockReason,
    releaseConfirmed,
  };
  return {
    pending,
    submenu,
    setSubmenu,
    closeSubmenu,
    toggleSubmenu,
    executeAction: ensureCleanStart,
    primaryAction,
    updateProject,
    pushProject,
    fetchProject,
    stageAll,
    unstageAll,
    refreshProject,
    checkoutTyped,
    setReleaseConfirmed,
    scope,
    current,
    blockState,
  };
}

function blockReason(input: {
  hasTarget: boolean;
  releaseBlocked: boolean;
  dirtyBlocked: boolean;
  activeRunBlocked: boolean;
}): string | null {
  if (!input.hasTarget) {
    return 'Checkout is not ready';
  }
  if (input.releaseBlocked) {
    return 'Confirm the reservation release first';
  }
  if (input.dirtyBlocked) {
    return 'Commit or discard tracked changes before switching';
  }
  if (input.activeRunBlocked) {
    return 'An active run uses this checkout. Stop it before switching.';
  }
  return null;
}
