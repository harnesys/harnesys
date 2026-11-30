import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { watchHostJobChanged } from '@/shared/api/events';
import { hostJobQuery, hostJobQueryKey } from '@/shared/api/host-jobs';

export function useHostJob(orgId: string, hostId: string, jobId: string | null) {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...hostJobQuery(orgId, hostId, jobId ?? ''),
    enabled: Boolean(orgId && hostId && jobId),
  });

  useEffect(() => {
    if (!jobId) {
      return;
    }
    return watchHostJobChanged(orgId, (frame) => {
      if (frame.hostId !== hostId || frame.jobId !== jobId) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: hostJobQueryKey(orgId, hostId, jobId) });
    });
  }, [orgId, hostId, jobId, queryClient]);

  return query;
}
