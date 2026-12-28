import type { RepositoryWorktree } from '@harnesys/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { revealProjectEntry } from '@/shared/api/files';
import { createGitBranch, invalidateGitQueries } from '@/shared/api/git';
import { switchWorktreeBranch } from '@/shared/api/repository-worktrees';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { toast } from '@/shared/ui/toast';
import {
  type CreateBranchInput,
  type CreateBranchOutput,
  checkoutCreateFrom,
  createBranchSchema,
  emptyBranch,
} from '../model/git-branch';
import { type BranchCheckoutState, useBranchCheckout } from '../model/use-branch-checkout';

export interface NewBranchDialogData {
  sourceId: string;
  worktreeId?: string;
  from?: string;
}

const COMMIT_TARGET = /^[0-9a-f]{7,40}$/i;
const TRACKED_PREVIEW_LIMIT = 5;

export function NewBranchDialog({
  onResolve,
  data,
}: DialogComponentProps<CreateBranchOutput, NewBranchDialogData>) {
  const sourceId = data?.sourceId ?? '';
  const qc = useQueryClient();
  const checkout = useBranchCheckout(sourceId, data?.worktreeId);
  const form = useForm<CreateBranchInput, unknown, CreateBranchOutput>({
    resolver: zodResolver(createBranchSchema),
    defaultValues: emptyBranch(data?.from),
  });
  const name = form.watch('name');
  const wantsCheckout = form.watch('checkout') === true;
  const [releaseConfirmed, setReleaseConfirmed] = useState(false);
  const elsewhere = name.trim() ? checkout.branchElsewhere(name.trim()) : null;
  const targetBlocker = checkoutTargetBlocker({
    wantsCheckout,
    pending: checkout.isPending,
    hasTarget: checkout.target !== null,
    from: data?.from,
    branches: checkout.branches,
  });
  const hasBlockedChanges = wantsCheckout && checkout.trackedChanges.length > 0;
  const needsRelease = wantsCheckout && checkout.reservationTitle !== null;
  const blocked =
    targetBlocker !== null ||
    hasBlockedChanges ||
    (wantsCheckout && elsewhere !== null) ||
    (needsRelease && !releaseConfirmed);
  const mutation = useMutation({
    mutationFn: async (values: CreateBranchOutput) => {
      if (!values.checkout) {
        await createGitBranch(
          sourceId,
          {
            name: values.name,
            ...(data?.from ? { from: data.from } : {}),
          },
          checkout.target
            ? { hostId: checkout.target.hostId, worktreeId: checkout.target.id }
            : undefined,
        );
        return;
      }
      if (!checkout.target) {
        throw new Error('Checkout is not ready');
      }
      await switchWorktreeBranch(sourceId, checkout.target.id, {
        branch: values.name,
        createFrom: checkoutCreateFrom(data?.from, checkout.currentBranch),
        ...(checkout.target.issueId ? { releaseIssue: true } : {}),
      });
    },
    onSuccess: (_result, values) => {
      invalidateGitQueries(qc, sourceId);
      onResolve?.(values);
    },
    onError: (error: unknown) => {
      toast.add({
        title: 'Create branch failed',
        description: errorMessage(error),
        type: 'error',
      });
    },
  });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
    >
      <FieldGroup>
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="git-branch-name">Branch name</FieldLabel>
              <Input
                {...field}
                id="git-branch-name"
                placeholder="feature/my-branch"
                autoFocus
                aria-invalid={fieldState.invalid || undefined}
              />
              {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
            </Field>
          )}
        />
        {data?.from ? (
          <Field>
            <FieldLabel>From</FieldLabel>
            <Input value={data.from} disabled className="font-mono text-xs" />
          </Field>
        ) : null}
        <Controller
          control={form.control}
          name="checkout"
          render={({ field }) => (
            <div className="flex items-center gap-2 pt-1">
              <Checkbox
                id="git-branch-checkout"
                checked={field.value}
                onCheckedChange={(value) => field.onChange(value === true)}
              />
              <Label htmlFor="git-branch-checkout" className="font-normal text-sm">
                Checkout after create
              </Label>
            </div>
          )}
        />
        {wantsCheckout ? (
          <CheckoutWarnings
            checkout={checkout}
            sourceId={sourceId}
            targetBlocker={targetBlocker}
            hasBlockedChanges={hasBlockedChanges}
            elsewhere={elsewhere}
            releaseConfirmed={releaseConfirmed}
            onReleaseChange={setReleaseConfirmed}
          />
        ) : null}
      </FieldGroup>
      {mutation.error ? <FieldError>{errorMessage(mutation.error)}</FieldError> : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending || blocked}>
          {wantsCheckout ? 'Create and checkout' : 'Create'}
        </Button>
      </DialogFooter>
    </form>
  );
}

