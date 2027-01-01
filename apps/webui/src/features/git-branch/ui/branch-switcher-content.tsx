import { SearchIcon } from 'lucide-react';
import { type KeyboardEvent as ReactKeyboardEvent, useMemo, useRef, useState } from 'react';
import { openGitHooksDialog } from '@/features/git-hooks';
import { Input } from '@/shared/ui/input';
import type { BranchActionContext, BranchActionId } from '../model/branch-actions';
import { buildBranchActions } from '../model/branch-actions';
import {
  type BranchRef,
  localRef,
  visibleLocalRefs,
  visibleRemoteRefs,
  visibleTagTree,
} from '../model/branch-tree';
import { useBranchCheckout } from '../model/use-branch-checkout';
import { useBranchMenu } from '../model/use-branch-menu';
import { openAddRemoteDialog } from './add-remote-dialog';
import { BranchMenuFooter } from './branch-menu-footer';
import { BranchMenuTree } from './branch-menu-tree';
import { BranchSecondaryActions } from './branch-secondary-actions';
import { BranchSubmenu } from './branch-submenu';
import { BranchTopActions } from './branch-top-actions';
import { BranchTypedCheckout } from './branch-typed-checkout';

export interface BranchSwitcherContentProps {
  sourceId: string;
  worktreeId?: string;
  currentBranch?: string | null;
  sourceName?: string;
  initialBranch?: string;
  onCommit?: () => void;
  onHistory?: () => void;
  onDone?: (branch?: string) => void;
}

