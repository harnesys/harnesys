import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { invalidateGitQueries } from '@/shared/api/git';
import { renameGitBranch } from '@/shared/api/git-refs';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';

export interface RenameBranchDialogData {
  sourceId: string;
  branch: string;
  worktreeId?: string;
  scope?: { hostId: string; worktreeId: string };
}

const INVALID_BRANCH = /[\s~^:?*[\\]/;

function branchNameError(name: string): string | null {
  if (!name.trim()) {
    return 'Branch name required';
  }
  if (name.length > 255) {
    return 'Branch name is too long';
  }
  if (INVALID_BRANCH.test(name) || name.includes('..') || name.includes('//')) {
    return 'Invalid branch name';
  }
  return null;
}

export function RenameBranchDialog({
  onResolve,
  data,
}: DialogComponentProps<string, RenameBranchDialogData>) {
  const sourceId = data?.sourceId ?? '';
  const qc = useQueryClient();
  const [name, setName] = useState(data?.branch ?? '');
  const trimmed = name.trim();
  const error = branchNameError(trimmed);
  const unchanged = trimmed === (data?.branch ?? '');
  const mutation = useMutation({
    mutationFn: async (nextName: string) => {
      if (!data?.branch) {
        throw new Error('Branch is required');
      }
      await renameGitBranch(sourceId, { oldName: data.branch, newName: nextName }, data.scope);
      return nextName;
    },
    onSuccess: (nextName) => {
      invalidateGitQueries(qc, sourceId);
      toast.add({ title: `Renamed to '${nextName}'` });
      onResolve?.(nextName);
    },
    onError: (err: unknown) => {
      toast.add({
        title: 'Rename branch failed',
        description: err instanceof Error ? err.message : 'Request failed',
        type: 'error',
      });
    },
  });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (error || unchanged || mutation.isPending) {
          return;
        }
        mutation.mutate(trimmed);
      }}
    >
      <FieldGroup>
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="git-branch-rename">New branch name</FieldLabel>
          <Input
            id="git-branch-rename"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
            aria-invalid={error ? true : undefined}
            className="font-mono text-xs"
          />
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button type="submit" disabled={Boolean(error) || unchanged || mutation.isPending}>
          Rename
        </Button>
      </DialogFooter>
    </form>
  );
}
