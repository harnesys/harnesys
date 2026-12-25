import type { InboxItem, NotificationField, WorkflowHumanTask } from '@harnesys/contracts';
import { studioPath } from '@/shared/config/routes';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function workflowIdFromNotificationFields(
  fields: readonly NotificationField[],
): string | null {
  for (const field of fields) {
    if (!field.label.toLowerCase().includes('workflow')) {
      continue;
    }
    const value = field.value.trim();
    if (UUID_PATTERN.test(value)) {
      return value;
    }
  }
  return null;
}

export function workflowRunSubjectHref(
  orgId: string,
  item: Pick<InboxItem, 'sourceKind' | 'sourceId' | 'fields'>,
): string | null {
  if (item.sourceKind !== 'workflow_run' || item.sourceId === null || item.sourceId.length === 0) {
    return null;
  }
  for (const field of item.fields) {
    if (field.href?.startsWith('/')) {
      return field.href;
    }
  }
  const workflowId = workflowIdFromNotificationFields(item.fields);
  if (workflowId !== null) {
    return studioPath.workflowRun(orgId, workflowId, item.sourceId);
  }
  return null;
}

export function inboxItemHasSubject(
  item: Pick<InboxItem, 'kind' | 'sourceId' | 'sourceKind'>,
): boolean {
  if (item.kind === 'approval') {
    return true;
  }
  if (item.sourceId === null) {
    return false;
  }
  return (
    item.sourceKind === 'issue' ||
    item.sourceKind === 'thread' ||
    item.sourceKind === 'approval' ||
    item.sourceKind === 'workflow_run' ||
    item.sourceKind === 'feed'
  );
}

const HUMAN_TASK_PATH =
  /\/workflow-human-tasks\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

export function workflowHumanTaskIdFromItem(
  item: Pick<InboxItem, 'fields' | 'sourceKind' | 'sourceId'>,
): string | null {
  for (const field of item.fields) {
    const href = field.href ?? '';
    const match = href.match(HUMAN_TASK_PATH);
    if (match?.[1]) {
      return match[1];
    }
    const label = field.label.toLowerCase();
    const value = field.value.trim();
    if ((label.includes('task') || label.includes('human')) && UUID_PATTERN.test(value)) {
      return value;
    }
  }
  return null;
}

export function pickWorkflowHumanTask(
  tasks: readonly WorkflowHumanTask[],
  item: Pick<InboxItem, 'fields' | 'sourceKind' | 'sourceId' | 'title' | 'id'>,
): WorkflowHumanTask | null {
  const taskId = workflowHumanTaskIdFromItem(item);
  if (taskId !== null) {
    const exact = tasks.find((task) => task.id === taskId);
    if (exact !== undefined) {
      return exact;
    }
  }
  if (item.sourceId !== null) {
    const bySourceId = tasks.find((task) => task.id === item.sourceId);
    if (bySourceId !== undefined) {
      return bySourceId;
    }
  }
  const runId = item.sourceKind === 'workflow_run' ? item.sourceId : null;
  const candidates = runId === null ? tasks : tasks.filter((task) => task.runId === runId);
  if (candidates.length === 0) {
    return null;
  }
  const pending = candidates.filter((task) => task.status === 'pending');
  if (pending.length === 1) {
    return pending[0] ?? null;
  }
  const titleMatch =
    pending.find((task) => task.payload.title === item.title) ??
    candidates.find((task) => task.payload.title === item.title);
  if (titleMatch !== undefined) {
    return titleMatch;
  }
  return candidates.length === 1 ? (candidates[0] ?? null) : null;
}
