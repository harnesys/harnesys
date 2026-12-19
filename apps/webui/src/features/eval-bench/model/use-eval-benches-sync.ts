import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { evalBenchesQueryKey } from '@/shared/api/eval-bench';
import { watchEvalsChanged } from '@/shared/api/events';

function changesBenchSummary(kind: string): boolean {
  return kind !== 'score.updated' && kind !== 'trial.updated';
}

export function useEvalBenchesSync(orgId: string | null): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => {
      if (timer !== undefined) {
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
      }, 100);
    };
    const unsubscribe = watchEvalsChanged(
      orgId,
      (frame) => {
        if (changesBenchSummary(frame.kind)) {
          invalidate();
        }
      },
      {
        onOpen: () => {
          void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
        },
      },
    );
    return () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      unsubscribe();
    };
  }, [orgId, queryClient]);
}
