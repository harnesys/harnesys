import type {
  ActorRef,
  ApprovalContext,
  ApprovalPublic,
  ListActorsResponse,
} from '@harnesys/contracts';
import type { EventsWatchApprovalFrame } from '@harnesys/studio-shared';
import type { QueryClient } from '@tanstack/react-query';
import { orgActorsQueryKey } from '@/shared/api/actors';
import { approvalsScopeKey } from '../api/approval';

interface ApprovalsList {
  items: ApprovalPublic[];
}

function actorRefOf(
  queryClient: QueryClient,
  orgId: string,
  actorId: string | null,
): ActorRef | null {
  if (actorId === null) {
    return null;
  }
  const data = queryClient.getQueryData<ListActorsResponse>(orgActorsQueryKey(orgId));
  const actor = data?.items.find((item) => item.id === actorId);
  if (!actor) {
    return null;
  }
  return {
    id: actor.id,
    kind: actor.kind,
    displayName: actor.displayName,
    handle: actor.handle,
    avatar: actor.avatar,
    color: actor.color,
    status: actor.status,
  };
}

function toApprovalPublic(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchApprovalFrame,
  existing: ApprovalPublic | undefined,
): ApprovalPublic {
  const approval = frame.approval;
  return {
    id: approval.id,
    runId: approval.runId,
    agentId: approval.agentId,
    threadId: approval.threadId,
    interruptId: approval.interruptId,
    kind: approval.kind,
    question: approval.question,
    options: approval.options,
    context: approval.context as ApprovalContext,
    status: approval.status,
    target: existing?.target ?? actorRefOf(queryClient, orgId, approval.targetActorId),
    decidedBy: approval.decidedBy,
    decidedByActor:
      existing?.decidedByActor ?? actorRefOf(queryClient, orgId, approval.decidedByActorId),
    decidedAt: approval.decidedAt,
    decisionSeq: approval.decisionSeq,
    createdAt: approval.createdAt,
    archivedAt: existing?.archivedAt ?? null,
  };
}

export function applyApprovalFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchApprovalFrame,
): void {
  queryClient.setQueryData<ApprovalsList>(approvalsScopeKey(orgId), (data) => {
    if (data === undefined) {
      return data;
    }
    const existing = data.items.find((item) => item.id === frame.approval.id);
    const next = toApprovalPublic(queryClient, orgId, frame, existing);
    const items = existing
      ? data.items.map((item) => (item.id === next.id ? next : item))
      : [...data.items, next].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    return { ...data, items };
  });
}
