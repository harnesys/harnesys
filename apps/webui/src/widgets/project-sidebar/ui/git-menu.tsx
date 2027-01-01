import { PlusIcon } from 'lucide-react';
import { useProjects } from '@/entities/project';
import {
  gitDirtyFileCount,
  useGitActions,
  useGitChanges,
  useOrgGitSummaries,
} from '@/features/source-control';
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel } from '@/shared/ui/dropdown-menu';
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
  const projects = useProjects().data ?? [];
  const initiable = projects.filter(
    (project) => !project.hasGit && project.capabilities.git && project.driver === 'host-bound',
  );
  if (initiable.length === 0) {
    return null;
  }
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Git actions', testId: 'git-section-menu' },
        sections: [
          {
            id: 'initialize',
            render: <GitInitProjectsItems projects={initiable} />,
          },
        ],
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
