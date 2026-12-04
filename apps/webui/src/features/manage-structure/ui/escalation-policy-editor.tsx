import type { ActorPublic, EscalationEventKind, EscalationPolicyPublic } from '@harnesys/contracts';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import type { Department } from '@/entities/department';
import { ESCALATION_EVENT_OPTIONS, escalationEventLabel } from '@/entities/escalation';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { DetailSheetFooter } from '@/shared/ui/detail-sheet';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import { ESCALATION_MAX_STEPS } from '../model/escalation-policy-draft';
import type { PolicyForm } from './escalation-policy-form';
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

export function PolicyFields({
  form,
  orgId,
  departments,
  actors,
  actorsError,
  departmentId,
  canManage,
}: {
  form: PolicyForm;
  orgId: string;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  actorsError: unknown;
  departmentId: string | null;
  canManage: boolean;
}) {
  const { policy, draft } = form;
  const unit = departmentId === null ? null : departments.find((item) => item.id === departmentId);
  const eventItems = Object.fromEntries(
    ESCALATION_EVENT_OPTIONS.map((kind) => [kind, escalationEventLabel(kind)]),
  );
  return (
    <div className="flex flex-col gap-4" data-testid="escalation-policy-editor">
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
            onChange={(changeEvent) => form.patch({ name: changeEvent.target.value })}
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
                    form.changeEvent(value);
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
                onCheckedChange={(checked) => form.patch({ enabled: checked })}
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
            onChange={(next) => form.replaceStep(index, next)}
            onRemove={() => form.removeStep(index)}
            onMove={(direction) => form.moveStep(index, direction)}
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
            onClick={form.addStep}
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
      {form.error ? (
        <SettingsErrorBanner
          message={form.error}
          onRetry={form.dismissError}
          testId="escalation-policy-error"
        />
      ) : null}
      {policy ? <EscalationPolicyPreview orgId={orgId} policyId={policy.id} /> : null}
      {departmentId !== null && unit ? (
        <EscalationUnitChain orgId={orgId} departmentId={departmentId} unitName={unit.name} />
      ) : null}
    </div>
  );
}

export function PolicyFormFooter({
  form,
  canManage,
  onClose,
}: {
  form: PolicyForm;
  canManage: boolean;
  onClose: () => void;
}) {
  const { policy } = form;
  if (!canManage) {
    return (
      <DetailSheetFooter>
        <span className="flex-1" />
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          Close
        </Button>
      </DetailSheetFooter>
    );
  }
  return (
    <DetailSheetFooter>
      {policy ? (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={form.deleting}
          data-testid="escalation-policy-delete"
          onClick={form.confirmRemove}
        >
          <Trash2Icon />
          Delete policy
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={form.saving || form.deleting}
          data-testid="escalation-policy-save"
          onClick={form.save}
        >
          {saveLabel(form.saving, policy)}
        </Button>
      </div>
    </DetailSheetFooter>
  );
}
