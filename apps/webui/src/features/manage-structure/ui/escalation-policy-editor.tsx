import type {
  ActorPublic,
  EscalationEventKind,
  EscalationPolicyPublic,
  ListEscalationPoliciesResponse,
} from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import type { Department } from '@/entities/department';
import {
  createEscalationPolicy,
  deleteEscalationPolicy,
  ESCALATION_EVENT_OPTIONS,
  escalationEventLabel,
  escalationPoliciesQueryKey,
  escalationPolicyPreviewQueryKey,
  updateEscalationPolicy,
} from '@/entities/escalation';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import {
  createBodyFromDraft,
  ESCALATION_MAX_STEPS,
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
import { EscalationPolicyPreview } from './escalation-policy-preview';
import { EscalationStepEditor } from './escalation-step-editor';
import { EscalationUnitChain } from './escalation-unit-chain';

function isEventKind(value: string): value is EscalationEventKind {
  return (ESCALATION_EVENT_OPTIONS as readonly string[]).includes(value);
}

function saveLabel(pending: boolean, policy: EscalationPolicyPublic | null): string {
  if (pending) {
    return 'Saving...';
  }
  return policy ? 'Save changes' : 'Create policy';
}

export function EscalationPolicyEditor({
  orgId,
  departments,
  actors,
  actorsError,
  policy,
  event,
  departmentId,
  canManage,
  onSaved,
  onCancel,
  onDeleted,
}: {
  orgId: string;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  actorsError: unknown;
  policy: EscalationPolicyPublic | null;
  event: EscalationEventKind;
  departmentId: string | null;
  canManage: boolean;
  onSaved: (policy: EscalationPolicyPublic) => void;
  onCancel: () => void;
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() =>
    policy ? policyDraftFromPolicy(policy) : emptyPolicyDraft(event),
  );
  const [error, setError] = useState<string | null>(null);
  const unit = departmentId === null ? null : departments.find((item) => item.id === departmentId);
  const eventItems = Object.fromEntries(
    ESCALATION_EVENT_OPTIONS.map((kind) => [kind, escalationEventLabel(kind)]),
  );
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

  const changeEvent = (next: EscalationEventKind) => {
    setDraft((current) => ({
      ...current,
      event: next,
      steps: current.steps.map((step) => sanitizeStepForEvent(step, next)),
    }));
  };

  return (
    <div className="flex flex-col gap-4" data-testid="escalation-policy-editor">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 truncate font-medium text-sm">
          {policy ? policy.name : 'New escalation policy'}
        </p>
        <RowChip tone="neutral">{escalationEventLabel(draft.event)}</RowChip>
        <RowChip tone="neutral">{unit ? unit.name : 'Organization'}</RowChip>
      </div>
      {!canManage ? (
        <p className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-2 text-muted-foreground text-xs leading-4">
          Read-only. Editing escalation policies requires the org.update capability.
        </p>
      ) : null}
      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="escalation-policy-name">Name</FieldLabel>
          <Input
            id="escalation-policy-name"
            value={draft.name}
            disabled={!canManage}
            placeholder="Escalate stale work"
            data-testid="escalation-policy-name"
            onChange={(changeEvent) => setDraft({ ...draft, name: changeEvent.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>Event</FieldLabel>
            {policy ? (
              <p className="flex h-7 items-center text-sm">{escalationEventLabel(policy.event)}</p>
            ) : (
              <Select
                value={draft.event}
                items={eventItems}
                disabled={!canManage}
                onValueChange={(value) => {
                  if (typeof value === 'string' && isEventKind(value)) {
                    changeEvent(value);
                  }
                }}
              >
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ESCALATION_EVENT_OPTIONS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {escalationEventLabel(kind)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field>
            <FieldLabel>Enabled</FieldLabel>
            <div className="flex h-7 items-center gap-2">
              <Switch
                checked={draft.enabled}
                disabled={!canManage}
                data-testid="escalation-policy-enabled"
                onCheckedChange={(checked) => setDraft({ ...draft, enabled: checked })}
              />
              <span className="text-muted-foreground text-xs">
                {draft.enabled ? 'Escalations run' : 'Paused'}
              </span>
            </div>
          </Field>
        </div>
      </FieldGroup>
      <p className="text-[11px] text-muted-foreground leading-snug">
        {policy
          ? `Effective from ${relativeTimeText(policy.effectiveFrom)}. Saving steps or enabling re-arms from now; older subjects are not backfilled.`
          : 'The policy becomes effective when saved. Existing subjects are not backfilled.'}
      </p>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium text-sm">Steps</p>
          <span className="text-muted-foreground text-xs">
            {draft.steps.length}/{ESCALATION_MAX_STEPS}
          </span>
        </div>
        {draft.steps.map((step, index) => (
          <EscalationStepEditor
            key={`step-${index}`}
            index={index}
            event={draft.event}
            step={step}
            departments={departments}
            actors={actors}
            canMoveUp={index > 0}
            canMoveDown={index < draft.steps.length - 1}
            canRemove={draft.steps.length > 1 && canManage}
            onChange={(next) =>
              setDraft({ ...draft, steps: replaceStepAt(draft.steps, index, next) })
            }
            onRemove={() => setDraft({ ...draft, steps: removeStepAt(draft.steps, index) })}
            onMove={(direction) =>
              setDraft({ ...draft, steps: moveStep(draft.steps, index, direction) })
            }
          />
        ))}
        {canManage ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={draft.steps.length >= ESCALATION_MAX_STEPS}
            data-testid="escalation-policy-add-step"
            onClick={() => setDraft({ ...draft, steps: [...draft.steps, emptyStepDraft()] })}
          >
            <PlusIcon />
            Add step
          </Button>
        ) : null}
      </div>
      {actorsError ? (
        <SettingsErrorBanner
          message={
            actorsError instanceof Error
              ? actorsError.message
              : 'Could not load actors; actor targets cannot be picked'
          }
          testId="escalation-policy-actors-error"
        />
      ) : null}
      {error ? (
        <SettingsErrorBanner
          message={error}
          onRetry={() => setError(null)}
          testId="escalation-policy-error"
        />
      ) : null}
      {canManage ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={save.isPending || remove.isPending}
            data-testid="escalation-policy-save"
            onClick={() => save.mutate()}
          >
            {saveLabel(save.isPending, policy)}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          {policy ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto text-destructive hover:text-destructive"
              disabled={remove.isPending}
              data-testid="escalation-policy-delete"
              onClick={confirmRemove}
            >
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}
      {!canManage ? (
        <Button type="button" size="sm" variant="outline" className="self-start" onClick={onCancel}>
          Close
        </Button>
      ) : null}
      {policy ? <EscalationPolicyPreview orgId={orgId} policyId={policy.id} /> : null}
      {departmentId && unit ? (
        <EscalationUnitChain orgId={orgId} departmentId={departmentId} unitName={unit.name} />
      ) : null}
    </div>
  );
}
