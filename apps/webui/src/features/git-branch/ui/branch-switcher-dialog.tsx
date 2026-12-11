import { useMutation, useQueryClient } from '@tanstack/react-query';
import { GitBranchIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { revealProjectEntry } from '@/shared/api/files';
import { invalidateGitCheckout } from '@/shared/api/git';
import { switchWorktreeBranch } from '@/shared/api/repository-worktrees';
import { cn } from '@/shared/lib/utils';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { FieldError } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';
import { useBranchCheckout } from '../model/use-branch-checkout';

export interface BranchSwitcherDialogData {
  sourceId: string;
  worktreeId?: string;
  currentBranch?: string | null;
  initialBranch?: string;
}

export function BranchSwitcherDialog({
  onResolve,
  data,
}: DialogComponentProps<string, BranchSwitcherDialogData>) {
  const sourceId = data?.sourceId ?? '';
  const qc = useQueryClient();
  const checkout = useBranchCheckout(sourceId, data?.worktreeId);
  const [query, setQuery] = useState(data?.initialBranch ?? '');
  const [releaseConfirmed, setReleaseConfirmed] = useState(false);
  const currentBranch = checkout.currentBranch ?? data?.currentBranch ?? null;
  const filter = query.trim().toLowerCase();
  const branches = filter
    ? checkout.branches.filter((branch) => branch.toLowerCase().includes(filter))
    : checkout.branches;
  const typedBranch = query.trim();
  const checkoutTyped =
    typedBranch.length > 0 &&
    !checkout.branches.some((branch) => branch.toLowerCase() === typedBranch.toLowerCase());
  const typedElsewhere = typedBranch ? checkout.branchElsewhere(typedBranch) : null;
  const needsRelease = checkout.reservationTitle !== null;
  const blocked = needsRelease && !releaseConfirmed;
  const mutation = useMutation({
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
      invalidateGitCheckout(qc, sourceId);
      onResolve?.(branch);
    },
    onError: (error: unknown) => {
      toast.add({
        title: 'Checkout failed',
        description: error instanceof Error ? error.message : 'Request failed',
        type: 'error',
      });
    },
  });
  const runCheckout = (branch: string) => {
    if (!blocked) {
      mutation.mutate(branch);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search branches"
          autoFocus
          aria-label="Search branches"
          className="pl-8"
        />
      </div>
      <div className="max-h-72 overflow-y-auto rounded-md border">
        {checkout.isPending ? (
          <p className="px-2.5 py-2 text-muted-foreground text-xs">Loading branches...</p>
        ) : null}
        {branches.map((branch) => {
          const isCurrent = branch === currentBranch;
          const elsewhere = checkout.branchElsewhere(branch);
          return (
            <div
              key={branch}
              className={cn(
                'flex flex-col gap-0.5 border-b px-2.5 py-2 last:border-b-0',
                isCurrent && 'bg-muted/50',
              )}
            >
              <div className="flex items-center gap-2">
                <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{branch}</span>
                {isCurrent ? (
                  <span className="text-[10px] text-muted-foreground uppercase">Current</span>
                ) : null}
                {!isCurrent && !elsewhere ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={blocked || mutation.isPending || !checkout.target}
                    onClick={() => runCheckout(branch)}
                  >
                    Checkout
                  </Button>
                ) : null}
              </div>
              {elsewhere ? (
                <div className="flex flex-wrap items-center gap-2 pl-[22px]">
                  <span className="min-w-0 break-all text-[11px] text-muted-foreground">
                    Branch is open in {elsewhere.path}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void revealProjectEntry(sourceId, '', elsewhere.id)}
                  >
                    Open
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
        {checkoutTyped ? (
          <div className="flex flex-col gap-0.5 px-2.5 py-2">
            <div className="flex items-center gap-2">
              <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{typedBranch}</span>
              {typedElsewhere ? null : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={blocked || mutation.isPending || !checkout.target}
                  onClick={() => runCheckout(typedBranch)}
                >
                  Checkout
                </Button>
              )}
            </div>
            {typedElsewhere ? (
              <div className="flex flex-wrap items-center gap-2 pl-[22px]">
                <span className="min-w-0 break-all text-[11px] text-muted-foreground">
                  Branch is open in {typedElsewhere.path}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void revealProjectEntry(sourceId, '', typedElsewhere.id)}
                >
                  Open
                </Button>
              </div>
            ) : (
              <span className="pl-[22px] text-[11px] text-muted-foreground">
                Local tracking branch is created when the name exists on the remote.
              </span>
            )}
          </div>
        ) : null}
        {!checkout.isPending && branches.length === 0 && !checkoutTyped ? (
          <p className="px-2.5 py-2 text-muted-foreground text-xs">No branches</p>
        ) : null}
      </div>
      {checkout.reservationTitle ? (
        <div className="flex flex-col gap-1.5 rounded-md border border-status-warn/40 bg-status-warn/10 px-2.5 py-2 text-xs">
          <span>Reserved for {checkout.reservationTitle}</span>
          <label
            className="flex items-center gap-2 font-normal"
            htmlFor="git-branch-switch-release"
          >
            <Checkbox
              id="git-branch-switch-release"
              checked={releaseConfirmed}
              onCheckedChange={(value) => setReleaseConfirmed(value === true)}
            />
            Release the reservation and switch
          </label>
        </div>
      ) : null}
      {mutation.error ? (
        <FieldError>Checkout failed: {errorText(mutation.error)}</FieldError>
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        Files in this checkout may change under running shells. Terminal working directories do not
        move.
      </p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
      </DialogFooter>
    </div>
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Request failed';
}
