import type { InboxItem, NotificationField } from '@harnesys/contracts';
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
    item.sourceKind === 'workflow_run'
  );
}
