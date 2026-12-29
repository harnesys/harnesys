import { ExternalLinkIcon, Loader2Icon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useOpenFile } from '@/features/ide';
import type { GitCheckoutScope } from '@/shared/api/git';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { badgeColor, statusLabel } from '../model/source-control';
import { useGitActions } from '../model/use-git-actions';
import { useGitFileChanges } from '../model/use-git-changes';
import { useGitDiscard } from '../model/use-git-discard';
import { SourceControlDiffView } from './source-control-diff-view';

export function SourceControlDiffPage({
  projectId,
  path,
  checkout,
}: {
  projectId: string;
  path: string;
  checkout?: GitCheckoutScope;
}) {
  const [sideBySide, setSideBySide] = useState(true);
  const { files } = useGitFileChanges(projectId, checkout);
  const entry = files.find((file) => file.path === path) ?? null;
  const { stageMutation, unstageMutation } = useGitActions(projectId, checkout);
  const { discard, isPending: discardPending } = useGitDiscard(checkout);
  const openFile = useOpenFile();
  const canOpenFile = entry !== null && entry.status !== 'deleted';
  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-background"
      data-testid="source-control-diff-page"
    >
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1">
        <span className="min-w-0 max-w-full truncate font-mono text-xs" title={path}>
          {path}
        </span>
        {entry ? (
          <span
            className={cn(
              'shrink-0 rounded px-1 py-0.5 font-mono text-[9px] uppercase',
              badgeColor(entry.status),
            )}
          >
            {statusLabel(entry.status)}
          </span>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {entry ? (
            <>
              {entry.unstaged ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={stageMutation.isPending}
                  onClick={() => stageMutation.mutate([entry.path])}
                  data-testid="git-diff-stage"
                >
                  {stageMutation.isPending ? <Loader2Icon className="animate-spin" /> : null}
                  Stage
                </Button>
              ) : null}
              {entry.staged ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={unstageMutation.isPending}
                  onClick={() => unstageMutation.mutate([entry.path])}
                  data-testid="git-diff-unstage"
                >
                  {unstageMutation.isPending ? <Loader2Icon className="animate-spin" /> : null}
                  Unstage
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="text-destructive hover:text-destructive"
                disabled={discardPending}
                onClick={() => {
                  void discard([{ projectId, files: [entry] }]);
                }}
                data-testid="git-diff-discard"
              >
                <Trash2Icon />
                Discard…
              </Button>
              {canOpenFile ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    openFile({
                      source: 'project',
                      projectId,
                      path,
                      ...(checkout ? { worktreeId: checkout.worktreeId } : {}),
                    })
                  }
                  title="Open file in editor"
                >
                  <ExternalLinkIcon />
                  Open
                </Button>
              ) : null}
            </>
          ) : null}
          <div className="ml-1 flex overflow-hidden rounded-md border">
            <ToggleButton active={sideBySide} onClick={() => setSideBySide(true)}>
              Split
            </ToggleButton>
            <ToggleButton active={!sideBySide} onClick={() => setSideBySide(false)}>
              Unified
            </ToggleButton>
          </div>
        </div>
      </div>
      <SourceControlDiffView
        projectId={projectId}
        path={path}
        checkout={checkout}
        sideBySide={sideBySide}
        showHeader={false}
        restage={Boolean(entry?.staged && !entry.unstaged)}
      />
    </div>
  );
}

function ToggleButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'h-6 px-2 text-[10px] transition-colors',
        active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60',
      )}
    >
      {children}
    </button>
  );
}
