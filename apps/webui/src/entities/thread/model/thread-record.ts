import type { ThreadRecord, ThreadSummary } from '@harnesys/studio-shared';
import type { Thread } from './thread';
export function toClientThread(record: ThreadSummary | ThreadRecord): Thread {
  const orgId =
    'orgId' in record && typeof record.orgId === 'string' ? record.orgId : record.projectId;
  return {
    id: record.id,
    agentId: record.agentId,
    members: record.members,
    autoReplyAgentId: record.autoReplyAgentId,
    policy: record.policy,
    participants: record.participants,
    orgId,
    title: record.title,
    kind: record.kind,
    origin: record.origin,
    ...(record.evalBenchId === undefined ? {} : { evalBenchId: record.evalBenchId }),
    ...(record.evalBenchTitle === undefined ? {} : { evalBenchTitle: record.evalBenchTitle }),
    ...(record.workflowRunId === undefined ? {} : { workflowRunId: record.workflowRunId }),
    visibility: record.visibility,
    issueId: record.issueId ?? null,
    parentThreadId: record.parentThreadId,
    forkAt: record.forkAt,
    inheritedEventCount: record.inheritedEventCount,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    lastSeenAt: record.lastSeenAt,
    mutedAt: record.mutedAt,
    unread: record.unread,
    pinned: record.pinned,
    archivedAt: record.archivedAt ?? null,
    runMode: record.runMode,
    runProfileId: record.runProfileId,
    workspaceRef: record.workspaceRef ?? null,
    bindingLocked: record.bindingLocked,
    activeRunId: record.activeRun?.runId ?? null,
    activeRun: record.activeRun ?? null,
    lastError: record.lastError ?? null,
    icon: record.icon ?? null,
    color: record.color ?? null,
  };
}
