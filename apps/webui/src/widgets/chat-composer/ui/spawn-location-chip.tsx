import type { WorkspaceRef } from '@harnesys/contracts';
import {
  describeEnvironment,
  type RunEnvironmentAnchor,
  resolveEnvironment,
} from '@harnesys/studio-shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { FolderGit2Icon, FolderIcon } from 'lucide-react';
import { useAgentStore } from '@/entities/agent';
import { useThreadStore } from '@/entities/thread';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { listSourcesQuery, type Source, sourceHasGitVcs } from '@/shared/api/sources';
import { useOrgId } from '@/shared/config/location';
import {
  type DirSource,
  provenanceLabelOf,
  useIssueWorkspaceRef,
  workspaceLayers,
} from './thread-binding-parts';

function anchorSource(
  anchor: RunEnvironmentAnchor | null,
  sources: Source[],
  dirSources: DirSource[],
): Source | undefined {
  if (anchor === null || anchor === undefined) {
    return undefined;
  }
  if (anchor.kind === 'folder') {
    return dirSources.find((entry) => entry.absoluteRoot === anchor.path)?.source;
  }
  return sources.find((source) => source.id === anchor.sourceId);
}

function anchorTitle(
  anchor: RunEnvironmentAnchor | null,
  dirSources: DirSource[],
  fallback: string,
): string {
  if (anchor === null || anchor === undefined) {
    return fallback;
  }
  if (anchor.kind === 'folder') {
    return anchor.path;
  }
  const root = dirSources.find((entry) => entry.source.id === anchor.sourceId)?.absoluteRoot;
  return root ?? fallback;
}

export function SpawnLocationChip({
  threadId,
  workspace,
}: {
  threadId: string;
  workspace: WorkspaceRef | undefined;
}) {
  const orgId = useOrgId();
  const thread = useThreadStore((state) => state.byId(threadId));
  const agentId = thread?.agentId ?? null;
  const agent = useAgentStore((state) => (agentId === null ? undefined : state.byId(agentId)));
  const sourcesQuery = useQuery({
    ...listSourcesQuery(orgId ?? ''),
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
    absoluteRoot: locations[index]?.data?.absoluteRoot ?? null,
  }));
  const { issueWorkspace, issueRef } = useIssueWorkspaceRef(orgId, thread ?? null, sources);
  if (!thread) {
    return null;
  }
  const rawRef = thread.workspaceRef ?? null;
  const threadRef = rawRef !== null && rawRef.kind === 'inherit' ? null : rawRef;
  const override = workspace !== undefined && workspace.kind !== 'inherit' ? workspace : null;
  const baseLayers = workspaceLayers({ issueWorkspace, issueRef, threadRef, agent: agent ?? null });
  const environment = resolveEnvironment({
    layers: override === null ? baseLayers : [{ origin: 'run', ref: override }, ...baseLayers],
    issue: issueWorkspace,
  });
  if (override === null && agent === undefined) {
    return null;
  }
  const sourceNameOf = (sourceId: string) =>
    sources.find((source) => source.id === sourceId)?.name ?? sourceId.slice(0, 8);
  const label = describeEnvironment(environment, sourceNameOf);
  const anchor = environment.anchor;
  const chipSource = anchorSource(anchor, sources, dirSources);
  const provenance =
    override !== null ? 'spawn' : provenanceLabelOf(issueWorkspace, true, environment);
  return (
    <span
      className="inline-flex min-w-0 items-center gap-1"
      title={anchorTitle(anchor, dirSources, label)}
      data-testid="spawn-location-chip"
    >
      {chipSource !== undefined && sourceHasGitVcs(chipSource) ? (
        <FolderGit2Icon className="size-3 shrink-0" />
      ) : (
        <FolderIcon className="size-3 shrink-0" />
      )}
      <span className="truncate">{label}</span>
      {provenance ? <span className="shrink-0 opacity-70">· {provenance}</span> : null}
    </span>
  );
}
