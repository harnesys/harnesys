import type {
  ListThreadMessageRatingsResponse,
  ThreadMessageRating,
  ThreadMessageRatingValue,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getActiveOrgId } from '@/shared/api/active-org';
import {
  clearThreadMessageRating,
  setThreadMessageRating,
  threadMessageRatingsQuery,
  threadMessageRatingsQueryKey,
} from '@/shared/api/thread-ratings';
import { useOrgId } from '@/shared/config/location';
import { toast } from '@/shared/ui/toast';

interface RatingMutationVariables {
  next: ThreadMessageRatingValue | null;
}

interface RatingMutationContext {
  previous: ListThreadMessageRatingsResponse | undefined;
}

export function useMessageRating(threadId: string | undefined, threadSeq: number | undefined) {
  const orgId = useOrgId() ?? getActiveOrgId() ?? '';
  const enabled = Boolean(orgId && threadId && threadSeq !== undefined && threadSeq > 0);
  const queryKey = threadMessageRatingsQueryKey(orgId, threadId ?? '');
  const query = useQuery({
    ...threadMessageRatingsQuery(orgId, threadId ?? ''),
    enabled,
  });
  const current = enabled
    ? (query.data?.items.find((item) => item.threadSeq === threadSeq)?.value ?? null)
    : null;
  const queryClient = useQueryClient();
  const mutation = useMutation<
    ThreadMessageRating | null,
    Error,
    RatingMutationVariables,
    RatingMutationContext
  >({
    mutationFn: async ({ next }) => {
      if (!threadId || threadSeq === undefined) {
        return null;
      }
      if (next === null) {
        await clearThreadMessageRating(threadId, threadSeq);
        return null;
      }
      return await setThreadMessageRating(threadId, threadSeq, next);
    },
    onMutate: async ({ next }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListThreadMessageRatingsResponse>(queryKey);
      if (threadSeq !== undefined) {
        queryClient.setQueryData<ListThreadMessageRatingsResponse>(queryKey, (old) => {
          const items = (old?.items ?? []).filter((item) => item.threadSeq !== threadSeq);
          if (next !== null) {
            items.push({
              threadSeq,
              value: next,
              updatedAt: new Date().toISOString(),
            });
          }
          items.sort((left, right) => left.threadSeq - right.threadSeq);
          return { items };
        });
      }
      return { previous };
    },
    onError: (error, _variables, context) => {
      if (context !== undefined) {
        queryClient.setQueryData(queryKey, context.previous);
      }
      toast.add({
        title: 'Could not save rating',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    },
    onSuccess: (saved, { next }) => {
      if (saved === null || threadSeq === undefined || next === null) {
        return;
      }
      queryClient.setQueryData<ListThreadMessageRatingsResponse>(queryKey, (old) => {
        if (old === undefined) {
          return old;
        }
        return {
          items: old.items.map((item) =>
            item.threadSeq === threadSeq && item.value === next ? saved : item,
          ),
        };
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  function setValue(next: ThreadMessageRatingValue | null): void {
    if (!enabled || mutation.isPending) {
      return;
    }
    mutation.mutate({ next });
  }

  return { value: current, busy: mutation.isPending, setValue };
}
