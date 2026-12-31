import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2Icon } from 'lucide-react';
import { useDeferredValue, useEffect, useState } from 'react';
import { getActiveOrgId } from '@/shared/api/active-org';
import { ApiError } from '@/shared/api/client';
import { revealProjectEntry } from '@/shared/api/files';
import { selfNodeCached } from '@/shared/api/fleet';
import { invalidateGitQueries } from '@/shared/api/git';
import {
  createRepositoryWorktree,
  listRepositoryWorktrees,
  previewRepositoryWorktree,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import { randomUUID } from '@/shared/lib/random-uuid';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { toast } from '@/shared/ui/toast';
import { useBranchCheckout } from '../model/use-branch-checkout';

export interface NewWorktreeDialogData {
  sourceId: string;
  worktreeId?: string;
  scope?: { hostId: string; worktreeId: string };
  from?: string;
  forceNewBranch?: boolean;
}

interface CreateError {
  message: string;
  existingWorktreeId?: string;
}

interface ErrorBody {
  errorCode?: string;
  details?: { worktreeId?: string; occupantPath?: string };
}

export function NewWorktreeDialog({
  onResolve,
  data,
}: DialogComponentProps<string, NewWorktreeDialogData>) {
  const sourceId = data?.sourceId ?? '';
  const orgId = getActiveOrgId();
  const hostId = data?.scope?.hostId ?? selfNodeCached() ?? '';
  const qc = useQueryClient();
  const checkout = useBranchCheckout(sourceId, data?.worktreeId);
  const from = data?.from ?? null;
  const [mode, setMode] = useWorktreeMode({
    from,
    forceNewBranch: data?.forceNewBranch === true,
    branches: checkout.branches,
    pending: checkout.isPending,
  });
  const [createError, setCreateError] = useState<CreateError | null>(null);
  const targetBranch = mode.createBranch ? mode.newBranch.trim() : mode.selectedBranch;
  const startPoint = mode.externalFrom ? from : mode.selectedBranch || null;
  const deferredBranch = useDeferredValue(targetBranch);
  const worktreesQuery = useQuery({
    queryKey: repositoryWorktreesQueryKey(orgId ?? '', sourceId),
    queryFn: () => listRepositoryWorktrees(orgId ?? '', sourceId),
    enabled: Boolean(orgId && sourceId),
  });
  const previewQuery = useQuery({
    queryKey: ['sources', orgId, sourceId, 'worktree-preview', hostId, deferredBranch],
    queryFn: () => previewRepositoryWorktree(sourceId, { hostId, branch: deferredBranch }),
    enabled: Boolean(orgId && hostId && deferredBranch),
    retry: false,
    staleTime: 60000,
  });
  const preview =
    deferredBranch === targetBranch && previewQuery.data?.path ? previewQuery.data.path : null;
  const createMutation = useMutation({
    mutationFn: async () => {
      if (!orgId || !hostId) {
        throw new Error('No active org or host');
      }
      if (!targetBranch) {
        throw new Error('Branch is required');
      }
      return createRepositoryWorktree(orgId, sourceId, {
        hostId,
        operationId: randomUUID(),
        branch: targetBranch,
        createBranch: mode.createBranch,
        ...(mode.createBranch && startPoint ? { from: startPoint } : {}),
      });
    },
    onSuccess: async () => {
      if (orgId) {
        await qc.invalidateQueries({ queryKey: repositoryWorktreesQueryKey(orgId, sourceId) });
      }
      invalidateGitQueries(qc, sourceId);
      toast.add({ title: `Worktree '${targetBranch}' created` });
      onResolve?.(targetBranch);
    },
    onError: (error) => {
      setCreateError(createErrorOf(error));
    },
  });
  const missingStart = mode.createBranch && !startPoint;
  const canCreate = Boolean(
    orgId && hostId && targetBranch && !missingStart && mode.initialized && !checkout.isPending,
  );
  const existingWorktree =
    createError?.existingWorktreeId === undefined
      ? null
      : (worktreesQuery.data?.worktrees.find((row) => row.id === createError.existingWorktreeId) ??
        null);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (canCreate && !createMutation.isPending) {
          setCreateError(null);
          createMutation.mutate();
        }
      }}
    >
      <FieldGroup className="gap-3">
        <WorktreeBranchFields
          from={from}
          branches={checkout.branches}
          mode={mode}
          setMode={setMode}
          missingStart={missingStart}
          onResetError={() => setCreateError(null)}
        />
        {preview ? (
          <p className="rounded-md border bg-muted/40 px-2.5 py-2 text-xs">
            Worktree path: <span className="break-all font-mono">{preview}</span>
          </p>
        ) : null}
        <CreateErrorNotice
          error={createError}
          existing={existingWorktree}
          onOpen={(id) => void revealProjectEntry(sourceId, '', id)}
        />
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canCreate || createMutation.isPending}>
          {createMutation.isPending ? <Loader2Icon className="size-3 animate-spin" /> : null}
          Create worktree
        </Button>
      </DialogFooter>
    </form>
  );
}

interface WorktreeMode extends WorktreeModeState {
  initialized: boolean;
}

interface WorktreeModeState {
  externalFrom: boolean;
  selectedBranch: string;
  createBranch: boolean;
  newBranch: string;
}

