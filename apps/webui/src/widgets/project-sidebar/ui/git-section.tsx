import { ChevronRightIcon, GitBranchIcon, Undo2Icon, XIcon } from 'lucide-react';
import { type MouseEvent, useState } from 'react';
import { useIdeStore } from '@/features/ide';
import { useStudioNavigation } from '@/shared/config/navigation';
import { gitStatusColorClass, useGitStatusColors } from '@/shared/lib/git-status-colors';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { FolderTypeIcon } from '@/shared/ui/icons';
import { SidebarRow, SidebarRowTitle } from '@/shared/ui/sidebar-row';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { type GitFileRow, type GitProjectChanges, useGitChanges } from '../model/use-git-changes';
import { type GitRevertTarget, useGitRevert } from '../model/use-git-revert';
import { gitFileStatusLabel } from './git-file-decorations';
import { GitSectionMenu } from './git-menu';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';

const ROW_KEY_SEPARATOR = '\u0000';

function rowKey(projectId: string, path: string): string {
  return `${projectId}${ROW_KEY_SEPARATOR}${path}`;
}

export function GitSection() {
  const changes = useGitChanges();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const { revert, isPending: revertPending } = useGitRevert();
  const query = useSectionSearchStore((state) => state.queries.git);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const visibleChanges = changes
    .map((entry) => ({
      entry,
      files: entry.files.filter((file) =>
        matchesSectionSearch(query, entry.project.name, file.path),
      ),
    }))
    .filter(({ files }) => files.length > 0)
    .map(({ entry, files }) => ({ ...entry, files }));
  const showFolders = visibleChanges.length > 1;
  const toggleExpanded = (projectId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) {
        next.delete(projectId);
      } else {
        next.add(projectId);
      }
      return next;
    });
  };
  const selectRow = (projectId: string, path: string, event: MouseEvent) => {
    const key = rowKey(projectId, path);
    setSelected((prev) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) {
        const next = new Set(prev);
        if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
        }
        return next;
      }
      return prev.size === 1 && prev.has(key) ? prev : new Set([key]);
    });
  };
  const selectedTargets: GitRevertTarget[] = [];
  for (const entry of visibleChanges) {
    const files = entry.files.filter((file) => selected.has(rowKey(entry.project.id, file.path)));
    if (files.length > 0) {
      selectedTargets.push({ projectId: entry.project.id, files });
    }
  }
  const selectedCount = selectedTargets.reduce((total, target) => total + target.files.length, 0);
  const revertTargets = async (targets: GitRevertTarget[]) => {
    const reverted = await revert(targets);
    if (!reverted) {
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      for (const target of targets) {
        for (const file of target.files) {
          next.delete(rowKey(target.projectId, file.path));
        }
      }
      return next;
    });
  };
  return (
    <div className="flex w-max min-w-full flex-col gap-0.5 group-data-[collapsible=icon]:hidden">
      <SectionSearch
        value={query}
        onValueChange={(value) => setQuery('git', value)}
        label="Search git changes"
        testId="git-search"
      />
      {changes.length === 0 ? (
        <SidebarEmpty
          title="No changes"
          hint="Your working tree is clean."
          icon={GitBranchIcon}
          testId="git-empty"
        />
      ) : (
        <>
          {isSearchableQuery(query) && visibleChanges.length === 0 ? (
            <SectionSearchEmpty onClear={() => setQuery('git', '')} testId="git-search-empty" />
          ) : null}
          {selectedCount > 0 ? (
            <div className="flex items-center gap-1 rounded-md px-1 py-0.5">
              <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                {selectedCount} selected
              </span>
              <Button
                variant="ghost"
                size="xs"
                className="ml-auto text-[11px] text-muted-foreground"
                onClick={() => setSelected(new Set())}
              >
                <XIcon className="size-3" />
                Clear
              </Button>
              <Button
                variant="destructive"
                size="xs"
                className="text-[11px]"
                disabled={revertPending}
                data-testid="git-revert-selected"
                onClick={() => {
                  void revertTargets(selectedTargets);
                }}
              >
                <Undo2Icon className="size-3" />
                Revert selected
              </Button>
            </div>
          ) : null}
          {showFolders
            ? visibleChanges.map((entry) => {
                const open = expanded.has(entry.project.id);
                return (
                  <div key={entry.project.id} data-testid={`git-project-${entry.project.id}`}>
                    <GitProjectFolderRow
                      entry={entry}
                      open={open}
                      onToggle={() => toggleExpanded(entry.project.id)}
                    />
                    {open ? (
                      <GitProjectFiles
                        entry={entry}
                        depth={1}
                        isSelected={(path) => selected.has(rowKey(entry.project.id, path))}
                        onSelectRow={(path, event) => selectRow(entry.project.id, path, event)}
                        onRevertFiles={(files) => {
                          void revertTargets([{ projectId: entry.project.id, files }]);
                        }}
                      />
                    ) : null}
                  </div>
                );
              })
            : visibleChanges.map((entry) => (
                <div key={entry.project.id} data-testid={`git-project-${entry.project.id}`}>
                  <GitProjectFiles
                    entry={entry}
                    depth={0}
                    isSelected={(path) => selected.has(rowKey(entry.project.id, path))}
                    onSelectRow={(path, event) => selectRow(entry.project.id, path, event)}
                    onRevertFiles={(files) => {
                      void revertTargets([{ projectId: entry.project.id, files }]);
                    }}
                  />
                </div>
              ))}
        </>
      )}
    </div>
  );
}