interface CheckoutWarningsProps {
  checkout: BranchCheckoutState;
  sourceId: string;
  targetBlocker: string | null;
  hasBlockedChanges: boolean;
  elsewhere: RepositoryWorktree | null;
  releaseConfirmed: boolean;
  onReleaseChange: (value: boolean) => void;
}

function CheckoutWarnings({
  checkout,
  sourceId,
  targetBlocker,
  hasBlockedChanges,
  elsewhere,
  releaseConfirmed,
  onReleaseChange,
}: CheckoutWarningsProps) {
  return (
    <>
      {targetBlocker ? <BlockerText>{targetBlocker}</BlockerText> : null}
      {hasBlockedChanges ? (
        <Blocker>
          <span className="font-medium">Uncommitted tracked changes. Commit first.</span>
          <ul className="max-h-24 overflow-y-auto font-mono text-[11px]">
            {checkout.trackedChanges.slice(0, TRACKED_PREVIEW_LIMIT).map((path) => (
              <li key={path} className="truncate">
                {path}
              </li>
            ))}
          </ul>
          {checkout.trackedChanges.length > TRACKED_PREVIEW_LIMIT ? (
            <span>+{checkout.trackedChanges.length - TRACKED_PREVIEW_LIMIT} more</span>
          ) : null}
        </Blocker>
      ) : null}
      {checkout.hasActiveRun ? (
        <BlockerText>An active run uses this checkout. Stop it before switching.</BlockerText>
      ) : null}
      {elsewhere ? (
        <Blocker>
          <span>Branch is open in {elsewhere.path}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void revealProjectEntry(sourceId, '', elsewhere.id)}
          >
            Open
          </Button>
        </Blocker>
      ) : null}
      {checkout.reservationTitle ? (
        <Blocker>
          <span>Reserved for {checkout.reservationTitle}</span>
          <label className="flex items-center gap-2 font-normal" htmlFor="git-branch-release">
            <Checkbox
              id="git-branch-release"
              checked={releaseConfirmed}
              onCheckedChange={(value) => onReleaseChange(value === true)}
            />
            Release the reservation and switch
          </label>
        </Blocker>
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        Files may change under running shells in this checkout. Terminal working directories do not
        move.
      </p>
    </>
  );
}

function checkoutTargetBlocker(input: {
  wantsCheckout: boolean;
  pending: boolean;
  hasTarget: boolean;
  from?: string;
  branches: string[];
}): string | null {
  if (!input.wantsCheckout) {
    return null;
  }
  if (input.pending) {
    return 'Resolving checkout...';
  }
  if (!input.hasTarget) {
    return 'Prepare this source on this host before creating a branch.';
  }
  if (!input.from || input.branches.includes(input.from)) {
    return null;
  }
  if (COMMIT_TARGET.test(input.from)) {
    return 'A branch created from a commit cannot be checked out here. Uncheck "Checkout after create".';
  }
  return `'${input.from}' is not a local branch. Uncheck "Checkout after create" or pick a branch.`;
}

function Blocker({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-status-warn/40 bg-status-warn/10 px-2.5 py-2 text-xs">
      {children}
    </div>
  );
}

function BlockerText({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-status-warn/40 bg-status-warn/10 px-2.5 py-2 text-xs">
      {children}
    </p>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Request failed';
}
