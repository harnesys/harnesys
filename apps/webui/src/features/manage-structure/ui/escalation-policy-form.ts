import type {
  EscalationEventKind,
  EscalationPolicyPublic,
  ListEscalationPoliciesResponse,
} from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  createEscalationPolicy,
  deleteEscalationPolicy,
  escalationPoliciesQueryKey,
  escalationPolicyPreviewQueryKey,
  updateEscalationPolicy,
} from '@/entities/escalation';
import { alert } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';
import {
  createBodyFromDraft,
  type EscalationPolicyDraft,
  type EscalationStepDraft,
  emptyPolicyDraft,
  emptyStepDraft,
  moveStep,
  policyDraftFromPolicy,
  removeStepAt,
  replaceStepAt,
  sanitizeStepForEvent,
  updateBodyFromDraft,
  validatePolicyDraft,
} from '../model/escalation-policy-draft';

export interface PolicyForm {
  policy: EscalationPolicyPublic | null;
  draft: EscalationPolicyDraft;
  error: string | null;
  saving: boolean;
  deleting: boolean;
  patch: (partial: Partial<EscalationPolicyDraft>) => void;
  changeEvent: (next: EscalationEventKind) => void;
  addStep: () => void;
  replaceStep: (index: number, next: EscalationStepDraft) => void;
  removeStep: (index: number) => void;
  moveStep: (index: number, direction: -1 | 1) => void;
  dismissError: () => void;
  save: () => void;
  confirmRemove: () => void;
}

export function useEscalationPolicyForm({
  orgId,
  policy,
  event,
  departmentId,
  onSaved,
  onDeleted,
}: {
  orgId: string;
  policy: EscalationPolicyPublic | null;
  event: EscalationEventKind;
  departmentId: string | null;
  onSaved: (policy: EscalationPolicyPublic) => void;
  onDeleted: () => void;
}): PolicyForm {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<EscalationPolicyDraft>(() =>
    policy ? policyDraftFromPolicy(policy) : emptyPolicyDraft(event),
  );
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const problems = validatePolicyDraft(draft);
      if (problems.length > 0) {
        throw new Error(problems.join(' • '));
      }
      if (policy) {
        const body = updateBodyFromDraft(draft);
        if (!body) {
          throw new Error('Fix the highlighted steps before saving');
        }
        return updateEscalationPolicy(orgId, policy.id, body);
      }
      const body = createBodyFromDraft(draft, departmentId);
      if (!body) {
        throw new Error('Fix the highlighted steps before saving');
      }
      return createEscalationPolicy(orgId, body);
    },
    onSuccess: (saved) => {
      setError(null);
      queryClient.setQueryData<ListEscalationPoliciesResponse>(
        escalationPoliciesQueryKey(orgId),
        (current) => {
          const items = current?.items.filter((item) => item.id !== saved.id) ?? [];
          return { items: [...items, saved] };
        },
      );
      void queryClient.invalidateQueries({ queryKey: escalationPoliciesQueryKey(orgId) });
      void queryClient.invalidateQueries({
        queryKey: escalationPolicyPreviewQueryKey(orgId, saved.id),
      });
      toast.add({
        title: policy ? 'Escalation policy saved' : 'Escalation policy created',
        description: saved.name,
      });
      onSaved(saved);
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not save the escalation policy');
    },
  });

  const remove = useMutation({
    mutationFn: () => {
      if (!policy) {
        return Promise.resolve();
      }
      return deleteEscalationPolicy(orgId, policy.id);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: escalationPoliciesQueryKey(orgId) });
      toast.add({ title: 'Escalation policy deleted', description: policy?.name ?? '' });
      onDeleted();
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not delete the escalation policy');
    },
  });

  const confirmRemove = () => {
    if (!policy) {
      return;
    }
    void alert
      .confirm({
        title: `Delete ${policy.name}?`,
        description:
          'Future escalations for this event and scope stop. Existing escalation history stays readable.',
        confirmText: 'Delete policy',
        variant: 'destructive',
      })
      .then((confirmed) => {
        if (confirmed) {
          remove.mutate();
        }
      });
  };

  return {
    policy,
    draft,
    error,
    saving: save.isPending,
    deleting: remove.isPending,
    patch: (partial) => setDraft((current) => ({ ...current, ...partial })),
    changeEvent: (next) =>
      setDraft((current) => ({
        ...current,
        event: next,
        steps: current.steps.map((step) => sanitizeStepForEvent(step, next)),
      })),
    addStep: () =>
      setDraft((current) => ({ ...current, steps: [...current.steps, emptyStepDraft()] })),
    replaceStep: (index, next) =>
      setDraft((current) => ({
        ...current,
        steps: replaceStepAt(current.steps, index, next),
      })),
    removeStep: (index) =>
      setDraft((current) => ({ ...current, steps: removeStepAt(current.steps, index) })),
    moveStep: (index, direction) =>
      setDraft((current) => ({ ...current, steps: moveStep(current.steps, index, direction) })),
    dismissError: () => setError(null),
    save: () => save.mutate(),
    confirmRemove,
  };
}
