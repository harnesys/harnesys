import type { InboxItem } from '@harnesys/contracts';
import { useIssueStore } from '@/entities/issue';
import { useThreadStore } from '@/entities/thread';
import { useDeskStore } from '@/features/desk/model/desk.store';
import { ensureThreadCached } from '@/features/desk/model/refresh-thread';
import { useIdeStore } from '@/features/ide/model/ide.store';
import { useIssueDrawerStore } from '@/features/manage-issues/model/issue-drawer.store';
import { getIssueDetail } from '@/shared/api/issue-detail';
import { getWorkflowRun } from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { inboxItemHasSubject, workflowRunSubjectHref } from './inbox-navigation';

export { inboxItemHasSubject };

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
      navigate(studioPath.desk(orgId));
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
      navigate(studioPath.desk(orgId));
    });
    return;
  }
  const projectId = thread.orgId ?? orgId;
  useIdeStore.getState().openThread(projectId, thread.agentId, threadId);
  useDeskStore.getState().setFocusedThreadId(threadId);
  navigate(studioPath.thread(orgId, projectId, threadId));
}

export function approvalIdOfItem(item: InboxItem): string {
  if (item.kind === 'approval') {
    return item.sourceId ?? item.id.slice('approval:'.length);
  }
  return item.sourceId ?? '';
}

export function openWorkflowRunSubject(
  orgId: string,
  item: Pick<InboxItem, 'sourceKind' | 'sourceId' | 'fields'>,
  navigate: InboxNavigate,
): void {
  const runId = item.sourceId;
  if (item.sourceKind !== 'workflow_run' || runId === null || runId.length === 0) {
    return;
  }
  const href = workflowRunSubjectHref(orgId, item);
  if (href !== null) {
    navigate(href);
    return;
  }
  void getWorkflowRun(orgId, runId)
    .then((response) => {
      navigate(studioPath.workflowRun(orgId, response.run.definitionId, runId));
    })
    .catch(() => {
      navigate(studioPath.workflows(orgId));
    });
}

export function openInboxItemSubject(
  orgId: string,
  item: InboxItem,
  navigate: InboxNavigate,
): void {
  if (item.kind === 'approval') {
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
  if (item.sourceKind === 'workflow_run') {
    openWorkflowRunSubject(orgId, item, navigate);
    return;
  }
  if (item.sourceKind === 'feed') {
    const href = item.fields.find((field) => field.href?.startsWith('/'))?.href;
    navigate(href ?? studioPath.desk(orgId));
  }
}
