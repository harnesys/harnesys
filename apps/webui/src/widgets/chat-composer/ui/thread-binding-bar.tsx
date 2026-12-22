import type { WorkspaceRef } from '@harnesys/contracts';
import {
  describeEnvironment,
  resolveEnvironment,
  WORKSPACE_PROVENANCE_LABEL,
} from '@harnesys/studio-shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import { type Thread, toClientThread, useThreadStore } from '@/entities/thread';
import { useIssueDrawerStore } from '@/features/manage-issues/model';
import { useRunPhase } from '@/features/send-message';
import { useGitStatus } from '@/features/source-control';
import { executionProfilesQuery, updateThreadBinding } from '@/shared/api';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { listSourcesQuery, sourceHasGitVcs } from '@/shared/api/sources';
import { toast } from '@/shared/ui/toast';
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
  disabled = false,
  workspaceOverride,
  lockText,
}: {
  orgId: string | null;
  thread: Thread | null;
  agent: Agent | null;
  disabled?: boolean;
  workspaceOverride?: WorkspaceRef | null;
  lockText?: string;
}) {
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const phase = useRunPhase(thread?.id ?? null);
  const openIssue = useIssueDrawerStore((state) => state.openIssue);
  const runProfileId = thread?.runProfileId ?? null;
  const profileLocked = thread?.bindingLocked ?? false;
  const runActive = phase !== 'idle';
  const overrideRef = concreteWorkspaceRef(workspaceOverride);
  const rawRef = overrideRef ?? thread?.workspaceRef ?? null;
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
  const workspaceLocked = disabled || runActive || issueWorktree !== null;
  const workspaceLockText = lockMessageOf({
    disabled,
    lockText,
    hasIssueWorktree: issueWorktree !== null,
  });
  const sourceNameOf = (sourceId: string) =>
    sources.find((source) => source.id === sourceId)?.name ?? 'Unavailable';
  const baseLayers = workspaceLayers({ issueWorkspace, issueRef, threadRef, agent });
  const layers =
    overrideRef === null
      ? baseLayers
      : [{ origin: 'run' as const, ref: overrideRef }, ...baseLayers];
  const environment = resolveEnvironment({ layers, issue: issueWorkspace });
  const resolved = issueWorkspace || threadRef !== null || agent !== null;
  const chipLabel = resolved ? describeEnvironment(environment, sourceNameOf) : 'Use agent default';
  const provenanceLabel =
    overrideRef === null
      ? provenanceLabelOf(issueWorkspace, resolved, environment)
      : WORKSPACE_PROVENANCE_LABEL.run;
  const refSource = sourceForRef(threadRef, sources, dirSources);
  const gitSource = refSource && sourceHasGitVcs(refSource) ? refSource : undefined;
  const gitStatus = useGitStatus(gitSource?.id ?? '');
  const currentValue = workspaceValueOf(threadRef);
  const patch = (body: { runProfileId?: string | null; workspaceRef?: WorkspaceRef | null }) => {
    if (!thread || disabled) {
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
    <div className="flex min-w-0 flex-nowrap items-center gap-1" data-testid="thread-binding-bar">
      <ProfileControl
        runProfileId={runProfileId}
        profileLocked={profileLocked}
        threadReady={thread !== null}
        disabled={disabled}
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
        disabled={disabled}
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
        disabled={disabled}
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

function concreteWorkspaceRef(ref: WorkspaceRef | null | undefined): WorkspaceRef | null {
  if (ref === undefined || ref === null || ref.kind === 'inherit') {
    return null;
  }
  return ref;
}

function lockMessageOf(input: {
  disabled: boolean;
  lockText: string | undefined;
  hasIssueWorktree: boolean;
}): string {
  if (input.disabled) {
    return input.lockText ?? 'This thread is read-only';
  }
  if (input.hasIssueWorktree) {
    return 'Issue worktree is attached; the issue location is read-only';
  }
  return 'Workspace is locked while a run is active';
}

function bindingErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Failed to update binding';
}
