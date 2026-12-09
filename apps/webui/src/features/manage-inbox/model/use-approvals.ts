import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  approvalsQuery,
  approvalsScopeKey,
  decideInbox,
  type InboxApprovalRecord,
  type InboxDecideInput,
} from '@/entities/approval';
import { ApiError } from '@/shared/api/client';
import { watchApprovalEvents } from '@/shared/api/events';
import { inboxScopeKey } from '@/shared/api/inbox';
import { cancelRun } from '@/shared/api/threads';
import { useOrgId } from '@/shared/config/location';
import { playNotifySound } from '@/shared/lib/notification-sound';
import { showSystemNotification } from '@/shared/lib/system-notification';
import { toast } from '@/shared/ui/toast';

const APPROVAL_FORBIDDEN = 'APPROVAL_FORBIDDEN';

export function useApprovals() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchApprovalEvents((eventOrgId, frame) => {
      if (eventOrgId === orgId) {
        if (frame.type === 'requested') {
          playNotifySound({ kind: 'approval-requested', approvalId: frame.approval.id });
          showSystemNotification('Approval needed', frame.approval.question);
        }
        void queryClient.invalidateQueries({ queryKey: approvalsScopeKey(orgId) });
        void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
      }
    });
  }, [orgId, queryClient]);
  return useQuery(approvalsQuery(orgId));
}

export interface ApprovalDecideVariables {
  approval: InboxApprovalRecord;
  body: InboxDecideInput;
}

export function useApprovalDecide() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ approval, body }: ApprovalDecideVariables) =>
      decideInbox(orgId, approval.id, body),
    onMutate: async ({ approval }) => {
      const keys = [approvalsScopeKey(orgId)];
      await Promise.all(keys.map((key) => queryClient.cancelQueries({ queryKey: key })));
      const snapshots = keys.map(
        (key) => [key, queryClient.getQueryData<{ items: InboxApprovalRecord[] }>(key)] as const,
      );
      for (const key of keys) {
        queryClient.setQueryData<{ items: InboxApprovalRecord[] }>(key, (current) =>
          current ? { items: current.items.filter((item) => item.id !== approval.id) } : current,
        );
      }
      return { keys, snapshots };
    },
    onError: (error, _variables, context) => {
      for (const [key, snapshot] of context?.snapshots ?? []) {
        queryClient.setQueryData(key, snapshot);
      }
      if (approvalErrorCode(error) === APPROVAL_FORBIDDEN) {
        toast.add({
          title: 'Not allowed to decide this approval',
          description:
            error instanceof Error ? error.message : 'a person with approval authority must decide',
          type: 'error',
          timeout: 15_000,
        });
        return;
      }
      toast.add({
        title: 'Approval decision failed',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
    onSuccess: (response, { approval }) => {
      if (!response.winner) {
        toast.add({
          title: 'Already decided',
          description: 'This approval was decided from another surface.',
        });
        return;
      }
      if (response.resumeState === 'decided' && approval.kind !== 'agent_change') {
        toast.add({
          title: 'Decision saved, applying…',
          description: 'The run will pick the decision up shortly.',
        });
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: approvalsScopeKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
    },
  });
}

function approvalErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) {
    return null;
  }
  if (!error.body || typeof error.body !== 'object' || !('errorCode' in error.body)) {
    return null;
  }
  const code = error.body.errorCode;
  return typeof code === 'string' ? code : null;
}

export interface StopRunVariables {
  threadId: string;
  runId: string;
}

export function useStopRun() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ threadId, runId }: StopRunVariables) => cancelRun(threadId, runId),
    onSuccess: () => {
      toast.add({ title: 'Run stopped', description: 'The parked run was cancelled.' });
    },
    onError: (error) => {
      toast.add({
        title: 'Stop failed',
        description: error instanceof Error ? error.message : 'could not stop the run',
        type: 'error',
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: approvalsScopeKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
    },
  });
}
