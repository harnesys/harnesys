import { useQueryClient } from '@tanstack/react-query';
import { PlusIcon, RefreshCwIcon } from 'lucide-react';
import { useProjects } from '@/entities/project';
import {
  gitDirtyFileCount,
  useGitActions,
  useGitChanges,
  useGitStatus,
  useOrgGitSummaries,
} from '@/features/source-control';
import { type GitCheckoutScope, invalidateGitQueries } from '@/shared/api/git';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/shared/ui/dropdown-menu';
import { GitActiveRepoMenuItems } from './git-active-menu';
import { SidebarMenu } from './sidebar-menu';

export function GitTitle() {
  const summaries = useOrgGitSummaries() ?? [];
  const changes = useGitChanges();
  const dirtyTotal = gitDirtyFileCount(changes);
  let aheadTotal = 0;
  let behindTotal = 0;
  for (const summary of summaries) {
    if (!summary.isGit) {
      continue;
    }
    aheadTotal += summary.ahead ?? 0;
    behindTotal += summary.behind ?? 0;
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      Git
      {dirtyTotal > 0 ? (
        <span className="shrink-0 font-normal text-[10px] text-status-warn">• {dirtyTotal}</span>
      ) : null}
      {aheadTotal || behindTotal ? (
        <span className="shrink-0 font-normal text-[10px] text-muted-foreground">
          ↑{aheadTotal} ↓{behindTotal}
        </span>
      ) : null}
    </span>
  );
}
export function GitSectionActions() {
  const changes = useGitChanges();
  const projects = useProjects().data ?? [];
  const entry = changes.length === 1 ? changes[0] : undefined;
  const initiable = projects.filter(
    (project) => !project.hasGit && project.capabilities.git && project.driver === 'host-bound',
  );
  const sections = [];
  if (entry) {
    sections.push({
      id: 'repository',
      render: <GitRepoMenuItems projectId={entry.project.id} sourceName={entry.project.name} />,
    });
  }
  if (initiable.length > 0) {
    sections.push({
      id: 'initialize',
      render: <GitInitProjectsItems projects={initiable} />,
    });
  }
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Git actions', testId: 'git-section-menu' },
        search: 'git',
        sections,
      }}
    />
  );
}

function GitInitProjectsItems({ projects }: { projects: { id: string; name: string }[] }) {
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Initialize repository</DropdownMenuLabel>
      {projects.map((project) => (
        <GitInitProjectItem key={project.id} projectId={project.id} name={project.name} />
      ))}
    </DropdownMenuGroup>
  );
}

function GitInitProjectItem({ projectId, name }: { projectId: string; name: string }) {
  const { initMutation } = useGitActions(projectId);
  return (
    <DropdownMenuItem disabled={initMutation.isPending} onClick={() => initMutation.mutate()}>
      <PlusIcon className="size-3" />
      {name}
    </DropdownMenuItem>
  );
}
export function GitRepoMenuItems({
  projectId,
  includeRemoteRefresh,
  onRemoteRefresh,
  remoteRefreshPending,
  scope,
  sourceName,
}: {
  projectId: string;
  includeRemoteRefresh?: boolean;
  onRemoteRefresh?: () => void;
  remoteRefreshPending?: boolean;
  scope?: GitCheckoutScope | undefined;
  sourceName?: string | undefined;
}) {
  const qc = useQueryClient();
  const status = useGitStatus(projectId, scope);
  const refresh = () => invalidateGitQueries(qc, projectId);
  if (!status) {
    if (scope) {
      return (
        <>
          <DropdownMenuLabel>Branches</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem disabled>Loading git status...</DropdownMenuItem>
            <DropdownMenuItem onClick={refresh}>Refresh</DropdownMenuItem>
          </DropdownMenuGroup>
        </>
      );
    }
    return (
      <GitInitMenuItems
        projectId={projectId}
        refresh={refresh}
        includeRemoteRefresh={includeRemoteRefresh}
        onRemoteRefresh={onRemoteRefresh}
        remoteRefreshPending={remoteRefreshPending}
      />
    );
  }
  return (
    <GitActiveRepoMenuItems
      projectId={projectId}
      status={status}
      refresh={refresh}
      includeRemoteRefresh={includeRemoteRefresh}
      onRemoteRefresh={onRemoteRefresh}
      remoteRefreshPending={remoteRefreshPending}
      scope={scope}
      sourceName={sourceName}
    />
  );
}

function GitInitMenuItems({
  projectId,
  refresh,
  includeRemoteRefresh,
  onRemoteRefresh,
  remoteRefreshPending,
}: {
  projectId: string;
  refresh: () => void;
  includeRemoteRefresh?: boolean;
  onRemoteRefresh?: () => void;
  remoteRefreshPending?: boolean;
}) {
  const { initMutation } = useGitActions(projectId);
  return (
    <DropdownMenuGroup>
      <DropdownMenuItem
        disabled={initMutation.isPending}
        onClick={() => {
          initMutation.mutate(undefined, { onSuccess: refresh });
        }}
      >
        <PlusIcon className="size-3" />
        Initialize repository
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={() => {
          if (includeRemoteRefresh && onRemoteRefresh) {
            onRemoteRefresh();
            return;
          }
          refresh();
        }}
        disabled={remoteRefreshPending}
      >
        <RefreshCwIcon className="size-3" />
        Refresh
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );
}

export function GitSectionMenu({
  projectId,
  scope,
  sourceName,
}: {
  projectId: string;
  scope?: GitCheckoutScope | undefined;
  sourceName?: string | undefined;
}) {
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Git actions' },
        sections: [
          {
            id: 'repository',
            render: (
              <GitRepoMenuItems projectId={projectId} scope={scope} sourceName={sourceName} />
            ),
          },
        ],
      }}
    />
  );
}
