import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useActorPresenceStore } from '@/entities/actor';
import { useActiveOrgStore } from '@/entities/org-machine';
import { orgActorsQueryKey } from '@/shared/api';
import { watchResync } from '@/shared/api/events';
import { watchPresence } from '@/shared/api/presence-events';

export function PresenceSync() {
  const orgs = useActiveOrgStore((state) => state.orgs);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (orgs.length === 0) {
      return;
    }
    const cleanups = orgs.flatMap((org) => {
      const reset = () => useActorPresenceStore.getState().reset(org.orgId);
      return [
        watchPresence(
          org.orgId,
          (frame) => {
            useActorPresenceStore
              .getState()
              .applySnapshot(org.orgId, frame.onlineActorIds, frame.at);
          },
          {
            onOpen: () => {
              reset();
              void queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(org.orgId) });
            },
            onError: reset,
          },
        ),
        watchResync(org.orgId, (frame) => {
          if (frame.orgId !== org.orgId) {
            return;
          }
          reset();
          void queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(org.orgId) });
        }),
      ];
    });
    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [orgs, queryClient]);
  return null;
}