function useWorktreeMode(input: {
  from: string | null;
  forceNewBranch: boolean;
  branches: string[];
  pending: boolean;
}): [WorktreeMode, (patch: Partial<WorktreeModeState>) => void] {
  const [initialized, setInitialized] = useState(false);
  const [externalFrom, setExternalFrom] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState(input.from ?? '');
  const [createBranch, setCreateBranch] = useState(input.forceNewBranch || Boolean(input.from));
  const [newBranch, setNewBranch] = useState('');
  useEffect(() => {
    if (initialized || input.pending) {
      return;
    }
    setInitialized(true);
    if (!input.from) {
      return;
    }
    if (input.branches.includes(input.from)) {
      setSelectedBranch(input.from);
      setCreateBranch(input.forceNewBranch);
      setExternalFrom(false);
      return;
    }
    setSelectedBranch('');
    setCreateBranch(true);
    setExternalFrom(true);
  }, [initialized, input.pending, input.branches, input.from, input.forceNewBranch]);
  const update = (patch: Partial<WorktreeModeState>) => {
    if (patch.externalFrom !== undefined) {
      setExternalFrom(patch.externalFrom);
    }
    if (patch.selectedBranch !== undefined) {
      setSelectedBranch(patch.selectedBranch);
    }
    if (patch.createBranch !== undefined) {
      setCreateBranch(patch.createBranch);
    }
    if (patch.newBranch !== undefined) {
      setNewBranch(patch.newBranch);
    }
  };
  return [{ initialized, externalFrom, selectedBranch, createBranch, newBranch }, update];
}

function WorktreeBranchFields({
  from,
  branches,
  mode,
  setMode,
  missingStart,
  onResetError,
}: {
  from: string | null;
  branches: string[];
  mode: WorktreeMode;
  setMode: (patch: Partial<WorktreeModeState>) => void;
  missingStart: boolean;
  onResetError: () => void;
}) {
  const fromExternal = mode.externalFrom && from !== null;
  return (
    <>
      {fromExternal ? (
        <Field>
          <FieldLabel>From</FieldLabel>
          <Input value={from ?? ''} disabled className="font-mono text-xs" />
        </Field>
      ) : (
        <SelectField
          branches={branches}
          value={mode.selectedBranch}
          onChange={(value) => {
            setMode({ selectedBranch: value });
            onResetError();
          }}
        />
      )}
      <div className="flex items-center gap-2">
        <Checkbox
          id="git-worktree-create-branch"
          checked={fromExternal ? true : mode.createBranch}
          disabled={fromExternal}
          onCheckedChange={(value) => {
            setMode({ createBranch: value === true });
            onResetError();
          }}
        />
        <label htmlFor="git-worktree-create-branch" className="text-sm leading-none">
          {createBranchLabel(mode, from)}
        </label>
      </div>
      {mode.createBranch ? (
        <Field>
          <FieldLabel htmlFor="git-worktree-branch-name">New branch name</FieldLabel>
          <Input
            id="git-worktree-branch-name"
            value={mode.newBranch}
            onChange={(event) => {
              setMode({ newBranch: event.target.value });
              onResetError();
            }}
            placeholder="feature/my-branch"
            autoFocus={mode.createBranch}
            disabled={missingStart}
            className="font-mono text-xs"
          />
          {missingStart ? (
            <FieldDescription>Select a branch to create the new branch from.</FieldDescription>
          ) : null}
        </Field>
      ) : null}
    </>
  );
}

function SelectField({
  branches,
  value,
  onChange,
}: {
  branches: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field>
      <FieldLabel>Branch</FieldLabel>
      <Select
        value={value || undefined}
        onValueChange={(next) => {
          if (typeof next === 'string') {
            onChange(next);
          }
        }}
      >
        <SelectTrigger>
          <SelectValue placeholder="Select branch" />
        </SelectTrigger>
        <SelectContent>
          {branches.map((branch) => (
            <SelectItem key={branch} value={branch}>
              {branch}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>
        If the branch is already checked out, create a new branch from it instead.
      </FieldDescription>
    </Field>
  );
}

function createBranchLabel(mode: WorktreeMode, from: string | null): string {
  if (mode.externalFrom && from) {
    return `Create new branch from '${from}'`;
  }
  if (mode.selectedBranch) {
    return `Create new branch from '${mode.selectedBranch}'`;
  }
  return 'Create new branch';
}

function CreateErrorNotice({
  error,
  existing,
  onOpen,
}: {
  error: CreateError | null;
  existing: { id: string; path: string } | null;
  onOpen: (id: string) => void;
}) {
  if (!error) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs">
      <span className="break-all">{error.message}</span>
      {existing ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-all text-muted-foreground">Branch is open in {existing.path}</span>
          <Button type="button" size="xs" variant="outline" onClick={() => onOpen(existing.id)}>
            Open
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function createErrorOf(error: unknown): CreateError {
  if (error instanceof ApiError) {
    const body = error.body as ErrorBody | undefined;
    return {
      message: error.message,
      ...(body?.errorCode === 'BRANCH_IN_USE' && body.details?.worktreeId
        ? { existingWorktreeId: body.details.worktreeId }
        : {}),
    };
  }
  return { message: error instanceof Error ? error.message : 'Unknown error' };
}
