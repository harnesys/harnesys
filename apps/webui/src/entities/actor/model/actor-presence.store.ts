import type { ActorKind, ActorPresence, ActorStatus } from '@harnesys/contracts';
import { create } from 'zustand';

interface OrgPresence {
  known: boolean;
  online: Record<string, true>;
  lastSeenAt: Record<string, string>;
}

interface ActorPresenceState {
  byOrg: Record<string, OrgPresence>;
  applySnapshot: (orgId: string, onlineActorIds: readonly string[], at: string) => void;
  reset: (orgId: string) => void;
}

const EMPTY_ORG: OrgPresence = { known: false, online: {}, lastSeenAt: {} };

export const useActorPresenceStore = create<ActorPresenceState>((set) => ({
  byOrg: {},
  applySnapshot: (orgId, onlineActorIds, at) =>
    set((state) => {
      const current = state.byOrg[orgId] ?? EMPTY_ORG;
      const online: Record<string, true> = {};
      for (const actorId of onlineActorIds) {
        online[actorId] = true;
      }
      let lastSeenAt = current.lastSeenAt;
      if (current.known) {
        lastSeenAt = { ...current.lastSeenAt };
        for (const actorId of Object.keys(current.online)) {
          if (online[actorId] !== true) {
            lastSeenAt[actorId] = at;
          }
        }
        for (const actorId of onlineActorIds) {
          if (current.online[actorId] !== true) {
            lastSeenAt[actorId] = at;
          }
        }
      }
      return {
        byOrg: { ...state.byOrg, [orgId]: { known: true, online, lastSeenAt } },
      };
    }),
  reset: (orgId) =>
    set((state) => {
      if (state.byOrg[orgId] === undefined) {
        return state;
      }
      const byOrg = { ...state.byOrg };
      delete byOrg[orgId];
      return { byOrg };
    }),
}));

interface PresenceActor {
  id: string;
  kind: ActorKind;
  status: ActorStatus;
}

export function useActorPresence(
  orgId: string,
  actor: PresenceActor,
  fallback: ActorPresence,
): ActorPresence {
  return useActorPresenceStore((state) => {
    if (actor.kind !== 'user' || actor.status !== 'active') {
      return null;
    }
    const org = state.byOrg[orgId];
    if (org === undefined || !org.known) {
      return fallback;
    }
    return org.online[actor.id] === true ? 'online' : 'offline';
  });
}

export function useActorLastSeen(
  orgId: string,
  actor: PresenceActor,
  fallback: string | null,
): string | null {
  return useActorPresenceStore((state) => {
    if (actor.kind !== 'user') {
      return null;
    }
    const stored = state.byOrg[orgId]?.lastSeenAt[actor.id] ?? null;
    if (stored === null) {
      return fallback;
    }
    return fallback === null || stored > fallback ? stored : fallback;
  });
}
