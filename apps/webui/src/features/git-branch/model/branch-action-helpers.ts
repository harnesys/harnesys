import type { BranchAction, BranchActionContext } from './branch-action-types';
import { type BranchRef, splitRemoteRef } from './branch-tree';

export const PENDING_REASON = 'Another git operation is running';

export function when(condition: boolean, reason: string): Partial<BranchAction> {
  return condition ? { disabled: true, reason } : {};
}

export function pendingState(ctx: BranchActionContext): Partial<BranchAction> {
  return when(ctx.pending, PENDING_REASON);
}

export function remoteState(ctx: BranchActionContext): Partial<BranchAction> {
  return when(!ctx.hasRemote, 'No remote configured');
}

export function checkoutDisabledReason(ref: BranchRef, ctx: BranchActionContext): string | null {
  if (ctx.pending) {
    return PENDING_REASON;
  }
  if (ref.kind === 'local' && ref.branch.current) {
    return 'Already on this branch';
  }
  if (ctx.checkoutBlocked) {
    return ctx.checkoutBlockReason ?? 'Checkout is not available';
  }
  if (ref.kind === 'local' && ctx.elsewherePath) {
    return `Branch is open in ${ctx.elsewherePath}`;
  }
  return null;
}

export function checkoutAction(ref: BranchRef, ctx: BranchActionContext): BranchAction {
  const reason = checkoutDisabledReason(ref, ctx);
  return { id: 'checkout', label: 'Checkout', ...when(reason !== null, reason ?? '') };
}

export function remoteRefFromUpstream(upstream: string): BranchRef | null {
  const parsed = splitRemoteRef(upstream);
  if (!parsed) {
    return null;
  }
  return {
    key: `remote:${upstream}`,
    kind: 'remote',
    remote: parsed.remote,
    name: parsed.branch,
    fullName: upstream,
  };
}
