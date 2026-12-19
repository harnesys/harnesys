import type { ThreadSummary as ContractThreadSummary } from '@harnesys/contracts';
import type { ThreadSummary } from '@harnesys/studio-shared';

export function toStudioSummary(record: ContractThreadSummary): ThreadSummary {
  return {
    id: record.id,
    title: record.title,
    agentId: record.agentId,
    members: record.members,
    autoReplyAgentId: record.autoReplyAgentId,
    policy: record.policy,
    participants: record.participants,
    projectId: record.orgId,
    kind: record.kind,
    origin: record.origin,
    ...(record.evalBenchId === undefined ? {} : { evalBenchId: record.evalBenchId }),
    ...(record.evalBenchTitle === undefined ? {} : { evalBenchTitle: record.evalBenchTitle }),
    visibility: record.visibility,
    issueId: record.issueId ?? null,
    parentThreadId: record.parentThreadId,
    forkAt: record.forkAt,
    inheritedEventCount: 0,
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
    activeRun: record.activeRun,
    lastError: record.lastError ?? null,
    icon: record.icon ?? null,
    color: record.color ?? null,
  };
}