function GitProjectFiles({
  entry,
  depth,
  isSelected,
  onSelectRow,
  onRevertFiles,
}: {
  entry: GitProjectChanges;
  depth: number;
  isSelected: (path: string) => boolean;
  onSelectRow: (path: string, event: MouseEvent) => void;
  onRevertFiles: (files: GitFileRow[]) => void;
}) {
  const { files } = entry;
  const { openDiff } = useStudioNavigation();
  const gitColors = useGitStatusColors((state) => state.colors);
  const openDiffTab = (path: string) => {
    useIdeStore.getState().openDiff(entry.project.id, path);
    openDiff(entry.project.id, path);
  };
  return (
    <>
      {entry.truncated ? (
        <div className="mx-1 rounded-md bg-status-warn/10 px-2 py-1 text-status-warn text-xs">
          Large repo — change list may be incomplete.
        </div>
      ) : null}
      {files.map((file) => (
        <SidebarRow
          key={`${entry.project.id}:${file.path}`}
          title={file.path}
          depth={depth}
          selected={isSelected(file.path)}
          onClick={(event) => onSelectRow(file.path, event)}
          onDoubleClick={() => openDiffTab(file.path)}
          actions={
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-destructive"
              title={`Revert ${file.path}`}
              aria-label={`Revert ${file.path}`}
              data-testid={`git-revert-${file.path}`}
              onClick={() => onRevertFiles([file])}
            >
              <Undo2Icon />
            </Button>
          }
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="flex size-4 shrink-0 items-center justify-center" />
            <span className="flex size-4 shrink-0 items-center justify-center">
              <span
                className={cn('font-mono text-[10px] uppercase', gitStatusColorClass(file.status))}
                style={{ color: gitColors[file.status] }}
              >
                {gitFileStatusLabel(file.status)}
              </span>
            </span>
            <SidebarRowTitle className="font-mono text-[12px]">{file.path}</SidebarRowTitle>
          </span>
        </SidebarRow>
      ))}
    </>
  );
}

function GitProjectFolderRow({
  entry,
  open,
  onToggle,
}: {
  entry: GitProjectChanges;
  open: boolean;
  onToggle: () => void;
}) {
  const branchLabel = entry.branch ?? entry.head?.slice(0, 7) ?? 'HEAD';
  const dirty = entry.files.length > 0 ? entry.files.length : null;
  const ahead = entry.ahead;
  const behind = entry.behind;
  return (
    <SidebarRow
      testId={`git-project-${entry.project.id}`}
      trailing={
        <>
          {branchLabel ? (
            <span className="shrink-0 rounded-sm bg-sidebar-accent px-1 font-mono font-normal text-[10px] text-muted-foreground leading-4">
              {branchLabel}
            </span>
          ) : null}
          {dirty !== null ? (
            <span className="shrink-0 font-normal text-[10px] text-status-warn">• {dirty}</span>
          ) : null}
          {ahead || behind ? (
            <span className="shrink-0 font-normal text-[10px]">
              ↑{ahead} ↓{behind}
            </span>
          ) : null}
        </>
      }
      actions={<GitSectionMenu projectId={entry.project.id} />}
      aria-expanded={open}
      onClick={onToggle}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="flex size-4 shrink-0 items-center justify-center">
          <ChevronRightIcon
            className={cn(
              'size-3.5 text-sidebar-foreground/50 transition-transform',
              open && 'rotate-90',
            )}
          />
        </span>
        <span className="flex size-[18px] shrink-0 items-center justify-center">
          <FolderTypeIcon open={open} />
        </span>
        <SidebarRowTitle>{entry.project.name}</SidebarRowTitle>
      </span>
    </SidebarRow>
  );
}
