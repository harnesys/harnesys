import type { GetIssueResponse } from '@harnesys/contracts';
import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Agent } from '@/entities/agent';
import { useAgentStore } from '@/entities/agent';
import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import { IssueEscalationBanner } from '@/features/issue-escalation';
import { Separator } from '@/shared/ui/separator';
import type { IssueFormDraft } from '../../model/issue-draft';
import { draftDiff } from '../../model/issue-draft';
import { moveIssueStatus, updateIssuePatch } from '../../model/issues';
import type { IssueDetailState } from '../../model/use-issue-detail';
import { IssueAttachments } from './issue-attachments';
import { IssueComments } from './issue-comments';
import { IssueDependencies } from './issue-dependencies';
import { IssueDescriptionEditor } from './issue-description-editor';
import { DrawerFooter } from './issue-drawer-footer';
import { DrawerHeader } from './issue-drawer-header';
import { IssueMetadataPanel } from './issue-metadata-panel';
import { IssueSubtasks } from './issue-subtasks';
import { IssueVcsPanel } from './issue-vcs-panel';

export interface DrawerBodyProps {
  orgId: string;
  issue: IssueRecord;
  detail: IssueDetailState;
  draft: IssueFormDraft;
  setDraft: (draft: IssueFormDraft) => void;
  boardId: string;
  saving: boolean;
  isDraft: boolean;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
  onOpenIssue: (issueId: string) => void;
}

export function DrawerBody({
  orgId,
  issue,
  detail,
  draft,
  setDraft,
  boardId,
  saving,
  isDraft,
  onSave,
  onDelete,
  onClose,
  onOpenIssue,
}: DrawerBodyProps) {
  const [copied, setCopied] = useState(false);
  const [assigneePickerOpen, setAssigneePickerOpen] = useState(false);
  const parent = useIssueStore((state) => {
    const parentId = issue.parentIssueId;
    return parentId ? state.byId(parentId) : undefined;
  });
  const agents = useAgentStore(
    useShallow((state) => state.items.filter((agent) => agent.orgId === orgId)),
  );
  const boards = useIssueBoardStore((state) => state.boards);
  const archived = useIssueBoardStore((state) =>
    state.boards.some((item) => item.id === boardId && item.status === 'archived'),
  );
  const statuses: BoardStatus[] =
    useIssueBoardStore((state) => state.boardById(boardId)?.statuses) ?? [];
  const dirty = Object.keys(draftDiff(issue, draft)).length > 0;

  const onStatusChange = (statusKey: string): void => {
    if (archived) {
      return;
    }
    if (isDraft) {
      setDraft({ ...draft, statusKey });
      return;
    }
    if (statusKey === issue.statusKey) {
      return;
    }
    void moveIssueStatus(orgId, issue.id, statusKey).then((ok) => {
      if (ok) {
        setDraft({ ...draft, statusKey });
      }
    });
  };

  const onAssigneeOpen = (): void => {
    if (archived) {
      return;
    }
    setAssigneePickerOpen(true);
  };

  const onBoardChange = (nextBoardId: string): void => {
    if (archived || nextBoardId === issue.boardId) {
      return;
    }
    void updateIssuePatch(orgId, issue.id, { boardId: nextBoardId });
  };

  return (
    <>
      <DrawerHeader
        draft={draft}
        issue={issue}
        parent={parent ?? null}
        copied={copied}
        autoFocusTitle={isDraft}
        onTitleChange={(title) => setDraft({ ...draft, title })}
        onCopy={() => {
          void navigator.clipboard.writeText(issue.id).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
          });
        }}
        onOpenParent={onOpenIssue}
        onClose={onClose}
      />
      {archived ? (
        <div className="border-b bg-muted/40 px-6 py-1.5 text-muted-foreground text-xs">
          This board is archived — the issue is read-only.
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        <div className="flex min-w-0 flex-col gap-6 border-b p-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:border-r md:border-b-0 md:p-6">
          <IssueDescriptionEditor
            value={draft.description}
            readOnly={archived}
            onChange={(description) => setDraft({ ...draft, description })}
          />
          <Separator />
          {detail.detail ? (
            <DetailSections
              orgId={orgId}
              issue={issue}
              detail={detail.detail}
              agents={agents}
              statuses={statuses}
              onReassign={archived ? undefined : onAssigneeOpen}
              onChanged={detail.reload}
              onLocationChange={(sourceId, branch) => setDraft({ ...draft, sourceId, branch })}
            />
          ) : null}
        </div>
        <IssueMetadataPanel
          orgId={orgId}
          draft={draft}
          issue={issue}
          publicIssue={detail.detail?.issue ?? null}
          scriptRuns={detail.detail?.scriptRuns ?? []}
          workflowRuns={detail.detail?.workflowRuns ?? []}
          agents={agents}
          boards={boards.filter((item) => item.status === 'active')}
          statuses={statuses}
          readOnly={archived}
          onDraftChange={setDraft}
          onStatusChange={onStatusChange}
          assigneePickerOpen={assigneePickerOpen}
          onAssigneePickerOpenChange={setAssigneePickerOpen}
          onBoardChange={onBoardChange}
          onDetailReload={detail.reload}
          onClose={onClose}
        />
      </div>
      <DrawerFooter
        saving={saving}
        canSave={draft.title.trim().length > 0}
        dirty={dirty}
        isDraft={isDraft}
        onSave={onSave}
        onDelete={onDelete}
      />
    </>
  );
}

function DetailSections({
  orgId,
  issue,
  detail,
  agents,
  statuses,
  onReassign,
  onChanged,
  onLocationChange,
}: {
  orgId: string;
  issue: IssueRecord;
  detail: GetIssueResponse;
  agents: Agent[];
  statuses: BoardStatus[];
  onReassign?: () => void;
  onChanged: () => void;
  onLocationChange: (sourceId: string, branch: string | null) => void;
}) {
  return (
    <>
      <IssueVcsPanel
        orgId={orgId}
        issue={issue}
        detail={detail}
        agents={agents}
        statuses={statuses}
        onChanged={onChanged}
        onLocationChange={(next) => onLocationChange(next.sourceId, next.branch)}
      />
      <IssueEscalationBanner
        orgId={orgId}
        issueId={issue.id}
        onReassign={onReassign}
        onEscalated={onChanged}
      />
      <Separator />
      <IssueAttachments
        orgId={orgId}
        issueId={issue.id}
        attachments={detail.attachments}
        onChanged={onChanged}
      />
      <Separator />
      <IssueSubtasks orgId={orgId} issue={issue} subtasks={detail.subtasks} onChanged={onChanged} />
      <Separator />
      <IssueDependencies orgId={orgId} issue={issue} detail={detail} onChanged={onChanged} />
      <Separator />
      <IssueComments
        orgId={orgId}
        issueId={issue.id}
        comments={detail.comments}
        agents={agents}
        onChanged={onChanged}
      />
    </>
  );
}
