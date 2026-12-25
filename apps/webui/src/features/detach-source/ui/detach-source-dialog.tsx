import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { deskTerminalsKey } from '@/features/desk';
import { detachOrgAddonSource } from '@/shared/api/addon-sources';
import { projectQueryKey } from '@/shared/api/projects';
import {
  listRepositoryWorktrees,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import { detachSource } from '@/shared/api/sources';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import type { DetachSourceTarget } from '../model/types';

interface DetachSourceSeed {
  orgId: string;
  target: DetachSourceTarget;
}

function detachHint(isAddon: boolean, remote: boolean): string {
  if (isAddon) {
    return 'Only the local mirror can be deleted. The remote cloud folder stays untouched.';
  }
  if (remote) {
    return 'The remote folder is never deleted. Registry rows, index entries, and terminals are removed.';
  }
  return 'Registry rows, index entries, and terminals are removed. Files stay on disk unless you opt in below.';
}

export function DetachSourceDialog({
  onResolve,
  data,
}: DialogComponentProps<boolean, DetachSourceSeed>) {
  const queryClient = useQueryClient();
  const seed = data ?? null;
  const orgId = seed?.orgId ?? '';
  const target = seed?.target ?? null;
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const worktrees = useQuery({
    queryKey: repositoryWorktreesQueryKey(orgId, target?.id ?? ''),
    queryFn: () => listRepositoryWorktrees(orgId, target?.id ?? ''),
    enabled: Boolean(
      orgId &&
        target &&
        target.hasGit === true &&
        target.pathKind !== 'remote' &&
        !target.isDefault,
    ),
    retry: false,
  });
  const remote = target?.distributionKind === 'ssh' || target?.pathKind === 'remote';
  const isAddon = target?.distributionKind === 'addon-cloud';
  const paths = [
    ...(target?.path ? [target.path] : []),
    ...(worktrees.data?.worktrees ?? [])
      .filter((worktree) => !worktree.isPrimary)
      .map((worktree) => worktree.path),
  ];
  const uniquePaths = Array.from(new Set(paths));
  const confirmTarget = target?.path ? basename(target.path) : (target?.name ?? '');
  const needsConfirmation = deleteFiles && !remote && uniquePaths.length > 0;
  const confirmed = !needsConfirmation || confirmation.trim() === confirmTarget;
  const mutation = useMutation({
    mutationFn: async () => {
      if (!target) {
        throw new Error('No source selected');
      }
      const body = {
        deleteFiles: deleteFiles && !remote,
        ...(deleteFiles && !remote ? { confirmedPaths: uniquePaths } : {}),
      };
      if (target.addonId) {
        await detachOrgAddonSource(orgId, target.addonId, target.id, body);
        return;
      }
      await detachSource(orgId, target.id, body);
    },
    onSuccess: async () => {
      if (!target) {
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: projectQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['sources', orgId] }),
        queryClient.invalidateQueries({ queryKey: ['sources', target.id] }),
        queryClient.invalidateQueries({ queryKey: ['orgs', orgId, 'knowledge'] }),
        queryClient.invalidateQueries({ queryKey: deskTerminalsKey }),
        queryClient.invalidateQueries({ queryKey: ['content'] }),
      ]);
      toast.add({ title: isAddon ? 'Add-on source detached' : 'Source detached' });
      onResolve?.(true);
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not detach source');
    },
  });
  if (!target) {
    return null;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Detach <span className="font-medium">{target.name}</span> from this organization?
      </p>
      <p className="text-muted-foreground text-xs">{detachHint(isAddon, remote)}</p>
      {target.isDefault ? (
        <p className="text-destructive text-sm">
          The default source cannot be detached. Choose another default source first.
        </p>
      ) : null}
      {remote ? null : (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={deleteFiles}
            onChange={(event) => {
              setDeleteFiles(event.target.checked);
              setConfirmation('');
            }}
            data-testid="detach-delete-files"
          />
          <span>
            Also delete files from disk
            <span className="block text-muted-foreground text-xs">
              Irreversible. Removes the source root and every stored worktree path listed below.
            </span>
          </span>
        </label>
      )}
      <div className="flex flex-col gap-1 rounded-md border p-2">
        <span className="font-medium text-xs">Paths</span>
        {uniquePaths.length > 0 ? (
          uniquePaths.map((path) => (
            <span key={path} className="break-all font-mono text-xs">
              {path}
            </span>
          ))
        ) : (
          <span className="text-muted-foreground text-xs">Unavailable</span>
        )}
        {worktrees.isPending && !remote && !target.isDefault ? (
          <span className="text-muted-foreground text-xs">Loading worktrees...</span>
        ) : null}
      </div>
      {needsConfirmation ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="detach-confirm" className="text-sm">
            Type <span className="font-mono">{confirmTarget}</span> to confirm deleting files
          </label>
          <Input
            id="detach-confirm"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder={confirmTarget}
            autoComplete="off"
            data-testid="detach-confirm-input"
          />
          <p className="text-muted-foreground text-xs">
            Paths outside the app data directory require this confirmation.
          </p>
        </div>
      ) : null}
      {error ? <SettingsErrorBanner message={error} /> : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={mutation.isPending || target.isDefault || !confirmed}
          onClick={() => {
            setError(null);
            mutation.mutate();
          }}
        >
          <Trash2Icon />
          {mutation.isPending ? 'Detaching...' : 'Detach'}
        </Button>
      </DialogFooter>
    </div>
  );
}

function basename(path: string): string {
  const trimmed = path.trim().replace(/\/+$/, '');
  const parts = trimmed.split('/');
  return parts[parts.length - 1] ?? trimmed;
}
