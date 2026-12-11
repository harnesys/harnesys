import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { watchFleetChanged, watchHostsChanged, watchMaterializationChanged } from '@/shared/api';
import { sourceHostStatusQueryKey } from '@/shared/api/sources';

export function useLiveHostStatus(orgId: string, sourceId: string): boolean {
  const queryClient = useQueryClient();
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!orgId || !sourceId) {
      return;
    }
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: sourceHostStatusQueryKey(orgId, sourceId) });
    };
    const stopFleet = watchFleetChanged(orgId, invalidate, {
      onOpen: () => {
        setLive(true);
        invalidate();
      },
      onError: () => {
        setLive(false);
      },
    });
    const stopMat = watchMaterializationChanged(
      orgId,
      (frame) => {
        if (frame.sourceId === sourceId) {
          invalidate();
        }
      },
      {
        onOpen: () => {
          setLive(true);
        },
        onError: () => {
          setLive(false);
        },
      },
    );
    const stopHosts = watchHostsChanged(orgId, invalidate, {
      onOpen: () => setLive(true),
      onError: () => setLive(false),
    });
    return () => {
      stopFleet();
      stopMat();
      stopHosts();
    };
  }, [orgId, sourceId, queryClient]);

  return live;
}
