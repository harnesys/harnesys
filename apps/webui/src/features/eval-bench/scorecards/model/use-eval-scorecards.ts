import type { PublishEvalScorecardBody } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { evalScorecardsRootQueryKey, publishEvalScorecard } from '@/shared/api/eval-lab-scorecards';

export function usePublishEvalScorecard(orgId: string, benchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PublishEvalScorecardBody) => publishEvalScorecard(orgId, benchId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalScorecardsRootQueryKey(orgId) });
    },
  });
}
