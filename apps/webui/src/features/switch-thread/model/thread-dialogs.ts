import type { ThreadAutomationImpact, ThreadLinkedIssueImpact } from '@harnesys/contracts';
import { useIssueStore } from '@/entities/issue';
import { usePlanStore } from '@/entities/plan';
import { useSessionStore } from '@/entities/session';
import { type Thread, useThreadStore } from '@/entities/thread';
import { deleteIssueRecord, threadDeleteImpact } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { deleteOrgAddonTrigger } from '@/shared/api/addons';
import { alert } from '@/shared/services/overlay';
import { DeleteThreadAlert, type DeleteThreadAlertResult } from '../ui/delete-thread-alert';

export interface DeleteThreadConfirmation extends DeleteThreadAlertResult {
  issue: ThreadLinkedIssueImpact | null;
  automations: readonly ThreadAutomationImpact[];
}

export async function confirmDeleteThread(
  thread: Thread,
): Promise<DeleteThreadConfirmation | null> {
  const impact = await threadDeleteImpact(thread.id).catch(() => null);
  const description =
    impact === null
      ? 'Messages and history for this thread will be permanently deleted. Automations that target this thread could not be checked; any active one will be paused.'
      : 'Messages and history for this thread will be permanently deleted.';
  const result = await alert.open<
    DeleteThreadAlertResult,
    {
      issue: ThreadLinkedIssueImpact | null;
      automations: readonly string[];
    }
  >(DeleteThreadAlert, {
    title: `Delete ${thread.title}?`,
    description,
    testId: 'delete-thread-dialog',
    data: {
      issue: impact?.issue ?? null,
      automations: impact?.automations.map((entry) => entry.label) ?? [],
    },
  });
  if (!result) {
    return null;
  }
  return {
    ...result,
    issue: impact?.issue ?? null,
    automations: impact?.automations ?? [],
  };
}

export async function deleteThreadLinkedResources(
  confirmation: DeleteThreadConfirmation,
): Promise<void> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    return;
  }
  if (confirmation.deleteIssue && confirmation.issue) {
    const issueId = confirmation.issue.issueId;
    await deleteIssueRecord(orgId, issueId);
    const linkedThreadIds = useThreadStore
      .getState()
      .items.filter((item) => item.issueId === issueId)
      .map((item) => item.id);
    useSessionStore.getState().removeForThreads(linkedThreadIds);
    for (const threadId of linkedThreadIds) {
      usePlanStore.getState().removeForThread(threadId);
      useThreadStore.getState().remove(threadId);
    }
    useIssueStore.getState().remove(issueId);
  }
  if (confirmation.deleteAutomations) {
    await Promise.all(
      confirmation.automations.map((automation) =>
        deleteOrgAddonTrigger(orgId, automation.addonId, automation.instanceId),
      ),
    );
  }
}
