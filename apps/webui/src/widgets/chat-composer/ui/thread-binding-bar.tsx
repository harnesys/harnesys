import type { WorkspaceRef } from '@harnesys/contracts';
import { describeEnvironment, resolveEnvironment } from '@harnesys/studio-shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import { type Thread, toClientThread, useThreadStore } from '@/entities/thread';
import { useIssueDrawerStore } from '@/features/manage-issues/model';
import { useRunPhase } from '@/features/send-message';
import { executionProfilesQuery, updateThreadBinding } from '@/shared/api';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { listSourcesQuery, sourceHasGitVcs } from '@/shared/api/sources';
import { toast } from '@/shared/ui/toast';
import { useGitStatus } from '@/widgets/project-sidebar/ui/git-menu';
import {
  BindingLockBadge,
  BranchControl,
  ProfileControl,
  WorkspaceControl,
} from './thread-binding-controls';
import {
  type DirSource,
  provenanceLabelOf,
  sourceForRef,
  useIssueWorkspaceRef,
  workspaceLayers,
  workspaceValueOf,
} from './thread-binding-parts';

export function ThreadBindingBar({
  orgId,
  thread,
  agent,
}: {
  orgId: string | null;
  thread: Thread | null;
  agent: Agent | null;
}) {
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const phase = useRunPhase(thread?.id ?? null);
  const openIssue = useIssueDrawerStore((state) => state.openIssue);
  const runProfileId = thread?.runProfileId ?? null;
  const profileLocked = thread?.bindingLocked ?? false;
  const runActive = phase !== 'idle';
  const rawRef = thread?.workspaceRef ?? null;
  const threadRef = rawRef !== null && rawRef.kind === 'inherit' ? null : rawRef;
  const profilesQuery = useQuery({
    ...executionProfilesQuery(orgId ?? ''),
    enabled: Boolean(orgId),
  });
  const sourcesQuery = useQuery(listSourcesQuery(orgId ?? ''));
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
  const {
    issueWorkspace,
    issueRef,
    worktree: issueWorktree,
  } = useIssueWorkspaceRef(orgId, thread, sources);
  const workspaceLocked = runActive || issueWorktree !== null;
  const workspaceLockText =
    issueWorktree !== null
      ? 'Issue worktree is attached; the issue location is read-only'
      : 'Workspace is locked while a run is active';
  const sourceNameOf = (sourceId: string) =>
    sources.find((source) => source.id === sourceId)?.name ?? 'Unavailable';
  const layers = workspaceLayers({ issueWorkspace, issueRef, threadRef, agent });
  const environment = resolveEnvironment({ layers, issue: issueWorkspace });
  const resolved = issueWorkspace || threadRef !== null || agent !== null;
  const chipLabel = resolved ? describeEnvironment(environment, sourceNameOf) : 'Use agent default';
  const provenanceLabel = provenanceLabelOf(issueWorkspace, resolved, environment);
  const refSource = sourceForRef(threadRef, sources, dirSources);
  const gitSource = refSource && sourceHasGitVcs(refSource) ? refSource : undefined;
  const gitStatus = useGitStatus(gitSource?.id ?? '');
  const currentValue = workspaceValueOf(threadRef);
  const patch = (body: { runProfileId?: string | null; workspaceRef?: WorkspaceRef | null }) => {
    if (!thread) {
      return;
    }
    updateThreadBinding(thread.id, body)
      .then((summary) => {
        useThreadStore.getState().upsert(toClientThread(summary));
      })
      .catch((error: unknown) => {
        toast.add({ title: bindingErrorMessage(error) });
      });
  };
  return (
    <div className="flex min-w-0 items-center gap-1" data-testid="thread-binding-bar">
      <ProfileControl
        runProfileId={runProfileId}
        profileLocked={profileLocked}
        threadReady={thread !== null}
        profiles={profilesQuery.data?.items ?? []}
        onSelect={(profileId) => patch({ runProfileId: profileId })}
      />
      <WorkspaceControl
        orgId={orgId}
        issueWorkspace={issueWorkspace}
        issueId={thread?.issueId ?? null}
        threadReady={thread !== null}
        chipLabel={chipLabel}
        provenanceLabel={provenanceLabel}
        gitSource={gitSource}
        workspaceLocked={workspaceLocked}
        directoryOpen={directoryOpen}
        onDirectoryOpenChange={setDirectoryOpen}
        workspaceRef={threadRef}
        dirSources={dirSources}
        currentValue={currentValue}
        onPatch={(workspaceRef) => patch({ workspaceRef })}
        onOpenIssue={() => {
          if (thread?.issueId) {
            openIssue(thread.issueId);
          }
        }}
      />
      <BranchControl
        gitSource={gitSource}
        profileLocked={profileLocked}
        branchLabel={gitStatus?.branch ?? 'branch'}
      />
      <BindingLockBadge
        workspaceLocked={workspaceLocked}
        profileLocked={profileLocked}
        workspaceText={workspaceLockText}
      />
    </div>
  );
}

function bindingErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Failed to update binding';
}
