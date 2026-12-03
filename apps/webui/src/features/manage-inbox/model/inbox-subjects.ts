import type { InboxItem } from '@harnesys/contracts';
import { useIssueStore } from '@/entities/issue';
import { useThreadStore } from '@/entities/thread';
import { useDeskStore } from '@/features/desk/model/desk.store';
import { ensureThreadCached } from '@/features/desk/model/refresh-thread';
import { useIdeStore } from '@/features/ide/model/ide.store';
import { useIssueDrawerStore } from '@/features/manage-issues/model/issue-drawer.store';
import { getIssueDetail } from '@/shared/api/issue-detail';
import { studioPath } from '@/shared/config/routes';

export type InboxNavigate = (to: string) => void;

export function openIssueSubject(orgId: string, issueId: string, navigate: InboxNavigate): void {
  const issue = useIssueStore.getState().byId(issueId);
  if (issue) {
    useIssueDrawerStore.getState().openIssue(issueId);
    navigate(studioPath.board(orgId, issue.boardId));
    return;
  }
  void getIssueDetail(orgId, issueId)
    .then((detail) => {
      useIssueDrawerStore.getState().openIssue(issueId);
      navigate(studioPath.board(orgId, detail.issue.boardId));
    })
    .catch(() => {
      navigate(studioPath.inbox(orgId));
    });
}

export function openThreadSubject(orgId: string, threadId: string, navigate: InboxNavigate): void {
  const thread = useThreadStore.getState().byId(threadId);
  if (!thread) {
    void ensureThreadCached(threadId).then((found) => {
      if (found) {
        openThreadSubject(orgId, threadId, navigate);
        return;
      }
      navigate(studioPath.inbox(orgId));
    });
    return;
  }
  const projectId = thread.orgId ?? orgId;
  useIdeStore.getState().openThread(projectId, thread.agentId, threadId);
  useDeskStore.getState().setFocusedThreadId(threadId);
  navigate(studioPath.thread(orgId, projectId, threadId));
}

export function openApprovalSubject(
  orgId: string,
  approvalId: string,
  navigate: InboxNavigate,
): void {
  const params = new URLSearchParams({ tab: 'approvals', approval: approvalId });
  navigate(`${studioPath.inbox(orgId)}?${params.toString()}`);
}

export function approvalIdOfItem(item: InboxItem): string {
  if (item.kind === 'approval') {
    return item.sourceId ?? item.id.slice('approval:'.length);
  }
  return item.sourceId ?? '';
}

export function inboxItemHasSubject(item: InboxItem): boolean {
  if (item.kind === 'approval') {
    return true;
  }
  if (item.sourceId === null) {
    return false;
  }
  return (
    item.sourceKind === 'issue' || item.sourceKind === 'thread' || item.sourceKind === 'approval'
  );
}

export function openInboxItemSubject(
  orgId: string,
  item: InboxItem,
  navigate: InboxNavigate,
): void {
  if (item.kind === 'approval') {
    openApprovalSubject(orgId, approvalIdOfItem(item), navigate);
    return;
  }
  const sourceId = item.sourceId;
  if (sourceId === null) {
    return;
  }
  if (item.sourceKind === 'issue') {
    openIssueSubject(orgId, sourceId, navigate);
    return;
  }
  if (item.sourceKind === 'thread') {
    openThreadSubject(orgId, sourceId, navigate);
    return;
  }
  if (item.sourceKind === 'approval') {
    openApprovalSubject(orgId, sourceId, navigate);
  }
}
