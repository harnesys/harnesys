import {
  checkoutAction,
  checkoutDisabledReason,
  PENDING_REASON,
  pendingState,
  remoteRefFromUpstream,
  remoteState,
  when,
} from './branch-action-helpers';
import type { BranchAction, BranchActionContext, BranchActionGroup } from './branch-action-types';
import { type BranchRef, refLabel } from './branch-tree';

function buildRemoteActions(ref: BranchRef, ctx: BranchActionContext): BranchActionGroup[] {
  const label = refLabel(ref);
  const current = ctx.currentBranch;
  const checkout = checkoutAction(ref, ctx);
  const checkoutReason = checkout.reason ?? PENDING_REASON;
  const checkoutOrPending = checkout.disabled === true || ctx.pending;
  const groups: BranchActionGroup[] = [
    {
      items: [
        checkout,
        { id: 'new-branch', label: `New Branch from '${label}'...`, ...pendingState(ctx) },
      ],
    },
  ];
  if (current) {
    groups[0]?.items.push({
      id: 'checkout-rebase',
      label: `Checkout and Rebase onto '${current}'`,
      ...when(checkoutOrPending, checkoutReason),
    });
  }
  const diffItems: BranchAction[] = [];
  if (current) {
    diffItems.push({
      id: 'compare',
      label: `Compare with '${current}'`,
      ...pendingState(ctx),
    });
  }
  diffItems.push({
    id: 'diff-working',
    label: 'Show Diff with Working Tree',
    ...pendingState(ctx),
  });
  groups.push({ items: diffItems });
  if (current) {
    groups.push({
      items: [
        { id: 'rebase-onto', label: `Rebase '${current}' onto '${label}'`, ...pendingState(ctx) },
        {
          id: 'merge-into-current',
          label: `Merge '${label}' into '${current}'`,
          ...pendingState(ctx),
        },
      ],
    });
  }
  groups.push({
    items: [{ id: 'new-worktree', label: `New Worktree from '${label}'...`, ...pendingState(ctx) }],
  });
  if (current) {
    groups.push({
      items: [
        {
          id: 'pull-rebase',
          label: `Pull into '${current}' Using Rebase`,
          ...pendingState(ctx),
        },
        {
          id: 'pull-merge',
          label: `Pull into '${current}' Using Merge`,
          ...pendingState(ctx),
        },
      ],
    });
  }
  groups.push({
    items: [
      {
        id: 'delete',
        label: 'Delete',
        danger: true,
        ...pendingState(ctx),
        ...remoteState(ctx),
      },
    ],
  });
  return groups;
}

function buildTagActions(
  ref: Extract<BranchRef, { kind: 'tag' }>,
  ctx: BranchActionContext,
): BranchActionGroup[] {
  const checkoutReason = checkoutDisabledReason(ref, ctx);
  const groups: BranchActionGroup[] = [
    {
      items: [
        {
          id: 'checkout',
          label: 'Checkout',
          ...when(checkoutReason !== null, checkoutReason ?? ''),
        },
        { id: 'diff-working', label: 'Show Diff with Working Tree', ...pendingState(ctx) },
      ],
    },
  ];
  if (ctx.currentBranch) {
    groups.push({
      items: [
        {
          id: 'merge-into-current',
          label: `Merge '${ref.name}' into '${ctx.currentBranch}'`,
          ...pendingState(ctx),
        },
      ],
    });
  }
  groups.push({
    items: [
      { id: 'new-worktree', label: `New Worktree from '${ref.name}'...`, ...pendingState(ctx) },
    ],
  });
  groups.push({
    items: [
      {
        id: 'push-tag',
        label: 'Push to origin',
        ...pendingState(ctx),
        ...remoteState(ctx),
      },
    ],
  });
  groups.push({
    items: [{ id: 'delete', label: 'Delete', danger: true, ...pendingState(ctx) }],
  });
  return groups;
}

function updateDisabledReason(
  ctx: BranchActionContext,
  current: boolean,
  upstream: string | null,
): string | null {
  if (ctx.pending) {
    return PENDING_REASON;
  }
  if (!ctx.hasRemote) {
    return 'No remote configured';
  }
  if (!current && !upstream) {
    return 'Branch has no upstream';
  }
  return null;
}

