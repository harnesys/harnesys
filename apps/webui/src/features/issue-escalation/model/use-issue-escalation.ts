import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  escalateIssue,
  escalationEventsQuery,
  escalationEventsQueryKey,
  issueEscalationPreviewQuery,
  issueEscalationPreviewQueryKey,
} from '@/entities/escalation';
import { toast } from '@/shared/ui/toast';

export function useIssueEscalationPreview(orgId: string, issueId: string, enabled = true) {
  return useQuery({
    ...issueEscalationPreviewQuery(orgId, issueId),
    enabled: Boolean(orgId && issueId) && enabled,
  });
}

export function useIssueEscalationEvents(orgId: string, issueId: string) {
  return useQuery(escalationEventsQuery(orgId, 'issue', issueId));
}

export function useEscalateIssue(orgId: string, issueId: string, onEscalated?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (options?: { advance?: boolean }) =>
      escalateIssue(orgId, issueId, undefined, options?.advance === true),
    onSuccess: (response) => {
      void queryClient.invalidateQueries({
        queryKey: escalationEventsQueryKey(orgId, 'issue', issueId),
      });
      void queryClient.invalidateQueries({
        queryKey: issueEscalationPreviewQueryKey(orgId, issueId),
      });
      const skipped = response.skipped
        .map((event) => event.stepPosition + 1)
        .map((position) => `step ${position}`)
        .join(', ');
      toast.add({
        title: 'Escalation fired',
        description: response.preview.policy
          ? `${response.preview.policy.name} · step ${(response.event?.stepPosition ?? 0) + 1}${skipped.length > 0 ? ` · skipped ${skipped}` : ''}`
          : 'The next escalation step fired.',
        type: 'success',
      });
      onEscalated?.();
    },
  });
}
