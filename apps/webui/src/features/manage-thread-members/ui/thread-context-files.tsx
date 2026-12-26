import { DEFAULT_CONTEXT_FILES, type ThreadContextFile } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import type { Thread } from '@/entities/thread';
import { getThreadWorkspacePath, selfNodeCached, updateThreadPolicy } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { FieldDescription, FieldLabel } from '@/shared/ui/field';
import { FileTypeIcon } from '@/shared/ui/icons';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import { FolderBrowserDialog } from '@/widgets/folder-browser';
import { mutateThread } from '../model/thread-members-mutation';

const MAX_CONTEXT_FILES = 20;
const RELATIVE_TOAST = 'Use a path relative to the run root';

/**
 * Stored list, or the default when the thread never edited it. The default is
 * a live fallback: merely opening settings must not pin AGENTS.md into the
 * policy, so materialization happens on the first real edit.
 */
function rowsOf(thread: Thread): ThreadContextFile[] {
  const stored = thread.policy?.contextFiles;
  if (stored === undefined) {
    return DEFAULT_CONTEXT_FILES.map((file) => ({ ...file }));
  }
  return stored.map((file) => ({ ...file }));
}

/**
 * Absolute paths are only accepted when they point inside the run root, and
 * only then are they rewritten as relative. With a profile binding there is no
 * run root to compare against.
 */
function toRelative(raw: string, runRoot: string | null | undefined): string | null {
  const trimmed = raw.trim().replace(/\\/g, '/');
  if (trimmed.length === 0) {
    return null;
  }
  if (!trimmed.startsWith('/')) {
    return trimmed;
  }
  if (!runRoot) {
    return null;
  }
  const root = runRoot.replace(/\/+$/, '');
  if (trimmed === root) {
    return null;
  }
  if (!trimmed.startsWith(`${root}/`)) {
    return null;
  }
  return trimmed.slice(root.length + 1);
}

export function ThreadContextFiles({ thread }: { thread: Thread }) {
  const rows = rowsOf(thread);
  const [browsing, setBrowsing] = useState(false);
  const orgId = thread.orgId ?? '';
  const hostId = selfNodeCached() ?? undefined;
  const workspacePathQuery = useQuery({
    queryKey: ['threads', orgId, thread.id, 'workspace-path', hostId ?? null] as const,
    queryFn: () => getThreadWorkspacePath(orgId, thread.id, hostId),
    enabled: Boolean(orgId),
  });
  const runRoot = workspacePathQuery.data?.path ?? null;

  const save = (next: ThreadContextFile[]) => {
    void mutateThread(() => updateThreadPolicy(thread.id, { contextFiles: next }));
  };

  const replaceAt = (index: number, patch: Partial<ThreadContextFile>) => {
    save(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  };

  const move = (index: number, delta: number) => {
    const target = index + delta;
    const moved = rows[index];
    const swapped = rows[target];
    if (!moved || !swapped) {
      return;
    }
    const next = [...rows];
    next[index] = swapped;
    next[target] = moved;
    save(next);
  };

  const addPath = (raw: string) => {
    const relative = toRelative(raw, runRoot);
    if (relative === null) {
      toast.add({ title: RELATIVE_TOAST, description: raw.trim() || undefined });
      return;
    }
    if (rows.length >= MAX_CONTEXT_FILES) {
      toast.add({ title: `At most ${MAX_CONTEXT_FILES} context files` });
      return;
    }
    if (rows.some((row) => row.path === relative)) {
      toast.add({ title: 'That file is already in the list', description: relative });
      return;
    }
    save([...rows, { path: relative, enabled: true }]);
  };

  return (
    <section className="space-y-2">
      <FieldLabel>Context files</FieldLabel>
      <FieldDescription>
        Injected into the system prompt of every run, earlier files winning on conflict.
      </FieldDescription>
      <div className="flex flex-col gap-1" data-testid="thread-context-files">
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            None. This thread runs without project rules.
          </p>
        ) : null}
        {rows.map((row, index) => (
          <div key={row.path} className="flex items-center gap-1">
            <span className="inline-flex shrink-0" aria-hidden="true">
              <FileTypeIcon name={row.path} size="sm" />
            </span>
            <span
              className="min-w-0 flex-1 truncate font-mono text-xs"
              title={row.path}
              data-testid="thread-context-file-path"
            >
              {row.path}
            </span>
            <Switch
              aria-label={`Inject ${row.path}`}
              size="sm"
              checked={row.enabled}
              onCheckedChange={(checked) => replaceAt(index, { enabled: checked })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${row.path} up`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${row.path} down`}
              disabled={index === rows.length - 1}
              onClick={() => move(index, 1)}
            >
              <ArrowDownIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${row.path}`}
              onClick={() => save(rows.filter((_, at) => at !== index))}
            >
              <XIcon />
            </Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 min-h-0 w-full justify-start gap-2 border-dashed bg-transparent py-0 text-xs text-muted-foreground hover:bg-muted/30 hover:text-foreground"
        disabled={!thread.orgId}
        data-testid="thread-context-file-add-browse"
        onClick={() => setBrowsing(true)}
      >
        <PlusIcon className="size-3.5" />
        Add file
      </Button>
      {runRoot ? null : <FieldDescription>Paths are relative to the run root.</FieldDescription>}
      {browsing ? (
        <FolderBrowserDialog
          {...(thread.orgId ? { orgId: thread.orgId } : {})}
          {...(runRoot ? { initialPath: runRoot } : {})}
          files
          onResolve={(path) => {
            setBrowsing(false);
            if (path) {
              addPath(path);
            }
          }}
        />
      ) : null}
    </section>
  );
}
