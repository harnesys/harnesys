import type { WorkflowWorkspaceRef } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  listRepositoryWorktrees,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import { type Source, sourceHasGitVcs } from '@/shared/api/sources';
import { Button } from '@/shared/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';

type WorktreeRef = Extract<WorkflowWorkspaceRef, { kind: 'worktree' }>;

export function WorkflowWorktreePanel({
  orgId,
  value,
  sources,
  onChange,
  onBack,
}: {
  orgId: string;
  value: WorktreeRef | null;
  sources: readonly Source[];
  onChange: (ref: WorktreeRef) => void;
  onBack: () => void;
}) {
  const currentSourceId = value?.sourceId ?? null;
  const sourceOptions = sources.filter(
    (source) => sourceHasGitVcs(source) || source.id === currentSourceId,
  );
  const [sourceId, setSourceId] = useState(currentSourceId ?? '');
  const activeSourceId =
    sourceId || currentSourceId || sourceOptions[0]?.id || sources[0]?.id || '';
  const worktreesQuery = useQuery({
    queryKey: repositoryWorktreesQueryKey(orgId, activeSourceId),
    queryFn: () => listRepositoryWorktrees(orgId, activeSourceId),
    enabled: Boolean(orgId && activeSourceId),
  });
  const rows = (worktreesQuery.data?.worktrees ?? []).filter(
    (row) => row.state === 'ready' && !row.isPrimary,
  );
  const currentWorktreeId =
    value !== null && value.sourceId === activeSourceId ? value.worktreeId : null;
  const items = [
    ...rows.map((row) => ({ value: row.id, label: row.branch })),
    ...(currentWorktreeId !== null && !rows.some((row) => row.id === currentWorktreeId)
      ? [{ value: currentWorktreeId, label: `${currentWorktreeId.slice(0, 8)}… (not attached)` }]
      : []),
  ];
  const selectedRow = rows.find((row) => row.id === currentWorktreeId);
  const sourceItems = sourceOptions.map((source) => ({ value: source.id, label: source.name }));
  const selectWorktree = (worktreeId: string) => {
    if (!activeSourceId) {
      return;
    }
    const subpath = value?.sourceId === activeSourceId ? value.subpath : undefined;
    onChange({
      kind: 'worktree',
      sourceId: activeSourceId,
      worktreeId,
      ...(subpath === undefined ? {} : { subpath }),
    });
  };
  const worktreePlaceholder = placeholderOf(worktreesQuery.isPending, items.length);
  return (
    <div className="flex flex-col gap-2 p-1" data-testid="workflow-workspace-worktree-panel">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wide">
          Git worktree
        </span>
        <Button type="button" variant="ghost" size="xs" onClick={onBack}>
          Back
        </Button>
      </div>
      {sourceItems.length === 0 ? (
        <p className="text-[11px] text-muted-foreground leading-snug">
          No git sources are attached to this organization.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Source
            <Select
              items={sourceItems}
              value={activeSourceId}
              onValueChange={(next) => {
                if (typeof next === 'string') {
                  setSourceId(next);
                }
              }}
            >
              <SelectTrigger className="h-7 w-full text-xs" aria-label="Worktree source">
                <SelectValue placeholder="Select source" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {sourceItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Worktree
            <Select
              items={items}
              value={currentWorktreeId}
              onValueChange={(next) => {
                if (typeof next === 'string') {
                  selectWorktree(next);
                }
              }}
              disabled={worktreesQuery.isPending || items.length === 0}
            >
              <SelectTrigger className="h-7 w-full text-xs" aria-label="Worktree">
                <SelectValue placeholder={worktreePlaceholder} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          {selectedRow ? (
            <p
              className="truncate px-0.5 font-mono text-[10px] text-muted-foreground/70"
              title={selectedRow.path}
            >
              {selectedRow.path}
            </p>
          ) : null}
          {!worktreesQuery.isPending && items.length === 0 ? (
            <p className="text-[10px] text-muted-foreground leading-snug">
              Create a worktree for this source in Project Settings → Sources first.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

function placeholderOf(pending: boolean, itemCount: number): string {
  if (pending) {
    return 'Loading worktrees…';
  }
  if (itemCount === 0) {
    return 'No ready worktrees';
  }
  return 'Select worktree';
}
