import type { ActorKind, ActorRef, ActorStatus, ActorUnitRole } from '@harnesys/contracts';

export type {
  ActorKind,
  ActorPresence,
  ActorPublic,
  ActorRef,
  ActorStatus,
} from '@harnesys/contracts';

export interface ActorRecord {
  id: string;
  orgId: string;
  kind: ActorKind;
  refId: string;
  displayName: string;
  handle: string | null;
  avatar: string | null;
  color: string | null;
  status: ActorStatus;
  listed: boolean;
  lastSeenAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ActorCursor {
  createdAt: string;
  id: string;
}

export interface ActorListQuery {
  query?: string;
  kind?: ActorKind;
  status?: ActorStatus;
  includeDeparted: boolean;
  includeDelegates: boolean;
  cursor?: ActorCursor;
  limit: number;
}

export interface ActorSyncInput {
  orgId: string;
  kind: ActorKind;
  refId: string;
  displayName: string;
  handle: string | null;
  avatar: string | null;
  color: string | null;
  status: ActorStatus;
  listed: boolean;
}

export type ActorPatch = Partial<{
  displayName: string;
  handle: string | null;
  avatar: string | null;
  color: string | null;
  status: ActorStatus;
  listed: boolean;
}>;

export interface ActorUnitMembershipRecord {
  actorId: string;
  unitId: string;
  unitName: string;
  role: ActorUnitRole;
  isPrimary: boolean;
}

export interface AgentOwnerLink {
  agentId: string;
  ownerActorId: string | null;
  owner: ActorRecord | null;
}

export function actorKey(kind: ActorKind, refId: string): string {
  return `${kind}:${refId}`;
}

export function toActorRef(
  actor: Pick<
    ActorRecord,
    'id' | 'kind' | 'refId' | 'displayName' | 'handle' | 'avatar' | 'color' | 'status'
  >,
): ActorRef {
  return {
    id: actor.id,
    ...(actor.kind === 'agent' ? { agentId: actor.refId } : {}),
    kind: actor.kind,
    displayName: actor.displayName,
    handle: actor.handle,
    avatar: actor.avatar,
    color: actor.color,
    status: actor.status,
  };
}