export function BranchSwitcherContent({
  sourceId,
  worktreeId,
  sourceName,
  initialBranch,
  onCommit,
  onHistory,
  onDone,
}: BranchSwitcherContentProps) {
  const checkout = useBranchCheckout(sourceId, worktreeId);
  const menu = useBranchMenu({
    sourceId,
    ...(worktreeId ? { worktreeId } : {}),
    checkout,
    ...(onDone ? { onDone } : {}),
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(initialBranch ?? '');
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const current = checkout.currentBranch;
  const currentUpstream =
    checkout.localBranches.find((branch) => branch.name === current)?.upstream ?? null;
  const localView = useMemo(
    () => visibleLocalRefs(checkout.localBranches, checkout.recentBranchEntries, query),
    [checkout.localBranches, checkout.recentBranchEntries, query],
  );
  const remoteView = useMemo(
    () => visibleRemoteRefs(checkout.remotes, query, currentUpstream),
    [checkout.remotes, query, currentUpstream],
  );
  const tagsTree = useMemo(() => visibleTagTree(checkout.tags, query), [checkout.tags, query]);
  const recentRefs = useMemo(() => localView.recent.map(localRef), [localView.recent]);
  const treeHasItems =
    recentRefs.length > 0 ||
    localView.tree.length > 0 ||
    remoteView.remotes.length > 0 ||
    tagsTree.length > 0;
  const typed = query.trim();
  const checkoutTyped = isTypedCheckout(query, checkout);
  const typedElsewhere = checkoutTyped ? checkout.branchElsewhere(typed) : null;
  const typedBlocked = menu.blockState.checkoutBlocked || menu.pending !== null || !checkout.target;
  const focusRow = (rowKey: string) => {
    requestAnimationFrame(() => {
      const row = rootRef.current?.querySelector<HTMLButtonElement>(
        `[data-git-menu-row="${CSS.escape(rowKey)}"]`,
      );
      row?.focus();
    });
  };
  const closeSubmenuAndFocus = () => {
    const rowKey = menu.submenu?.rowKey;
    menu.closeSubmenu();
    if (rowKey) {
      focusRow(rowKey);
    }
  };
  const updateQuery = (next: string) => {
    setQuery(next);
    menu.closeSubmenu();
  };
  const openHistory = () => {
    menu.closeSubmenu();
    onDone?.();
    onHistory?.();
  };
  const openHooks = () => {
    menu.closeSubmenu();
    onDone?.();
    void openGitHooksDialog({
      sourceId,
      ...(sourceName ? { sourceName } : {}),
      branch: current,
      ...(worktreeId ? { worktreeId } : {}),
      ...(menu.scope ? { scope: menu.scope } : {}),
    });
  };
  const openAddRemote = () => {
    menu.closeSubmenu();
    onDone?.();
    void openAddRemoteDialog(sourceId);
  };
  const actionContext = (ref: BranchRef): BranchActionContext => ({
    currentBranch: current,
    hasRemote: checkout.hasRemote,
    checkoutBlocked: menu.blockState.checkoutBlocked,
    checkoutBlockReason: menu.blockState.checkoutBlockReason,
    elsewherePath: ref.kind === 'local' ? (checkout.branchElsewhere(ref.name)?.path ?? null) : null,
    pending: menu.pending !== null,
  });
  const submenuGroups = menu.submenu
    ? buildBranchActions(menu.submenu.ref, actionContext(menu.submenu.ref))
    : [];
  const pendingActionId =
    menu.submenu && menu.pending && menu.pending.refKey === menu.submenu.ref.key
      ? (menu.pending.actionId as BranchActionId)
      : null;
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('[data-git-submenu-root]')) {
      return;
    }
    if (event.key === 'Escape' && menu.submenu) {
      event.preventDefault();
      event.stopPropagation();
      closeSubmenuAndFocus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    const items = [
      ...(rootRef.current?.querySelectorAll<HTMLButtonElement>(
        '[data-git-menu-item]:not(:disabled)',
      ) ?? []),
    ];
    if (items.length === 0) {
      return;
    }
    event.preventDefault();
    const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex = nextMenuIndex(activeIndex, items.length, event.key === 'ArrowDown' ? 1 : -1);
    items[nextIndex]?.focus();
  };
  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label="Branches and actions"
      data-git-menu-root="true"
      className="flex min-w-0 flex-col"
      onKeyDown={handleKeyDown}
    >
      <div className="shrink-0 border-border/60 border-b p-2">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query.length > 0) {
                event.preventDefault();
                event.stopPropagation();
                updateQuery('');
              }
            }}
            placeholder="Search for branches and actions"
            autoFocus
            aria-label="Search for branches and actions"
            className="h-8 pl-8 text-[13px]"
          />
        </div>
      </div>
      <BranchTopActions
        sourceId={sourceId}
        {...(worktreeId ? { worktreeId } : {})}
        {...(menu.scope ? { scope: menu.scope } : {})}
        query={query}
        hasRemote={checkout.hasRemote}
        hasTarget={checkout.target !== null}
        pending={menu.pending}
        onBeforeAction={() => {
          menu.closeSubmenu();
          onDone?.();
        }}
        onUpdate={menu.updateProject}
        onPush={menu.pushProject}
        onFetch={menu.fetchProject}
        {...(onCommit
          ? {
              onCommit: () => {
                onCommit();
                onDone?.();
              },
            }
          : {})}
      />
      <div
        className="max-h-[min(28rem,70vh)] min-h-0 overflow-y-auto p-1"
        onScroll={menu.closeSubmenu}
      >
        <BranchSecondaryActions
          query={query}
          pending={menu.pending}
          hasRemote={checkout.hasRemote}
          hasTarget={checkout.target !== null}
          {...(onHistory ? { onHistory: openHistory } : {})}
          onOpenHooks={openHooks}
          onStageAll={menu.stageAll}
          onUnstageAll={menu.unstageAll}
          onRefresh={menu.refreshProject}
          onAddRemote={openAddRemote}
        />
        {checkout.isPending ? (
          <p className="px-2 py-1.5 text-[13px] text-muted-foreground">Loading branches...</p>
        ) : null}
        {!checkout.isPending && checkoutTyped ? (
          <BranchTypedCheckout
            sourceId={sourceId}
            typed={typed}
            elsewhere={typedElsewhere}
            blocked={typedBlocked}
            blockedReason={menu.blockState.checkoutBlockReason}
            pending={menu.pending?.refKey === 'typed'}
            onCheckout={() => menu.checkoutTyped(typed)}
          />
        ) : null}
        {!checkout.isPending && (!checkoutTyped || treeHasItems) ? (
          <BranchMenuTree
            sections={{
              recent: recentRefs,
              local: localView.tree,
              remotes: remoteView.remotes,
              tags: tagsTree,
            }}
            query={query}
            collapsedSections={collapsedSections}
            collapsedFolders={collapsedFolders}
            onToggleSection={(key) => {
              menu.closeSubmenu();
              setCollapsedSections((previous) => toggleSet(previous, key));
            }}
            onToggleFolder={(key) => {
              menu.closeSubmenu();
              setCollapsedFolders((previous) => toggleSet(previous, key));
            }}
            selectedRowKey={menu.submenu?.rowKey ?? null}
            pendingRefKey={menu.pending?.refKey ?? null}
            onPrimaryAction={menu.primaryAction}
            onOpenSubmenu={menu.toggleSubmenu}
          />
        ) : null}
      </div>
      <BranchMenuFooter
        blockState={menu.blockState}
        reservationTitle={checkout.reservationTitle}
        onReleaseChange={menu.setReleaseConfirmed}
      />
      {menu.submenu ? (
        <BranchSubmenu
          key={menu.submenu.rowKey}
          anchor={menu.submenu.anchor}
          groups={submenuGroups}
          pendingActionId={pendingActionId}
          onSelect={menu.executeAction}
          resolveSubmenu={(action) =>
            action.submenu
              ? buildBranchActions(action.submenu, actionContext(action.submenu))
              : null
          }
          onClose={closeSubmenuAndFocus}
        />
      ) : null}
    </div>
  );
}

function isTypedCheckout(query: string, checkout: ReturnType<typeof useBranchCheckout>): boolean {
  const typed = query.trim().toLowerCase();
  if (!typed) {
    return false;
  }
  if (checkout.localBranches.some((branch) => branch.name.toLowerCase() === typed)) {
    return false;
  }
  if (checkout.recentBranchEntries.some((branch) => branch.name.toLowerCase() === typed)) {
    return false;
  }
  if (checkout.tags.some((tag) => tag.name.toLowerCase() === typed)) {
    return false;
  }
  return !checkout.remotes.some((remote) =>
    remote.branches.some((branch) => `${remote.name}/${branch.name}`.toLowerCase() === typed),
  );
}

function nextMenuIndex(activeIndex: number, count: number, direction: 1 | -1): number {
  if (activeIndex < 0) {
    return direction > 0 ? 0 : count - 1;
  }
  return (activeIndex + direction + count) % count;
}

function toggleSet(source: Set<string>, key: string): Set<string> {
  const next = new Set(source);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
}
