import type {
  GetIssueResponse,
  IssuePlacementDiagnosis,
  RepositoryWorktree,
  UpdateIssueBody,
} from '@harnesys/contracts';
import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronRightIcon, GitBranchIcon } from 'lucide-react';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import { AgentRecordAvatar } from '@/entities/agent';
import { executionProfilesQuery, updateIssueRecord } from '@/shared/api';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { toast } from '@/shared/ui/toast';
import { issueWorktreeBranchPreview } from '../../model/issue-branch';
import { errorMessage } from '../../model/issue-errors';
import { capacityWaitReason } from '../../model/issue-reasons';
import { createWorktreeForBranch } from '../../model/issues';
import { IssueSourceFields, type IssueSourceFieldsValue } from './issue-source-fields';

export function IssueVcsPanel({
  orgId,
  issue,
  detail,
  agents,
  statuses,
  onChanged,
  onLocationChange,
}: {
  orgId: string;
  issue: IssueRecord;
  detail: GetIssueResponse;
  agents: Agent[];
  statuses: BoardStatus[];
  onChanged: () => void;
  onLocationChange?: (value: IssueSourceFieldsValue) => void;
}) {
  const { data: profiles } = useQuery(executionProfilesQuery(orgId));
  const worktreeRef = detail.issue.worktree;
  const capacityReason = capacityWaitReason(detail.issue.reason);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const runActive =
    detail.issue.dispatch.kind === 'agent' &&
    ['queued', 'running', 'needs_input', 'waiting'].includes(detail.issue.dispatch.state);
  const executor =
    agents.find(
      (agent) => agent.id === (detail.execution?.agentId ?? detail.launchPreview.agentId),
    ) ?? null;
  let locationNote: string | null = null;
  if (worktreeRef) {
    locationNote = 'Read-only while a worktree is attached.';
  } else if (runActive) {
    locationNote =
      'Read-only while the issue run is active. Change the location before the next run.';
  }
  const profileName =
    profiles?.items.find(
      (item) => item.id === (detail.execution?.profileId ?? detail.launchPreview.profileId),
    )?.name ?? '—';

  const patchIssue = async (body: UpdateIssueBody): Promise<boolean> => {
    setBusy(true);
    try {
      await updateIssueRecord(orgId, issue.id, body);
      onChanged();
      return true;
    } catch (error) {
      toast.add({ title: 'Update failed', description: errorMessage(error), type: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onCreateBranch = async (input: {
    branch: string;
    createWorktree: boolean;
  }): Promise<void> => {
    if (!issue.sourceId) {
      return;
    }
    const ok = await patchIssue({ branch: input.branch });
    if (!ok) {
      return;
    }
    onLocationChange?.({
      sourceId: issue.sourceId ?? '',
      workspaceSubpath: issue.workspaceSubpath,
      branch: input.branch,
    });
    if (input.createWorktree) {
      await createWorktreeForBranch({
        orgId,
        sourceId: issue.sourceId,
        branch: input.branch,
        createBranch: true,
      });
    }
    onChanged();
  };

  const createNow = async (): Promise<void> => {
    if (!issue.sourceId || !issue.branch) {
      return;
    }
    setCreating(true);
    const ok = await createWorktreeForBranch({
      orgId,
      sourceId: issue.sourceId,
      branch: issue.branch,
      createBranch: false,
    });
    setCreating(false);
    if (ok) {
      onChanged();
    }
  };

  return (
    <section className="space-y-3" data-testid="issue-vcs-panel">
      <div className="flex items-center gap-2">
        <GitBranchIcon className="size-4 text-muted-foreground" />
        <h3 className="font-medium text-sm">Source & worktree</h3>
      </div>

      <IssueSourceFields
        orgId={orgId}
        issueId={issue.id}
        disabled={busy || runActive || worktreeRef != null}
        attachedBranch={worktreeRef?.branch ?? null}
        branchNameSeed={issueWorktreeBranchPreview(issue.id, issue.title)}
        busy={busy || runActive}
        creating={creating}
        worktree={worktreeRef}
        worktreeOnStatus={issue.worktreeOnStatus}
        agentDefaultWorkspaceRef={executor?.defaultWorkspaceRef ?? null}
        statuses={statuses}
        value={{
          sourceId: issue.sourceId ?? '',
          workspaceSubpath: issue.workspaceSubpath,
          branch: issue.branch,
        }}
        onChange={(next) => {
          onLocationChange?.(next);
          void patchIssue({
            sourceId: next.sourceId || null,
            workspaceSubpath: next.workspaceSubpath,
            branch: next.branch,
          });
        }}
        onCreateBranch={(input) => {
          void onCreateBranch(input);
        }}
        onCreateWorktree={issue.branch ? () => void createNow() : undefined}
        onWorktreeOnStatusChange={(statusKey) => {
          void patchIssue({ worktreeOnStatus: statusKey });
        }}
      />
      {locationNote ? <p className="text-[11px] text-muted-foreground">{locationNote}</p> : null}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="text-muted-foreground">Executor</span>
            {executor ? <AgentRecordAvatar agent={executor} /> : null}
            <span className="truncate font-medium text-foreground">{executor?.name ?? '—'}</span>
          </span>
          <span className="text-muted-foreground" aria-hidden>
            ·
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="text-muted-foreground">Assignee</span>
            <span className="truncate font-medium text-foreground">
              {issue.assignee?.displayName ?? 'Unassigned'}
            </span>
          </span>
        </div>
        {capacityReason !== null ? <CapacityWaitNote reason={capacityReason} /> : null}
        <Collapsible className="group/run-details">
          <CollapsibleTrigger className="flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground">
            <ChevronRightIcon
              className="size-3 shrink-0 transition-transform group-data-[open]/run-details:rotate-90"
              aria-hidden="true"
            />
            Run details
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-1.5 space-y-1.5 rounded-md border px-3 py-2 text-xs">
              <Row
                label="Profile"
                value={`${profileName}${
                  detail.launchPreview.profileSource
                    ? ` · ${detail.launchPreview.profileSource}`
                    : ''
                }`}
              />
              {detail.execution ? (
                <Row
                  label="Run"
                  value={`${detail.execution.state}${detail.execution.runId ? ` · ${detail.execution.runId.slice(0, 8)}` : ''}`}
                />
              ) : null}
              <WorktreeSummary worktree={detail.worktree} />
              <PlacementSummary placement={detail.placement} />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </section>
  );
}

function PlacementSummary({ placement }: { placement: IssuePlacementDiagnosis | null }) {
  if (placement !== null) {
    return <PlacementBlock placement={placement} />;
  }
  return (
    <p className="text-muted-foreground">
      Node is assigned by placement when a run starts — not stored on the issue.
    </p>
  );
}

function CapacityWaitNote({ reason }: { reason: string }) {
  return (
    <p className="text-[11px] text-status-warn" data-testid="issue-placement-capacity">
      {reason}
    </p>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-right font-medium text-foreground">
        <span className="truncate">{value}</span>
      </span>
    </div>
  );
}

function WorktreeSummary({ worktree }: { worktree: RepositoryWorktree | null }) {
  if (!worktree) {
    return null;
  }
  return (
    <div className="space-y-0.5">
      <Row label="Branch" value={worktree.branch} />
      <Row label="Path" value={worktree.path} />
      <Row
        label="State"
        value={`${worktree.state}${worktree.dirty ? ' · dirty' : ''}${worktree.unpushed ? ' · unpushed' : ''}`}
      />
    </div>
  );
}

function PlacementBlock({ placement }: { placement: IssuePlacementDiagnosis }) {
  return (
    <Collapsible>
      <div className="space-y-1">
        <Row label="Placement" value={placement.summary} />
        {placement.waiting ? (
          <p className="text-[11px] text-amber-600">Waiting for an eligible node</p>
        ) : null}
        {placement.selectedNodeId ? (
          <Row label="Selected node" value={placement.selectedNodeId.slice(0, 8)} />
        ) : null}
        <CollapsibleTrigger className="text-[11px] text-muted-foreground underline-offset-2 hover:underline">
          Placement diagnosis
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="mt-1 space-y-1 text-[11px] text-muted-foreground">
            {placement.candidates.length === 0 ? (
              <li>No candidate details</li>
            ) : (
              placement.candidates.map((candidate) => (
                <li key={candidate.nodeId}>
                  {candidate.nodeId.slice(0, 8)} ·{' '}
                  {candidate.eligible ? 'eligible' : candidate.reasons.join(', ') || 'excluded'}
                </li>
              ))
            )}
          </ul>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}
