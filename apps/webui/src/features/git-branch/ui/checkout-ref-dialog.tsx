import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, Loader2Icon, SearchIcon, TagIcon } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { invalidateGitQueries } from '@/shared/api/git';
import { switchWorktreeBranch } from '@/shared/api/repository-worktrees';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';
import { useBranchCheckout } from '../model/use-branch-checkout';

export interface CheckoutRefDialogData {
  sourceId: string;
  worktreeId?: string;
  initialRef?: string;
}

export function CheckoutRefDialog({
  onResolve,
  data,
}: DialogComponentProps<string, CheckoutRefDialogData>) {
  const sourceId = data?.sourceId ?? '';
  const qc = useQueryClient();
  const checkout = useBranchCheckout(sourceId, data?.worktreeId);
  const [ref, setRef] = useState(data?.initialRef ?? '');
  const [releaseConfirmed, setReleaseConfirmed] = useState(false);
  const [filter, setFilter] = useState('');
  const trimmed = ref.trim();
  const needsRelease = checkout.reservationTitle !== null;
  const blocked =
    (needsRelease && !releaseConfirmed) ||
    checkout.trackedChanges.length > 0 ||
    checkout.hasActiveRun ||
    checkout.isPending ||
    !checkout.target ||
    trimmed.length === 0;
  const tags = useMemo(() => {
    const query = filter.trim().toLowerCase();
    return checkout.tags.filter((tag) => !query || tag.name.toLowerCase().includes(query));
  }, [checkout.tags, filter]);
  const mutation = useMutation({
    mutationFn: async (targetRef: string) => {
      if (!checkout.target) {
        throw new Error('Checkout is not ready');
      }
      return switchWorktreeBranch(sourceId, checkout.target.id, {
        branch: targetRef,
        detach: true,
        ...(checkout.target.issueId ? { releaseIssue: true } : {}),
      });
    },
    onSuccess: (_result, targetRef) => {
      invalidateGitQueries(qc, sourceId);
      toast.add({ title: `Checked out '${targetRef}'` });
      onResolve?.(targetRef);
    },
    onError: (err: unknown) => {
      toast.add({
        title: 'Checkout failed',
        description: err instanceof Error ? err.message : 'Request failed',
        type: 'error',
      });
    },
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!blocked && !mutation.isPending) {
          mutation.mutate(trimmed);
        }
      }}
    >
      <FieldGroup className="gap-2">
        <Field>
          <FieldLabel htmlFor="git-checkout-ref">Tag or revision</FieldLabel>
          <Input
            id="git-checkout-ref"
            value={ref}
            onChange={(event) => setRef(event.target.value)}
            placeholder="v1.0.0 or commit SHA"
            autoFocus
            className="font-mono text-xs"
          />
        </Field>
        {checkout.tags.length > 0 ? (
          <div className="flex min-h-0 flex-col gap-1.5">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Filter tags"
                aria-label="Filter tags"
                className="h-7 pl-7 text-xs"
              />
            </div>
            <div className="max-h-56 overflow-y-auto rounded-md border p-1">
              {tags.length === 0 ? (
                <p className="px-2 py-1.5 text-muted-foreground text-xs">No tags</p>
              ) : (
                tags.map((tag) => (
                  <button
                    key={tag.name}
                    type="button"
                    onClick={() => setRef(tag.name)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
                  >
                    <TagIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                      {tag.name}
                    </span>
                    {ref.trim() === tag.name ? (
                      <CheckIcon className="size-3 shrink-0 text-muted-foreground" />
                    ) : null}
                  </button>
                ))
              )}
            </div>
          </div>
        ) : null}
      </FieldGroup>
      {checkout.trackedChanges.length > 0 ? (
        <WarningText>
          Uncommitted tracked changes. Commit or discard changes before switching.
        </WarningText>
      ) : null}
      {checkout.hasActiveRun ? (
        <WarningText>An active run uses this checkout. Stop it before switching.</WarningText>
      ) : null}
      {checkout.reservationTitle ? (
        <label className="flex items-center gap-2 text-xs" htmlFor="git-checkout-ref-release">
          <Checkbox
            id="git-checkout-ref-release"
            checked={releaseConfirmed}
            onCheckedChange={(value) => setReleaseConfirmed(value === true)}
          />
          <span className="min-w-0">
            Release reservation for {checkout.reservationTitle} and switch
          </span>
        </label>
      ) : null}
      {mutation.error ? <FieldError>{errorText(mutation.error)}</FieldError> : null}
      <p className="text-[11px] text-muted-foreground">
        Checkout creates a detached HEAD. Files in this checkout may change under running shells.
        Terminal working directories do not move.
      </p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button type="submit" disabled={blocked || mutation.isPending}>
          {mutation.isPending ? <Loader2Icon className="size-3 animate-spin" /> : null}
          Checkout
        </Button>
      </DialogFooter>
    </form>
  );
}

function WarningText({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-status-warn/40 bg-status-warn/10 px-2.5 py-2 text-xs">
      {children}
    </p>
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Request failed';
}
