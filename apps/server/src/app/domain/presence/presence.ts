import type { ActorKind, ActorPresence, ActorStatus } from '@harnesys/contracts';

export interface PresenceSnapshot {
  available: boolean;
  onlineActorIds: ReadonlySet<string>;
}

export const EMPTY_PRESENCE_SNAPSHOT: PresenceSnapshot = {
  available: false,
  onlineActorIds: new Set(),
};

export function resolveActorPresence(
  actor: { id: string; kind: ActorKind; status: ActorStatus },
  snapshot: PresenceSnapshot,
): ActorPresence {
  if (actor.kind !== 'user' || actor.status !== 'active' || !snapshot.available) {
    return null;
  }
  return snapshot.onlineActorIds.has(actor.id) ? 'online' : 'offline';
}
