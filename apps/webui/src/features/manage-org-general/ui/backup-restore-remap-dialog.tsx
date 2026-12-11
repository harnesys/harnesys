import { useState } from 'react';
import { ApiError } from '@/shared/api/client';
import { browseDirs } from '@/shared/api/host-fs';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';

export interface RemapEntry {
  from: string;
  to: string;
}

export interface RestoreRemapRequest {
  paths: string[];
  archiveId: string | null;
  file?: File;
}

interface RemapErrorBody {
  errorCode?: unknown;
  details?: { paths?: unknown; archiveId?: unknown };
}

export function remapRequestOf(error: unknown, file: File | undefined): RestoreRemapRequest | null {
  if (!(error instanceof ApiError) || error.status !== 409) {
    return null;
  }
  const body = error.body as RemapErrorBody | undefined;
  if (body?.errorCode !== 'EXTERNAL_PATH_REMAP_REQUIRED') {
    return null;
  }
  const paths = Array.isArray(body.details?.paths)
    ? body.details.paths.filter((path): path is string => typeof path === 'string')
    : [];
  if (paths.length === 0) {
    return null;
  }
  const archiveId = typeof body.details?.archiveId === 'string' ? body.details.archiveId : null;
  return { paths, archiveId, ...(file === undefined ? {} : { file }) };
}

export function BackupRemapDialog({
  orgId,
  request,
  busy,
  onClose,
  onSubmit,
}: {
  orgId: string;
  request: RestoreRemapRequest;
  busy: boolean;
  onClose: () => void;
  onSubmit: (entries: RemapEntry[]) => void;
}) {
  const [destinations, setDestinations] = useState<Record<string, string>>(() =>
    Object.fromEntries(request.paths.map((path) => [path, path])),
  );
  const [parentDestination, setParentDestination] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const entries: RemapEntry[] = request.paths.map((from) => ({
      from,
      to: destinations[from] ?? from,
    }));
    const invalid = entries.find((entry) => !isRemapDestination(entry.to));
    if (invalid !== undefined) {
      setError(
        `Destination must be an absolute path without ".." segments: ${invalid.to || '(empty)'}`,
      );
      return;
    }
    const parents = [...new Set(entries.map((entry) => parentPath(entry.to)))];
    try {
      for (const parent of parents) {
        await browseDirs(orgId, { path: parent });
      }
    } catch {
      setError('Every destination needs an existing parent folder on this machine.');
      return;
    }
    setError(null);
    onSubmit(entries);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-2xl" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Choose destination folders</DialogTitle>
          <DialogDescription>
            External source paths from the archive are missing on this machine. Enter a destination
            for each path, or one parent folder for all. Every parent folder must already exist; the
            archive stays staged until the restore succeeds.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <label htmlFor="remap-parent" className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Parent folder for all paths</span>
            <Input
              id="remap-parent"
              value={parentDestination}
              placeholder="/Users/me/projects"
              onChange={(event) => {
                const value = event.target.value;
                setParentDestination(value);
                if (value.trim().length > 0 && isRemapDestination(value)) {
                  setDestinations(
                    Object.fromEntries(
                      request.paths.map((path) => [path, joinParent(value, path)]),
                    ),
                  );
                }
              }}
            />
          </label>
          <div className="flex flex-col gap-3">
            {request.paths.map((path, index) => (
              <label
                key={path}
                htmlFor={`remap-destination-${index}`}
                className="flex flex-col gap-1.5 text-sm"
              >
                <span className="break-all font-mono text-muted-foreground text-xs">{path}</span>
                <Input
                  id={`remap-destination-${index}`}
                  value={destinations[path] ?? path}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDestinations((current) => ({ ...current, [path]: value }));
                  }}
                />
              </label>
            ))}
          </div>
          {error !== null ? <p className="text-destructive text-sm">{error}</p> : null}
        </div>
        <DialogFooter showCloseButton>
          <Button
            type="button"
            disabled={busy}
            data-testid="org-backup-remap-submit"
            onClick={() => {
              void submit();
            }}
          >
            {busy ? 'Restoring...' : 'Restore archive'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function isRemapDestination(path: string): boolean {
  return path.startsWith('/') && !path.split('/').includes('..');
}

function parentPath(path: string): string {
  const index = path.lastIndexOf('/');
  return index <= 0 ? '/' : path.slice(0, index);
}

function joinParent(parent: string, recorded: string): string {
  const name =
    recorded
      .split('/')
      .filter((part) => part.length > 0)
      .at(-1) ?? 'source';
  return parent.endsWith('/') ? `${parent}${name}` : `${parent}/${name}`;
}
