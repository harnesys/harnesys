import { ChevronRightIcon, GitBranchIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type GitProjectChanges, useGitChanges, useGitPanelStore } from '@/features/source-control';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { FolderTypeIcon } from '@/shared/ui/icons';
import { SidebarRow, SidebarRowTitle } from '@/shared/ui/sidebar-row';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { GitSectionMenu } from './git-menu';
import { GitProjectPanel } from './git-project-panel';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';

function filterEntry(entry: GitProjectChanges, query: string): GitProjectChanges | null {
  if (!isSearchableQuery(query)) {
    return entry;
  }
  if (matchesSectionSearch(query, entry.project.name)) {
    return entry;
  }
  const files = entry.files.filter((file) => matchesSectionSearch(query, file.path));
  if (files.length === 0) {
    return null;
  }
  const paths = new Set(files.map((file) => file.path));
  return {
    ...entry,
    files,
    groups: {
      staged: entry.groups.staged.filter((file) => paths.has(file.path)),
      unstaged: entry.groups.unstaged.filter((file) => paths.has(file.path)),
      files: entry.groups.files.filter((file) => paths.has(file.path)),
    },
  };
}

export function GitSection() {
  const changes = useGitChanges();
  const query = useSectionSearchStore((state) => state.queries.git);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const focusRequest = useGitPanelStore((state) => state.focusRequest);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const visibleChanges = changes
    .map((entry) => filterEntry(entry, query))
    .filter((entry): entry is GitProjectChanges => entry !== null);
  const showFolders = changes.length > 1;
  useEffect(() => {
    if (!focusRequest) {
      return;
    }
    setExpanded((prev) => {
      if (prev.has(focusRequest.projectId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(focusRequest.projectId);
      return next;
    });
  }, [focusRequest]);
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
  return (
    <div className="flex h-full min-h-0 w-full min-w-0 max-w-full flex-1 flex-col gap-0.5 group-data-[collapsible=icon]:hidden">
      <div className="shrink-0">
        <SectionSearch
          value={query}
          onValueChange={(value) => setQuery('git', value)}
          label="Search git changes"
          testId="git-search"
        />
      </div>
      {changes.length === 0 ? (
        <SidebarEmpty
          title="No Git repositories"
          hint="Initialize Git from the source menu to track changes."
          icon={GitBranchIcon}
          testId="git-empty"
        />
      ) : (
        <>
          {isSearchableQuery(query) && visibleChanges.length === 0 ? (
            <SectionSearchEmpty onClear={() => setQuery('git', '')} testId="git-search-empty" />
          ) : null}
          {showFolders
            ? visibleChanges.map((entry) => {
                const open = expanded.has(entry.project.id);
                return (
                  <div
                    key={entry.project.id}
                    data-testid={`git-project-${entry.project.id}`}
                    className={cn('flex min-w-0 flex-col', open && 'min-h-0 flex-1')}
                  >
                    <div className="shrink-0">
                      <GitProjectFolderRow
                        entry={entry}
                        open={open}
                        onToggle={() => toggleExpanded(entry.project.id)}
                      />
                    </div>
                    {open ? <GitProjectPanel entry={entry} /> : null}
                  </div>
                );
              })
            : visibleChanges.map((entry) => (
                <div
                  key={entry.project.id}
                  data-testid={`git-project-${entry.project.id}`}
                  className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
                >
                  <GitProjectPanel entry={entry} />
                </div>
              ))}
        </>
      )}
    </div>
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
      testId={`git-project-folder-${entry.project.id}`}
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
