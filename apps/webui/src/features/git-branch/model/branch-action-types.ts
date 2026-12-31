import type { BranchRef } from './branch-tree';

export type BranchActionId =
  | 'open-worktree'
  | 'checkout'
  | 'new-branch'
  | 'checkout-rebase'
  | 'checkout-update'
  | 'compare'
  | 'diff-working'
  | 'rebase-onto'
  | 'merge-into-current'
  | 'new-worktree'
  | 'update'
  | 'push'
  | 'tracked-branch'
  | 'rename'
  | 'delete'
  | 'pull-rebase'
  | 'pull-merge'
  | 'push-tag';

export interface BranchAction {
  id: BranchActionId;
  label: string;
  disabled?: boolean;
  reason?: string;
  danger?: boolean;
  submenu?: BranchRef;
}

export interface BranchActionGroup {
  items: BranchAction[];
}

export interface BranchActionContext {
  currentBranch: string | null;
  hasRemote: boolean;
  checkoutBlocked: boolean;
  checkoutBlockReason?: string | null;
  elsewherePath: string | null;
  pending: boolean;
}
