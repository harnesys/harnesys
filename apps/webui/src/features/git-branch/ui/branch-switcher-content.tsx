import { useMutation, useQueryClient } from '@tanstack/react-query';
import { GitBranchIcon, Loader2Icon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { getActiveOrgId } from '@/shared/api/active-org';
import { revealProjectEntry } from '@/shared/api/files';
import { selfNodeCached } from '@/shared/api/fleet';
import { invalidateGitQueries, mergeGitBranch } from '@/shared/api/git';
import { switchWorktreeBranch } from '@/shared/api/repository-worktrees';
import { deleteGitBranch } from '@/shared/api/sources';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';
import { openNewBranchDialog } from '../model/new-branch-dialog';
import { useBranchCheckout } from '../model/use-branch-checkout';
import { BranchSwitcherRowItem } from './branch-switcher-row';

export interface BranchSwitcherContentProps {
  sourceId: string;
  worktreeId?: string;
  currentBranch?: string | null;
  initialBranch?: string;
  onDone?: (branch: string) => void;
}

export function BranchSwitcherContent({
  sourceId,
  worktreeId,
  currentBranch,
  initialBranch,
  onDone,
}: BranchSwitcherContentProps) {
  const qc = useQueryClient();
  const checkout = useBranchCheckout(sourceId, worktreeId);
  const [query, setQuery] = useState(initialBranch ?? '');
  const [releaseConfirmed, setReleaseConfirmed] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const current = checkout.currentBranch ?? currentBranch ?? null;
  const filter = query.trim().toLowerCase();
  const filterBranch = (branch: string) => !filter || branch.toLowerCase().includes(filter);
  const localBranches = checkout.branches.filter(filterBranch);
  const recentBranches = checkout.recentBranches.filter(filterBranch);
  const typedBranch = query.trim();
  const checkoutTyped =
    typedBranch.length > 0 &&
    ![...checkout.branches, ...checkout.recentBranches].some(
      (branch) => branch.toLowerCase() === typedBranch.toLowerCase(),
    );
  const typedElsewhere = typedBranch ? checkout.branchElsewhere(typedBranch) : null;
  const needsRelease = checkout.reservationTitle !== null;
  const blocked = needsRelease && !releaseConfirmed;
  const checkoutMutation = useMutation({
    mutationFn: (branch: string) => {
      if (!checkout.target) {
        throw new Error('Checkout is not ready');
      }
      return switchWorktreeBranch(sourceId, checkout.target.id, {
        branch,
        ...(checkout.target.issueId ? { releaseIssue: true } : {}),
      });
    },
    onSuccess: (_result, branch) => {
      invalidateGitQueries(qc, sourceId);
      onDone?.(branch);
    },
    onError: (error: unknown) => {
      toast.add({
        title: 'Checkout failed',
        description: errorText(error),
        type: 'error',
      });
    },
  });
  const mergeMutation = useMutation({
    mutationFn: (branch: string) => mergeGitBranch(sourceId, branch),
    onSuccess: (_result, branch) => {
      invalidateGitQueries(qc, sourceId);
      toast.add({ title: `Merged '${branch}'` });
    },
    onError: (error: unknown) => {
      toast.add({ title: 'Merge failed', description: errorText(error) });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (branch: string) => {
      const orgId = getActiveOrgId();
      const hostId = selfNodeCached();
      if (!orgId || !hostId) {
        throw new Error('No active org or host');
      }
      return deleteGitBranch(orgId, sourceId, branch, hostId);
    },
    onSuccess: () => {
      invalidateGitQueries(qc, sourceId);
      toast.add({ title: 'Branch deleted' });
    },
    onError: (error: unknown) => {
      toast.add({ title: 'Delete branch failed', description: errorText(error) });
    },
  });
  const runCheckout = (branch: string) => {
    if (!blocked) {
      checkoutMutation.mutate(branch);
    }
  };
  const toggleBranch = (key: string) => {
    setExpandedKey((prev) => (prev === key ? null : key));
    setConfirmKey(null);
  };
  const renderRow = (group: 'recent' | 'local', branch: string) => {
    const key = `${group}:${branch}`;
    const isCurrent = branch === current;
    const elsewhere = checkout.branchElsewhere(branch);
    const deleting = deleteMutation.isPending && deleteMutation.variables === branch;
    return (
      <BranchSwitcherRowItem
        key={key}
        branch={branch}
        current={isCurrent}
        elsewhere={elsewhere}
        checkoutPending={checkoutMutation.isPending && checkoutMutation.variables === branch}
        checkoutDisabled={
          blocked || checkoutMutation.isPending || !checkout.target || Boolean(elsewhere)
        }
        expanded={expandedKey === key}
        confirmingDelete={confirmKey === key}
        deletePending={deleting}
        mergePending={mergeMutation.isPending && mergeMutation.variables === branch}
        onToggle={() => toggleBranch(key)}
        onCheckout={() => runCheckout(branch)}
        onOpenElsewhere={() => {
          if (elsewhere) {
            void revealProjectEntry(sourceId, '', elsewhere.id);
          }
        }}
        onMerge={() => mergeMutation.mutate(branch)}
        onNewBranch={() =>
          void openNewBranchDialog({
            sourceId,
            ...(worktreeId ? { worktreeId } : {}),
            from: branch,
          })
        }
        onRequestDelete={() => setConfirmKey(key)}
        onCancelDelete={() => setConfirmKey(null)}
        onConfirmDelete={() => {
          deleteMutation.mutate(branch);
          setConfirmKey(null);
        }}
      />
    );
  };
  return (
    <div className="flex min-w-0 flex-col">
      <div className="border-border/60 border-b p-2">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search branches"
            autoFocus
            aria-label="Search branches"
            className="h-7 pl-7 text-xs"
          />
        </div>
      </div>
      <div className="max-h-80 overflow-y-auto p-1">
        {checkout.isPending ? (
          <p className="px-2 py-1.5 text-muted-foreground text-xs">Loading branches...</p>
        ) : null}
        {!checkout.isPending && recentBranches.length > 0 ? (
          <div>
            <p className="px-2 pt-1 pb-0.5 font-medium text-[10px] text-muted-foreground uppercase">
              Recent
            </p>
            {recentBranches.map((branch) => renderRow('recent', branch))}
          </div>
        ) : null}
        {!checkout.isPending ? (
          <div>
            <p className="px-2 pt-1 pb-0.5 font-medium text-[10px] text-muted-foreground uppercase">
              Local
            </p>
            {localBranches.length === 0 ? (
              <p className="px-2 py-1.5 text-muted-foreground text-xs">No branches</p>
            ) : (
              localBranches.map((branch) => renderRow('local', branch))
            )}
          </div>
        ) : null}
        {checkoutTyped ? (
          <div>
            {typedElsewhere ? (
              <div className="flex min-w-0 flex-col gap-1 px-2 py-1.5">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                    {typedBranch}
                  </span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 pl-5">
                  <span className="min-w-0 break-all text-[10px] text-muted-foreground">
                    Open in {typedElsewhere.path}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void revealProjectEntry(sourceId, '', typedElsewhere.id)}
                  >
                    Open
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={blocked || checkoutMutation.isPending || !checkout.target}
                  onClick={() => runCheckout(typedBranch)}
                  className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                    Checkout &apos;{typedBranch}&apos;
                  </span>
                  {checkoutMutation.isPending && checkoutMutation.variables === typedBranch ? (
                    <Loader2Icon className="size-3 shrink-0 animate-spin" />
                  ) : null}
                </button>
                <p className="px-2 pb-1 pl-7 text-[10px] text-muted-foreground">
                  Local tracking branch is created when the name exists on the remote.
                </p>
              </>
            )}
          </div>
        ) : null}
      </div>
      {checkout.reservationTitle ? (
        <div className="border-border/60 border-t px-2 py-1.5 text-[11px]">
          <label className="flex items-center gap-2" htmlFor="git-branch-switch-release">
            <Checkbox
              id="git-branch-switch-release"
              checked={releaseConfirmed}
              onCheckedChange={(value) => setReleaseConfirmed(value === true)}
            />
            <span className="min-w-0">
              Release reservation for {checkout.reservationTitle} and switch
            </span>
          </label>
        </div>
      ) : null}
      {checkoutMutation.error ? (
        <p className="border-border/60 border-t px-2 py-1.5 text-[11px] text-destructive">
          Checkout failed: {errorText(checkoutMutation.error)}
        </p>
      ) : null}
      <p className="border-border/60 border-t px-2 py-1.5 text-[10px] text-muted-foreground">
        Files in this checkout may change under running shells. Terminal working directories do not
        move.
      </p>
    </div>
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Request failed';
}
