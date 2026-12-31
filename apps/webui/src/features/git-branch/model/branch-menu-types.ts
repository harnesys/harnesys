import type { GitCheckoutScope } from '@/shared/api/git';
import type { BranchActionId } from './branch-action-types';
import type { BranchRef } from './branch-tree';
import type { BranchCheckoutState } from './use-branch-checkout';

export interface SubmenuState {
  ref: BranchRef;
  rowKey: string;
  anchor: DOMRect;
}

export interface PendingState {
  refKey: string;
  actionId: BranchActionId | string;
}

export interface BranchMenuRuntime {
  sourceId: string;
  worktreeId?: string;
  scope?: GitCheckoutScope;
  checkout: BranchCheckoutState;
  current: string | null;
  submenu: SubmenuState | null;
  onDone?: (branch?: string) => void;
  runTask: (
    target: PendingState,
    failTitle: string,
    successTitle: string | null,
    task: () => Promise<unknown>,
  ) => Promise<boolean>;
  closeSubmenu: () => void;
}
