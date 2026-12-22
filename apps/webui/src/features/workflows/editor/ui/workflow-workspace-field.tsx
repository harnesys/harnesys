import type { WorkflowWorkspaceRef } from '@harnesys/contracts';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  ChevronDownIcon,
  CircleDotIcon,
  FolderGit2Icon,
  HistoryIcon,
  LayersIcon,
} from 'lucide-react';
import { useState } from 'react';
import { loadRecentDirectories, rememberRecentDirectory } from '@/entities/thread';
import { getActiveOrgId } from '@/shared/api/active-org';
import {
  listRepositoryWorktrees,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { listSourcesQuery } from '@/shared/api/sources';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import {
  type DirSource,
  type WorkspaceExtraOption,
  WorkspaceOptions,
} from '@/widgets/chat-composer';
import { FolderBrowserDialog } from '@/widgets/folder-browser';
import { InspectorField } from './workflow-inspector-fields';
import {
  type BrowseTarget,
  relativeSubpath,
  rootOf,
  sourceWithSubpath,
  subpathDraftState,
  subpathRefOf,
  triggerSummary,
  withSubpath,
  workflowWorkspaceValueOf,
} from './workflow-workspace-model';
import { SubpathEditor } from './workflow-workspace-subpath-editor';
import { WorkflowWorktreePanel } from './workflow-workspace-worktree-panel';

export function WorkspaceInspectorField({
  value,
  onChange,
}: {
  value: WorkflowWorkspaceRef | undefined;
  onChange: (value: WorkflowWorkspaceRef | undefined) => void;
}) {
  const orgId = useOrgId() ?? getActiveOrgId() ?? '';
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<'menu' | 'worktree'>('menu');
  const [browse, setBrowse] = useState<BrowseTarget | null>(null);
  const [subpathDraft, setSubpathDraft] = useState('');
  const [recents, setRecents] = useState<string[]>(() => loadRecentDirectories(orgId));
  const sourcesQuery = useQuery({
    ...listSourcesQuery(orgId),
    enabled: Boolean(orgId),
  });
  const sources = sourcesQuery.data?.sources ?? [];
  const locations = useQueries({
    queries: sources.map((source) => ({
      queryKey: sourceLocationQueryKey(source.id),
      queryFn: () => getSourceLocation(source.id),
      enabled: sources.length > 0,
      staleTime: 600000,
    })),
  });
  const dirSources: DirSource[] = sources.map((source, index) => ({
    source,
    absoluteRoot: locations[index]?.data?.path ?? null,
  }));
  const subpathRef = subpathRefOf(value);
  const sourceRoot =
    subpathRef?.kind === 'source' ? rootOf(subpathRef.sourceId, sources, dirSources) : null;
  const worktreeSourceId = value?.kind === 'worktree' ? value.sourceId : '';
  const worktreesQuery = useQuery({
    queryKey: repositoryWorktreesQueryKey(orgId, worktreeSourceId),
    queryFn: () => listRepositoryWorktrees(orgId, worktreeSourceId),
    enabled: Boolean(orgId && worktreeSourceId),
  });
  const worktreeRow =
    value?.kind === 'worktree'
      ? worktreesQuery.data?.worktrees.find((row) => row.id === value.worktreeId)
      : undefined;
  let subpathRoot: string | null = null;
  if (subpathRef?.kind === 'source') {
    subpathRoot = sourceRoot;
  } else if (subpathRef?.kind === 'worktree') {
    subpathRoot = worktreeRow?.path ?? null;
  }
  const draft = subpathDraftState(subpathDraft);
  const summary = triggerSummary(value, sources, subpathRoot, worktreeRow?.branch);
  const TriggerIcon = summary.icon;

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setRecents(orgId ? loadRecentDirectories(orgId) : []);
      setPanel(value?.kind === 'worktree' ? 'worktree' : 'menu');
      setSubpathDraft(subpathRef?.subpath ?? '');
    } else {
      setPanel('menu');
    }
  };
  const pickFolder = (path: string, hostId?: string) => {
    onChange({ kind: 'folder', path, ...(hostId === undefined ? {} : { hostId }) });
    if (orgId) {
      setRecents(rememberRecentDirectory(orgId, path));
    }
    setOpen(false);
  };
  const applySubpath = () => {
    if (!subpathRef || draft.invalid) {
      return;
    }
    onChange(withSubpath(subpathRef, draft.trimmed === '' ? undefined : draft.trimmed));
    setSubpathDraft(draft.trimmed);
  };
  const openSourceBrowser = () => {
    if (subpathRef?.kind !== 'source' || sourceRoot === null) {
      return;
    }
    setOpen(false);
    setBrowse({
      mode: 'source',
      sourceId: subpathRef.sourceId,
      root: sourceRoot,
      initialPath:
        subpathRef.subpath === undefined || subpathRef.subpath === ''
          ? sourceRoot
          : `${sourceRoot}/${subpathRef.subpath}`,
    });
  };
  const resolveBrowse = (target: BrowseTarget, path: string) => {
    if (target.mode === 'folder') {
      pickFolder(path, target.hostId);
      return;
    }
    const relative = relativeSubpath(target.root, path);
    onChange(
      relative === ''
        ? { kind: 'source', sourceId: target.sourceId }
        : { kind: 'source', sourceId: target.sourceId, subpath: relative },
    );
  };
  const worktreeOptionLabel =
    value?.kind === 'worktree'
      ? `Git worktree · ${worktreeRow?.branch ?? value.worktreeId}`
      : 'Git worktree…';
  const worktreeOptionDetail =
    value?.kind === 'worktree'
      ? (sources.find((source) => source.id === value.sourceId)?.name ?? value.sourceId)
      : 'Pick a ready worktree from a source';
  const extraOptions: WorkspaceExtraOption[] = [
    {
      key: 'inherit',
      icon: <HistoryIcon className="size-4" />,
      label: 'Inherit from run',
      detail: "Follow the workflow run's thread workspace",
      selected: value?.kind === 'inherit',
      onClick: () => {
        onChange({ kind: 'inherit' });
        setOpen(false);
      },
    },
    {
      key: 'worktree',
      icon: <FolderGit2Icon className="size-4" />,
      label: worktreeOptionLabel,
      detail: worktreeOptionDetail,
      selected: value?.kind === 'worktree',
      onClick: () => setPanel('worktree'),
    },
    {
      key: 'issue',
      icon: <CircleDotIcon className="size-4" />,
      label: 'Issue snapshot',
      detail: 'Use the issue workspace on issue-started runs',
      selected: value?.kind === 'issue',
      onClick: () => {
        onChange({ kind: 'issue' });
        setOpen(false);
      },
    },
    {
      key: 'worktree-per-item',
      icon: <LayersIcon className="size-4" />,
      label: 'Worktree per item',
      detail: 'Create a worktree for each foreach item',
      selected: value?.kind === 'worktree-per-item',
      onClick: () => {
        onChange({ kind: 'worktree-per-item' });
        setOpen(false);
      },
    },
  ];
  return (
    <InspectorField
      label="Workspace"
      htmlFor="workflow-node-workspace-kind"
      description="Where this step runs. Pick an organization source, a folder on this host, or a run-scoped workspace."
    >
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger
          id="workflow-node-workspace-kind"
          type="button"
          className={cn(
            'flex h-8 w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-transparent px-2.5 text-left text-xs outline-none transition-colors',
            'hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
            'dark:bg-input/30 dark:hover:bg-input/50',
          )}
          aria-label="Workspace"
          title={summary.detail ?? summary.label}
          data-testid="workflow-node-workspace-kind"
        >
          <TriggerIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{summary.label}</span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[min(24rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] p-2"
        >
          {panel === 'worktree' ? (
            <WorkflowWorktreePanel
              orgId={orgId}
              value={value?.kind === 'worktree' ? value : null}
              sources={sources}
              onBack={() => setPanel('menu')}
              onChange={(next) => {
                onChange(next);
                setSubpathDraft(next.subpath ?? '');
              }}
            />
          ) : (
            <WorkspaceOptions
              dirSources={dirSources}
              recents={recents}
              currentValue={workflowWorkspaceValueOf(value)}
              inheritLabel="Use agent default"
              inheritDetail="Follow the agent's default workspace"
              threadLabel="Thread workspace"
              threadDetail="Follow the workflow run's thread workspace"
              extraLabel="Workflow"
              extraOptions={extraOptions}
              onInherit={() => {
                onChange(undefined);
                setOpen(false);
              }}
              onThreadMode={() => {
                onChange({ kind: 'thread' });
                setOpen(false);
              }}
              onSource={(sourceId) => {
                const next = sourceWithSubpath(subpathRef, sourceId);
                onChange(next);
                setSubpathDraft(next.kind === 'source' ? (next.subpath ?? '') : '');
              }}
              onFolder={(path) => pickFolder(path)}
              onCustom={() => {
                setOpen(false);
                setBrowse({
                  mode: 'folder',
                  ...(value?.kind === 'folder'
                    ? {
                        initialPath: value.path,
                        ...(value.hostId === undefined ? {} : { hostId: value.hostId }),
                      }
                    : {}),
                });
              }}
            />
          )}
          {value?.kind === 'worktree' && panel === 'menu' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 w-full"
              onClick={() => setPanel('worktree')}
            >
              Change worktree
            </Button>
          ) : null}
          {subpathRef ? (
            <SubpathEditor
              value={subpathDraft}
              invalid={draft.invalid}
              canBrowse={subpathRoot !== null && subpathRef.kind === 'source'}
              onChange={setSubpathDraft}
              onApply={applySubpath}
              onBrowse={openSourceBrowser}
            />
          ) : null}
          {value?.kind === 'folder' ? (
            <p className="mt-1 border-t pt-2 text-[11px] text-muted-foreground">
              Location only — file reads and edits still follow this agent&apos;s file access rules.
            </p>
          ) : null}
        </PopoverContent>
      </Popover>
      {browse === null ? null : (
        <FolderBrowserDialog
          {...browserDialogProps(browse, orgId)}
          nodeLabel={
            browse.mode === 'source'
              ? sources.find((source) => source.id === browse.sourceId)?.name
              : undefined
          }
          onResolve={(path) => {
            const target = browse;
            setBrowse(null);
            if (path !== undefined) {
              resolveBrowse(target, path);
            }
          }}
        />
      )}
    </InspectorField>
  );
}

function browserDialogProps(browse: BrowseTarget, orgId: string) {
  const org = orgId.length > 0 ? { orgId } : {};
  if (browse.mode === 'source') {
    return { ...org, initialPath: browse.initialPath, rootPath: browse.root };
  }
  return {
    ...org,
    ...(browse.hostId === undefined ? {} : { hostId: browse.hostId }),
    ...(browse.initialPath === undefined ? {} : { initialPath: browse.initialPath }),
  };
}
