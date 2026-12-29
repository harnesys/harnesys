import { GitBranchIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  type GitProjectChanges,
  gitEntryKey,
  useGitChanges,
  useGitPanelStore,
} from '@/features/source-control';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { GitSectionMenu } from './git-menu';
import { GitProjectPanel } from './git-project-panel';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroup } from './sidebar-group';

function filterEntry(entry: GitProjectChanges, query: string): GitProjectChanges | null {
  if (!isSearchableQuery(query)) {
    return entry;
  }
  if (
    matchesSectionSearch(query, entry.project.name) ||
    (entry.worktree && matchesSectionSearch(query, entry.worktree.branch))
  ) {
    return entry;
  }
  const files = entry.files.filter((file) => matchesSectionSearch(query, file.path));
  if (files.length === 0) {
    return null;
  }
  return { ...entry, files };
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
  const showSections = changes.length > 1;
  useEffect(() => {
    if (!focusRequest) {
      return;
    }
    const targetKey = focusRequest.worktreeId
      ? `${focusRequest.projectId}:${focusRequest.worktreeId}`
      : focusRequest.projectId;
    setExpanded((prev) => {
      if (prev.has(targetKey)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(targetKey);
      return next;
    });
  }, [focusRequest]);
  const toggleExpanded = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };
  return (
    <SidebarCategory testId="git-section" fill>
      <SectionSearch
        section="git"
        value={query}
        onValueChange={(value) => setQuery('git', value)}
        label="Search git changes"
        testId="git-search"
      />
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
          {showSections
            ? visibleChanges.map((entry) => {
                const key = gitEntryKey(entry);
                const open = expanded.has(key);
                const testId = entry.worktree
                  ? `git-worktree-${entry.worktree.id}`
                  : `git-project-${entry.project.id}`;
                return (
                  <SidebarGroup
                    key={key}
                    testId={testId}
                    fill={open}
                    expanded={open}
                    onToggle={() => toggleExpanded(key)}
                    icon={<GitBranchIcon />}
                    label={
                      entry.worktree
                        ? `${entry.project.name} · ${entry.worktree.branch}`
                        : entry.project.name
                    }
                    meta={<GitRepoMeta entry={entry} />}
                    actions={
                      <GitSectionMenu
                        projectId={entry.project.id}
                        scope={entry.scope}
                        sourceName={entry.project.name}
                      />
                    }
                    toggleTestId={
                      entry.worktree
                        ? `git-worktree-toggle-${entry.worktree.id}`
                        : `git-project-toggle-${entry.project.id}`
                    }
                  >
                    <GitProjectPanel entry={entry} />
                  </SidebarGroup>
                );
              })
            : visibleChanges.map((entry) => (
                <div
                  key={gitEntryKey(entry)}
                  data-testid={`git-project-${entry.project.id}`}
                  className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
                >
                  <GitProjectPanel entry={entry} />
                </div>
              ))}
        </>
      )}
    </SidebarCategory>
  );
}

function GitRepoMeta({ entry }: { entry: GitProjectChanges }) {
  const branchLabel = entry.branch ?? entry.head?.slice(0, 7) ?? 'HEAD';
  const dirty = entry.files.length > 0 ? entry.files.length : null;
  return (
    <>
      {branchLabel ? (
        <span className="shrink-0 rounded-sm bg-sidebar-accent px-1 font-mono font-normal text-[10px] text-muted-foreground leading-4">
          {branchLabel}
        </span>
      ) : null}
      {dirty !== null ? (
        <span className="shrink-0 font-normal text-[10px] text-status-warn">• {dirty}</span>
      ) : null}
      {entry.ahead || entry.behind ? (
        <span className="shrink-0 font-mono font-normal text-[10px] text-muted-foreground">
          ↑{entry.ahead} ↓{entry.behind}
        </span>
      ) : null}
    </>
  );
}