function buildLocalActions(
  ref: Extract<BranchRef, { kind: 'local' }>,
  ctx: BranchActionContext,
): BranchActionGroup[] {
  const current = ref.branch.current;
  const branchName = ref.name;
  const checkoutReason = checkoutDisabledReason(ref, ctx);
  const checkoutUnavailable = checkoutReason !== null || ctx.pending;
  const groups: BranchActionGroup[] = [];
  const firstItems: BranchAction[] = [];
  if (!current && ctx.elsewherePath) {
    firstItems.push({ id: 'open-worktree', label: 'Open Worktree' });
  }
  if (!current) {
    firstItems.push({
      id: 'checkout',
      label: 'Checkout',
      ...when(checkoutReason !== null, checkoutReason ?? ''),
    });
  }
  firstItems.push({
    id: 'new-branch',
    label: `New Branch from '${branchName}'...`,
    ...pendingState(ctx),
  });
  groups.push({ items: firstItems });

  if (!current && ctx.currentBranch) {
    const unavailableReason = checkoutReason ?? PENDING_REASON;
    groups.push({
      items: [
        {
          id: 'checkout-rebase',
          label: `Checkout and Rebase onto '${ctx.currentBranch}'`,
          ...when(checkoutUnavailable, unavailableReason),
        },
        {
          id: 'checkout-update',
          label: 'Checkout and Update',
          ...when(checkoutUnavailable, unavailableReason),
          ...when(!checkoutUnavailable && !ctx.hasRemote, 'No remote configured'),
        },
      ],
    });
    groups.push({
      items: [
        {
          id: 'compare',
          label: `Compare with '${ctx.currentBranch}'`,
          ...pendingState(ctx),
        },
        { id: 'diff-working', label: 'Show Diff with Working Tree', ...pendingState(ctx) },
      ],
    });
    groups.push({
      items: [
        {
          id: 'rebase-onto',
          label: `Rebase '${ctx.currentBranch}' onto '${branchName}'`,
          ...pendingState(ctx),
        },
        {
          id: 'merge-into-current',
          label: `Merge '${branchName}' into '${ctx.currentBranch}'`,
          ...pendingState(ctx),
        },
      ],
    });
  } else if (current) {
    groups.push({
      items: [{ id: 'diff-working', label: 'Show Diff with Working Tree', ...pendingState(ctx) }],
    });
  }
  groups.push({
    items: [
      { id: 'new-worktree', label: `New Worktree from '${branchName}'...`, ...pendingState(ctx) },
    ],
  });

  const upstream = ref.branch.upstream ?? null;
  const updateReason = updateDisabledReason(ctx, current, upstream);
  const updateItems: BranchAction[] = [
    { id: 'update', label: 'Update', ...when(updateReason !== null, updateReason ?? '') },
    { id: 'push', label: 'Push...', ...pendingState(ctx), ...remoteState(ctx) },
  ];
  if (upstream && !ref.branch.gone) {
    const tracked = remoteRefFromUpstream(upstream);
    if (tracked) {
      updateItems.push({
        id: 'tracked-branch',
        label: `Tracked Branch '${upstream}'`,
        submenu: tracked,
      });
    }
  }
  groups.push({ items: updateItems });

  groups.push({
    items: [
      { id: 'rename', label: 'Rename...', ...pendingState(ctx) },
      {
        id: 'delete',
        label: 'Delete',
        danger: true,
        ...pendingState(ctx),
        ...when(current, 'Cannot delete the current branch'),
        ...when(
          !current && ctx.elsewherePath !== null,
          'Branch is checked out in another worktree',
        ),
      },
    ],
  });
  return groups;
}

export function buildBranchActions(ref: BranchRef, ctx: BranchActionContext): BranchActionGroup[] {
  if (ref.kind === 'remote') {
    return buildRemoteActions(ref, ctx);
  }
  if (ref.kind === 'tag') {
    return buildTagActions(ref, ctx);
  }
  return buildLocalActions(ref, ctx);
}
